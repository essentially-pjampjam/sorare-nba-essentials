import { NBA_26_DRAFT_TOP_30_SLUGS } from "../shared/constants";
import { getLiveFloorCents } from "./portfolioMath";
import { buildArenaLineupsUrl, buildCardUrl, buildSetPlayUrl } from "../shared/routes";
import type {
  AlertEvaluationInputs,
  AlertEventKind,
  AlertTrackerConfig,
  BargainListing,
  Currency,
  GalleryCard,
  InjuryReportEntry,
  InjuryStatus,
  PriceBaselineRecord,
  TrackedAlertEvent,
  WatchlistEntry,
} from "../shared/types";
import { computeCountdownSnapshot, selectOpenGameWeek } from "./countdownMath";
import { injuriesForGameWeek } from "./injuryImpactMath";

/** Default lead time for the GW cutoff reminder. */
export const DEFAULT_CUTOFF_REMINDER_MINUTES = 60;
/** Daily reset reminder fires inside this window before the reset. */
export const DAILY_RESET_ALERT_WINDOW_MINUTES = 30;

/** Price alerts compare with the lowest price of this many days. */
export const PRICE_BASELINE_DAYS = 7;
/** Smaller rises (0.50) are noise on cheap cards. */
export const MIN_PRICE_RISE_CENTS = 50;
/** The same listing stays up for hours: one alert per card per day. */
const BARGAIN_COOLDOWN_MS = 24 * 3_600_000;
/** More alerts of one kind in one check become one notification. */
const MAX_SINGLE_NOTIFICATIONS = 3;

const INJURY_SEVERITY: Record<InjuryStatus, number> = {
  ACTIVE: 0,
  DAY_TO_DAY: 1,
  QUESTIONABLE: 1,
  DOUBTFUL: 2,
  OUT: 3,
};

function normalizeName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Quest labels come as "26' Non-Playoffs" or "26' Non Playoffs"; match flexibly. */
function hasQuestLabel(listing: BargainListing, label: string): boolean {
  const norm = (s: string) =>
    s.replace(/^\d+'\s*/, "").replace(/[-\s]+/g, " ").trim().toLowerCase();
  const target = norm(label);
  return (listing.questLabels ?? []).some((l) => norm(l) === target);
}

/** Pure watchlist / sniper rule matcher (Instant Buy price within the rule's max). */
export function doesListingMatchWatchRule(listing: BargainListing, rule: WatchlistEntry): boolean {
  if (listing.priceCents === null || listing.priceCents > rule.maxPriceCents) return false;
  if (listing.rarity !== rule.rarity) return false;
  if (rule.firstOwnerOnly && !listing.isFirstOwnerEligible) return false;
  switch (rule.kind) {
    case "player":
      return listing.playerSlug === rule.playerSlug;
    case "quest_draft_26":
      return Boolean(
        listing.isFirstOwnerEligible &&
          (listing.cardEditionName === "rookie" || NBA_26_DRAFT_TOP_30_SLUGS.has(listing.playerSlug)),
      );
    case "quest_non_playoffs":
      return Boolean(listing.isFirstOwnerEligible && hasQuestLabel(listing, "Non-Playoffs"));
    case "quest_conf_finals":
      return Boolean(listing.isFirstOwnerEligible && hasQuestLabel(listing, "Conf Finals"));
    case "any_first_owner":
      return Boolean(listing.isFirstOwnerEligible);
    default:
      return false;
  }
}

/** Floor change in % (2 decimals), or null when either side is missing/zero. */
export function computePriceChangePct(baselineCents: number | null | undefined, currentCents: number | null | undefined): number | null {
  if (typeof baselineCents !== "number" || typeof currentCents !== "number") return null;
  if (!Number.isFinite(baselineCents) || !Number.isFinite(currentCents)) return null;
  if (baselineCents <= 0 || currentCents <= 0) return null;
  return Math.round(((currentCents - baselineCents) / baselineCents) * 10_000) / 100;
}

/**
 * Adds a card's price to its record of daily lows. The baseline is the lowest of the last 7 days;
 * a change of currency starts a new record. Returns null when the card has no price.
 */
export function updatePriceBaseline(
  previous: PriceBaselineRecord | undefined,
  card: Pick<GalleryCard, "slug" | "playerSlug" | "playerName" | "lowestAskCurrency"> & Parameters<typeof getLiveFloorCents>[0],
  fallbackCurrency: Currency,
  pricedAtMs: number,
): PriceBaselineRecord | null {
  const cents = getLiveFloorCents(card);
  if (cents === null) return null;
  const currency = card.lowestAskCurrency ?? fallbackCurrency;
  const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const today = dayKey(pricedAtMs);
  const oldest = dayKey(pricedAtMs - PRICE_BASELINE_DAYS * 86_400_000);
  const lows = (previous?.currency === currency ? (previous.dailyLows ?? []) : []).filter((d) => d.date >= oldest);
  const todayLow = Math.min(cents, ...lows.filter((d) => d.date === today).map((d) => d.cents));
  const dailyLows = [...lows.filter((d) => d.date !== today), { date: today, cents: todayLow }];
  return {
    cardSlug: card.slug,
    playerSlug: card.playerSlug,
    playerName: card.playerName,
    currency,
    baselineFloorCents: Math.min(...dailyLows.map((d) => d.cents)),
    dailyLows,
    recordedAtMs: previous?.currency === currency ? previous.recordedAtMs : pricedAtMs,
    updatedAtMs: pricedAtMs,
  };
}

export interface AlertNotification {
  id: string;
  title: string;
  message: string;
  targetUrl?: string;
}

const GROUP_TITLE: Partial<Record<AlertEventKind, (count: number) => string>> = {
  injury_risk: (n) => `Injury news for ${n} of your players`,
  price_surge: (n) => `${n} of your cards went up in price`,
  bargain_match: (n) => `${n} cards match your watchlist`,
};

/** One notification per alert, or one with the names when a check finds more than 3 of a kind. */
export function groupNotifications(events: TrackedAlertEvent[]): AlertNotification[] {
  const out: AlertNotification[] = [];
  for (const kind of new Set(events.map((e) => e.kind))) {
    const list = events.filter((e) => e.kind === kind);
    const groupTitle = GROUP_TITLE[kind];
    if (list.length <= MAX_SINGLE_NOTIFICATIONS || !groupTitle) {
      out.push(...list.map(({ id, title, message, targetUrl }) => ({ id, title, message, targetUrl })));
      continue;
    }
    const names = [
      ...new Set(
        list.map((e) =>
          e.kind === "injury_risk" && e.currentStatus
            ? `${e.playerName} (${e.currentStatus.replace(/_/g, " ").toLowerCase()})`
            : (e.playerName ?? e.title),
        ),
      ),
    ];
    out.push({
      id: `${kind}:group@${list[0].createdAtMs}`,
      title: groupTitle(list.length),
      message: `${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""}. Open the panel for the list.`,
      ...(kind === "injury_risk" ? { targetUrl: list[0].targetUrl } : {}),
    });
  }
  return out;
}

function isCoolingDown(key: string, lastAt: Record<string, number>, nowMs: number, cooldownMs: number): boolean {
  const last = lastAt[key];
  return typeof last === "number" && Number.isFinite(last) && nowMs - last < cooldownMs;
}

/**
 * Pure alert evaluation for the background tracker (alarms -> browser notifications):
 * price surges on owned cards' floors, injury downgrades of owned players (with the open
 * lineups they sit in), watchlist bargain matches, GW cutoff and daily reset reminders.
 * Respects the master switch, per-event toggles and a per-event cooldown.
 */
export function evaluateAlertEvents(
  inputs: AlertEvaluationInputs,
  baselines: Record<string, PriceBaselineRecord>,
  config: AlertTrackerConfig,
  nowMs: number,
): TrackedAlertEvent[] {
  if (!config.alertsEnabled) return [];
  const prefs = config.alertPreferences;
  const cooldownMs = Math.max(0, prefs.cooldownMinutes) * 60_000;
  const events: TrackedAlertEvent[] = [];
  const push = (
    kind: AlertEventKind,
    key: string,
    e: Omit<TrackedAlertEvent, "id" | "dedupeKey" | "kind" | "createdAtMs" | "notifyBrowser">,
    minCooldownMs = 0,
  ) => {
    const dedupeKey = `${kind}:${key}`;
    if (isCoolingDown(dedupeKey, inputs.lastAlertAtByKey, nowMs, Math.max(cooldownMs, minCooldownMs))) return;
    events.push({
      ...e,
      id: `${dedupeKey}@${nowMs}`,
      dedupeKey,
      kind,
      createdAtMs: nowMs,
      notifyBrowser: prefs.browserNotificationsEnabled,
    });
  };

  if (prefs.priceSurgeEnabled) {
    const threshold = prefs.priceSurgePctThreshold;
    for (const card of inputs.cards) {
      const base = baselines[card.slug];
      if (!base) continue;
      const current = getLiveFloorCents(card) ?? 0;
      const pct = computePriceChangePct(base.baselineFloorCents, current);
      if (pct === null || pct < threshold) continue;
      if (current - base.baselineFloorCents < MIN_PRICE_RISE_CENTS) continue;
      push("price_surge", card.slug, {
        title: `${card.playerName} +${Math.round(pct)}% in ${PRICE_BASELINE_DAYS} days`,
        message: `The cheapest ${card.playerName} ${card.rarity.replace("_", " ")} (Instant Buy) went from ${(base.baselineFloorCents / 100).toFixed(2)} to ${(current / 100).toFixed(2)} ${base.currency}. You may want to sell.`,
        cardSlug: card.slug,
        playerSlug: card.playerSlug,
        playerName: card.playerName,
        pctChange: pct,
        baselineCents: base.baselineFloorCents,
        currentCents: current,
        targetUrl: buildCardUrl(card.slug),
      });
    }
  }

  // Lineups are for the open Game Week, while ESPN's "out" is about the next game.
  const openWeek = selectOpenGameWeek(inputs.fixtures, nowMs);
  const weekInjuries = injuriesForGameWeek(
    inputs.currentInjuriesByName,
    openWeek ? { startMs: openWeek.cutoffMs, endMs: Date.parse(openWeek.fixture.endDate) } : null,
    inputs.cards,
    nowMs,
  );

  if (prefs.injuryRiskEnabled) {
    const ownedByName = new Map<string, string[]>();
    for (const c of inputs.cards) {
      const k = normalizeName(c.playerName);
      ownedByName.set(k, [...(ownedByName.get(k) ?? []), c.slug]);
    }
    const entries: Array<[string, InjuryReportEntry]> = Object.entries(inputs.currentInjuriesByName);
    for (const [rawKey, cur] of entries) {
      const key = normalizeName(cur.playerName || rawKey);
      const slugs = ownedByName.get(key);
      if (!slugs) continue;
      const prevStatus: InjuryStatus = inputs.previousInjuriesByName[rawKey]?.status ?? "ACTIVE";
      if (INJURY_SEVERITY[cur.status] <= INJURY_SEVERITY[prevStatus]) continue;
      const lineupIds = inputs.currentLineups
        .filter(
          (l) =>
            l.cardSlugs.some((s) => slugs.includes(s)) ||
            (l.playerNames ?? []).some((n) => normalizeName(n) === key),
        )
        .map((l) => l.id);
      if (prefs.injuryLineupsOnly && lineupIds.length === 0) continue;
      push("injury_risk", `${key}:${cur.status}`, {
        title: `${cur.playerName}: ${prevStatus} → ${cur.status}`,
        message: `${cur.comment || cur.rawStatus}${lineupIds.length ? ` In ${lineupIds.length} open lineup(s): ${weekInjuries[rawKey].status === cur.status ? "consider a swap." : "a return is expected during that Game Week."}` : ""}`,
        playerName: cur.playerName,
        cardSlug: slugs[0],
        lineupIds,
        previousStatus: prevStatus,
        currentStatus: cur.status,
        targetUrl: buildArenaLineupsUrl(null),
      });
    }
  }

  if (prefs.bargainAlertEnabled && inputs.watchlist.length > 0) {
    for (const listing of inputs.bargainListings) {
      if (listing.saleType !== "instant_buy") continue;
      const rule = inputs.watchlist.find((r) => doesListingMatchWatchRule(listing, r));
      if (!rule) continue;
      push("bargain_match", listing.cardSlug, {
        title: `Watchlist: ${listing.playerName} ${((listing.priceCents ?? 0) / 100).toFixed(2)} ${listing.currency}`,
        message: `Matches "${rule.label}" (Instant Buy).`,
        cardSlug: listing.cardSlug,
        playerSlug: listing.playerSlug,
        playerName: listing.playerName,
        currentCents: listing.priceCents ?? undefined,
        targetUrl: listing.marketUrl,
      }, BARGAIN_COOLDOWN_MS);
    }
  }

  const snap = computeCountdownSnapshot(inputs.fixtures, nowMs);
  if (prefs.cutoffAlertEnabled && config.cutoffReminderEnabled !== false && snap.gwRemainingMs !== null) {
    const windowMs = (config.cutoffReminderMinutesBefore ?? DEFAULT_CUTOFF_REMINDER_MINUTES) * 60_000;
    if (snap.gwRemainingMs > 0 && snap.gwRemainingMs <= windowMs) {
      const mins = Math.round(snap.gwRemainingMs / 60_000);
      const health = findPreLockLineupRisks(
        inputs.currentLineups,
        inputs.cards,
        weekInjuries,
        inputs.gamesPerTeam,
      );
      if (health.flagged.length > 0) {
        const sortedFlagged = [...health.flagged].sort();
        const preview = sortedFlagged.slice(0, 4).join(", ");
        const extra = sortedFlagged.length > 4 ? ` (+${sortedFlagged.length - 4} more)` : "";
        push("gw_cutoff", `${snap.gwFixtureSlug ?? "gw"}:risks:${sortedFlagged.join("|")}`, {
          title: `GW locks in ${mins} min: ${sortedFlagged.length} lineup risk${sortedFlagged.length === 1 ? "" : "s"}`,
          message: `Action needed before lock: ${preview}${extra}.`,
          lineupIds: health.affectedLineupIds,
          targetUrl: buildArenaLineupsUrl(snap.gwFixtureSlug),
        });
      } else {
        push("gw_cutoff", snap.gwFixtureSlug ?? "gw", {
          title: `GW locks in ${mins} min`,
          message: "Check your lineups before the Game Week cutoff.",
          targetUrl: buildArenaLineupsUrl(snap.gwFixtureSlug),
        });
      }
    }
  }

  if (prefs.dailyResetAlertEnabled && snap.dailyRemainingMs <= DAILY_RESET_ALERT_WINDOW_MINUTES * 60_000) {
    push("daily_reset", snap.dailyResetIso, {
      title: `Daily reset in ${Math.round(snap.dailyRemainingMs / 60_000)} min`,
      message: "Finish today's daily picks and missions before the reset.",
      targetUrl: buildSetPlayUrl("arcade"),
    });
  }

  return events;
}

/**
 * Scans open/submitted lineups for already-OUT, DOUBTFUL, or 0G (no game this slate) starters
 * so the pre-lock GW cutoff alert surfaces concrete swap risks before lock.
 */
export function findPreLockLineupRisks(
  currentLineups: AlertEvaluationInputs["currentLineups"],
  cards: AlertEvaluationInputs["cards"],
  currentInjuriesByName: Record<string, InjuryReportEntry>,
  gamesPerTeam?: Record<string, number>,
): { flagged: string[]; affectedLineupIds: string[] } {
  if (currentLineups.length === 0) return { flagged: [], affectedLineupIds: [] };
  const cardBySlug = new Map(cards.map((c) => [c.slug, c]));
  const cardByNormName = new Map(cards.map((c) => [normalizeName(c.playerName), c]));
  const injuryByNormName = new Map<string, InjuryReportEntry>();
  for (const [rawKey, entry] of Object.entries(currentInjuriesByName)) {
    const key = normalizeName(entry.playerName || rawKey);
    if (key) injuryByNormName.set(key, entry);
  }
  const hasSchedule = Boolean(gamesPerTeam && Object.keys(gamesPerTeam).length > 0);

  const flaggedMap = new Map<string, string>();
  const affectedLineupSet = new Set<string>();

  for (const lineup of currentLineups) {
    const starters: Array<{ name: string; normName: string; teamSlug: string | null; knownCard: boolean }> = [];
    const seenInLineup = new Set<string>();
    const lineupTeams = lineup.teamSlugs ?? [];

    for (let i = 0; i < lineup.cardSlugs.length; i += 1) {
      const slug = lineup.cardSlugs[i];
      const card = cardBySlug.get(slug);
      if (!card) continue;
      const norm = normalizeName(card.playerName);
      if (seenInLineup.has(norm)) continue;
      seenInLineup.add(norm);
      starters.push({
        name: card.playerName,
        normName: norm,
        teamSlug: card.teamSlug ?? lineupTeams[i] ?? null,
        knownCard: true,
      });
    }
    const rawNames = lineup.playerNames ?? [];
    for (let i = 0; i < rawNames.length; i += 1) {
      const rawName = rawNames[i];
      const norm = normalizeName(rawName);
      if (!norm || seenInLineup.has(norm)) continue;
      seenInLineup.add(norm);
      const card = cardByNormName.get(norm);
      const fallbackTeamSlug = lineupTeams[i] ?? null;
      starters.push({
        name: card?.playerName ?? rawName,
        normName: norm,
        teamSlug: card?.teamSlug ?? fallbackTeamSlug,
        knownCard: Boolean(card || fallbackTeamSlug),
      });
    }

    for (const starter of starters) {
      const reasons: string[] = [];
      const injury = injuryByNormName.get(starter.normName);
      if (injury?.status === "OUT" || injury?.status === "DOUBTFUL") {
        reasons.push(injury.status);
      }
      if (
        hasSchedule &&
        starter.knownCard &&
        (!starter.teamSlug || (gamesPerTeam?.[starter.teamSlug] ?? 0) === 0)
      ) {
        reasons.push("0G");
      }
      if (reasons.length > 0) {
        affectedLineupSet.add(lineup.id);
        flaggedMap.set(starter.normName, `${starter.name} (${reasons.join("/")})`);
      }
    }
  }

  return {
    flagged: Array.from(flaggedMap.values()),
    affectedLineupIds: Array.from(affectedLineupSet),
  };
}
