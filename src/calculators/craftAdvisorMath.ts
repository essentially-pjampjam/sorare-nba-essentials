import {
  getActiveNbaSeasonYear,
  NBA_TEAM_DIVISION,
  QUALITY_TIER_META,
} from "../shared/constants";
import type {
  CraftClueFilter,
  CraftDrawOdds,
  CraftDrawType,
  CraftPoolPlayer,
  LiveCraftDrawType,
  NbaDivision,
} from "../shared/types";
import { buildPriceEstimator, craftValueCents, MIN_PRICED_SHARE, playerPullShares } from "./craftOdds";
import { computeStarCost } from "./lineupOptimizerMath";
import { classifyListingQuestLabels } from "./questOptimizerMath";

export interface CraftRankedCandidate {
  player: CraftPoolPlayer;
  division: NbaDivision | null;
  starCost: number;
  questLabels: string[];
  pullChancePct: number;
  baselineChancePct: number;
  oddsMultiplier: number;
  advancesCollection: boolean;
}

export interface CraftPoolEvaluation {
  drawType: CraftDrawType;
  totalPoolCount: number;
  totalPoolSupply: number;
  filteredCount: number;
  filteredSupply: number;
  poolShareRemainingPct: number;
  tier0ChancePct: number;
  tier0DeltaPct: number;
  topTwoTierChancePct: number;
  topTwoTierDeltaPct: number;
  highL10ChancePct: number;
  highL10DeltaPct: number;
  expectedValueCents: number | null;
  baselineExpectedValueCents: number | null;
  pricedCount: number;
  pricedSupplyCoveragePct: number;
  mostExpensivePlayer: CraftRankedCandidate | null;
  bestL10Player: CraftRankedCandidate | null;
  bestCollectionNeedPlayer: CraftRankedCandidate | null;
  candidates: CraftRankedCandidate[];
  /** Chance of each player for one random card of this draw, before any clue. */
  pullShares: Map<string, number>;
  allPlayers: CraftPoolPlayer[];
}

export const DEFAULT_CRAFT_CLUES: CraftClueFilter = {
  tiers: [],
  positions: [],
  conference: "ALL",
  division: "ALL",
  drawType: "standard",
  nationalityScope: "ALL",
  minStars: null,
  maxStars: null,
  teamSlug: "",
  ageMin: null,
  ageMax: null,
  minL10: 0,
  excludedPlayerSlugs: [],
  searchQuery: "",
};

type WeightOf = (player: CraftPoolPlayer) => number;

/** The odds table to use; the older special draws have none, so they use the Standard one. */
function oddsDraw(drawType: CraftDrawType): LiveCraftDrawType {
  return drawType === "full_roster" || drawType === "full_key" || drawType === "special_star" ? drawType : "standard";
}

export function resolveCraftPlayerDivision(player: CraftPoolPlayer): NbaDivision | null {
  if (player.division) return player.division;
  return player.teamSlug ? NBA_TEAM_DIVISION[player.teamSlug] ?? null : null;
}

export function resolveCraftPlayerStars(player: CraftPoolPlayer): number {
  if (typeof player.starCost === "number" && player.starCost > 0) return player.starCost;
  return computeStarCost(player.averageL10);
}

function drawTypeAllowsPlayer(player: CraftPoolPlayer, drawType: CraftDrawType): boolean {
  const gTier = player.gameplayTier?.trim().toUpperCase() ?? null;
  if (drawType === "full_roster") {
    if (gTier) return gTier !== "DNP" && gTier !== "DNP_PLUS";
    return player.qualityTier !== "TIER_5";
  }
  if (drawType === "full_key") {
    if (gTier) {
      return (
        gTier === "GOAT" ||
        gTier === "STAR_PLUS" ||
        gTier === "STAR" ||
        gTier === "IMPACT_PLUS" ||
        gTier === "IMPACT"
      );
    }
    return (
      player.qualityTier === "TIER_0" ||
      player.qualityTier === "TIER_1" ||
      player.qualityTier === "TIER_2"
    );
  }
  if (drawType === "special_t2_plus") {
    return (
      player.qualityTier === "TIER_0" ||
      player.qualityTier === "TIER_1" ||
      player.qualityTier === "TIER_2"
    );
  }
  if (drawType === "special_full_star") {
    return player.qualityTier === "TIER_0" || player.qualityTier === "TIER_1";
  }
  return true;
}

function matchesClues(
  player: CraftPoolPlayer,
  clues: CraftClueFilter,
  excludedSet: Set<string>,
): boolean {
  if (excludedSet.has(player.playerSlug)) return false;

  const drawType: CraftDrawType = clues.drawType ?? "standard";
  if (!drawTypeAllowsPlayer(player, drawType)) return false;

  if (clues.tiers.length > 0 && !clues.tiers.includes(player.qualityTier)) {
    return false;
  }

  if (
    clues.positions.length > 0 &&
    !clues.positions.some((pos) => player.positions.includes(pos))
  ) {
    return false;
  }

  if (clues.conference !== "ALL" && player.conference !== clues.conference) {
    return false;
  }

  const divisionFilter = clues.division ?? "ALL";
  if (divisionFilter !== "ALL" && resolveCraftPlayerDivision(player) !== divisionFilter) {
    return false;
  }

  const natScope = clues.nationalityScope ?? "ALL";
  if (natScope === "USA" && player.countryCode !== "US") {
    return false;
  }
  if (natScope === "INTL" && (!player.countryCode || player.countryCode === "US")) {
    return false;
  }

  const stars = resolveCraftPlayerStars(player);
  if (typeof clues.minStars === "number" && clues.minStars > 0 && stars < clues.minStars - 1e-6) {
    return false;
  }
  if (typeof clues.maxStars === "number" && clues.maxStars > 0 && stars > clues.maxStars + 1e-6) {
    return false;
  }

  if (clues.teamSlug && player.teamSlug !== clues.teamSlug) {
    return false;
  }

  if (clues.ageMin !== null && player.age < clues.ageMin) {
    return false;
  }

  if (clues.ageMax !== null && player.age > clues.ageMax) {
    return false;
  }

  if (clues.minL10 > 0 && (player.averageL10 ?? 0) < clues.minL10) {
    return false;
  }

  if (clues.searchQuery.trim()) {
    const q = clues.searchQuery.trim().toLowerCase();
    const matchesName = player.playerName.toLowerCase().includes(q);
    const matchesTeam = (player.teamName ?? "").toLowerCase().includes(q);
    if (!matchesName && !matchesTeam) return false;
  }

  return true;
}

function sharePct(
  players: CraftPoolPlayer[],
  weightOf: WeightOf,
  totalWeight: number,
  predicate: (p: CraftPoolPlayer) => boolean,
): number {
  if (totalWeight <= 0) return 0;
  let matching = 0;
  for (const p of players) {
    if (predicate(p)) matching += weightOf(p);
  }
  return (matching / totalWeight) * 100;
}

function computeImputedPoolEv(
  players: CraftPoolPlayer[],
  weightOf: WeightOf,
  priceOf: (p: CraftPoolPlayer) => number | null,
): {
  expectedValueCents: number | null;
  pricedCount: number;
  pricedSupplyCoveragePct: number;
} {
  const totalWeight = players.reduce((s, p) => s + weightOf(p), 0);
  let sum = 0;
  let known = 0;
  let listed = 0;
  for (const p of players) {
    const w = weightOf(p);
    const cents = priceOf(p);
    if (p.floorCents !== null) listed += w;
    if (cents === null) continue;
    known += w;
    sum += cents * w;
  }
  const enough = totalWeight > 0 && known / totalWeight >= MIN_PRICED_SHARE;
  return {
    expectedValueCents: enough ? Math.round(sum / known) : null,
    pricedCount: players.filter((p) => p.floorCents !== null).length,
    pricedSupplyCoveragePct: totalWeight > 0 ? Math.round((listed / totalWeight) * 1000) / 10 : 0,
  };
}

/**
 * Pure probability, reveal delta, and EV analyzer for the Sorare NBA crafting pool.
 */
export function evaluateCraftPool(
  players: CraftPoolPlayer[],
  clues: CraftClueFilter,
  collectionNeedSlugs: Set<string> = new Set(),
  drawOdds?: CraftDrawOdds | null,
): CraftPoolEvaluation {
  const excludedSet = new Set(clues.excludedPlayerSlugs);
  const drawType: CraftDrawType = clues.drawType ?? "standard";
  const drawBaselinePool = players.filter((p) => drawTypeAllowsPlayer(p, drawType));
  // Sorare's published tier odds, then supply inside the tier: the same odds as the live craft board.
  const shares = playerPullShares(drawBaselinePool, oddsDraw(drawType), drawOdds ?? undefined);
  const weightOf: WeightOf = (p) => shares.get(p.playerSlug) ?? 0;
  const priceOf = buildPriceEstimator(players);

  const totalPoolSupply = drawBaselinePool.reduce((s, p) => s + weightOf(p), 0);
  const rawBaselineTier0Pct = sharePct(
    drawBaselinePool,
    weightOf,
    totalPoolSupply,
    (p) => p.qualityTier === "TIER_0",
  );
  const isGuaranteedStarDraw =
    drawType === "special_aim_star" || drawType === "special_star";
  const baselineTier0Pct =
    isGuaranteedStarDraw && drawBaselinePool.some((p) => p.qualityTier === "TIER_0")
      ? Math.max(rawBaselineTier0Pct, drawType === "special_star" ? 1.4 : 10)
      : rawBaselineTier0Pct;
  const baselineTopTwoPct =
    drawType === "special_star" &&
    drawBaselinePool.some((p) => p.qualityTier === "TIER_0" || p.qualityTier === "TIER_1")
      ? Math.max(
          sharePct(
            drawBaselinePool,
            weightOf,
            totalPoolSupply,
            (p) => p.qualityTier === "TIER_0" || p.qualityTier === "TIER_1",
          ),
          10,
        )
      : sharePct(
          drawBaselinePool,
          weightOf,
          totalPoolSupply,
          (p) => p.qualityTier === "TIER_0" || p.qualityTier === "TIER_1",
        );
  const baselineHighL10Pct = sharePct(
    drawBaselinePool,
    weightOf,
    totalPoolSupply,
    (p) => (p.averageL10 ?? 0) >= 45,
  );
  const baselineEv = computeImputedPoolEv(drawBaselinePool, weightOf, priceOf);

  const filtered = players.filter((p) => matchesClues(p, clues, excludedSet));
  const filteredSupply = filtered.reduce((s, p) => s + weightOf(p), 0);

  const rawTier0Pct = sharePct(
    filtered,
    weightOf,
    filteredSupply,
    (p) => p.qualityTier === "TIER_0",
  );
  // "Special Star" / "Aim for the Star" guarantees at least 1 Star+ card across the 10-card draw.
  const tier0ChancePct =
    isGuaranteedStarDraw && filtered.some((p) => p.qualityTier === "TIER_0")
      ? Math.max(rawTier0Pct, drawType === "special_star" ? 1.4 : 10)
      : rawTier0Pct;
  const rawTopTwoPct = sharePct(
    filtered,
    weightOf,
    filteredSupply,
    (p) => p.qualityTier === "TIER_0" || p.qualityTier === "TIER_1",
  );
  const topTwoTierChancePct =
    drawType === "special_star" &&
    filtered.some((p) => p.qualityTier === "TIER_0" || p.qualityTier === "TIER_1")
      ? Math.max(rawTopTwoPct, 10)
      : rawTopTwoPct;
  const highL10ChancePct = sharePct(
    filtered,
    weightOf,
    filteredSupply,
    (p) => (p.averageL10 ?? 0) >= 45,
  );

  const activeSeason = getActiveNbaSeasonYear();
  const candidates: CraftRankedCandidate[] = filtered.map((player) => {
    const w = weightOf(player);
    const baselineChancePct =
      totalPoolSupply > 0 ? (w / totalPoolSupply) * 100 : 0;
    const pullChancePct = filteredSupply > 0 ? (w / filteredSupply) * 100 : 0;
    const oddsMultiplier =
      baselineChancePct > 0 ? pullChancePct / baselineChancePct : 1;
    const division = resolveCraftPlayerDivision(player);
    const starCost = resolveCraftPlayerStars(player);
    const questLabels = classifyListingQuestLabels(
      player.playerSlug,
      player.teamSlug,
      activeSeason,
      true,
    );

    return {
      player,
      division,
      starCost,
      questLabels,
      pullChancePct,
      baselineChancePct,
      oddsMultiplier,
      advancesCollection: collectionNeedSlugs.has(player.playerSlug),
    };
  });

  // Sort default by: highest quality tier (lowest rank), then highest L10, then highest pull chance
  candidates.sort((a, b) => {
    const ra = QUALITY_TIER_META[a.player.qualityTier].rank;
    const rb = QUALITY_TIER_META[b.player.qualityTier].rank;
    if (ra !== rb) return ra - rb;
    const la = a.player.averageL10 ?? -1;
    const lb = b.player.averageL10 ?? -1;
    if (la !== lb) return lb - la;
    return b.pullChancePct - a.pullChancePct;
  });

  const priced = candidates.filter((c) => c.player.floorCents !== null);
  const filteredEv = computeImputedPoolEv(filtered, weightOf, priceOf);

  const mostExpensivePlayer =
    [...priced].sort(
      (a, b) => (b.player.floorCents ?? 0) - (a.player.floorCents ?? 0),
    )[0] ?? null;

  const bestL10Player =
    [...candidates].sort(
      (a, b) => (b.player.averageL10 ?? -1) - (a.player.averageL10 ?? -1),
    )[0] ?? null;

  const bestCollectionNeedPlayer =
    [...candidates]
      .filter((c) => c.advancesCollection)
      .sort((a, b) => {
        const ra = QUALITY_TIER_META[a.player.qualityTier].rank;
        const rb = QUALITY_TIER_META[b.player.qualityTier].rank;
        if (ra !== rb) return ra - rb;
        return b.pullChancePct - a.pullChancePct;
      })[0] ?? null;

  return {
    drawType,
    totalPoolCount: drawBaselinePool.length,
    totalPoolSupply,
    filteredCount: filtered.length,
    filteredSupply,
    poolShareRemainingPct:
      totalPoolSupply > 0 ? (filteredSupply / totalPoolSupply) * 100 : 0,
    tier0ChancePct,
    tier0DeltaPct: tier0ChancePct - baselineTier0Pct,
    topTwoTierChancePct,
    topTwoTierDeltaPct: topTwoTierChancePct - baselineTopTwoPct,
    highL10ChancePct,
    highL10DeltaPct: highL10ChancePct - baselineHighL10Pct,
    expectedValueCents: filteredEv.expectedValueCents,
    baselineExpectedValueCents: baselineEv.expectedValueCents,
    pricedCount: filteredEv.pricedCount,
    pricedSupplyCoveragePct: filteredEv.pricedSupplyCoveragePct,
    mostExpensivePlayer,
    bestL10Player,
    bestCollectionNeedPlayer,
    candidates,
    pullShares: shares,
    allPlayers: players,
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export interface CraftDrawDecisionSummary {
  drawType: CraftDrawType;
  craftCostEssence: number;
  keep5: {
    baseTier0Pct: number;
    keep5Tier0Pct: number;
    baseTopTwoPct: number;
    keep5TopTwoPct: number;
    baseEvCents: number | null;
    keep5EvCents: number | null;
    evLiftCents: number | null;
    clueCostEssence: number;
    clueCostCents: number | null;
    netEvAfterClueCents: number | null;
    verdict: "USE_CLUE" | "FREE_CLUE_ONLY" | "HOLD";
  };
  refund: {
    refundPct: number;
    refundEssence: number;
    essenceValuePer1000Cents: number | null;
    breakEvenFloorCents: number | null;
  };
}

const BINOM_10: ReadonlyArray<number> = [1, 10, 45, 120, 210, 252, 210, 120, 45, 10, 1];
const BINOM_9: ReadonlyArray<number> = [1, 9, 36, 84, 126, 126, 84, 36, 9, 1];

/** Expected Top-5 hit probability out of a 10-card draw: E[min(K, 5) / 5] where K ~ Binomial(10, p). */
function expectedTopFiveHitPct(basePct: number): number {
  const p = Math.max(0, Math.min(1, basePct / 100));
  let exp = 0;
  for (let k = 1; k <= 10; k += 1) {
    const probK = BINOM_10[k] * Math.pow(p, k) * Math.pow(1 - p, 10 - k);
    exp += probK * (Math.min(k, 5) / 5);
  }
  return round1(Math.min(100, exp * 100));
}

/** Exact Top-5 of 10 selection density weight at rank quantile u in [0, 1] (integrates to 1). */
function topFiveOrderWeight(u: number): number {
  const oneMinusU = Math.max(0, Math.min(1, 1 - u));
  const clampedU = 1 - oneMinusU;
  let probAtMost4Better = 0;
  for (let j = 0; j <= 4; j += 1) {
    probAtMost4Better += BINOM_9[j] * Math.pow(oneMinusU, j) * Math.pow(clampedU, 9 - j);
  }
  return 2 * probAtMost4Better;
}

/**
 * Computes analytics for Sorare NBA's post-reveal decisions:
 * - **Keep Best 5:** analytical Top-5-of-10 tier odds, EV lift, and net gain vs Essence cost.
 * - **Essence Refund (default 20%):** break-even card value below which returning the card for Essence wins EV.
 */
export function evaluateCraftDrawDecisions(
  evaluation: CraftPoolEvaluation,
  options: {
    drawType?: CraftDrawType;
    craftCostEssence?: number;
    keep5CostEssence?: number;
    refundPct?: number;
    drawOdds?: CraftDrawOdds | null;
  } = {},
): CraftDrawDecisionSummary {
  const drawType = options.drawType ?? evaluation.drawType;
  const craftCostEssence = Math.max(100, Math.round(options.craftCostEssence ?? 1000));
  const defaultKeep5Cost = drawType === "standard" ? 1000 : 2000;
  const keep5CostEssence = Math.max(0, Math.round(options.keep5CostEssence ?? defaultKeep5Cost));
  const refundPct = Math.max(0, Math.min(100, options.refundPct ?? 20));

  const baseTier0Pct = round1(evaluation.tier0ChancePct);
  const keep5Tier0Pct =
    drawType === "special_aim_star" && baseTier0Pct > 0
      ? Math.max(20, expectedTopFiveHitPct(baseTier0Pct))
      : expectedTopFiveHitPct(baseTier0Pct);
  const baseTopTwoPct = round1(evaluation.topTwoTierChancePct);
  const keep5TopTwoPct =
    drawType === "special_star" && baseTopTwoPct > 0
      ? Math.max(20, expectedTopFiveHitPct(baseTopTwoPct))
      : expectedTopFiveHitPct(baseTopTwoPct);

  let keep5EvCents: number | null = null;
  if (evaluation.expectedValueCents !== null) {
    const priceOf = buildPriceEstimator(evaluation.allPlayers);
    const items = evaluation.candidates.flatMap((c) => {
      const val = priceOf(c.player);
      return val === null
        ? []
        : [{ w: evaluation.pullShares.get(c.player.playerSlug) ?? 0, tierRank: QUALITY_TIER_META[c.player.qualityTier].rank, val }];
    });
    const totalW = items.reduce((s, it) => s + it.w, 0);
    // Ascending by Sorare keep priority (lower tier rank & higher value sits near u = 1).
    items.sort((a, b) => b.tierRank - a.tierRank || a.val - b.val);
    let cum = 0;
    let weightedKeep5Sum = 0;
    let keep5WeightNorm = 0;
    for (const it of items) {
      const share = it.w / totalW;
      const uMid = cum + share * 0.5;
      cum += share;
      const wTop5 = share * topFiveOrderWeight(uMid);
      weightedKeep5Sum += wTop5 * it.val;
      keep5WeightNorm += wTop5;
    }
    if (keep5WeightNorm > 0) {
      keep5EvCents = Math.round(weightedKeep5Sum / keep5WeightNorm);
    }
  }

  const baseEvCents = evaluation.expectedValueCents;
  const evLiftCents =
    baseEvCents !== null && keep5EvCents !== null ? keep5EvCents - baseEvCents : null;
  // One craft over all draw types, with bad cards returned: not just the draw on screen.
  const craftValue = craftValueCents(evaluation.allPlayers, refundPct / 100, undefined, options.drawOdds ?? undefined);
  const essenceValuePer1000Cents = craftValue === null ? null : Math.round(craftValue * (1000 / craftCostEssence));
  const clueCostCents =
    essenceValuePer1000Cents !== null
      ? Math.round(essenceValuePer1000Cents * (keep5CostEssence / 1000))
      : null;
  const netEvAfterClueCents =
    evLiftCents !== null && clueCostCents !== null ? evLiftCents - clueCostCents : null;

  const verdict: CraftDrawDecisionSummary["keep5"]["verdict"] =
    netEvAfterClueCents !== null
      ? netEvAfterClueCents > 0
        ? "USE_CLUE"
        : evLiftCents !== null && evLiftCents > 0
          ? "FREE_CLUE_ONLY"
          : "HOLD"
      : keep5Tier0Pct > baseTier0Pct + 2
        ? "FREE_CLUE_ONLY"
        : "HOLD";

  const refundEssence = Math.round(craftCostEssence * (refundPct / 100));
  const breakEvenFloorCents =
    essenceValuePer1000Cents !== null
      ? Math.round(essenceValuePer1000Cents * (refundEssence / 1000))
      : null;

  return {
    drawType,
    craftCostEssence,
    keep5: {
      baseTier0Pct,
      keep5Tier0Pct,
      baseTopTwoPct,
      keep5TopTwoPct,
      baseEvCents,
      keep5EvCents,
      evLiftCents,
      clueCostEssence: keep5CostEssence,
      clueCostCents,
      netEvAfterClueCents,
      verdict,
    },
    refund: {
      refundPct,
      refundEssence,
      essenceValuePer1000Cents,
      breakEvenFloorCents,
    },
  };
}

export interface ShuffleDecisionSummary {
  boardSize: number;
  pulledFloorCents: number;
  avgBoardFloorCents: number;
  maxBoardFloorCents: number;
  shuffleCostCents: number;
  netGainCents: number;
  betterCardChancePct: number;
  verdict: "SHUFFLE" | "KEEP";
}

/**
 * Evaluates a post-pick Shuffle / Reshuffle clue (e.g. Snowglobe Shuffle across 5 or 10 revealed cards)
 * comparing your current pulled card's market value against the board average minus shuffle Essence cost.
 */
export function evaluateShuffleDecision(args: {
  pulledFloorCents: number;
  missedBoardFloorsCents: number[];
  shuffleCostEssence: number;
  essenceValuePer1000Cents: number | null;
}): ShuffleDecisionSummary {
  const cleanMissed = args.missedBoardFloorsCents.filter(
    (v) => typeof v === "number" && Number.isFinite(v) && v >= 0,
  );
  const pulled = Math.max(0, Math.round(args.pulledFloorCents));
  const board = [pulled, ...cleanMissed.map((v) => Math.round(v))];
  const boardSize = board.length;
  const avgBoardFloorCents = Math.round(board.reduce((s, v) => s + v, 0) / boardSize);
  const maxBoardFloorCents = Math.max(...board);
  const shuffleCostCents =
    args.essenceValuePer1000Cents !== null && args.shuffleCostEssence > 0
      ? Math.round(args.essenceValuePer1000Cents * (args.shuffleCostEssence / 1000))
      : 0;
  const netGainCents = avgBoardFloorCents - shuffleCostCents - pulled;
  const betterCount = board.filter((v) => v > pulled + shuffleCostCents).length;
  const betterCardChancePct = Math.round((betterCount / boardSize) * 100);
  return {
    boardSize,
    pulledFloorCents: pulled,
    avgBoardFloorCents,
    maxBoardFloorCents,
    shuffleCostCents,
    netGainCents,
    betterCardChancePct,
    verdict: netGainCents > 0 ? "SHUFFLE" : "KEEP",
  };
}
