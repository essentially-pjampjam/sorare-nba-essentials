import { NBA_GAMEPLAY_TIER_META, NBA_TEAM_DIVISION } from "../shared/constants";
import type { CraftClueFilter, CraftDrawOdds, CraftPoolPlayer, LiveCraftDrawType, NbaDivision } from "../shared/types";
import { buildPriceEstimator, DEFAULT_DRAW_MIX, MIN_PRICED_SHARE, playerPullShares, resolvePlayerGameplayTier } from "./craftOdds";

export interface CraftRankedCandidate {
  player: CraftPoolPlayer;
  division: NbaDivision | null;
  stars: number;
  pullChancePct: number;
  oddsMultiplier: number;
  advancesCollection: boolean;
  /** Fewer than half as many left as a usual player with the same stars. */
  fewLeft: boolean;
}

export interface CraftPoolEvaluation {
  /** Players that fit the clues; the row filters do not change the numbers below. */
  filteredCount: number;
  tier0ChancePct: number;
  tier0DeltaPct: number;
  expectedValueCents: number | null;
  pricedCount: number;
  pricedSupplyCoveragePct: number;
  /** The rows to show, best star first. */
  candidates: CraftRankedCandidate[];
}

export const DEFAULT_CRAFT_CLUES: CraftClueFilter = {
  drawType: "standard",
  positions: [],
  division: "ALL",
  excludedPlayerSlugs: [],
  minStars: null,
  searchQuery: "",
};

type WeightOf = (player: CraftPoolPlayer) => number;

export function resolveCraftPlayerDivision(player: CraftPoolPlayer): NbaDivision | null {
  if (player.division) return player.division;
  return player.teamSlug ? NBA_TEAM_DIVISION[player.teamSlug] ?? null : null;
}

const starsOf = (player: CraftPoolPlayer): number => NBA_GAMEPLAY_TIER_META[resolvePlayerGameplayTier(player)].stars;

/** Division, position and excluded players are real clues: only they change the odds. */
function matchesClues(player: CraftPoolPlayer, clues: CraftClueFilter): boolean {
  if (clues.excludedPlayerSlugs.includes(player.playerSlug)) return false;
  if (clues.positions.length > 0 && !clues.positions.some((pos) => player.positions.includes(pos))) return false;
  return clues.division === "ALL" || resolveCraftPlayerDivision(player) === clues.division;
}

function matchesRowFilter(player: CraftPoolPlayer, clues: CraftClueFilter): boolean {
  if (clues.minStars !== null && starsOf(player) < clues.minStars) return false;
  const q = clues.searchQuery.trim().toLowerCase();
  return !q || player.playerName.toLowerCase().includes(q) || (player.teamName ?? "").toLowerCase().includes(q);
}

function sharePct(players: CraftPoolPlayer[], weightOf: WeightOf, predicate: (p: CraftPoolPlayer) => boolean): number {
  const total = players.reduce((s, p) => s + weightOf(p), 0);
  if (total <= 0) return 0;
  return (players.reduce((s, p) => (predicate(p) ? s + weightOf(p) : s), 0) / total) * 100;
}

function computeImputedPoolEv(
  players: CraftPoolPlayer[],
  weightOf: WeightOf,
  priceOf: (p: CraftPoolPlayer) => number | null,
): Pick<CraftPoolEvaluation, "expectedValueCents" | "pricedCount" | "pricedSupplyCoveragePct"> {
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

/** The crafting pool with the chance of each player for one card, after the clues you know. */
export function evaluateCraftPool(
  players: CraftPoolPlayer[],
  clues: CraftClueFilter,
  collectionNeedSlugs: Set<string> = new Set(),
  drawOdds?: CraftDrawOdds | null,
  drawMix: Record<LiveCraftDrawType, number> = DEFAULT_DRAW_MIX,
): CraftPoolEvaluation {
  // Sorare's published tier odds, then supply inside the tier: the same odds as the live craft board.
  const draws = clues.drawType === "any" ? (Object.keys(drawMix) as LiveCraftDrawType[]) : [clues.drawType];
  const shares = draws.map((draw) => ({
    weight: clues.drawType === "any" ? drawMix[draw] : 1,
    bySlug: playerPullShares(players, draw, drawOdds ?? undefined),
  }));
  const weights = new Map(
    players.map((p) => [p.playerSlug, shares.reduce((s, d) => s + d.weight * (d.bySlug.get(p.playerSlug) ?? 0), 0)]),
  );
  const weightOf: WeightOf = (p) => weights.get(p.playerSlug) ?? 0;
  const inDraw = players.filter((p) => weightOf(p) > 0);
  const filtered = inDraw.filter((p) => matchesClues(p, clues));
  const filteredWeight = filtered.reduce((s, p) => s + weightOf(p), 0);

  const isTier0 = (p: CraftPoolPlayer): boolean => p.qualityTier === "TIER_0";
  const tier0ChancePct = sharePct(filtered, weightOf, isTier0);

  const usualLeft = new Map(
    Array.from(new Set(players.map(starsOf)), (stars) => {
      const left = players.filter((p) => starsOf(p) === stars).map((p) => p.availableSupply).sort((a, b) => a - b);
      return [stars, left[Math.floor(left.length / 2)]] as const;
    }),
  );
  const candidates = filtered
    .filter((p) => matchesRowFilter(p, clues))
    .map((player): CraftRankedCandidate => {
      const baselineChancePct = weightOf(player) * 100;
      const pullChancePct = filteredWeight > 0 ? (weightOf(player) / filteredWeight) * 100 : 0;
      return {
        player,
        division: resolveCraftPlayerDivision(player),
        stars: starsOf(player),
        pullChancePct,
        oddsMultiplier: baselineChancePct > 0 ? pullChancePct / baselineChancePct : 1,
        advancesCollection: collectionNeedSlugs.has(player.playerSlug),
        fewLeft: player.availableSupply < (usualLeft.get(starsOf(player)) ?? 0) / 2,
      };
    })
    .sort(
      (a, b) =>
        b.stars - a.stars ||
        (b.player.averageL10 ?? -1) - (a.player.averageL10 ?? -1) ||
        b.pullChancePct - a.pullChancePct,
    );

  return {
    filteredCount: filtered.length,
    tier0ChancePct,
    tier0DeltaPct: tier0ChancePct - sharePct(inDraw, weightOf, isTier0),
    ...computeImputedPoolEv(filtered, weightOf, buildPriceEstimator(players)),
    candidates,
  };
}
