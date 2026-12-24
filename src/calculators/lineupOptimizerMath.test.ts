import { describe, expect, it } from "vitest";
import {
  analyzeFocusStrength,
  annotateSeasonActivity,
  buildBudgetLineups,
  buildSuggestedLineupFromCurrentEntry,
  compareCurrentVsOptimalLineups,
  computeStarCost,
  computeTeamOutUsageBoostMap,
  evaluateCardForLineup,
  evaluateStarTierShift,
  evaluateVaultVsSellRoi,
  explainOmittedLineupCards,
  findMutualCrossLineupSwaps,
  generateTopLineups,
  getFormatStarCap,
  getSorareNbaLobbyRarityRule,
  isCardRarityEligible,
  optimizeMultiCompetitionPortfolio,
  parseCustomProjections,
  recommendBestFormat,
  recommendLineupMarketBuys,
  recommendTwoCardComboSwaps,
  resolveEligibleLineupRarities,
  explainLineupSwaps,
  type EvaluatedLineupCard,
  resolveSyncedLineupCardSlugs,
} from "./lineupOptimizerMath";
import type {
  BargainListing,
  CurrentLineupEntry,
  GalleryCard,
  InjuryReportEntry,
  LeaderboardBenchmark,
  TeamSlateSchedule,
} from "../shared/types";

const TEST_TEAMS = [
  { slug: "charlotte-hornets", name: "Charlotte Hornets" },
  { slug: "boston-celtics", name: "Boston Celtics" },
  { slug: "denver-nuggets", name: "Denver Nuggets" },
  { slug: "new-york-knicks", name: "New York Knicks" },
  { slug: "oklahoma-city-thunder", name: "Oklahoma City Thunder" },
];

function makeCard(
  playerSlug: string,
  playerName: string,
  l10: number,
  proj: number,
  overrides: Partial<GalleryCard> = {},
): GalleryCard {
  let hash = 0;
  for (let i = 0; i < playerSlug.length; i += 1) {
    hash = (hash * 31 + playerSlug.charCodeAt(i)) >>> 0;
  }
  const team = TEST_TEAMS[hash % TEST_TEAMS.length];
  return {
    slug: `${playerSlug}-card`,
    rarity: "limited",
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 1,
    powerMultiplier: 1.06,
    teamName: team.name,
    teamSlug: team.slug,
    playerSlug,
    playerName,
    positions: ["basketball_guard"],
    l10,
    l5: l10 + 2,
    sorareClassicProjected: proj,
    sorareDailyProjected: null,
    starCost: computeStarCost(l10),
    ...overrides,
  };
}

describe("lineupOptimizerMath", () => {
  it("builds valid Champion 16-star lineups, excludes OUT players, and calculates odds", () => {
    const cards: GalleryCard[] = [
      makeCard("p1", "Star One", 50, 52), // 5.0 stars
      makeCard("p2", "Star Two", 44, 46), // 4.5 stars
      makeCard("p3", "Starter Three", 28, 30), // 3.0 stars
      makeCard("p4", "Role Four", 18, 22), // 2.0 stars
      makeCard("p5", "Value Five", 12, 16), // 1.5 stars -> total = 16.0 stars!
      makeCard("p6", "Injured Ace", 52, 55), // OUT via ESPN -> must be excluded
      makeCard("p7", "Bench Six", 14, 15), // 1.5 stars
    ];

    const injuries: Record<string, InjuryReportEntry> = {
      "injured ace": {
        playerName: "Injured Ace",
        normalizedName: "injured ace",
        teamName: "Charlotte Hornets",
        status: "OUT",
        rawStatus: "Out",
        comment: "Out for Tuesday",
      },
    };

    const { lineups } = generateTopLineups(cards, {
      format: "champion_16",
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: injuries,
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: true,
      minInSeasonCards: 0,
      disjointAcrossLineups: false,
      maxLineups: 2,
    });

    expect(lineups.length).toBeGreaterThanOrEqual(1);
    const best = lineups[0];
    expect(best.totalStars).toBeLessThanOrEqual(16);
    expect(best.slots).toHaveLength(5);
    expect(
      best.slots.some((s) => s.evaluated.card.playerSlug === "p6"),
    ).toBe(false);
    expect(best.odds.essencePct).toBeGreaterThan(0);
    expect(best.odds.essencePct).toBeGreaterThanOrEqual(best.odds.tier1Pct);
  });

  it("supports switching to external custom CSV projections and Daily 120 + MVP format", () => {
    const cards: GalleryCard[] = [
      makeCard("mvp", "Big MVP", 60, 40),
      makeCard("a", "Guard A", 35, 30),
      makeCard("b", "Guard B", 30, 30),
      makeCard("c", "Guard C", 25, 30),
      makeCard("d", "Guard D", 25, 30), // 4 non-MVP sum = 115 <= 120!
      makeCard("e", "Expensive E", 45, 30),
    ];

    const customCsv = "Big MVP, 72\nGuard A, 42";
    const parsed = parseCustomProjections(customCsv);
    expect(parsed.get("big mvp")).toBe(72);

    const { lineups } = generateTopLineups(cards, {
      format: "daily_120_mvp",
      rarityFilter: "ALL",
      projectionSource: "custom_csv",
      customProjectionsRaw: customCsv,
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: false,
      minInSeasonCards: 0,
      disjointAcrossLineups: true,
      maxLineups: 1,
    });

    expect(lineups).toHaveLength(1);
    expect(lineups[0].capUsed).toBeLessThanOrEqual(120);
    expect(lineups[0].slots[0].slotLabel).toBe("MVP");
    expect(lineups[0].slots[0].evaluated.card.playerSlug).toBe("mvp");
  });

  it("prioritizes Contender 11-star when user has few elite 4-star+ cards and suggests upgrades", () => {
    const budgetCards: GalleryCard[] = [
      makeCard("a", "Mid Ace", 28, 30), // 3.0★
      makeCard("b", "Solid Two", 22, 24), // 2.5★
      makeCard("c", "Solid Three", 18, 22), // 2.0★
      makeCard("d", "Role Four", 14, 19), // 1.5★
      makeCard("e", "Value Five", 12, 18), // 1.5★ -> sum 10.5★ <= 11★, proj ~125
      makeCard("f", "Upgrade Bench", 24, 28), // 2.5★
    ];

    const rec = recommendBestFormat(budgetCards, {
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: false,
      minInSeasonCards: 0,
      disjointAcrossLineups: false,
    });

    expect(rec.recommendedFormat).toBe("contender_11");
    expect(rec.eliteCardCount).toBe(0);

    const contenderCandidate = rec.candidates.find(
      (c) => c.format === "contender_11",
    );
    expect(contenderCandidate?.essencePct).toBeGreaterThan(50);

    const submitted: CurrentLineupEntry[] = [
      {
        id: "ln-1",
        name: "My Daily",
        leaderboardSlug: "nba-daily-120-limited",
        leaderboardName: "Limited Daily Pickup 120",
        draft: false,
        cardSlugs: ["a-card", "b-card", "c-card", "d-card", "e-card"],
        captainCardSlug: "e-card",
      },
      {
        id: "ln-2",
        name: "My Contender",
        leaderboardSlug: "nba-contender-limited",
        leaderboardName: "Limited Contender",
        draft: false,
        cardSlugs: ["a-card", "b-card", "c-card", "d-card", "e-card"],
        captainCardSlug: "e-card",
      },
    ];
    const cmps = compareCurrentVsOptimalLineups(submitted, budgetCards, {
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: false,
      minInSeasonCards: 0,
      disjointAcrossLineups: false,
    });

    expect(cmps).toHaveLength(2);
    expect(cmps[0].betterCaptainName).toBe("Mid Ace");
    expect(cmps[1].betterCaptainName).toBeNull();
  });

  it("uses Sorare's star limits, which lie every 5 points", () => {
    expect([14.9, 15, 20, 25, 30, 35, 40.2, 45.2, 50.2].map(computeStarCost)).toEqual([1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]);
    expect(computeStarCost(null)).toBe(1);
  });

  it("evaluates L10 star tier shifts for value locks and cap drops", () => {
    expect(evaluateStarTierShift(24, 28)).toEqual({
      currentStars: 2.0,
      projectedStars: 2.5,
      direction: "value_lock",
      label: "May rise to 2.5★",
    });

    const drop = evaluateStarTierShift(26, 20);
    expect(drop).toMatchObject({ direction: "cap_drop", currentStars: 2.5, projectedStars: 2, label: "May drop to 2★" });
    // Starts from the live rating, not from the L10 estimate.
    expect(evaluateStarTierShift(26, 20, { starCost: 2 }).label).toBe("May drop to 1.5★");
    expect(evaluateStarTierShift(33, 34, { starCost: 3 }).label).toBeNull();
    // One single game behind L5 (Jaylen Brown, 2026-12-24), no recent games, or injured: no guess.
    expect(evaluateStarTierShift(33, 10.6).direction).toBe("stable");
    expect(evaluateStarTierShift(40, 0).direction).toBe("stable");
    expect(evaluateStarTierShift(26, 20, { injured: true }).direction).toBe("stable");

    expect(evaluateStarTierShift(18, 19).direction).toBe("stable");
  });

  it("builds hybrid budget lineups from owned cards and affordable market listings under caps", () => {
    const ownedCards: GalleryCard[] = [
      makeCard("owned-g", "Owned Guard", 26, 30, {
        positions: ["basketball_guard"],
      }), // 3.0★
      makeCard("owned-f", "Owned Forward", 22, 26, {
        positions: ["basketball_forward"],
      }), // 2.5★
      makeCard("owned-c", "Owned Center", 18, 22, {
        positions: ["basketball_center"],
      }), // 2.0★
    ];

    const makeDeal = (
      slug: string,
      name: string,
      pos: GalleryCard["positions"],
      l10: number,
      projected: number,
      priceCents: number,
      isPrimaryOffer = false,
    ): BargainListing => ({
      cardSlug: `${slug}-market`,
      assetId: `asset-${slug}`,
      playerSlug: slug,
      playerName: name,
      teamName: "Orlando Magic",
      teamSlug: "orlando-magic",
      isPrimaryOffer,
      isFirstOwnerEligible: isPrimaryOffer,
      positions: pos,
      rarity: "limited",
      seasonYear: 2026,
      inSeasonEligible: true,
      l10,
      l5: l10 + 1,
      projected,
      starCost: computeStarCost(l10),
      saleType: "instant_buy",
      priceCents,
      currency: "EUR",
      endDate: null,
      bidsCount: null,
      centsPerL10: Math.round(priceCents / Math.max(l10, 1)),
      valueScore: projected,
      marketUrl: `https://sorare.com/nba/cards/${slug}-market`,
    });

    const marketListings: BargainListing[] = [
      makeDeal("cheap-f", "Budget Forward", ["basketball_forward"], 16, 21, 350, true), // 2.0★, €3.50
      makeDeal("cheap-g", "Budget Guard", ["basketball_guard"], 12, 17, 250, false), // 1.5★, €2.50 -> sum 11.0★, cost €6.00
      makeDeal("pricey-mvp", "Too Expensive Star", ["basketball_center"], 16, 40, 2500, true), // €25 > €10 budget
    ];

    const picks = buildBudgetLineups(ownedCards, marketListings, {
      format: "contender_11",
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      budgetCents: 1000,
      includeOwned: true,
      inSeasonOnly: true,
    });

    expect(picks.length).toBeGreaterThan(0);
    const best = picks[0];
    expect(best.totalStars).toBeLessThanOrEqual(11);
    expect(best.totalCostCents).toBe(600);
    expect(best.remainingBudgetCents).toBe(400);
    expect(best.marketBuysCount).toBe(2);
    expect(best.slots.some((s) => s.evaluated.card.playerSlug === "pricey-mvp")).toBe(false);
    expect(best.slotCostBySlug["owned-g-card"]?.isOwned).toBe(true);
    expect(best.slotCostBySlug["cheap-f-market"]?.isPrimaryOffer).toBe(true);
    expect(best.slotCostBySlug["cheap-g-market"]?.costCents).toBe(250);
  });

  it("advises Seal vs Sell Cash ROI for prior-season cards", () => {
    const cheapVeteran = makeCard("vet-seal", "Veteran Seal", 12, 13, {
      inSeasonEligible: false,
      seasonYear: 2024,
      isFirstOwner: true,
      lowestAskCents: 90,
    });
    expect(evaluateVaultVsSellRoi(cheapVeteran).action).toBe("SEAL_VAULT");

    const liquidRole = makeCard("vet-sell", "Liquid Role", 20, 21, {
      inSeasonEligible: false,
      seasonYear: 2024,
      lowestAskCents: 450,
    });
    expect(evaluateVaultVsSellRoi(liquidRole).action).toBe("SELL_CASH");

    const goodVeteran = makeCard("vet-keep", "Good Veteran", 25, 26, {
      inSeasonEligible: false,
      seasonYear: 2025,
      lowestAskCents: 120,
    });
    expect(evaluateVaultVsSellRoi(goodVeteran).action).toBe("HOLD_DEPTH");
    expect(evaluateVaultVsSellRoi(goodVeteran, { locked: true }).action).toBe("HOLD_DEPTH");
    expect(evaluateVaultVsSellRoi(goodVeteran, { duplicate: true }).action).toBe("SEAL_VAULT");
  });

  it("jointly optimizes disjoint lineups across multiple competitions", () => {
    const deepRoster: GalleryCard[] = [
      makeCard("p1", "Ace One", 42, 46, { positions: ["basketball_guard"] }),
      makeCard("p2", "Ace Two", 38, 42, { positions: ["basketball_forward"] }),
      makeCard("p3", "Ace Three", 30, 35, { positions: ["basketball_center"] }),
      makeCard("p4", "Mid One", 24, 28, { positions: ["basketball_guard"] }),
      makeCard("p5", "Mid Two", 22, 26, { positions: ["basketball_forward"] }),
      makeCard("p6", "Mid Three", 20, 25, { positions: ["basketball_center"] }),
      makeCard("p7", "Val One", 18, 22, { positions: ["basketball_guard"] }),
      makeCard("p8", "Val Two", 16, 20, { positions: ["basketball_forward"] }),
      makeCard("p9", "Val Three", 15, 19, { positions: ["basketball_center"] }),
      makeCard("p10", "Min One", 12, 17, { positions: ["basketball_guard"] }),
    ];

    const portfolio = optimizeMultiCompetitionPortfolio(
      deepRoster,
      {
        rarityFilter: "limited",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: {},
        excludeOut: true,
        excludeQuestionable: false,
        inSeasonOnly: true,
        minInSeasonCards: 0,
      },
      ["champion_16", "contender_11"],
    );

    expect(portfolio.lineups).toHaveLength(2);
    expect(portfolio.cardsUsedCount).toBe(10);
    const usedSlugs = portfolio.lineups.flatMap((l) =>
      l.slots.map((s) => s.evaluated.card.slug),
    );
    expect(new Set(usedSlugs).size).toBe(10);
    expect(portfolio.atLeastOneEssencePct).toBeGreaterThan(0);
  });

  it("enforces 4 In-Season + 1 Classic in buildBudgetLineups and ranks dual Classic vs In-Season buys", () => {
    const ownedCards: GalleryCard[] = [
      makeCard("in-1", "In Guard One", 22, 26, {
        inSeasonEligible: true,
        positions: ["basketball_guard"],
      }), // 2.5★
      makeCard("in-2", "In Forward One", 20, 24, {
        inSeasonEligible: true,
        positions: ["basketball_forward"],
      }), // 2.0★
      makeCard("in-3", "In Center One", 18, 22, {
        inSeasonEligible: true,
        positions: ["basketball_center"],
      }), // 2.0★
      makeCard("in-4", "In Guard Two", 16, 18, {
        inSeasonEligible: true,
        positions: ["basketball_guard"],
      }), // 2.0★
      makeCard("in-5", "Weak In Five", 11, 13, {
        inSeasonEligible: true,
        positions: ["basketball_forward"],
      }), // 1.5★
    ];

    const classicSteal: BargainListing = {
      cardSlug: "classic-vet-card",
      assetId: "a-classic",
      playerSlug: "classic-vet",
      playerName: "Classic Vet Steal",
      teamName: "Miami Heat",
      teamSlug: "miami-heat",
      positions: ["basketball_forward"],
      rarity: "limited",
      seasonYear: 2024,
      inSeasonEligible: false,
      l10: 18,
      l5: 25,
      projected: 27,
      starCost: 2.0,
      saleType: "instant_buy",
      priceCents: 120,
      currency: "EUR",
      endDate: null,
      bidsCount: null,
      centsPerL10: 7,
      valueScore: 27,
      marketUrl: "https://sorare.com/nba/cards/classic-vet-card",
    };

    const inSeasonUpgrade: BargainListing = {
      cardSlug: "inseason-rookie-card",
      assetId: "a-in",
      playerSlug: "inseason-rookie",
      playerName: "InSeason Rookie Upgrade",
      teamName: "Orlando Magic",
      teamSlug: "orlando-magic",
      isPrimaryOffer: true,
      isFirstOwnerEligible: true,
      questLabels: ["Draft 26'"],
      positions: ["basketball_forward"],
      rarity: "limited",
      seasonYear: 2026,
      inSeasonEligible: true,
      l10: 18,
      l5: 22,
      projected: 29,
      starCost: 2.0,
      saleType: "instant_buy",
      priceCents: 450,
      currency: "EUR",
      endDate: null,
      bidsCount: null,
      centsPerL10: 25,
      valueScore: 29,
      marketUrl: "https://sorare.com/nba/cards/inseason-rookie-card",
    };

    const budgetPicks = buildBudgetLineups(
      ownedCards,
      [classicSteal, inSeasonUpgrade],
      {
        format: "contender_11",
        rarityFilter: "limited",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: {},
        budgetCents: 200,
        includeOwned: true,
        inSeasonOnly: false,
        minInSeasonCards: 4,
      },
    );

    expect(budgetPicks.length).toBeGreaterThan(0);
    expect(budgetPicks[0].inSeasonCount).toBe(4);
    expect(
      budgetPicks[0].slots.some(
        (s) => s.evaluated.card.playerSlug === "classic-vet",
      ),
    ).toBe(true);

    const baseLineup = generateTopLineups(ownedCards, {
      format: "contender_11",
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: true,
      minInSeasonCards: 5,
      disjointAcrossLineups: false,
      maxLineups: 1,
    }).lineups[0];
    expect(baseLineup).toBeDefined();

    const valueRecs = recommendLineupMarketBuys(
      baseLineup,
      new Set(ownedCards.map((c) => c.playerSlug)),
      new Set(["inseason-rookie"]),
      [classicSteal, inSeasonUpgrade],
      {
        format: "contender_11",
        rarityFilter: "limited",
        seasonRule: "4_in_1_classic",
        rankMode: "best_value",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: {},
      },
    );
    expect(valueRecs.classicSlotBuys).toHaveLength(1);
    expect(valueRecs.inSeasonSlotBuys).toHaveLength(1);
    expect(valueRecs.topOverallBuys[0].listing.playerSlug).toBe("classic-vet");

    const maxRecs = recommendLineupMarketBuys(
      baseLineup,
      new Set(ownedCards.map((c) => c.playerSlug)),
      new Set(["inseason-rookie"]),
      [classicSteal, inSeasonUpgrade],
      {
        format: "contender_11",
        rarityFilter: "limited",
        seasonRule: "4_in_1_classic",
        rankMode: "max_upgrade",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: {},
      },
    );
    expect(maxRecs.topOverallBuys[0].listing.playerSlug).toBe(
      "inseason-rookie",
    );

    const synergyRecs = recommendLineupMarketBuys(
      baseLineup,
      new Set(ownedCards.map((c) => c.playerSlug)),
      new Set(["inseason-rookie"]),
      [classicSteal, inSeasonUpgrade],
      {
        format: "contender_11",
        rarityFilter: "limited",
        seasonRule: "4_in_1_classic",
        rankMode: "quest_synergy",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: {},
      },
    );
    expect(synergyRecs.topOverallBuys[0].advancesCollection).toBe(true);
    expect(synergyRecs.topOverallBuys[0].questSynergyLabels).toContain(
      "Draft 26'",
    );
  });

  it("finds 2-card cap-reallocation combo swaps when a star requires downsizing another slot", () => {
    const cappedLineupCards: GalleryCard[] = [
      makeCard("b1", "Guard Cap", 22, 24, {
        inSeasonEligible: true,
        positions: ["basketball_guard"],
      }), // 2.5★
      makeCard("b2", "Forward Cap", 22, 23, {
        inSeasonEligible: true,
        positions: ["basketball_forward"],
      }), // 2.5★
      makeCard("b3", "Center Cap", 21, 22, {
        inSeasonEligible: true,
        positions: ["basketball_center"],
      }), // 2.5★
      makeCard("b4", "Guard Four", 16, 18, {
        inSeasonEligible: true,
        positions: ["basketball_guard"],
      }), // 2.0★
      makeCard("b5", "Forward Five", 12, 14, {
        inSeasonEligible: true,
        positions: ["basketball_forward"],
      }), // 1.5★ -> exact 11.0★ cap
    ];

    const baseLineup = generateTopLineups(cappedLineupCards, {
      format: "contender_11",
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: true,
      minInSeasonCards: 5,
      disjointAcrossLineups: false,
      maxLineups: 1,
    }).lineups[0];

    const superstarClassic: BargainListing = {
      cardSlug: "superstar-classic-card",
      assetId: "a-ss",
      playerSlug: "superstar-classic",
      playerName: "Superstar Classic",
      teamName: "Boston Celtics",
      teamSlug: "boston-celtics",
      positions: ["basketball_guard"],
      rarity: "limited",
      seasonYear: 2024,
      inSeasonEligible: false,
      l10: 30,
      l5: 36,
      projected: 44,
      starCost: 3.0,
      saleType: "instant_buy",
      priceCents: 300,
      currency: "EUR",
      endDate: null,
      bidsCount: null,
      centsPerL10: 10,
      valueScore: 44,
      marketUrl: "https://sorare.com/nba/cards/superstar-classic-card",
    };

    const cheapEnablerInSeason: BargainListing = {
      cardSlug: "cheap-enabler-card",
      assetId: "a-ce",
      playerSlug: "cheap-enabler",
      playerName: "Cheap Enabler",
      teamName: "Orlando Magic",
      teamSlug: "orlando-magic",
      positions: ["basketball_forward"],
      rarity: "limited",
      seasonYear: 2026,
      inSeasonEligible: true,
      l10: 10,
      l5: 13,
      projected: 16,
      starCost: 1.0,
      saleType: "instant_buy",
      priceCents: 90,
      currency: "EUR",
      endDate: null,
      bidsCount: null,
      centsPerL10: 9,
      valueScore: 16,
      marketUrl: "https://sorare.com/nba/cards/cheap-enabler-card",
    };

    const combos = recommendTwoCardComboSwaps(
      baseLineup,
      cappedLineupCards,
      [superstarClassic, cheapEnablerInSeason],
      {
        format: "contender_11",
        rarityFilter: "limited",
        seasonRule: "4_in_1_classic",
        rankMode: "max_upgrade",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: {},
      },
    );

    expect(combos.length).toBeGreaterThan(0);
    expect(combos[0].newTotalStars).toBeLessThanOrEqual(11);
    expect(combos[0].deltaLineupPts).toBeGreaterThan(10);
    expect(combos[0].totalCostCents).toBe(390);
  });

  it("supports live Arena Room caps (Champion 16★ / Contender 11★) and U23 / Veterans age filters", () => {
    expect(getFormatStarCap("champion_16")).toBe(16);
    expect(getFormatStarCap("arena_champion_15")).toBe(16);
    expect(getFormatStarCap("arena_contender_12")).toBe(11);
    expect(getFormatStarCap("contender_11")).toBe(11);
    expect(getFormatStarCap("uncapped")).toBeNull();

    const mixedRoster: GalleryCard[] = [
      makeCard("y1", "Young One", 30, 38, { playerAge: 20 }),
      makeCard("y2", "Young Two", 28, 32, { playerAge: 21 }),
      makeCard("y3", "Young Three", 20, 28, { playerAge: 22 }),
      makeCard("y4", "Young Four", 20, 24, { playerAge: 23 }),
      makeCard("y5", "Young Five", 10, 14, { playerAge: 19 }),
      makeCard("v1", "Vet One", 28, 30, { playerAge: 32 }),
      makeCard("v2", "Vet Two", 18, 20, { playerAge: 31 }),
      makeCard("v3", "Vet Three", 18, 20, { playerAge: 30 }),
      makeCard("v4", "Vet Four", 14, 16, { playerAge: 34 }),
      makeCard("v5", "Vet Five", 12, 14, { playerAge: 33 }),
    ];

    const u23Res = generateTopLineups(mixedRoster, {
      format: "arena_contender_12",
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: false,
      minInSeasonCards: 0,
      disjointAcrossLineups: false,
      ageFilter: "u23",
      maxLineups: 1,
    });
    expect(u23Res.lineups).toHaveLength(1);
    expect(u23Res.lineups[0].capLimit).toBe(11);
    expect(u23Res.lineups[0].slots.every((s) => (s.evaluated.card.playerAge ?? 99) <= 23)).toBe(true);

    const vetRes = generateTopLineups(mixedRoster, {
      format: "arena_champion_15",
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: false,
      minInSeasonCards: 0,
      disjointAcrossLineups: false,
      ageFilter: "veterans",
      maxLineups: 1,
    });
    expect(vetRes.lineups).toHaveLength(1);
    // Live 2026-12-23: U23 and Veterans Arena Rooms are 11★, not the 16★ of the open Champion room.
    expect(vetRes.lineups[0].capLimit).toBe(11);
    expect(vetRes.lineups[0].slots.every((s) => (s.evaluated.card.playerAge ?? 0) >= 30)).toBe(true);
  });

  it("calibrates lineup odds, In-Season vs Classic tips, and DOM playerNames lineup matching using closed-GW benchmarks", () => {
    const benchmarks: LeaderboardBenchmark[] = [
      {
        fixtureSlug: "nba-14-16-nov-2026",
        fixtureName: "Game Week 8",
        leaderboardSlug: "nba-14-16-nov-2026-nba_limited_contender",
        displayName: "Limited Contender",
        format: "contender_11",
        seasonScope: "classic",
        rarity: "limited",
        totalEntries: 9098,
        paidPlaces: 1000,
        rewardWinRatePct: 11.0,
        paidCutoffScore: 193.7,
        top20Score: 180.0,
        top5Score: 215.0,
        podiumScore: 245.0,
        top1Score: 256.5,
      },
      {
        fixtureSlug: "nba-14-16-nov-2026",
        fixtureName: "Game Week 8",
        leaderboardSlug: "nba-14-16-nov-2026-nba_limited_in_season_contender",
        displayName: "In-Season Contender",
        format: "contender_11",
        seasonScope: "in_season",
        rarity: "limited",
        totalEntries: 4582,
        paidPlaces: 2500,
        rewardWinRatePct: 54.6,
        paidCutoffScore: 144.3,
        top20Score: 172.6,
        top5Score: 199.9,
        podiumScore: 260.0,
        top1Score: 280.5,
      },
      {
        fixtureSlug: "nba-14-16-nov-2026",
        fixtureName: "Game Week 8",
        leaderboardSlug: "nba-14-16-nov-2026-nba_limited_arena_75-pod1",
        displayName: "Arena Contender",
        format: "arena_contender_12",
        seasonScope: "arena",
        ageScope: "all",
        rarity: "limited",
        totalEntries: 828,
        paidPlaces: 414,
        rewardWinRatePct: 50.0,
        paidCutoffScore: 159.1,
        top20Score: 185.0,
        top5Score: 205.0,
        podiumScore: 211.5,
        top1Score: 211.5,
        podSize: 10,
      },
    ];

    const roster: GalleryCard[] = [
      makeCard("wendell-carter-jr", "Wendell Carter Jr.", 28, 32, { inSeasonEligible: true }),
      makeCard("aaron-gordon", "Aaron Gordon", 23, 27, { inSeasonEligible: true }),
      makeCard("brook-lopez", "Brook Lopez", 19, 26, { inSeasonEligible: true }),
      makeCard("demar-derozan", "DeMar DeRozan", 14, 22, { inSeasonEligible: true }),
      makeCard("malik-monk", "Malik Monk", 12, 19, { inSeasonEligible: true }),
      makeCard("jalen-johnson", "Jalen Johnson", 18, 39, { inSeasonEligible: true }),
    ];

    const classicBuilt = generateTopLineups(roster, {
      format: "contender_11",
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: false,
      minInSeasonCards: 0,
      disjointAcrossLineups: false,
      maxLineups: 1,
      benchmarks,
      benchmarkSeasonScope: "classic",
    });

    expect(classicBuilt.lineups[0].odds.essenceTarget).toBe(194);
    expect(classicBuilt.lineups[0].odds.estRank).toBeGreaterThan(1000);
    expect(classicBuilt.lineups[0].odds.totalEntries).toBe(9098);

    const rec = recommendBestFormat(roster, {
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: false,
      minInSeasonCards: 0,
      disjointAcrossLineups: false,
      benchmarks,
      benchmarkSeasonScope: "classic",
    });
    // EV ranking (live caps): In-Season Contender pays 54.6% of the field vs Classic 11%.
    expect(rec.recommendedFormat).toBe("contender_11");
    expect(rec.recommendedScope).toBe("in_season");
    expect(rec.inSeasonVsClassicTip).toContain("54.6%");
    expect(rec.inSeasonVsClassicTip).toContain("11%");

    // DOM-synced Arena lineup with abbreviated player names and empty cardSlugs
    const domEntries: CurrentLineupEntry[] = [
      {
        id: "dom-arena-classic-contender-1",
        name: "Arena Classic Contender #1",
        leaderboardSlug: "arena_classic_contender",
        leaderboardName: "Arena Classic Contender",
        draft: false,
        cardSlugs: [],
        playerNames: [
          "W. CARTER JR.",
          "AARON GORDON",
          "BROOK LOPEZ",
          "D. DEROZAN",
          "MALIK MONK",
        ],
        captainCardSlug: null,
        source: "dom",
      },
    ];

    const cmps = compareCurrentVsOptimalLineups(domEntries, roster, {
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: false,
      minInSeasonCards: 0,
      disjointAcrossLineups: false,
      benchmarks,
    });
    expect(cmps).toHaveLength(1);
    expect(cmps[0].resolvedCardSlugs).toHaveLength(5);
    expect(cmps[0].currentProjected).toBeGreaterThan(100);
    expect(cmps[0].paidCutoffScore).toBe(159.1);
    expect(cmps[0].swaps.some((s) => s.inPlayer === "Jalen Johnson")).toBe(true);
  });
});

describe("explainLineupSwaps", () => {
  const ev = (playerName: string, score: number, stars: number): EvaluatedLineupCard =>
    ({
      card: { slug: playerName.toLowerCase().replace(/\s+/g, "-"), playerName, starCost: stars } as GalleryCard,
      baseProjection: score,
      injuryAdjustedBase: score,
      effectiveScore: score,
      injury: null,
      injuryStatus: "ACTIVE",
      gamesInSlate: 1,
      p10Floor: score * 0.6,
      p50Median: score * 0.94,
      p90Ceiling: score * 1.5,
      cv: 0.35,
      vorp: score - 12,
      starSurplus: 0,
      riskTags: [],
      upsideTags: [],
      boostSummary: { powerMultiplier: 1, slateMultiplier: 1, vegasMultiplier: 1, restMultiplier: 1 },
      allSources: { sorareProjected: score, l10: score, l5: score, custom: null, blended: score },
    }) satisfies EvaluatedLineupCard;

  it("keeps upgrades with a reason and drops downgrades when under the cap", () => {
    const swaps = explainLineupSwaps(
      [
        { out: ev("Morez Johnson Jr.", 17.2, 2), in: ev("DeMar DeRozan", 19.1, 2) },
        { out: ev("Dillon Brooks", 21.7, 2.5), in: ev("Christian Anderson", 14.3, 1) },
      ],
      { currentStars: 10.5, starCap: 11, usedElsewhere: new Set(["demar derozan"]) },
    );
    expect(swaps).toHaveLength(1);
    expect(swaps[0]).toMatchObject({
      inPlayer: "DeMar DeRozan",
      deltaPts: 1.9,
      kind: "upgrade",
      usedInOtherLineup: true,
    });
    expect(swaps[0].reason).toContain("projects 19.1 pts");
    expect(swaps[0].reason).toContain("another of your lineups");
  });

  it("labels a downgrade as a cap fix only when the lineup is over the cap", () => {
    const swaps = explainLineupSwaps(
      [{ out: ev("Dillon Brooks", 21.7, 2.5), in: ev("Christian Anderson", 14.3, 1) }],
      { currentStars: 12, starCap: 11, usedElsewhere: new Set() },
    );
    expect(swaps).toHaveLength(1);
    expect(swaps[0].kind).toBe("cap_fix");
    expect(swaps[0].deltaPts).toBe(-7.4);
    expect(swaps[0].reason).toContain("over the 11★ cap");
  });
});

describe("resolveSyncedLineupCardSlugs", () => {
  const cards: GalleryCard[] = [
    makeCard("malik-monk", "Malik Monk", 22, 24, { slug: "monk-2026-limited", rarity: "limited", seasonYear: 2026 }),
    makeCard("malik-monk", "Malik Monk", 22, 24, { slug: "monk-2026-rare", rarity: "rare", seasonYear: 2026 }),
    makeCard("aaron-gordon", "Aaron Gordon", 25, 25, { slug: "gordon-2025-limited", rarity: "limited", seasonYear: 2025 }),
  ];
  const entry = (lb: string, names: string[], slugs: string[] = []): CurrentLineupEntry => ({
    id: lb,
    name: lb,
    leaderboardSlug: lb,
    leaderboardName: lb,
    draft: false,
    cardSlugs: slugs,
    captainCardSlug: null,
    playerNames: names,
    source: "dom",
  });

  it("maps name-only synced lineups to the card of the competition's rarity", () => {
    const locked = resolveSyncedLineupCardSlugs(
      [entry("nba_rare_contender", ["Malik Monk"]), entry("nba_limited_contender", ["Aaron Gordon"])],
      cards,
    );
    expect(locked.sort()).toEqual(["gordon-2025-limited", "monk-2026-rare"]);
  });

  it("never locks the same card twice and ignores unknown names / slugs", () => {
    const locked = resolveSyncedLineupCardSlugs(
      [
        entry("nba_limited_contender", ["Malik Monk", "Nobody Here"], ["not-owned"]),
        entry("nba_limited_champion", ["Malik Monk"]),
      ],
      cards,
    );
    expect(locked.sort()).toEqual(["monk-2026-limited", "monk-2026-rare"]);
  });
});

describe("M1 critical fixes: RotoWire 0.0 DNP & 2-step cap-reallocation swaps", () => {
  it("treats explicit sorareClassicProjected: 0 as DNP when L5=0/OUT, and flags discounted active L5 returns in blended_smart", () => {
    const games = { "cleveland-cavaliers": 2 };

    // True DNP / zero recent form stays hard 0.0
    const trueDnp = makeCard("bench-dnp", "Bench DNP", 19.0, 0, {
      l5: 0,
      starCost: 1.5,
      teamSlug: "cleveland-cavaliers",
    });
    const dnpSmart = evaluateCardForLineup(trueDnp, "blended_smart", new Map(), {}, games);
    expect(dnpSmart.explicitZeroProjection).toBe(true);
    expect(dnpSmart.staleZeroProjActiveForm).toBeUndefined();
    expect(dnpSmart.effectiveScore).toBe(0);
    expect(dnpSmart.riskTags).toContain("RW Proj 0 (DNP)");

    // Active L5 player whose RW feed is still stale at 0 (Sam Merrill return case)
    const returningCard = makeCard("sam-merrill", "Sam Merrill", 19.0, 0, {
      l5: 20.9,
      starCost: 1.5,
      teamSlug: "cleveland-cavaliers",
    });
    const smartEv = evaluateCardForLineup(returningCard, "blended_smart", new Map(), {}, games);
    expect(smartEv.explicitZeroProjection).toBe(true);
    expect(smartEv.staleZeroProjActiveForm).toBe(true);
    expect(smartEv.effectiveScore).toBeGreaterThan(10);
    expect(smartEv.effectiveScore).toBeLessThan(22);
    expect(smartEv.riskTags).toContain("RW 0 · Active L5 (Verify mins)");

    // Strict Sorare Fixture Predictor still honors 0.0
    const rwEv = evaluateCardForLineup(returningCard, "sorare_projected", new Map(), {}, games);
    expect(rwEv.explicitZeroProjection).toBe(true);
    expect(rwEv.effectiveScore).toBe(0);

    // Explicit L10 / custom fallback still uses user's chosen baseline
    const l10Ev = evaluateCardForLineup(returningCard, "sorare_l10", new Map(), {}, games);
    expect(l10Ev.effectiveScore).toBeGreaterThan(0);

    // Null projection (no RotoWire entry) still blends L5/L10 as before
    const nullCard = makeCard("unknown-proj", "Unknown Proj", 19.0, 0, {
      sorareClassicProjected: null,
      l5: 20.9,
      teamSlug: "cleveland-cavaliers",
    });
    const nullSmart = evaluateCardForLineup(nullCard, "blended_smart", new Map(), {}, games);
    expect(nullSmart.explicitZeroProjection).toBeUndefined();
    expect(nullSmart.effectiveScore).toBeGreaterThan(15);
  });

  it("never suggests a standalone over-cap +0.5★ swap; pairs cap-freeing downgrade + upgrade into combo_swap", () => {
    const ev = (name: string, score: number, stars: number) =>
      evaluateCardForLineup(
        makeCard(name.toLowerCase().replace(/\s+/g, "-"), name, score, score, {
          starCost: stars,
          powerMultiplier: 1,
        }),
        "sorare_projected",
        new Map(),
        {},
        {},
      );

    // Case 1: Only an over-cap swap exists (11.0 + 0.5 = 11.5 > 11★) -> must NOT emit an illegal swap
    const illegalOnly = explainLineupSwaps(
      [{ out: ev("Aaron Gordon", 26, 2), in: ev("Mo Bamba", 32.5, 2.5) }],
      { currentStars: 11, starCap: 11, usedElsewhere: new Set() },
    );
    expect(illegalOnly).toHaveLength(0);

    // Case 2: Upgrade (+0.5★, +6.5 pts) paired with downgrade (-0.5★, -2.0 pts) -> legal 2-step combo_swap (+4.5 net, 11.0★)
    const combo = explainLineupSwaps(
      [
        { out: ev("Aaron Gordon", 26, 2), in: ev("Mo Bamba", 32.5, 2.5) },
        { out: ev("Dillon Brooks", 22, 2), in: ev("DeMar DeRozan", 20, 1.5) },
      ],
      { currentStars: 11, starCap: 11, usedElsewhere: new Set(["mo bamba"]) },
    );
    expect(combo).toHaveLength(1);
    expect(combo[0].kind).toBe("combo_swap");
    expect(combo[0].deltaPts).toBe(4.5);
    expect(combo[0].finalStars).toBe(11);
    expect(combo[0].steps).toHaveLength(2);
    expect(combo[0].steps?.[0].outPlayer).toBe("Dillon Brooks");
    expect(combo[0].steps?.[0].inPlayer).toBe("DeMar DeRozan");
    expect(combo[0].steps?.[1].outPlayer).toBe("Aaron Gordon");
    expect(combo[0].steps?.[1].inPlayer).toBe("Mo Bamba");
  });
});

describe("M2 lineup, swap policy & calibrated weights", () => {
  it("applies 0.55 RotoWire / 0.25 L5 / 0.20 L10 weights in blended_smart", () => {
    const c = makeCard("calib", "Calibrated Guy", 20, 40, {
      l5: 20,
      powerMultiplier: 1,
      teamSlug: "boston-celtics",
    });
    const ev = evaluateCardForLineup(c, "blended_smart", new Map(), {}, { "boston-celtics": 1 });
    // 0.55 * 40 + 0.25 * 20 + 0.20 * 20 = 22 + 5 + 4 = 31.0
    expect(ev.baseProjection).toBeCloseTo(31.0, 2);
    expect(ev.effectiveScore).toBeCloseTo(31.0, 2);
  });

  it("isolates cross-lineup upgrades in bench_only mode and populates evaluatedEffectiveBySlug", () => {
    const a1 = makeCard("a1", "Alpha One", 25, 25, { starCost: 2.5, powerMultiplier: 1 });
    const a2 = makeCard("a2", "Alpha Two", 20, 20, { starCost: 2.0, powerMultiplier: 1 });
    const a3 = makeCard("a3", "Alpha Three", 20, 20, { starCost: 2.0, powerMultiplier: 1 });
    const a4 = makeCard("a4", "Alpha Four", 20, 20, { starCost: 2.0, powerMultiplier: 1 });
    const a5 = makeCard("a5", "Alpha Five", 18, 16, { starCost: 2.0, powerMultiplier: 1 }); // 10.5★ total

    const b1 = makeCard("b1", "Beta Star", 34, 34, { starCost: 3.5, powerMultiplier: 1 });
    const b2 = makeCard("b2", "Beta Ace", 26, 26, { starCost: 2.5, powerMultiplier: 1 });
    const b3 = makeCard("b3", "Beta Wing", 24, 24, { starCost: 2.0, powerMultiplier: 1 });
    const b4 = makeCard("b4", "Beta Guard", 24, 24, { starCost: 2.0, powerMultiplier: 1 });
    const b5 = makeCard("b5", "Beta Big", 22, 22, { starCost: 2.0, powerMultiplier: 1 });

    const cards = [a1, a2, a3, a4, a5, b1, b2, b3, b4, b5];
    const lineups: CurrentLineupEntry[] = [
      {
        id: "l1",
        name: "Contender",
        leaderboardSlug: "nba_limited_contender",
        leaderboardName: "Limited Contender",
        draft: false,
        cardSlugs: [a1, a2, a3, a4, a5].map((c) => c.slug),
        captainCardSlug: null,
        playerNames: [a1, a2, a3, a4, a5].map((c) => c.playerName),
        source: "dom",
      },
      {
        id: "l2",
        name: "Champion",
        leaderboardSlug: "nba_limited_champion",
        leaderboardName: "Limited Champion",
        draft: false,
        cardSlugs: [b1, b2, b3, b4, b5].map((c) => c.slug),
        captainCardSlug: null,
        playerNames: [b1, b2, b3, b4, b5].map((c) => c.playerName),
        source: "dom",
      },
    ];

    const baseOpts = {
      rarityFilter: "limited" as const,
      projectionSource: "sorare_projected" as const,
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: true,
      minInSeasonCards: 4,
      disjointAcrossLineups: false,
    };

    const benchOnly = compareCurrentVsOptimalLineups(lineups, cards, {
      ...baseOpts,
      swapPoolMode: "bench_only",
    });
    expect(benchOnly[0].swaps).toHaveLength(0);
    expect(benchOnly[0].evaluatedEffectiveBySlug?.[a1.slug]).toBe(25);

    const allCards = compareCurrentVsOptimalLineups(lineups, cards, {
      ...baseOpts,
      swapPoolMode: "all",
    });
    expect(allCards[0].swaps.some((s) => s.inPlayer === "Beta Ace" && s.usedInOtherLineup)).toBe(true);
  });

  it("detects legal cross-lineup mutual swaps with >= 2.5 net gain and rejects over-cap trades", () => {
    const capSwapA = makeCard("ca1", "Low Captain", 25, 25, { starCost: 2.0, powerMultiplier: 1 });
    const a2 = makeCard("ca2", "Role A2", 18, 18, { starCost: 2.0, powerMultiplier: 1 });
    const a3 = makeCard("ca3", "Role A3", 18, 18, { starCost: 2.0, powerMultiplier: 1 });
    const a4 = makeCard("ca4", "Role A4", 18, 18, { starCost: 2.0, powerMultiplier: 1 });
    const a5 = makeCard("ca5", "Role A5", 18, 18, { starCost: 2.0, powerMultiplier: 1 }); // 10.0★ <= 11★

    const b1 = makeCard("cb1", "Big Alpha", 50, 50, { starCost: 5.0, powerMultiplier: 1 });
    const b2 = makeCard("cb2", "Second Scorer", 40, 40, { starCost: 2.5, powerMultiplier: 1 }); // fits A (10.5★) & nets +3.0 via +20% captain
    const b3 = makeCard("cb3", "Role B3", 20, 20, { starCost: 2.0, powerMultiplier: 1 });
    const b4 = makeCard("cb4", "Role B4", 20, 20, { starCost: 2.0, powerMultiplier: 1 });
    const b5 = makeCard("cb5", "Role B5", 20, 20, { starCost: 2.0, powerMultiplier: 1 }); // 13.5★ <= 16★

    const lineups: CurrentLineupEntry[] = [
      {
        id: "cont",
        name: "Contender",
        leaderboardSlug: "nba_limited_contender",
        leaderboardName: "Limited Contender",
        draft: false,
        cardSlugs: [capSwapA, a2, a3, a4, a5].map((c) => c.slug),
        captainCardSlug: capSwapA.slug,
        playerNames: [capSwapA, a2, a3, a4, a5].map((c) => c.playerName),
        source: "dom",
      },
      {
        id: "champ",
        name: "Champion",
        leaderboardSlug: "nba_limited_champion",
        leaderboardName: "Limited Champion",
        draft: false,
        cardSlugs: [b1, b2, b3, b4, b5].map((c) => c.slug),
        captainCardSlug: b1.slug,
        playerNames: [b1, b2, b3, b4, b5].map((c) => c.playerName),
        source: "dom",
      },
    ];

    const opts = {
      rarityFilter: "limited" as const,
      projectionSource: "sorare_projected" as const,
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: true,
      minInSeasonCards: 4,
      disjointAcrossLineups: false,
      captainBonusPct: 20,
    };

    const mutual = findMutualCrossLineupSwaps([capSwapA, a2, a3, a4, a5, b1, b2, b3, b4, b5], lineups, opts);
    expect(mutual.length).toBeGreaterThanOrEqual(1);
    expect(mutual[0].cardFromA.card.slug).toBe(capSwapA.slug);
    expect(mutual[0].cardFromB.card.slug).toBe(b2.slug);
    expect(mutual[0].netGain).toBe(3);

    // If b2 costs 3.5★ instead of 2.5★, swapping pushes Contender to 11.5★ > 11★ cap -> must be rejected.
    const heavyB2 = { ...b2, starCost: 3.5 };
    const blocked = findMutualCrossLineupSwaps([capSwapA, a2, a3, a4, a5, b1, heavyB2, b3, b4, b5], lineups, opts);
    expect(blocked.some((m) => m.cardFromB.card.slug === heavyB2.slug)).toBe(false);
  });

  it("enforces Sorare NBA cross-rarity lobby rules (Super Rare allows Unique; Limited/Rare stay exclusive)", () => {
    expect(getSorareNbaLobbyRarityRule("limited")).toMatchObject({
      allowedRarities: ["limited"],
      allowsCrossRarity: false,
    });
    expect(getSorareNbaLobbyRarityRule("rare")).toMatchObject({
      allowedRarities: ["rare"],
      allowsCrossRarity: false,
    });
    expect(getSorareNbaLobbyRarityRule("super_rare")).toMatchObject({
      allowedRarities: ["super_rare", "unique"],
      allowsCrossRarity: true,
    });
    expect(getSorareNbaLobbyRarityRule("unique")).toMatchObject({
      allowedRarities: ["unique"],
      allowsCrossRarity: false,
    });

    expect(isCardRarityEligible("unique", "super_rare", resolveEligibleLineupRarities("super_rare", "lobby_rules"))).toBe(true);
    expect(isCardRarityEligible("unique", "super_rare", resolveEligibleLineupRarities("super_rare", "exclusive"))).toBe(false);
    expect(isCardRarityEligible("rare", "limited", resolveEligibleLineupRarities("limited", "lobby_rules"))).toBe(false);

    const srPool = [
      makeCard("sr1", "SR Guard", 30, 32, { rarity: "super_rare", starCost: 2.5, positions: ["basketball_guard"], teamSlug: "charlotte-hornets" }),
      makeCard("sr2", "SR Forward", 28, 30, { rarity: "super_rare", starCost: 2.5, positions: ["basketball_forward"], teamSlug: "boston-celtics" }),
      makeCard("sr3", "SR Center", 27, 29, { rarity: "super_rare", starCost: 2.5, positions: ["basketball_center"], teamSlug: "denver-nuggets" }),
      makeCard("sr4", "SR Wing", 26, 28, { rarity: "super_rare", starCost: 2.5, positions: ["basketball_forward"], teamSlug: "new-york-knicks" }),
      makeCard("sr5", "SR Bench", 18, 20, { rarity: "super_rare", starCost: 2.0, positions: ["basketball_guard"], teamSlug: "oklahoma-city-thunder" }),
      makeCard("uniq1", "Unique Anchor", 48, 52, { rarity: "unique", starCost: 4.5, positions: ["basketball_guard"], teamSlug: "los-angeles-lakers" }),
    ];

    const baseBuild = {
      format: "champion_16" as const,
      rarityFilter: "super_rare" as const,
      projectionSource: "sorare_projected" as const,
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: false,
      minInSeasonCards: 0,
      disjointAcrossLineups: false,
      maxLineups: 1,
    };

    const lobbyBuilt = generateTopLineups(srPool, {
      ...baseBuild,
      allowedRarities: resolveEligibleLineupRarities("super_rare", "lobby_rules"),
    });
    expect(lobbyBuilt.lineups).toHaveLength(1);
    expect(lobbyBuilt.lineups[0].slots.some((s) => s.evaluated.card.rarity === "unique")).toBe(true);

    const exclusiveBuilt = generateTopLineups(srPool, {
      ...baseBuild,
      allowedRarities: resolveEligibleLineupRarities("super_rare", "exclusive"),
    });
    expect(exclusiveBuilt.lineups).toHaveLength(1);
    expect(exclusiveBuilt.lineups[0].slots.some((s) => s.evaluated.card.rarity === "unique")).toBe(false);
  });

  it("incorporates starter vs bench minutes reliability and teammate-OUT usage boost into projections and CV", () => {
    const starter = makeCard("starter-1", "Heavy Minutes Starter", 30, 30, {
      starCost: 3.0,
      teamSlug: "oklahoma-city-thunder",
      avgMinutes: 35,
    });
    const bench = makeCard("bench-1", "Low Minutes Bench", 30, 30, {
      starCost: 3.0,
      teamSlug: "oklahoma-city-thunder",
      avgMinutes: 14,
    });
    const outStar = makeCard("out-star", "Star Out", 45, 45, {
      starCost: 4.5,
      teamSlug: "oklahoma-city-thunder",
      avgMinutes: 36,
    });
    const injuries: Record<string, InjuryReportEntry> = {
      "star out": {
        playerName: "Star Out",
        normalizedName: "star out",
        teamName: "Oklahoma City Thunder",
        status: "OUT",
        rawStatus: "Out",
        comment: "Rest",
      },
    };

    const usageMap = computeTeamOutUsageBoostMap([starter, bench, outStar], injuries);
    expect(usageMap["oklahoma-city-thunder"]).toBe(0.05);

    const starterEval = evaluateCardForLineup(
      starter,
      "blended_smart",
      new Map(),
      injuries,
      {},
      undefined,
      { usageBoostPctByTeam: usageMap },
    );
    const benchEval = evaluateCardForLineup(
      bench,
      "blended_smart",
      new Map(),
      injuries,
      {},
      undefined,
      { usageBoostPctByTeam: usageMap },
    );

    expect(starterEval.effectiveScore).toBeGreaterThan(benchEval.effectiveScore);
    // Spread follows the projection (same here), not the minutes.
    expect(starterEval.cv).toBe(benchEval.cv);
    expect(starterEval.upsideTags.some((t) => t.includes("Usage +"))).toBe(true);
    expect(benchEval.riskTags.some((t) => t.includes("Low MPG"))).toBe(true);

    // Annotate attaches avgMinutes onto cards when full season stats (>200 entries) are supplied
    const largeStats: Record<string, { gamesPlayed: number; avgMinutes: number }> = {
      "heavy minutes starter": { gamesPlayed: 42, avgMinutes: 34.8 },
    };
    for (let i = 0; i < 205; i += 1) {
      largeStats[`filler player ${i}`] = { gamesPlayed: 30, avgMinutes: 22 };
    }
    const annotated = annotateSeasonActivity([starter], largeStats);
    expect(annotated[0].avgMinutes).toBe(34.8);
    expect(annotated[0].seasonGamesPlayed).toBe(42);
  });

  it("explains why notable non-selected cards were omitted from a generated lineup", () => {
    const chosen = makeCard("chosen-1", "Chosen Guard", 35, 35, { starCost: 4 });
    const excluded = makeCard("excl-1", "Manual Excluded", 40, 40, { starCost: 4 });
    const sealed = makeCard("seal-1", "Vault Sealed", 38, 38, { starCost: 4, sealed: true });
    const injuredOut = makeCard("out-1", "Out Star", 37, 37, { starCost: 4, teamSlug: "miami-heat" });
    const noGames = makeCard("zg-1", "Idle Player", 36, 36, { starCost: 3, teamSlug: "chicago-bulls" });
    const expensiveCap = makeCard("cap-1", "Expensive Star", 42, 42, { starCost: 5, teamSlug: "boston-celtics" });

    const injuries: Record<string, InjuryReportEntry> = {
      "out star": {
        playerName: "Out Star",
        normalizedName: "out star",
        teamName: "Miami Heat",
        status: "OUT",
        rawStatus: "Out",
        comment: "Ankle",
      },
    };

    const reasons = explainOmittedLineupCards(
      [chosen, excluded, sealed, injuredOut, noGames, expensiveCap],
      [chosen.slug],
      {
        rarityFilter: "limited",
        format: "contender_11",
        gamesPerTeam: { "boston-celtics": 2, "miami-heat": 2, "chicago-bulls": 0 },
        injuriesByName: injuries,
        excludeOut: true,
        excludedCardSlugs: [excluded.slug],
        remainingStarHeadroom: 1.5,
        lowestChosenScore: 30,
      },
    );

    const byName = Object.fromEntries(reasons.map((r) => [r.playerName, r.reason]));
    expect(byName["Manual Excluded"]).toBe("Manually excluded");
    expect(byName["Vault Sealed"]).toBe("Sealed in Vault");
    expect(byName["Out Star"]).toBe("Skipped (OUT injury)");
    expect(byName["Idle Player"]).toBe("0 games in selected slate");
    expect(byName["Expensive Star"]).toMatch(/Star cap fit/);
  });

  it("compresses multi-game player CV relative to 1-game players and matches recommendBestFormat stdDev", () => {
    const c = makeCard("cv-1", "Guard A", 32, 32, { starCost: 3.0 });
    const oneGame = evaluateCardForLineup(c, "sorare_l10", new Map(), {}, { [c.teamSlug!]: 1 });
    const threeGames = evaluateCardForLineup(c, "sorare_l10", new Map(), {}, { [c.teamSlug!]: 3 });
    expect(threeGames.cv).toBeLessThan(oneGame.cv);

    const rec = recommendBestFormat(
      [
        makeCard("r1", "G1", 32, 32, { starCost: 2.5 }),
        makeCard("r2", "G2", 30, 30, { starCost: 2.5 }),
        makeCard("r3", "G3", 28, 28, { starCost: 2.0 }),
        makeCard("r4", "G4", 26, 26, { starCost: 2.0 }),
        makeCard("r5", "G5", 24, 24, { starCost: 2.0 }),
      ],
      {
        rarityFilter: "limited",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: {},
        excludeOut: true,
        excludeQuestionable: false,
        inSeasonOnly: false,
        minInSeasonCards: 0,
        disjointAcrossLineups: false,
      },
    );
    expect(rec.candidates.some((cand) => cand.label === "Arena Room Uncapped")).toBe(true);
  });

  it("applies positional DvP, L5/L10 momentum, starter/bench minutes, and safer-floor tilt in pjampjam_ref", () => {
    const baseGuard = makeCard("pj-g", "Steady Guard", 32, 32, {
      l5: 38,
      l10: 30,
      avgMinutes: 35,
      positions: ["basketball_guard"],
      teamSlug: "boston-celtics",
      starCost: 3.0,
    });
    const easySched: Record<string, TeamSlateSchedule> = {
      "boston-celtics": {
        teamSlug: "boston-celtics",
        teamName: "Boston Celtics",
        abbr: "BOS",
        games: 3,
        matchups: ["vs WAS", "vs CHA", "@ UTA"],
        hasBackToBack: false,
        difficultyTag: "NEUTRAL",
        dvpByPos: { G: "EASY", F: "NEUTRAL", C: "TOUGH" },
      },
    };
    const toughSched: Record<string, TeamSlateSchedule> = {
      "boston-celtics": {
        ...easySched["boston-celtics"],
        games: 1,
        dvpByPos: { G: "TOUGH", F: "EASY", C: "EASY" },
      },
    };
    const smartEasy = evaluateCardForLineup(baseGuard, "blended_smart", new Map(), {}, { "boston-celtics": 3 }, easySched);
    const pjEasy = evaluateCardForLineup(baseGuard, "pjampjam_ref", new Map(), {}, { "boston-celtics": 3 }, easySched);
    const pjTough = evaluateCardForLineup(baseGuard, "pjampjam_ref", new Map(), {}, { "boston-celtics": 1 }, toughSched);
    expect(pjEasy.effectiveScore).toBeGreaterThan(smartEasy.effectiveScore);
    expect(pjEasy.upsideTags.some((t) => t.startsWith("Easy opponent +"))).toBe(true);
    expect(pjEasy.upsideTags).toContain("Floor Edge");
    expect(pjTough.riskTags.some((t) => t.startsWith("Tough opponent -"))).toBe(true);
    expect(pjEasy.effectiveScore).toBeGreaterThan(pjTough.effectiveScore);
  });

  it("handles Set singleGameScoring daily vs multi-game classic projection and Pro rawClassic=0 recovery", () => {
    const bothCard = makeCard("sg-1", "Daily Test", 40, 30, {
      sorareClassicProjected: 40,
      sorareDailyProjected: 30,
      teamSlug: "boston-celtics",
    });
    const classicOnlyCard = makeCard("sg-2", "Classic Only", 33.6, 30, {
      sorareClassicProjected: 33.6,
      sorareDailyProjected: null,
      teamSlug: "boston-celtics",
    });
    const proStaleZero = makeCard("pro-zero", "Pro Recovery", 0, 26, {
      sorareClassicProjected: 0,
      sorareDailyProjected: 25,
      teamSlug: "boston-celtics",
    });

    // Set single-game prefers sorareDailyProjected over multi-game sorareClassicProjected
    const sgBoth = evaluateCardForLineup(
      bothCard,
      "sorare_projected",
      new Map(),
      {},
      { "boston-celtics": 2 },
      undefined,
      { singleGameScoring: true },
    );
    expect(sgBoth.baseProjection).toBeCloseTo(30, 1);

    // When sorareDailyProjected is absent on a 2G slate, use classic as is (it is a one-game number)
    const sgClassic = evaluateCardForLineup(
      classicOnlyCard,
      "sorare_projected",
      new Map(),
      {},
      { "boston-celtics": 2 },
      undefined,
      { singleGameScoring: true },
    );
    expect(sgClassic.baseProjection).toBeCloseTo(33.6, 1);

    // Pro rawClassic === 0 with positive rawDaily recovers instead of zeroing out as DNP
    const proRec = evaluateCardForLineup(
      proStaleZero,
      "sorare_projected",
      new Map(),
      {},
      { "boston-celtics": 2 },
    );
    expect(proRec.baseProjection).toBeCloseTo(25 * 1.234, 1);
  });

  it("halves uniform opponent-strength DvP proxy when Vegas ITT is active and ramps momentum smoothly", () => {
    const g = makeCard("dvp-g", "Ramp Guard", 30, 30, {
      l10: 30,
      l5: 33, // ratio 1.10 -> smooth ramp (+0.10 * 0.14 = +0.014) vs old 0.00 cliff
      avgMinutes: 30,
      positions: ["basketball_guard"],
      teamSlug: "boston-celtics",
    });
    const proxyWithVegas: Record<string, TeamSlateSchedule> = {
      "boston-celtics": {
        teamSlug: "boston-celtics",
        teamName: "Boston Celtics",
        abbr: "BOS",
        games: 1,
        matchups: ["vs WAS"],
        hasBackToBack: false,
        difficultyTag: "EASY",
        dvpByPos: { G: "EASY", F: "EASY", C: "EASY" },
        impliedTeamTotal: 118,
      },
    };
    const proxyNoVegas: Record<string, TeamSlateSchedule> = {
      "boston-celtics": {
        ...proxyWithVegas["boston-celtics"],
        impliedTeamTotal: null,
      },
    };
    const withVegas = evaluateCardForLineup(g, "pjampjam_ref", new Map(), {}, { "boston-celtics": 1 }, proxyWithVegas);
    const noVegas = evaluateCardForLineup(g, "pjampjam_ref", new Map(), {}, { "boston-celtics": 1 }, proxyNoVegas);
    // Uniform proxy with Vegas ITT adds +1.8% (0.0175), without Vegas adds +3.5% (0.035)
    expect(withVegas.upsideTags).toContain("Easy opponent +1.8%");
    expect(noVegas.upsideTags).toContain("Easy opponent +3.5%");

    // Smooth momentum check: L5=33 vs L10=30 scores higher than L5=30 vs L10=30 (no 1.15 cliff)
    const flatG = makeCard("dvp-flat", "Flat Guard", 30, 30, {
      l10: 30,
      l5: 30,
      avgMinutes: 30,
      positions: ["basketball_guard"],
      teamSlug: "boston-celtics",
    });
    const flatEv = evaluateCardForLineup(flatG, "pjampjam_ref", new Map(), {}, { "boston-celtics": 1 }, proxyNoVegas);
    expect(noVegas.effectiveScore).toBeGreaterThan(flatEv.effectiveScore);
  });

  it("rejects inactive 0G (KP) and age-ineligible listings across buy advisor, combo swaps, budget lineups, and focus strength", () => {
    const owned = [
      makeCard("o1", "Owned One", 22, 22, { starCost: 2.0, playerAge: 21, teamSlug: "boston-celtics" }),
      makeCard("o2", "Owned Two", 20, 20, { starCost: 2.0, playerAge: 21, teamSlug: "denver-nuggets" }),
      makeCard("o3", "Owned Three", 18, 18, { starCost: 2.0, playerAge: 22, teamSlug: "new-york-knicks" }),
      makeCard("o4", "Owned Four", 17, 17, { starCost: 2.0, playerAge: 20, teamSlug: "charlotte-hornets" }),
      makeCard("o5", "Owned Five", 15, 15, { starCost: 2.0, playerAge: 22, teamSlug: "atlanta-hawks" }),
    ];
    const baseLineup = generateTopLineups(owned, {
      format: "contender_11",
      rarityFilter: "limited",
      projectionSource: "pjampjam_ref",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: false,
      minInSeasonCards: 0,
      disjointAcrossLineups: false,
      maxLineups: 1,
    }).lineups[0];
    expect(baseLineup).toBeDefined();

    const makeDeal = (slug: string, name: string, overrides: Partial<BargainListing> = {}): BargainListing => ({
      cardSlug: slug,
      assetId: `a-${slug}`,
      playerSlug: slug,
      playerName: name,
      teamName: "Boston Celtics",
      teamSlug: "boston-celtics",
      positions: ["basketball_guard"],
      rarity: "limited",
      seasonYear: 2026,
      inSeasonEligible: true,
      l10: 36,
      l5: 36,
      projected: 36,
      starCost: 3.0,
      saleType: "instant_buy",
      priceCents: 400,
      currency: "EUR",
      endDate: null,
      bidsCount: null,
      centsPerL10: 11.1,
      valueScore: 72,
      marketUrl: `https://sorare.com/nba/cards/${slug}`,
      ...overrides,
    });

    const inactiveKp = makeDeal("kp-hiatus", "Kristaps Porzingis", {
      l10: 42,
      l5: null,
      projected: 42,
      seasonGamesPlayed: 0,
      playerAge: 31,
      starCost: 2.5,
      priceCents: 150,
    });
    const oldStar = makeDeal("vet-star", "Veteran Star", {
      l10: 38,
      projected: 38,
      seasonGamesPlayed: 20,
      playerAge: 30,
      starCost: 3.0,
      priceCents: 500,
    });
    const youngUpgrade = makeDeal("young-gem", "Young Gem", {
      l10: 30,
      projected: 30,
      seasonGamesPlayed: 22,
      avgMinutes: 33,
      playerAge: 21,
      starCost: 3.0,
      priceCents: 500,
      teamSlug: "cleveland-cavaliers",
    });

    const benchmarks: LeaderboardBenchmark[] = [
      {
        fixtureSlug: "gw-15",
        fixtureName: "Game Week 15",
        leaderboardSlug: "nba_contender_limited_in_season",
        displayName: "Contender",
        format: "contender_11",
        rarity: "limited",
        seasonScope: "in_season",
        ageScope: "all",
        totalEntries: 1000,
        paidPlaces: 200,
        rewardWinRatePct: 20,
        paidCutoffScore: 108,
        top20Score: 125,
        top5Score: 145,
        podiumScore: 160,
        top1Score: 170,
      },
    ];

    const buys = recommendLineupMarketBuys(
      baseLineup,
      new Set(owned.map((c) => c.playerSlug)),
      new Set(),
      [inactiveKp, oldStar, youngUpgrade],
      {
        format: "contender_11",
        rarityFilter: "limited",
        seasonRule: "any_season",
        rankMode: "max_upgrade",
        projectionSource: "pjampjam_ref",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: {},
        ageFilter: "u23",
        benchmarks,
        benchmarkSeasonScope: "in_season",
        avgMinutesByName: { "young gem": 33 },
        usageBoostPctByTeam: { "cleveland-cavaliers": 0.05 },
      },
    );
    expect(buys.topOverallBuys.map((b) => b.listing.cardSlug)).toEqual(["young-gem"]);
    expect(buys.topOverallBuys[0].deltaRewardPct).toBeGreaterThan(0);

    const combos = recommendTwoCardComboSwaps(
      baseLineup,
      owned,
      [inactiveKp, oldStar, youngUpgrade],
      {
        format: "contender_11",
        rarityFilter: "limited",
        seasonRule: "any_season",
        rankMode: "max_upgrade",
        projectionSource: "pjampjam_ref",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: {},
        ageFilter: "u23",
        benchmarks,
        benchmarkSeasonScope: "in_season",
      },
    );
    for (const c of combos) {
      expect(c.inCards.map((x) => x.playerName)).not.toContain("Kristaps Porzingis");
      expect(c.inCards.map((x) => x.playerName)).not.toContain("Veteran Star");
    }

    const budgetPicks = buildBudgetLineups(owned, [inactiveKp, oldStar, youngUpgrade], {
      format: "contender_11",
      rarityFilter: "limited",
      projectionSource: "pjampjam_ref",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      ageFilter: "u23",
      budgetCents: 1000,
      includeOwned: true,
      inSeasonOnly: false,
    });
    expect(budgetPicks.length).toBeGreaterThan(0);
    for (const s of budgetPicks[0].slots) {
      expect(s.evaluated.card.playerName).not.toBe("Kristaps Porzingis");
      expect(s.evaluated.card.playerName).not.toBe("Veteran Star");
    }

    const focus = analyzeFocusStrength(
      owned,
      {
        format: "contender_11",
        rarityFilter: "limited",
        projectionSource: "pjampjam_ref",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: {},
        excludeOut: true,
        excludeQuestionable: false,
        inSeasonOnly: false,
        minInSeasonCards: 0,
        disjointAcrossLineups: false,
        ageFilter: "u23",
      },
      [inactiveKp, oldStar, youngUpgrade],
    );
    expect(focus.topReplacements.map((r) => r.cardSlug)).not.toContain("kp-hiatus");
    expect(focus.topReplacements.map((r) => r.cardSlug)).not.toContain("vet-star");
  });

  it("resolves a submitted CurrentLineupEntry into a Buy Advisor target with inferred format and scope", () => {
    const cards = [
      makeCard("s1", "Alpha One", 25, 25, { starCost: 2.5, teamSlug: "boston-celtics" }),
      makeCard("s2", "Beta Two", 22, 22, { starCost: 2.0, teamSlug: "denver-nuggets" }),
      makeCard("s3", "Gamma Three", 20, 20, { starCost: 2.0, teamSlug: "new-york-knicks" }),
      makeCard("s4", "Delta Four", 19, 19, { starCost: 2.0, teamSlug: "charlotte-hornets" }),
      makeCard("s5", "Epsilon Five", 18, 18, { starCost: 2.0, teamSlug: "atlanta-hawks" }),
    ];
    const arenaEntry: CurrentLineupEntry = {
      id: "entry-arena-1",
      name: "Arena Contender 11★",
      leaderboardSlug: "nba_arena_contender_limited",
      leaderboardName: "Arena Contender 11★",
      draft: false,
      captainCardSlug: null,
      cardSlugs: [],
      playerNames: cards.map((c) => c.playerName),
    };
    const resolved = buildSuggestedLineupFromCurrentEntry(arenaEntry, cards, {
      projectionSource: "pjampjam_ref",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
    });
    expect(resolved).not.toBeNull();
    expect(resolved?.format).toBe("arena_contender_12");
    expect(resolved?.seasonScope).toBe("arena");
    expect(resolved?.seasonRule).toBe("any_season");
    expect(resolved?.lineup.slots).toHaveLength(5);

    const inSeasonChamp: CurrentLineupEntry = {
      id: "entry-champ-1",
      name: "In Season Champion",
      leaderboardSlug: "nba_in_season_champion_limited",
      leaderboardName: "In Season Champion",
      draft: false,
      captainCardSlug: null,
      cardSlugs: cards.map((c) => c.slug),
      playerNames: [],
    };
    const resolvedChamp = buildSuggestedLineupFromCurrentEntry(inSeasonChamp, cards, {
      projectionSource: "pjampjam_ref",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
    });
    expect(resolvedChamp?.format).toBe("champion_16");
    expect(resolvedChamp?.seasonScope).toBe("in_season");
    expect(resolvedChamp?.seasonRule).toBe("4_in_1_classic");
  });
});
