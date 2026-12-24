import { describe, expect, it } from "vitest";
import type { CardOwnershipRecord, GalleryCard, PortfolioSnapshot } from "../shared/types";
import {
  buildHoldings,
  buildPortfolioDots,
  computePortfolioPnl,
  describePortfolioChange,
  dropPartialCombinedDots,
  getLiveFloorCents,
  needsOwnershipCheck,
  resolveChartGapMs,
  resolveChartScale,
  splitChartSegmentsByGap,
  summarizePortfolioSeries,
  toUtcDateKey,
  upsertPortfolioSnapshot,
  type PriceBaselines,
} from "./portfolioMath";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 24, 12);

function card(slug: string, cents: number | null, extra: Partial<GalleryCard> = {}): GalleryCard {
  return {
    slug,
    rarity: "limited",
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 1,
    powerMultiplier: 1,
    teamName: "Denver Nuggets",
    teamSlug: "denver-nuggets",
    playerSlug: `player-${slug}`,
    playerName: `Player ${slug}`,
    positions: ["basketball_center"],
    l10: 30,
    l5: 30,
    sorareClassicProjected: null,
    sorareDailyProjected: null,
    starCost: 3,
    lowestAskCents: cents,
    lowestAskCurrency: "EUR",
    floorCheckedAtMs: NOW,
    floorSeenAtMs: cents === null ? 0 : NOW,
    ...extra,
  };
}

function dot(atMs: number, cents: number, extra: Partial<PortfolioSnapshot> = {}): PortfolioSnapshot {
  return {
    date: toUtcDateKey(atMs),
    totalFloorCents: cents,
    cardCount: 10,
    pricedCardCount: 10,
    rarity: "all",
    currency: "EUR",
    capturedAtMs: atMs,
    ...extra,
  };
}

/** Prices the cards at `atMs` and returns the saved list, like one sync does. */
function check(
  state: { list: PortfolioSnapshot[]; baselines: PriceBaselines },
  cards: GalleryCard[],
  atMs: number,
) {
  const res = buildPortfolioDots({
    cards: cards.map((c) =>
      c.floorCheckedAtMs === NOW ? { ...c, floorCheckedAtMs: atMs, floorSeenAtMs: c.floorSeenAtMs ? atMs : 0 } : c,
    ),
    username: "me",
    currency: "EUR",
    eurToUsd: 1.08,
    nowMs: atMs,
    baselines: state.baselines,
  });
  return {
    list: res.dots.reduce((l, d) => upsertPortfolioSnapshot(l, d), state.list),
    baselines: res.baselines,
  };
}
const EMPTY = { list: [] as PortfolioSnapshot[], baselines: {} as PriceBaselines };
const allPoints = (list: PortfolioSnapshot[], now = NOW) =>
  summarizePortfolioSeries(list, "all", "EUR", "all", now).points;

describe("which prices count", () => {
  it("leaves out old prices and the manager's own listing", () => {
    expect(getLiveFloorCents(card("a", 500))).toBe(500);
    expect(getLiveFloorCents(card("a", 500, { floorSeenAtMs: NOW - DAY }))).toBeNull();
    expect(getLiveFloorCents(card("a", 500, { floorIsOwnListing: true }))).toBeNull();
    // Prices saved before the check time existed still count.
    expect(
      getLiveFloorCents(card("a", 500, { floorCheckedAtMs: undefined, floorSeenAtMs: undefined })),
    ).toBe(500);
  });
});

describe("value dots", () => {
  it("separates price moves from new cards", () => {
    let s = check(EMPTY, [card("a", 1000), card("b", null)], NOW - 2 * DAY);
    s = check(s, [card("a", 1100), card("b", 20_000), card("c", 500)], NOW - DAY);
    const change = describePortfolioChange(allPoints(s.list));
    expect(change).toMatchObject({
      totalCents: 20_600,
      priceCents: 100,
      cardsCents: 20_500,
      cardCountDiff: 1,
      pricedCountDiff: 2,
    });
    expect(change?.pricePct).toBe(0.5);
  });

  it("compares a card that had no listing for a while with its own last price", () => {
    let s = check(EMPTY, [card("a", 1000), card("b", 1000)], NOW - 3 * DAY);
    s = check(s, [card("a", 1000), card("b", null)], NOW - 2 * DAY);
    s = check(s, [card("a", 1000), card("b", 1300)], NOW - DAY);
    expect(describePortfolioChange(allPoints(s.list))).toMatchObject({
      totalCents: 300,
      priceCents: 300,
      cardsCents: 0,
    });
  });

  it("counts a sold card as gone, not as a loss", () => {
    let s = check(EMPTY, [card("a", 1000), card("b", 4000)], NOW - 2 * DAY);
    s = check(s, [card("a", 1000)], NOW - DAY);
    expect(describePortfolioChange(allPoints(s.list))).toMatchObject({
      priceCents: 0,
      cardsCents: -4000,
    });
  });

  it("keeps the full price change when hourly dots are packed into one per day", () => {
    let s = check(EMPTY, [card("a", 1000)], NOW - 10 * DAY);
    s = check(s, [card("a", 1100)], NOW - 8 * DAY);
    s = check(s, [card("a", 1250)], NOW - 8 * DAY + 3 * HOUR);
    s = check(s, [card("a", 1300)], NOW - 8 * DAY + 3 * HOUR + 60_000);
    s = check(s, [card("a", 1200)], NOW);
    const points = allPoints(s.list);
    expect(points).toHaveLength(3);
    expect(describePortfolioChange(points)?.priceCents).toBe(200);
  });

  it("saves no combined dot when only one of two rarities was checked", () => {
    const rare = card("r", 40_000, { rarity: "rare" });
    let s = check(EMPTY, [card("a", 10_000), rare], NOW - 3 * DAY);
    s = check(
      s,
      [card("a", 11_000), { ...rare, floorCheckedAtMs: NOW - 3 * DAY, floorSeenAtMs: NOW - 3 * DAY }],
      NOW - DAY,
    );
    expect(allPoints(s.list).map((p) => p.totalFloorCents)).toEqual([50_000]);
    expect(summarizePortfolioSeries(s.list, "limited", "EUR", "all", NOW).points).toHaveLength(2);
  });

  it("does not turn an old one-rarity dot into a crash of the whole collection", () => {
    const list = [
      dot(NOW - 3 * DAY, 10_000, { rarity: "limited" }),
      dot(NOW - 3 * DAY, 40_000, { rarity: "rare" }),
      dot(NOW - DAY, 10_000, { rarity: "limited" }),
    ];
    expect(allPoints(list).map((p) => p.totalFloorCents)).toEqual([50_000]);
  });

  it("does not count one priced rarity as the whole collection before the others are checked", () => {
    const rare = card("r", null, { rarity: "rare", floorCheckedAtMs: undefined });
    let s = check(EMPTY, [card("a", 10_000), rare], NOW - 3 * DAY);
    s = check(s, [card("a", 10_000), card("r", 40_000, { rarity: "rare" })], NOW - DAY);
    expect(allPoints(s.list).map((p) => p.totalFloorCents)).toEqual([50_000]);
  });

  it("drops combined dots an older version saved with a rarity missing", () => {
    const full = [
      dot(NOW - 3 * DAY, 10_000, { rarity: "limited", cardCount: 5 }),
      dot(NOW - 3 * DAY, 40_000, { rarity: "rare", cardCount: 5 }),
      dot(NOW - 3 * DAY, 50_000),
    ];
    const partial = dot(NOW - DAY, 10_000, { pricedCardCount: 5 });
    const limitedOnly = dot(NOW - DAY, 10_000, { rarity: "limited", cardCount: 5 });
    expect(dropPartialCombinedDots([...full, limitedOnly, partial])).toEqual([...full, limitedOnly]);
    // All rare cards sold: the combined dot counts only the cards that are left, so it stays.
    const sold = dot(NOW - DAY, 10_000, { cardCount: 5, pricedCardCount: 5 });
    expect(dropPartialCombinedDots([...full, limitedOnly, sold])).toHaveLength(5);
  });

  it("shows no price change when one dot was saved before it was tracked", () => {
    const list = [dot(NOW - 3 * DAY, 6000), dot(NOW - DAY, 26_000, { pricedCardCount: 35 })];
    expect(describePortfolioChange(allPoints(list))).toMatchObject({
      totalCents: 20_000,
      priceCents: null,
      pricePct: null,
      pricedCountDiff: 25,
    });
  });

  it("keeps managers apart and keeps a year of daily dots for five charts", () => {
    let list = upsertPortfolioSnapshot([], dot(NOW, 300, { username: "me" }));
    list = upsertPortfolioSnapshot(list, dot(NOW, 5000, { username: "friend" }));
    expect(list).toHaveLength(2);

    let year: PortfolioSnapshot[] = [];
    for (let d = 365; d >= 0; d -= 1) {
      for (const rarity of ["limited", "rare", "super_rare", "unique", "all"] as const) {
        year = upsertPortfolioSnapshot(year, dot(NOW - d * DAY, 100, { rarity }));
      }
    }
    expect(allPoints(year)).toHaveLength(366);
  });

  it("returns no points for an empty range, plus the last saved one", () => {
    const list = [dot(NOW - 60 * DAY, 1000), dot(NOW - 40 * DAY, 1500)];
    const series = summarizePortfolioSeries(list, "all", "EUR", "24h", NOW);
    expect(series.points).toEqual([]);
    expect(series.lastPoint?.totalFloorCents).toBe(1500);
  });
});

describe("chart shape", () => {
  const at = (days: number[]) => days.map((d) => ({ timestampMs: NOW + d * DAY }));
  const parts = (days: number[]) => splitChartSegmentsByGap(at(days), resolveChartGapMs(at(days)));

  it("draws solid lines for daily, weekly and monthly visitors", () => {
    expect(parts(Array.from({ length: 180 }, (_, i) => i))).toHaveLength(1);
    expect(parts([0, 7, 14, 21, 28])).toHaveLength(1);
    expect(parts([0, 30, 61, 91, 122, 150])).toHaveLength(1);
  });

  it("marks a real hole", () => {
    expect(parts([0, 1, 2, 3, 20, 21, 22, 23])).toHaveLength(2);
  });

  it("does not blow up a 2% move to the full height", () => {
    const { min, max } = resolveChartScale([50_000, 51_000]);
    expect(1000 / (max - min)).toBeLessThan(0.2);
    expect(resolveChartScale([0, 0]).max).toBeGreaterThan(0);
  });
});

describe("profit", () => {
  const record = (cardSlug: string, extra: Partial<CardOwnershipRecord>): CardOwnershipRecord => ({
    cardSlug,
    playerSlug: cardSlug,
    playerName: cardSlug,
    teamSlug: null,
    rarity: "limited",
    seasonYear: 2026,
    acquiredAtMs: NOW - 100 * DAY,
    acquiredPriceCents: null,
    acquisitionType: "unknown",
    currentFloorCents: null,
    currency: "EUR",
    ...extra,
  });

  it("splits the total into bought, free and unknown cards that add up", () => {
    const cards = [card("bought", 900), card("free", 1200), card("swap", 300), card("new", 50), card("noask", null)];
    const holdings = buildHoldings(
      cards,
      [
        record("bought", { acquiredPriceCents: 1000, acquisitionType: "auction" }),
        record("free", { acquisitionType: "craft" }),
        record("swap", { acquisitionType: "trade" }),
        record("noask", { acquiredPriceCents: 700, acquisitionType: "instant_buy" }),
        record("sold", { acquiredPriceCents: 99_999, acquisitionType: "instant_buy" }),
      ],
      "EUR",
    );
    const pnl = computePortfolioPnl(holdings);
    expect(pnl.pairedCostBasisCents).toBe(1000);
    expect(pnl.pairedCurrentValueCents).toBe(900);
    expect(pnl.unrealizedPnlCents).toBe(-100);
    expect(pnl.totalCostBasisCents).toBe(1700);
    expect(pnl.freeCards).toEqual({ count: 1, valueCents: 1200 });
    expect(pnl.unknownCostCards).toEqual({ count: 2, valueCents: 350 });
    expect(
      pnl.pairedCurrentValueCents + pnl.freeCards.valueCents + pnl.unknownCostCards.valueCents,
    ).toBe(pnl.totalCurrentValueCents);
    expect(pnl.allHighlights.find((h) => h.cardSlug === "swap")?.acquiredPriceCents).toBeNull();
  });

  it("asks Sorare again only for cards that need it", () => {
    expect(needsOwnershipCheck(undefined, undefined)).toBe(true);
    // Saved after a failed request, or with a type an older version did not know.
    expect(needsOwnershipCheck(record("a", {}), undefined)).toBe(true);
    // Sorare answered and has no history for it.
    expect(needsOwnershipCheck(record("a", { historyCheckedAtMs: NOW }), undefined)).toBe(false);
    const bought = record("a", { acquisitionType: "auction", acquiredPriceCents: 100 });
    expect(needsOwnershipCheck(bought, NOW - 100 * DAY)).toBe(false);
    // Sold and bought back later.
    expect(needsOwnershipCheck(bought, NOW)).toBe(true);
    expect(needsOwnershipCheck({ ...bought, historyCheckedAtMs: NOW + 1 }, NOW)).toBe(false);
  });
});
