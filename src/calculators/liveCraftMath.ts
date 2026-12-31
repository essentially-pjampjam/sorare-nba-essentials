import { IS_WEB } from "../shared/platform";
import {
  canonicalizeNbaTeamSlug,
  LIVE_CRAFT_CLUE_CONFIGS,
  LIVE_CRAFT_DRAW_CONFIGS,
  NBA_GAMEPLAY_TIER_META,
  NBA_GAMEPLAY_TIERS,
  NBA_TEAM_DIVISION,
} from "../shared/constants";
import type {
  CraftDrawOdds,
  CraftPoolPlayer,
  CraftRules,
  Currency,
  LiveCraftAnalysis,
  LiveCraftBefore,
  LiveCraftCard,
  LiveCraftClueAdvice,
  LiveCraftClueBalance,
  LiveCraftClueType,
  LiveCraftDrawType,
  LiveCraftPostPickSummary,
  LiveCraftSlotAnalysis,
  LiveCraftSnapshot,
  LiveCraftStep,
  NbaDivision,
  NbaGameplayTier,
  NbaPosition,
  Rarity,
} from "../shared/types";
import { formatCraftEventCountdown, getCraftEventsForRarity } from "./countdownMath";
import { resolveCraftPlayerDivision } from "./craftAdvisorMath";
import {
  simulateClues,
  type ClueBoard,
  type ClueCandidate,
  type ClueOutcome,
  type ClueSet,
  type ClueSimulation,
} from "./craftClueMath";
import {
  buildPriceEstimator,
  craftValueCents,
  DEFAULT_DRAW_MIX,
  normalizeNbaGameplayTier,
  pickPlayersToPrice,
  playerPullShares,
  playerSupplyWeight,
  QUALITY_TO_FALLBACK_GAMEPLAY_TIER,
  resolvePlayerGameplayTier,
} from "./craftOdds";
import { computeStarCost } from "./lineupOptimizerMath";
import { MODEL } from "./modelTuning";

export { normalizeNbaGameplayTier };

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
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
  division: NbaDivision | null;
  gameplayTier: NbaGameplayTier;
  supply: number;
}

function buildClueBalanceLookup(
  balances: LiveCraftClueBalance[],
  rarity: Rarity,
): Map<LiveCraftClueType, LiveCraftClueBalance> {
  return new Map(balances.filter((b) => b.rarity === rarity).map((b) => [b.clueType, b]));
}

const FOUR_STAR_RANK = NBA_GAMEPLAY_TIER_META.STAR.rank;
const isStarPlusTier = (tier: NbaGameplayTier): boolean => NBA_GAMEPLAY_TIER_META[tier].rank <= FOUR_STAR_RANK;

/** Clues that help you choose a card, in the order to use them. */
type PickClue = "FIFTY_FIFTY" | "DIVISION" | "POSITION";
const PICK_CLUES: readonly PickClue[] = ["FIFTY_FIFTY", "DIVISION", "POSITION"];
const CLUE_ORDER: readonly LiveCraftClueType[] = ["BEST_STAR_RANK", ...PICK_CLUES, "RESHUFFLE"];

const toClueSet = (clues: Iterable<LiveCraftClueType>, shuffle = false): ClueSet => {
  const has = new Set(clues);
  return { fifty: has.has("FIFTY_FIFTY"), division: has.has("DIVISION"), position: has.has("POSITION"), shuffle };
};

/** Results for new boards depend on the pool, the prices and the odds only, so they are kept between two page reads. */
const freshBoardMemo = new Map<string, unknown>();
function memoFresh<T>(key: string, make: () => T): T {
  if (!freshBoardMemo.has(key)) {
    if (freshBoardMemo.size >= 12) freshBoardMemo.clear();
    freshBoardMemo.set(key, make());
  }
  return freshBoardMemo.get(key) as T;
}

/** Every combination of the three pick clues; the index is a bit mask in the order of PICK_CLUES. */
const ALL_CLUE_SETS: ClueSet[] = Array.from({ length: 8 }, (_, m) => toClueSet(PICK_CLUES.filter((_c, i) => m & (1 << i))));
const maskOf = (clues: Iterable<LiveCraftClueType>): number => {
  const has = new Set(clues);
  return PICK_CLUES.reduce((m, c, i) => (has.has(c) ? m | (1 << i) : m), 0);
};

/** Per star tier: the share of its Special Star chance that comes from the one sure card (1 of 10, or of 5 kept). */
function sureCardShare(table: CraftDrawOdds, fiftyFiftyActive: boolean): number[] {
  const sure = table.special_star.guaranteedSlotOddsPct ?? {};
  const total = NBA_GAMEPLAY_TIERS.reduce((s, t) => s + (sure[t] ?? 0), 0);
  const blend = computeEffectiveTierDistribution("special_star", { table, fiftyFiftyActive });
  const part = fiftyFiftyActive ? 0.2 : 0.1;
  return NBA_GAMEPLAY_TIERS.map((t) => (total > 0 && blend[t] > 0 ? Math.min(1, (part * (sure[t] ?? 0)) / total / blend[t]) : 0));
}

/** Sorare's rules window: a clue costs x1 for Limited, x2 Rare, x4 Super Rare, x8 Unique. The public rules list one price for all. */
const CLUE_PRICE_FACTOR: Record<Rarity, number> = { limited: 1, rare: 2, super_rare: 4, unique: 8 };

const DRAW_TYPES: readonly LiveCraftDrawType[] = ["standard", "full_roster", "full_key", "special_star"];

function formatCents(cents: number, currency: Currency): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

const pct = (share: number): string => {
  const v = share * 100;
  return `${v < 10 ? v.toFixed(1) : Math.round(v)}%`;
};
const starText = (stars: number): string => `${stars}★`;

export interface EvaluateLiveCraftOptions {
  rarity?: Rarity;
  currency?: Currency;
  collectionNeedSlugs?: Set<string>;
  craftCostEssence?: number;
  /** Used when the craft page did not show the balance; leave it out when it is unknown. */
  essenceBalance?: number;
  /** Players that were already asked for a price; without a price nobody sells one now. */
  pricedSlugs?: string[];
  /** Live clue costs and refund share from Sorare; the built-in ones without them. */
  rules?: CraftRules | null;
  nowMs?: number;
}

/**
 * Pure live craft analyzer for Sorare NBA Pro crafting: odds per face-down card, which clue to use or save,
 * which card to pick, and what to do with the card after the pick.
 */
export function evaluateLiveCraftBoard(
  poolPlayers: CraftPoolPlayer[],
  snapshot: LiveCraftSnapshot | null,
  options: EvaluateLiveCraftOptions = {},
): LiveCraftAnalysis {
  const collectionNeedSlugs = options.collectionNeedSlugs ?? new Set<string>();
  const craftCostEssence = Math.max(100, Math.round(options.craftCostEssence ?? 1000));
  const nowMs = options.nowMs ?? Date.now();
  const money = (cents: number): string => formatCents(cents, options.currency ?? "USD");

  const rawPull = snapshot?.activePull ?? null;
  const rarity: Rarity = options.rarity ?? rawPull?.rarity ?? snapshot?.rarity ?? "limited";
  const pull = rawPull && rawPull.rarity === rarity ? rawPull : null;
  const drawType: LiveCraftDrawType = pull?.drawType ?? "standard";
  const drawCfg = LIVE_CRAFT_DRAW_CONFIGS[drawType] ?? LIVE_CRAFT_DRAW_CONFIGS.standard;
  const drawName = pull?.drawName || drawCfg.shortLabel;

  const indexed: IndexedPoolPlayer[] = poolPlayers.map((player) => {
    const teamSlug = canonicalizeNbaTeamSlug(player.teamSlug);
    return {
      player,
      division: resolveCraftPlayerDivision(player) ?? (teamSlug ? NBA_TEAM_DIVISION[teamSlug] ?? null : null),
      gameplayTier: resolvePlayerGameplayTier(player),
      supply: playerSupplyWeight(player),
    };
  });
  const indexedBySlug = new Map(indexed.map((it) => [it.player.playerSlug, it]));
  const pricedPlayerCount = indexed.filter((it) => it.player.floorCents !== null).length;

  const tierTotalSupply = Object.fromEntries(NBA_GAMEPLAY_TIERS.map((t) => [t, 0])) as Record<NbaGameplayTier, number>;
  for (const it of indexed) tierTotalSupply[it.gameplayTier] += it.supply;

  const cards: LiveCraftCard[] = pull?.cards ?? [];
  const hasCards = cards.length > 0;
  const revealedCardCount = cards.filter((c) => c.revealedCard !== null).length;
  const hasPickedCard = cards.some((c) => c.picked) || revealedCardCount >= 2;
  const fiftyFiftyActive = cards.some((c) => c.fiftyFiftySelected === true);
  const bestGameplayTier: NbaGameplayTier | null =
    pull?.bestGameplayTier ??
    (pull?.bestQuality ? QUALITY_TO_FALLBACK_GAMEPLAY_TIER[pull.bestQuality] : null);
  const reshuffled = Boolean(pull?.reshuffled);
  const mode: LiveCraftAnalysis["mode"] = !pull || !hasCards ? "pre_craft" : hasPickedCard ? "post_pick" : "active_draw";

  const selectableRawCards = cards.filter((c) => !c.picked && !c.revealedCard && (!fiftyFiftyActive || c.fiftyFiftySelected === true));
  const selectableSlotCount = mode === "pre_craft" ? 10 : selectableRawCards.length;

  // Already-revealed players on other slots cannot appear again on unrevealed slots
  const revealedPlayerSlugs = new Set<string>();
  let bestTierAlreadyRevealed = false;
  for (const c of cards) {
    if (!c.revealedCard?.playerSlug) continue;
    revealedPlayerSlugs.add(c.revealedCard.playerSlug);
    const revTier = c.gameplayTier ?? indexedBySlug.get(c.revealedCard.playerSlug)?.gameplayTier ?? null;
    if (bestGameplayTier && revTier === bestGameplayTier) bestTierAlreadyRevealed = true;
  }
  const bestIsHidden = bestGameplayTier !== null && !bestTierAlreadyRevealed;

  // Normalize helper over populated tiers in the loaded pool
  const normalizeOverPopulated = (dist: Record<NbaGameplayTier, number>): Record<NbaGameplayTier, number> => {
    const out = { ...dist };
    const popSum = NBA_GAMEPLAY_TIERS.reduce((s, t) => (tierTotalSupply[t] > 0 ? s + out[t] : s), 0);
    if (popSum > 0) {
      for (const t of NBA_GAMEPLAY_TIERS) out[t] = tierTotalSupply[t] > 0 ? out[t] / popSum : 0;
    }
    return out;
  };

  const table = snapshot?.drawOdds ?? undefined;
  const tierDistribution = (capOnly: boolean): Record<NbaGameplayTier, number> =>
    normalizeOverPopulated(
      computeEffectiveTierDistribution(drawType, {
        table,
        fiftyFiftyActive,
        bestGameplayTier,
        selectableSlots: Math.max(1, selectableSlotCount),
        capOnly,
      }),
    );
  const tierProbs = tierDistribution(bestTierAlreadyRevealed);
  // Per card before the "at least one card has the best tier" step below.
  const slotPriorTierProbs = mode === "active_draw" && bestIsHidden ? tierDistribution(true) : tierProbs;

  const tierProbabilities = Object.fromEntries(
    NBA_GAMEPLAY_TIERS.map((t) => [t, round2((tierProbs[t] ?? 0) * 100)]),
  ) as Record<NbaGameplayTier, number>;

  const basePlayerPrior = (it: IndexedPoolPlayer, dist: Record<NbaGameplayTier, number>): number => {
    const tSup = tierTotalSupply[it.gameplayTier];
    return tSup > 0 ? (dist[it.gameplayTier] ?? 0) * (it.supply / tSup) : 0;
  };

  // What a card is worth: real prices when there are enough of them, else 2x per star. Never a mix of both.
  const priceOf = buildPriceEstimator(poolPlayers);
  const refundRatio =
    pull && typeof pull.refundAmountInShards === "number" && Number.isFinite(pull.refundAmountInShards)
      ? Math.max(0, pull.refundAmountInShards) / craftCostEssence
      : (options.rules?.refundRatio ?? 0.2);
  const drawMix = snapshot?.chestsByRarity?.[rarity]?.drawMix ?? DEFAULT_DRAW_MIX;
  const craftValue = craftValueCents(poolPlayers, refundRatio, drawMix, table);
  const essenceToCents = (essence: number): number | null =>
    craftValue === null ? null : Math.round((craftValue * essence) / craftCostEssence);
  const refundEssence = Math.round(refundRatio * craftCostEssence);
  const refundCents = essenceToCents(refundEssence);
  const worthOf = (it: IndexedPoolPlayer): number =>
    refundCents !== null
      ? Math.max(priceOf(it.player) ?? 0, refundCents)
      : MODEL.craft.worthPerStar ** NBA_GAMEPLAY_TIER_META[it.gameplayTier].stars;

  interface SlotPosterior {
    card: LiveCraftCard;
    status: LiveCraftSlotAnalysis["status"];
    /** Before and after counting in that one of the cards has the best tier. */
    prior: Array<{ item: IndexedPoolPlayer; prob: number }>;
    probs: Array<{ item: IndexedPoolPlayer; prob: number }>;
  }

  const slotPosteriors: SlotPosterior[] = (mode === "pre_craft" ? [] : cards).map((card) => {
    const status: LiveCraftSlotAnalysis["status"] = card.picked
      ? "picked"
      : card.revealedCard
        ? "revealed"
        : fiftyFiftyActive && card.fiftyFiftySelected !== true
          ? "eliminated_5050"
          : "selectable";
    if (status !== "selectable") return { card, status, prior: [], probs: [] };

    const weighted = indexed
      .filter((it) => {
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
        return (slotPriorTierProbs[it.gameplayTier] ?? 0) > 0;
      })
      .map((item) => ({ item, w: card.gameplayTier ? item.supply : basePlayerPrior(item, slotPriorTierProbs) }))
      .filter((e) => e.w > 0);
    const totalW = weighted.reduce((s, e) => s + e.w, 0);
    const probs = weighted.map((e) => ({ item: e.item, prob: e.w / totalW }));
    return { card, status, prior: probs, probs };
  });
  const selectablePosts = slotPosteriors.filter((sp) => sp.status === "selectable");

  // Exact joint Bayesian BEST_STAR_RANK conditioning across selectable slots:
  // Given per-slot conditional mass g_i = P(tier_i = T_max | clue_i, tier_i <= T_max),
  // the event E = {at least one selectable slot has tier = T_max} has probability
  // P(E) = 1 - prod_j (1 - g_j), so P(tier_i = T_max | E) = g_i / P(E).
  // This simultaneously prevents multi-slot over-counting AND deduces 100% when
  // only one slot can hold T_max.
  if (bestIsHidden) {
    const slotMaxMass = selectablePosts.map((sp) =>
      sp.probs.reduce((s, e) => (e.item.gameplayTier === bestGameplayTier ? s + e.prob : s), 0),
    );
    const probAtLeastOneMax = 1 - slotMaxMass.reduce((prod, g) => prod * Math.max(0, 1 - Math.min(1, g)), 1);
    if (probAtLeastOneMax > 1e-12) {
      selectablePosts.forEach((sp, idx) => {
        const g = slotMaxMass[idx];
        if (g <= 0) return;
        const targetG = Math.min(1, g / probAtLeastOneMax);
        const lowerMass = Math.max(0, 1 - g);
        const targetLower = Math.max(0, 1 - targetG);
        sp.probs = sp.probs.map((e) => ({
          item: e.item,
          prob:
            e.item.gameplayTier === bestGameplayTier
              ? (e.prob / g) * targetG
              : lowerMass > 0
                ? (e.prob / lowerMass) * targetLower
                : 0,
        }));
      });
    }
  }

  const chanceOf = (probs: SlotPosterior["probs"], match: (tier: NbaGameplayTier) => boolean): number =>
    probs.reduce((s, e) => (match(e.item.gameplayTier) ? s + e.prob : s), 0);
  const slotAnalyses: LiveCraftSlotAnalysis[] = slotPosteriors.map((sp) => {
    const shownSlug = sp.card.revealedCard?.playerSlug ?? "";
    return {
      index: sp.card.index,
      cardId: sp.card.id,
      status: sp.status,
      gameplayTier: sp.card.gameplayTier ?? indexedBySlug.get(shownSlug)?.gameplayTier ?? null,
      revealedCard: sp.card.revealedCard,
      floorCents: indexedBySlug.get(shownSlug)?.player.floorCents ?? null,
      needed: collectionNeedSlugs.has(shownSlug),
      eligibleCount: sp.probs.length,
      goatPct: round2(chanceOf(sp.probs, (t) => t === "GOAT") * 100),
      starPlusPct: round2(chanceOf(sp.probs, isStarPlusTier) * 100),
      bestCardPct: bestIsHidden && sp.status === "selectable" ? round2(chanceOf(sp.probs, (t) => t === bestGameplayTier) * 100) : null,
      isBestSlot: false,
    };
  });

  // The best card to pick; after a shuffle the clues are gone and every card is equal.
  let slotsDifferentiated = false;
  let bestSlotIndex: number | null = null;
  if (mode === "active_draw" && !reshuffled && indexed.length > 0 && selectablePosts.length > 0) {
    const scores = selectablePosts
      .map((sp) => ({ index: sp.card.index, score: sp.probs.reduce((s, e) => s + e.prob * worthOf(e.item), 0) }))
      .sort((a, b) => b.score - a.score);
    slotsDifferentiated = scores[0].score - scores[scores.length - 1].score > scores[0].score * 0.005;
    if (slotsDifferentiated || scores.length === 1) {
      bestSlotIndex = scores[0].index;
      const target = slotAnalyses.find((s) => s.index === bestSlotIndex);
      if (target) target.isBestSlot = true;
    }
  }

  const filledPosts = selectablePosts.filter((sp) => sp.probs.length > 0);
  const boardPct = (match: (tier: NbaGameplayTier) => boolean): number =>
    mode === "pre_craft"
      ? round2(NBA_GAMEPLAY_TIERS.reduce((s, t) => (match(t) && tierTotalSupply[t] > 0 ? s + tierProbs[t] : s), 0) * 100)
      : filledPosts.length > 0
        ? round2((filledPosts.reduce((s, sp) => s + chanceOf(sp.probs, match), 0) / filledPosts.length) * 100)
        : 0;

  // Clues: cost, balance and what each one adds.
  const clueBalances = buildClueBalanceLookup(snapshot?.clueBalances ?? [], rarity);
  const costList = pull && Object.keys(pull.revealCosts).length > 0 ? pull.revealCosts : options.rules?.revealCosts[drawType];
  /** `safeClueCost` is the higher of the two prices Sorare names; `known` = the draw itself showed the price. */
  const getClueCost = (clueType: LiveCraftClueType): { clueCost: number; essenceCost: number; safeClueCost: number; known: boolean } => {
    const cfg = LIVE_CRAFT_CLUE_CONFIGS[clueType];
    const live = pull?.revealCosts[clueType];
    const rule = options.rules?.revealCosts[drawType]?.[clueType];
    const clueCost = live?.clueCost ?? rule?.clueCost ?? cfg.clueCost;
    const known = rarity === "limited" || (live?.clueCost != null && live.essenceCost != null);
    return {
      clueCost,
      essenceCost: live?.essenceCost ?? rule?.essenceCost ?? (drawCfg.isSpecial ? cfg.specialEssenceCost : cfg.standardEssenceCost),
      safeClueCost: known ? clueCost : Math.max(clueCost, cfg.clueCost * CLUE_PRICE_FACTOR[rarity]),
      known,
    };
  };
  const clueUsed: Record<LiveCraftClueType, boolean> = {
    DIVISION: cards.some((c) => c.division !== null),
    POSITION: cards.some((c) => c.position !== null),
    FIFTY_FIFTY: fiftyFiftyActive,
    BEST_STAR_RANK: bestGameplayTier !== null,
    RESHUFFLE: reshuffled,
  };
  const isFree = (t: LiveCraftClueType): boolean => (clueBalances.get(t)?.amount ?? -1) >= getClueCost(t).safeClueCost;
  /** Enough clues for one of the two prices, not for the other. */
  const maybeFree = (t: LiveCraftClueType): boolean => !isFree(t) && (clueBalances.get(t)?.amount ?? -1) >= getClueCost(t).clueCost;

  // The shuffle belongs to an event. A missing event can also mean that the page did not show it, so it is
  // only taken away when a shuffle event is known to be over, or when Sorare's own cost list has no shuffle.
  const events = snapshot?.promoEvents?.length ? snapshot.promoEvents : snapshot?.promoEvent ? [snapshot.promoEvent] : [];
  const shuffleEvents = events.filter((ev) => /shuffle|snowglobe|wntr/i.test(`${ev.slug} ${ev.name ?? ""} ${ev.title ?? ""}`));
  const shuffleIsOver =
    pull?.canReshuffle !== true &&
    ((shuffleEvents.length > 0 && shuffleEvents.every((ev) => formatCraftEventCountdown(ev, nowMs).status === "ended")) ||
      (costList !== undefined && Object.keys(costList).length > 0 && !costList.RESHUFFLE));

  const essence =
    snapshot?.chestsByRarity?.[rarity]?.balance ??
    (snapshot && snapshot.rarity === rarity ? snapshot.essenceBalance : null) ??
    options.essenceBalance ??
    null;

  const toCandidates = (probs: SlotPosterior["probs"], shownPosition: NbaPosition | null = null): ClueCandidate[] =>
    probs.map(({ item, prob }) => ({
      prob,
      value: worthOf(item),
      tierRank: NBA_GAMEPLAY_TIER_META[item.gameplayTier].rank,
      division: item.division,
      positions: shownPosition ? [shownPosition] : item.player.positions,
    }));
  const drawPools = new Map<LiveCraftDrawType, ClueCandidate[]>();
  const freshPool = (draw: LiveCraftDrawType): ClueCandidate[] => {
    let slot = drawPools.get(draw);
    if (!slot) {
      const shares = playerPullShares(poolPlayers, draw, table);
      slot = toCandidates(indexed.map((item) => ({ item, prob: shares.get(item.player.playerSlug) ?? 0 })).filter((e) => e.prob > 0));
      drawPools.set(draw, slot);
    }
    return slot;
  };
  const freshKey = JSON.stringify([
    table ?? null,
    drawMix,
    refundCents,
    indexed.map((it) => [it.player.playerSlug, it.supply, it.gameplayTier, it.player.floorCents, it.division]),
  ]);

  const cluesOpen = mode !== "post_pick" && !reshuffled;
  const usedPick = PICK_CLUES.filter((c) => clueUsed[c]);
  const openPick = cluesOpen ? PICK_CLUES.filter((c) => !clueUsed[c] && (c !== "FIFTY_FIFTY" || selectableSlotCount > 5)) : [];
  const freePick = openPick.filter(isFree);
  const scoutFree = cluesOpen && !clueUsed.BEST_STAR_RANK && isFree("BEST_STAR_RANK");
  // Special Star always holds a 4 star card: knowing the best star changes nothing there.
  const scoutFirst = scoutFree && freePick.length > 0 && drawType !== "special_star";

  // This board with every mix of clues that are still open.
  const currentSlot = mode === "pre_craft" ? freshPool("standard") : null;
  const board: ClueBoard | null = !cluesOpen || indexed.length === 0
    ? null
    : {
        slots: currentSlot
          ? Array.from({ length: 10 }, () => currentSlot)
          : selectablePosts.map((sp) => toCandidates(sp.prior, sp.card.position)),
        bestRank: bestIsHidden && bestGameplayTier ? NBA_GAMEPLAY_TIER_META[bestGameplayTier].rank : null,
        ...(drawType === "special_star" && mode === "active_draw" ? { sureShare: sureCardShare(table ?? LIVE_CRAFT_DRAW_CONFIGS, fiftyFiftyActive) } : {}),
      };
  // The page is read every few seconds: the same cards with the same clues give the same answer.
  const boardKey = JSON.stringify([
    mode,
    drawType,
    bestGameplayTier,
    cards.map((c) => [c.fiftyFiftySelected, c.division, c.position, c.countryCode, c.quality, c.gameplayTier, c.revealedCard?.playerSlug]),
  ]);
  // Nothing is kept for a shuffled board: its cards look the same as those of a new draw.
  const simulation: ClueSimulation | null = board
    ? memoFresh(`now:${boardKey}:${freshKey}`, () => simulateClues(board, ALL_CLUE_SETS, bestIsHidden))
    : null;
  const outcomeWith = (clues: Iterable<LiveCraftClueType>): ClueOutcome | null => simulation?.outcomes[maskOf(clues)] ?? null;
  const without = (from: readonly PickClue[], group: readonly PickClue[]): PickClue[] => from.filter((c) => !group.includes(c));

  /** What a group of clues adds on this board, on top of the other clues you can use. */
  const gainHere = (group: readonly PickClue[], available: readonly PickClue[]): number => {
    const full = outcomeWith(available);
    const rest = outcomeWith(without(available, group));
    return full && rest ? full.value - rest.value : 0;
  };
  /** The gain that saving them for another craft would bring. */
  const gainLater = (group: readonly PickClue[]): number => {
    // A Standard draw stands for the next craft: 4 of 5 are, and the rare better draws would make every board look bad.
    const slot = freshPool("standard");
    const fresh = memoFresh(`later:${bestIsHidden}:${freshKey}`, () =>
      simulateClues({ slots: Array.from({ length: 10 }, () => slot), bestRank: null }, ALL_CLUE_SETS, bestIsHidden),
    );
    const everything = [...usedPick, ...freePick];
    const full = maskOf(everything);
    const rest = maskOf(without(everything, group));
    const gains = (fresh?.byBest ?? []).map((c) => ({ share: c.share, gain: c.outcomes[full].value - c.outcomes[rest].value }));
    const average = gains.reduce((s, g) => s + g.share * g.gain, 0);
    const cost = getClueCost("FIFTY_FIFTY").safeClueCost;
    const isFifty = group.includes("FIFTY_FIFTY");
    const lastFifty = isFifty && (clueBalances.get("FIFTY_FIFTY")?.amount ?? 0) < 2 * cost;
    // With one 50/50 left you can wait for a board where it helps more, once you know how good this one is.
    return lastFifty && bestIsHidden
      ? gains.reduce((s, g) => s + g.share * Math.max(g.gain, average), 0)
      : average * MODEL.craft.useClueShare[isFifty ? "fiftyFifty" : "divisionPosition"];
  };
  const isFull = (t: LiveCraftClueType): boolean => {
    const bal = clueBalances.get(t);
    return Boolean(bal?.cap && bal.amount >= bal.cap);
  };
  const nowValue = outcomeWith([])?.value ?? 0;
  const useNow = new Set<PickClue>();
  if (simulation) {
    // Division and Position work as a pair: alone each one looks small.
    for (const group of [freePick.filter((c) => c === "FIFTY_FIFTY"), freePick.filter((c) => c !== "FIFTY_FIFTY")]) {
      if (group.length === 0) continue;
      const gain = gainHere(group, freePick);
      if (gain < nowValue * MODEL.craft.minClueGain) continue;
      const worthIt = gain >= gainLater(group);
      for (const c of group) if (worthIt || isFull(c)) useNow.add(c);
    }
  }
  /** Paying Essence only makes sense when real prices say that the clue brings in more than it costs. */
  const paidGain = (c: PickClue): { gain: number; cost: number } | null => {
    const { essenceCost, known } = getClueCost(c);
    const cost = essenceToCents(essenceCost);
    if (!known || cost === null || essence === null || essence < essenceCost || mode !== "active_draw") return null;
    const gain = gainHere([c], [...useNow, c]);
    return gain > cost ? { gain, cost } : null;
  };

  const effectText = (clues: readonly LiveCraftClueType[]): string => {
    const now = outcomeWith([]);
    const after = outcomeWith(clues);
    if (!now || !after) return "";
    const known = bestIsHidden && bestGameplayTier ? bestGameplayTier : null;
    const [from, to] = known ? [now.best, after.best] : [now.fourStarPlus, after.fourStarPlus];
    const which = clues.length === 1 ? "this clue" : `this and ${clues.length - 1} more clue${clues.length === 2 ? "" : "s"}`;
    return `${known ? `Chance to get the ${starText(NBA_GAMEPLAY_TIER_META[known].stars)} card` : "4★ or better"}: ${pct(from)} now, ${pct(to)} with ${which}`;
  };

  const clueAdvice: LiveCraftClueAdvice[] = CLUE_ORDER.filter((t) => t !== "RESHUFFLE" || !shuffleIsOver).map((clueType) => {
    const { clueCost, essenceCost, known: priceKnown } = getClueCost(clueType);
    const bal = clueBalances.get(clueType);
    const canUseFreeClues = isFree(clueType);
    const base = {
      clueType,
      label: LIVE_CRAFT_CLUE_CONFIGS[clueType].label,
      used: clueUsed[clueType],
      clueCost,
      priceKnown,
      clueBalance: bal?.amount ?? null,
      clueCap: bal?.cap ?? null,
      canUseFreeClues,
      essenceCost,
    };
    const say = (verdict: LiveCraftClueAdvice["verdict"], verdictLabel: string, reason: string): LiveCraftClueAdvice => ({
      ...base,
      verdict,
      verdictLabel,
      reason,
    });
    if (base.used) return say("WAIT", "Used", "Already used on this draw.");
    if (clueType === "RESHUFFLE") {
      return mode === "post_pick"
        ? say(canUseFreeClues ? "FREE_ONLY" : "CAUTION", canUseFreeClues ? "Ready" : "Do not pay for it", "Gives you a second pick from the same cards.")
        : say("CAUTION", canUseFreeClues ? "Keep for after your pick" : "Only with free clues", "Gives you a second pick from the same cards. It ends the other clues, so use it last.");
    }
    if (reshuffled) return say("WAIT", "Too late", "The shuffle ended the other clues.");
    if (mode === "post_pick") return say("WAIT", "Too late", "Your card is already picked.");
    if (!canUseFreeClues && maybeFree(clueType)) {
      return say("FREE_ONLY", "Check the price on Sorare", "You may have enough clues for it. Sorare shows the price during a draw.");
    }
    if (clueType === "BEST_STAR_RANK") {
      const reason = "Shows the best star on the board, not the card. It tells you if your other clues are worth using.";
      if (scoutFirst) return say("RECOMMENDED", "Use it first", reason);
      return canUseFreeClues ? say("WAIT", "Not needed now", reason) : say("FREE_ONLY", "Only with free clues", reason);
    }
    if (!simulation) return say("WAIT", "Not known yet", "Load the card pool to see what this clue adds.");
    if (!openPick.includes(clueType)) return say("WAIT", "Not needed now", "Only 5 cards are left.");
    const effect = `${effectText([clueType])}.`;
    if (canUseFreeClues) {
      if (scoutFirst && !isFull(clueType)) return say("WAIT", "Depends on the board", effect);
      return useNow.has(clueType)
        ? say("RECOMMENDED", "Use it", effect)
        : say("WAIT", "Save it", `${effect} It usually helps more on another board.`);
    }
    const paid = paidGain(clueType);
    return paid
      ? say("RECOMMENDED", "Worth the Essence", `${effect} It adds about ${money(paid.gain)}, its ${essenceCost} Essence is worth about ${money(paid.cost)}.`)
      : say("FREE_ONLY", "Only with free clues", effect);
  });

  // After the pick: keep, return or shuffle.
  let postPick: LiveCraftPostPickSummary | null = null;
  if (mode === "post_pick") {
    const picked =
      cards.find((c) => c.picked) ??
      cards.find((c) => c.revealedCard !== null && (!fiftyFiftyActive || c.fiftyFiftySelected === true)) ??
      cards.find((c) => c.revealedCard !== null);
    if (picked) {
      const starsOf = (c: LiveCraftCard): number | null => {
        const inPool = indexedBySlug.get(c.revealedCard?.playerSlug ?? "");
        const l10 = c.revealedCard?.averageScore ?? null;
        const tier = c.gameplayTier ?? inPool?.gameplayTier;
        return tier ? NBA_GAMEPLAY_TIER_META[tier].stars : l10 !== null ? computeStarCost(l10) : null;
      };
      const priceOfCard = (c: LiveCraftCard): number | null =>
        indexedBySlug.get(c.revealedCard?.playerSlug ?? "")?.player.floorCents ?? null;
      const pickedSlug = picked.revealedCard?.playerSlug ?? "";
      const pickedFloorCents = priceOfCard(picked);
      // Sorare: "Your card goes back into the globe, you may not get it back." So your pick is one of the cards.
      const boardCards = cards.filter((c) => !fiftyFiftyActive || c.fiftyFiftySelected === true);
      const prices = boardCards.map(priceOfCard).filter((p): p is number => p !== null);
      const stars = boardCards.map(starsOf).filter((s): s is number => s !== null);
      const average = (list: number[]): number => list.reduce((s, v) => s + v, 0) / list.length;

      const refundVerdict: LiveCraftPostPickSummary["refundVerdict"] =
        pickedFloorCents === null || refundCents === null ? "NEED_PRICES" : pickedFloorCents < refundCents ? "REFUND" : "KEEP";

      const canReshuffle = !reshuffled && !shuffleIsOver && pull?.canReshuffle !== false && boardCards.length > 1;
      const shuffleIsFree = clueBalances.has("RESHUFFLE") && !maybeFree("RESHUFFLE") ? isFree("RESHUFFLE") : null;
      let shuffleGainCents: number | null = null;
      // Two missing prices are fine; with more, the average of the board is a guess.
      if (canReshuffle && pickedFloorCents !== null && boardCards.length > 1 && prices.length >= Math.max(2, boardCards.length - 2)) {
        // Whatever you hold in the end can be returned.
        const worth = (cents: number): number => Math.max(cents, refundCents ?? 0);
        shuffleGainCents = Math.round(average(prices.map(worth)) - worth(pickedFloorCents));
      }
      const shuffleVerdict: LiveCraftPostPickSummary["shuffleVerdict"] = !canReshuffle
        ? "UNAVAILABLE"
        : shuffleIsFree === false
          ? "KEEP"
          : shuffleGainCents === null
            ? "NEED_PRICES"
            : shuffleGainCents > 0
              ? "SHUFFLE"
              : "KEEP";
      const pickedNeeded = pickedSlug !== "" && collectionNeedSlugs.has(pickedSlug);
      postPick = {
        pickedPlayerName: picked.revealedCard?.playerName ?? indexedBySlug.get(pickedSlug)?.player.playerName ?? "Your card",
        pickedPlayerSlug: pickedSlug,
        pickedFloorCents,
        pickedStars: starsOf(picked),
        pickedNeeded,
        boardCount: boardCards.length,
        boardPricedCount: prices.length,
        boardAvgFloorCents: prices.length > 0 ? Math.round(average(prices)) : null,
        boardAvgStars: stars.length > 0 ? round1(average(stars)) : null,
        refundEssence,
        refundPct: Math.round(refundRatio * 100),
        refundBreakEvenCents: refundCents,
        refundVerdict,
        canReshuffle,
        shuffleIsFree,
        shuffleGainCents,
        shuffleVerdict,
        primaryAction: pickedNeeded
          ? "KEEP"
          : shuffleVerdict === "SHUFFLE"
            ? "SHUFFLE"
            : shuffleVerdict === "NEED_PRICES" || refundVerdict === "NEED_PRICES"
              ? "NEED_PRICES"
              : refundVerdict === "REFUND"
                ? "RETURN"
                : "KEEP",
      };
    }
  }

  // Before a craft.
  let before: LiveCraftBefore | null = null;
  if (mode === "pre_craft" && indexed.length > 0) {
    const chanceOverDraws = (match: (it: IndexedPoolPlayer) => boolean): number =>
      DRAW_TYPES.reduce((sum, draw) => {
        const shares = playerPullShares(poolPlayers, draw, table);
        return sum + drawMix[draw] * indexed.reduce((s, it) => (match(it) ? s + (shares.get(it.player.playerSlug) ?? 0) : s), 0);
      }, 0);
    const shuffleReady = !shuffleIsOver && isFree("RESHUFFLE");
    const withClues =
      freePick.length === 0 && !shuffleReady
        ? null
        : memoFresh(`before:${freePick.join()}:${scoutFree}:${shuffleReady}:${freshKey}`, () =>
            DRAW_TYPES.reduce((sum, draw) => {
              if (drawMix[draw] <= 0) return sum;
              const slot = freshPool(draw);
              const sim = simulateClues(
                { slots: Array.from({ length: 10 }, () => slot), bestRank: null, ...(draw === "special_star" ? { sureShare: sureCardShare(table ?? LIVE_CRAFT_DRAW_CONFIGS, false) } : {}) },
                [toClueSet(freePick, shuffleReady)],
                scoutFree,
              );
              return sum + drawMix[draw] * (sim?.outcomes[0].fourStarPlus ?? 0);
            }, 0),
          );
    const needs = (it: IndexedPoolPlayer): boolean => collectionNeedSlugs.has(it.player.playerSlug);
    const event = getCraftEventsForRarity(snapshot, rarity, nowMs).matchingEvents[0];
    const eventLabel = event ? formatCraftEventCountdown(event, nowMs).label : null;
    before = {
      craftsAffordable: essence === null ? null : Math.floor(essence / craftCostEssence),
      fourStarPct: round1(chanceOverDraws((it) => isStarPlusTier(it.gameplayTier)) * 100),
      fourStarWithCluesPct: withClues === null ? null : round1(withClues * 100),
      averageCents: craftValue,
      neededCount: indexed.filter(needs).length,
      neededPct: round1(chanceOverDraws(needs) * 100),
      event: event ? `${event.name || event.title || event.slug}${eventLabel ? `: ${eventLabel}` : ""}` : null,
      fullClues: Array.from(clueBalances.values())
        .filter((b) => b.cap !== null && b.amount + getClueCost(b.clueType).clueCost > b.cap)
        .map((b) => `${LIVE_CRAFT_CLUE_CONFIGS[b.clueType].label} (${b.amount} of ${b.cap})`),
    };
  }

  // Sorare picks a card itself when the time is up, so the time left is part of every step before the pick.
  const expiresAtMs = pull?.expiresAt ? Date.parse(pull.expiresAt) : NaN;
  const clock: LiveCraftStep["clock"] =
    mode === "active_draw"
      ? {
          expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : null,
          lateTitle: `Pick now: ${bestSlotIndex !== null ? `card ${bestSlotIndex + 1}` : "any card"}`,
        }
      : null;
  const makeStep = (
    stage: LiveCraftStep["stage"],
    tone: LiveCraftStep["tone"],
    title: string,
    short: string,
    why: string,
    facts: Array<string | null> = [],
    extra: Partial<Pick<LiveCraftStep, "slotIndex" | "needsPrices">> = {},
  ): LiveCraftStep => ({
    stage,
    tone,
    title,
    short,
    why,
    facts: facts.filter((f): f is string => Boolean(f)).slice(0, clock ? 1 : 2),
    slotIndex: null,
    needsPrices: false,
    ...extra,
    clock,
  });

  const beforeStep = (b: LiveCraftBefore): LiveCraftStep => {
    const chance = `4★ or better: ${b.fourStarPct}%${b.fourStarWithCluesPct !== null ? `, with your free clues ${b.fourStarWithCluesPct}%` : ""}`;
    if (essence === null || b.craftsAffordable === null) {
      if (IS_WEB) {
        return makeStep(0, "attention", "How much Essence do you have?", "Type Essence", "Type it in the small field at the top right. The website cannot read it from Sorare.", [chance]);
      }
      return makeStep(0, "attention", "Essence not read yet", "Read Essence", "Read from Sorare's craft page. If the page is open and nothing changes, reload it.", [chance]);
    }
    const firstClue = scoutFirst ? "BEST_STAR_RANK" : freePick.find((c) => useNow.has(c));
    const first = firstClue
      ? `After the draw, use "${LIVE_CRAFT_CLUE_CONFIGS[firstClue].label}" first.`
      : freePick.length > 0
        ? "After the draw, look here before you use a clue."
        : "You have no free clue to help you choose, so pick any card.";
    return b.craftsAffordable > 0
      ? makeStep(0, "do", `You can afford ${b.craftsAffordable} craft${b.craftsAffordable === 1 ? "" : "s"} (${essence.toLocaleString("en-US")} Essence)`, `${b.craftsAffordable} craft${b.craftsAffordable === 1 ? "" : "s"} ready`, first, [chance])
      : makeStep(0, "attention", "Not enough Essence yet", "Save Essence", `You have ${essence.toLocaleString("en-US")} of the ${craftCostEssence.toLocaleString("en-US")} Essence for a craft.`, [chance]);
  };

  const drawStep = (): LiveCraftStep => {
    if (reshuffled) {
      const n = Math.max(1, selectableSlotCount);
      return makeStep(2, "do", "Pick any card", "Pick any card", "The cards are shuffled. They are the same cards as before, and all are equal now.", [`Each card: 1 in ${n}`]);
    }
    const sureStar = drawType === "special_star" && !bestIsHidden && revealedCardCount === 0 ? "One card here has 4★ or more for sure. " : "";
    const next = clueAdvice.find((a) => !a.used && a.verdict === "RECOMMENDED");
    if (next?.clueType === "BEST_STAR_RANK") {
      return makeStep(0, "do", `Use "${next.label}"`, "Use a clue", "It shows the best star on the board. Then you know if your other clues are worth using.", [
        next.priceKnown ? `You have ${next.clueBalance} clues, it costs ${next.clueCost}` : `You have ${next.clueBalance} clues`,
      ]);
    }
    if (next) {
      const paid = !next.canUseFreeClues;
      const why = paid
        ? next.reason
        : isFull(next.clueType)
          ? "You cannot hold more of these clues, so saving them gains nothing."
          : bestIsHidden && bestGameplayTier
            ? `The best card here has ${starText(NBA_GAMEPLAY_TIER_META[bestGameplayTier].stars)}. This clue is worth using on this board.`
            : `${sureStar}It helps you find a better card.`;
      return makeStep(1, "do", `Use "${next.label}"${paid ? ` for ${next.essenceCost.toLocaleString("en-US")} Essence` : ""}`, "Use a clue", why, [
        effectText(paid ? [next.clueType] : [...useNow]),
      ]);
    }
    if (indexed.length === 0) {
      return makeStep(2, "attention", "Pick any card, or wait for a tip", "Pick any card", "The card list is not loaded yet. With it you see your chances and which clue is worth using.");
    }
    const target = slotAnalyses.find((s) => s.index === bestSlotIndex) ?? slotAnalyses.find((s) => s.status === "selectable");
    const saved = freePick.length > 0 ? " Save your other clues for a better board." : "";
    const fact = target
      ? target.bestCardPct !== null && bestGameplayTier
        ? `Chance that it is the ${starText(NBA_GAMEPLAY_TIER_META[bestGameplayTier].stars)} card: ${pct(target.bestCardPct / 100)}`
        : `4★ or better: ${pct(target.starPlusPct / 100)}`
      : null;
    return bestSlotIndex !== null
      ? makeStep(2, "do", `Pick card ${bestSlotIndex + 1}`, `Pick card ${bestSlotIndex + 1}`, `${sureStar}It has the best chance with what you know now.${saved}`, [fact], { slotIndex: bestSlotIndex })
      : makeStep(2, "do", "All cards are equal. Pick any.", "Pick any card", `${sureStar}Nothing tells them apart.${saved}`, [fact]);
  };

  const keepStep = (pp: LiveCraftPostPickSummary): LiveCraftStep => {
    const name = pp.pickedPlayerName;
    const refund = `${pp.refundEssence} Essence`;
    const cardPrice = pp.pickedFloorCents !== null ? `Your card: ${money(pp.pickedFloorCents)}` : null;
    if (pp.pickedNeeded) return makeStep(3, "good", `Keep ${name}`, "Keep it", "You need this card for a collection.", [cardPrice]);
    if (pp.primaryAction === "SHUFFLE") {
      return makeStep(
        3,
        "do",
        `Use "${LIVE_CRAFT_CLUE_CONFIGS.RESHUFFLE.label}"${pp.shuffleIsFree === null ? ", if it is free" : ""}`,
        "Shuffle",
        `Your card is worth less than the average of these cards. It goes back in, and you pick 1 of ${pp.boardCount}.${pp.shuffleIsFree === null ? " Do not pay Essence for it." : ""}`,
        [cardPrice, pp.boardAvgFloorCents !== null ? `Average card: ${money(pp.boardAvgFloorCents)}` : null],
      );
    }
    if (pp.primaryAction === "RETURN" && pp.refundBreakEvenCents !== null) {
      return makeStep(3, "attention", `Return it for ${refund}`, "Return it", `${name} sells for less than that Essence is worth to you.`, [
        cardPrice,
        `${refund}: about ${money(pp.refundBreakEvenCents)}`,
      ]);
    }
    if (pp.primaryAction === "NEED_PRICES") {
      const starFacts = [
        cardPrice ?? (pp.pickedStars !== null ? `Your card: ${starText(pp.pickedStars)}` : null),
        pp.canReshuffle && pp.boardAvgStars !== null ? `Average card: ${starText(pp.boardAvgStars)}` : null,
      ];
      const asked = new Set(options.pricedSlugs ?? []);
      const stillToAsk = pickPlayersToPrice(poolPlayers, cards.flatMap((c) => c.revealedCard?.playerSlug ?? []), [...asked]).length > 0;
      if (indexed.length > 0 && !stillToAsk) {
        return makeStep(3, "attention", "Your call: some prices are missing", "Your call", `Not enough of these cards are for sale to compare. A return gives you ${refund}.`, starFacts);
      }
      return makeStep(3, "attention", "Check the prices first", "Check prices", `Then you see if you should keep ${name}${pp.canReshuffle ? ", shuffle" : ""} or return it for ${refund}.`, starFacts, { needsPrices: indexed.length > 0 });
    }
    return makeStep(3, "good", `Keep ${name}`, "Keep it", `It is worth more than the ${refund} for a return${pp.shuffleVerdict === "KEEP" && pp.shuffleGainCents !== null && pp.shuffleGainCents <= 0 ? " and more than an average card of this board" : ""}.`, [cardPrice]);
  };

  const step = postPick ? keepStep(postPick) : before ? beforeStep(before) : mode === "active_draw" ? drawStep() : null;

  return {
    mode,
    rarity,
    drawType,
    drawName,
    totalPoolCount: indexed.length,
    selectableSlotCount,
    bestGameplayTier,
    fiftyFiftyActive,
    reshuffled,
    slotsDifferentiated,
    bestSlotIndex,
    boardGoatPct: boardPct((t) => t === "GOAT"),
    boardStarPlusPct: boardPct(isStarPlusTier),
    pricedPlayerCount,
    slots: slotAnalyses,
    clueAdvice,
    postPick,
    tierProbabilities,
    step,
    before,
  };
}
