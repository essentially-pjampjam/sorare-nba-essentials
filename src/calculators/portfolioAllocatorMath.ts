import { LINEUP_FORMAT_TARGETS } from "../shared/constants";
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
  DEFAULT_MAX_PER_TEAM,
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

export const ALLOCATOR_CONTESTS: readonly AllocatorContestSpec[] = [
  {
    id: "in_season_champion",
    format: "champion_16",
    scope: "in_season",
    label: "In-Season Champion 16★",
    minInSeasonCards: 4,
    energyCost: 0,
  },
  {
    id: "in_season_contender",
    format: "contender_11",
    scope: "in_season",
    label: "In-Season Contender 11★",
    minInSeasonCards: 4,
    energyCost: 0,
  },
  {
    id: "classic_champion",
    format: "champion_16",
    scope: "classic",
    label: "Classic Champion 16★",
    minInSeasonCards: 0,
    energyCost: 0,
  },
  {
    id: "classic_contender",
    format: "contender_11",
    scope: "classic",
    label: "Classic Contender 11★",
    minInSeasonCards: 0,
    energyCost: 0,
  },
  {
    id: "arena_contender",
    format: "arena_contender_12",
    scope: "arena",
    label: "Arena Contender 11★",
    minInSeasonCards: 0,
    energyCost: 75,
  },
  {
    id: "arena_champion",
    format: "arena_champion_15",
    scope: "arena",
    label: "Arena Champion 16★",
    minInSeasonCards: 0,
    energyCost: 150,
  },
  {
    id: "arena_uncapped",
    format: "uncapped",
    scope: "arena",
    label: "Arena Uncapped",
    minInSeasonCards: 0,
    energyCost: 200,
  },
] as const;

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
  expectedCashUsd: number;
  expectedEssence: number;
  paidCutoffScore: number;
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
      ? lineup.stdDev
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
    expectedCashUsd: tierEv?.expectedCashUsd ?? 0,
    expectedEssence: tierEv?.expectedEssence ?? 0,
    paidCutoffScore: thresholds.cashScore,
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

  const sigmas = cards.map((c) => Math.max(4, c.effectiveScore * (c.cv || 0.35)));
  let variance = 0;
  for (let i = 0; i < cards.length; i += 1) {
    variance += sigmas[i] * sigmas[i];
    for (let j = i + 1; j < cards.length; j += 1) {
      const ta = cards[i].card.teamSlug;
      const tb = cards[j].card.teamSlug;
      let rho = 0;
      if (ta && tb && ta === tb) rho = -0.05;
      else if (ta && tb && scheduleByTeam?.[ta]?.abbr && scheduleByTeam?.[tb]?.abbr) {
        const aAbbr = scheduleByTeam[ta].abbr.toUpperCase();
        const bAbbr = scheduleByTeam[tb].abbr.toUpperCase();
        const matchesOpponent =
          scheduleByTeam[ta].matchups.some((m) => m.toUpperCase().includes(bAbbr)) ||
          scheduleByTeam[tb].matchups.some((m) => m.toUpperCase().includes(aAbbr));
        if (matchesOpponent) rho = 0.06;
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
    options.maxPerTeam === undefined ? DEFAULT_MAX_PER_TEAM : (options.maxPerTeam ?? 0);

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
    whyBetterThanSingle,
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

  const eligibleContests = ALLOCATOR_CONTESTS.filter((c) => {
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
    return {
      recommendedPlan: null,
      bestSinglePlan: null,
      alternativePlans: [],
      activeCardCount,
      inSeasonCardCount,
      maxFeasibleLineups,
      summary: "No contest meets the minimum cash/reward hurdle with the current active cards.",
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

  const recommendedPlan = allPlans[0] ?? bestSinglePlan;
  const alternatives: GameweekPortfolioPlan[] = [];
  const seenLabels = new Set<string>([recommendedPlan.label]);
  for (const p of allPlans.slice(1)) {
    if (seenLabels.has(p.label)) continue;
    seenLabels.add(p.label);
    alternatives.push(p);
    if (alternatives.length >= 3) break;
  }
  if (!seenLabels.has(bestSinglePlan.label)) {
    alternatives.push(bestSinglePlan);
  }

  const summary =
    recommendedPlan.lineupCount > 1
      ? `Play ${recommendedPlan.lineupCount} Disjoint Lineups (${recommendedPlan.label}): ${recommendedPlan.atLeastOneRewardPct}% >=1 reward, ${recommendedPlan.expectedRewardsCount.toFixed(2)} exp. rewards, Net EV ${recommendedPlan.totalNetEvScore.toFixed(1)}.`
      : `Play 1 Optimal Lineup (${recommendedPlan.label}): ${recommendedPlan.atLeastOneRewardPct}% reward odds, ${recommendedPlan.totalProjectedPts.toFixed(1)} pts, Net EV ${recommendedPlan.totalNetEvScore.toFixed(1)}.`;

  return {
    recommendedPlan,
    bestSinglePlan,
    alternativePlans: alternatives.slice(0, 4),
    activeCardCount,
    inSeasonCardCount,
    maxFeasibleLineups,
    summary,
  };
}
