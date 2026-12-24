import { describe, expect, it } from "vitest";
import {
  CARD_TAG_VALUES,
  MAX_TAGS_PER_USER,
  countCardTags,
  filterCardsByTag,
  isValidCardTag,
  normalizeCloudWorkerUrl,
  normalizeSavedRosters,
  sanitizeCardTagsMap,
  setCardTagInMap,
} from "./cardTagsMath";
import {
  bucketChartPoints,
  buildHistoricalCostTimeline,
  buildPortfolioHoldingsCsv,
  computeAccountActivityStats,
  computeInitialChartViewport,
  computePortfolioHealth,
  computePortfolioPnl,
  computeRarityBreakdown,
  convertCardPriceCents,
  convertCurrencyCents,
  DEFAULT_EUR_TO_USD,
  DEFAULT_MAX_VISIBLE_DOTS,
  filterPriceHistoryByRange,
  formatHoverDateLabel,
  formatTimeAxisTick,
  resolvePortfolioBucket,
  selectSpacedAxisTicks,
  summarizePortfolioSeries,
  toUtcDateKey,
  toUtcHourKey,
  upsertPortfolioSnapshot,
} from "./portfolioMath";
import { buildGameWeekRecapData, buildGameWeekRecapFilename } from "./recapShareMath";
import {
  compareVersions,
  isUpdateAvailable,
  parseSemver,
  shouldCheckForUpdate,
} from "./updateCheckerMath";
import { buildWrappedFilename, buildWrappedSummary } from "./wrappedMath";
import type {
  CardOwnershipRecord,
  GalleryCard,
  PlayerPricePoint,
  PortfolioSnapshot,
  ProProgressRecord,
} from "../shared/types";

function makeCard(overrides: Partial<GalleryCard> = {}): GalleryCard {
  return {
    slug: "lebron-james-2026-limited-1",
    playerSlug: "lebron-james",
    playerName: "LeBron James",
    teamName: "Los Angeles Lakers",
    teamSlug: "los-angeles-lakers",
    positions: ["basketball_forward"],
    rarity: "limited",
    seasonYear: 2026,
    inSeasonEligible: true,
    isFirstOwner: true,
    cardEditionName: "standard",
    pictureUrl: null,
    starCost: 4,
    grade: 10,
    l10: 42.5,
    l5: 45.0,
    sorareClassicProjected: 44.0,
    sorareDailyProjected: 44.0,
    powerMultiplier: 1.1,
    lowestAskCents: 2500,
    lowestAskCardSlug: null,
    auctionBidCents: null,
    sealed: false,
    ...overrides,
  };
}

describe("v2.7.5-exp18 updateCheckerMath", () => {
  it("parses and compares stable vs experimental prerelease versions accurately", () => {
    expect(parseSemver("v2.7.5-exp18")).toEqual({
      major: 2,
      minor: 7,
      patch: 5,
      prerelease: "exp18",
      prereleaseNum: 18,
    });
    expect(compareVersions("2.7.5", "2.7.5-exp18")).toBeGreaterThan(0);
    expect(compareVersions("2.7.5-exp19", "2.7.5-exp18")).toBeGreaterThan(0);
    expect(compareVersions("2.8.0", "2.7.5")).toBeGreaterThan(0);
    expect(compareVersions("2.7.4", "2.7.5-exp18")).toBeLessThan(0);
    expect(compareVersions("v2.7.5", "2.7.5")).toBe(0);
  });

  it("respects dismissed versions and handles invalid tags safely", () => {
    expect(isUpdateAvailable("2.7.5-exp18", "v2.7.5")).toBe(true);
    expect(isUpdateAvailable("2.7.5-exp18", "v2.7.5", "2.7.5")).toBe(false);
    expect(isUpdateAvailable("2.7.5-exp18", "v2.7.6", "2.7.5")).toBe(true);
    expect(isUpdateAvailable("2.7.5-exp18", "v2.7.4")).toBe(false);
    expect(isUpdateAvailable("2.7.5-exp18", null)).toBe(false);
    expect(isUpdateAvailable("2.7.5-exp18", "not-a-semver")).toBe(false);
  });

  it("checks daily update interval properly", () => {
    const now = 1_760_000_000_000;
    expect(shouldCheckForUpdate(null, now)).toBe(true);
    expect(shouldCheckForUpdate(now - 23 * 3600_000, now)).toBe(false);
    expect(shouldCheckForUpdate(now - 25 * 3600_000, now)).toBe(true);
  });
});

describe("v2.7.5-exp18 recapShareMath", () => {
  it("builds Game Week recap data from local Pro history and pulse", () => {
    const history: ProProgressRecord[] = [
      {
        lineupId: "l1",
        fixtureSlug: "nba-21-23-nov-2026",
        leaderboardSlug: "nba-21-23-nov-2026-nba_limited_in_season_champion",
        leaderboardName: "Limited Champion",
        rank: 42,
        score: 268.4,
        totalEntries: 2000,
        paidPlaces: 1000,
        cashPlaces: 100,
        updatedAt: 1000,
      },
      {
        lineupId: "l2",
        fixtureSlug: "nba-21-23-nov-2026",
        leaderboardSlug: "nba-21-23-nov-2026-nba_limited_in_season_contender",
        leaderboardName: "Limited Contender",
        rank: 1500,
        score: 180.1,
        totalEntries: 2000,
        paidPlaces: 1000,
        cashPlaces: 100,
        updatedAt: 1000,
      },
    ];
    const recap = buildGameWeekRecapData({
      username: "pjampjam",
      weekSummary: {
        fixtureSlug: "nba-21-23-nov-2026",
        lineups: 2,
        rewarded: 1,
        cash: 1,
        bestTopPct: 2.1,
        totalScore: 448.5,
        isFinal: true,
      },
      historyRecords: history,
      pulse: {
        gameWeeks: 4,
        totalLineups: 8,
        rewardedLineups: 5,
        cashLineups: 2,
        rewardHitRatePct: 63,
        cashHitRatePct: 25,
        bestTopPct: 2.1,
        currentRewardStreak: 3,
      },
    });
    expect(recap).not.toBeNull();
    expect(recap?.totalPoints).toBe(448.5);
    expect(recap?.rewardedCount).toBe(1);
    expect(recap?.cashCount).toBe(1);
    expect(recap?.currentRewardStreak).toBe(3);
    expect(recap?.bestLineup?.leaderboardName).toBe("Limited Champion");
    expect(buildGameWeekRecapFilename("nba-21-23-nov-2026", "@pjampjam")).toBe(
      "sorare-gw-recap-pjampjam-nba-21-23-nov-2026.png",
    );
  });

  it("returns null when neither group nor weekSummary is available", () => {
    expect(buildGameWeekRecapData({ username: "pjampjam" })).toBeNull();
  });
});

describe("v2.7.5-exp18 portfolioMath", () => {
  it("deduplicates daily snapshots by date + rarity + currency and computes range delta", () => {
    const day1 = Date.UTC(2026, 10, 15, 12, 0, 0);
    const day2 = Date.UTC(2026, 10, 20, 12, 0, 0);
    let list: PortfolioSnapshot[] = [];
    list = upsertPortfolioSnapshot(list, {
      date: toUtcDateKey(day1),
      totalFloorCents: 10_000,
      cardCount: 10,
      pricedCardCount: 10,
      rarity: "limited",
      currency: "EUR",
      capturedAtMs: day1,
    });
    // Updating same day replaces instead of duplicating
    list = upsertPortfolioSnapshot(list, {
      date: toUtcDateKey(day1),
      totalFloorCents: 11_000,
      cardCount: 10,
      pricedCardCount: 10,
      rarity: "limited",
      currency: "EUR",
      capturedAtMs: day1 + 3600_000,
    });
    list = upsertPortfolioSnapshot(list, {
      date: toUtcDateKey(day2),
      totalFloorCents: 13_200,
      cardCount: 11,
      pricedCardCount: 11,
      rarity: "limited",
      currency: "EUR",
      capturedAtMs: day2,
    });

    expect(list).toHaveLength(2);
    const series = summarizePortfolioSeries(list, "limited", "EUR", "week", day2 + 1000);
    expect(series.deltaCents).toBe(2200);
    expect(series.deltaPct).toBe(20);
  });

  it("computes portfolio P&L, biggest spend, best auction, best trade, and excludeCurrentSeason", () => {
    const records: CardOwnershipRecord[] = [
      {
        cardSlug: "c1",
        playerSlug: "p1",
        playerName: "Nikola Jokic",
        teamSlug: "denver-nuggets",
        rarity: "limited",
        seasonYear: 2026,
        acquiredAtMs: 1000,
        acquiredPriceCents: 8000,
        acquisitionType: "instant_buy",
        currentFloorCents: 9000,
        currency: "EUR",
      },
      {
        cardSlug: "c2",
        playerSlug: "p2",
        playerName: "Jalen Williams",
        teamSlug: "oklahoma-city-thunder",
        rarity: "limited",
        seasonYear: 2025,
        acquiredAtMs: 1000,
        acquiredPriceCents: 1500,
        acquisitionType: "auction",
        currentFloorCents: 3500,
        currency: "EUR",
      },
      {
        cardSlug: "c3",
        playerSlug: "p3",
        playerName: "Derrick White",
        teamSlug: "boston-celtics",
        rarity: "limited",
        seasonYear: 2025,
        acquiredAtMs: 1000,
        acquiredPriceCents: 1200,
        acquisitionType: "trade",
        currentFloorCents: 2200,
        currency: "EUR",
      },
    ];

    const all = computePortfolioPnl(records, { activeSeasonYear: 2026 });
    expect(all.includedCards).toBe(3);
    expect(all.pairedCards).toBe(3);
    expect(all.totalCostBasisCents).toBe(10700);
    expect(all.totalCurrentValueCents).toBe(14700);
    expect(all.unrealizedPnlCents).toBe(4000);
    expect(all.biggestSpend?.playerName).toBe("Nikola Jokic");
    expect(all.bestAuctionWon?.playerName).toBe("Jalen Williams");
    expect(all.bestTrade?.playerName).toBe("Derrick White");

    const priorOnly = computePortfolioPnl(records, {
      excludeCurrentSeason: true,
      activeSeasonYear: 2026,
    });
    expect(priorOnly.includedCards).toBe(2);
    expect(priorOnly.pairedCards).toBe(2);
    expect(priorOnly.excludedCurrentSeasonCards).toBe(1);
    expect(priorOnly.biggestSpend?.playerName).toBe("Jalen Williams");
  });

  it("does not fabricate fake P&L from unpaired cards missing cost basis or floor price", () => {
    const records: CardOwnershipRecord[] = [
      {
        cardSlug: "unpriced-paid",
        playerSlug: "p1",
        playerName: "Paid Unpriced",
        teamSlug: "boston-celtics",
        rarity: "limited",
        seasonYear: 2025,
        acquiredAtMs: 1000,
        acquiredPriceCents: 10000,
        acquisitionType: "instant_buy",
        currentFloorCents: null,
        currency: "EUR",
      },
      {
        cardSlug: "priced-unknown-cost",
        playerSlug: "p2",
        playerName: "Priced Unknown Cost",
        teamSlug: "boston-celtics",
        rarity: "limited",
        seasonYear: 2025,
        acquiredAtMs: 1000,
        acquiredPriceCents: null,
        acquisitionType: "unknown",
        currentFloorCents: 5000,
        currency: "EUR",
      },
      {
        cardSlug: "paired-card",
        playerSlug: "p3",
        playerName: "Paired Card",
        teamSlug: "boston-celtics",
        rarity: "limited",
        seasonYear: 2025,
        acquiredAtMs: 1000,
        acquiredPriceCents: 2000,
        acquisitionType: "auction",
        currentFloorCents: 3000,
        currency: "EUR",
      },
    ];
    const summary = computePortfolioPnl(records, { activeSeasonYear: 2026 });
    expect(summary.includedCards).toBe(3);
    expect(summary.pairedCards).toBe(1);
    expect(summary.totalCostBasisCents).toBe(12000);
    expect(summary.totalCurrentValueCents).toBe(8000);
    // Only the paired card (+1000 on 2000 cost = +50%) counts toward unrealized P&L
    expect(summary.unrealizedPnlCents).toBe(1000);
    expect(summary.unrealizedPnlPct).toBe(50);

    // When zero cards are paired, P&L is 0 and pct is null
    const unpairedOnly = computePortfolioPnl(records.slice(0, 2), { activeSeasonYear: 2026 });
    expect(unpairedOnly.pairedCards).toBe(0);
    expect(unpairedOnly.unrealizedPnlCents).toBe(0);
    expect(unpairedOnly.unrealizedPnlPct).toBeNull();
  });

  it("filters player price history cleanly across Day / Week / Month ranges", () => {
    const now = Date.UTC(2026, 10, 23, 12, 0, 0);
    const pts: PlayerPricePoint[] = [
      { date: "2026-09-01", timestampMs: now - 80 * 86400_000, priceCents: 1000, currency: "EUR" },
      { date: "2026-11-15", timestampMs: now - 8 * 86400_000, priceCents: 1200, currency: "EUR" },
      { date: "2026-11-22", timestampMs: now - 1 * 86400_000, priceCents: 1500, currency: "EUR" },
      { date: "2026-11-23", timestampMs: now - 2 * 3600_000, priceCents: 1600, currency: "EUR" },
    ];
    expect(filterPriceHistoryByRange(pts, "day", now)).toHaveLength(2);
    expect(filterPriceHistoryByRange(pts, "week", now)).toHaveLength(3);
    expect(filterPriceHistoryByRange(pts, "month", now)).toHaveLength(4);
    expect(filterPriceHistoryByRange([], "month", now)).toEqual([]);
  });

  it("aggregates all-rarity series, rarity allocation breakdown, historical timeline & realized P&L fields", () => {
    const day1 = Date.UTC(2025, 10, 1, 12, 0, 0);
    const day2 = Date.UTC(2026, 10, 20, 12, 0, 0);
    const snaps: PortfolioSnapshot[] = [
      {
        date: toUtcDateKey(day1),
        totalFloorCents: 10_000,
        cardCount: 10,
        pricedCardCount: 10,
        rarity: "limited",
        currency: "EUR",
        capturedAtMs: day1,
      },
      {
        date: toUtcDateKey(day1),
        totalFloorCents: 25_000,
        cardCount: 2,
        pricedCardCount: 2,
        rarity: "rare",
        currency: "EUR",
        capturedAtMs: day1,
      },
      {
        date: toUtcDateKey(day2),
        totalFloorCents: 15_000,
        cardCount: 11,
        pricedCardCount: 11,
        rarity: "limited",
        currency: "EUR",
        capturedAtMs: day2,
      },
      {
        date: toUtcDateKey(day2),
        totalFloorCents: 30_000,
        cardCount: 2,
        pricedCardCount: 2,
        rarity: "rare",
        currency: "EUR",
        capturedAtMs: day2,
      },
    ];
    const allSeries = summarizePortfolioSeries(snaps, "all", "EUR", "all", day2 + 1000);
    expect(allSeries.points).toHaveLength(2);
    expect(allSeries.startValueCents).toBe(35_000);
    expect(allSeries.latestValueCents).toBe(45_000);
    expect(allSeries.deltaCents).toBe(10_000);

    const breakdown = computeRarityBreakdown([
      makeCard({ slug: "l1", rarity: "limited", lowestAskCents: 3000 }),
      makeCard({ slug: "r1", rarity: "rare", lowestAskCents: 7000 }),
      makeCard({ slug: "c1", rarity: "common", lowestAskCents: null }),
    ]);
    expect(breakdown.totalProCards).toBe(2);
    expect(breakdown.totalProFloorCents).toBe(10_000);
    expect(breakdown.activeRarityCount).toBe(2);
    expect(breakdown.items.find((i) => i.rarity === "rare")?.sharePct).toBe(70);

    const records: CardOwnershipRecord[] = [
      {
        cardSlug: "gainer-1",
        playerSlug: "p1",
        playerName: "Tyrese Maxey",
        teamSlug: "philadelphia-76ers",
        rarity: "limited",
        seasonYear: 2025,
        acquiredAtMs: day1,
        acquiredPriceCents: 2000,
        acquisitionType: "auction",
        currentFloorCents: 4500,
        currency: "EUR",
      },
      {
        cardSlug: "drop-1",
        playerSlug: "p2",
        playerName: "Paul George",
        teamSlug: "philadelphia-76ers",
        rarity: "rare",
        seasonYear: 2025,
        acquiredAtMs: day1 + 86400_000,
        acquiredPriceCents: 8000,
        acquisitionType: "instant_buy",
        currentFloorCents: 5000,
        currency: "EUR",
      },
      {
        cardSlug: "reward-1",
        playerSlug: "p3",
        playerName: "Bench Reward",
        teamSlug: "boston-celtics",
        rarity: "limited",
        seasonYear: 2026,
        acquiredAtMs: day2 - 86400_000,
        acquiredPriceCents: 0,
        acquisitionType: "reward",
        currentFloorCents: 400,
        currency: "EUR",
      },
    ];
    const pnl = computePortfolioPnl(records, {
      activeSeasonYear: 2026,
      sales: [
        {
          id: "s1",
          cardSlug: "sold-1",
          playerName: "Jalen Brunson",
          rarity: "limited",
          priceCents: 3200,
          currency: "EUR",
          soldAtMs: day2 - 1000,
        },
      ],
    });
    expect(pnl.topGainers[0].playerName).toBe("Tyrese Maxey");
    expect(pnl.topLosers[0].playerName).toBe("Paul George");
    expect(pnl.topLoser?.pnlCents).toBe(-3000);
    expect(pnl.unpricedCostCount).toBe(1);
    expect(pnl.realizedSalesCount).toBe(1);
    expect(pnl.realizedRevenueCents).toBe(3200);
    expect(pnl.acquisitionMix.auction.count).toBe(1);

    const timeline = buildHistoricalCostTimeline(
      records,
      [],
      9900,
      Date.UTC(2022, 0, 26),
      day2,
    );
    expect(timeline[0].label).toContain("Joined Sorare");
    expect(timeline[timeline.length - 1].liveAnchorCents).toBe(9900);
  });

  it("retains 72h hourly dots, compacts older days, buckets by 1H/1D/1W/1M/1Y, computes health & CSV", () => {
    const now = Date.UTC(2026, 10, 24, 18, 0, 0);
    const oldDay = now - 5 * 24 * 3600_000;
    const h1 = now - 3 * 3600_000;
    const h2 = now - 1 * 3600_000;

    let snaps: PortfolioSnapshot[] = [];
    // Old intraday dots (>72h before latest) should compact to 1 closing daily dot
    snaps = upsertPortfolioSnapshot(snaps, {
      date: toUtcDateKey(oldDay),
      bucketKey: toUtcHourKey(oldDay),
      totalFloorCents: 10_000,
      cardCount: 5,
      pricedCardCount: 5,
      rarity: "all",
      currency: "EUR",
      capturedAtMs: oldDay,
    });
    snaps = upsertPortfolioSnapshot(snaps, {
      date: toUtcDateKey(oldDay + 2 * 3600_000),
      bucketKey: toUtcHourKey(oldDay + 2 * 3600_000),
      totalFloorCents: 10_500,
      cardCount: 5,
      pricedCardCount: 5,
      rarity: "all",
      currency: "EUR",
      capturedAtMs: oldDay + 2 * 3600_000,
    });
    // Recent <72h hourly dots keep distinct bucketKey entries
    snaps = upsertPortfolioSnapshot(snaps, {
      date: toUtcDateKey(h1),
      bucketKey: toUtcHourKey(h1),
      totalFloorCents: 12_000,
      cardCount: 5,
      pricedCardCount: 5,
      rarity: "all",
      currency: "EUR",
      capturedAtMs: h1,
    });
    snaps = upsertPortfolioSnapshot(snaps, {
      date: toUtcDateKey(h2),
      bucketKey: toUtcHourKey(h2),
      totalFloorCents: 11_400,
      cardCount: 5,
      pricedCardCount: 5,
      rarity: "all",
      currency: "EUR",
      capturedAtMs: h2,
    });
    expect(snaps).toHaveLength(3);

    const day24h = summarizePortfolioSeries(snaps, "all", "EUR", "24h", now);
    expect(day24h.points).toHaveLength(2);
    expect(day24h.highValueCents).toBe(12_000);
    expect(day24h.lowValueCents).toBe(11_400);
    expect(day24h.drawdownFromHighPct).toBe(-5);

    expect(resolvePortfolioBucket("24h", "auto")).toBe("hour");
    expect(resolvePortfolioBucket("week", "auto")).toBe("day");
    expect(resolvePortfolioBucket("month", "auto")).toBe("week");
    expect(resolvePortfolioBucket("year", "auto")).toBe("month");
    expect(resolvePortfolioBucket("all", "auto", 900 * 86400_000)).toBe("year");

    const rawPts = [
      { timestampMs: Date.UTC(2025, 0, 10, 12), valueCents: 1000 },
      { timestampMs: Date.UTC(2025, 0, 10, 18), valueCents: 1100 },
      { timestampMs: Date.UTC(2025, 1, 5, 12), valueCents: 1400 },
      { timestampMs: Date.UTC(2026, 2, 1, 12), valueCents: 2000 },
    ];
    expect(bucketChartPoints(rawPts, "day")).toHaveLength(3);
    expect(bucketChartPoints(rawPts, "month")).toHaveLength(3);
    expect(bucketChartPoints(rawPts, "year")).toHaveLength(2);

    const health = computePortfolioHealth(
      [
        makeCard({ slug: "a", lowestAskCents: 6000, sealed: true }),
        makeCard({ slug: "b", lowestAskCents: 2000, openedLineupIds: ["L1"], seasonGamesPlayed: 0 }),
        makeCard({ slug: "c", lowestAskCents: 1000 }),
        makeCard({ slug: "d", lowestAskCents: 1000 }),
      ],
      5,
    );
    expect(health.totalFloorCents).toBe(10_000);
    expect(health.netLiquidationCents).toBe(9_500);
    expect(health.vaultCount).toBe(1);
    expect(health.inLineupCount).toBe(1);
    expect(health.stagnantCount).toBe(1);
    expect(health.liquidCount).toBe(2);
    expect(health.top3ConcentrationPct).toBe(90);

    const csv = buildPortfolioHoldingsCsv(
      [
        {
          cardSlug: "c1",
          playerSlug: "p1",
          playerName: 'O\'Neal, Shaquille',
          teamSlug: "lal",
          rarity: "limited",
          seasonYear: 2025,
          acquiredAtMs: Date.UTC(2025, 10, 1),
          acquiredPriceCents: 1000,
          acquisitionType: "auction",
          currentFloorCents: 2000,
          currency: "USD",
        },
      ],
      "USD",
    );
    expect(csv).toContain("cardSlug,playerName,rarity");
    expect(csv).toContain('"O\'Neal, Shaquille",limited,2025,2025-11-01,auction,10.00,20.00,19.00,10.00,100.0,USD');
  });

  it("converts USD/EUR cents accurately and keeps portfolio chart intact when toggling currency", () => {
    expect(convertCurrencyCents(10_000, "EUR", "EUR")).toBe(10_000);
    expect(convertCurrencyCents(10_000, "EUR", "USD")).toBe(Math.round(10_000 * DEFAULT_EUR_TO_USD));
    expect(convertCurrencyCents(10_800, "USD", "EUR")).toBe(10_000);
    expect(convertCurrencyCents(10_000, "EUR", "USD", 1.12)).toBe(11_200);
    expect(convertCardPriceCents(null, "EUR", "USD")).toBeNull();

    const t1 = Date.UTC(2026, 10, 20, 12, 0);
    const t2 = Date.UTC(2026, 10, 21, 12, 0);
    const mixedSnapshots: PortfolioSnapshot[] = [
      {
        date: toUtcDateKey(t1),
        totalFloorCents: 10_000,
        cardCount: 4,
        pricedCardCount: 4,
        rarity: "limited",
        currency: "EUR",
        capturedAtMs: t1,
      },
      // Slot 2 has both EUR and native USD saved -> native USD must win when viewing USD
      {
        date: toUtcDateKey(t2),
        totalFloorCents: 12_000,
        cardCount: 4,
        pricedCardCount: 4,
        rarity: "limited",
        currency: "EUR",
        capturedAtMs: t2,
      },
      {
        date: toUtcDateKey(t2),
        totalFloorCents: 13_100,
        cardCount: 4,
        pricedCardCount: 4,
        rarity: "limited",
        currency: "USD",
        capturedAtMs: t2,
      },
    ];

    const usdSeries = summarizePortfolioSeries(mixedSnapshots, "limited", "USD", "week", t2, 1.1);
    expect(usdSeries.points).toHaveLength(2);
    expect(usdSeries.points[0].totalFloorCents).toBe(11_000); // 10_000 EUR converted at 1.10
    expect(usdSeries.points[1].totalFloorCents).toBe(13_100); // native USD preferred over converted 12_000 EUR
  });

  it("computes capped initial viewports, unambiguous axis ticks, and account activity stats", () => {
    expect(computeInitialChartViewport(10, "hour")).toEqual({ startIdx: 0, endIdx: 9 });
    expect(computeInitialChartViewport(80, "hour")).toEqual({
      startIdx: 80 - DEFAULT_MAX_VISIBLE_DOTS.hour,
      endIdx: 79,
    });
    expect(computeInitialChartViewport(90, "day")).toEqual({
      startIdx: 90 - DEFAULT_MAX_VISIBLE_DOTS.day,
      endIdx: 89,
    });

    const ts = Date.UTC(2026, 10, 24, 20, 0);
    expect(formatTimeAxisTick(ts, "hour", 12 * 3600_000)).toBe("20:00");
    expect(formatTimeAxisTick(ts, "hour", 72 * 3600_000)).toBe("Nov 24 20h");
    expect(formatTimeAxisTick(ts, "day", 400 * 86400_000)).toBe("Nov 24 '26");
    expect(formatHoverDateLabel(ts, "hour")).toContain("Nov 24, 2026");

    const spaced = selectSpacedAxisTicks(
      [
        { x: 52, timestampMs: ts },
        { x: 75, timestampMs: ts + 3600_000 },
        { x: 130, timestampMs: ts + 2 * 3600_000 },
        { x: 250, timestampMs: ts + 3 * 3600_000 },
      ],
      "hour",
      12 * 3600_000,
      62,
    );
    expect(spaced.map((t) => t.x)).toEqual([52, 130, 250]);

    const activity = computeAccountActivityStats([
      {
        id: "d1",
        kind: "auction_win",
        cardSlug: "c1",
        playerName: "Player 1",
        rarity: "limited",
        cardCount: 1,
        priceCents: 1500,
        currency: "EUR",
        occurredAtMs: ts - 10_000,
      },
      {
        id: "d2",
        kind: "primary_buy",
        cardSlug: "c2",
        playerName: "Player 2",
        rarity: "limited",
        cardCount: 1,
        priceCents: 2000,
        currency: "EUR",
        occurredAtMs: ts - 5_000,
      },
      {
        id: "d3",
        kind: "sale",
        cardSlug: "c3",
        playerName: "Player 3",
        rarity: "limited",
        cardCount: 1,
        priceCents: 4200,
        currency: "EUR",
        occurredAtMs: ts - 2_000,
      },
      {
        id: "d4",
        kind: "trade",
        cardSlug: "c4",
        playerName: "Player 4",
        rarity: "limited",
        cardCount: 2,
        priceCents: 0,
        currency: "EUR",
        occurredAtMs: ts - 1_000,
      },
    ]);
    expect(activity).toEqual({
      totalBoughtCents: 3500,
      boughtCount: 2,
      auctionWonCents: 1500,
      auctionWonCount: 1,
      totalSoldCents: 4200,
      soldCount: 1,
      tradeCount: 1,
      netMarketFlowCents: 700,
    });
  });
});

describe("v2.7.5-exp18 wrappedMath", () => {
  it("builds multi-slide Wrapped summary with MVP, favorite team, essence, and auction steal", () => {
    const cards = [
      makeCard({ slug: "c1", playerName: "Luka Doncic", l10: 55.2, teamSlug: "los-angeles-lakers" }),
      makeCard({ slug: "c2", playerName: "Austin Reaves", l10: 33.1, teamSlug: "los-angeles-lakers" }),
      makeCard({ slug: "c3", playerName: "Cade Cunningham", l10: 41.0, teamSlug: "detroit-pistons" }),
    ];
    const history: ProProgressRecord[] = [
      {
        lineupId: "1",
        fixtureSlug: "nba-gw1",
        leaderboardSlug: "nba-gw1-nba_limited_champion",
        leaderboardName: "Limited Champion",
        rank: 10,
        score: 295.4,
        totalEntries: 1000,
        paidPlaces: 500,
        cashPlaces: 50,
        updatedAt: 2000,
      },
      {
        lineupId: "2",
        fixtureSlug: "nba-gw2",
        leaderboardSlug: "nba-gw2-nba_limited_champion",
        leaderboardName: "Limited Champion",
        rank: 20,
        score: 260.0,
        totalEntries: 1000,
        paidPlaces: 500,
        cashPlaces: 50,
        updatedAt: 3000,
      },
    ];
    const wrapped = buildWrappedSummary({
      mode: "year_end",
      username: "pjampjam",
      progressHistory: history,
      galleryCards: cards,
      essenceByRarity: { limited: 800, rare: 200, super_rare: 0, unique: 0 },
      commonEssence: 500,
    });

    expect(wrapped.slides.length).toBeGreaterThanOrEqual(8);
    expect(wrapped.slides.map((s) => s.id)).toEqual(
      expect.arrayContaining(["overview", "peak", "activity", "xp_vault", "market", "mvp", "common_set", "summary"]),
    );
    expect(wrapped.totalGameWeeks).toBe(2);
    expect(wrapped.bestScore).toBe(295.4);
    expect(wrapped.longestRewardStreak).toBe(2);
    expect(wrapped.mvpCardName).toBe("Luka Doncic");
    expect(wrapped.favoriteTeamName).toBe("Los Angeles Lakers");
    expect(wrapped.favoriteTeamCount).toBe(2);
    expect(wrapped.totalEssence).toBe(1500);
    expect(wrapped.currency).toBe("EUR");
    expect(buildWrappedFilename("playoffs", "pjampjam")).toBe("sorare-wrapped-playoffs-pjampjam.png");

    const usdWrapped = buildWrappedSummary({
      mode: "regular_season",
      username: "pjampjam",
      progressHistory: history,
      galleryCards: cards,
      currency: "USD",
      ownershipRecords: [
        {
          cardSlug: "c1",
          playerSlug: "luka-doncic",
          playerName: "Luka Doncic",
          teamSlug: "los-angeles-lakers",
          rarity: "limited",
          seasonYear: 2026,
          acquiredAtMs: 1000,
          acquiredPriceCents: 1500,
          acquisitionType: "auction",
          currentFloorCents: 2500,
          currency: "USD",
        },
      ],
    });
    expect(usdWrapped.currency).toBe("USD");
    expect(usdWrapped.bestAuctionStealLabel).toContain("+$10.00");
    expect(usdWrapped.slides.find((s) => s.id === "market")?.subtext).toContain("$75.00");
  });
});

describe("v2.7.5-exp18 cardTagsMath", () => {
  it("enforces strict enum tags, slug validation, and 500-tag anti-bloat cap", () => {
    expect(CARD_TAG_VALUES).toEqual(["keep", "sell", "core", "trade"]);
    expect(isValidCardTag("core")).toBe(true);
    expect(isValidCardTag("custom_spam")).toBe(false);

    const raw: Record<string, unknown> = {
      "Valid-Card-1": "keep",
      "valid-card-1": "core",
      "valid-card-2": "trade",
      limited: "keep",
      rare: "sell",
      "bad-tag-card": "delete_me",
      "bad slug with spaces": "keep",
    };
    const clean = sanitizeCardTagsMap(raw);
    expect(clean).toEqual({ "valid-card-1": "core", "valid-card-2": "trade" });
    expect(setCardTagInMap(clean, "limited", "keep")).toEqual(clean);
    expect(countCardTags(clean)).toEqual({ keep: 0, sell: 0, core: 1, trade: 1 });

    // 500-tag cap
    const bloated: Record<string, string> = {};
    for (let i = 0; i < MAX_TAGS_PER_USER + 25; i++) {
      bloated[`card-${i}`] = "keep";
    }
    const capped = sanitizeCardTagsMap(bloated);
    expect(Object.keys(capped)).toHaveLength(MAX_TAGS_PER_USER);

    const toggledOff = setCardTagInMap(clean, "valid-card-1", null);
    expect(toggledOff["valid-card-1"]).toBeUndefined();

    const cards = [makeCard({ slug: "valid-card-1" }), makeCard({ slug: "valid-card-2" })];
    expect(filterCardsByTag(cards, clean, "trade")).toHaveLength(1);
  });

  it("normalizes saved rosters and validates HTTPS Cloudflare Worker URLs", () => {
    const rosters = normalizeSavedRosters([
      {
        id: "r1",
        name: "Core 16 Star",
        formatLabel: "Champion 16★",
        cardSlugs: ["c1", "c2", "c3", "c4", "c5", "c6_extra"],
        playerNames: ["A", "B", "C", "D", "E", "F"],
        projectedTotal: 245.67,
        createdAtMs: 1234,
      },
      { invalid: true },
    ]);
    expect(rosters).toHaveLength(1);
    expect(rosters[0].cardSlugs).toHaveLength(5);
    expect(rosters[0].projectedTotal).toBe(245.7);

    expect(normalizeCloudWorkerUrl("https://tags.example.workers.dev/")).toBe(
      "https://tags.example.workers.dev",
    );
    expect(normalizeCloudWorkerUrl("http://evil.com")).toBeNull();
    expect(normalizeCloudWorkerUrl("http://localhost:8787/")).toBe("http://localhost:8787");
  });
});
