import type {
  CardRarity,
  CurrentLineupEntry,
  GalleryCard,
  InjuryReportEntry,
  ProjectionSource,
  TeamSlateSchedule,
} from "../shared/types";
import {
  computeTeamOutUsageBoostMap,
  evaluateCardForLineup,
  getFormatStarCap,
  inferFormatFromLeaderboard,
  isCardRarityEligible,
  normalizePlayerName,
  parseCustomProjections,
  rarityFromLeaderboardSlug,
  type ContestScope,
  type EvaluatedLineupCard,
} from "./lineupOptimizerMath";
import type { AllocatedContestLineup } from "./portfolioAllocatorMath";

export type LineupReplacementStatus =
  | "replace_urgent"
  | "replace_upgrade"
  | "in_sync"
  | "new_entry";

export type ReplacementCardFlag = "OUT" | "GTD" | "0G" | "SEALED" | "SOLD";

export interface ReplacementCardDiffItem {
  name: string;
  slug?: string;
  flag?: ReplacementCardFlag | null;
  score?: number;
  gamesInSlate?: number;
  usageBoosted?: boolean;
}

export interface LineupReplacementAdvice {
  entryKey: string;
  status: LineupReplacementStatus;
  matchedSubmittedId: string | null;
  matchedSubmittedName: string | null;
  matchedSubmittedScore: number | null;
  scoreDelta: number | null;
  contestChanged: boolean;
  cardsOut: ReplacementCardDiffItem[];
  cardsIn: ReplacementCardDiffItem[];
  reasons: string[];
  headline: string;
}

export interface UnmatchedSubmittedAlert {
  lineupId: string;
  lineupName: string;
  urgent: boolean;
  reasons: string[];
  currentScore: number;
}

export interface GameweekPlanReplacementReport {
  hasSubmittedLineups: boolean;
  adviceByEntryKey: Record<string, LineupReplacementAdvice>;
  replaceUrgentCount: number;
  replaceUpgradeCount: number;
  inSyncCount: number;
  newEntryCount: number;
  drawerReplaceCount: number;
  unmatchedSubmittedAlerts: UnmatchedSubmittedAlert[];
}

export interface AnalyzePlanReplacementsOptions {
  rarityFilter: CardRarity | "ALL";
  allowedRarities?: CardRarity[] | "ALL";
  projectionSource: ProjectionSource;
  customProjectionsRaw: string;
  injuriesByName: Record<string, InjuryReportEntry>;
  gamesPerTeam: Record<string, number>;
  scheduleByTeam?: Record<string, TeamSlateSchedule>;
  avgMinutesByName?: Record<string, number>;
  usageBoostPctByTeam?: Record<string, number>;
  excludeSubmittedCards: boolean;
}

interface ResolvedStarter {
  name: string;
  normName: string;
  slug: string | null;
  flag: ReplacementCardFlag | null;
  score: number;
  gamesInSlate: number;
}

interface ResolvedSubmittedLineup {
  id: string;
  displayName: string;
  scope: ContestScope;
  starCap: number | null;
  starters: ResolvedStarter[];
  projectedScore: number;
  hasUrgentIssue: boolean;
  urgentReasons: string[];
}

export function getAllocatedEntryKey(entry: AllocatedContestLineup): string {
  return `${entry.contestId}#${entry.entryIndex}`;
}

function formatSlugFallbackName(slug: string): string {
  const parts = slug.split("-").filter(Boolean);
  const nameTokens: string[] = [];
  for (const p of parts) {
    if (/^\d{4}$/.test(p)) break;
    nameTokens.push(p.charAt(0).toUpperCase() + p.slice(1));
  }
  return nameTokens.length > 0 ? nameTokens.join(" ") : slug;
}

function inferSubmittedRarity(entry: CurrentLineupEntry): CardRarity | null {
  const fromSlug = rarityFromLeaderboardSlug(entry.leaderboardSlug);
  if (fromSlug) return fromSlug;
  const normalizedName = `_${entry.leaderboardName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
  return rarityFromLeaderboardSlug(normalizedName);
}

function inferSubmittedScope(entry: CurrentLineupEntry): ContestScope {
  if (entry.contestKind === "arena") return "arena";
  if (entry.seasonScope === "in_season" || entry.seasonScope === "classic") {
    return entry.seasonScope;
  }
  const lower = `${entry.leaderboardName} ${entry.leaderboardSlug} ${entry.name}`.toLowerCase();
  if (lower.includes("arena")) return "arena";
  if (lower.includes("classic")) return "classic";
  return "in_season";
}

function formatSubmittedDisplayName(entry: CurrentLineupEntry): string {
  const raw = (entry.leaderboardName || entry.name || "Submitted Lineup").trim();
  return raw.replace(/\s+/g, " ");
}

function formatFlagReason(item: Pick<ReplacementCardDiffItem, "name" | "flag">): string | null {
  switch (item.flag) {
    case "OUT":
      return `${item.name} is OUT`;
    case "0G":
      return `${item.name} has 0G this GW`;
    case "SEALED":
      return `${item.name} is sealed in Vault`;
    case "SOLD":
      return `${item.name} is no longer in gallery`;
    case "GTD":
      return `${item.name} has GTD injury risk`;
    default:
      return null;
  }
}

function pushUniqueReason(list: string[], text: string | null | undefined, maxLen = 4): void {
  if (!text) return;
  const clean = text.trim();
  if (!clean || list.includes(clean) || list.length >= maxLen) return;
  list.push(clean);
}

function cardMatchesStarter(
  card: GalleryCard,
  starter: ResolvedStarter,
): boolean {
  if (starter.slug && card.slug === starter.slug) return true;
  const normCard = normalizePlayerName(card.playerName);
  return Boolean(normCard && starter.normName && normCard === starter.normName);
}

function isUsageBoosted(ev: EvaluatedLineupCard): boolean {
  return ev.upsideTags.some((tag) => /usage/i.test(tag));
}

function resolveSubmittedLineups(
  currentLineups: CurrentLineupEntry[],
  cards: GalleryCard[],
  options: AnalyzePlanReplacementsOptions,
): ResolvedSubmittedLineup[] {
  const customMap = parseCustomProjections(options.customProjectionsRaw);
  const usageBoostMap =
    options.usageBoostPctByTeam ?? computeTeamOutUsageBoostMap(cards, options.injuriesByName);
  const evalExtra = {
    avgMinutesByName: options.avgMinutesByName,
    usageBoostPctByTeam: usageBoostMap,
  };

  const cardBySlug = new Map<string, GalleryCard>();
  const evalBySlug = new Map<string, EvaluatedLineupCard>();
  const cardsByNormName = new Map<string, GalleryCard[]>();

  for (const card of cards) {
    cardBySlug.set(card.slug, card);
    const ev = evaluateCardForLineup(
      card,
      options.projectionSource,
      customMap,
      options.injuriesByName,
      options.gamesPerTeam,
      options.scheduleByTeam,
      evalExtra,
    );
    evalBySlug.set(card.slug, ev);
    const norm = normalizePlayerName(card.playerName);
    if (norm) {
      const arr = cardsByNormName.get(norm) ?? [];
      arr.push(card);
      cardsByNormName.set(norm, arr);
    }
  }

  const out: ResolvedSubmittedLineup[] = [];
  for (const rawEntry of currentLineups) {
    const slugs = rawEntry.cardSlugs ?? [];
    const names = rawEntry.playerNames ?? [];
    if (slugs.length === 0 && names.length === 0) continue;

    const widened = rawEntry as CurrentLineupEntry & { fixtureState?: string };
    if (widened.fixtureState === "started" || widened.fixtureState === "closed") {
      continue;
    }

    const inferredRarity = inferSubmittedRarity(rawEntry);
    if (
      inferredRarity !== null &&
      !isCardRarityEligible(inferredRarity, options.rarityFilter, options.allowedRarities)
    ) {
      continue;
    }

    const scope = inferSubmittedScope(rawEntry);
    const inferredFormat = inferFormatFromLeaderboard(
      `${rawEntry.leaderboardName} ${rawEntry.leaderboardSlug} ${rawEntry.name}`,
    );
    const starCap =
      typeof rawEntry.starCap === "number" ? rawEntry.starCap : getFormatStarCap(inferredFormat);
    const displayName = formatSubmittedDisplayName(rawEntry);

    const starterCount = Math.max(slugs.length, names.length);
    const starters: ResolvedStarter[] = [];
    const usedSlugs = new Set<string>();

    for (let i = 0; i < starterCount; i += 1) {
      const slug = slugs[i] ?? null;
      const nameHint = names[i] ?? "";
      let matchedCard: GalleryCard | undefined = slug ? cardBySlug.get(slug) : undefined;

      if (!matchedCard && nameHint) {
        const normHint = normalizePlayerName(nameHint);
        const candidates = cardsByNormName.get(normHint) ?? [];
        matchedCard =
          candidates.find(
            (c) =>
              !usedSlugs.has(c.slug) &&
              (inferredRarity === null || c.rarity === inferredRarity),
          ) ??
          candidates.find((c) => !usedSlugs.has(c.slug)) ??
          candidates[0];
      }

      if (!matchedCard) {
        const fallbackName = nameHint.trim() || (slug ? formatSlugFallbackName(slug) : `Slot ${i + 1}`);
        starters.push({
          name: fallbackName,
          normName: normalizePlayerName(fallbackName),
          slug,
          flag: "SOLD",
          score: 0,
          gamesInSlate: 0,
        });
        continue;
      }

      usedSlugs.add(matchedCard.slug);
      const ev = evalBySlug.get(matchedCard.slug)!;
      const hasSchedule = Object.keys(options.gamesPerTeam).length > 0;
      const gamesInSlate = hasSchedule ? ev.gamesInSlate : Math.max(1, ev.gamesInSlate);

      let flag: ReplacementCardFlag | null = null;
      let score = ev.effectiveScore;

      if (matchedCard.sealed) {
        flag = "SEALED";
        score = 0;
      } else if (ev.injuryStatus === "OUT") {
        flag = "OUT";
        score = 0;
      } else if (hasSchedule && ev.gamesInSlate === 0) {
        flag = "0G";
        score = 0;
      } else if (
        ev.injuryStatus === "QUESTIONABLE" ||
        ev.injuryStatus === "DOUBTFUL" ||
        ev.injuryStatus === "DAY_TO_DAY"
      ) {
        flag = "GTD";
      }

      starters.push({
        name: matchedCard.playerName,
        normName: normalizePlayerName(matchedCard.playerName),
        slug: matchedCard.slug,
        flag,
        score: Math.round(score * 10) / 10,
        gamesInSlate,
      });
    }

    const urgentReasons: string[] = [];
    for (const s of starters) {
      if (s.flag === "OUT" || s.flag === "0G" || s.flag === "SEALED" || s.flag === "SOLD") {
        pushUniqueReason(urgentReasons, formatFlagReason(s), 4);
      }
    }

    const projectedScore =
      Math.round(starters.reduce((sum, s) => sum + s.score, 0) * 10) / 10;

    out.push({
      id: rawEntry.id,
      displayName,
      scope,
      starCap,
      starters,
      projectedScore,
      hasUrgentIssue: urgentReasons.length > 0,
      urgentReasons,
    });
  }

  return out;
}

/**
 * Compares every suggested Gameweek Plan lineup (Solid + Free Fills drawer) against the
 * manager's synced upcoming submitted lineups and explains urgent injury/0G/Vault alerts
 * plus stronger bench/market replacement upgrades.
 */
export function analyzePlanReplacements(params: {
  solidEntries: AllocatedContestLineup[];
  drawerEntries: AllocatedContestLineup[];
  currentLineups: CurrentLineupEntry[];
  cards: GalleryCard[];
  options: AnalyzePlanReplacementsOptions;
}): GameweekPlanReplacementReport {
  const { solidEntries, drawerEntries, currentLineups, cards, options } = params;
  const allSuggested = [...solidEntries, ...drawerEntries];
  const drawerKeySet = new Set(drawerEntries.map(getAllocatedEntryKey));
  const resolvedSubmitted = resolveSubmittedLineups(currentLineups, cards, options);

  const adviceByEntryKey: Record<string, LineupReplacementAdvice> = {};
  const hasSubmittedLineups = resolvedSubmitted.length > 0;

  if (!hasSubmittedLineups) {
    for (const entry of allSuggested) {
      const entryKey = getAllocatedEntryKey(entry);
      adviceByEntryKey[entryKey] = {
        entryKey,
        status: "new_entry",
        matchedSubmittedId: null,
        matchedSubmittedName: null,
        matchedSubmittedScore: null,
        scoreDelta: null,
        contestChanged: false,
        cardsOut: [],
        cardsIn: [],
        reasons: [],
        headline: "New lineup entry",
      };
    }
    return {
      hasSubmittedLineups: false,
      adviceByEntryKey,
      replaceUrgentCount: 0,
      replaceUpgradeCount: 0,
      inSyncCount: 0,
      newEntryCount: allSuggested.length,
      drawerReplaceCount: 0,
      unmatchedSubmittedAlerts: [],
    };
  }

  if (options.excludeSubmittedCards) {
    for (const entry of allSuggested) {
      const entryKey = getAllocatedEntryKey(entry);
      adviceByEntryKey[entryKey] = {
        entryKey,
        status: "new_entry",
        matchedSubmittedId: null,
        matchedSubmittedName: null,
        matchedSubmittedScore: null,
        scoreDelta: null,
        contestChanged: false,
        cardsOut: [],
        cardsIn: [],
        reasons: ["Built from remaining unused cards"],
        headline: "New entry (unused cards)",
      };
    }

    const unmatchedSubmittedAlerts: UnmatchedSubmittedAlert[] = resolvedSubmitted
      .filter((sub) => sub.hasUrgentIssue)
      .map((sub) => ({
        lineupId: sub.id,
        lineupName: sub.displayName,
        urgent: true,
        reasons: sub.urgentReasons,
        currentScore: sub.projectedScore,
      }));

    return {
      hasSubmittedLineups: true,
      adviceByEntryKey,
      replaceUrgentCount: 0,
      replaceUpgradeCount: 0,
      inSyncCount: 0,
      newEntryCount: allSuggested.length,
      drawerReplaceCount: 0,
      unmatchedSubmittedAlerts,
    };
  }

  // Greedy 1-to-1 matching between suggested entries and submitted upcoming lineups.
  const solidKeySet = new Set(solidEntries.map(getAllocatedEntryKey));
  interface PairCandidate {
    entryIdx: number;
    subIdx: number;
    score: number;
    overlapCount: number;
    sameScope: boolean;
    sameCap: boolean;
  }

  const pairs: PairCandidate[] = [];
  for (let ei = 0; ei < allSuggested.length; ei += 1) {
    const entry = allSuggested[ei];
    const entryCap = getFormatStarCap(entry.format);
    const isSolid = solidKeySet.has(getAllocatedEntryKey(entry));

    for (let si = 0; si < resolvedSubmitted.length; si += 1) {
      const sub = resolvedSubmitted[si];
      let overlapCount = 0;
      for (const slot of entry.lineup.slots) {
        if (sub.starters.some((s) => cardMatchesStarter(slot.evaluated.card, s))) {
          overlapCount += 1;
        }
      }
      const sameScope = entry.seasonScope === sub.scope;
      const sameCap = entryCap === sub.starCap;
      const pairScore =
        overlapCount * 100 +
        (sameScope ? 25 : 0) +
        (sameCap ? 20 : 0) +
        (isSolid ? 5 : 0);

      pairs.push({
        entryIdx: ei,
        subIdx: si,
        score: pairScore,
        overlapCount,
        sameScope,
        sameCap,
      });
    }
  }

  pairs.sort(
    (a, b) => b.score - a.score || b.overlapCount - a.overlapCount || a.entryIdx - b.entryIdx,
  );

  const matchedSubByEntry = new Map<number, number>();
  const usedEntries = new Set<number>();
  const usedSubs = new Set<number>();

  // Pass 1: genuine lineup matches (2+ shared players OR same contest with >= 1 shared player).
  // Never pair 0-overlap unsubmitted / Free Fill entries with unrelated submitted lineups!
  for (const p of pairs) {
    if (p.overlapCount < 2 && !(p.overlapCount >= 1 && p.sameScope && p.sameCap)) {
      continue;
    }
    if (usedEntries.has(p.entryIdx) || usedSubs.has(p.subIdx)) continue;
    usedEntries.add(p.entryIdx);
    usedSubs.add(p.subIdx);
    matchedSubByEntry.set(p.entryIdx, p.subIdx);
  }

  // Pass 2 (full-overhaul fallback): only match an unmatched Solid entry against an unmatched
  // same-contest submitted lineup if that submitted lineup has an urgent injury/0G/Vault issue OR
  // the Solid entry meaningfully beats it (+2.5 pts) - never match weaker 0-overlap Free Fills.
  for (const p of pairs) {
    const entry = allSuggested[p.entryIdx];
    const entryKey = getAllocatedEntryKey(entry);
    if (!solidKeySet.has(entryKey)) continue;
    if (!p.sameScope || !p.sameCap) continue;
    const sub = resolvedSubmitted[p.subIdx];
    const isMeaningfulOverhaul =
      sub.hasUrgentIssue || entry.lineup.totalScore >= sub.projectedScore + 2.5;
    if (!isMeaningfulOverhaul) continue;
    if (usedEntries.has(p.entryIdx) || usedSubs.has(p.subIdx)) continue;
    usedEntries.add(p.entryIdx);
    usedSubs.add(p.subIdx);
    matchedSubByEntry.set(p.entryIdx, p.subIdx);
  }

  let replaceUrgentCount = 0;
  let replaceUpgradeCount = 0;
  let inSyncCount = 0;
  let newEntryCount = 0;
  let drawerReplaceCount = 0;

  for (let ei = 0; ei < allSuggested.length; ei += 1) {
    const entry = allSuggested[ei];
    const entryKey = getAllocatedEntryKey(entry);
    const subIdx = matchedSubByEntry.get(ei);

    if (subIdx === undefined) {
      newEntryCount += 1;
      adviceByEntryKey[entryKey] = {
        entryKey,
        status: "new_entry",
        matchedSubmittedId: null,
        matchedSubmittedName: null,
        matchedSubmittedScore: null,
        scoreDelta: null,
        contestChanged: false,
        cardsOut: [],
        cardsIn: [],
        reasons: ["Additional lineup not yet submitted"],
        headline: "New lineup entry",
      };
      continue;
    }

    const sub = resolvedSubmitted[subIdx];
    const entryCap = getFormatStarCap(entry.format);
    const contestChanged = entry.seasonScope !== sub.scope || entryCap !== sub.starCap;
    const scoreDelta = Math.round((entry.lineup.totalScore - sub.projectedScore) * 10) / 10;

    const cardsOut: ReplacementCardDiffItem[] = [];
    for (const starter of sub.starters) {
      const stillPresent = entry.lineup.slots.some((slot) =>
        cardMatchesStarter(slot.evaluated.card, starter),
      );
      if (!stillPresent) {
        cardsOut.push({
          name: starter.name,
          ...(starter.slug ? { slug: starter.slug } : {}),
          flag: starter.flag,
          score: starter.score,
          gamesInSlate: starter.gamesInSlate,
        });
      }
    }

    const cardsIn: ReplacementCardDiffItem[] = [];
    for (const slot of entry.lineup.slots) {
      const alreadyInSub = sub.starters.some((s) =>
        cardMatchesStarter(slot.evaluated.card, s),
      );
      if (!alreadyInSub) {
        cardsIn.push({
          name: slot.evaluated.card.playerName,
          slug: slot.evaluated.card.slug,
          flag: null,
          score: Math.round(slot.slotScore * 10) / 10,
          gamesInSlate: slot.evaluated.gamesInSlate,
          usageBoosted: isUsageBoosted(slot.evaluated),
        });
      }
    }

    const urgentOut = cardsOut.filter(
      (c) =>
        c.flag === "OUT" ||
        c.flag === "0G" ||
        c.flag === "SEALED" ||
        c.flag === "SOLD",
    );
    const gtdOut = cardsOut.filter((c) => c.flag === "GTD");
    const hasChanges = cardsOut.length > 0 || cardsIn.length > 0 || contestChanged;
    const isUrgent = urgentOut.length > 0 || (sub.hasUrgentIssue && hasChanges);

    const reasons: string[] = [];
    let status: LineupReplacementStatus;
    let headline: string;

    if (isUrgent) {
      status = "replace_urgent";
      for (const c of urgentOut) {
        pushUniqueReason(reasons, formatFlagReason(c));
      }
      for (const ur of sub.urgentReasons) {
        pushUniqueReason(reasons, ur);
      }
      if (scoreDelta >= 1.5) {
        pushUniqueReason(reasons, `+${scoreDelta.toFixed(1)} proj pts vs current lineup`);
      }
      const usageIn = cardsIn.find((c) => c.usageBoosted);
      if (usageIn) {
        pushUniqueReason(reasons, `${usageIn.name} gets teammate-OUT usage boost`);
      }
      if (contestChanged) {
        pushUniqueReason(reasons, `Switch contest to ${entry.label}`);
      }
      headline = `Replace ${sub.displayName} · Urgent`;
      replaceUrgentCount += 1;
      if (drawerKeySet.has(entryKey)) drawerReplaceCount += 1;
    } else if (
      (cardsOut.length > 0 && scoreDelta >= 2.5) ||
      (gtdOut.length > 0 && scoreDelta >= 0.5) ||
      (contestChanged && scoreDelta >= 0)
    ) {
      status = "replace_upgrade";
      if (gtdOut.length > 0) {
        pushUniqueReason(reasons, `Avoids GTD risk on ${gtdOut[0].name}`);
      }
      if (cardsOut.length > 0 && scoreDelta >= 2.5) {
        pushUniqueReason(reasons, `Stronger lineup available (+${scoreDelta.toFixed(1)} proj pts)`);
      }
      const usageIn = cardsIn.find((c) => c.usageBoosted);
      if (usageIn) {
        pushUniqueReason(reasons, `${usageIn.name} gets teammate-OUT usage boost`);
      }
      const maxInGames = cardsIn.reduce(
        (m, c) => Math.max(m, c.gamesInSlate ?? 0),
        0,
      );
      const healthyOutGames = cardsOut
        .map((c) => c.gamesInSlate ?? 0)
        .filter((g) => g >= 1);
      const minOutGames =
        healthyOutGames.length > 0 ? Math.min(...healthyOutGames) : 0;
      if (minOutGames >= 1 && maxInGames > minOutGames) {
        pushUniqueReason(
          reasons,
          `Better game schedule (${maxInGames}G vs ${minOutGames}G)`,
        );
      }
      if (contestChanged) {
        pushUniqueReason(reasons, `Higher EV in ${entry.label} vs ${sub.displayName}`);
      }
      headline =
        scoreDelta >= 0.5
          ? `Replace ${sub.displayName} (+${scoreDelta.toFixed(1)} pts)`
          : `Move ${sub.displayName} to ${entry.label}`;
      replaceUpgradeCount += 1;
      if (drawerKeySet.has(entryKey)) drawerReplaceCount += 1;
    } else if (
      (cardsOut.length === 0 && cardsIn.length === 0 && !contestChanged) ||
      (cardsOut.length <= 1 && Math.abs(scoreDelta) < 2.5 && !contestChanged)
    ) {
      status = "in_sync";
      headline = `Matches ${sub.displayName}`;
      if (cardsOut.length === 0 && !contestChanged) {
        pushUniqueReason(reasons, "All 5 starters match your submitted lineup");
      } else {
        pushUniqueReason(
          reasons,
          `Matches ${sub.displayName} (projected diff within 2.5 pts)`,
        );
      }
      inSyncCount += 1;
    } else {
      newEntryCount += 1;
      adviceByEntryKey[entryKey] = {
        entryKey,
        status: "new_entry",
        matchedSubmittedId: null,
        matchedSubmittedName: null,
        matchedSubmittedScore: null,
        scoreDelta: null,
        contestChanged: false,
        cardsOut: [],
        cardsIn: [],
        reasons: ["Additional lineup not yet submitted"],
        headline: "New lineup entry",
      };
      continue;
    }

    adviceByEntryKey[entryKey] = {
      entryKey,
      status,
      matchedSubmittedId: sub.id,
      matchedSubmittedName: sub.displayName,
      matchedSubmittedScore: sub.projectedScore,
      scoreDelta,
      contestChanged,
      cardsOut,
      cardsIn,
      reasons,
      headline,
    };
  }

  const unmatchedSubmittedAlerts: UnmatchedSubmittedAlert[] = [];
  for (let si = 0; si < resolvedSubmitted.length; si += 1) {
    if (usedSubs.has(si)) continue;
    const sub = resolvedSubmitted[si];
    if (sub.hasUrgentIssue) {
      unmatchedSubmittedAlerts.push({
        lineupId: sub.id,
        lineupName: sub.displayName,
        urgent: true,
        reasons: sub.urgentReasons,
        currentScore: sub.projectedScore,
      });
    } else if (allSuggested.length > 0) {
      unmatchedSubmittedAlerts.push({
        lineupId: sub.id,
        lineupName: sub.displayName,
        urgent: false,
        reasons: ["Cards reallocated across your updated Gameweek Plan"],
        currentScore: sub.projectedScore,
      });
    }
  }

  return {
    hasSubmittedLineups: true,
    adviceByEntryKey,
    replaceUrgentCount,
    replaceUpgradeCount,
    inSyncCount,
    newEntryCount,
    drawerReplaceCount,
    unmatchedSubmittedAlerts,
  };
}
