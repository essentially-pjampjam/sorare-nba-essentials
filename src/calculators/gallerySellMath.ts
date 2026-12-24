import type { CardTag, GalleryCard } from "../shared/types";

type SellCard = Pick<GalleryCard, "sealed" | "openedLineupIds">;

function isInLineup(card: SellCard, syncedInLineup: boolean): boolean {
  return syncedInLineup || (card.openedLineupIds?.length ?? 0) > 0;
}

/** Splits a list into sealed, in a lineup and free to sell. Every card is counted once. */
export function countSellable<T extends SellCard>(
  cards: T[],
  syncedInLineup: (card: T) => boolean,
): { free: number; inLineups: number; sealed: number } {
  let inLineups = 0;
  let sealed = 0;
  for (const c of cards) {
    if (c.sealed) sealed += 1;
    else if (isInLineup(c, syncedInLineup(c))) inLineups += 1;
  }
  return { free: cards.length - inLineups - sealed, inLineups, sealed };
}

/**
 * Order for "Best to sell first": higher price first, stars and current-season cards later.
 * -1 = never suggest: sealed, in a lineup, no Instant Buy price, or tagged Keep / Core.
 */
export function sellScore(
  card: SellCard & Pick<GalleryCard, "lowestAskCents" | "inSeasonEligible" | "starCost">,
  options: { syncedInLineup?: boolean; tag?: CardTag } = {},
): number {
  const ask = card.lowestAskCents ?? 0;
  if (card.sealed || isInLineup(card, options.syncedInLineup === true) || ask <= 0) return -1;
  if (options.tag === "keep" || options.tag === "core") return -1;
  return ask * (card.inSeasonEligible ? 0.85 : 1.15) * (card.starCost >= 4 ? 0.65 : 1.1);
}
