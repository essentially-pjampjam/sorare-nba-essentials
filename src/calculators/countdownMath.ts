import type {
  CountdownSnapshot,
  CraftChestRarity,
  LiveCraftPromoEvent,
  LiveCraftSnapshot,
  Rarity,
  So5FixtureSummary,
} from "../shared/types";
import { usGameDay } from "./vegasMath";

/**
 * Daily reset hour (UTC) for Sorare NBA daily content (Set daily packs, Daily Picker, missions).
 * Live-verified 2026-11-19 from the Set daily countdown (docs/SORARE_FACTS.md).
 */
export const DAILY_RESET_UTC_HOUR = 7;
const DAY_MS = 86_400_000;

/** Next daily reset strictly after `nowMs` (exactly at the reset = the following day). */
export function nextDailyResetMs(nowMs: number, resetHourUtc: number = DAILY_RESET_UTC_HOUR): number {
  const d = new Date(nowMs);
  const today = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), resetHourUtc);
  return today > nowMs ? today : today + DAY_MS;
}

/** The earliest still-upcoming cutoff of an opened Game Week, or null. */
export function selectOpenGameWeek(
  fixtures: So5FixtureSummary[],
  nowMs: number,
): { fixture: So5FixtureSummary; cutoffMs: number } | null {
  let best: { fixture: So5FixtureSummary; cutoffMs: number } | null = null;
  for (const f of fixtures) {
    if (f.aasmState !== "opened") continue;
    const cutoffMs = Date.parse(f.cutOffDate);
    if (!Number.isFinite(cutoffMs) || cutoffMs <= nowMs) continue;
    if (!best || cutoffMs < best.cutoffMs) best = { fixture: f, cutoffMs };
  }
  return best;
}

const SET_END_NOTICE_MS = 8 * 86_400_000;

/** One line for the last week of a Set, from Sorare's own date; null before it, after it, or without a date. */
export function setEndNotice(slug: string | null | undefined, endMs: number | null | undefined, nowMs: number): string | null {
  if (!slug || !endMs || endMs <= nowMs || endMs - nowMs > SET_END_NOTICE_MS) return null;
  const name = slug[0].toUpperCase() + slug.slice(1).replace(/-/g, " ");
  const hours = Math.floor((endMs - nowMs) / 3_600_000);
  const days = Math.floor(hours / 24);
  const left = days >= 1 ? `${days} ${days === 1 ? "day" : "days"}` : hours >= 1 ? `${hours} h` : "less than an hour";
  return `The ${name} Set ends soon: last games in ${left}. Its cards and Essence do not carry over, so spend your Essence before then.`;
}

/** First US game day of the open Game Week: Sorare's projections are about it, not about games before it. */
export function projectionFromDay(fixtures: So5FixtureSummary[], nowMs: number): string | null {
  const gw = selectOpenGameWeek(fixtures, nowMs);
  return gw ? usGameDay(gw.cutoffMs) : null;
}

/** True when Sorare's opened Game Week in this list has locked, so lineups made for it are outdated. */
export function isGameWeekLocked(fixtures: So5FixtureSummary[], nowMs: number): boolean {
  return fixtures.some((f) => f.aasmState === "opened") && selectOpenGameWeek(fixtures, nowMs) === null;
}

/** Live GW cutoff + daily reset countdowns; pure, so the UI can tick it every second. */
export function computeCountdownSnapshot(
  fixtures: So5FixtureSummary[] | string | null,
  nowMs: number = Date.now(),
): CountdownSnapshot {
  // A bare cutoff ISO string is treated as one opened Game Week.
  const list: So5FixtureSummary[] =
    typeof fixtures === "string"
      ? [{ slug: "gw", displayName: "", cutOffDate: fixtures, endDate: "", aasmState: "opened" }]
      : (fixtures ?? []);
  const gw = selectOpenGameWeek(list, nowMs);
  const resetMs = nextDailyResetMs(nowMs);
  return {
    gwCutoffIso: gw ? new Date(gw.cutoffMs).toISOString() : null,
    gwRemainingMs: gw ? gw.cutoffMs - nowMs : null,
    gwFixtureSlug: gw?.fixture.slug ?? null,
    dailyResetIso: new Date(resetMs).toISOString(),
    dailyRemainingMs: resetMs - nowMs,
  };
}

/** "2d 4h", "3h 05m", "25m 10s", "45s", "0s". Never negative or NaN. */
export function formatCountdown(ms: number): string {
  const safe = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const days = Math.floor(safe / 86_400);
  const hours = Math.floor((safe % 86_400) / 3_600);
  const minutes = Math.floor((safe % 3_600) / 60);
  const seconds = safe % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

const CHEST_RARITY_LABELS: Record<CraftChestRarity, string> = {
  limited: "Limited",
  rare: "Rare",
  super_rare: "Super Rare",
  unique: "Unique",
  common: "Set",
};

const CHEST_RARITY_ORDER: readonly CraftChestRarity[] = [
  "limited",
  "rare",
  "super_rare",
  "unique",
  "common",
];

export interface CraftEventCountdownInfo {
  status: "upcoming" | "active" | "ended" | "ongoing";
  label: string | null;
  remainingMs: number | null;
}

/**
 * Formats a promotional craft event or CardSet timer as a live countdown label
 * (`Starts in Xd Yh` for upcoming events, `Xd Yh left` / `Xh Ym left` for active events).
 */
export function formatCraftEventCountdown(
  event: Pick<LiveCraftPromoEvent, "startDate" | "endDate">,
  nowMs: number = Date.now(),
): CraftEventCountdownInfo {
  const startMs = event.startDate ? Date.parse(event.startDate) : NaN;
  const endMs = event.endDate ? Date.parse(event.endDate) : NaN;
  if (Number.isFinite(endMs) && endMs <= nowMs) {
    return { status: "ended", label: null, remainingMs: 0 };
  }
  if (Number.isFinite(startMs) && startMs > nowMs) {
    const rem = startMs - nowMs;
    return { status: "upcoming", label: `Starts in ${formatCountdown(rem)}`, remainingMs: rem };
  }
  if (Number.isFinite(endMs) && endMs > nowMs) {
    const rem = endMs - nowMs;
    return { status: "active", label: `${formatCountdown(rem)} left`, remainingMs: rem };
  }
  return { status: "ongoing", label: "Active", remainingMs: null };
}

export interface CraftRarityEventsSummary {
  matchingEvents: LiveCraftPromoEvent[];
  otherRarityEvents: Array<{ event: LiveCraftPromoEvent; rarities: CraftChestRarity[] }>;
}

/**
 * Splits auto-detected promotional crafting events into those applying to `rarity`
 * vs rarity-specific events running on other Essence rarities.
 */
export function getCraftEventsForRarity(
  snapshot: LiveCraftSnapshot | null,
  rarity: CraftChestRarity,
  nowMs: number = Date.now(),
): CraftRarityEventsSummary {
  const rawList: LiveCraftPromoEvent[] =
    snapshot?.promoEvents && snapshot.promoEvents.length > 0
      ? snapshot.promoEvents
      : snapshot?.promoEvent
        ? [snapshot.promoEvent]
        : [];
  const matchingEvents: LiveCraftPromoEvent[] = [];
  const otherRarityEvents: Array<{ event: LiveCraftPromoEvent; rarities: CraftChestRarity[] }> = [];

  for (const ev of rawList) {
    const cd = formatCraftEventCountdown(ev, nowMs);
    if (cd.status === "ended") continue;
    if (!ev.rarities || ev.rarities === "all" || ev.rarities.includes(rarity)) {
      matchingEvents.push(ev);
    } else if (ev.rarities.length > 0) {
      otherRarityEvents.push({ event: ev, rarities: ev.rarities });
    }
  }
  const sortEvents = (a: LiveCraftPromoEvent, b: LiveCraftPromoEvent): number => {
    const ca = formatCraftEventCountdown(a, nowMs);
    const cb = formatCraftEventCountdown(b, nowMs);
    const aUpcoming = ca.status === "upcoming";
    const bUpcoming = cb.status === "upcoming";
    if (aUpcoming !== bUpcoming) return aUpcoming ? 1 : -1;
    const ra = ca.remainingMs ?? Number.MAX_SAFE_INTEGER;
    const rb = cb.remainingMs ?? Number.MAX_SAFE_INTEGER;
    return ra - rb;
  };
  matchingEvents.sort(sortEvents);
  otherRarityEvents.sort((a, b) => sortEvents(a.event, b.event));
  return { matchingEvents, otherRarityEvents };
}

export interface OtherRarityCraftHighlight {
  rarity: CraftChestRarity;
  label: string;
  balance: number | null;
  eventLabel: string | null;
  countdownLabel: string | null;
}

/**
 * Builds compact per-rarity highlights for OTHER Essence rarities (including Common/Set chests)
 * whenever they have rarity-specific promo events, expiring Set timers, or non-zero balances.
 */
export function getOtherRarityCraftHighlights(
  snapshot: LiveCraftSnapshot | null,
  activeRarity: Rarity,
  nowMs: number = Date.now(),
): OtherRarityCraftHighlight[] {
  if (!snapshot) return [];
  const chests = snapshot.chestsByRarity ?? {};
  const { otherRarityEvents } = getCraftEventsForRarity(snapshot, activeRarity, nowMs);
  const out: OtherRarityCraftHighlight[] = [];

  for (const r of CHEST_RARITY_ORDER) {
    if (r === activeRarity) continue;
    const chest = chests[r] ?? null;
    const rarityEvent = otherRarityEvents.find((e) => e.rarities.includes(r))?.event ?? null;
    const setCd =
      chest?.cardSetEndDate
        ? formatCraftEventCountdown({ endDate: chest.cardSetEndDate }, nowMs)
        : null;
    const activeSetTimer = setCd && setCd.status === "active" ? setCd.label : null;
    const eventCd = rarityEvent ? formatCraftEventCountdown(rarityEvent, nowMs) : null;
    const balance = chest?.balance ?? null;

    if (!rarityEvent && !activeSetTimer && (balance === null || balance <= 0)) {
      continue;
    }

    const baseLabel =
      r === "common" && chest?.cardSetName
        ? `Set (${chest.cardSetName})`
        : CHEST_RARITY_LABELS[r];
    const eventLabel = rarityEvent ? (rarityEvent.name || rarityEvent.title || rarityEvent.slug) : null;
    const countdownLabel = eventCd?.label ?? activeSetTimer ?? null;

    out.push({
      rarity: r,
      label: baseLabel,
      balance,
      eventLabel,
      countdownLabel,
    });
  }
  return out;
}
