import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { evaluateLiveCraftBoard } from "../../calculators/liveCraftMath";
import type {
  CraftPoolPlayer,
  CraftPoolResult,
  LiveCraftOverlayPayload,
  LiveCraftSnapshot,
} from "../../shared/types";
import { CraftTab } from "./CraftTab";

const POOL_PLAYERS: CraftPoolPlayer[] = [
  {
    playerSlug: "victor-wembanyama",
    playerName: "Victor Wembanyama",
    age: 22,
    positions: ["basketball_center", "basketball_forward"],
    teamName: "San Antonio Spurs",
    teamSlug: "san-antonio-spurs",
    conference: "WEST",
    division: "SOUTHWEST",
    countryCode: "FR",
    gameplayTier: "GOAT",
    starCost: 5.0,
    averageL10: 66,
    qualityTier: "TIER_0",
    availableSupply: 100,
    floorCents: 18500,
    floorCardSlug: "wemby-1",
    marketUrl: "https://sorare.com/nba/cards/wemby-1",
  },
  {
    playerSlug: "nikola-jokic",
    playerName: "Nikola Jokic",
    age: 31,
    positions: ["basketball_center"],
    teamName: "Denver Nuggets",
    teamSlug: "denver-nuggets",
    conference: "WEST",
    division: "NORTHWEST",
    countryCode: "RS",
    gameplayTier: "GOAT",
    starCost: 5.0,
    averageL10: 64,
    qualityTier: "TIER_0",
    availableSupply: 100,
    floorCents: 15000,
    floorCardSlug: "jokic-1",
    marketUrl: "https://sorare.com/nba/cards/jokic-1",
  },
];

const CRAFT_POOL: CraftPoolResult = {
  rarity: "limited",
  currency: "USD",
  computedAt: "2026-12-13T00:00:00Z",
  players: POOL_PLAYERS,
  pricedSlugs: ["victor-wembanyama", "nikola-jokic"],
  fetchedAt: Date.now(),
  fromCache: false,
};

describe("CraftTab", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders live active craft odds, clue balances, best teams, top players, and ruled-out teams", () => {
    const snapshot: LiveCraftSnapshot = {
      rarity: "limited",
      pageUrl: "https://sorare.com/nba/essence/limited",
      userSlug: "pjampjam",
      essenceBalance: 2200,
      activePull: {
        id: "pull-live-1",
        rarity: "limited",
        drawType: "special_star",
        drawName: "Special Star",
        drawDescription: null,
        expiresAt: null,
        refundAmountInShards: 100,
        bestQuality: "TIER_0",
        bestGameplayTier: "GOAT",
        reshuffled: false,
        revealCosts: {},
        cards: [
          {
            index: 0,
            id: "c0",
            picked: false,
            fiftyFiftySelected: true,
            division: "SOUTHWEST",
            divisionLabel: "Southwest",
            position: "basketball_center",
            countryCode: null,
            countryName: null,
            quality: null,
            gameplayTier: null,
            revealedCard: null,
          },
          {
            index: 1,
            id: "c1",
            picked: false,
            fiftyFiftySelected: false,
            division: "NORTHWEST",
            divisionLabel: "Northwest",
            position: "basketball_center",
            countryCode: null,
            countryName: null,
            quality: null,
            gameplayTier: null,
            revealedCard: null,
          },
        ],
      },
      clueBalances: [
        { clueType: "DIVISION", currencyKey: "LIMITED_DIVISION_CRAFT_CLUE", rarity: "limited", amount: 12, cap: 50 },
        { clueType: "FIFTY_FIFTY", currencyKey: "LIMITED_FIFTY_FIFTY_CRAFT_CLUE", rarity: "limited", amount: 5, cap: 25 },
      ],
      promoEvent: { slug: "wntr-shuffle-nba", name: "Snowglobe Shuffle", endDate: "2026-12-31T22:59:00Z" },
      scannedAt: Date.now(),
    };
    const analysis = evaluateLiveCraftBoard(POOL_PLAYERS, snapshot);
    const liveCraft: LiveCraftOverlayPayload = {
      snapshot,
      analysis,
      currency: "USD",
      poolStatus: "ready",
      poolCount: POOL_PLAYERS.length,
      pricedCount: 2,
      updatedAt: Date.now(),
    };

    const html = renderToStaticMarkup(
      <CraftTab
        craftPool={CRAFT_POOL}
        rarity="limited"
        currency="USD"
        isLoading={false}
        isPricing={false}
        collectionNeedSlugs={new Set(["victor-wembanyama"])}
        essenceBalance={2200}
        liveCraft={liveCraft}
        onSyncLiveCraft={() => {}}
        onLoadPool={() => {}}
        onPriceTopCandidates={() => {}}
      />,
    );

    expect(html).toContain("Standard (80%)");
    expect(html).toContain("Full Roster (10%)");
    expect(html).toContain("Full Key (5%)");
    expect(html).toContain("Special Star (5%)");
    expect(html).toContain("Live Draw");
    expect(html).toContain("Div: 12/50");
    expect(html).toContain("50/50: 5/25");
    expect(html).toContain("Best Team Odds");
    expect(html).toContain("Victor Wembanyama");
    expect(html).toContain("Won&#x27;t Be For Sure (0%): 29 / 30 NBA Teams");
    expect(html).toContain("DEN");
    expect(html).toContain("Sync Craft");
  });

  it("renders synced live craft panel even before full pool is loaded and shows Revealed Board in post_pick mode", () => {
    const postSnap: LiveCraftSnapshot = {
      rarity: "limited",
      pageUrl: "https://sorare.com/nba/essence/limited",
      userSlug: "pjampjam",
      essenceBalance: 1200,
      activePull: {
        id: "pull-post-ui",
        rarity: "limited",
        drawType: "standard",
        drawName: "Standard Draw",
        drawDescription: null,
        expiresAt: null,
        refundAmountInShards: 100,
        bestQuality: null,
        bestGameplayTier: null,
        reshuffled: false,
        revealCosts: {},
        cards: [
          {
            index: 0,
            id: "c0",
            picked: true,
            fiftyFiftySelected: null,
            division: null,
            divisionLabel: null,
            position: null,
            countryCode: null,
            countryName: null,
            quality: "TIER_0",
            gameplayTier: "GOAT",
            revealedCard: {
              slug: "wemby-1",
              playerSlug: "victor-wembanyama",
              playerName: "Victor Wembanyama",
              teamSlug: "san-antonio-spurs",
              teamName: "San Antonio Spurs",
              positions: ["basketball_center"],
              seasonYear: 2026,
              serialNumber: 1,
              supply: 1000,
              averageScore: 66,
            },
          },
          {
            index: 1,
            id: "c1",
            picked: false,
            fiftyFiftySelected: null,
            division: null,
            divisionLabel: null,
            position: null,
            countryCode: null,
            countryName: null,
            quality: "TIER_0",
            gameplayTier: "GOAT",
            revealedCard: {
              slug: "jokic-1",
              playerSlug: "nikola-jokic",
              playerName: "Nikola Jokic",
              teamSlug: "denver-nuggets",
              teamName: "Denver Nuggets",
              positions: ["basketball_center"],
              seasonYear: 2026,
              serialNumber: 2,
              supply: 1000,
              averageScore: 64,
            },
          },
        ],
      },
      clueBalances: [],
      promoEvent: null,
      scannedAt: Date.now(),
    };
    const postAnalysis = evaluateLiveCraftBoard(POOL_PLAYERS, postSnap);
    const liveCraft: LiveCraftOverlayPayload = {
      snapshot: postSnap,
      analysis: postAnalysis,
      currency: "USD",
      poolStatus: "ready",
      poolCount: 2,
      pricedCount: 2,
      updatedAt: Date.now(),
    };

    const html = renderToStaticMarkup(
      <CraftTab
        craftPool={null}
        rarity="limited"
        currency="USD"
        isLoading={false}
        isPricing={false}
        collectionNeedSlugs={new Set()}
        liveCraft={liveCraft}
        onSyncLiveCraft={() => {}}
        onLoadPool={() => {}}
        onPriceTopCandidates={() => {}}
      />,
    );

    expect(html).toContain("Post-Pick");
    expect(html).toContain("Revealed Board Cards");
    expect(html).toContain("Victor Wembanyama");
    expect(html).toContain("Nikola Jokic");
    expect(html).toContain("PICKED");
    expect(html).not.toContain("Won&#x27;t Be For Sure (0%): 30 / 30 NBA Teams");
    expect(html).toContain("Open Craft");
  });

  it("renders dynamic 20% Refund, auto-detected event countdowns, other-Essence timers, and unknown future clues", () => {
    vi.useFakeTimers();
    const nowMs = Date.UTC(2026, 11, 13, 12, 0, 0);
    vi.setSystemTime(nowMs);
    const futureMs = nowMs + 4 * 86_400_000 + 3_600_000;
    const snap: LiveCraftSnapshot = {
      rarity: "limited",
      pageUrl: "https://sorare.com/nba/essence/limited",
      userSlug: "pjampjam",
      essenceBalance: 1211,
      activePull: {
        id: "pull-dyn",
        rarity: "limited",
        drawType: "standard",
        drawName: "Standard",
        drawDescription: null,
        expiresAt: null,
        refundAmountInShards: 200,
        bestQuality: null,
        bestGameplayTier: null,
        reshuffled: false,
        revealCosts: {},
        cards: [
          {
            index: 0,
            id: "c0",
            picked: true,
            fiftyFiftySelected: null,
            division: null,
            divisionLabel: null,
            position: null,
            countryCode: null,
            countryName: null,
            quality: "TIER_0",
            gameplayTier: "GOAT",
            revealedCard: {
              slug: "wemby-1",
              playerSlug: "victor-wembanyama",
              playerName: "Victor Wembanyama",
              teamSlug: "san-antonio-spurs",
              teamName: "San Antonio Spurs",
              positions: ["basketball_center"],
              seasonYear: 2026,
              serialNumber: 1,
              supply: 1000,
              averageScore: 66,
            },
          },
        ],
      },
      clueBalances: [
        { clueType: "DIVISION", currencyKey: "LIMITED_DIVISION_CRAFT_CLUE", rarity: "limited", amount: 10, cap: 50 },
      ],
      extraClues: [
        {
          key: "AGE_RANGE",
          label: "Age Range",
          currencyKey: "LIMITED_AGE_RANGE_CRAFT_CLUE",
          rarity: "limited",
          amount: 15,
          cap: 50,
          clueCost: 8,
          essenceCost: 400,
        },
      ],
      promoEvent: {
        slug: "wntr-shuffle-nba",
        name: "WNTR SHUFFLE",
        endDate: new Date(futureMs).toISOString(),
        rarities: "all",
      },
      promoEvents: [
        {
          slug: "wntr-shuffle-nba",
          name: "WNTR SHUFFLE",
          endDate: new Date(futureMs).toISOString(),
          rarities: "all",
        },
        {
          slug: "rare-bonus-nba",
          name: "Rare Bonus",
          endDate: new Date(futureMs).toISOString(),
          rarities: ["rare"],
        },
      ],
      chestsByRarity: {
        limited: { rarity: "limited", balance: 1211 },
        rare: { rarity: "rare", balance: 600 },
        common: {
          rarity: "common",
          balance: 300,
          cardSetName: "Divination",
          cardSetEndDate: new Date(futureMs).toISOString(),
        },
      },
      scannedAt: Date.now(),
    };

    const analysis = evaluateLiveCraftBoard(POOL_PLAYERS, snap);
    const liveCraft: LiveCraftOverlayPayload = {
      snapshot: snap,
      analysis,
      currency: "USD",
      poolStatus: "ready",
      poolCount: 2,
      pricedCount: 2,
      updatedAt: Date.now(),
    };

    const html = renderToStaticMarkup(
      <CraftTab
        craftPool={CRAFT_POOL}
        rarity="limited"
        currency="USD"
        isLoading={false}
        isPricing={false}
        collectionNeedSlugs={new Set()}
        liveCraft={liveCraft}
        onSyncLiveCraft={() => {}}
        onLoadPool={() => {}}
        onPriceTopCandidates={() => {}}
      />,
    );

    expect(html).toContain(`${(1211).toLocaleString()}E`);
    expect(html).toContain("20% Refund (+200E)");
    expect(html).toContain("20% Essence Refund Rule");
    expect(html).not.toContain("10% Refund");
    expect(html).toContain("Age Range: 15/50");
    expect(html).toContain("WNTR SHUFFLE");
    expect(html).toContain("4d 1h left");
    expect(html).toContain("Rare Bonus");
    expect(html).toContain("Set (Divination)");
  });

  it("renders Snowglobe Decision Advisor verdict, upgrade odds, board avg, and top target", () => {
    const snap: LiveCraftSnapshot = {
      rarity: "limited",
      pageUrl: "https://sorare.com/nba/essence/limited",
      userSlug: "pjampjam",
      essenceBalance: 0,
      activePull: {
        id: "pull-sg-ui",
        rarity: "limited",
        drawType: "standard",
        drawName: "Standard",
        drawDescription: null,
        expiresAt: null,
        refundAmountInShards: 200,
        bestQuality: null,
        bestGameplayTier: null,
        reshuffled: false,
        canReshuffle: true,
        revealCosts: {},
        cards: [
          {
            index: 0,
            id: "c0",
            picked: true,
            fiftyFiftySelected: null,
            division: null,
            divisionLabel: null,
            position: null,
            countryCode: null,
            countryName: null,
            quality: "TIER_5",
            gameplayTier: "DNP",
            revealedCard: {
              slug: "maliq-1",
              playerSlug: "maliq-brown",
              playerName: "Maliq Brown",
              teamSlug: "san-antonio-spurs",
              teamName: "San Antonio Spurs",
              positions: ["basketball_forward"],
              seasonYear: 2026,
              serialNumber: 100,
              supply: 1000,
              averageScore: 1,
            },
          },
          {
            index: 1,
            id: "c1",
            picked: false,
            fiftyFiftySelected: null,
            division: null,
            divisionLabel: null,
            position: null,
            countryCode: null,
            countryName: null,
            quality: "TIER_1",
            gameplayTier: "STAR_PLUS",
            revealedCard: {
              slug: "donovan-1",
              playerSlug: "donovan-mitchell",
              playerName: "Donovan Mitchell",
              teamSlug: "cleveland-cavaliers",
              teamName: "Cleveland Cavaliers",
              positions: ["basketball_guard"],
              seasonYear: 2026,
              serialNumber: 200,
              supply: 1000,
              averageScore: 43,
            },
          },
          {
            index: 2,
            id: "c2",
            picked: false,
            fiftyFiftySelected: null,
            division: null,
            divisionLabel: null,
            position: null,
            countryCode: null,
            countryName: null,
            quality: "TIER_2",
            gameplayTier: "IMPACT",
            revealedCard: {
              slug: "mikal-1",
              playerSlug: "mikal-bridges",
              playerName: "Mikal Bridges",
              teamSlug: "new-york-knicks",
              teamName: "New York Knicks",
              positions: ["basketball_forward"],
              seasonYear: 2026,
              serialNumber: 300,
              supply: 1000,
              averageScore: 31,
            },
          },
        ],
      },
      clueBalances: [],
      promoEvent: {
        slug: "wntr-shuffle-nba",
        name: "WNTR SHUFFLE",
        endDate: new Date(Date.now() + 86_400_000).toISOString(),
        rarities: "all",
      },
      scannedAt: Date.now(),
    };
    const analysis = evaluateLiveCraftBoard(POOL_PLAYERS, snap);
    const liveCraft: LiveCraftOverlayPayload = {
      snapshot: snap,
      analysis,
      currency: "USD",
      poolStatus: "ready",
      poolCount: POOL_PLAYERS.length,
      pricedCount: 2,
      updatedAt: Date.now(),
    };

    const html = renderToStaticMarkup(
      <CraftTab
        craftPool={CRAFT_POOL}
        rarity="limited"
        currency="USD"
        isLoading={false}
        isPricing={false}
        collectionNeedSlugs={new Set()}
        liveCraft={liveCraft}
        onSyncLiveCraft={() => {}}
        onLoadPool={() => {}}
        onPriceTopCandidates={() => {}}
      />,
    );

    expect(html).toContain("Use Snowglobe");
    expect(html).toContain("Upgrade Odds");
    expect(html).toContain("Donovan Mitchell");
    expect(html).toContain("50.0%");
    expect(html).toContain("UPGRADE");
  });
});
