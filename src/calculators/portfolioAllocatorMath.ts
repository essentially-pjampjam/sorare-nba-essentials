import { LINEUP_FORMAT_TARGETS } from "../shared/constants";
import { findCompetitionRule } from "../shared/gameRules";
import { withCutoffUncertainty } from "./cutoffForecastMath";
import { MODEL, singleGameCv } from "./modelTuning";
import type {
  CardRarity,
  GalleryCard,
  LeaderboardBenchmark,
  LineupFormat,
  TeamSlateSchedule,
} from "../shared/types";
import {
  buildContestThresholds,
  estimateTierRewardEv,
  evaluateContestEv,
  probabilityAtLeast,
} from "./entryEvMath";
import {
  defaultMaxPerTeam,
  findBenchmarkForFormat,
  generateTopLineups,
  getCompetitionEntryLimit,
  getFormatStarCap,
  type AutoBuildOptions,
  type ContestScope,
  type EvaluatedLineupCard,
  type SuggestedLineup,
} from "./lineupOptimizerMath";

export interface AllocatorContestSpec {
  id: string;
  format: LineupFormat;
  scope: ContestScope;
  label: string;
  minInSeasonCards: number;
  energyCost: number;
}

const ALLOCATOR_CONTEST_BASE: ReadonlyArray<Pick<AllocatorContestSpec, "id" | "format" | "scope"> & { name: string }> = [
  { id: "in_season_champion", format: "champion_16", scope: "in_season", name: "In-Season Champion" },
  { id: "in_season_contender", format: "contender_11", scope: "in_season", name: "In-Season Contender" },
  { id: "classic_champion", format: "champion_16", scope: "classic", name: "Classic Champion" },
  { id: "classic_contender", format: "contender_11", scope: "classic", name: "Classic Contender" },
  { id: "arena_contender", format: "arena_contender_12", scope: "arena", name: "Arena Contender" },
  { id: "arena_champion", format: "arena_champion_15", scope: "arena", name: "Arena Champion" },
  { id: "arena_uncapped", format: "uncapped", scope: "arena", name: "Arena Uncapped" },
];

/** Contests the plan fills. Caps, In-Season minimums and entry costs come live from Sorare. */
export function getAllocatorContests(rarity?: CardRarity): AllocatorContestSpec[] {
  return ALLOCATOR_CONTEST_BASE.map(({ id, format, scope, name }) => {
    const rule = findCompetitionRule({ format, scope, rarity });
    return {
      id,
      format,
      scope,
      label: rule?.starCap ? `${name} ${rule.starCap}★` : name,
      minInSeasonCards: rule?.minInSeason ?? 0,
      energyCost: rule?.entryCost ?? 0,
    };
  });
}

export type PortfolioAllocatorOptions = Omit<
  AutoBuildOptions,
  | "format"
  | "maxLineups"
  | "disjointAcrossLineups"
  | "minInSeasonCards"
  | "inSeasonOnly"
  | "benchmarkSeasonScope"
> & {
  includeArena?: boolean;
  arenaEnergyBudget?: number | null;
  maxLineups?: number;
  lobbyRarity?: CardRarity;
};

export type LineupConfidenceTier = "strong" | "solid" | "long_shot";

export type UnusedBenchReason =
  | "all_placed"
  | "fewer_than_5_left"
  | "free_caps_full"
  | "cap_or_season_unfit"
  | "duplicate_players_only";

export interface AllocatedContestLineup {
  contestId: string;
  format: LineupFormat;
  seasonScope: ContestScope;
  label: string;
  entryIndex: number;
  energyCost: number;
  lineup: SuggestedLineup;
  cashProb: number;
  moneyProb: number | null;
  top20Prob: number;
  podiumProb: number;
  grossEvScore: number;
  netEvScore: number;
  viable: boolean;
  tier: LineupConfidenceTier;
  isFreeFill?: boolean;
  expectedCashUsd: number;
  expectedEssence: number;
  paidCutoffScore: number;
  cashCutoffScore: number | null;
  fieldPaidPct: number | undefined;
  totalEntries: number | undefined;
}

export interface GameweekPortfolioPlan {
  planId: string;
  label: string;
  lineupCount: number;
  cardsUsedCount: number;
  unusedActiveCardsCount: number;
  totalProjectedPts: number;
  totalGrossEvScore: number;
  totalNetEvScore: number;
  expectedRewardsCount: number;
  atLeastOneRewardPct: number;
  atLeastOneCashPct: number;
  totalExpectedCashUsd: number;
  totalExpectedEssence: number;
  totalArenaEnergyCost: number;
  entries: AllocatedContestLineup[];
  fillEntries: AllocatedContestLineup[];
  solidEntries: AllocatedContestLineup[];
  longShotEntries: AllocatedContestLineup[];
  promotedFallback: boolean;
  fullRosterCardsUsedCount: number;
  unusedActiveCards: EvaluatedLineupCard[];
  unusedBenchReason: UnusedBenchReason;
  whyBetterThanSingle: string | null;
}

export interface GameweekPortfolioPlanReport {
  recommendedPlan: GameweekPortfolioPlan | null;
  bestSinglePlan: GameweekPortfolioPlan | null;
  alternativePlans: GameweekPortfolioPlan[];
  activeCardCount: number;
  inSeasonCardCount: number;
  maxFeasibleLineups: number;
  summary: string;
}

interface InternalScoredSlot {
  contest: AllocatorContestSpec;
  cards: EvaluatedLineupCard[];
  lineup: SuggestedLineup;
  evaluatedEntry: AllocatedContestLineup;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function resolveLobbyRarity(options: PortfolioAllocatorOptions): CardRarity {
  if (options.lobbyRarity) return options.lobbyRarity;
  if (options.rarityFilter && options.rarityFilter !== "ALL") return options.rarityFilter;
  return "limited";
}

/**
 * Contest-calibrated confidence tier:
 * - `strong`: >= 45% reward odds OR viable Arena entry (beats the pod energy hurdle)
 * - `solid`: >= 25% In-Season OR >= 15% Classic reward odds
 * - `long_shot`: free 0-Energy Pro entries below solid thresholds
 */
export function classifyAllocatedLineupTier(
  entry: Pick<AllocatedContestLineup, "seasonScope" | "cashProb" | "energyCost" | "viable">,
): LineupConfidenceTier {
  if (entry.seasonScope === "arena" && entry.viable) return "strong";
  if (entry.cashProb >= MODEL.confidence.strong) return "strong";
  if (entry.seasonScope === "in_season" && entry.cashProb >= MODEL.confidence.solidInSeason) return "solid";
  if (entry.seasonScope === "classic" && entry.cashProb >= MODEL.confidence.solidClassic) return "solid";
  return "long_shot";
}

function getArenaEnergyHurdle(energyCost: number): { hurdleCashPct: number; penalty: number } {
  if (energyCost <= 0) return { hurdleCashPct: 0, penalty: 0 };
  const hurdleCashPct = energyCost <= 75 ? 45 : energyCost <= 150 ? 48 : 50;
  return { hurdleCashPct, penalty: hurdleCashPct * 1.15 };
}

function evaluateAllocatedLineup(
  contest: AllocatorContestSpec,
  lineup: SuggestedLineup,
  benchmarks: LeaderboardBenchmark[] | undefined,
  ageFilter: AutoBuildOptions["ageFilter"],
  entryIndex: number,
): AllocatedContestLineup {
  const bm = findBenchmarkForFormat(
    benchmarks,
    contest.format,
    contest.scope,
    ageFilter ?? "all",
  );
  const targets = LINEUP_FORMAT_TARGETS[contest.format];
  const thresholds = buildContestThresholds({
    paidCutoffScore: bm?.paidCutoffScore,
    top20Score: bm?.top20Score,
    podiumScore: bm?.podiumScore,
    top1Score: bm?.top1Score,
    fallbackCash: targets.essenceTarget,
    fallbackTop20: targets.tier1Target,
    fallbackPodium: targets.podiumTarget,
  });

  const sd =
    typeof lineup.stdDev === "number" && Number.isFinite(lineup.stdDev) && lineup.stdDev > 0
      ? withCutoffUncertainty(lineup.stdDev, bm)
      : 0;
  const ev = evaluateContestEv(lineup.totalScore, sd, thresholds);
  const tierEv =
    bm?.rewardTiers?.length
      ? estimateTierRewardEv({
          mean: lineup.totalScore,
          sd,
          paidPlaces: bm.paidPlaces,
          paidCutoffScore: thresholds.cashScore,
          podiumScore: thresholds.podiumScore,
          top1Score: bm.top1Score,
          rewardTiers: bm.rewardTiers,
        })
      : null;

  const cashCut = bm?.cashCutoffScore;
  const moneyProb =
    typeof cashCut === "number" && Number.isFinite(cashCut) && cashCut > 0
      ? round1(Math.min(ev.cashProb, probabilityAtLeast(lineup.totalScore, sd, cashCut)))
      : null;

  const grossEvScore = ev.expectedValueScore;
  let netEvScore = grossEvScore;
  let viable = ev.viable && lineup.slots.length === 5;

  if (contest.energyCost > 0) {
    const { hurdleCashPct, penalty } = getArenaEnergyHurdle(contest.energyCost);
    if (ev.cashProb >= hurdleCashPct && lineup.slots.length === 5) {
      netEvScore = Math.max(0.1, round1(grossEvScore - penalty));
      viable = true;
    } else {
      netEvScore = round1(grossEvScore - penalty);
      viable = false;
    }
  }

  const cashCutoffScore =
    typeof cashCut === "number" && Number.isFinite(cashCut) && cashCut > 0 ? cashCut : null;
  const tier = classifyAllocatedLineupTier({
    seasonScope: contest.scope,
    cashProb: ev.cashProb,
    energyCost: contest.energyCost,
    viable,
  });

  return {
    contestId: contest.id,
    format: contest.format,
    seasonScope: contest.scope,
    label: contest.label,
    entryIndex,
    energyCost: contest.energyCost,
    lineup,
    cashProb: ev.cashProb,
    moneyProb,
    top20Prob: ev.top20Prob,
    podiumProb: ev.podiumProb,
    grossEvScore,
    netEvScore,
    viable,
    tier,
    expectedCashUsd: tierEv?.expectedCashUsd ?? 0,
    expectedEssence: tierEv?.expectedEssence ?? 0,
    paidCutoffScore: thresholds.cashScore,
    cashCutoffScore,
    fieldPaidPct: bm?.rewardWinRatePct ?? lineup.odds.fieldPaidPct,
    totalEntries: bm?.podSize ?? bm?.totalEntries ?? lineup.odds.totalEntries,
  };
}

function buildQuickVarianceAndScore(
  cards: EvaluatedLineupCard[],
  scheduleByTeam: Record<string, TeamSlateSchedule> | undefined,
): { totalScore: number; totalStars: number; stdDev: number } {
  let totalScore = 0;
  let totalStars = 0;
  for (let i = 0; i < cards.length; i += 1) {
    totalScore += cards[i].effectiveScore;
    totalStars += cards[i].card.starCost;
  }

  const sigmas = cards.map((c) => Math.max(4, c.effectiveScore * (c.cv || singleGameCv(c.effectiveScore))));
  let variance = 0;
  for (let i = 0; i < cards.length; i += 1) {
    variance += sigmas[i] * sigmas[i];
    for (let j = i + 1; j < cards.length; j += 1) {
      const ta = cards[i].card.teamSlug;
      const tb = cards[j].card.teamSlug;
      let rho = 0;
      if (ta && tb && ta === tb) rho = MODEL.correlation.teammates;
      else if (ta && tb && scheduleByTeam?.[ta]?.abbr && scheduleByTeam?.[tb]?.abbr) {
        const aAbbr = scheduleByTeam[ta].abbr.toUpperCase();
        const bAbbr = scheduleByTeam[tb].abbr.toUpperCase();
        const matchesOpponent =
          scheduleByTeam[ta].matchups.some((m) => m.toUpperCase().includes(bAbbr)) ||
          scheduleByTeam[tb].matchups.some((m) => m.toUpperCase().includes(aAbbr));
        if (matchesOpponent) rho = MODEL.correlation.opponents;
      }
      variance += 2 * rho * sigmas[i] * sigmas[j];
    }
  }

  return {
    totalScore: round1(totalScore),
    totalStars: round1(totalStars),
    stdDev: round2(Math.sqrt(Math.max(0, variance))),
  };
}

function isLegalFiveCardCombo(
  cards: EvaluatedLineupCard[],
  contest: AllocatorContestSpec,
  maxPerTeam: number,
): boolean {
  if (cards.length !== 5) return false;
  const starCap = getFormatStarCap(contest.format);
  let stars = 0;
  let inSeasonCount = 0;
  const players = new Set<string>();
  const teamCounts = new Map<string, number>();

  for (let i = 0; i < cards.length; i += 1) {
    const c = cards[i].card;
    if (players.has(c.playerSlug)) return false;
    players.add(c.playerSlug);
    stars += c.starCost;
    if (c.inSeasonEligible) inSeasonCount += 1;
    if (maxPerTeam > 0 && c.teamSlug) {
      const nextTeam = (teamCounts.get(c.teamSlug) ?? 0) + 1;
      if (nextTeam > maxPerTeam) return false;
      teamCounts.set(c.teamSlug, nextTeam);
    }
  }

  if (starCap !== null && stars > starCap + 1e-6) return false;
  if (inSeasonCount < contest.minInSeasonCards) return false;
  return true;
}

function rebuildSuggestedLineupFromCards(
  base: SuggestedLineup,
  cards: EvaluatedLineupCard[],
  scheduleByTeam: Record<string, TeamSlateSchedule> | undefined,
  benchmarks: LeaderboardBenchmark[] | undefined,
  contest: AllocatorContestSpec,
  ageFilter: AutoBuildOptions["ageFilter"],
): SuggestedLineup {
  const sorted = [...cards].sort((a, b) => b.effectiveScore - a.effectiveScore);
  const { totalScore, totalStars, stdDev } = buildQuickVarianceAndScore(sorted, scheduleByTeam);
  const bm = findBenchmarkForFormat(benchmarks, contest.format, contest.scope, ageFilter ?? "all");
  const targets = LINEUP_FORMAT_TARGETS[contest.format];
  const essenceTarget =
    bm?.paidCutoffScore !== null && bm?.paidCutoffScore !== undefined
      ? Math.round(bm.paidCutoffScore)
      : targets.essenceTarget;
  const tier1Target =
    bm?.paidCutoffScore !== null && bm?.paidCutoffScore !== undefined
      ? Math.round(bm.top5Score ?? bm.top20Score ?? bm.paidCutoffScore * 1.18)
      : targets.tier1Target;
  const podiumTarget =
    bm?.paidCutoffScore !== null && bm?.paidCutoffScore !== undefined
      ? Math.round(bm.podiumScore ?? bm.top1Score ?? bm.paidCutoffScore * 1.35)
      : targets.podiumTarget;
  const starCap = getFormatStarCap(contest.format);

  return {
    ...base,
    slots: sorted.map((ev) => ({
      slotLabel: ev.card.positions.includes("basketball_guard")
        ? "G"
        : ev.card.positions.includes("basketball_forward")
          ? "F"
          : ev.card.positions.includes("basketball_center")
            ? "C"
            : "FLEX",
      evaluated: ev,
      isCaptainOrMvp: false,
      slotScore: ev.effectiveScore,
    })),
    totalScore,
    totalStars,
    capUsed: starCap !== null ? totalStars : sorted.reduce((s, e) => s + (e.card.l10 ?? 0), 0),
    inSeasonCount: sorted.filter((e) => e.card.inSeasonEligible).length,
    hasInjuryRisk: sorted.some((e) => e.injuryStatus !== "ACTIVE"),
    stdDev,
    variance: round2(stdDev * stdDev),
    odds: {
      ...base.odds,
      essenceTarget,
      essencePct: Math.round(probabilityAtLeast(totalScore, stdDev, essenceTarget)),
      tier1Target,
      tier1Pct: Math.round(probabilityAtLeast(totalScore, stdDev, tier1Target)),
      podiumTarget,
      podiumPct: Math.round(probabilityAtLeast(totalScore, stdDev, podiumTarget)),
      estRank: undefined,
      topPercentilePct: undefined,
    },
  };
}

/**
 * Improves a disjoint multi-lineup plan using:
 * 1) 1-for-1 swaps between lineups,
 * 2) bench-to-lineup upgrades from unused active cards, and
 * 3) 2-for-2 star-cap rebalancing across different cap tiers (e.g., 16★ vs 11★).
 * Accepts moves ONLY if combined portfolio Net EV strictly improves.
 */
function refineDisjointPortfolioBySwaps(
  entries: AllocatedContestLineup[],
  activePool: EvaluatedLineupCard[],
  contestMap: Map<string, AllocatorContestSpec>,
  options: PortfolioAllocatorOptions,
): AllocatedContestLineup[] {
  if (entries.length === 0) return entries;
  const maxPerTeam =
    options.maxPerTeam === undefined ? defaultMaxPerTeam() : (options.maxPerTeam ?? 0);

  const states: InternalScoredSlot[] = entries.map((e) => ({
    contest: contestMap.get(e.contestId)!,
    cards: e.lineup.slots.map((s) => s.evaluated),
    lineup: e.lineup,
    evaluatedEntry: e,
  }));

  const usedSlugs = new Set<string>();
  for (const st of states) {
    for (const ev of st.cards) usedSlugs.add(ev.card.slug);
  }
  const bench = activePool.filter((ev) => !usedSlugs.has(ev.card.slug));

  const scoreCardsForState = (
    state: InternalScoredSlot,
    candidateCards: EvaluatedLineupCard[],
  ): AllocatedContestLineup | null => {
    if (!isLegalFiveCardCombo(candidateCards, state.contest, maxPerTeam)) return null;
    const updatedLineup = rebuildSuggestedLineupFromCards(
      state.lineup,
      candidateCards,
      options.scheduleByTeam,
      options.benchmarks,
      state.contest,
      options.ageFilter,
    );
    return evaluateAllocatedLineup(
      state.contest,
      updatedLineup,
      options.benchmarks,
      options.ageFilter,
      state.evaluatedEntry.entryIndex,
    );
  };

  for (let pass = 0; pass < 3; pass += 1) {
    let improved = false;

    // 1. Cross-lineup 1-for-1 swaps
    for (let a = 0; a < states.length; a += 1) {
      for (let b = a + 1; b < states.length; b += 1) {
        const stA = states[a];
        const stB = states[b];
        const baseEv = stA.evaluatedEntry.netEvScore + stB.evaluatedEntry.netEvScore;
        let bestGain = 0.05;
        let bestMove: {
          i: number;
          j: number;
          evA: AllocatedContestLineup;
          evB: AllocatedContestLineup;
          cardsA: EvaluatedLineupCard[];
          cardsB: EvaluatedLineupCard[];
        } | null = null;

        for (let i = 0; i < 5; i += 1) {
          for (let j = 0; j < 5; j += 1) {
            if (stA.cards[i].card.slug === stB.cards[j].card.slug) continue;
            const nextA = [...stA.cards];
            const nextB = [...stB.cards];
            nextA[i] = stB.cards[j];
            nextB[j] = stA.cards[i];
            const evA = scoreCardsForState(stA, nextA);
            if (!evA) continue;
            const evB = scoreCardsForState(stB, nextB);
            if (!evB) continue;
            const gain = evA.netEvScore + evB.netEvScore - baseEv;
            if (gain > bestGain) {
              bestGain = gain;
              bestMove = { i, j, evA, evB, cardsA: nextA, cardsB: nextB };
            }
          }
        }

        if (bestMove) {
          stA.cards = bestMove.cardsA;
          stA.lineup = bestMove.evA.lineup;
          stA.evaluatedEntry = bestMove.evA;
          stB.cards = bestMove.cardsB;
          stB.lineup = bestMove.evB.lineup;
          stB.evaluatedEntry = bestMove.evB;
          improved = true;
        }
      }
    }

    // 2. Unused bench-to-lineup upgrades
    if (bench.length > 0) {
      for (let a = 0; a < states.length; a += 1) {
        const st = states[a];
        const baseEv = st.evaluatedEntry.netEvScore;
        let bestGain = 0.05;
        let bestBenchSwap: {
          slotIdx: number;
          benchIdx: number;
          nextCards: EvaluatedLineupCard[];
          nextEv: AllocatedContestLineup;
        } | null = null;

        const maxBenchCheck = Math.min(bench.length, 30);
        for (let bi = 0; bi < maxBenchCheck; bi += 1) {
          const bCard = bench[bi];
          for (let si = 0; si < 5; si += 1) {
            if (bCard.effectiveScore <= st.cards[si].effectiveScore && bCard.card.starCost >= st.cards[si].card.starCost) {
              continue;
            }
            const nextCards = [...st.cards];
            nextCards[si] = bCard;
            const nextEv = scoreCardsForState(st, nextCards);
            if (!nextEv) continue;
            const gain = nextEv.netEvScore - baseEv;
            if (gain > bestGain) {
              bestGain = gain;
              bestBenchSwap = { slotIdx: si, benchIdx: bi, nextCards, nextEv };
            }
          }
        }

        if (bestBenchSwap) {
          const evicted = st.cards[bestBenchSwap.slotIdx];
          bench[bestBenchSwap.benchIdx] = evicted;
          st.cards = bestBenchSwap.nextCards;
          st.lineup = bestBenchSwap.nextEv.lineup;
          st.evaluatedEntry = bestBenchSwap.nextEv;
          improved = true;
        }
      }
    }

    // 3. 2-for-2 cross-lineup star-cap rebalancing across unequal cap tiers (e.g. 16★ <-> 11★)
    for (let a = 0; a < states.length; a += 1) {
      for (let b = a + 1; b < states.length; b += 1) {
        const stA = states[a];
        const stB = states[b];
        if (getFormatStarCap(stA.contest.format) === getFormatStarCap(stB.contest.format)) {
          continue;
        }
        const baseEv = stA.evaluatedEntry.netEvScore + stB.evaluatedEntry.netEvScore;
        let bestGain = 0.25;
        let bestRebalance: {
          evA: AllocatedContestLineup;
          evB: AllocatedContestLineup;
          cardsA: EvaluatedLineupCard[];
          cardsB: EvaluatedLineupCard[];
        } | null = null;

        let checks = 0;
        for (let i1 = 0; i1 < 4 && checks < 20; i1 += 1) {
          for (let i2 = i1 + 1; i2 < 5 && checks < 20; i2 += 1) {
            for (let j1 = 0; j1 < 4 && checks < 20; j1 += 1) {
              for (let j2 = j1 + 1; j2 < 5 && checks < 20; j2 += 1) {
                const pairStarsA = stA.cards[i1].card.starCost + stA.cards[i2].card.starCost;
                const pairStarsB = stB.cards[j1].card.starCost + stB.cards[j2].card.starCost;
                if (Math.abs(pairStarsA - pairStarsB) < 1) continue;
                checks += 1;
                const nextA = [...stA.cards];
                const nextB = [...stB.cards];
                nextA[i1] = stB.cards[j1];
                nextA[i2] = stB.cards[j2];
                nextB[j1] = stA.cards[i1];
                nextB[j2] = stA.cards[i2];
                const evA = scoreCardsForState(stA, nextA);
                if (!evA) continue;
                const evB = scoreCardsForState(stB, nextB);
                if (!evB) continue;
                const gain = evA.netEvScore + evB.netEvScore - baseEv;
                if (gain > bestGain) {
                  bestGain = gain;
                  bestRebalance = { evA, evB, cardsA: nextA, cardsB: nextB };
                }
              }
            }
          }
        }

        if (bestRebalance) {
          stA.cards = bestRebalance.cardsA;
          stA.lineup = bestRebalance.evA.lineup;
          stA.evaluatedEntry = bestRebalance.evA;
          stB.cards = bestRebalance.cardsB;
          stB.lineup = bestRebalance.evB.lineup;
          stB.evaluatedEntry = bestRebalance.evB;
          improved = true;
        }
      }
    }

    if (!improved) break;
  }

  return states.map((s) => s.evaluatedEntry);
}

function summarizeContestMultisetLabel(entries: AllocatedContestLineup[]): string {
  const counts = new Map<string, { label: string; count: number }>();
  for (const e of entries) {
    const prev = counts.get(e.contestId);
    if (prev) prev.count += 1;
    else counts.set(e.contestId, { label: e.label, count: 1 });
  }
  return Array.from(counts.values())
    .map((item) => (item.count > 1 ? `${item.count}× ${item.label}` : item.label))
    .join(" + ");
}

function buildPlanFromEntries(
  entries: AllocatedContestLineup[],
  activeCardCount: number,
  bestSinglePlan: GameweekPortfolioPlan | null,
): GameweekPortfolioPlan {
  const ordered = [...entries].sort((a, b) => b.netEvScore - a.netEvScore || b.cashProb - a.cashProb);
  const planId = ordered.map((e) => `${e.contestId}#${e.entryIndex}`).join("+");
  const label = summarizeContestMultisetLabel(ordered);
  const cardsUsedCount = ordered.reduce((s, e) => s + e.lineup.slots.length, 0);
  const totalProjectedPts = round1(ordered.reduce((s, e) => s + e.lineup.totalScore, 0));
  const totalGrossEvScore = round1(ordered.reduce((s, e) => s + e.grossEvScore, 0));
  const totalNetEvScore = round1(ordered.reduce((s, e) => s + e.netEvScore, 0));
  const expectedRewardsCount = round2(ordered.reduce((s, e) => s + e.cashProb / 100, 0));
  const missAllReward = ordered.reduce((prod, e) => prod * (1 - Math.min(99.9, e.cashProb) / 100), 1);
  const atLeastOneRewardPct = ordered.length > 0 ? round1((1 - missAllReward) * 100) : 0;

  const cashEntries = ordered.filter((e) => e.moneyProb !== null);
  const missAllCash = cashEntries.reduce(
    (prod, e) => prod * (1 - Math.min(99.9, e.moneyProb ?? 0) / 100),
    1,
  );
  const atLeastOneCashPct = cashEntries.length > 0 ? round1((1 - missAllCash) * 100) : 0;
  const totalExpectedCashUsd = round2(ordered.reduce((s, e) => s + e.expectedCashUsd, 0));
  const totalExpectedEssence = round1(ordered.reduce((s, e) => s + e.expectedEssence, 0));
  const totalArenaEnergyCost = ordered.reduce((s, e) => s + e.energyCost, 0);

  let whyBetterThanSingle: string | null = null;
  if (ordered.length > 1 && bestSinglePlan) {
    const rewardGainPct = round1(atLeastOneRewardPct - bestSinglePlan.atLeastOneRewardPct);
    const evLift = round1(totalNetEvScore - bestSinglePlan.totalNetEvScore);
    if (evLift > 0) {
      whyBetterThanSingle = `Splitting ${cardsUsedCount} cards across ${ordered.length} lineups raises EV from ${bestSinglePlan.totalNetEvScore.toFixed(1)} to ${totalNetEvScore.toFixed(1)} (${rewardGainPct >= 0 ? `+${rewardGainPct}` : rewardGainPct}% >=1 reward odds, ${expectedRewardsCount.toFixed(2)} exp. rewards) vs ${bestSinglePlan.label}.`;
    }
  }

  const solidEntries = ordered.filter((e) => e.tier === "strong" || e.tier === "solid");
  const longShotEntries = ordered.filter((e) => e.tier === "long_shot");

  return {
    planId,
    label,
    lineupCount: ordered.length,
    cardsUsedCount,
    unusedActiveCardsCount: Math.max(0, activeCardCount - cardsUsedCount),
    totalProjectedPts,
    totalGrossEvScore,
    totalNetEvScore,
    expectedRewardsCount,
    atLeastOneRewardPct,
    atLeastOneCashPct,
    totalExpectedCashUsd,
    totalExpectedEssence,
    totalArenaEnergyCost,
    entries: ordered,
    fillEntries: [],
    solidEntries,
    longShotEntries,
    promotedFallback: solidEntries.length === 0 && longShotEntries.length > 0,
    fullRosterCardsUsedCount: cardsUsedCount,
    unusedActiveCards: [],
    unusedBenchReason: "all_placed",
    whyBetterThanSingle,
  };
}

/**
 * Phase-2 greedy 0-Energy free-contest overflow fill.
 * NEVER steals cards from Phase-1 core lineups and NEVER spends Arena Energy.
 */
function buildFreeRosterFillEntries(
  coreEntries: AllocatedContestLineup[],
  allCards: GalleryCard[],
  activePool: EvaluatedLineupCard[],
  options: PortfolioAllocatorOptions,
  lobbyRarity: CardRarity,
): {
  fillEntries: AllocatedContestLineup[];
  unusedActiveCards: EvaluatedLineupCard[];
  unusedBenchReason: UnusedBenchReason;
} {
  const freeContests = getAllocatorContests(options.lobbyRarity).filter((c) => c.energyCost === 0);
  const freeMaxByContest = new Map<string, number>();
  for (const c of freeContests) {
    freeMaxByContest.set(
      c.id,
      getCompetitionEntryLimit({
        format: c.format,
        rarity: lobbyRarity,
        seasonScope: c.scope,
      }),
    );
  }

  const usedCounts = new Map<string, number>();
  const usedSlugs = new Set<string>();
  for (const e of coreEntries) {
    usedCounts.set(e.contestId, (usedCounts.get(e.contestId) ?? 0) + 1);
    for (const s of e.lineup.slots) usedSlugs.add(s.evaluated.card.slug);
  }

  const activeBySlug = new Map<string, EvaluatedLineupCard>();
  for (const ev of activePool) activeBySlug.set(ev.card.slug, ev);

  let remainingCards = allCards.filter((c) => activeBySlug.has(c.slug) && !usedSlugs.has(c.slug));
  const fillEntries: AllocatedContestLineup[] = [];

  for (let round = 0; round < 20 && remainingCards.length >= 5; round += 1) {
    const remInSeasonCount = remainingCards.filter((c) => c.inSeasonEligible).length;
    const remDistinctPlayers = new Set(remainingCards.map((c) => c.playerSlug)).size;
    if (remDistinctPlayers < 5) break;

    let bestCandidate: AllocatedContestLineup | null = null;
    for (const contest of freeContests) {
      const capLimit = freeMaxByContest.get(contest.id) ?? 1;
      const curCount = usedCounts.get(contest.id) ?? 0;
      if (curCount >= capLimit) continue;
      if (remInSeasonCount < contest.minInSeasonCards) continue;

      const res = generateTopLineups(remainingCards, {
        ...options,
        format: contest.format,
        maxLineups: 1,
        disjointAcrossLineups: true,
        inSeasonOnly: false,
        minInSeasonCards: contest.minInSeasonCards,
        benchmarkSeasonScope: contest.scope,
        captainBonusPct: 0,
      });
      const top = res.lineups[0];
      if (!top || top.slots.length !== 5) continue;

      const evaluated: AllocatedContestLineup = {
        ...evaluateAllocatedLineup(
          contest,
          top,
          options.benchmarks,
          options.ageFilter,
          curCount + 1,
        ),
        isFreeFill: true,
      };
      if (
        !bestCandidate ||
        evaluated.netEvScore > bestCandidate.netEvScore ||
        (evaluated.netEvScore === bestCandidate.netEvScore &&
          (evaluated.cashProb > bestCandidate.cashProb ||
            (evaluated.cashProb === bestCandidate.cashProb &&
              evaluated.lineup.totalScore > bestCandidate.lineup.totalScore)))
      ) {
        bestCandidate = evaluated;
      }
    }

    if (!bestCandidate) break;
    fillEntries.push(bestCandidate);
    usedCounts.set(bestCandidate.contestId, (usedCounts.get(bestCandidate.contestId) ?? 0) + 1);
    const chosenSlugs = new Set(bestCandidate.lineup.slots.map((s) => s.evaluated.card.slug));
    for (const slug of chosenSlugs) usedSlugs.add(slug);
    remainingCards = remainingCards.filter((c) => !chosenSlugs.has(c.slug));
  }

  const unusedActiveCards = activePool.filter((ev) => !usedSlugs.has(ev.card.slug));
  let unusedBenchReason: UnusedBenchReason = "all_placed";
  if (unusedActiveCards.length > 0) {
    const anyFreeCapLeft = freeContests.some(
      (c) => (usedCounts.get(c.id) ?? 0) < (freeMaxByContest.get(c.id) ?? 1),
    );
    const distinctPlayersLeft = new Set(unusedActiveCards.map((ev) => ev.card.playerSlug)).size;
    if (unusedActiveCards.length < 5) {
      unusedBenchReason = "fewer_than_5_left";
    } else if (!anyFreeCapLeft) {
      unusedBenchReason = "free_caps_full";
    } else if (distinctPlayersLeft < 5) {
      unusedBenchReason = "duplicate_players_only";
    } else {
      unusedBenchReason = "cap_or_season_unfit";
    }
  }

  return { fillEntries, unusedActiveCards, unusedBenchReason };
}

function enrichPlanWithFullRoster(
  plan: GameweekPortfolioPlan,
  allCards: GalleryCard[],
  activePool: EvaluatedLineupCard[],
  options: PortfolioAllocatorOptions,
  lobbyRarity: CardRarity,
): GameweekPortfolioPlan {
  const { fillEntries, unusedActiveCards, unusedBenchReason } = buildFreeRosterFillEntries(
    plan.entries,
    allCards,
    activePool,
    options,
    lobbyRarity,
  );
  const allEntries = [...plan.entries, ...fillEntries];
  const tierOrder: Record<LineupConfidenceTier, number> = { strong: 0, solid: 1, long_shot: 2 };
  const solidEntries = allEntries
    .filter((e) => e.tier === "strong" || e.tier === "solid")
    .sort(
      (a, b) =>
        tierOrder[a.tier] - tierOrder[b.tier] ||
        b.netEvScore - a.netEvScore ||
        b.cashProb - a.cashProb,
    );
  const longShotEntries = allEntries
    .filter((e) => e.tier === "long_shot")
    .sort((a, b) => b.cashProb - a.cashProb || b.lineup.totalScore - a.lineup.totalScore);
  const fullRosterCardsUsedCount =
    plan.cardsUsedCount + fillEntries.reduce((s, e) => s + e.lineup.slots.length, 0);

  return {
    ...plan,
    fillEntries,
    solidEntries,
    longShotEntries,
    promotedFallback: solidEntries.length === 0 && longShotEntries.length > 0,
    fullRosterCardsUsedCount,
    unusedActiveCards,
    unusedBenchReason,
  };
}

function buildSequentialEntries(
  sequence: AllocatorContestSpec[],
  allCards: GalleryCard[],
  options: PortfolioAllocatorOptions,
): AllocatedContestLineup[] {
  let remaining = [...allCards];
  const counts = new Map<string, number>();
  const entries: AllocatedContestLineup[] = [];

  for (const contest of sequence) {
    const res = generateTopLineups(remaining, {
      ...options,
      format: contest.format,
      maxLineups: 1,
      disjointAcrossLineups: true,
      inSeasonOnly: false,
      minInSeasonCards: contest.minInSeasonCards,
      benchmarkSeasonScope: contest.scope,
      captainBonusPct: 0,
    });
    const top = res.lineups[0];
    if (!top || top.slots.length !== 5) return [];
    const entryIndex = (counts.get(contest.id) ?? 0) + 1;
    counts.set(contest.id, entryIndex);

    const scored = evaluateAllocatedLineup(
      contest,
      top,
      options.benchmarks,
      options.ageFilter,
      entryIndex,
    );
    if (!scored.viable) return [];

    entries.push(scored);
    const used = new Set(top.slots.map((s) => s.evaluated.card.slug));
    remaining = remaining.filter((c) => !used.has(c.slug));
  }

  return entries;
}

/**
 * Jointly optimizes BOTH which Sorare NBA contests to enter AND how to split
 * available cards across 1..N disjoint lineups (Champion / Contender / Classic / Arena)
 * to maximize combined payout-curve Net EV.
 */
export function planOptimalGameweekPortfolio(
  cards: GalleryCard[],
  options: PortfolioAllocatorOptions,
): GameweekPortfolioPlanReport {
  const maxLineups = Math.max(1, Math.min(5, Math.round(options.maxLineups ?? 4)));
  const includeArena = options.includeArena !== false;
  const lobbyRarity = resolveLobbyRarity(options);
  const energyBudget =
    typeof options.arenaEnergyBudget === "number" && Number.isFinite(options.arenaEnergyBudget)
      ? Math.max(0, options.arenaEnergyBudget)
      : null;

  const baseEval = generateTopLineups(cards, {
    ...options,
    format: "contender_11",
    maxLineups: 1,
    disjointAcrossLineups: false,
    inSeasonOnly: false,
    minInSeasonCards: 0,
    benchmarkSeasonScope: "classic",
    captainBonusPct: 0,
  });
  const activePool = baseEval.evaluatedPool;
  const activeCardCount = activePool.length;
  const inSeasonCardCount = activePool.filter((e) => e.card.inSeasonEligible).length;
  const maxFeasibleLineups = Math.min(maxLineups, Math.floor(activeCardCount / 5));

  if (maxFeasibleLineups === 0) {
    return {
      recommendedPlan: null,
      bestSinglePlan: null,
      alternativePlans: [],
      activeCardCount,
      inSeasonCardCount,
      maxFeasibleLineups: 0,
      summary: `Need at least 5 active cards to build a Gameweek lineup (currently ${activeCardCount}).`,
    };
  }

  const eligibleContests = getAllocatorContests(options.lobbyRarity).filter((c) => {
    if (!includeArena && c.scope === "arena") return false;
    if (energyBudget !== null && c.energyCost > energyBudget) return false;
    if (c.minInSeasonCards > inSeasonCardCount) return false;
    return true;
  });

  const maxEntriesByContest = new Map<string, number>();
  const contestById = new Map<string, AllocatorContestSpec>();
  for (const c of eligibleContests) {
    contestById.set(c.id, c);
    maxEntriesByContest.set(
      c.id,
      getCompetitionEntryLimit({
        format: c.format,
        rarity: lobbyRarity,
        seasonScope: c.scope,
      }),
    );
  }

  // Stage k = 1: test all eligible single-lineup entries
  const viableContests: AllocatorContestSpec[] = [];
  const singlePlans: GameweekPortfolioPlan[] = [];
  for (const c of eligibleContests) {
    const entries = buildSequentialEntries([c], cards, options);
    if (entries.length === 1 && entries[0].viable) {
      viableContests.push(c);
      singlePlans.push(buildPlanFromEntries(entries, activeCardCount, null));
    }
  }

  if (singlePlans.length === 0) {
    const { fillEntries, unusedActiveCards, unusedBenchReason } = buildFreeRosterFillEntries(
      [],
      cards,
      activePool,
      options,
      lobbyRarity,
    );
    if (fillEntries.length === 0) {
      return {
        recommendedPlan: null,
        bestSinglePlan: null,
        alternativePlans: [],
        activeCardCount,
        inSeasonCardCount,
        maxFeasibleLineups: 0,
        summary: "No legal 5-card Pro lineup meets cap/season rules with the current active cards.",
      };
    }
    const baseFallback = buildPlanFromEntries(fillEntries, activeCardCount, null);
    const fallbackPlan: GameweekPortfolioPlan = {
      ...baseFallback,
      planId: `fallback:${baseFallback.planId}`,
      entries: [],
      fillEntries,
      solidEntries: [],
      longShotEntries: [...fillEntries].sort(
        (a, b) => b.cashProb - a.cashProb || b.lineup.totalScore - a.lineup.totalScore,
      ),
      promotedFallback: true,
      fullRosterCardsUsedCount: fillEntries.reduce((s, e) => s + e.lineup.slots.length, 0),
      unusedActiveCards,
      unusedBenchReason,
      whyBetterThanSingle:
        "No contest hits the 5%+ EV hurdle yet, so your best 0-Energy free Pro lineups are shown for XP + ceiling upside.",
    };
    return {
      recommendedPlan: fallbackPlan,
      bestSinglePlan: null,
      alternativePlans: [],
      activeCardCount,
      inSeasonCardCount,
      maxFeasibleLineups,
      summary: `Best Available Plan (${fillEntries.length} Free Pro Lineup${fillEntries.length === 1 ? "" : "s"}, ${fallbackPlan.fullRosterCardsUsedCount}/${activeCardCount} cards for XP + upside).`,
    };
  }

  singlePlans.sort(
    (a, b) =>
      b.totalNetEvScore - a.totalNetEvScore ||
      b.atLeastOneRewardPct - a.atLeastOneRewardPct ||
      b.totalProjectedPts - a.totalProjectedPts ||
      a.totalArenaEnergyCost - b.totalArenaEnergyCost,
  );
  const bestSinglePlan = singlePlans[0];

  const allPlans: GameweekPortfolioPlan[] = [...singlePlans];
  const seenMultisets = new Set<string>(singlePlans.map((p) => p.entries.map((e) => e.contestId).join("|")));

  const evaluateSequencePairOrBeam = (seq: AllocatorContestSpec[]): GameweekPortfolioPlan | null => {
    const built = buildSequentialEntries(seq, cards, options);
    if (built.length !== seq.length) return null;
    const refined = refineDisjointPortfolioBySwaps(built, activePool, contestById, options);
    const viableOnly = refined.filter((e) => e.viable);
    if (viableOnly.length !== seq.length) return null;
    return buildPlanFromEntries(viableOnly, activeCardCount, bestSinglePlan);
  };

  // Stage k = 2: test unordered pairs of viable contests (both orders + swap refinement)
  let currentLevelPlans: GameweekPortfolioPlan[] = [];
  if (maxFeasibleLineups >= 2) {
    for (let i = 0; i < viableContests.length; i += 1) {
      for (let j = i; j < viableContests.length; j += 1) {
        const c1 = viableContests[i];
        const c2 = viableContests[j];
        if (i === j && (maxEntriesByContest.get(c1.id) ?? 1) < 2) continue;
        if (c1.minInSeasonCards + c2.minInSeasonCards > inSeasonCardCount) continue;
        if (energyBudget !== null && c1.energyCost + c2.energyCost > energyBudget) continue;

        const key = [c1.id, c2.id].sort().join("|");
        if (seenMultisets.has(key)) continue;
        seenMultisets.add(key);

        const planA = evaluateSequencePairOrBeam([c1, c2]);
        const planB = i === j ? null : evaluateSequencePairOrBeam([c2, c1]);
        const better =
          planA && planB
            ? planA.totalNetEvScore >= planB.totalNetEvScore
              ? planA
              : planB
            : planA ?? planB;
        if (better) {
          allPlans.push(better);
          currentLevelPlans.push(better);
        }
      }
    }
  }

  // Stages k = 3..maxFeasibleLineups: beam search from top plans of level k - 1
  for (let k = 3; k <= maxFeasibleLineups && currentLevelPlans.length > 0; k += 1) {
    currentLevelPlans.sort((a, b) => b.totalNetEvScore - a.totalNetEvScore);
    const beam = currentLevelPlans.slice(0, 6);
    const nextLevel: GameweekPortfolioPlan[] = [];

    for (const parent of beam) {
      const usedCounts = new Map<string, number>();
      let usedInSeasonMin = 0;
      for (const e of parent.entries) {
        usedCounts.set(e.contestId, (usedCounts.get(e.contestId) ?? 0) + 1);
        usedInSeasonMin += contestById.get(e.contestId)?.minInSeasonCards ?? 0;
      }

      for (const cNext of viableContests) {
        const curCount = usedCounts.get(cNext.id) ?? 0;
        if (curCount >= (maxEntriesByContest.get(cNext.id) ?? 1)) continue;
        if (usedInSeasonMin + cNext.minInSeasonCards > inSeasonCardCount) continue;
        if (energyBudget !== null && parent.totalArenaEnergyCost + cNext.energyCost > energyBudget) {
          continue;
        }

        const seqIds = [...parent.entries.map((e) => e.contestId), cNext.id];
        const key = [...seqIds].sort().join("|");
        if (seenMultisets.has(key)) continue;
        seenMultisets.add(key);

        const seqSpecs = seqIds.map((id) => contestById.get(id)!);
        const plan = evaluateSequencePairOrBeam(seqSpecs);
        if (plan) {
          allPlans.push(plan);
          nextLevel.push(plan);
        }
      }
    }
    currentLevelPlans = nextLevel;
  }

  allPlans.sort(
    (a, b) =>
      b.totalNetEvScore - a.totalNetEvScore ||
      b.atLeastOneRewardPct - a.atLeastOneRewardPct ||
      b.totalProjectedPts - a.totalProjectedPts ||
      a.totalArenaEnergyCost - b.totalArenaEnergyCost,
  );

  const rawRecommended = allPlans[0] ?? bestSinglePlan;
  const rawAlternatives: GameweekPortfolioPlan[] = [];
  const seenLabels = new Set<string>([rawRecommended.label]);
  for (const p of allPlans.slice(1)) {
    if (seenLabels.has(p.label)) continue;
    seenLabels.add(p.label);
    rawAlternatives.push(p);
    if (rawAlternatives.length >= 3) break;
  }
  if (!seenLabels.has(bestSinglePlan.label)) {
    rawAlternatives.push(bestSinglePlan);
  }

  const recommendedPlan = enrichPlanWithFullRoster(
    rawRecommended,
    cards,
    activePool,
    options,
    lobbyRarity,
  );
  const enrichedBestSingle = enrichPlanWithFullRoster(
    bestSinglePlan,
    cards,
    activePool,
    options,
    lobbyRarity,
  );
  const alternatives = rawAlternatives
    .slice(0, 4)
    .map((p) => enrichPlanWithFullRoster(p, cards, activePool, options, lobbyRarity));

  const summary =
    recommendedPlan.lineupCount > 1
      ? `Play ${recommendedPlan.lineupCount} Disjoint Lineups (${recommendedPlan.label}): ${recommendedPlan.atLeastOneRewardPct}% >=1 reward, ${recommendedPlan.expectedRewardsCount.toFixed(2)} exp. rewards, Net EV ${recommendedPlan.totalNetEvScore.toFixed(1)}.`
      : `Play 1 Optimal Lineup (${recommendedPlan.label}): ${recommendedPlan.atLeastOneRewardPct}% reward odds, ${recommendedPlan.totalProjectedPts.toFixed(1)} pts, Net EV ${recommendedPlan.totalNetEvScore.toFixed(1)}.`;

  return {
    recommendedPlan,
    bestSinglePlan: enrichedBestSingle,
    alternativePlans: alternatives,
    activeCardCount,
    inSeasonCardCount,
    maxFeasibleLineups,
    summary,
  };
}
