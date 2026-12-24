export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));

/** The first spot that covers nothing in `keepFree`; when every spot covers something, the one that covers least. */
export function pickFreeSpot(spots: Box[], keepFree: Box[]): number {
  const covered = spots.map((spot) => keepFree.reduce((sum, box) => sum + overlap(spot, box), 0));
  return covered.indexOf(Math.min(...covered));
}

/** Sorare's own craft controls, by the words on them: Rules, My Essence, the clues, the shuffle and the draw itself. */
export function isCraftControlText(text: string): boolean {
  return /^\s*(?:rules\b|my essence\b|reveal\b|keep best\b|craft\b|claim\b|return\b)|\bshuffle\b/i.test(text);
}
