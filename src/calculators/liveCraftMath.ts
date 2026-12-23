import {
  canonicalizeNbaTeamSlug,
  getActiveNbaSeasonYear,
  LIVE_CRAFT_CLUE_CONFIGS,
  LIVE_CRAFT_DRAW_CONFIGS,
  NBA_CANONICAL_TEAMS,
  NBA_DIVISION_LABELS,
  NBA_GAMEPLAY_TIER_META,
  NBA_GAMEPLAY_TIERS,
  NBA_TEAM_DIVISION,
  NBA_TEAM_META,
} from "../shared/constants";
import type {
  CraftDrawOdds,
  CraftPoolPlayer,
  CraftRules,
  LiveCraftAnalysis,
  LiveCraftCard,
  LiveCraftClueAdvice,
  LiveCraftClueBalance,
  LiveCraftClueType,
  LiveCraftDrawType,
  LiveCraftPlayerOdds,
  LiveCraftPostPickSummary,
  LiveCraftRuledOutTeam,
  LiveCraftSlotAnalysis,
  LiveCraftSnapshot,
  LiveCraftSnowglobeTarget,
  LiveCraftTeamOdds,
  NbaDivision,
  NbaGameplayTier,
  NbaPosition,
  Rarity,
} from "../shared/types";
import {
  formatCraftEventCountdown,
  getCraftEventsForRarity,
  getOtherRarityCraftHighlights,
  type CraftEventCountdownInfo,
  type CraftRarityEventsSummary,
  type OtherRarityCraftHighlight,
} from "./countdownMath";
import { evaluateShuffleDecision, resolveCraftPlayerDivision, resolveCraftPlayerStars } from "./craftAdvisorMath";
import { simulateClues, type ClueCandidate } from "./craftClueMath";
import {
  buildPriceEstimator,
  craftValueCents,
  DEFAULT_DRAW_MIX,
  gameplayTierFromStars,
  MIN_PRICED_SHARE,
  normalizeNbaGameplayTier,
  playerSupplyWeight,
  QUALITY_TO_FALLBACK_GAMEPLAY_TIER,
  resolvePlayerGameplayTier,
} from "./craftOdds";
import { MODEL } from "./modelTuning";

export {
  normalizeNbaGameplayTier,
  resolvePlayerGameplayTier,
  formatCraftEventCountdown,
  getCraftEventsForRarity,
  getOtherRarityCraftHighlights,
  type CraftEventCountdownInfo,
  type CraftRarityEventsSummary,
  type OtherRarityCraftHighlight,
};
import { classifyListingQuestLabels } from "./questOptimizerMath";

const CANONICAL_TEAM_BY_SLUG = new Map(
  NBA_CANONICAL_TEAMS.map((t) => [t.slug, t]),
);

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function estimateStarsFromL10(l10: number | null): number | null {
  if (l10 === null || !Number.isFinite(l10)) return null;
  if (l10 >= 46) return 5;
  if (l10 >= 41) return 4.5;
  if (l10 >= 36) return 4;
  if (l10 >= 32) return 3.5;
  if (l10 >= 27) return 3;
  if (l10 >= 22) return 2.5;
  if (l10 >= 16) return 2;
  if (l10 >= 10) return 1.5;
  return 1;
}

export function normalizeNbaDivision(raw: string | null | undefined): NbaDivision | null {
  if (!raw) return null;
  const clean = raw.trim().toUpperCase().replace(/\s+DIVISION$/i, "").replace(/[\s_-]+/g, "");
  if (clean === "ATLANTIC") return "ATLANTIC";
  if (clean === "CENTRAL") return "CENTRAL";
  if (clean === "SOUTHEAST") return "SOUTHEAST";
  if (clean === "NORTHWEST") return "NORTHWEST";
  if (clean === "PACIFIC") return "PACIFIC";
  if (clean === "SOUTHWEST") return "SOUTHWEST";
  return null;
}

export function normalizeNbaPosition(raw: string | null | undefined): NbaPosition | null {
  if (!raw) return null;
  const clean = raw.trim().toLowerCase();
  if (
    clean === "basketball_guard" ||
    clean === "guard" ||
    clean === "g" ||
    clean === "pg" ||
    clean === "sg"
  ) {
    return "basketball_guard";
  }
  if (
    clean === "basketball_forward" ||
    clean === "forward" ||
    clean === "f" ||
    clean === "sf" ||
    clean === "pf"
  ) {
    return "basketball_forward";
  }
  if (clean === "basketball_center" || clean === "center" || clean === "c") {
    return "basketball_center";
  }
  return null;
}

export function classifyLiveCraftDrawType(
  drawName?: string | null,
  drawDescription?: string | null,
): LiveCraftDrawType {
  const combined = `${drawName ?? ""} ${drawDescription ?? ""}`.toLowerCase();
  if (
    /special[\s_-]?star|guaranteed[\s_-]?star|aim[\s_-]?for[\s_-]?(?:the[\s_-]?)?star/.test(
      combined,
    )
  ) {
    return "special_star";
  }
  if (/full[\s_-]?key|impact[\s_-]?or[\s_-]?better|all[\s_-]?key/.test(combined)) {
    return "full_key";
  }
  if (/full[\s_-]?roster|no[\s_-]?dnp|roster[\s_-]?or[\s_-]?better/.test(combined)) {
    return "full_roster";
  }
  if (/\bstar\b/.test(combined) && !/\bstandard\b/.test(combined)) {
    return "special_star";
  }
  return "standard";
}

function binomial(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let res = 1;
  for (let i = 1; i <= k; i += 1) {
    res = (res * (n - i + 1)) / i;
  }
  return res;
}

/**
 * Exact density weight of selecting an item at rank quantile u in [0, 1]
 * when keeping the top `keepK` out of `totalN` i.i.d. draws (integrates to 1 over [0, 1]).
 */
function topKOfNOrderWeight(u: number, keepK: number, totalN: number): number {
  const clampedU = Math.max(0, Math.min(1, u));
  const oneMinusU = 1 - clampedU;
  let probAtMostKMinus1Better = 0;
  for (let j = 0; j < keepK; j += 1) {
    probAtMostKMinus1Better +=
      binomial(totalN - 1, j) * Math.pow(oneMinusU, j) * Math.pow(clampedU, totalN - 1 - j);
  }
  return (totalN / keepK) * probAtMostKMinus1Better;
}

/** Integrates top-K-of-N order density over each of the 9 Gameplay Tiers (worst DNP -> best GOAT). */
function applyTopKOrderShift(
  baseProbs: Record<NbaGameplayTier, number>,
  keepK: number,
  totalN: number,
): Record<NbaGameplayTier, number> {
  const out = {} as Record<NbaGameplayTier, number>;
  const worstToBest = [...NBA_GAMEPLAY_TIERS].reverse();
  let cum = 0;
  let sum = 0;
  const steps = 16;
  for (const tier of worstToBest) {
    const p = Math.max(0, baseProbs[tier] ?? 0);
    if (p <= 0) {
      out[tier] = 0;
      continue;
    }
    let integral = 0;
    const du = p / steps;
    for (let s = 0; s < steps; s += 1) {
      const uMid = cum + (s + 0.5) * du;
      integral += topKOfNOrderWeight(uMid, keepK, totalN) * du;
    }
    cum += p;
    out[tier] = integral;
    sum += integral;
  }
  if (sum > 0) {
    for (const tier of NBA_GAMEPLAY_TIERS) {
      out[tier] = (out[tier] ?? 0) / sum;
    }
  }
  return out;
}

/**
 * Computes exact per-slot Gameplay Tier probabilities (summing to 1.0)
 * given draw type, whether 50/50 (Keep Best 5) is active, and whether
 * BEST_STAR_RANK revealed the board's highest Gameplay Tier.
 */
export function computeEffectiveTierDistribution(
  drawType: LiveCraftDrawType,
  options: {
    fiftyFiftyActive?: boolean;
    bestGameplayTier?: NbaGameplayTier | null;
    selectableSlots?: number;
    /** When true, only zeroes tiers strictly above bestGameplayTier without forcing >=1 more hit. */
    capOnly?: boolean;
    /** Live odds; the built-in table without them. */
    table?: CraftDrawOdds;
  } = {},
): Record<NbaGameplayTier, number> {
  const table: CraftDrawOdds = options.table ?? LIVE_CRAFT_DRAW_CONFIGS;
  const cfg = table[drawType] ?? table.standard;
  const fiftyFifty = Boolean(options.fiftyFiftyActive);
  const stdProbs = {} as Record<NbaGameplayTier, number>;
  let stdSum = 0;
  for (const tier of NBA_GAMEPLAY_TIERS) {
    const v = Math.max(0, cfg.tierOddsPct[tier] ?? 0) / 100;
    stdProbs[tier] = v;
    stdSum += v;
  }
  if (stdSum > 0) {
    for (const tier of NBA_GAMEPLAY_TIERS) stdProbs[tier] /= stdSum;
  }

  let probs: Record<NbaGameplayTier, number>;
  if (cfg.guaranteedSlotOddsPct) {
    const starSlotProbs = {} as Record<NbaGameplayTier, number>;
    let starSum = 0;
    for (const tier of NBA_GAMEPLAY_TIERS) {
      const v = Math.max(0, cfg.guaranteedSlotOddsPct[tier] ?? 0) / 100;
      starSlotProbs[tier] = v;
      starSum += v;
    }
    if (starSum > 0) {
      for (const tier of NBA_GAMEPLAY_TIERS) starSlotProbs[tier] /= starSum;
    }

    if (fiftyFifty) {
      // Guaranteed Star+ card always survives into Top 5 (1/5 of kept slots);
      // remaining 4 kept slots are the Top 4 of the 9 standard cards.
      const top4Of9 = applyTopKOrderShift(stdProbs, 4, 9);
      probs = {} as Record<NbaGameplayTier, number>;
      for (const tier of NBA_GAMEPLAY_TIERS) {
        probs[tier] = 0.2 * starSlotProbs[tier] + 0.8 * top4Of9[tier];
      }
    } else {
      probs = {} as Record<NbaGameplayTier, number>;
      for (const tier of NBA_GAMEPLAY_TIERS) {
        probs[tier] = 0.1 * starSlotProbs[tier] + 0.9 * stdProbs[tier];
      }
    }
  } else if (fiftyFifty) {
    probs = applyTopKOrderShift(stdProbs, 5, 10);
  } else {
    probs = { ...stdProbs };
  }

  // Condition on BEST_STAR_RANK: max tier across the draw == bestGameplayTier
  const bestTier = options.bestGameplayTier ?? null;
  if (bestTier) {
    const bestRank = NBA_GAMEPLAY_TIER_META[bestTier].rank;
    for (const tier of NBA_GAMEPLAY_TIERS) {
      if (NBA_GAMEPLAY_TIER_META[tier].rank < bestRank) {
        probs[tier] = 0;
      }
    }
    const lowerSum = NBA_GAMEPLAY_TIERS.reduce(
      (s, tier) => (NBA_GAMEPLAY_TIER_META[tier].rank > bestRank ? s + probs[tier] : s),
      0,
    );
    const pMax = probs[bestTier] ?? 0;
    const pAtOrBelow = pMax + lowerSum;

    if (options.capOnly) {
      if (pAtOrBelow <= 0) {
        for (const tier of NBA_GAMEPLAY_TIERS) {
          probs[tier] = tier === bestTier ? 1 : 0;
        }
      }
    } else {
      const slotCount = Math.max(1, options.selectableSlots ?? (fiftyFifty ? 5 : 10));
      if (pAtOrBelow > 0) {
        const q = pMax / pAtOrBelow;
        let expectedMaxShare: number;
        if (lowerSum <= 0) {
          expectedMaxShare = 1;
        } else if (q <= 1e-9) {
          expectedMaxShare = 1 / slotCount;
        } else {
          const denom = 1 - Math.pow(1 - q, slotCount);
          expectedMaxShare = denom > 1e-9 ? Math.min(1, q / denom) : 1 / slotCount;
        }
        probs[bestTier] = expectedMaxShare;
        const remMass = Math.max(0, 1 - expectedMaxShare);
        for (const tier of NBA_GAMEPLAY_TIERS) {
          if (NBA_GAMEPLAY_TIER_META[tier].rank > bestRank) {
            probs[tier] = lowerSum > 0 ? (probs[tier] / lowerSum) * remMass : 0;
          }
        }
      } else {
        // Edge case: draw type normally had 0% at bestTier, but Sorare reported it
        for (const tier of NBA_GAMEPLAY_TIERS) {
          probs[tier] = tier === bestTier ? 1 : 0;
        }
      }
    }
  }

  // Final normalization guard
  const total = NBA_GAMEPLAY_TIERS.reduce((s, t) => s + (probs[t] ?? 0), 0);
  if (total > 0) {
    for (const tier of NBA_GAMEPLAY_TIERS) {
      probs[tier] = (probs[tier] ?? 0) / total;
    }
  }
  return probs;
}

interface IndexedPoolPlayer {
  player: CraftPoolPlayer;
  teamSlug: string | null;
  teamAbbr: string | null;
  division: NbaDivision | null;
  gameplayTier: NbaGameplayTier;
  starCost: number;
  supply: number;
  questLabels: string[];
  advancesCollection: boolean;
}

function buildClueBalanceLookup(
  balances: LiveCraftClueBalance[],
  rarity: Rarity,
): Map<LiveCraftClueType, LiveCraftClueBalance> {
  const map = new Map<LiveCraftClueType, LiveCraftClueBalance>();
  for (const b of balances) {
    if (b.rarity === rarity) {
      map.set(b.clueType, b);
    }
  }
  return map;
}

function isStarPlusTier(tier: NbaGameplayTier): boolean {
  return tier === "GOAT" || tier === "STAR_PLUS" || tier === "STAR";
}

function isKeyPlusTier(tier: NbaGameplayTier): boolean {
  return isStarPlusTier(tier) || tier === "IMPACT_PLUS" || tier === "IMPACT";
}

function buildRuledOutReason(args: {
  teamDivision: NbaDivision;
  activeDivisions: Set<NbaDivision>;
  allSelectableHaveDivision: boolean;
  hasPositionClue: boolean;
  hasCountryClue: boolean;
  bestGameplayTier: NbaGameplayTier | null;
  drawType: LiveCraftDrawType;
  fiftyFiftyActive: boolean;
  inPoolAtAll: boolean;
}): string {
  if (!args.inPoolAtAll) return "Not in craft pool";
  if (
    args.allSelectableHaveDivision &&
    args.activeDivisions.size > 0 &&
    !args.activeDivisions.has(args.teamDivision)
  ) {
    return args.fiftyFiftyActive
      ? `${NBA_DIVISION_LABELS[args.teamDivision]} cut (50/50 + Div)`
      : `${NBA_DIVISION_LABELS[args.teamDivision]} not on board`;
  }
  if (args.hasCountryClue) {
    return "No matching country";
  }
  if (args.bestGameplayTier && args.hasPositionClue) {
    return "No eligible tier + pos";
  }
  if (args.hasPositionClue) {
    return "No matching position";
  }
  if (args.bestGameplayTier) {
    return `Above ${NBA_GAMEPLAY_TIER_META[args.bestGameplayTier].shortLabel} cap`;
  }
  if (args.drawType === "full_key") return "No Key+ players";
  if (args.drawType === "full_roster") return "No Roster+ players";
  return "0% eligible";
}

export interface EvaluateLiveCraftOptions {
  rarity?: Rarity;
  collectionNeedSlugs?: Set<string>;
  craftCostEssence?: number;
  fallbackDrawType?: LiveCraftDrawType;
  /** Live clue costs and refund share from Sorare; the built-in ones without them. */
  rules?: CraftRules | null;
  nowMs?: number;
}

/**
 * Pure, zero-DOM Bayesian live craft analyzer for Sorare NBA Pro Crafting.
 * Computes exact per-slot and board-wide team odds, ruled-out teams (0%),
 * top player hits, best face-down card slot, next clue recommendations,
 * and post-pick Essence Refund / Reshuffle verdicts.
 */
export function evaluateLiveCraftBoard(
  poolPlayers: CraftPoolPlayer[],
  snapshot: LiveCraftSnapshot | null,
  options: EvaluateLiveCraftOptions = {},
): LiveCraftAnalysis {
  const collectionNeedSlugs = options.collectionNeedSlugs ?? new Set<string>();
  const craftCostEssence = Math.max(100, Math.round(options.craftCostEssence ?? 1000));
  const activeSeason = getActiveNbaSeasonYear();

  const rawPull = snapshot?.activePull ?? null;
  const rarity: Rarity =
    options.rarity ?? rawPull?.rarity ?? snapshot?.rarity ?? "limited";
  const pull = rawPull && rawPull.rarity === rarity ? rawPull : null;
  const drawType: LiveCraftDrawType =
    pull?.drawType ?? options.fallbackDrawType ?? "standard";
  const drawCfg = LIVE_CRAFT_DRAW_CONFIGS[drawType] ?? LIVE_CRAFT_DRAW_CONFIGS.standard;
  const drawName = pull?.drawName || drawCfg.label;

  const indexed: IndexedPoolPlayer[] = poolPlayers.map((player) => {
    const teamSlug = canonicalizeNbaTeamSlug(player.teamSlug);
    const canonTeam = teamSlug ? CANONICAL_TEAM_BY_SLUG.get(teamSlug) : undefined;
    const division =
      resolveCraftPlayerDivision(player) ??
      canonTeam?.division ??
      (teamSlug ? NBA_TEAM_DIVISION[teamSlug] ?? null : null);
    const gameplayTier = resolvePlayerGameplayTier(player);
    const starCost = resolveCraftPlayerStars(player);
    const teamAbbr =
      canonTeam?.abbr ?? (teamSlug ? NBA_TEAM_META[teamSlug]?.abbr ?? null : null);
    const questLabels = classifyListingQuestLabels(
      player.playerSlug,
      teamSlug ?? player.teamSlug,
      activeSeason,
      true,
    );
    return {
      player,
      teamSlug,
      teamAbbr,
      division,
      gameplayTier,
      starCost,
      supply: playerSupplyWeight(player),
      questLabels,
      advancesCollection: collectionNeedSlugs.has(player.playerSlug),
    };
  });

  const indexedBySlug = new Map(indexed.map((it) => [it.player.playerSlug, it]));
  const teamsInPoolSet = new Set(
    indexed.map((it) => it.teamSlug).filter((s): s is string => Boolean(s)),
  );
  const pricedPlayerCount = indexed.filter((it) => it.player.floorCents !== null).length;

  // Supply totals per Gameplay Tier
  const tierTotalSupply: Record<NbaGameplayTier, number> = {
    GOAT: 0,
    STAR_PLUS: 0,
    STAR: 0,
    IMPACT_PLUS: 0,
    IMPACT: 0,
    ROSTER_PLUS: 0,
    ROSTER: 0,
    DNP_PLUS: 0,
    DNP: 0,
  };
  for (const it of indexed) {
    tierTotalSupply[it.gameplayTier] += it.supply;
  }

  const cards: LiveCraftCard[] = pull?.cards ?? [];
  const hasCards = cards.length > 0;
  const revealedCardCount = hasCards ? cards.filter((c) => c.revealedCard !== null).length : 0;
  const hasPickedCard = hasCards && (cards.some((c) => c.picked) || revealedCardCount >= 2);
  const fiftyFiftyActive = hasCards && cards.some((c) => c.fiftyFiftySelected === true);
  const bestGameplayTier: NbaGameplayTier | null =
    pull?.bestGameplayTier ??
    (pull?.bestQuality ? QUALITY_TO_FALLBACK_GAMEPLAY_TIER[pull.bestQuality] : null);
  const reshuffled = Boolean(pull?.reshuffled);
  const hasDivisionClue = hasCards && cards.some((c) => c.division !== null);
  const hasPositionClue = hasCards && cards.some((c) => c.position !== null);
  const hasCountryClue = hasCards && cards.some((c) => c.countryCode !== null);
  const mode: LiveCraftAnalysis["mode"] = !pull || !hasCards
    ? "pre_craft"
    : hasPickedCard
      ? "post_pick"
      : "active_draw";

  const activeClueLabels: string[] = [];
  if (fiftyFiftyActive) activeClueLabels.push("50/50 Best 5");
  if (bestGameplayTier) {
    activeClueLabels.push(`Best: ${NBA_GAMEPLAY_TIER_META[bestGameplayTier].shortLabel}`);
  }
  if (hasDivisionClue) activeClueLabels.push("Division");
  if (hasPositionClue) activeClueLabels.push("Position");
  if (hasCountryClue) activeClueLabels.push("Country");
  if (reshuffled) activeClueLabels.push("Reshuffled");

  const selectableRawCards = cards.filter((c) => {
    if (c.picked || c.revealedCard) return false;
    if (fiftyFiftyActive && c.fiftyFiftySelected !== true) return false;
    return true;
  });
  const selectableSlotCount =
    mode === "pre_craft" ? 10 : selectableRawCards.length;

  // Already-revealed players on other slots cannot appear again on unrevealed slots
  const revealedPlayerSlugs = new Set<string>();
  let bestTierAlreadyRevealed = false;
  for (const c of cards) {
    if (c.revealedCard?.playerSlug) {
      revealedPlayerSlugs.add(c.revealedCard.playerSlug);
      const revTier =
        c.gameplayTier ?? indexedBySlug.get(c.revealedCard.playerSlug)?.gameplayTier ?? null;
      if (bestGameplayTier && revTier === bestGameplayTier) {
        bestTierAlreadyRevealed = true;
      }
    }
  }

  // Normalize helper over populated tiers in the loaded pool
  const normalizeOverPopulated = (
    dist: Record<NbaGameplayTier, number>,
  ): Record<NbaGameplayTier, number> => {
    const out = { ...dist };
    const popSum = NBA_GAMEPLAY_TIERS.reduce(
      (s, t) => (tierTotalSupply[t] > 0 ? s + out[t] : s),
      0,
    );
    if (popSum > 0) {
      for (const t of NBA_GAMEPLAY_TIERS) {
        out[t] = tierTotalSupply[t] > 0 ? out[t] / popSum : 0;
      }
    }
    return out;
  };

  // Board-level effective tier distribution (for display & pre_craft)
  const table = snapshot?.drawOdds ?? undefined;
  const rawTierDist = computeEffectiveTierDistribution(drawType, {
    table,
    fiftyFiftyActive,
    bestGameplayTier,
    selectableSlots: Math.max(1, selectableSlotCount),
    capOnly: bestTierAlreadyRevealed,
  });
  const tierProbs = normalizeOverPopulated(rawTierDist);

  // Per-slot unconditioned (tier <= bestGameplayTier) prior for exact joint Bayes
  // across slots when BEST_STAR_RANK is active in active_draw mode.
  const slotPriorTierProbs =
    mode === "active_draw" && bestGameplayTier && !bestTierAlreadyRevealed
      ? normalizeOverPopulated(
          computeEffectiveTierDistribution(drawType, {
            table,
            fiftyFiftyActive,
            bestGameplayTier,
            selectableSlots: Math.max(1, selectableSlotCount),
            capOnly: true,
          }),
        )
      : tierProbs;

  const tierProbabilitiesPct = {} as Record<NbaGameplayTier, number>;
  for (const t of NBA_GAMEPLAY_TIERS) {
    tierProbabilitiesPct[t] = round2((tierProbs[t] ?? 0) * 100);
  }

  // Base per-player prior weight under current tierProbs
  const basePlayerPrior = (it: IndexedPoolPlayer, dist: Record<NbaGameplayTier, number>): number => {
    const tProb = dist[it.gameplayTier] ?? 0;
    const tSup = tierTotalSupply[it.gameplayTier];
    if (tProb <= 0 || tSup <= 0) return 0;
    return tProb * (it.supply / tSup);
  };

  // Compute baseline expected value of 1,000E (for Refund & Keep-5 & Reshuffle math)
  const computeWeightedEvCents = (
    entries: Array<{ item: IndexedPoolPlayer; prob: number }>,
  ): number | null => {
    if (pricedPlayerCount === 0 || entries.length === 0) return null;
    let sum = 0;
    let pSum = 0;
    let all = 0;
    for (const e of entries) {
      if (e.prob <= 0) continue;
      all += e.prob;
      const floor = priceOf(e.item.player);
      if (floor === null) continue;
      sum += floor * e.prob;
      pSum += e.prob;
    }
    return all > 0 && pSum / all >= MIN_PRICED_SHARE ? Math.round(sum / pSum) : null;
  };

  const priceOf = buildPriceEstimator(poolPlayers);
  const refundRatio =
    pull && typeof pull.refundAmountInShards === "number" && Number.isFinite(pull.refundAmountInShards)
      ? Math.max(0, pull.refundAmountInShards) / craftCostEssence
      : (options.rules?.refundRatio ?? 0.2);
  const craftValue = craftValueCents(
    poolPlayers,
    refundRatio,
    snapshot?.chestsByRarity?.[rarity]?.drawMix ?? DEFAULT_DRAW_MIX,
    table,
  );
  const baselineEssenceValuePer1000Cents =
    craftValue === null ? null : Math.round(craftValue * (1000 / craftCostEssence));
  const refundCents = craftValue === null ? 0 : Math.round(craftValue * refundRatio);

  // Per-slot posterior distributions (for selectable cards, or 1 virtual slot in pre_craft)
  interface SlotPosterior {
    card: LiveCraftCard;
    status: LiveCraftSlotAnalysis["status"];
    probs: Array<{ item: IndexedPoolPlayer; prob: number }>;
  }

  const slotPosteriors: SlotPosterior[] = [];

  if (mode !== "pre_craft") {
    for (const card of cards) {
      const status: LiveCraftSlotAnalysis["status"] = card.picked
        ? "picked"
        : card.revealedCard
          ? "revealed"
          : fiftyFiftyActive && card.fiftyFiftySelected !== true
            ? "eliminated_5050"
            : "selectable";

      if (status !== "selectable") {
        slotPosteriors.push({ card, status, probs: [] });
        continue;
      }

      const eligible = indexed.filter((it) => {
        if (revealedPlayerSlugs.has(it.player.playerSlug)) return false;
        if (card.gameplayTier && it.gameplayTier !== card.gameplayTier) return false;
        if (card.quality && it.player.qualityTier !== card.quality) return false;
        if (card.division && it.division !== card.division) return false;
        if (card.position && !it.player.positions.includes(card.position)) return false;
        if (
          card.countryCode &&
          it.player.countryCode &&
          it.player.countryCode.toUpperCase() !== card.countryCode.toUpperCase()
        ) {
          return false;
        }
        if ((slotPriorTierProbs[it.gameplayTier] ?? 0) <= 0) return false;
        return true;
      });

      const weighted = eligible
        .map((item) => ({
          item,
          w: card.gameplayTier ? item.supply : basePlayerPrior(item, slotPriorTierProbs),
        }))
        .filter((e) => e.w > 0);
      const totalW = weighted.reduce((s, e) => s + e.w, 0);
      const probs =
        totalW > 0
          ? weighted.map((e) => ({ item: e.item, prob: e.w / totalW }))
          : [];
      slotPosteriors.push({ card, status, probs });
    }

    // Exact joint Bayesian BEST_STAR_RANK conditioning across selectable slots:
    // Given per-slot conditional mass g_i = P(tier_i = T_max | clue_i, tier_i <= T_max),
    // the event E = {at least one selectable slot has tier = T_max} has probability
    // P(E) = 1 - prod_j (1 - g_j), so P(tier_i = T_max | E) = g_i / P(E).
    // This simultaneously prevents multi-slot over-counting AND deduces 100% when
    // only one slot can hold T_max.
    if (bestGameplayTier && !bestTierAlreadyRevealed) {
      const selectablePosts = slotPosteriors.filter((sp) => sp.status === "selectable");
      const slotMaxMass = selectablePosts.map((sp) =>
        sp.probs.reduce(
          (s, e) => (e.item.gameplayTier === bestGameplayTier ? s + e.prob : s),
          0,
        ),
      );
      let prodNotMax = 1;
      for (const g of slotMaxMass) {
        prodNotMax *= Math.max(0, 1 - Math.min(1, g));
      }
      const probAtLeastOneMax = 1 - prodNotMax;
      if (probAtLeastOneMax > 1e-12) {
        selectablePosts.forEach((sp, idx) => {
          const g = slotMaxMass[idx];
          if (g <= 0) return;
          const targetG = Math.min(1, g / probAtLeastOneMax);
          const lowerMass = Math.max(0, 1 - g);
          const targetLower = Math.max(0, 1 - targetG);
          sp.probs = sp.probs.map((e) => {
            if (e.item.gameplayTier === bestGameplayTier) {
              return { item: e.item, prob: (e.prob / g) * targetG };
            }
            return {
              item: e.item,
              prob: lowerMass > 0 ? (e.prob / lowerMass) * targetLower : 0,
            };
          });
        });
      }
    }
  }

  // Helper to build team odds, ruled-out teams, and top players from a list of slot probability maps
  const summarizeDistributions = (
    slotDists: Array<Array<{ item: IndexedPoolPlayer; prob: number }>>,
    activeDivs: Set<NbaDivision>,
    slotIndices: Array<number | null>,
    allSelectableHaveDivision: boolean,
    slotHasCountryClue: boolean,
  ): {
    topTeams: LiveCraftTeamOdds[];
    ruledOutTeams: LiveCraftRuledOutTeam[];
    topBestPlayers: LiveCraftPlayerOdds[];
    mostLikelyPlayers: LiveCraftPlayerOdds[];
    goatPct: number;
    starPlusPct: number;
    keyPlusPct: number;
    expectedL10: number | null;
    expectedValueCents: number | null;
  } => {
    const populatedSlotCount = slotDists.filter((d) => d.length > 0).length;
    if (slotDists.length === 0 || populatedSlotCount === 0) {
      return {
        topTeams: [],
        ruledOutTeams: NBA_CANONICAL_TEAMS.map((t) => ({
          teamSlug: t.slug,
          teamName: t.name,
          abbr: t.abbr,
          division: t.division,
          reason: teamsInPoolSet.has(t.slug) ? "No selectable cards" : "Not in craft pool",
        })),
        topBestPlayers: [],
        mostLikelyPlayers: [],
        goatPct: 0,
        starPlusPct: 0,
        keyPlusPct: 0,
        expectedL10: null,
        expectedValueCents: null,
      };
    }
    const nSlots = populatedSlotCount;

    const teamAgg = new Map<
      string,
      {
        probSum: number;
        notHitProduct: number;
        starPlusSum: number;
        players: Map<string, { name: string; rank: number; l10: number; prob: number }>;
      }
    >();
    const playerAgg = new Map<
      string,
      {
        item: IndexedPoolPlayer;
        probSum: number;
        bestSlotIndex: number | null;
        bestSlotProb: number;
      }
    >();

    let goatSum = 0;
    let starPlusSum = 0;
    let keyPlusSum = 0;
    let l10WeightedSum = 0;
    let l10ProbSum = 0;
    const avgEntries: Array<{ item: IndexedPoolPlayer; prob: number }> = [];

    slotDists.forEach((dist, sIdx) => {
      const slotTeamProb = new Map<string, number>();
      const actualSlotIndex = slotIndices[sIdx] ?? null;

      for (const e of dist) {
        if (e.prob <= 0) continue;
        const { item, prob } = e;
        if (item.gameplayTier === "GOAT") goatSum += prob;
        if (isStarPlusTier(item.gameplayTier)) starPlusSum += prob;
        if (isKeyPlusTier(item.gameplayTier)) keyPlusSum += prob;
        if (item.player.averageL10 !== null) {
          l10WeightedSum += item.player.averageL10 * prob;
          l10ProbSum += prob;
        }

        const pRec = playerAgg.get(item.player.playerSlug);
        if (pRec) {
          pRec.probSum += prob;
          if (prob > pRec.bestSlotProb) {
            pRec.bestSlotProb = prob;
            pRec.bestSlotIndex = actualSlotIndex;
          }
        } else {
          playerAgg.set(item.player.playerSlug, {
            item,
            probSum: prob,
            bestSlotIndex: actualSlotIndex,
            bestSlotProb: prob,
          });
        }

        if (item.teamSlug) {
          slotTeamProb.set(item.teamSlug, (slotTeamProb.get(item.teamSlug) ?? 0) + prob);
          let tRec = teamAgg.get(item.teamSlug);
          if (!tRec) {
            tRec = {
              probSum: 0,
              notHitProduct: 1,
              starPlusSum: 0,
              players: new Map(),
            };
            teamAgg.set(item.teamSlug, tRec);
          }
          tRec.probSum += prob;
          if (isStarPlusTier(item.gameplayTier)) tRec.starPlusSum += prob;
          const prevP = tRec.players.get(item.player.playerSlug);
          tRec.players.set(item.player.playerSlug, {
            name: item.player.playerName,
            rank: NBA_GAMEPLAY_TIER_META[item.gameplayTier].rank,
            l10: item.player.averageL10 ?? -1,
            prob: (prevP?.prob ?? 0) + prob,
          });
        }
      }

      for (const [slug, tRec] of teamAgg.entries()) {
        const pTeam = Math.min(1, slotTeamProb.get(slug) ?? 0);
        tRec.notHitProduct *= 1 - pTeam;
      }
    });

    for (const rec of playerAgg.values()) {
      avgEntries.push({ item: rec.item, prob: rec.probSum / nSlots });
    }

    const topTeams: LiveCraftTeamOdds[] = [];
    for (const [slug, rec] of teamAgg.entries()) {
      const avgProb = rec.probSum / nSlots;
      if (avgProb <= 0) continue;
      const canon = CANONICAL_TEAM_BY_SLUG.get(slug);
      const topPlayers = Array.from(rec.players.values())
        .sort((a, b) => a.rank - b.rank || b.l10 - a.l10 || b.prob - a.prob)
        .slice(0, 2)
        .map((p) => p.name);
      topTeams.push({
        teamSlug: slug,
        teamName: canon?.name ?? slug,
        abbr: canon?.abbr ?? NBA_TEAM_META[slug]?.abbr ?? slug.slice(0, 3).toUpperCase(),
        color: canon?.color ?? NBA_TEAM_META[slug]?.color ?? "#64748b",
        division: canon?.division ?? NBA_TEAM_DIVISION[slug] ?? null,
        probabilityPct: round1(avgProb * 100),
        anyCardChancePct: round1((1 - rec.notHitProduct) * 100),
        starPlusPct: round2((rec.starPlusSum / nSlots) * 100),
        eligiblePlayerCount: rec.players.size,
        topPlayers,
      });
    }
    topTeams.sort(
      (a, b) =>
        b.probabilityPct - a.probabilityPct ||
        b.starPlusPct - a.starPlusPct ||
        a.teamName.localeCompare(b.teamName),
    );

    const ruledOutTeams: LiveCraftRuledOutTeam[] = [];
    for (const t of NBA_CANONICAL_TEAMS) {
      if (!teamAgg.has(t.slug)) {
        ruledOutTeams.push({
          teamSlug: t.slug,
          teamName: t.name,
          abbr: t.abbr,
          division: t.division,
          reason: buildRuledOutReason({
            teamDivision: t.division,
            activeDivisions: activeDivs,
            allSelectableHaveDivision,
            hasPositionClue,
            hasCountryClue: slotHasCountryClue,
            bestGameplayTier,
            drawType,
            fiftyFiftyActive,
            inPoolAtAll: teamsInPoolSet.has(t.slug),
          }),
        });
      }
    }

    const allPlayers: LiveCraftPlayerOdds[] = Array.from(playerAgg.values()).map((rec) => {
      const { item } = rec;
      return {
        playerSlug: item.player.playerSlug,
        playerName: item.player.playerName,
        teamSlug: item.teamSlug,
        teamName: item.player.teamName,
        teamAbbr: item.teamAbbr,
        division: item.division,
        positions: item.player.positions,
        gameplayTier: item.gameplayTier,
        starCost: item.starCost,
        averageL10: item.player.averageL10,
        floorCents: item.player.floorCents,
        marketUrl: item.player.marketUrl,
        probabilityPct: round2((rec.probSum / nSlots) * 100),
        bestSlotIndex: rec.bestSlotIndex,
        bestSlotProbabilityPct: round2(rec.bestSlotProb * 100),
        advancesCollection: item.advancesCollection,
        questLabels: item.questLabels,
      };
    });

    const topBestPlayers = [...allPlayers]
      .sort((a, b) => {
        const ra = NBA_GAMEPLAY_TIER_META[a.gameplayTier].rank;
        const rb = NBA_GAMEPLAY_TIER_META[b.gameplayTier].rank;
        if (ra !== rb) return ra - rb;
        const fa = a.floorCents ?? -1;
        const fb = b.floorCents ?? -1;
        if (fa !== fb) return fb - fa;
        const la = a.averageL10 ?? -1;
        const lb = b.averageL10 ?? -1;
        if (la !== lb) return lb - la;
        return b.probabilityPct - a.probabilityPct;
      })
      .slice(0, 12);

    const mostLikelyPlayers = [...allPlayers]
      .sort((a, b) => b.probabilityPct - a.probabilityPct || (b.averageL10 ?? -1) - (a.averageL10 ?? -1))
      .slice(0, 10);

    return {
      topTeams,
      ruledOutTeams,
      topBestPlayers,
      mostLikelyPlayers,
      goatPct: round2((goatSum / nSlots) * 100),
      starPlusPct: round2((starPlusSum / nSlots) * 100),
      keyPlusPct: round1((keyPlusSum / nSlots) * 100),
      expectedL10: l10ProbSum > 0 ? round1(l10WeightedSum / l10ProbSum) : null,
      expectedValueCents: computeWeightedEvCents(avgEntries),
    };
  };

  // Build per-slot analyses
  const slotAnalyses: LiveCraftSlotAnalysis[] = slotPosteriors.map((sp) => {
    const slotDivs = sp.card.division ? new Set<NbaDivision>([sp.card.division]) : new Set<NbaDivision>();
    const summary =
      sp.status === "selectable"
        ? summarizeDistributions(
            [sp.probs],
            slotDivs,
            [sp.card.index],
            sp.card.division !== null,
            sp.card.countryCode !== null,
          )
        : null;
    return {
      index: sp.card.index,
      cardId: sp.card.id,
      status: sp.status,
      division: sp.card.division,
      divisionLabel:
        sp.card.divisionLabel ??
        (sp.card.division ? NBA_DIVISION_LABELS[sp.card.division] : null),
      position: sp.card.position,
      countryCode: sp.card.countryCode,
      gameplayTier: sp.card.gameplayTier,
      revealedCard: sp.card.revealedCard,
      eligibleCount: sp.probs.length,
      goatPct: summary?.goatPct ?? 0,
      starPlusPct: summary?.starPlusPct ?? 0,
      keyPlusPct: summary?.keyPlusPct ?? 0,
      expectedL10: summary?.expectedL10 ?? null,
      expectedValueCents: summary?.expectedValueCents ?? null,
      isBestSlot: false,
      ruledOutTeamCount: summary?.ruledOutTeams.length ?? 0,
      topTeams: summary?.topTeams.slice(0, 8) ?? [],
      topPlayers: summary?.topBestPlayers.slice(0, 6) ?? [],
      ruledOutTeams: summary?.ruledOutTeams ?? [],
    };
  });

  // Determine whether clues differentiate selectable slots & pick Best Slot
  const selectableAnalyses = slotAnalyses.filter((s) => s.status === "selectable");
  const slotsPriced = selectableAnalyses.length > 0 && selectableAnalyses.every((s) => s.expectedValueCents !== null);
  const slotScore = (s: LiveCraftSlotAnalysis): number => {
    // In money when prices are known, else by stars. Never both: one slot without a price would win or lose by unit.
    if (slotsPriced) return s.expectedValueCents ?? 0;
    return s.goatPct * 100 + s.starPlusPct * 25 + s.keyPlusPct * 2 + (s.expectedL10 ?? 0);
  };

  let slotsDifferentiated = false;
  let bestSlotIndex: number | null = null;
  if (selectableAnalyses.length >= 2) {
    const scores = selectableAnalyses.map((s) => ({ idx: s.index, score: slotScore(s) }));
    scores.sort((a, b) => b.score - a.score);
    if (scores[0].score - scores[scores.length - 1].score > 0.05) {
      slotsDifferentiated = true;
      bestSlotIndex = scores[0].idx;
      const target = slotAnalyses.find((s) => s.index === bestSlotIndex);
      if (target) target.isBestSlot = true;
    }
  } else if (selectableAnalyses.length === 1) {
    bestSlotIndex = selectableAnalyses[0].index;
    selectableAnalyses[0].isBestSlot = true;
  }

  // Board-level summary
  let boardSummary: ReturnType<typeof summarizeDistributions>;
  if (mode === "pre_craft") {
    const fullDist = indexed
      .map((item) => ({ item, prob: basePlayerPrior(item, tierProbs) }))
      .filter((e) => e.prob > 0);
    const norm = fullDist.reduce((s, e) => s + e.prob, 0);
    const normalized =
      norm > 0 ? fullDist.map((e) => ({ item: e.item, prob: e.prob / norm })) : [];
    boardSummary = summarizeDistributions(
      [normalized],
      new Set<NbaDivision>(),
      [null],
      false,
      false,
    );
  } else {
    const selectablePosts = slotPosteriors.filter((sp) => sp.status === "selectable");
    const selectableDists = selectablePosts.map((sp) => sp.probs);
    const selectableIdxs = selectablePosts.map((sp) => sp.card.index);
    const activeDivs = new Set<NbaDivision>();
    let allSelectableHaveDivision = selectablePosts.length > 0;
    for (const sp of selectablePosts) {
      if (sp.card.division) {
        activeDivs.add(sp.card.division);
      } else {
        allSelectableHaveDivision = false;
      }
    }
    boardSummary = summarizeDistributions(
      selectableDists,
      activeDivs,
      selectableIdxs,
      allSelectableHaveDivision,
      hasCountryClue,
    );
  }

  // Live Next Clue Recommendations (real Sorare NBA Crafting clues!)
  const clueBalances = buildClueBalanceLookup(snapshot?.clueBalances ?? [], rarity);
  const revealCosts = pull?.revealCosts ?? {};
  const isSpecial = drawCfg.isSpecial;

  const getClueCost = (clueType: LiveCraftClueType): { clueCost: number; essenceCost: number } => {
    const cfg = LIVE_CRAFT_CLUE_CONFIGS[clueType];
    const live = revealCosts[clueType] ?? options.rules?.revealCosts[drawType]?.[clueType];
    return {
      clueCost: live?.clueCost ?? cfg.clueCost,
      essenceCost:
        live?.essenceCost ?? (isSpecial ? cfg.specialEssenceCost : cfg.standardEssenceCost),
    };
  };

  // What each clue adds to the card you end up with, measured on boards that fit everything known so far.
  const clueUsed: Record<LiveCraftClueType, boolean> = {
    DIVISION: hasDivisionClue,
    POSITION: hasPositionClue,
    FIFTY_FIFTY: fiftyFiftyActive,
    BEST_STAR_RANK: bestGameplayTier !== null,
    RESHUFFLE: reshuffled,
  };
  const clueOrder: LiveCraftClueType[] = ["FIFTY_FIFTY", "DIVISION", "POSITION", "BEST_STAR_RANK", "RESHUFFLE"];
  const freeClues = new Set(
    clueOrder.filter((t) => {
      const amount = clueBalances.get(t)?.amount;
      return !clueUsed[t] && !reshuffled && amount !== undefined && amount >= getClueCost(t).clueCost;
    }),
  );
  const cluesOpen = mode !== "post_pick" && !reshuffled && indexed.length > 0;
  const preCraftDist = cluesOpen && mode === "pre_craft"
    ? indexed.map((item) => ({ item, prob: basePlayerPrior(item, tierProbs) })).filter((e) => e.prob > 0)
    : [];
  const clueSlots = !cluesOpen
    ? []
    : mode === "pre_craft"
      ? Array.from({ length: 10 }, () => ({ position: null as NbaPosition | null, probs: preCraftDist }))
      : slotPosteriors
          .filter((sp) => sp.status === "selectable")
          .map((sp) => ({ position: sp.card.position, probs: sp.probs }));
  const cluesPriced =
    clueSlots.length > 0 && craftValue !== null && clueSlots.every((sl) => computeWeightedEvCents(sl.probs) !== null);
  const simulation = simulateClues(
    clueSlots.map((sl) =>
      sl.probs.map(
        ({ item, prob }): ClueCandidate => ({
          prob,
          value: cluesPriced ? Math.max(priceOf(item.player) ?? 0, refundCents) : MODEL.craft.worthPerStar ** item.starCost,
          tierRank: NBA_GAMEPLAY_TIER_META[item.gameplayTier].rank,
          isFourStarPlus: isStarPlusTier(item.gameplayTier),
          division: item.division,
          positions: sl.position ? [sl.position] : item.player.positions,
        }),
      ),
    ),
    freeClues,
  );
  const pctText = (share: number): string => `${(share * 100).toFixed(1)}%`;
  const clueGain = (t: LiveCraftClueType): number => {
    const after = simulation?.after[t];
    return simulation && after ? after.value - simulation.now.value : 0;
  };
  const gainShare = (t: LiveCraftClueType): number =>
    simulation && simulation.now.value > 0 ? clueGain(t) / simulation.now.value : 0;
  const fourStarText = (t: LiveCraftClueType): string => {
    const after = simulation?.after[t];
    return simulation && after ? `4★+ chance ${pctText(simulation.now.fourStarPlus)} to ${pctText(after.fourStarPlus)}` : "";
  };
  const gainText = (t: LiveCraftClueType): string =>
    `${Math.round(gainShare(t) * 100)}% better card value on average, ${fourStarText(t)}.`;
  const cluePlan: LiveCraftAnalysis["cluePlan"] =
    simulation && freeClues.size > 0
      ? {
          clues: clueOrder.filter((t) => freeClues.has(t) && t !== "BEST_STAR_RANK").map((t) => LIVE_CRAFT_CLUE_CONFIGS[t].shortLabel),
          fourStarPlusNowPct: round1(simulation.now.fourStarPlus * 100),
          fourStarPlusPlanPct: round1(simulation.plan.fourStarPlus * 100),
          valueGainPct: simulation.now.value > 0 ? Math.round((simulation.plan.value / simulation.now.value - 1) * 100) : 0,
        }
      : null;

  const matchingPromoEvent =
    getCraftEventsForRarity(snapshot, rarity, options.nowMs ?? Date.now()).matchingEvents[0] ??
    null;
  const reshuffleDisplayLabel = matchingPromoEvent
    ? (() => {
        const raw = (matchingPromoEvent.name || matchingPromoEvent.title || "").trim();
        if (!raw) return LIVE_CRAFT_CLUE_CONFIGS.RESHUFFLE.label;
        return /shuffle/i.test(raw) ? raw : `${raw} Reshuffle`;
      })()
    : LIVE_CRAFT_CLUE_CONFIGS.RESHUFFLE.label;

  const clueAdvice: LiveCraftClueAdvice[] = clueOrder.map((clueType) => {
    const cfg = LIVE_CRAFT_CLUE_CONFIGS[clueType];
    const displayLabel = clueType === "RESHUFFLE" ? reshuffleDisplayLabel : cfg.label;
    const { clueCost, essenceCost } = getClueCost(clueType);
    const bal = clueBalances.get(clueType)?.amount ?? null;
    const canUseFreeClues = bal !== null && bal >= clueCost;

    const used =
      (clueType === "DIVISION" && hasDivisionClue) ||
      (clueType === "POSITION" && hasPositionClue) ||
      (clueType === "FIFTY_FIFTY" && fiftyFiftyActive) ||
      (clueType === "BEST_STAR_RANK" && bestGameplayTier !== null) ||
      (clueType === "RESHUFFLE" && reshuffled);

    let disabledReason: string | null = null;
    if (used) {
      disabledReason = "Already active";
    } else if (reshuffled && clueType !== "RESHUFFLE") {
      disabledReason = "Disabled after Reshuffle";
    } else if (mode === "post_pick" && clueType !== "RESHUFFLE") {
      disabledReason = "Card already picked";
    }

    let impactLabel = cfg.description;
    let verdict: LiveCraftClueAdvice["verdict"] = "WAIT";
    let reason = "";
    const gain = clueGain(clueType);
    const helps = gainShare(clueType) >= MODEL.craft.minClueGain;
    const essenceCents =
      cluesPriced && baselineEssenceValuePer1000Cents !== null ? (baselineEssenceValuePer1000Cents * essenceCost) / 1000 : null;

    if (used) {
      reason =
        clueType === "BEST_STAR_RANK" && bestGameplayTier
          ? `Best card on this board: ${NBA_GAMEPLAY_TIER_META[bestGameplayTier].label}.`
          : clueType === "FIFTY_FIFTY"
            ? "Active: only the best 5 cards are left."
            : clueType === "DIVISION"
              ? `Shown on the cards (${boardSummary.ruledOutTeams.length} teams ruled out).`
              : clueType === "POSITION"
                ? "Shown on the cards."
                : "Already used on this draw.";
    } else if (disabledReason) {
      reason = mode === "post_pick" ? "Your card is already picked." : "Not possible anymore on this draw.";
    } else if (clueType === "RESHUFFLE") {
      verdict = mode === "post_pick" ? (canUseFreeClues ? "FREE_ONLY" : "CAUTION") : "CAUTION";
      impactLabel = "2nd pick after all cards are shown";
      reason =
        mode === "post_pick"
          ? "See the shuffle advice for the cards you missed."
          : `Keep it until after your pick: it blocks the other clues. Using it only on a bad pick gives ${gainText(clueType)}`;
    } else if (!simulation) {
      reason = "Load the crafting pool to see what this clue adds.";
    } else if (clueType === "BEST_STAR_RANK") {
      impactLabel = "Shows the best star tier on the board";
      const weak = Math.round(simulation.weakBoardShare * 100);
      const savesFifty = freeClues.has("FIFTY_FIFTY") && simulation.weakBoardShare >= MODEL.craft.scoutWeakBoards;
      verdict = canUseFreeClues && savesFifty ? "RECOMMENDED" : canUseFreeClues ? "FREE_ONLY" : "WAIT";
      reason = `It does not tell which card to pick. On ${weak}% of boards like this the best card has 2.5★ or less, and then you can save your 50/50.`;
    } else if (clueType === "FIFTY_FIFTY" && bestGameplayTier && NBA_GAMEPLAY_TIER_META[bestGameplayTier].rank >= NBA_GAMEPLAY_TIER_META.ROSTER_PLUS.rank) {
      verdict = "CAUTION";
      reason = `The best card here is only ${NBA_GAMEPLAY_TIER_META[bestGameplayTier].shortLabel}. Save the 50/50 for a better board.`;
    } else if (!simulation.after[clueType]) {
      reason = "Nothing left to narrow down.";
    } else {
      impactLabel = fourStarText(clueType);
      if (canUseFreeClues) {
        verdict = helps ? "RECOMMENDED" : "WAIT";
        reason = helps ? gainText(clueType) : `Adds almost nothing on this board. ${fourStarText(clueType)}.`;
      } else if (essenceCents !== null && gain > essenceCents) {
        verdict = "RECOMMENDED";
        reason = `Worth its ${essenceCost} Essence here: ${gainText(clueType)}`;
      } else {
        verdict = helps ? "FREE_ONLY" : "WAIT";
        reason = `${gainText(clueType)} ${essenceCents !== null ? `Not worth ${essenceCost} Essence.` : `Costs ${essenceCost} Essence without clues.`}`;
      }
    }

    return {
      clueType,
      label: displayLabel,
      used,
      disabledReason,
      clueCost,
      clueBalance: bal,
      canUseFreeClues,
      essenceCost,
      impactLabel,
      verdict,
      reason,
    };
  });
  // The best next step first: scouting before a 50/50, then the clue that adds the most.
  const adviceRank = (a: LiveCraftClueAdvice): number =>
    a.verdict !== "RECOMMENDED" ? 1000 : a.clueType === "BEST_STAR_RANK" ? -1 : 100 - gainShare(a.clueType);
  clueAdvice.sort((a, b) => adviceRank(a) - adviceRank(b));

  // Post-Pick Refund & Snowglobe Reshuffle Analysis
  let postPick: LiveCraftPostPickSummary | null = null;
  if (mode === "post_pick") {
    const pickedCard =
      cards.find((c) => c.picked) ??
      cards.find((c) => c.revealedCard !== null && (!fiftyFiftyActive || c.fiftyFiftySelected === true)) ??
      cards.find((c) => c.revealedCard !== null);
    if (pickedCard) {
      const pickedRev = pickedCard.revealedCard;
      const pickedSlug = pickedRev?.playerSlug ?? "";
      const matchedPicked = pickedSlug ? indexedBySlug.get(pickedSlug) ?? null : null;
      const pickedFloorCents = matchedPicked?.player.floorCents ?? null;
      const pickedL10 = pickedRev?.averageScore ?? matchedPicked?.player.averageL10 ?? null;
      const pickedStars =
        matchedPicked?.starCost ??
        (pickedCard.gameplayTier ? NBA_GAMEPLAY_TIER_META[pickedCard.gameplayTier].stars : null) ??
        estimateStarsFromL10(pickedL10);
      const pickedGameplayTier =
        pickedCard.gameplayTier ??
        matchedPicked?.gameplayTier ??
        gameplayTierFromStars(pickedStars);
      const pickedQuestLabels = matchedPicked?.questLabels ?? [];

      // Collect missed cards on the eligible reshuffle board (respects 50/50 if active)
      const boardCards = cards.filter((c) => !fiftyFiftyActive || c.fiftyFiftySelected === true);
      const remainingBoardCards = boardCards.filter((c) => c.index !== pickedCard.index);
      // Sorare: "Your card goes back into the globe, you may not get it back." So your pick is one of the cards.
      const poolCount = remainingBoardCards.length > 0 ? boardCards.length : 0;
      const perCardChancePct = poolCount > 0 ? round1(100 / poolCount) : 0;

      interface ResolvedBoardTarget {
        playerName: string;
        playerSlug: string;
        teamAbbr: string | null;
        starCost: number;
        gameplayTier: NbaGameplayTier | null;
        l10: number | null;
        floorCents: number | null;
        betterThanPicked: boolean;
        worseThanPicked: boolean;
      }

      const resolvedRemaining: ResolvedBoardTarget[] = [];
      const missedFloors: number[] = [];
      let allBoardFloorsKnown = pickedFloorCents !== null;

      for (const bc of remainingBoardCards) {
        const rev = bc.revealedCard;
        const slug = rev?.playerSlug ?? "";
        const matched = slug ? indexedBySlug.get(slug) ?? null : null;
        const mFloor = matched?.player.floorCents ?? null;
        if (mFloor !== null) {
          missedFloors.push(mFloor);
        } else {
          allBoardFloorsKnown = false;
        }
        const mL10 = rev?.averageScore ?? matched?.player.averageL10 ?? null;
        const mStars =
          matched?.starCost ??
          (bc.gameplayTier ? NBA_GAMEPLAY_TIER_META[bc.gameplayTier].stars : null) ??
          estimateStarsFromL10(mL10) ??
          1;
        const mTier = bc.gameplayTier ?? matched?.gameplayTier ?? gameplayTierFromStars(mStars);
        const canonicalTeam = rev?.teamSlug ? canonicalizeNbaTeamSlug(rev.teamSlug) : null;
        const mAbbr =
          matched?.teamAbbr ??
          (canonicalTeam ? NBA_TEAM_META[canonicalTeam]?.abbr ?? null : null);

        let betterThanPicked = false;
        let worseThanPicked = false;
        if (mFloor !== null && pickedFloorCents !== null) {
          betterThanPicked = mFloor > pickedFloorCents;
          worseThanPicked = mFloor < pickedFloorCents;
        } else if (pickedStars !== null) {
          const starDiff = mStars - pickedStars;
          if (starDiff >= 0.45) {
            betterThanPicked = true;
          } else if (starDiff <= -0.45) {
            worseThanPicked = true;
          } else if (mL10 !== null && pickedL10 !== null) {
            if (mL10 > pickedL10 + 1) betterThanPicked = true;
            else if (mL10 < pickedL10 - 1) worseThanPicked = true;
          }
        } else if (mL10 !== null && pickedL10 !== null) {
          betterThanPicked = mL10 > pickedL10 + 1;
          worseThanPicked = mL10 < pickedL10 - 1;
        }

        resolvedRemaining.push({
          playerName: rev?.playerName ?? matched?.player.playerName ?? `Card #${bc.index + 1}`,
          playerSlug: slug || `slot-${bc.index}`,
          teamAbbr: mAbbr,
          starCost: mStars,
          gameplayTier: mTier,
          l10: mL10,
          floorCents: mFloor,
          betterThanPicked,
          worseThanPicked,
        });
      }

      const sortedTargets = [...resolvedRemaining].sort((a, b) => {
        if (a.floorCents !== null && b.floorCents !== null && a.floorCents !== b.floorCents) {
          return b.floorCents - a.floorCents;
        }
        if (Math.abs(a.starCost - b.starCost) > 0.05) {
          return b.starCost - a.starCost;
        }
        return (b.l10 ?? -1) - (a.l10 ?? -1);
      });

      const snowglobeTopTargets: LiveCraftSnowglobeTarget[] = sortedTargets
        .slice(0, 5)
        .map((t) => ({
          playerName: t.playerName,
          playerSlug: t.playerSlug,
          teamAbbr: t.teamAbbr,
          starCost: t.starCost,
          gameplayTier: t.gameplayTier,
          l10: t.l10,
          floorCents: t.floorCents,
          hitChancePct: perCardChancePct,
          betterThanPicked: t.betterThanPicked,
        }));
      const snowglobeBestTarget = snowglobeTopTargets[0] ?? null;

      const upgradeCount = resolvedRemaining.filter((r) => r.betterThanPicked).length;
      const downgradeCount = resolvedRemaining.filter((r) => r.worseThanPicked).length;
      const globeStars = [...resolvedRemaining.map((r) => r.starCost), ...(pickedStars !== null ? [pickedStars] : [])];
      const starPlusCount = globeStars.filter((s) => s >= 4.0).length;
      const keyPlusCount = globeStars.filter((s) => s >= 3.0).length;
      const snowglobeUpgradeChancePct =
        poolCount > 0 ? round1((upgradeCount / poolCount) * 100) : 0;
      const snowglobeDowngradeChancePct =
        poolCount > 0 ? round1((downgradeCount / poolCount) * 100) : 0;
      const snowglobeStarPlusChancePct =
        poolCount > 0 ? round1((starPlusCount / poolCount) * 100) : 0;
      const snowglobeKeyPlusChancePct =
        poolCount > 0 ? round1((keyPlusCount / poolCount) * 100) : 0;

      const knownL10s = [...resolvedRemaining.map((r) => r.l10), pickedL10]
        .filter((v): v is number => v !== null && Number.isFinite(v));
      const snowglobeAvgL10 =
        knownL10s.length > 0
          ? round1(knownL10s.reduce((s, v) => s + v, 0) / knownL10s.length)
          : null;
      const snowglobeAvgStars =
        resolvedRemaining.length > 0
          ? round1(globeStars.reduce((s, v) => s + v, 0) / globeStars.length)
          : null;

      const refundEssence =
        typeof pull?.refundAmountInShards === "number" && Number.isFinite(pull.refundAmountInShards)
          ? Math.max(0, Math.round(pull.refundAmountInShards))
          : Math.round(craftCostEssence * refundRatio);
      const refundPct =
        craftCostEssence > 0
          ? Math.round((refundEssence / craftCostEssence) * 100)
          : 20;
      const refundBreakEvenCents =
        baselineEssenceValuePer1000Cents !== null
          ? Math.round(baselineEssenceValuePer1000Cents * (refundEssence / 1000))
          : null;
      const refundVerdict: LiveCraftPostPickSummary["refundVerdict"] =
        pickedFloorCents === null || refundBreakEvenCents === null
          ? "NEED_PRICES"
          : pickedFloorCents < refundBreakEvenCents
            ? "REFUND"
            : "KEEP";

      const reshuffleCost = getClueCost("RESHUFFLE");
      const reshuffleBal = clueBalances.get("RESHUFFLE")?.amount ?? null;
      const reshuffleFreeCluesReady =
        reshuffleBal !== null && reshuffleBal >= reshuffleCost.clueCost;
      const canReshuffle = !reshuffled && pull?.canReshuffle !== false;
      const hasSnowglobePromo = Boolean(
        matchingPromoEvent &&
          /shuffle|snowglobe|wntr/i.test(
            `${matchingPromoEvent.slug} ${matchingPromoEvent.name ?? ""} ${matchingPromoEvent.title ?? ""}`,
          ),
      );
      const snowglobeDetected =
        canReshuffle &&
        (pull?.canReshuffle === true || reshuffleFreeCluesReady || hasSnowglobePromo);

      let boardAvgFloorCents: number | null = null;
      let boardMaxFloorCents: number | null = null;
      let reshuffleNetGainCents: number | null = null;
      let reshuffleBetterChancePct: number | null =
        poolCount > 0 ? Math.round(snowglobeUpgradeChancePct) : null;
      let reshuffleVerdict: LiveCraftPostPickSummary["reshuffleVerdict"] = canReshuffle
        ? "NEED_PRICES"
        : "UNAVAILABLE";

      if (pickedFloorCents !== null && missedFloors.length > 0) {
        const evalRes = evaluateShuffleDecision({
          pulledFloorCents: pickedFloorCents,
          missedBoardFloorsCents: missedFloors,
          shuffleCostEssence: reshuffleFreeCluesReady ? 0 : reshuffleCost.essenceCost,
          essenceValuePer1000Cents: baselineEssenceValuePer1000Cents,
        });
        // All cards are hidden again, your first pick too. Whatever you hold in the end can be returned.
        const refundFloor = refundBreakEvenCents ?? 0;
        const worth = [pickedFloorCents, ...missedFloors].map((f) => Math.max(f, refundFloor));
        const shuffleGain = Math.round(worth.reduce((t, v) => t + v, 0) / worth.length - worth[0] - evalRes.shuffleCostCents);
        boardAvgFloorCents = evalRes.avgBoardFloorCents;
        boardMaxFloorCents = evalRes.maxBoardFloorCents;
        if (
          canReshuffle &&
          (allBoardFloorsKnown || missedFloors.length >= Math.max(1, boardCards.length - 2))
        ) {
          reshuffleNetGainCents = shuffleGain;
          reshuffleBetterChancePct = evalRes.betterCardChancePct;
          reshuffleVerdict = reshuffleNetGainCents > 0 ? "SHUFFLE" : "KEEP";
        }
      } else if (canReshuffle && poolCount > 0 && pickedStars !== null) {
        const isFreeGlobe =
          reshuffleFreeCluesReady || hasSnowglobePromo || pull?.canReshuffle === true;
        if (isFreeGlobe) {
          const avgBeatsPick =
            (snowglobeAvgStars !== null && snowglobeAvgStars > pickedStars + 0.15) ||
            (pickedStars <= 2.0 && snowglobeUpgradeChancePct >= 45) ||
            (snowglobeUpgradeChancePct >= 50 &&
              snowglobeAvgL10 !== null &&
              pickedL10 !== null &&
              snowglobeAvgL10 > pickedL10 + 1.5);
          reshuffleVerdict = avgBeatsPick ? "SHUFFLE" : "KEEP";
        } else {
          reshuffleVerdict =
            pickedStars <= 1.5 &&
            snowglobeStarPlusChancePct >= 20 &&
            snowglobeUpgradeChancePct >= 65
              ? "SHUFFLE"
              : "KEEP";
        }
      }

      const pickedName =
        pickedRev?.playerName ?? matchedPicked?.player.playerName ?? "Picked Card";
      const avgSummaryParts = [
        snowglobeAvgStars !== null ? `${snowglobeAvgStars.toFixed(1)}★` : null,
        snowglobeAvgL10 !== null ? `L10 ${snowglobeAvgL10.toFixed(0)}` : null,
      ].filter(Boolean);
      const bestTargetSummary = snowglobeBestTarget
        ? `${snowglobeBestTarget.playerName} (${snowglobeBestTarget.starCost}★, ${perCardChancePct.toFixed(1)}%)`
        : null;

      let primaryAction: LiveCraftPostPickSummary["primaryAction"];
      let primaryActionLabel: string;
      let primaryActionReason: string;

      if (canReshuffle && snowglobeDetected && reshuffleVerdict === "SHUFFLE") {
        primaryAction = "USE_SNOWGLOBE";
        primaryActionLabel = "Use Snowglobe";
        const parts = [
          `${Math.round(snowglobeUpgradeChancePct)}% chance to upgrade`,
          avgSummaryParts.length > 0
            ? `globe avg ${avgSummaryParts.join(" · ")} vs ${pickedStars ?? "?"}★`
            : null,
          bestTargetSummary ? `best hit ${bestTargetSummary}` : null,
          `+${refundEssence}E refund safety net if worse`,
        ].filter(Boolean);
        primaryActionReason = parts.join(" | ");
      } else if (
        refundVerdict === "REFUND" ||
        (refundVerdict === "NEED_PRICES" &&
          pickedStars !== null &&
          pickedStars <= 1.5 &&
          (pickedL10 === null || pickedL10 <= 14))
      ) {
        primaryAction = "REFUND_ESSENCE";
        primaryActionLabel = `Return & Get +${refundEssence}E`;
        primaryActionReason =
          refundVerdict === "REFUND"
            ? `${pickedName} floor is below your +${refundEssence}E (${refundPct}%) refund break-even.`
            : `Low ${pickedStars ?? 1}★ card: taking +${refundEssence}E (${refundPct}%) back toward the next craft beats keeping.`;
      } else {
        primaryAction = "CLAIM_PLAYER";
        primaryActionLabel = `Claim ${pickedName}`;
        if (reshuffled) {
          primaryActionReason = `Snowglobe used (${pickedStars ?? ""}★${pickedL10 !== null ? ` · L10 ${pickedL10}` : ""}). Claim your card above the +${refundEssence}E refund floor.`;
        } else if (canReshuffle && snowglobeDetected) {
          primaryActionReason = `Only ${Math.round(snowglobeUpgradeChancePct)}% chance of a better card than ${pickedName}${bestTargetSummary ? ` (best ${bestTargetSummary})` : ""}. Keep the stronger pull!`;
        } else {
          primaryActionReason = `${pickedName} clears your +${refundEssence}E refund floor - claim to roster.`;
        }
      }

      postPick = {
        pickedSlotIndex: pickedCard.index,
        pickedPlayerName: pickedName,
        pickedPlayerSlug: pickedSlug,
        pickedTeamName: pickedRev?.teamName ?? matchedPicked?.player.teamName ?? null,
        pickedFloorCents,
        pickedL10,
        pickedStars,
        pickedGameplayTier,
        pickedQuestLabels,
        boardCount: boardCards.length,
        boardAvgFloorCents,
        boardMaxFloorCents,
        refundEssence,
        refundPct,
        refundBreakEvenCents,
        refundVerdict,
        canReshuffle,
        reshuffleCostEssence: reshuffleCost.essenceCost,
        reshuffleFreeCluesReady,
        reshuffleNetGainCents,
        reshuffleBetterChancePct,
        reshuffleVerdict,
        snowglobeDetected,
        snowglobeAlreadyUsed: reshuffled,
        snowglobePoolCount: poolCount,
        snowglobePerCardChancePct: perCardChancePct,
        snowglobeUpgradeChancePct,
        snowglobeDowngradeChancePct,
        snowglobeStarPlusChancePct,
        snowglobeKeyPlusChancePct,
        snowglobeAvgL10,
        snowglobeAvgStars,
        snowglobeBestTarget,
        snowglobeTopTargets,
        primaryAction,
        primaryActionLabel,
        primaryActionReason,
      };
    }
  }

  return {
    mode,
    rarity,
    drawType,
    drawName,
    totalPoolCount: indexed.length,
    selectableSlotCount,
    activeClueLabels,
    bestGameplayTier,
    fiftyFiftyActive,
    reshuffled,
    slotsDifferentiated,
    bestSlotIndex,
    boardGoatPct: boardSummary.goatPct,
    boardStarPlusPct: boardSummary.starPlusPct,
    boardKeyPlusPct: boardSummary.keyPlusPct,
    boardExpectedValueCents: boardSummary.expectedValueCents,
    pricedPlayerCount,
    topTeams: boardSummary.topTeams,
    ruledOutTeams: boardSummary.ruledOutTeams,
    topBestPlayers: boardSummary.topBestPlayers,
    mostLikelyPlayers: boardSummary.mostLikelyPlayers,
    slots: slotAnalyses,
    clueAdvice,
    cluePlan,
    postPick,
    tierProbabilities: tierProbabilitiesPct,
  };
}
