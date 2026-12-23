import { describe, expect, it } from "vitest";
import {
  enrichBargainListingsWithHealth,
  filterAndRankBargains,
  isBargainInactiveOrOut,
  scoreBargainListing,
} from "./bargainHunterMath";
import type { BargainListing } from "../shared/types";

describe("bargainHunterMath", () => {
  it("scores Instant Buy $/L10 efficiency and rewards In-Season bonus", () => {
    const inSeason = scoreBargainListing(30, 300, true); // 10 cents/L10 + 10 bonus
    const classic = scoreBargainListing(30, 300, false); // 10 cents/L10
    expect(inSeason.centsPerL10).toBe(10);
    expect(inSeason.valueScore).toBeGreaterThan(classic.valueScore);
  });

  it("filters by minL10 and inSeasonOnly and sorts lowest $/L10 first", () => {
    const listings: BargainListing[] = [
      {
        cardSlug: "c1",
        assetId: "a1",
        playerSlug: "p1",
        playerName: "Cheap Scorer",
        teamName: "Orlando Magic",
        positions: ["basketball_guard"],
        rarity: "limited",
        seasonYear: 2026,
        inSeasonEligible: true,
        l10: 25,
        l5: 29,
        projected: 27,
        starCost: 2.5,
        saleType: "instant_buy",
        priceCents: 200,
        currency: "USD",
        endDate: null,
        bidsCount: null,
        centsPerL10: 8,
        valueScore: 94,
        marketUrl: "https://sorare.com/nba/cards/c1",
      },
      {
        cardSlug: "c2",
        assetId: "a2",
        playerSlug: "p2",
        playerName: "Overpriced Classic",
        teamName: "Miami Heat",
        positions: ["basketball_forward"],
        rarity: "limited",
        seasonYear: 2023,
        inSeasonEligible: false,
        l10: 12,
        l5: 10,
        projected: 11,
        starCost: 1.5,
        saleType: "instant_buy",
        priceCents: 600,
        currency: "USD",
        endDate: null,
        bidsCount: null,
        centsPerL10: 50,
        valueScore: 25,
        marketUrl: "https://sorare.com/nba/cards/c2",
      },
    ];

    const filtered = filterAndRankBargains(listings, {
      minL10: 15,
      inSeasonOnly: true,
      searchQuery: "",
      maxPriceCents: null,
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].playerName).toBe("Cheap Scorer");
  });

  it("maintains strict transitive sort order across mixed auctions and instant buys", () => {
    const mixed: Parameters<typeof filterAndRankBargains>[0] = [
      {
        cardSlug: "a-soon",
        assetId: "a1",
        playerSlug: "p1",
        playerName: "Auction Soon",
        teamName: "NBA",
        positions: ["basketball_guard"],
        rarity: "limited",
        seasonYear: 2026,
        inSeasonEligible: true,
        l10: 20,
        l5: 26,
        projected: 24,
        starCost: 2,
        saleType: "auction",
        priceCents: 300,
        currency: "USD",
        endDate: "2026-11-18T02:00:00Z",
        bidsCount: 1,
        centsPerL10: 15,
        valueScore: 70,
        marketUrl: "https://sorare.com/nba/cards/a-soon",
      },
      {
        cardSlug: "b-bad-date",
        assetId: "a2",
        playerSlug: "p2",
        playerName: "Instant Deal",
        teamName: "NBA",
        positions: ["basketball_forward"],
        rarity: "limited",
        seasonYear: 2026,
        inSeasonEligible: true,
        l10: 25,
        l5: 29,
        projected: 27,
        starCost: 2.5,
        saleType: "instant_buy",
        priceCents: 250,
        currency: "USD",
        endDate: null,
        bidsCount: null,
        centsPerL10: 10,
        valueScore: 85,
        marketUrl: "https://sorare.com/nba/cards/b-bad-date",
      },
    ];

    const byValue = filterAndRankBargains(mixed, {
      minL10: 0,
      inSeasonOnly: false,
      searchQuery: "",
      maxPriceCents: null,
      prioritizeEndingSoon: false,
    });
    expect(byValue[0].cardSlug).toBe("b-bad-date");

    const byEnding = filterAndRankBargains(mixed, {
      minL10: 0,
      inSeasonOnly: false,
      searchQuery: "",
      maxPriceCents: null,
      sortBy: "ending_soon",
    });
    expect(byEnding[0].cardSlug).toBe("a-soon");

    const byL5 = filterAndRankBargains(mixed, {
      minL10: 0,
      inSeasonOnly: false,
      searchQuery: "",
      maxPriceCents: null,
      sortBy: "l5_desc",
    });
    expect(byL5[0].cardSlug).toBe("b-bad-date");
  });

  it("zeroes inactive (0G hiatus/retired) players and heavily discounts OUT/DOUBTFUL/DNP deals", () => {
    const healthy = scoreBargainListing(38, 150, true, 36, {
      seasonGamesPlayed: 22,
      injuryStatus: "ACTIVE",
      projected: 37,
    });
    const inactiveKp = scoreBargainListing(38, 150, true, null, {
      seasonGamesPlayed: 0,
      injuryStatus: "ACTIVE",
      projected: null,
    });
    const outPlayer = scoreBargainListing(38, 150, true, 30, {
      seasonGamesPlayed: 14,
      injuryStatus: "OUT",
      projected: 0,
    });
    const doubtfulPlayer = scoreBargainListing(38, 150, true, 30, {
      seasonGamesPlayed: 14,
      injuryStatus: "DOUBTFUL",
      projected: 0,
    });
    const dnpNoL5 = scoreBargainListing(30, 150, true, null, {
      seasonGamesPlayed: 8,
      injuryStatus: "ACTIVE",
      projected: 0,
    });
    const activeNoGameGw = scoreBargainListing(30, 150, true, 28, {
      seasonGamesPlayed: 18,
      injuryStatus: "ACTIVE",
      projected: 0,
    });

    expect(healthy.valueScore).toBeGreaterThan(80);
    expect(inactiveKp.valueScore).toBe(0);
    expect(outPlayer.valueScore).toBeLessThanOrEqual(25);
    expect(doubtfulPlayer.valueScore).toBeLessThanOrEqual(45);
    expect(dnpNoL5.valueScore).toBeLessThanOrEqual(40);
    expect(activeNoGameGw.valueScore).toBeGreaterThan(dnpNoL5.valueScore);
    expect(activeNoGameGw.valueScore).toBeLessThan(healthy.valueScore);
  });

  it("guards enrichBargainListingsWithHealth against incomplete ESPN feeds and flags absent players when complete", () => {
    const baseListings: BargainListing[] = [
      {
        cardSlug: "kp-1",
        assetId: "a-kp",
        playerSlug: "kristaps-porzingis",
        playerName: "Kristaps Porziņģis",
        teamName: "Golden State Warriors",
        positions: ["basketball_center"],
        rarity: "limited",
        seasonYear: 2025,
        inSeasonEligible: false,
        l10: 38,
        l5: null,
        projected: null,
        starCost: 4.0,
        saleType: "instant_buy",
        priceCents: 150,
        currency: "EUR",
        endDate: null,
        bidsCount: null,
        centsPerL10: 3.9,
        valueScore: 93,
        marketUrl: "https://sorare.com/nba/cards/kp-1",
      },
      {
        cardSlug: "active-1",
        assetId: "a-act",
        playerSlug: "jayson-tatum",
        playerName: "Jayson Tatum",
        teamName: "Boston Celtics",
        positions: ["basketball_forward"],
        rarity: "limited",
        seasonYear: 2026,
        inSeasonEligible: true,
        l10: 42,
        l5: 44,
        projected: 43,
        starCost: 4.0,
        saleType: "instant_buy",
        priceCents: 900,
        currency: "EUR",
        endDate: null,
        bidsCount: null,
        centsPerL10: 21.4,
        valueScore: 59,
        marketUrl: "https://sorare.com/nba/cards/active-1",
      },
    ];

    // Incomplete feed (< 200 players): must NOT mark KP inactive 0G
    const smallStats: Record<string, { gamesPlayed: number; avgMinutes: number }> = {
      "jayson tatum": { gamesPlayed: 20, avgMinutes: 35.5 },
    };
    const safeResult = enrichBargainListingsWithHealth(baseListings, smallStats, {});
    expect(safeResult[0].seasonGamesPlayed).toBeUndefined();
    expect(safeResult[0].valueScore).toBeGreaterThan(0);

    // Complete feed (>= 200 players): KP absent -> marked 0G, valueScore -> 0
    const fullStats: Record<string, { gamesPlayed: number; avgMinutes: number }> = {
      "jayson tatum": { gamesPlayed: 20, avgMinutes: 35.5 },
    };
    for (let i = 0; i < 205; i += 1) {
      fullStats[`active player ${i}`] = { gamesPlayed: 15, avgMinutes: 24 };
    }
    const enriched = enrichBargainListingsWithHealth(baseListings, fullStats, {
      "jayson tatum": {
        playerName: "Jayson Tatum",
        normalizedName: "jayson tatum",
        teamName: "Boston Celtics",
        status: "QUESTIONABLE",
        rawStatus: "Questionable",
        comment: "Ankle",
      },
    });
    expect(enriched[0].seasonGamesPlayed).toBe(0);
    expect(enriched[0].valueScore).toBe(0);
    expect(isBargainInactiveOrOut(enriched[0])).toBe(true);
    expect(enriched[1].seasonGamesPlayed).toBe(20);
    expect(enriched[1].avgMinutes).toBe(35.5);
    expect(enriched[1].injuryStatus).toBe("QUESTIONABLE");
    expect(isBargainInactiveOrOut(enriched[1])).toBe(false);

    // hideInactiveOrOut: true removes KP; false keeps him sunk below active Tatum
    const hidden = filterAndRankBargains(enriched, {
      minL10: 10,
      inSeasonOnly: false,
      hideInactiveOrOut: true,
      searchQuery: "",
      maxPriceCents: null,
    });
    expect(hidden.map((x) => x.cardSlug)).toEqual(["active-1"]);

    const shown = filterAndRankBargains(enriched, {
      minL10: 10,
      inSeasonOnly: false,
      hideInactiveOrOut: false,
      searchQuery: "",
      maxPriceCents: null,
    });
    expect(shown.map((x) => x.cardSlug)).toEqual(["active-1", "kp-1"]);
  });
});
