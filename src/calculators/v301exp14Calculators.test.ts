import { describe, expect, it } from "vitest";
import {
  buildWrappedSummary,
  isTimestampInWrappedPeriod,
  resolveCommonPullOdds,
  WRAPPED_ANNUAL_PALETTES,
} from "./wrappedMath";
import {
  isPerCardScrapSelectButtonText,
  isScrapConfirmationButtonText,
  isScrapSelectionBarText,
} from "../content/sorareDomParser";
import type {
  GalleryCard,
  ProProgressRecord,
  SetPackInfo,
  SquadSnapshot,
  WrappedActivityLedger,
} from "../shared/types";

function makeCard(overrides: Partial<GalleryCard> = {}): GalleryCard {
  return {
    slug: "nikola-jokic-2026-limited-12",
    rarity: "limited",
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 4,
    xp: 2400,
    powerMultiplier: 1.07,
    powerBreakdown: { xp: 0.02, season: 0.05, collection: 0, scarcity: 0 },
    teamName: "Denver Nuggets",
    teamSlug: "denver-nuggets",
    playerSlug: "nikola-jokic",
    playerName: "Nikola Jokic",
    pictureUrl: "https://assets.sorare.com/jokic.png",
    positions: ["basketball_center"],
    l10: 54.2,
    l5: 57.1,
    sorareClassicProjected: 55,
    sorareDailyProjected: 55,
    starCost: 5,
    ...overrides,
  };
}

describe("v3.0.1-exp14 Set Scrap Safety & Per-Card Button Matching", () => {
  it("strictly identifies bottom-middle confirmation buttons and rejects them from per-card selection", () => {
    expect(isScrapConfirmationButtonText("Scrap 5 cards")).toBe(true);
    expect(isScrapConfirmationButtonText("Scrap (3)")).toBe(true);
    expect(isScrapConfirmationButtonText("Scrap for 250 Essence")).toBe(true);
    expect(isScrapConfirmationButtonText("Scrap 2 cards for 90 Essence")).toBe(true);
    expect(isScrapConfirmationButtonText("Confirm Scrap")).toBe(true);
    expect(isScrapConfirmationButtonText("Scrap all")).toBe(true);
    expect(isScrapConfirmationButtonText("Scrap +45")).toBe(true);
    expect(isScrapConfirmationButtonText("Scrap 1")).toBe(true);
    expect(isScrapConfirmationButtonText("Select to scrap")).toBe(false);
    expect(isScrapConfirmationButtonText("Select")).toBe(false);

    // Per-card big buttons below cards (including optional single-card "+45E" preview)
    expect(isPerCardScrapSelectButtonText("Select to scrap", false)).toBe(true);
    expect(isPerCardScrapSelectButtonText("Select for scrapping", false)).toBe(true);
    expect(isPerCardScrapSelectButtonText("Select to scrap +45E", false)).toBe(true);
    expect(isPerCardScrapSelectButtonText("Select (+25 Essence)", true)).toBe(true);
    expect(isPerCardScrapSelectButtonText("Select", true)).toBe(true);
    expect(isPerCardScrapSelectButtonText("Select card", true)).toBe(true);
    expect(isPerCardScrapSelectButtonText("Select", false)).toBe(false);

    // Must ALWAYS reject confirmation & deselection labels
    expect(isPerCardScrapSelectButtonText("Scrap for 250 Essence", true)).toBe(false);
    expect(isPerCardScrapSelectButtonText("Scrap 3 cards", true)).toBe(false);
    expect(isPerCardScrapSelectButtonText("Scrap (3)", true)).toBe(false);
    expect(isPerCardScrapSelectButtonText("Selected", true)).toBe(false);
    expect(isPerCardScrapSelectButtonText("Deselect", true)).toBe(false);
    expect(isPerCardScrapSelectButtonText("Clear selection", true)).toBe(false);

    // Bottom-middle multi-select bar detection
    expect(isScrapSelectionBarText("1 card selected")).toBe(true);
    expect(isScrapSelectionBarText("Scrap for 45 Essence")).toBe(true);
    expect(isScrapSelectionBarText("Deselect all")).toBe(true);
    expect(isScrapSelectionBarText("Clear selection")).toBe(true);
  });
});

describe("v3.0.1-exp14 Wrapped Overhaul (Zero Vice City Text, Activity Ledger, XP/Vault, Common/Set & Teasers)", () => {
  it("contains zero Vice City text across all annual palettes and built Wrapped summaries", () => {
    for (const pal of WRAPPED_ANNUAL_PALETTES) {
      expect(pal.name.toLowerCase()).not.toContain("vice city");
      expect(pal.editionLabel.toLowerCase()).not.toContain("vice city");
      expect(pal.tagline.toLowerCase()).not.toContain("vice city");
    }

    const summary = buildWrappedSummary({
      mode: "year_end",
      username: "pjampjam",
      seasonYear: 2026,
      wrappedYear: 2026,
      progressHistory: [],
      galleryCards: [makeCard()],
    });
    expect(JSON.stringify(summary).toLowerCase()).not.toContain("vice city");
    for (const slide of summary.slides) {
      expect(slide.teaserLine.trim().length).toBeGreaterThan(10);
    }
  });

  it("computes period-specific Essence earned, XP drained, most boosted, sealed vault, biggest sale/purchase, best craft, favorite team this season, wildcard, and Common/Set arcade stats", () => {
    const nov2026 = Date.UTC(2026, 10, 15);
    const prevYear = Date.UTC(2025, 2, 10);

    expect(isTimestampInWrappedPeriod(nov2026, "year_end", 2026, 2026)).toBe(true);
    expect(isTimestampInWrappedPeriod(prevYear, "year_end", 2026, 2026)).toBe(false);
    expect(isTimestampInWrappedPeriod(nov2026, "regular_season", 2026, 2026)).toBe(true);

    const galleryCards: GalleryCard[] = [
      makeCard({
        slug: "jokic-2026-limited-1",
        playerSlug: "nikola-jokic",
        playerName: "Nikola Jokic",
        teamSlug: "denver-nuggets",
        teamName: "Denver Nuggets",
        seasonYear: 2026,
        rarity: "limited",
        grade: 9,
        xp: 18500,
        powerMultiplier: 1.145,
        powerBreakdown: { xp: 0.045, season: 0.05, collection: 0.05, scarcity: 0 },
        l10: 55.4,
        l5: 58.0,
        starCost: 5,
        lowestAskCents: 4500,
      }),
      makeCard({
        slug: "murray-2026-rare-2",
        playerSlug: "jamal-murray",
        playerName: "Jamal Murray",
        teamSlug: "denver-nuggets",
        teamName: "Denver Nuggets",
        seasonYear: 2026,
        rarity: "rare",
        grade: 5,
        xp: 5200,
        powerMultiplier: 1.18,
        powerBreakdown: { xp: 0.03, season: 0.05, collection: 0.05, scarcity: 0.05 },
        l10: 36.0,
        l5: 38.2,
        starCost: 3.5,
        lowestAskCents: 8200,
        acquisitionType: "CRAFT",
      }),
      makeCard({
        slug: "sleeper-2026-limited-3",
        playerSlug: "dyson-daniels",
        playerName: "Dyson Daniels",
        teamSlug: "atlanta-hawks",
        teamName: "Atlanta Hawks",
        seasonYear: 2026,
        rarity: "limited",
        grade: 2,
        xp: 900,
        powerMultiplier: 1.05,
        l10: 26.5,
        l5: 34.0,
        starCost: 2,
        sealed: true,
        sealingPoints: 20,
      }),
      makeCard({
        slug: "caruso-2026-super-rare-4",
        playerSlug: "alex-caruso",
        playerName: "Alex Caruso",
        teamSlug: "oklahoma-city-thunder",
        teamName: "Oklahoma City Thunder",
        seasonYear: 2026,
        rarity: "super_rare",
        grade: 1,
        xp: 400,
        powerMultiplier: 1.02,
        l10: 24.5,
        l5: 32.0,
        starCost: 2,
      }),
      makeCard({
        slug: "jokic-2025-limited-99",
        playerSlug: "nikola-jokic",
        playerName: "Nikola Jokic",
        teamSlug: "denver-nuggets",
        teamName: "Denver Nuggets",
        seasonYear: 2025,
        rarity: "limited",
        grade: 4,
        xp: 3100,
        powerMultiplier: 1.04,
        l10: 55.4,
        l5: 58.0,
        starCost: 5,
      }),
      makeCard({
        slug: "wemby-2026-common-holo",
        playerSlug: "victor-wembanyama",
        playerName: "Victor Wembanyama",
        teamSlug: "san-antonio-spurs",
        teamName: "San Antonio Spurs",
        seasonYear: 2026,
        rarity: "common",
        cardEditionName: "divination_holo_base",
        gameplayTier: "GOAT",
        starCost: 5,
        l10: 52.0,
        l5: 55.0,
        xp: 0,
        powerMultiplier: 1.2,
      }),
      makeCard({
        slug: "bench-2026-common-std",
        playerSlug: "dean-wade",
        playerName: "Dean Wade",
        teamSlug: "cleveland-cavaliers",
        teamName: "Cleveland Cavaliers",
        seasonYear: 2026,
        rarity: "common",
        cardEditionName: "divination_standard_base",
        gameplayTier: "ROSTER",
        starCost: 2,
        l10: 15.0,
        xp: 0,
        powerMultiplier: 1.0,
      }),
    ];

    const ledger: WrappedActivityLedger = {
      username: "pjampjam",
      lastSyncedAtMs: nov2026,
      syncedWithAuth: "oauth",
      acquisitions: [
        {
          cardSlug: "jokic-2026-limited-1",
          playerSlug: "nikola-jokic",
          playerName: "Nikola Jokic",
          teamSlug: "denver-nuggets",
          rarity: "limited",
          seasonYear: 2026,
          acquiredAtMs: nov2026,
          acquiredPriceCents: 6200,
          acquisitionType: "auction",
          currentFloorCents: 7500,
          currency: "EUR",
        },
        {
          cardSlug: "murray-2026-rare-2",
          playerSlug: "jamal-murray",
          playerName: "Jamal Murray",
          teamSlug: "denver-nuggets",
          rarity: "rare",
          seasonYear: 2026,
          acquiredAtMs: nov2026,
          acquiredPriceCents: 0,
          acquisitionType: "craft",
          currentFloorCents: 8200,
          currency: "EUR",
        },
      ],
      sales: [
        {
          id: "sale-1",
          cardSlug: "sga-2026-rare-5",
          playerName: "Shai Gilgeous-Alexander",
          rarity: "rare",
          priceCents: 14500,
          currency: "EUR",
          soldAtMs: nov2026,
        },
      ],
      essenceEarnedEvents: [
        { timestampMs: nov2026, rarity: "limited", delta: 650, source: "balance_sync" },
        { timestampMs: nov2026, rarity: "common", delta: 320, source: "scrap" },
        { timestampMs: prevYear, rarity: "limited", delta: 999, source: "balance_sync" },
      ],
      xpSnapshots: {
        "jokic-2026-limited-1": {
          cardSlug: "jokic-2026-limited-1",
          playerSlug: "nikola-jokic",
          playerName: "Nikola Jokic",
          rarity: "limited",
          initialXp: 12000,
          latestXp: 18500,
          latestGrade: 9,
          firstSeenMs: nov2026 - 86_400_000,
          updatedAtMs: nov2026,
        },
      },
      squadStages: [
        {
          key: "hoopers:450:w1",
          squadName: "Hoopers",
          target: 450,
          state: "CLAIMED",
          minimumLineups: 3,
          myRank: 1,
          carriedStage: true,
          recordedAtMs: nov2026,
        },
        {
          key: "hoopers:580:w1",
          squadName: "Hoopers",
          target: 580,
          state: "CLAIMED",
          minimumLineups: 3,
          myRank: 2,
          carriedStage: true,
          recordedAtMs: nov2026,
        },
      ],
      soloRecord: {
        highestLevel: 5,
        highestTarget: 270,
        stagesWon: 5,
        updatedAtMs: nov2026,
      },
      scrapEvents: [{ timestampMs: nov2026, count: 14, essence: 320 }],
    };

    const livePack: SetPackInfo = {
      slug: "divination-nba-bronze-pack",
      title: "Divination Bronze Pack",
      price: 1000,
      currency: "COMMON_ESSENCE",
      category: null,
      endDate: null,
      cardsCount: 4,
      slots: [
        [{ tier: "ROSTER", basisPoints: 5000 }],
        [{ tier: "GOAT", basisPoints: 10 }],
      ],
    };

    const history: ProProgressRecord[] = [
      {
        lineupId: "l1",
        fixtureSlug: "nba-2026-gw-1",
        leaderboardSlug: "champion",
        leaderboardName: "Champion",
        rank: 15,
        score: 265.5,
        totalEntries: 1000,
        paidPlaces: 500,
        cashPlaces: 50,
        updatedAt: nov2026,
      },
    ];

    const summary = buildWrappedSummary({
      mode: "year_end",
      username: "pjampjam",
      seasonYear: 2026,
      wrappedYear: 2026,
      progressHistory: history,
      galleryCards,
      activityLedger: ledger,
      setPacks: [livePack],
      essenceByRarity: { limited: 900, rare: 150, super_rare: 0, unique: 0 },
      commonEssence: 400,
      currency: "EUR",
    });

    // Period-filtered Essence earned (excludes prevYear 999)
    expect(summary.activityStats.essenceEarnedInPeriod).toBe(970);
    expect(summary.activityStats.totalEssenceEarnedAllTime).toBe(1969);
    expect(summary.activityStats.biggestSale?.playerName).toBe("Shai Gilgeous-Alexander");
    expect(summary.activityStats.biggestSale?.priceCents).toBe(14500);
    expect(summary.activityStats.biggestPurchase?.playerName).toBe("Nikola Jokic");
    expect(summary.activityStats.biggestPurchase?.priceCents).toBe(6200);
    expect(summary.activityStats.bestCraft?.playerName).toBe("Jamal Murray");
    expect(summary.activityStats.cardsCraftedCount).toBe(1);
    expect(summary.activityStats.cardsBoughtCount).toBe(1);
    expect(summary.activityStats.cardsSoldCount).toBe(1);

    // XP & Vault
    expect(summary.xpVaultStats.mostXpDrainedCard?.playerName).toBe("Nikola Jokic");
    expect(summary.xpVaultStats.mostXpDrainedCard?.xp).toBe(18500);
    expect(summary.xpVaultStats.xpGainedInPeriod).toBe(6500);
    expect(summary.xpVaultStats.mostBoostedCard?.playerName).toBe("Jamal Murray");
    expect(summary.xpVaultStats.mostBoostedCard?.totalBoostPct).toBe(18);
    expect(summary.xpVaultStats.sealedCardsCount).toBe(1);
    expect(summary.xpVaultStats.totalSealingPoints).toBe(20);
    expect(summary.xpVaultStats.topSealedCard?.playerName).toBe("Dyson Daniels");

    // Rarity breakdown
    expect(summary.rarityBreakdown).toMatchObject({
      limited: 3,
      rare: 1,
      common: 2,
      setHolo: 1,
      setStandard: 1,
    });

    // Identity: Favorite Team This Season, Favorite Player (2 copies of Jokic),
    // Wildcard skips sealed Dyson Daniels and picks active Alex Caruso (+7.5 L5 surge)
    expect(summary.identityStats.seasonFavoriteTeamSlug).toBe("denver-nuggets");
    expect(summary.identityStats.seasonFavoriteTeamCount).toBe(2);
    expect(summary.identityStats.favoritePlayer?.playerName).toBe("Nikola Jokic");
    expect(summary.identityStats.favoritePlayer?.copiesOwned).toBe(2);
    expect(summary.identityStats.wildcardPlayer?.playerName).toBe("Alex Caruso");
    expect(summary.identityStats.wildcardPlayer?.surgeDelta).toBe(7.5);

    // Common / Set Arcade: Scraps, Squad #1 & Carries, Biggest Solo, Best Common Pull & Odds
    expect(summary.commonSetStats.scrappedCardsCount).toBe(14);
    expect(summary.commonSetStats.scrappedEssenceTotal).toBe(320);
    expect(summary.commonSetStats.squadFirstPlaceCount).toBe(1);
    expect(summary.commonSetStats.squadCarriedCount).toBe(2);
    expect(summary.commonSetStats.biggestSoloLevel).toBe(5);
    expect(summary.commonSetStats.biggestSoloTarget).toBe(270);
    expect(summary.commonSetStats.bestCommonPull?.playerName).toBe("Victor Wembanyama");
    expect(summary.commonSetStats.bestCommonPull?.edition).toBe("Holo");
    expect(summary.commonSetStats.bestCommonPull?.oddsPct).toBe(0.5);
    expect(summary.commonSetStats.bestCommonPull?.oddsLabel).toContain("0.1%");
  });

  it("falls back to live SquadSnapshot when ledger has no squadStages yet and computes Legendary pull odds", () => {
    const squadSnap: SquadSnapshot = {
      squadName: "Splash Bros",
      membersCount: 8,
      maxMembersCount: 10,
      captainSlug: "pjampjam",
      members: [],
      scannedAt: Date.now(),
      steps: [
        {
          state: "CLAIMED",
          target: 650,
          totalLineups: 5,
          minimumLineups: 3,
          totalScore: 712,
          lineupUsers: [
            { slug: "pjampjam", nickname: "pjampjam" },
            { slug: "mate2", nickname: "mate2" },
          ],
        },
      ],
    };

    const legendaryCommon = makeCard({
      slug: "curry-2026-common-legendary",
      playerName: "Stephen Curry",
      rarity: "common",
      cardEditionName: "divination_legendary_base",
      gameplayTier: "GOAT",
      starCost: 5,
    });
    const odds = resolveCommonPullOdds(legendaryCommon);
    expect(odds.edition).toBe("Legendary");
    expect(odds.oddsPct).toBe(1.0);

    const summary = buildWrappedSummary({
      mode: "regular_season",
      username: "pjampjam",
      progressHistory: [],
      galleryCards: [legendaryCommon],
      squadSnapshot: squadSnap,
    });
    expect(summary.commonSetStats.squadFirstPlaceCount).toBe(1);
    expect(summary.commonSetStats.squadCarriedCount).toBe(1);
    expect(summary.commonSetStats.bestCommonPull?.edition).toBe("Legendary");
  });

  it("filters XP gain, Squad stages, and dated crafts by Wrapped period, and ranks rarer 5-star Standard pulls above 1-star Shiny pulls", () => {
    const nov2026 = Date.UTC(2026, 10, 15);
    const feb2025 = Date.UTC(2025, 1, 15);

    const galleryCards: GalleryCard[] = [
      makeCard({
        slug: "old-craft-2025",
        playerName: "Old Craft",
        seasonYear: 2025,
        xp: 5000,
        acquisitionType: "CRAFT",
      }),
      makeCard({
        slug: "new-craft-2026",
        playerName: "New Craft",
        seasonYear: 2026,
        xp: 4000,
        acquisitionType: "CRAFT",
      }),
      makeCard({
        slug: "icon-std-5star",
        playerName: "Nikola Jokic",
        rarity: "common",
        cardEditionName: "divination_standard_base",
        gameplayTier: "GOAT",
        starCost: 5,
        l10: 55,
      }),
      makeCard({
        slug: "dnp-shiny-1star",
        playerName: "Bench Shiny",
        rarity: "common",
        cardEditionName: "divination_shiny_base",
        gameplayTier: "DNP",
        starCost: 1,
        l10: 8,
      }),
    ];

    const ledger: WrappedActivityLedger = {
      username: "pjampjam",
      lastSyncedAtMs: nov2026,
      syncedWithAuth: "oauth",
      acquisitions: [
        {
          cardSlug: "old-craft-2025",
          playerSlug: "old-craft",
          playerName: "Old Craft",
          teamSlug: "denver-nuggets",
          rarity: "limited",
          seasonYear: 2025,
          acquiredAtMs: feb2025,
          acquiredPriceCents: 0,
          acquisitionType: "craft",
          currentFloorCents: 9900,
          currency: "EUR",
        },
        {
          cardSlug: "new-craft-2026",
          playerSlug: "new-craft",
          playerName: "New Craft",
          teamSlug: "denver-nuggets",
          rarity: "limited",
          seasonYear: 2026,
          acquiredAtMs: nov2026,
          acquiredPriceCents: 0,
          acquisitionType: "craft",
          currentFloorCents: 3000,
          currency: "EUR",
        },
      ],
      sales: [],
      essenceEarnedEvents: [],
      xpSnapshots: {
        "old-craft-2025": {
          cardSlug: "old-craft-2025",
          playerSlug: "old-craft",
          playerName: "Old Craft",
          rarity: "limited",
          initialXp: 1000,
          latestXp: 5000,
          latestGrade: 5,
          firstSeenMs: feb2025,
          updatedAtMs: feb2025,
        },
        "new-craft-2026": {
          cardSlug: "new-craft-2026",
          playerSlug: "new-craft",
          playerName: "New Craft",
          rarity: "limited",
          initialXp: 2500,
          latestXp: 4000,
          latestGrade: 4,
          firstSeenMs: nov2026 - 86_400_000,
          updatedAtMs: nov2026,
        },
      },
      squadStages: [
        {
          key: "old:450:w1",
          squadName: "Hoopers",
          target: 450,
          state: "CLAIMED",
          minimumLineups: 3,
          myRank: 1,
          carriedStage: true,
          recordedAtMs: feb2025,
        },
        {
          key: "new:580:w2",
          squadName: "Hoopers",
          target: 580,
          state: "CLAIMED",
          minimumLineups: 3,
          myRank: 1,
          carriedStage: true,
          recordedAtMs: nov2026,
        },
      ],
      soloRecord: null,
      scrapEvents: [],
    };

    const summary = buildWrappedSummary({
      mode: "year_end",
      username: "pjampjam",
      seasonYear: 2026,
      wrappedYear: 2026,
      progressHistory: [],
      galleryCards,
      activityLedger: ledger,
    });

    // Only 2026 craft, 2026 XP gain (1500, not +4000 from 2025), and 2026 Squad stage counted
    expect(summary.activityStats.cardsCraftedCount).toBe(1);
    expect(summary.activityStats.bestCraft?.playerName).toBe("New Craft");
    expect(summary.xpVaultStats.xpGainedInPeriod).toBe(1500);
    expect(summary.commonSetStats.squadFirstPlaceCount).toBe(1);
    expect(summary.commonSetStats.squadStagesTracked).toBe(1);
    // 5-star Icon Standard (0.1% odds) beats 1-star Reserve Shiny (1.0% odds)
    expect(summary.commonSetStats.bestCommonPull?.playerName).toBe("Nikola Jokic");
    expect(summary.commonSetStats.bestCommonPull?.oddsPct).toBe(0.1);
  });

  it("excludes sealed and 0-game-this-season players (e.g. John Konchar) from MVP, Favorite Player, and Wildcard, and tracks bestCraftByRarity", () => {
    const summary = buildWrappedSummary({
      mode: "year_end",
      username: "pjampjam",
      seasonYear: 2026,
      wrappedYear: 2026,
      progressHistory: [],
      galleryCards: [
        makeCard({
          slug: "konchar-sealed",
          playerSlug: "john-konchar",
          playerName: "John Konchar",
          rarity: "limited",
          sealed: true,
          seasonGamesPlayed: 0,
          starCost: 2,
          l10: 46,
          l5: 46,
        }),
        makeCard({
          slug: "konchar-sealed-2",
          playerSlug: "john-konchar",
          playerName: "John Konchar",
          rarity: "limited",
          sealed: true,
          seasonGamesPlayed: 0,
          starCost: 2,
          l10: 46,
        }),
        makeCard({
          slug: "lopez-limited",
          playerSlug: "brook-lopez",
          playerName: "Brook Lopez",
          rarity: "limited",
          sealed: false,
          seasonGamesPlayed: 15,
          starCost: 3,
          l10: 31,
          acquisitionType: "CARDS_FACTORY",
          lowestAskCents: 1800,
        }),
        makeCard({
          slug: "gordon-rare",
          playerSlug: "aaron-gordon",
          playerName: "Aaron Gordon",
          rarity: "rare",
          sealed: false,
          seasonGamesPlayed: 14,
          starCost: 2.5,
          l10: 27,
          l5: 34,
          acquisitionType: "CARDS_FACTORY",
          lowestAskCents: 7500,
        }),
      ],
    });

    expect(summary.mvpCardName).toBe("Brook Lopez");
    expect(summary.identityStats.favoritePlayer?.playerName).toBe("Brook Lopez");
    expect(summary.identityStats.wildcardPlayer?.playerName).toBe("Aaron Gordon");
    expect(summary.activityStats.bestCraftByRarity.limited?.playerName).toBe("Brook Lopez");
    expect(summary.activityStats.bestCraftByRarity.limited?.count).toBe(1);
    expect(summary.activityStats.bestCraftByRarity.rare?.playerName).toBe("Aaron Gordon");
    expect(summary.activityStats.bestCraftByRarity.rare?.count).toBe(1);
  });
});
