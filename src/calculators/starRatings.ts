import { computeStarCost } from "./lineupOptimizerMath";

/**
 * Sorare NBA star ratings by player gameplay tier, from
 * `config { gameplayTierRatings(sport: NBA) }` (live-verified 2026-11-19, docs/SORARE_FACTS.md).
 * The background prefers the live list from the same query; this is the fallback copy.
 */
export const NBA_GAMEPLAY_TIER_STARS: Readonly<Record<string, number>> = {
  GOAT: 5,
  STAR_PLUS: 4.5,
  STAR: 4,
  IMPACT_PLUS: 3.5,
  IMPACT: 3,
  ROSTER_PLUS: 2.5,
  ROSTER: 2,
  DNP_PLUS: 1.5,
  DNP: 1,
};

export interface StarRating {
  stars: number;
  /** "live" = Sorare's gameplay tier; "estimated" = extension's L10 tier fallback. */
  source: "live" | "estimated";
}

/** Builds a tier -> stars map from Sorare's live config, falling back to the known table. */
export function buildTierStarMap(
  ratings: ReadonlyArray<{ gameplayTier: string; stars: number }> | null | undefined,
): Record<string, number> {
  const map: Record<string, number> = { ...NBA_GAMEPLAY_TIER_STARS };
  for (const r of ratings ?? []) {
    if (typeof r.stars === "number" && Number.isFinite(r.stars) && r.gameplayTier) {
      map[r.gameplayTier] = r.stars;
    }
  }
  return map;
}

/** Sorare's live star rating when the gameplay tier is known, else the L10 estimate. */
export function resolveStarRating(
  gameplayTier: string | null | undefined,
  l10: number | null,
  tierStars: Readonly<Record<string, number>> = NBA_GAMEPLAY_TIER_STARS,
): StarRating {
  const live = gameplayTier ? tierStars[gameplayTier] : undefined;
  if (typeof live === "number") return { stars: live, source: "live" };
  return { stars: computeStarCost(l10), source: "estimated" };
}

export interface DepressedTierInfo {
  liveStars: number;
  healthyStars: number;
  refScore: number;
  liveTier: string | null;
  isDnpTier: boolean;
}

/**
 * Detects stars whose live Sorare `gameplayTier` temporarily dropped due to injury / DNP
 * (e.g., 1★ DNP / 5E scrap while their recent L10 average remains >= 2.5★ starter/superstar level).
 */
export function detectDepressedStarTier(
  card: {
    starCost: number;
    starSource?: "live" | "estimated";
    gameplayTier?: string | null;
    l10: number | null;
    l5?: number | null;
    sorareClassicProjected?: number | null;
  },
  injured = false,
): DepressedTierInfo | null {
  const refScore =
    card.l10 !== null && card.l10 > 0
      ? card.l10
      : (card.sorareClassicProjected ?? card.l5 ?? 0);
  if (refScore < 21) return null;

  const healthyStars = computeStarCost(refScore);
  const liveStars =
    typeof card.starCost === "number" && card.starCost > 0
      ? card.starCost
      : healthyStars;
  const liveTier = card.gameplayTier?.trim().toUpperCase() || null;

  const hasLiveEvidence =
    card.starSource === "live" ||
    Boolean(liveTier) ||
    (card.l10 !== null && card.l10 >= 21 && liveStars < healthyStars);
  if (!hasLiveEvidence) return null;

  const isDnpTier =
    liveTier === "DNP" ||
    liveTier === "DNP_PLUS" ||
    liveTier === "RESERVE" ||
    liveStars <= 1.5;

  if (healthyStars - liveStars >= 1.0 || (injured && isDnpTier && healthyStars > liveStars)) {
    return {
      liveStars,
      healthyStars,
      refScore,
      liveTier,
      isDnpTier,
    };
  }
  return null;
}
