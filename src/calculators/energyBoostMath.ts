import { LINEUP_FORMAT_TARGETS } from "../shared/constants";
import type {
  CardRarity,
  CurrentLineupEntry,
  GalleryCard,
  InjuryReportEntry,
  InjuryStatus,
  LeaderboardBenchmark,
  LeaderboardRewardTier,
  LineupAgeFilter,
  LineupFormat,
  ProjectionSource,
  TeamSlateSchedule,
} from "../shared/types";
import {
  MIN_VIABLE_CASH_PCT,
  PAYOUT_CURVE_WEIGHTS,
  buildContestThresholds,
  lineupStdDev,
  probabilityAtLeast,
} from "./entryEvMath";
import { withCutoffUncertainty } from "./cutoffForecastMath";
import {
  computeLineupVariance,
  evaluateCardForLineup,
  findBenchmarkForFormat,
  normalizePlayerName,
  parseCustomProjections,
  type SuggestedLineup,
} from "./lineupOptimizerMath";

/**
 * Pure Sorare NBA Energy & Card Level-Up Boost ROI Calculator.
 *
 * Models:
 * 1. Card level progression (grade 0..10), where each +1 level grants +1% (+0.01)
 *    to the card's power multiplier (up to +10% at level 10).
 * 2. Convex Energy / XP cost curve across levels 0->10, where early levels (0->3) are
 *    cheap and high-leverage while late levels (7->10) require heavy Energy investment.
 * 3. Lineup cutoff impact (+Delta Reward %, +Delta Cash %, +Delta Podium %) and
 *    payout EV gain (+$ EV, +Essence EV, efficiency per 100 Energy spent) based on how
 *    close the lineup sits to competition cut lines and the starter's base projection.
 * 4. Marginal +1-level greedy budget allocator that distributes an available Energy
 *    pool across rostered starters to maximize total expected value.
 */

export const MAX_CARD_LEVEL = 10;
export const XP_BONUS_PER_LEVEL = 0.01;
export const CARD_LEVEL_MILESTONES: readonly number[] = [3, 5, 10];
/** Sanity ceiling for a Sorare NBA XP boost cooldown (real range is 1d up to ~4w). */
export const MAX_BOOST_COOLDOWN_MS = 35 * 24 * 3_600_000;

/**
 * XP cost required to advance a Pro card by 1 level from `grade = index` to `index + 1`.
 * Read from live Sorare NBA cards (`xpNeededForNextGrade - xpNeededForCurrentGrade`), 2026-12-24.
 */
export const LEVEL_UP_ENERGY_COST_BY_GRADE: readonly number[] = [
  200, // 0 -> 1  (total 200)
  400, // 1 -> 2  (total 600)
  600, // 2 -> 3  (total 1,200)
  1000, // 3 -> 4 (total 2,200)
  1500, // 4 -> 5 (total 3,700)
  2000, // 5 -> 6 (total 5,700)
  3000, // 6 -> 7 (total 8,700)
  5000, // 7 -> 8 (total 13,700)
  7500, // 8 -> 9 (total 21,200)
  10_000, // 9 -> 10 (total 31,200)
];

/** A boost must raise a reward chance by at least this many percentage points to be "High Impact". */
const HIGH_IMPACT_MIN_GAIN_PCT = 1;

export type EnergyBoostStepMode =
  | "plus_1"
  | "plus_3"
  | "plus_5"
  | "next_milestone"
  | "max_20"
  | "within_budget";

export type EnergyBoostVerdict =
  | "high_impact"
  | "good_value"
  | "marginal"
  | "save_energy"
  | "max_level";

export type EnergyBoostLineupSource = "open" | "generated";

export interface EnergyBoostLineupSlotInput {
  slotLabel: string;
  card: GalleryCard;
  slotScore: number;
  isCaptainOrMvp?: boolean;
  injuryStatus?: InjuryStatus;
  gamesInSlate?: number;
  cv?: number;
}

export interface EnergyBoostLineupContext {
  lineupId: string;
  lineupName: string;
  sourceKind: EnergyBoostLineupSource;
  format: LineupFormat;
  seasonScope: "in_season" | "classic" | "arena";
  totalScore: number;
  stdDev: number;
  slots: EnergyBoostLineupSlotInput[];
  benchmark?: LeaderboardBenchmark | null;
}

export interface EnergyBoostRecommendation {
  cardSlug: string;
  playerSlug: string;
  playerName: string;
  teamSlug: string | null;
  teamName: string | null;
  pictureUrl: string | null;
  rarity: CardRarity;
  seasonYear: number;
  inSeasonEligible: boolean;
  starCost: number;
  slotLabel: string;
  isCaptainOrMvp: boolean;
  lineupId: string;
  lineupName: string;
  lineupSource: EnergyBoostLineupSource;
  format: LineupFormat;
  seasonScope: "in_season" | "classic" | "arena";
  currentGrade: number;
  targetGrade: number;
  levelsGained: number;
  energyCost: number;
  xpSource: "live_api" | "estimated_curve";
  onCooldown?: boolean;
  cooldownLabel?: string | null;
  affordable: boolean;
  maxAffordableGrade: number;
  maxAffordableLevels: number;
  currentPowerMultiplier: number;
  targetPowerMultiplier: number;
  rawPrePowerSlotScore: number;
  currentSlotScore: number;
  targetSlotScore: number;
  deltaPts: number;
  ptsPer100Energy: number;
  lineupScoreBefore: number;
  lineupScoreAfter: number;
  lineupStdDev: number;
  rewardCutoffScore: number;
  cashCutoffScore: number;
  podiumCutoffScore: number;
  rewardProbBefore: number;
  rewardProbAfter: number;
  deltaRewardPct: number;
  cashProbBefore: number;
  cashProbAfter: number;
  deltaCashPct: number;
  podiumProbBefore: number;
  podiumProbAfter: number;
  deltaPodiumPct: number;
  deltaEvScore: number;
  evPer100Energy: number;
  deltaCashEvUsd: number;
  deltaEssenceEv: number;
  cashEvUsdPer100Energy: number;
  essenceEvPer100Energy: number;
  evSource: "live_tiers" | "estimated_curve";
  nearestCutoffLabel: "Reward" | "Cash" | "Podium";
  distanceToNearestCutoffPts: number;
  verdict: EnergyBoostVerdict;
  badgeLabel: string;
  reason: string;
}

export interface EnergyBudgetAllocationItem {
  cardSlug: string;
  playerName: string;
  teamSlug: string | null;
  rarity: CardRarity;
  lineupId: string;
  lineupName: string;
  fromGrade: number;
  toGrade: number;
  levelsGained: number;
  energyCost: number;
  deltaPts: number;
  deltaRewardPct: number;
  deltaCashPct: number;
  deltaPodiumPct: number;
  deltaCashEvUsd: number;
  deltaEssenceEv: number;
  deltaEvScore: number;
}

export interface EnergyBudgetAllocationPlan {
  availableEnergy: number;
  energySpent: number;
  energyRemaining: number;
  allocations: EnergyBudgetAllocationItem[];
  totalDeltaPts: number;
  totalDeltaRewardPct: number;
  totalDeltaCashPct: number;
  totalDeltaPodiumPct: number;
  totalDeltaCashEvUsd: number;
  totalDeltaEssenceEv: number;
  totalDeltaEvScore: number;
}

export interface EnergyBoostAnalysisOptions {
  stepMode?: EnergyBoostStepMode;
  availableEnergy?: number | null;
}

export interface EnergyBoostAnalysisResult {
  stepMode: EnergyBoostStepMode;
  availableEnergy: number | null;
  recommendations: EnergyBoostRecommendation[];
  budgetPlan: EnergyBudgetAllocationPlan | null;
  highImpactCount: number;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Clamps any raw grade input to an integer in [0, MAX_CARD_LEVEL]. */
export function clampCardLevel(grade: number | null | undefined): number {
  if (typeof grade !== "number" || !Number.isFinite(grade)) return 0;
  return Math.max(0, Math.min(MAX_CARD_LEVEL, Math.round(grade)));
}

/** True only when a boost cooldown expiry is in the future and within Sorare NBA's plausible max window (35d). */
export function isValidBoostCooldownExpiry(
  expiresAtMs: number | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (typeof expiresAtMs !== "number" || !Number.isFinite(expiresAtMs)) return false;
  const remaining = expiresAtMs - nowMs;
  return remaining > 0 && remaining <= MAX_BOOST_COOLDOWN_MS;
}

/** Dynamically formats a valid remaining XP boost cooldown duration (`Xd Yh`, `Xh Ym`, or `Xm`). */
export function formatBoostCooldownRemaining(
  expiresAtMs: number | null | undefined,
  nowMs = Date.now(),
): string | null {
  if (!isValidBoostCooldownExpiry(expiresAtMs, nowMs)) return null;
  const remainingMs = Math.max(60_000, (expiresAtMs as number) - nowMs);
  const totalMins = Math.ceil(remainingMs / 60_000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

/** Energy cost for the single step `currentGrade -> currentGrade + 1` (0 when already >= 10). */
export function energyCostForNextLevel(currentGrade: number | null | undefined): number {
  const g = clampCardLevel(currentGrade);
  if (g >= MAX_CARD_LEVEL) return 0;
  return LEVEL_UP_ENERGY_COST_BY_GRADE[g] ?? 0;
}

/** Cumulative Energy cost required to level a card from `fromGrade` to `toGrade`. */
export function energyCostBetweenLevels(
  fromGrade: number | null | undefined,
  toGrade: number | null | undefined,
): number {
  const start = clampCardLevel(fromGrade);
  const end = clampCardLevel(toGrade);
  if (end <= start) return 0;
  let total = 0;
  for (let lvl = start; lvl < end; lvl += 1) {
    total += LEVEL_UP_ENERGY_COST_BY_GRADE[lvl] ?? 0;
  }
  return total;
}

/** Exact or schedule-based XP needed for the immediate next level (`grade -> grade + 1`). */
export function liveXpNeededForNextLevel(card: {
  grade: number;
  xp?: number | null;
  xpNeededForNextGrade?: number | null;
}): { cost: number; isLive: boolean } {
  const g = clampCardLevel(card.grade);
  if (g >= MAX_CARD_LEVEL) return { cost: 0, isLive: false };
  if (
    typeof card.xp === "number" &&
    Number.isFinite(card.xp) &&
    typeof card.xpNeededForNextGrade === "number" &&
    Number.isFinite(card.xpNeededForNextGrade) &&
    card.xpNeededForNextGrade > 0
  ) {
    return {
      cost: Math.max(0, Math.round(card.xpNeededForNextGrade - card.xp)),
      isLive: true,
    };
  }
  return { cost: LEVEL_UP_ENERGY_COST_BY_GRADE[g] ?? 0, isLive: false };
}

/** Finds the highest target level reachable from `currentGrade` within `availableEnergy`. */
export function maxReachableLevelForBudget(
  currentGrade: number | null | undefined,
  availableEnergy: number | null | undefined,
  firstStepOverrideCost?: number | null,
): {
  targetGrade: number;
  levelsGained: number;
  energyCost: number;
  remainingEnergy: number;
} {
  const start = clampCardLevel(currentGrade);
  const budget =
    typeof availableEnergy === "number" && Number.isFinite(availableEnergy) && availableEnergy > 0
      ? Math.floor(availableEnergy)
      : 0;
  let target = start;
  let spent = 0;
  while (target < MAX_CARD_LEVEL) {
    const stepCost =
      target === start && typeof firstStepOverrideCost === "number" && Number.isFinite(firstStepOverrideCost)
        ? Math.max(0, Math.round(firstStepOverrideCost))
        : LEVEL_UP_ENERGY_COST_BY_GRADE[target] ?? 0;
    if (spent + stepCost > budget) break;
    spent += stepCost;
    target += 1;
  }
  return {
    targetGrade: target,
    levelsGained: target - start,
    energyCost: spent,
    remainingEnergy: Math.max(0, budget - spent),
  };
}

/** Next level milestone (3, 5, 10) strictly above `currentGrade`. */
export function nextMilestoneLevel(currentGrade: number | null | undefined): number {
  const g = clampCardLevel(currentGrade);
  for (const m of CARD_LEVEL_MILESTONES) {
    if (m > g) return m;
  }
  return MAX_CARD_LEVEL;
}

/**
 * Resolves the target level, levels gained, Energy cost, and affordability for a given step mode.
 * When `stepMode === "within_budget"` and the budget cannot afford even +1 level (or no budget is given),
 * evaluates the minimum +1 level step and marks `affordable` accordingly so the user still sees its cost.
 */
export function resolveTargetLevelForStep(
  currentGrade: number | null | undefined,
  stepMode: EnergyBoostStepMode = "plus_1",
  availableEnergy?: number | null,
  firstStepOverrideCost?: number | null,
): {
  currentGrade: number;
  targetGrade: number;
  levelsGained: number;
  energyCost: number;
  affordable: boolean;
  maxAffordableGrade: number;
  maxAffordableLevels: number;
} {
  const start = clampCardLevel(currentGrade);
  const hasBudget =
    typeof availableEnergy === "number" &&
    Number.isFinite(availableEnergy) &&
    availableEnergy >= 0;
  const budgetReach = hasBudget
    ? maxReachableLevelForBudget(start, availableEnergy, firstStepOverrideCost)
    : {
        targetGrade: MAX_CARD_LEVEL,
        levelsGained: MAX_CARD_LEVEL - start,
        energyCost: 0,
        remainingEnergy: 0,
      };

  if (start >= MAX_CARD_LEVEL) {
    return {
      currentGrade: MAX_CARD_LEVEL,
      targetGrade: MAX_CARD_LEVEL,
      levelsGained: 0,
      energyCost: 0,
      affordable: true,
      maxAffordableGrade: MAX_CARD_LEVEL,
      maxAffordableLevels: 0,
    };
  }

  let target = start + 1;
  switch (stepMode) {
    case "plus_1":
      target = Math.min(MAX_CARD_LEVEL, start + 1);
      break;
    case "plus_3":
      target = Math.min(MAX_CARD_LEVEL, start + 3);
      break;
    case "plus_5":
      target = Math.min(MAX_CARD_LEVEL, start + 5);
      break;
    case "next_milestone":
      target = nextMilestoneLevel(start);
      break;
    case "max_20":
      target = MAX_CARD_LEVEL;
      break;
    case "within_budget":
      if (hasBudget && budgetReach.levelsGained >= 1) {
        target = budgetReach.targetGrade;
      } else {
        target = Math.min(MAX_CARD_LEVEL, start + 1);
      }
      break;
  }

  const hasOverride =
    typeof firstStepOverrideCost === "number" &&
    Number.isFinite(firstStepOverrideCost) &&
    firstStepOverrideCost >= 0;
  const energyCost =
    target > start && hasOverride
      ? Math.max(0, Math.round(firstStepOverrideCost!)) +
        energyCostBetweenLevels(start + 1, target)
      : energyCostBetweenLevels(start, target);
  const affordable = !hasBudget || energyCost <= Math.floor(availableEnergy!);

  return {
    currentGrade: start,
    targetGrade: target,
    levelsGained: target - start,
    energyCost,
    affordable,
    maxAffordableGrade: budgetReach.targetGrade,
    maxAffordableLevels: budgetReach.levelsGained,
  };
}

/**
 * Computes the pre-power base score and projected score gain from leveling up a slot card.
 *
 * In Sorare NBA, `slotScore = rawPrePowerSlotScore * powerMultiplier`.
 * Adding `levelsGained` levels adds `levelsGained * 0.01` to `powerMultiplier`,
 * which increases the card's slot projection by `rawPrePowerSlotScore * (levelsGained * 0.01)`.
 */
export function computeSlotLevelBoostGain(input: {
  currentSlotScore: number;
  currentPowerMultiplier: number | null | undefined;
  currentGrade: number | null | undefined;
  targetGrade: number | null | undefined;
}): {
  currentGrade: number;
  targetGrade: number;
  levelsGained: number;
  currentPowerMultiplier: number;
  targetPowerMultiplier: number;
  rawPrePowerSlotScore: number;
  currentSlotScore: number;
  targetSlotScore: number;
  deltaPts: number;
} {
  const currentGrade = clampCardLevel(input.currentGrade);
  const targetGrade = Math.max(currentGrade, clampCardLevel(input.targetGrade));
  const levelsGained = targetGrade - currentGrade;
  const currentPower =
    typeof input.currentPowerMultiplier === "number" &&
    Number.isFinite(input.currentPowerMultiplier) &&
    input.currentPowerMultiplier > 0.5
      ? input.currentPowerMultiplier
      : 1;
  const deltaPower = levelsGained * XP_BONUS_PER_LEVEL;
  const targetPower = round3(currentPower + deltaPower);
  const safeCurrentScore =
    typeof input.currentSlotScore === "number" &&
    Number.isFinite(input.currentSlotScore) &&
    input.currentSlotScore > 0
      ? input.currentSlotScore
      : 0;
  const rawPrePower = safeCurrentScore > 0 ? safeCurrentScore / currentPower : 0;
  const deltaPts = rawPrePower * deltaPower;
  const targetSlotScore = safeCurrentScore + deltaPts;

  return {
    currentGrade,
    targetGrade,
    levelsGained,
    currentPowerMultiplier: round3(currentPower),
    targetPowerMultiplier: targetPower,
    rawPrePowerSlotScore: round2(rawPrePower),
    currentSlotScore: round2(safeCurrentScore),
    targetSlotScore: round2(targetSlotScore),
    deltaPts: round2(deltaPts),
  };
}

function parseTierAmounts(tier: LeaderboardRewardTier): { cashUsd: number; essenceQty: number } {
  if (tier.kind === "cash") {
    if (typeof tier.cashUsd === "number" && Number.isFinite(tier.cashUsd)) {
      return { cashUsd: Math.max(0, tier.cashUsd), essenceQty: 0 };
    }
    const m = tier.label.replace(/,/g, "").match(/\$([0-9]+(?:\.[0-9]+)?)/);
    return { cashUsd: m ? Number(m[1]) || 0 : 0, essenceQty: 0 };
  }
  if (tier.kind === "essence") {
    if (typeof tier.essenceQty === "number" && Number.isFinite(tier.essenceQty)) {
      return { cashUsd: 0, essenceQty: Math.max(0, tier.essenceQty) };
    }
    const m = tier.label.replace(/,/g, "").match(/([0-9]+)/);
    return { cashUsd: 0, essenceQty: m ? Number(m[1]) || 0 : 0 };
  }
  return { cashUsd: 0, essenceQty: 0 };
}

/**
 * Unrounded continuous expected USD cash and Essence payout evaluation so small +1 level
 * score shifts produce accurate non-zero marginal EV deltas before rounding.
 */
function computeContinuousRewardEv(input: {
  mean: number;
  sd: number;
  format: LineupFormat;
  seasonScope: "in_season" | "classic" | "arena";
  rewardCutoffScore: number;
  cashCutoffScore: number;
  podiumCutoffScore: number;
  top1Score?: number | null;
  paidPlaces?: number;
  rewardTiers?: LeaderboardRewardTier[] | null;
}): {
  cashUsd: number;
  essence: number;
  source: "live_tiers" | "estimated_curve";
} {
  if (!Number.isFinite(input.mean) || input.mean <= 0) {
    return { cashUsd: 0, essence: 0, source: "estimated_curve" };
  }

  const tiers = (input.rewardTiers ?? []).filter(
    (t) => t.kind === "cash" || t.kind === "essence",
  );
  if (tiers.length > 0 && input.rewardCutoffScore > 0) {
    const maxPaidRank = Math.max(
      1,
      input.paidPlaces || 0,
      ...tiers.map((t) => t.toRank),
    );
    const cashCut = input.rewardCutoffScore;
    const podium =
      input.podiumCutoffScore > cashCut
        ? input.podiumCutoffScore
        : cashCut * 1.35;
    const top1 =
      typeof input.top1Score === "number" &&
      Number.isFinite(input.top1Score) &&
      input.top1Score >= podium
        ? input.top1Score
        : podium * 1.07;

    const scoreForRank = (rank: number): number => {
      if (rank <= 1) return top1;
      if (rank >= maxPaidRank) return cashCut;
      if (rank <= 3) {
        const frac = Math.log(rank) / Math.log(3);
        return top1 - (top1 - podium) * frac;
      }
      const denom = Math.log(Math.max(4, maxPaidRank) / 3);
      const frac = denom > 0 ? Math.log(rank / 3) / denom : 1;
      return podium - (podium - cashCut) * Math.min(1, Math.max(0, frac));
    };

    let cashUsd = 0;
    let essence = 0;
    for (const tier of tiers) {
      const loScore = scoreForRank(tier.toRank);
      const pAtLeastLo = probabilityAtLeast(input.mean, input.sd, loScore) / 100;
      const pBetterThanFrom =
        tier.fromRank <= 1
          ? 0
          : probabilityAtLeast(input.mean, input.sd, scoreForRank(tier.fromRank - 1)) / 100;
      const prob = Math.max(0, Math.min(1, pAtLeastLo - pBetterThanFrom));
      const { cashUsd: tierCash, essenceQty: tierEss } = parseTierAmounts(tier);
      cashUsd += prob * tierCash;
      essence += prob * tierEss;
    }
    return { cashUsd, essence, source: "live_tiers" };
  }

  // Fallback calibrated payout curve when live rewardTiers are absent (Safe Mode / no API key)
  const pReward = probabilityAtLeast(input.mean, input.sd, input.rewardCutoffScore) / 100;
  const pCash = probabilityAtLeast(input.mean, input.sd, input.cashCutoffScore) / 100;
  const pPodium = probabilityAtLeast(input.mean, input.sd, input.podiumCutoffScore) / 100;

  const isChampion =
    input.format === "champion_16" ||
    input.format === "arena_champion_15" ||
    input.format === "uncapped";
  const paysCash = input.seasonScope === "in_season";

  const pEssBand = Math.max(0, pReward - (paysCash ? pCash : pPodium));
  const pMidBand = Math.max(0, pCash - pPodium);

  const minEssence = isChampion ? 250 : 150;
  const midEssence = isChampion ? 600 : 350;
  const podiumEssence = paysCash ? (isChampion ? 400 : 250) : isChampion ? 1500 : 1000;

  const essence =
    pEssBand * minEssence +
    (paysCash ? 0 : pMidBand * midEssence) +
    pPodium * podiumEssence;

  const minCashUsd = paysCash ? (isChampion ? 25 : 10) : 0;
  const podiumCashUsd = paysCash ? (isChampion ? 250 : 100) : 0;
  const cashUsd = pMidBand * minCashUsd + pPodium * podiumCashUsd;

  return { cashUsd, essence, source: "estimated_curve" };
}

function resolveLineupThresholds(context: EnergyBoostLineupContext): {
  rewardCutoffScore: number;
  top20CutoffScore: number;
  cashCutoffScore: number;
  podiumCutoffScore: number;
  top1Score: number | null;
} {
  const bm = context.benchmark ?? null;
  const fallback = LINEUP_FORMAT_TARGETS[context.format] ?? LINEUP_FORMAT_TARGETS.contender_11;
  const baseThresholds = buildContestThresholds({
    paidCutoffScore: bm?.paidCutoffScore,
    top20Score: bm?.top20Score ?? bm?.top5Score,
    podiumScore: bm?.podiumScore,
    top1Score: bm?.top1Score,
    fallbackCash: fallback.essenceTarget,
    fallbackTop20: fallback.tier1Target,
    fallbackPodium: fallback.podiumTarget,
  });
  const cashCutoffScore =
    typeof bm?.cashCutoffScore === "number" &&
    Number.isFinite(bm.cashCutoffScore) &&
    bm.cashCutoffScore > 0
      ? Math.max(baseThresholds.cashScore, bm.cashCutoffScore)
      : baseThresholds.top20Score;

  return {
    rewardCutoffScore: round1(baseThresholds.cashScore),
    top20CutoffScore: round1(baseThresholds.top20Score),
    cashCutoffScore: round1(cashCutoffScore),
    podiumCutoffScore: round1(baseThresholds.podiumScore),
    top1Score: bm?.top1Score ?? null,
  };
}

function classifyBoostVerdict(args: {
  currentGrade: number;
  levelsGained: number;
  energyCost: number;
  affordable: boolean;
  availableEnergy: number | null;
  deltaPts: number;
  ptsPer100Energy: number;
  rewardProbAfter: number;
  deltaRewardPct: number;
  deltaCashPct: number;
  deltaPodiumPct: number;
  evPer100Energy: number;
  nearestCutoffLabel: "Reward" | "Cash" | "Podium";
  distanceToNearestCutoffPts: number;
  injuryStatus?: InjuryStatus;
  gamesInSlate?: number;
  onCooldown?: boolean;
  cooldownLabel?: string | null;
}): { verdict: EnergyBoostVerdict; badgeLabel: string; reason: string } {
  if (args.currentGrade >= MAX_CARD_LEVEL) {
    return {
      verdict: "max_level",
      badgeLabel: "Max Lv 10",
      reason: "Already at maximum card level (Lv 10, +10% XP power bonus).",
    };
  }

  if (args.onCooldown) {
    return {
      verdict: "save_energy",
      badgeLabel: args.cooldownLabel ? `Cooldown (${args.cooldownLabel})` : "Cooldown",
      reason: `XP boost is on cooldown${args.cooldownLabel ? ` (${args.cooldownLabel} left)` : ""}; wait before boosting this card.`,
    };
  }

  if (args.injuryStatus === "OUT" || args.gamesInSlate === 0 || args.deltaPts <= 0 || args.energyCost <= 0) {
    return {
      verdict: "save_energy",
      badgeLabel: "Save XP",
      reason:
        args.injuryStatus === "OUT"
          ? "Player is listed OUT; save XP for active starters."
          : args.gamesInSlate === 0
            ? "0 games in this Game Week slate; leveling adds 0 points."
            : "No projected score gain from leveling this card right now.",
    };
  }

  const distAbs = Math.abs(args.distanceToNearestCutoffPts);
  const distSign =
    args.distanceToNearestCutoffPts >= 0
      ? `+${args.distanceToNearestCutoffPts.toFixed(1)} pts above ${args.nearestCutoffLabel}`
      : `${args.distanceToNearestCutoffPts.toFixed(1)} pts from ${args.nearestCutoffLabel}`;
  const budgetNote =
    !args.affordable && args.availableEnergy !== null
      ? ` (needs ${args.energyCost} XP, ${args.energyCost - args.availableEnergy} XP over reserve)`
      : "";

  // Far below viability: lineup has very low reward probability even after boosting
  if (args.rewardProbAfter < MIN_VIABLE_CASH_PCT && args.distanceToNearestCutoffPts < -28) {
    return {
      verdict: "save_energy",
      badgeLabel: "Save XP",
      reason: `Lineup sits ${distSign} (${args.rewardProbAfter.toFixed(1)}% reward odds); card XP alone won't bridge the gap.${budgetNote}`,
    };
  }

  // Expensive high-level card with poor return per 100 XP
  if (args.currentGrade >= 8 && args.evPer100Energy < 0.08 && args.ptsPer100Energy < 0.04) {
    return {
      verdict: "save_energy",
      badgeLabel: "Save XP",
      reason: `Lv ${args.currentGrade}->${args.currentGrade + args.levelsGained} costs ${args.energyCost} XP for only +${args.deltaPts.toFixed(2)} pts (${args.ptsPer100Energy.toFixed(2)} pts/100XP).${budgetNote}`,
    };
  }

  const maxProbGain = Math.max(args.deltaRewardPct, args.deltaCashPct, args.deltaPodiumPct);

  const strongForItsCost =
    (args.evPer100Energy >= 0.35 && args.ptsPer100Energy >= 0.08) ||
    (distAbs <= 18 && args.currentGrade <= 6 && args.ptsPer100Energy >= 0.14 && maxProbGain >= 0.15);
  if (strongForItsCost && maxProbGain >= HIGH_IMPACT_MIN_GAIN_PCT) {
    return {
      verdict: "high_impact",
      badgeLabel: "High Impact",
      reason: `High-leverage boost (${distSign}): +${args.deltaPts.toFixed(2)} pts & +${args.deltaRewardPct.toFixed(2)}% Reward odds for ${args.energyCost} XP (${args.ptsPer100Energy.toFixed(2)} pts/100XP).${budgetNote}`,
    };
  }

  if (strongForItsCost || args.evPer100Energy >= 0.14 || (args.ptsPer100Energy >= 0.09 && maxProbGain >= 0.08)) {
    return {
      verdict: "good_value",
      badgeLabel: maxProbGain >= HIGH_IMPACT_MIN_GAIN_PCT ? "Solid Boost" : "Small gain",
      reason: `Good XP ROI (${distSign}): +${args.deltaPts.toFixed(2)} pts (+${args.deltaRewardPct.toFixed(2)}% Reward / +${args.deltaCashPct.toFixed(2)}% Cash) for ${args.energyCost} XP.${budgetNote}`,
    };
  }

  if (args.evPer100Energy >= 0.045 || args.ptsPer100Energy >= 0.05) {
    return {
      verdict: "marginal",
      badgeLabel: "Low ROI",
      reason: `Modest impact (${distSign}): +${args.deltaPts.toFixed(2)} pts for ${args.energyCost} XP (${args.ptsPer100Energy.toFixed(2)} pts/100XP).${budgetNote}`,
    };
  }

  return {
    verdict: "save_energy",
    badgeLabel: "Save XP",
    reason: `Low marginal cutoff impact (${distSign}) relative to ${args.energyCost} XP cost.${budgetNote}`,
  };
}

/**
 * Evaluates a single starter slot inside a lineup context for the requested Energy boost step.
 */
export function evaluateSlotEnergyBoost(
  context: EnergyBoostLineupContext,
  slot: EnergyBoostLineupSlotInput,
  options: EnergyBoostAnalysisOptions = {},
): EnergyBoostRecommendation {
  const stepMode: EnergyBoostStepMode = options.stepMode ?? "plus_1";
  const availableEnergy =
    typeof options.availableEnergy === "number" &&
    Number.isFinite(options.availableEnergy) &&
    options.availableEnergy >= 0
      ? Math.floor(options.availableEnergy)
      : null;

  const nowMs = Date.now();
  const liveStep = liveXpNeededForNextLevel(slot.card);
  const onCooldown = isValidBoostCooldownExpiry(slot.card.boostCooldownUntilMs, nowMs);
  const cooldownLabel = onCooldown
    ? (formatBoostCooldownRemaining(slot.card.boostCooldownUntilMs, nowMs) ?? "Cooldown")
    : null;
  const step = resolveTargetLevelForStep(
    slot.card.grade,
    stepMode,
    availableEnergy,
    liveStep.isLive ? liveStep.cost : null,
  );
  const xpSource: "live_api" | "estimated_curve" =
    liveStep.isLive && step.levelsGained <= 1 ? "live_api" : "estimated_curve";
  const scoreBoost = computeSlotLevelBoostGain({
    currentSlotScore: slot.slotScore,
    currentPowerMultiplier: slot.card.powerMultiplier,
    currentGrade: step.currentGrade,
    targetGrade: step.targetGrade,
  });

  const thresholds = resolveLineupThresholds(context);
  const sd = withCutoffUncertainty(
    typeof context.stdDev === "number" && Number.isFinite(context.stdDev) && context.stdDev > 0
      ? context.stdDev
      : lineupStdDev(
          context.slots.map((s) => ({
            projectedScore: s.slotScore,
            teamSlug: s.card.teamSlug,
          })),
        ) || 18,
    context.benchmark,
  );

  const meanBefore = Math.max(0, context.totalScore);
  const meanAfter = meanBefore + scoreBoost.deltaPts;

  const rewardBeforeRaw = probabilityAtLeast(meanBefore, sd, thresholds.rewardCutoffScore);
  const rewardAfterRaw = probabilityAtLeast(meanAfter, sd, thresholds.rewardCutoffScore);
  const top20BeforeRaw = Math.min(
    rewardBeforeRaw,
    probabilityAtLeast(meanBefore, sd, thresholds.top20CutoffScore),
  );
  const top20AfterRaw = Math.min(
    rewardAfterRaw,
    probabilityAtLeast(meanAfter, sd, thresholds.top20CutoffScore),
  );
  const cashBeforeRaw = Math.min(
    rewardBeforeRaw,
    probabilityAtLeast(meanBefore, sd, thresholds.cashCutoffScore),
  );
  const cashAfterRaw = Math.min(
    rewardAfterRaw,
    probabilityAtLeast(meanAfter, sd, thresholds.cashCutoffScore),
  );
  const podiumBeforeRaw = Math.min(
    cashBeforeRaw,
    probabilityAtLeast(meanBefore, sd, thresholds.podiumCutoffScore),
  );
  const podiumAfterRaw = Math.min(
    cashAfterRaw,
    probabilityAtLeast(meanAfter, sd, thresholds.podiumCutoffScore),
  );

  const deltaRewardPct = round2(Math.max(0, rewardAfterRaw - rewardBeforeRaw));
  const deltaTop20Pct = Math.max(0, top20AfterRaw - top20BeforeRaw);
  const deltaCashPct = round2(Math.max(0, cashAfterRaw - cashBeforeRaw));
  const deltaPodiumPct = round2(Math.max(0, podiumAfterRaw - podiumBeforeRaw));

  const deltaEvScoreRaw =
    (rewardAfterRaw - rewardBeforeRaw) * PAYOUT_CURVE_WEIGHTS.cash +
    deltaTop20Pct * PAYOUT_CURVE_WEIGHTS.top20 +
    (podiumAfterRaw - podiumBeforeRaw) * PAYOUT_CURVE_WEIGHTS.podium;
  const deltaEvScore = round2(Math.max(0, deltaEvScoreRaw));

  const evBefore = computeContinuousRewardEv({
    mean: meanBefore,
    sd,
    format: context.format,
    seasonScope: context.seasonScope,
    rewardCutoffScore: thresholds.rewardCutoffScore,
    cashCutoffScore: thresholds.cashCutoffScore,
    podiumCutoffScore: thresholds.podiumCutoffScore,
    top1Score: thresholds.top1Score,
    paidPlaces: context.benchmark?.paidPlaces,
    rewardTiers: context.benchmark?.rewardTiers,
  });
  const evAfter = computeContinuousRewardEv({
    mean: meanAfter,
    sd,
    format: context.format,
    seasonScope: context.seasonScope,
    rewardCutoffScore: thresholds.rewardCutoffScore,
    cashCutoffScore: thresholds.cashCutoffScore,
    podiumCutoffScore: thresholds.podiumCutoffScore,
    top1Score: thresholds.top1Score,
    paidPlaces: context.benchmark?.paidPlaces,
    rewardTiers: context.benchmark?.rewardTiers,
  });

  const deltaCashEvUsdRaw = Math.max(0, evAfter.cashUsd - evBefore.cashUsd);
  const deltaEssenceEvRaw = Math.max(0, evAfter.essence - evBefore.essence);
  const deltaCashEvUsd = round2(deltaCashEvUsdRaw);
  const deltaEssenceEv = round1(deltaEssenceEvRaw);

  const cost = step.energyCost;
  const ptsPer100Energy = cost > 0 ? round2((scoreBoost.deltaPts / cost) * 100) : 0;
  const evPer100Energy = cost > 0 ? round2((deltaEvScoreRaw / cost) * 100) : 0;
  const cashEvUsdPer100Energy = cost > 0 ? round3((deltaCashEvUsdRaw / cost) * 100) : 0;
  const essenceEvPer100Energy = cost > 0 ? round2((deltaEssenceEvRaw / cost) * 100) : 0;

  // Determine nearest cutoff line
  const cutoffCandidates: Array<{ label: "Reward" | "Cash" | "Podium"; cutoff: number }> = [
    { label: "Reward", cutoff: thresholds.rewardCutoffScore },
    { label: "Cash", cutoff: thresholds.cashCutoffScore },
    { label: "Podium", cutoff: thresholds.podiumCutoffScore },
  ];
  let nearest = cutoffCandidates[0];
  for (const c of cutoffCandidates) {
    if (Math.abs(meanBefore - c.cutoff) < Math.abs(meanBefore - nearest.cutoff)) {
      nearest = c;
    }
  }
  const distanceToNearestCutoffPts = round1(meanBefore - nearest.cutoff);

  const verdictInfo = classifyBoostVerdict({
    currentGrade: step.currentGrade,
    levelsGained: step.levelsGained,
    energyCost: cost,
    affordable: step.affordable,
    availableEnergy,
    deltaPts: scoreBoost.deltaPts,
    ptsPer100Energy,
    rewardProbAfter: round1(rewardAfterRaw),
    deltaRewardPct,
    deltaCashPct,
    deltaPodiumPct,
    evPer100Energy,
    nearestCutoffLabel: nearest.label,
    distanceToNearestCutoffPts,
    injuryStatus: slot.injuryStatus,
    gamesInSlate: slot.gamesInSlate,
    onCooldown,
    cooldownLabel,
  });

  return {
    cardSlug: slot.card.slug,
    playerSlug: slot.card.playerSlug,
    playerName: slot.card.playerName,
    teamSlug: slot.card.teamSlug,
    teamName: slot.card.teamName,
    pictureUrl: slot.card.pictureUrl ?? null,
    rarity: slot.card.rarity,
    seasonYear: slot.card.seasonYear,
    inSeasonEligible: slot.card.inSeasonEligible,
    starCost: slot.card.starCost,
    slotLabel: slot.slotLabel,
    isCaptainOrMvp: Boolean(slot.isCaptainOrMvp),
    lineupId: context.lineupId,
    lineupName: context.lineupName,
    lineupSource: context.sourceKind,
    format: context.format,
    seasonScope: context.seasonScope,
    currentGrade: step.currentGrade,
    targetGrade: step.targetGrade,
    levelsGained: step.levelsGained,
    energyCost: cost,
    xpSource,
    onCooldown,
    cooldownLabel,
    affordable: step.affordable,
    maxAffordableGrade: step.maxAffordableGrade,
    maxAffordableLevels: step.maxAffordableLevels,
    currentPowerMultiplier: scoreBoost.currentPowerMultiplier,
    targetPowerMultiplier: scoreBoost.targetPowerMultiplier,
    rawPrePowerSlotScore: scoreBoost.rawPrePowerSlotScore,
    currentSlotScore: scoreBoost.currentSlotScore,
    targetSlotScore: scoreBoost.targetSlotScore,
    deltaPts: scoreBoost.deltaPts,
    ptsPer100Energy,
    lineupScoreBefore: round1(meanBefore),
    lineupScoreAfter: round1(meanAfter),
    lineupStdDev: round2(sd),
    rewardCutoffScore: thresholds.rewardCutoffScore,
    cashCutoffScore: thresholds.cashCutoffScore,
    podiumCutoffScore: thresholds.podiumCutoffScore,
    rewardProbBefore: round1(rewardBeforeRaw),
    rewardProbAfter: round1(rewardAfterRaw),
    deltaRewardPct,
    cashProbBefore: round1(cashBeforeRaw),
    cashProbAfter: round1(cashAfterRaw),
    deltaCashPct,
    podiumProbBefore: round1(podiumBeforeRaw),
    podiumProbAfter: round1(podiumAfterRaw),
    deltaPodiumPct,
    deltaEvScore,
    evPer100Energy,
    deltaCashEvUsd,
    deltaEssenceEv,
    cashEvUsdPer100Energy,
    essenceEvPer100Energy,
    evSource: evAfter.source,
    nearestCutoffLabel: nearest.label,
    distanceToNearestCutoffPts,
    verdict: verdictInfo.verdict,
    badgeLabel: verdictInfo.badgeLabel,
    reason: verdictInfo.reason,
  };
}

function verdictPriority(v: EnergyBoostVerdict): number {
  switch (v) {
    case "high_impact":
      return 4;
    case "good_value":
      return 3;
    case "marginal":
      return 2;
    case "save_energy":
      return 1;
    case "max_level":
    default:
      return 0;
  }
}

/**
 * Greedily allocates an available Energy budget +1 level at a time across rostered Pro starters
 * to maximize cumulative lineup payout EV per Energy spent.
 */
export function allocateEnergyBudgetPlan(
  lineups: EnergyBoostLineupContext[],
  availableEnergy: number,
): EnergyBudgetAllocationPlan {
  const budget =
    typeof availableEnergy === "number" && Number.isFinite(availableEnergy) && availableEnergy > 0
      ? Math.floor(availableEnergy)
      : 0;

  if (budget <= 0 || lineups.length === 0) {
    return {
      availableEnergy: budget,
      energySpent: 0,
      energyRemaining: budget,
      allocations: [],
      totalDeltaPts: 0,
      totalDeltaRewardPct: 0,
      totalDeltaCashPct: 0,
      totalDeltaPodiumPct: 0,
      totalDeltaCashEvUsd: 0,
      totalDeltaEssenceEv: 0,
      totalDeltaEvScore: 0,
    };
  }

  // Deduplicate physical cards across lineups (prefer open lineups over generated lineups)
  const sortedContexts = [...lineups].sort((a, b) => {
    if (a.sourceKind !== b.sourceKind) return a.sourceKind === "open" ? -1 : 1;
    return b.totalScore - a.totalScore;
  });

  interface MutableCardState {
    contextIdx: number;
    slot: EnergyBoostLineupSlotInput;
    currentGrade: number;
    initialGrade: number;
    currentPower: number;
    currentSlotScore: number;
  }

  const runningLineupScores = sortedContexts.map((c) => Math.max(0, c.totalScore));
  const runningLineupSds = sortedContexts.map((c) => withCutoffUncertainty(
    typeof c.stdDev === "number" && Number.isFinite(c.stdDev) && c.stdDev > 0
      ? c.stdDev
      : lineupStdDev(
          c.slots.map((s) => ({
            projectedScore: s.slotScore,
            teamSlug: s.card.teamSlug,
          })),
        ) || 18,
    c.benchmark,
  ));

  const seenCardSlugs = new Set<string>();
  const cardStates: MutableCardState[] = [];

  for (let cIdx = 0; cIdx < sortedContexts.length; cIdx += 1) {
    const ctx = sortedContexts[cIdx];
    for (const slot of ctx.slots) {
      if (slot.card.rarity === "common" || slot.card.sealed) continue;
      if (seenCardSlugs.has(slot.card.slug)) continue;
      seenCardSlugs.add(slot.card.slug);
      const g = clampCardLevel(slot.card.grade);
      if (g >= MAX_CARD_LEVEL) continue;
      if (isValidBoostCooldownExpiry(slot.card.boostCooldownUntilMs)) {
        continue;
      }
      if (slot.injuryStatus === "OUT" || slot.gamesInSlate === 0 || slot.slotScore <= 0) continue;
      cardStates.push({
        contextIdx: cIdx,
        slot,
        currentGrade: g,
        initialGrade: g,
        currentPower:
          typeof slot.card.powerMultiplier === "number" &&
          Number.isFinite(slot.card.powerMultiplier) &&
          slot.card.powerMultiplier > 0.5
            ? slot.card.powerMultiplier
            : 1,
        currentSlotScore: slot.slotScore,
      });
    }
  }

  let remaining = budget;
  const accumBySlug = new Map<
    string,
    {
      state: MutableCardState;
      energyCost: number;
      deltaPts: number;
      deltaRewardPct: number;
      deltaCashPct: number;
      deltaPodiumPct: number;
      deltaCashEvUsd: number;
      deltaEssenceEv: number;
      deltaEvScore: number;
    }
  >();

  // At most 20 * cardStates.length single-level steps
  const maxSteps = cardStates.length * MAX_CARD_LEVEL;
  for (let step = 0; step < maxSteps; step += 1) {
    let bestCandidate: {
      state: MutableCardState;
      stepCost: number;
      rec: EnergyBoostRecommendation;
      efficiency: number;
    } | null = null;

    for (const st of cardStates) {
      if (st.currentGrade >= MAX_CARD_LEVEL) continue;
      const stepCost =
        st.currentGrade === st.initialGrade
          ? liveXpNeededForNextLevel(st.slot.card).cost
          : energyCostForNextLevel(st.currentGrade);
      if (stepCost <= 0 || stepCost > remaining) continue;

      const baseCtx = sortedContexts[st.contextIdx];
      const tempCtx: EnergyBoostLineupContext = {
        ...baseCtx,
        totalScore: runningLineupScores[st.contextIdx],
        stdDev: runningLineupSds[st.contextIdx],
      };
      const tempSlot: EnergyBoostLineupSlotInput = {
        ...st.slot,
        card: {
          ...st.slot.card,
          grade: st.currentGrade,
          powerMultiplier: st.currentPower,
        },
        slotScore: st.currentSlotScore,
      };
      const rec = evaluateSlotEnergyBoost(tempCtx, tempSlot, {
        stepMode: "plus_1",
        availableEnergy: remaining,
      });

      if (rec.verdict === "save_energy" || rec.verdict === "max_level" || rec.deltaPts <= 0) {
        continue;
      }

      const efficiency = rec.evPer100Energy + rec.ptsPer100Energy * 0.25;
      if (!bestCandidate || efficiency > bestCandidate.efficiency) {
        bestCandidate = { state: st, stepCost, rec, efficiency };
      }
    }

    if (!bestCandidate) break;

    const { state, stepCost, rec } = bestCandidate;
    remaining -= stepCost;
    state.currentGrade += 1;
    state.currentPower = round3(state.currentPower + XP_BONUS_PER_LEVEL);
    state.currentSlotScore = round2(state.currentSlotScore + rec.deltaPts);
    runningLineupScores[state.contextIdx] = round2(
      runningLineupScores[state.contextIdx] + rec.deltaPts,
    );

    const existing = accumBySlug.get(state.slot.card.slug);
    if (existing) {
      existing.energyCost += stepCost;
      existing.deltaPts += rec.deltaPts;
      existing.deltaRewardPct += rec.deltaRewardPct;
      existing.deltaCashPct += rec.deltaCashPct;
      existing.deltaPodiumPct += rec.deltaPodiumPct;
      existing.deltaCashEvUsd += rec.deltaCashEvUsd;
      existing.deltaEssenceEv += rec.deltaEssenceEv;
      existing.deltaEvScore += rec.deltaEvScore;
    } else {
      accumBySlug.set(state.slot.card.slug, {
        state,
        energyCost: stepCost,
        deltaPts: rec.deltaPts,
        deltaRewardPct: rec.deltaRewardPct,
        deltaCashPct: rec.deltaCashPct,
        deltaPodiumPct: rec.deltaPodiumPct,
        deltaCashEvUsd: rec.deltaCashEvUsd,
        deltaEssenceEv: rec.deltaEssenceEv,
        deltaEvScore: rec.deltaEvScore,
      });
    }
  }

  const allocations: EnergyBudgetAllocationItem[] = Array.from(accumBySlug.values())
    .map((item) => {
      const ctx = sortedContexts[item.state.contextIdx];
      return {
        cardSlug: item.state.slot.card.slug,
        playerName: item.state.slot.card.playerName,
        teamSlug: item.state.slot.card.teamSlug,
        rarity: item.state.slot.card.rarity,
        lineupId: ctx.lineupId,
        lineupName: ctx.lineupName,
        fromGrade: item.state.initialGrade,
        toGrade: item.state.currentGrade,
        levelsGained: item.state.currentGrade - item.state.initialGrade,
        energyCost: item.energyCost,
        deltaPts: round2(item.deltaPts),
        deltaRewardPct: round2(item.deltaRewardPct),
        deltaCashPct: round2(item.deltaCashPct),
        deltaPodiumPct: round2(item.deltaPodiumPct),
        deltaCashEvUsd: round2(item.deltaCashEvUsd),
        deltaEssenceEv: round1(item.deltaEssenceEv),
        deltaEvScore: round2(item.deltaEvScore),
      };
    })
    .sort((a, b) => b.deltaEvScore - a.deltaEvScore || b.deltaPts - a.deltaPts);

  const energySpent = budget - remaining;

  return {
    availableEnergy: budget,
    energySpent,
    energyRemaining: remaining,
    allocations,
    totalDeltaPts: round2(allocations.reduce((s, a) => s + a.deltaPts, 0)),
    totalDeltaRewardPct: round2(allocations.reduce((s, a) => s + a.deltaRewardPct, 0)),
    totalDeltaCashPct: round2(allocations.reduce((s, a) => s + a.deltaCashPct, 0)),
    totalDeltaPodiumPct: round2(allocations.reduce((s, a) => s + a.deltaPodiumPct, 0)),
    totalDeltaCashEvUsd: round2(allocations.reduce((s, a) => s + a.deltaCashEvUsd, 0)),
    totalDeltaEssenceEv: round1(allocations.reduce((s, a) => s + a.deltaEssenceEv, 0)),
    totalDeltaEvScore: round2(allocations.reduce((s, a) => s + a.deltaEvScore, 0)),
  };
}

/**
 * Evaluates and ranks all Pro starter cards across the provided lineup contexts by
 * cutoff impact and Energy ROI, plus computes an optimal budget allocation plan when
 * `availableEnergy` is supplied.
 */
export function evaluateLineupEnergyBoosts(
  lineups: EnergyBoostLineupContext[],
  options: EnergyBoostAnalysisOptions = {},
): EnergyBoostAnalysisResult {
  const stepMode: EnergyBoostStepMode = options.stepMode ?? "plus_1";
  const availableEnergy =
    typeof options.availableEnergy === "number" &&
    Number.isFinite(options.availableEnergy) &&
    options.availableEnergy >= 0
      ? Math.floor(options.availableEnergy)
      : null;

  const byCardSlug = new Map<string, EnergyBoostRecommendation>();

  for (const ctx of lineups) {
    if (!ctx.slots || ctx.slots.length === 0) continue;
    for (const slot of ctx.slots) {
      if (slot.card.rarity === "common" || slot.card.sealed) continue;
      const rec = evaluateSlotEnergyBoost(ctx, slot, { stepMode, availableEnergy });
      const prev = byCardSlug.get(rec.cardSlug);
      if (!prev) {
        byCardSlug.set(rec.cardSlug, rec);
        continue;
      }
      // Prefer open lineups over generated lineups, or higher EV impact on ties
      const preferNew =
        (rec.lineupSource === "open" && prev.lineupSource !== "open") ||
        (rec.lineupSource === prev.lineupSource &&
          (rec.evPer100Energy > prev.evPer100Energy ||
            (rec.evPer100Energy === prev.evPer100Energy && rec.deltaPts > prev.deltaPts)));
      if (preferNew) {
        byCardSlug.set(rec.cardSlug, rec);
      }
    }
  }

  const recommendations = Array.from(byCardSlug.values()).sort((a, b) => {
    // 1. Actionable verdicts before save_energy / max_level
    const vpA = verdictPriority(a.verdict);
    const vpB = verdictPriority(b.verdict);
    const actionableA = vpA >= 2;
    const actionableB = vpB >= 2;
    if (actionableA !== actionableB) return actionableA ? -1 : 1;

    // 2. When a budget is specified, affordable actionable boosts rank first
    if (availableEnergy !== null && a.affordable !== b.affordable) {
      return a.affordable ? -1 : 1;
    }

    // 3. Verdict tier priority
    if (vpA !== vpB) return vpB - vpA;

    // 4. Efficiency per 100 Energy, then total EV score delta, then points per 100 Energy
    if (b.evPer100Energy !== a.evPer100Energy) {
      return b.evPer100Energy - a.evPer100Energy;
    }
    if (b.deltaEvScore !== a.deltaEvScore) {
      return b.deltaEvScore - a.deltaEvScore;
    }
    if (b.ptsPer100Energy !== a.ptsPer100Energy) {
      return b.ptsPer100Energy - a.ptsPer100Energy;
    }
    return b.deltaPts - a.deltaPts;
  });

  const budgetPlan =
    availableEnergy !== null && availableEnergy > 0
      ? allocateEnergyBudgetPlan(lineups, availableEnergy)
      : null;

  const highImpactCount = recommendations.filter((r) => r.verdict === "high_impact").length;

  return {
    stepMode,
    availableEnergy,
    recommendations,
    budgetPlan,
    highImpactCount,
  };
}

/**
 * Converts a generated `SuggestedLineup` into an `EnergyBoostLineupContext`.
 */
export function lineupContextFromSuggestedLineup(
  lineup: SuggestedLineup,
  options: {
    lineupId?: string;
    lineupName?: string;
    seasonScope?: "in_season" | "classic" | "arena";
    benchmarks?: LeaderboardBenchmark[];
    ageFilter?: LineupAgeFilter;
  } = {},
): EnergyBoostLineupContext {
  const scope: "in_season" | "classic" | "arena" =
    options.seasonScope ??
    (lineup.format.startsWith("arena")
      ? "arena"
      : lineup.inSeasonCount >= 4
        ? "in_season"
        : "classic");
  const benchmark = findBenchmarkForFormat(
    options.benchmarks,
    lineup.format,
    scope,
    options.ageFilter ?? "all",
  );
  const stdDev =
    typeof lineup.stdDev === "number" && Number.isFinite(lineup.stdDev) && lineup.stdDev > 0
      ? lineup.stdDev
      : lineupStdDev(
          lineup.slots.map((s) => ({
            projectedScore: s.slotScore,
            teamSlug: s.evaluated.card.teamSlug,
          })),
        );

  return {
    lineupId: options.lineupId ?? `generated-${lineup.format}-${lineup.rank}`,
    lineupName: options.lineupName ?? `Auto-Built #${lineup.rank}`,
    sourceKind: "generated",
    format: lineup.format,
    seasonScope: scope,
    totalScore: lineup.totalScore,
    stdDev,
    benchmark,
    slots: lineup.slots.map((s) => ({
      slotLabel: s.slotLabel,
      card: s.evaluated.card,
      slotScore: s.slotScore,
      isCaptainOrMvp: s.isCaptainOrMvp,
      injuryStatus: s.evaluated.injuryStatus,
      gamesInSlate: s.evaluated.gamesInSlate,
      cv: s.evaluated.cv,
    })),
  };
}

function inferEntryFormatAndScope(entry: CurrentLineupEntry): {
  format: LineupFormat;
  seasonScope: "in_season" | "classic" | "arena";
} {
  const raw = `${entry.leaderboardSlug} ${entry.leaderboardName} ${entry.name}`.toLowerCase();
  const hasExplicitProScope =
    entry.seasonScope === "in_season" ||
    entry.seasonScope === "classic" ||
    raw.includes("in_season") ||
    raw.includes("in-season") ||
    raw.includes("in season") ||
    raw.includes("classic");
  const looksLikeArenaRoom =
    /\barena_(?:75|150|200|contender|champion|room)\b|arena\s+room/.test(raw);
  const isArena =
    entry.contestKind === "arena" ||
    (entry.contestKind !== "pro" &&
      !hasExplicitProScope &&
      (looksLikeArenaRoom || raw.includes("arena")));

  const seasonScope: "in_season" | "classic" | "arena" = isArena
    ? "arena"
    : entry.seasonScope ??
      (raw.includes("in_season") || raw.includes("in-season") || raw.includes("in season")
        ? "in_season"
        : "classic");

  if (entry.starCap === 11 || raw.includes("contender") || raw.includes("arena_75")) {
    return {
      format: isArena ? "arena_contender_12" : "contender_11",
      seasonScope,
    };
  }
  if (raw.includes("uncapped")) {
    return { format: "uncapped", seasonScope };
  }
  return {
    format: isArena ? "arena_champion_15" : "champion_16",
    seasonScope,
  };
}

/**
 * Resolves synced / open `CurrentLineupEntry[]` against the manager's `GalleryCard[]`
 * into `EnergyBoostLineupContext[]` so the Energy Boost Advisor can evaluate live open lineups.
 */
export function lineupContextsFromCurrentLineups(
  entries: CurrentLineupEntry[],
  cards: GalleryCard[],
  options: {
    projectionSource: ProjectionSource;
    customProjectionsRaw: string;
    injuriesByName: Record<string, InjuryReportEntry>;
    gamesPerTeam: Record<string, number>;
    scheduleByTeam?: Record<string, TeamSlateSchedule>;
    benchmarks?: LeaderboardBenchmark[];
  },
): EnergyBoostLineupContext[] {
  if (!entries.length || !cards.length) return [];
  const customMap = parseCustomProjections(options.customProjectionsRaw);
  const proCards = cards.filter((c) => c.rarity !== "common" && !c.sealed);
  const bySlug = new Map(proCards.map((c) => [c.slug, c]));

  const out: EnergyBoostLineupContext[] = [];

  for (const entry of entries) {
    const resolvedCards: GalleryCard[] = [];
    const usedSlugs = new Set<string>();

    for (const slug of entry.cardSlugs ?? []) {
      const matched = bySlug.get(slug);
      if (matched && !usedSlugs.has(matched.slug)) {
        resolvedCards.push(matched);
        usedSlugs.add(matched.slug);
      }
    }

    if (resolvedCards.length < 5 && (entry.playerNames?.length ?? 0) > 0) {
      for (let i = 0; i < (entry.playerNames?.length ?? 0); i += 1) {
        if (resolvedCards.length >= 5) break;
        const rawName = entry.playerNames![i];
        const normTarget = normalizePlayerName(rawName);
        if (!normTarget) continue;
        const candidate = proCards.find((c) => {
          if (usedSlugs.has(c.slug)) return false;
          const normCard = normalizePlayerName(c.playerName);
          return normCard === normTarget;
        });
        if (candidate) {
          resolvedCards.push(candidate);
          usedSlugs.add(candidate.slug);
        }
      }
    }

    if (resolvedCards.length === 0) continue;

    const { format, seasonScope } = inferEntryFormatAndScope(entry);
    const evaluated = resolvedCards.map((c) =>
      evaluateCardForLineup(
        c,
        options.projectionSource,
        customMap,
        options.injuriesByName,
        options.gamesPerTeam,
        options.scheduleByTeam,
      ),
    );

    const slots: EnergyBoostLineupSlotInput[] = evaluated.map((ev, idx) => {
      const isCap =
        entry.captainCardSlug !== null
          ? ev.card.slug === entry.captainCardSlug
          : idx === 0 && format === "daily_120_mvp";
      let slotLabel = "FLEX";
      if (ev.card.positions.includes("basketball_guard")) slotLabel = "G";
      else if (ev.card.positions.includes("basketball_forward")) slotLabel = "F";
      else if (ev.card.positions.includes("basketball_center")) slotLabel = "C";
      return {
        slotLabel,
        card: ev.card,
        slotScore: ev.effectiveScore,
        isCaptainOrMvp: isCap,
        injuryStatus: ev.injuryStatus,
        gamesInSlate: ev.gamesInSlate,
        cv: ev.cv,
      };
    });

    const totalScore = round1(slots.reduce((s, sl) => s + sl.slotScore, 0));
    const variance = computeLineupVariance(
      evaluated.map((ev) => ({ slotScore: ev.effectiveScore, evaluated: ev })),
      options.scheduleByTeam,
    );
    const stdDev = round2(Math.sqrt(Math.max(1, variance)));
    const benchmark = findBenchmarkForFormat(options.benchmarks, format, seasonScope, "all");

    out.push({
      lineupId: entry.id,
      lineupName: entry.name || entry.leaderboardName || "Open Lineup",
      sourceKind: "open",
      format,
      seasonScope,
      totalScore,
      stdDev,
      slots,
      benchmark,
    });
  }

  return out;
}
