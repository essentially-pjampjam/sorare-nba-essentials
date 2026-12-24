import { describe, expect, it } from "vitest";
import { countSellable, sellScore } from "./gallerySellMath";

const card = { sealed: false, openedLineupIds: [] as string[], lowestAskCents: 500, inSeasonEligible: true, starCost: 2 };

describe("gallery sell advice", () => {
  it("never suggests sealed, lineup, unpriced or Keep / Core cards", () => {
    expect(sellScore(card)).toBeGreaterThan(0);
    expect(sellScore(card, { tag: "sell" })).toBeGreaterThan(0);
    expect(sellScore({ ...card, sealed: true })).toBe(-1);
    expect(sellScore({ ...card, openedLineupIds: ["x"] })).toBe(-1);
    expect(sellScore(card, { syncedInLineup: true })).toBe(-1);
    expect(sellScore({ ...card, lowestAskCents: null })).toBe(-1);
    expect(sellScore(card, { tag: "keep" })).toBe(-1);
    expect(sellScore(card, { tag: "core" })).toBe(-1);
  });

  it("counts each card once, so the parts add up to the total", () => {
    const cards = [card, card, { ...card, sealed: true, openedLineupIds: ["x"] }, { ...card, openedLineupIds: ["x"] }];
    expect(countSellable(cards, () => false)).toEqual({ free: 2, inLineups: 1, sealed: 1 });
  });
});
