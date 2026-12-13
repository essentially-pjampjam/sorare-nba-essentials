import {
  getActiveNbaSeasonYear,
  NBA_DIVISION_LABELS,
  NBA_TEAM_DIVISION,
  QUALITY_TIER_META,
} from "../shared/constants";
import type {
  CraftClueFilter,
  CraftDrawType,
  CraftPoolPlayer,
  NbaDivision,
} from "../shared/types";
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

function playerWeight(player: CraftPoolPlayer): number {
  return player.availableSupply > 0 ? player.availableSupply : 1;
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
  totalWeight: number,
  predicate: (p: CraftPoolPlayer) => boolean,
): number {
  if (totalWeight <= 0) return 0;
  let matching = 0;
  for (const p of players) {
    if (predicate(p)) matching += playerWeight(p);
  }
  return (matching / totalWeight) * 100;
}

function computeImputedPoolEv(players: CraftPoolPlayer[]): {
  expectedValueCents: number | null;
  pricedCount: number;
  pricedSupplyCoveragePct: number;
} {
  const totalWeight = players.reduce((s, p) => s + playerWeight(p), 0);
  const priced = players.filter((p) => p.floorCents !== null);
  if (priced.length === 0 || totalWeight <= 0) {
    return { expectedValueCents: null, pricedCount: 0, pricedSupplyCoveragePct: 0 };
  }
  const imputeFor = (tierRank: number): number => {
    const floors = priced
      .filter((p) => QUALITY_TIER_META[p.qualityTier].rank >= tierRank)
      .map((p) => p.floorCents ?? 0);
    return floors.length > 0 ? Math.min(...floors) : 0;
  };
  let weightedSum = 0;
  let pricedWeight = 0;
  for (const p of players) {
    const w = playerWeight(p);
    if (p.floorCents !== null) {
      weightedSum += p.floorCents * w;
      pricedWeight += w;
    } else {
      weightedSum += imputeFor(QUALITY_TIER_META[p.qualityTier].rank) * w;
    }
  }
  return {
    expectedValueCents: Math.round(weightedSum / totalWeight),
    pricedCount: priced.length,
    pricedSupplyCoveragePct: Math.round((pricedWeight / totalWeight) * 1000) / 10,
  };
}

/**
 * Pure probability, reveal delta, and EV analyzer for the Sorare NBA crafting pool.
 */
export function evaluateCraftPool(
  players: CraftPoolPlayer[],
  clues: CraftClueFilter,
  collectionNeedSlugs: Set<string> = new Set(),
): CraftPoolEvaluation {
  const excludedSet = new Set(clues.excludedPlayerSlugs);
  const drawType: CraftDrawType = clues.drawType ?? "standard";
  const drawBaselinePool = players.filter((p) => drawTypeAllowsPlayer(p, drawType));

  const totalPoolSupply = drawBaselinePool.reduce((s, p) => s + playerWeight(p), 0);
  const rawBaselineTier0Pct = sharePct(
    drawBaselinePool,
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
            totalPoolSupply,
            (p) => p.qualityTier === "TIER_0" || p.qualityTier === "TIER_1",
          ),
          10,
        )
      : sharePct(
          drawBaselinePool,
          totalPoolSupply,
          (p) => p.qualityTier === "TIER_0" || p.qualityTier === "TIER_1",
        );
  const baselineHighL10Pct = sharePct(
    drawBaselinePool,
    totalPoolSupply,
    (p) => (p.averageL10 ?? 0) >= 45,
  );
  const baselineEv = computeImputedPoolEv(drawBaselinePool);

  const filtered = players.filter((p) => matchesClues(p, clues, excludedSet));
  const filteredSupply = filtered.reduce((s, p) => s + playerWeight(p), 0);

  const rawTier0Pct = sharePct(
    filtered,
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
    filteredSupply,
    (p) => (p.averageL10 ?? 0) >= 45,
  );

  const activeSeason = getActiveNbaSeasonYear();
  const candidates: CraftRankedCandidate[] = filtered.map((player) => {
    const w = playerWeight(player);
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
  const filteredEv = computeImputedPoolEv(filtered);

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
  };
}

export type CraftClueDimensionId =
  | "quality_tier"
  | "division"
  | "conference"
  | "position"
  | "team"
  | "age_bracket"
  | "nationality";

export interface CraftClueEvoiItem {
  id: CraftClueDimensionId;
  label: string;
  alreadyUsed: boolean;
  /** Average fraction (%) of the current pool eliminated when this clue is revealed. */
  expectedPoolReductionPct: number;
  /** Shannon information gain (bits) from partitioning the remaining supply. */
  entropyBits: number;
  /** Expected value of information in cents (EV dispersion across reveal buckets). */
  evoiCents: number | null;
  /** Best single reveal bucket and its odds/EV summary. */
  bestOutcomeLabel: string;
  /** Composite score (0..100) used to rank the best next clue to reveal. */
  score: number;
}

export interface CraftClueEvoiReport {
  bestClue: CraftClueEvoiItem | null;
  rankedClues: CraftClueEvoiItem[];
  summary: string;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Computes Expected Value of Information (EVOI) and entropy reduction for each unused
 * Sorare NBA Craft clue dimension so managers know which clue narrows the pool and
 * separates high-EV pulls most effectively.
 */
export function recommendBestCraftClue(
  players: CraftPoolPlayer[],
  clues: CraftClueFilter,
  collectionNeedSlugs: Set<string> = new Set(),
): CraftClueEvoiReport {
  const baseEval = evaluateCraftPool(players, clues, collectionNeedSlugs);
  const pool = baseEval.candidates.map((c) => c.player);
  const totalWeight = pool.reduce((s, p) => s + playerWeight(p), 0);

  if (pool.length <= 1 || totalWeight <= 0) {
    return {
      bestClue: null,
      rankedClues: [],
      summary: "Pool is already narrowed to 1 or fewer candidates.",
    };
  }

  const baseEv = baseEval.expectedValueCents;
  const priced = pool.filter((p) => p.floorCents !== null);
  const imputeFloor = (tierRank: number): number => {
    const floors = priced
      .filter((p) => QUALITY_TIER_META[p.qualityTier].rank >= tierRank)
      .map((p) => p.floorCents ?? 0);
    return floors.length > 0 ? Math.min(...floors) : 0;
  };
  const bucketEvCents = (bucket: CraftPoolPlayer[]): number | null => {
    if (priced.length === 0 || bucket.length === 0) return null;
    let sum = 0;
    let wSum = 0;
    for (const p of bucket) {
      const w = playerWeight(p);
      wSum += w;
      sum += (p.floorCents !== null ? p.floorCents : imputeFloor(QUALITY_TIER_META[p.qualityTier].rank)) * w;
    }
    return wSum > 0 ? Math.round(sum / wSum) : null;
  };

  const dimensions: Array<{
    id: CraftClueDimensionId;
    label: string;
    alreadyUsed: boolean;
    bucketOf: (p: CraftPoolPlayer) => string;
  }> = [
    {
      id: "quality_tier",
      label: "Quality Tier",
      alreadyUsed: clues.tiers.length === 1,
      bucketOf: (p) => QUALITY_TIER_META[p.qualityTier].label,
    },
    {
      id: "division",
      label: "NBA Division (6 Divs)",
      alreadyUsed: Boolean(clues.division && clues.division !== "ALL"),
      bucketOf: (p) => {
        const div = resolveCraftPlayerDivision(p);
        return div ? NBA_DIVISION_LABELS[div] : "Other";
      },
    },
    {
      id: "team",
      label: "NBA Team",
      alreadyUsed: Boolean(clues.teamSlug),
      bucketOf: (p) => p.teamName ?? p.teamSlug ?? "Unknown",
    },
    {
      id: "position",
      label: "Position (G / F / C)",
      alreadyUsed: clues.positions.length === 1,
      bucketOf: (p) => p.positions[0] ?? "F",
    },
    {
      id: "conference",
      label: "Conference (East / West)",
      alreadyUsed: clues.conference !== "ALL",
      bucketOf: (p) => p.conference === "EAST" ? "East" : p.conference === "WEST" ? "West" : "Other",
    },
    {
      id: "age_bracket",
      label: "Age Bracket (U23 / 23-27 / 28+)",
      alreadyUsed: clues.ageMin !== null || clues.ageMax !== null,
      bucketOf: (p) => (p.age <= 22 ? "U23" : p.age <= 27 ? "23-27" : "28+"),
    },
  ];
  const hasCountryCount = pool.filter((p) => Boolean(p.countryCode)).length;
  if (hasCountryCount >= 2) {
    dimensions.push({
      id: "nationality",
      label: "Nationality (USA vs Intl)",
      alreadyUsed: Boolean(clues.nationalityScope && clues.nationalityScope !== "ALL"),
      bucketOf: (p) => (p.countryCode === "US" ? "USA" : "International"),
    });
  }

  const items: CraftClueEvoiItem[] = dimensions.map((dim) => {
    const groups = new Map<string, CraftPoolPlayer[]>();
    for (const p of pool) {
      const key = dim.bucketOf(p);
      const list = groups.get(key) ?? [];
      list.push(p);
      groups.set(key, list);
    }

    let entropy = 0;
    let expectedRemainingShare = 0;
    let evoiAccum = 0;
    let bestBucketLabel = "N/A";
    let bestBucketScore = -1;

    for (const [label, bucket] of groups.entries()) {
      const bw = bucket.reduce((s, p) => s + playerWeight(p), 0);
      const prob = bw / totalWeight;
      if (prob <= 0) continue;
      entropy -= prob * Math.log2(prob);
      expectedRemainingShare += prob * prob;

      const bEv = bucketEvCents(bucket);
      if (bEv !== null && baseEv !== null) {
        // Decision value gain: positive upside above baseline if you keep/craft on favorable reveal
        evoiAccum += prob * Math.max(0, bEv - baseEv);
      }

      const t01Pct = sharePct(
        bucket,
        bw,
        (p) => p.qualityTier === "TIER_0" || p.qualityTier === "TIER_1",
      );
      const bucketQuality = bEv !== null ? bEv : t01Pct * 100;
      if (bucketQuality > bestBucketScore) {
        bestBucketScore = bucketQuality;
        bestBucketLabel = `${label} (${round1(prob * 100)}% chance, ${round1(t01Pct)}% T0/T1)`;
      }
    }

    const expectedPoolReductionPct = round1(Math.max(0, (1 - expectedRemainingShare) * 100));
    const entropyBits = Math.round(entropy * 100) / 100;
    const evoiCents = baseEv !== null ? Math.round(evoiAccum) : null;

    // Score blends EVOI (when priced), pool reduction, and entropy (capped so 30-team clue doesn't always ignore EV)
    const evComponent =
      evoiCents !== null && baseEv !== null && baseEv > 0
        ? Math.min(55, (evoiCents / baseEv) * 100)
        : 0;
    const infoComponent = Math.min(45, expectedPoolReductionPct * 0.45 + entropyBits * 4);
    const score = dim.alreadyUsed || groups.size <= 1 ? 0 : round1(evComponent + infoComponent);

    return {
      id: dim.id,
      label: dim.label,
      alreadyUsed: dim.alreadyUsed || groups.size <= 1,
      expectedPoolReductionPct,
      entropyBits,
      evoiCents,
      bestOutcomeLabel: bestBucketLabel,
      score,
    };
  });

  const rankedClues = items.sort((a, b) => {
    if (a.alreadyUsed !== b.alreadyUsed) return a.alreadyUsed ? 1 : -1;
    return b.score - a.score;
  });

  const bestClue = rankedClues.find((c) => !c.alreadyUsed && c.score > 0) ?? null;
  const summary = bestClue
    ? `Best next clue: ${bestClue.label} (eliminates ~${bestClue.expectedPoolReductionPct}% of pool on average${bestClue.evoiCents !== null && bestClue.evoiCents > 0 ? `, +${(bestClue.evoiCents / 100).toFixed(2)} EVOI` : ""}).`
    : "All high-signal clues are already applied to this pool.";

  return { bestClue, rankedClues, summary };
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

  const priced = evaluation.candidates.filter((c) => c.player.floorCents !== null);
  let keep5EvCents: number | null = null;
  if (priced.length > 0 && evaluation.candidates.length > 0) {
    const imputeFor = (tierRank: number): number => {
      const floors = priced
        .filter((c) => QUALITY_TIER_META[c.player.qualityTier].rank >= tierRank)
        .map((c) => c.player.floorCents ?? 0);
      return floors.length > 0 ? Math.min(...floors) : 0;
    };
    const items = evaluation.candidates.map((c) => ({
      w: playerWeight(c.player),
      tierRank: QUALITY_TIER_META[c.player.qualityTier].rank,
      val:
        c.player.floorCents !== null
          ? c.player.floorCents
          : imputeFor(QUALITY_TIER_META[c.player.qualityTier].rank),
    }));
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
  const essenceValuePer1000Cents =
    evaluation.baselineExpectedValueCents ?? evaluation.expectedValueCents;
  const clueCostCents =
    essenceValuePer1000Cents !== null
      ? Math.round(essenceValuePer1000Cents * (keep5CostEssence / craftCostEssence))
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
