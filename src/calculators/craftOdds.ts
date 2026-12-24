import { LIVE_CRAFT_DRAW_CONFIGS, NBA_GAMEPLAY_TIER_META, NBA_GAMEPLAY_TIERS } from "../shared/constants";
import type { CardQualityTier, CraftDrawOdds, CraftPoolPlayer, LiveCraftDrawType, NbaGameplayTier } from "../shared/types";

/** Sorare picks a star tier first (published odds), then a card of that tier; every crafting number starts here. */

export const QUALITY_TO_FALLBACK_GAMEPLAY_TIER: Record<CardQualityTier, NbaGameplayTier> = {
  TIER_0: "GOAT",
  TIER_1: "STAR_PLUS",
  TIER_2: "IMPACT_PLUS",
  TIER_3: "ROSTER_PLUS",
  TIER_4: "ROSTER",
  TIER_5: "DNP",
};

const TIER_ALIASES: Record<string, NbaGameplayTier> = {
  ICON: "GOAT", "5_STAR": "GOAT", "5": "GOAT",
  "4_5_STAR": "STAR_PLUS",
  "4_STAR": "STAR",
  KEY_PLUS: "IMPACT_PLUS", "3_5_STAR": "IMPACT_PLUS",
  KEY: "IMPACT", "3_STAR": "IMPACT",
  "2_5_STAR": "ROSTER_PLUS",
  "2_STAR": "ROSTER",
  RESERVE_PLUS: "DNP_PLUS", "1_5_STAR": "DNP_PLUS",
  RESERVE: "DNP", "1_STAR": "DNP",
};

export function normalizeNbaGameplayTier(raw: string | null | undefined): NbaGameplayTier | null {
  if (!raw) return null;
  const clean = raw.trim().toUpperCase().replace(/\+/g, "_PLUS").replace(/[\s-]+/g, "_").replace(/_+/g, "_");
  return NBA_GAMEPLAY_TIERS.find((t) => t === clean) ?? TIER_ALIASES[clean] ?? null;
}

export function gameplayTierFromStars(stars: number | null): NbaGameplayTier | null {
  if (stars === null || !Number.isFinite(stars)) return null;
  // Tiers are ordered best first: the first one the stars reach.
  return NBA_GAMEPLAY_TIERS.find((t) => stars >= NBA_GAMEPLAY_TIER_META[t].stars) ?? "DNP";
}

export function resolvePlayerGameplayTier(player: CraftPoolPlayer): NbaGameplayTier {
  return (
    normalizeNbaGameplayTier(player.gameplayTier) ??
    (typeof player.starCost === "number" && player.starCost > 0 ? gameplayTierFromStars(player.starCost) : null) ??
    QUALITY_TO_FALLBACK_GAMEPLAY_TIER[player.qualityTier] ??
    "DNP"
  );
}

export function playerSupplyWeight(player: CraftPoolPlayer): number {
  return Number.isFinite(player.availableSupply) && player.availableSupply > 0 ? player.availableSupply : 1;
}

/** Chance per tier of one random card of a draw (a guaranteed star counts for 1 of the 10 cards). */
export function cardTierOdds(drawType: LiveCraftDrawType, table: CraftDrawOdds = LIVE_CRAFT_DRAW_CONFIGS): Record<NbaGameplayTier, number> {
  const cfg = table[drawType] ?? table.standard;
  const share = (odds: Partial<Record<NbaGameplayTier, number>>, t: NbaGameplayTier) => {
    const total = NBA_GAMEPLAY_TIERS.reduce((s, x) => s + (odds[x] ?? 0), 0);
    return total > 0 ? (odds[t] ?? 0) / total : 0;
  };
  const out = {} as Record<NbaGameplayTier, number>;
  for (const t of NBA_GAMEPLAY_TIERS) {
    out[t] = cfg.guaranteedSlotOddsPct
      ? 0.1 * share(cfg.guaranteedSlotOddsPct, t) + 0.9 * share(cfg.tierOddsPct, t)
      : share(cfg.tierOddsPct, t);
  }
  return out;
}

/** Chance of each player for one random card. Tiers without players in the pool are spread over the others. */
export function playerPullShares(
  players: CraftPoolPlayer[],
  drawType: LiveCraftDrawType,
  table?: CraftDrawOdds,
): Map<string, number> {
  const odds = cardTierOdds(drawType, table);
  const supply = new Map<NbaGameplayTier, number>();
  const rows = players.map((p) => ({ slug: p.playerSlug, tier: resolvePlayerGameplayTier(p), w: playerSupplyWeight(p) }));
  for (const r of rows) supply.set(r.tier, (supply.get(r.tier) ?? 0) + r.w);
  const covered = Array.from(supply.keys()).reduce((s, t) => s + odds[t], 0);
  return new Map(rows.map((r) => [r.slug, covered > 0 ? (odds[r.tier] / covered) * (r.w / (supply.get(r.tier) ?? r.w)) : 0]));
}

/**
 * Price of a player in the pool. Without a listing: the median of the priced players of the same star tier,
 * else between the two nearest priced tiers. Null for tiers below every priced one: guessing there would
 * value bench cards like stars.
 */
export function buildPriceEstimator(players: CraftPoolPlayer[]): (player: CraftPoolPlayer) => number | null {
  const byStars = new Map<number, number[]>();
  for (const p of players) {
    if (p.floorCents === null) continue;
    const stars = NBA_GAMEPLAY_TIER_META[resolvePlayerGameplayTier(p)].stars;
    byStars.set(stars, [...(byStars.get(stars) ?? []), p.floorCents]);
  }
  const points = Array.from(byStars, ([stars, prices]) => {
    const sorted = prices.sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return { stars, cents: sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2 };
  }).sort((a, b) => a.stars - b.stars);

  return (player) => {
    if (player.floorCents !== null) return player.floorCents;
    const stars = NBA_GAMEPLAY_TIER_META[resolvePlayerGameplayTier(player)].stars;
    const exact = points.find((p) => p.stars === stars);
    if (exact) return Math.round(exact.cents);
    const below = [...points].reverse().find((p) => p.stars < stars);
    const above = points.find((p) => p.stars > stars);
    // Prices grow by a factor per star, so the middle is taken on a log scale.
    if (below && above) {
      const t = (stars - below.stars) / (above.stars - below.stars);
      return Math.round(Math.exp(Math.log(Math.max(1, below.cents)) * (1 - t) + Math.log(Math.max(1, above.cents)) * t));
    }
    // Above every priced tier: at least as much as the best one. Below them all: unknown.
    return below ? Math.round(below.cents) : null;
  };
}

/** Share of the odds that needs a price before an average in money means anything. */
export const MIN_PRICED_SHARE = 0.8;

/** Real prices needed per star tier: one listing is no average, and the few stars carry most of the money. */
export const MIN_PRICED_PER_TIER = 2;

/** Players that still need a price in this tier; a small tier needs all of its players. */
function pricesMissing(inTier: CraftPoolPlayer[]): number {
  return Math.min(MIN_PRICED_PER_TIER, inTier.length) - inTier.filter((p) => p.floorCents !== null).length;
}

function playersByTier(players: CraftPoolPlayer[]): Map<NbaGameplayTier, CraftPoolPlayer[]> {
  const out = new Map<NbaGameplayTier, CraftPoolPlayer[]>();
  for (const p of players) {
    const tier = resolvePlayerGameplayTier(p);
    out.set(tier, [...(out.get(tier) ?? []), p]);
  }
  return out;
}

/** Sorare's draw mix; the live one is read from the crafting page. */
export const DEFAULT_DRAW_MIX: Record<LiveCraftDrawType, number> = {
  standard: LIVE_CRAFT_DRAW_CONFIGS.standard.rollChancePct / 100,
  full_roster: LIVE_CRAFT_DRAW_CONFIGS.full_roster.rollChancePct / 100,
  full_key: LIVE_CRAFT_DRAW_CONFIGS.full_key.rollChancePct / 100,
  special_star: LIVE_CRAFT_DRAW_CONFIGS.special_star.rollChancePct / 100,
};

/**
 * What one craft without clues is worth: a random card over all draw types, where a card worth less than
 * the refund is returned. The refund is Essence for the next craft, so its value depends on the result itself.
 * Null while a star tier has too few real prices.
 */
export function craftValueCents(
  players: CraftPoolPlayer[],
  refundRatio: number,
  mix: Record<LiveCraftDrawType, number> = DEFAULT_DRAW_MIX,
  table?: CraftDrawOdds,
): number | null {
  if (Array.from(playersByTier(players).values()).some((inTier) => pricesMissing(inTier) > 0)) return null;
  const priceOf = buildPriceEstimator(players);
  const rows: Array<{ p: number; cents: number }> = [];
  for (const draw of Object.keys(mix) as LiveCraftDrawType[]) {
    const shares = playerPullShares(players, draw, table);
    for (const pl of players) {
      const cents = priceOf(pl);
      const p = mix[draw] * (shares.get(pl.playerSlug) ?? 0);
      if (cents !== null && p > 0) rows.push({ p, cents });
    }
  }
  const total = rows.reduce((s, r) => s + r.p, 0);
  if (total <= 0) return null;
  const ratio = Math.max(0, Math.min(0.9, refundRatio));
  let value = 0;
  for (let i = 0; i < 25; i += 1) {
    value = rows.reduce((s, r) => s + r.p * Math.max(r.cents, ratio * value), 0) / total;
  }
  return Math.round(value);
}

/**
 * Players to price next: `first` (the cards on your board), then the most common ones of each star tier that
 * still has too few prices. Players in `tried` have no listing: asking again would block the others.
 */
export function pickPlayersToPrice(players: CraftPoolPlayer[], first: string[], tried: string[] = [], limit = 30): string[] {
  const done = new Set([...tried, ...players.filter((p) => p.floorCents !== null).map((p) => p.playerSlug)]);
  const inPool = new Set(players.map((p) => p.playerSlug));
  const out = new Set(first.filter((slug) => inPool.has(slug) && !done.has(slug)));
  for (const inTier of playersByTier(players).values()) {
    let missing = pricesMissing(inTier) - inTier.filter((p) => out.has(p.playerSlug)).length;
    for (const p of [...inTier].sort((a, b) => playerSupplyWeight(b) - playerSupplyWeight(a))) {
      if (missing <= 0) break;
      if (done.has(p.playerSlug) || out.has(p.playerSlug)) continue;
      out.add(p.playerSlug);
      missing -= 1;
    }
  }
  return Array.from(out).slice(0, limit);
}
