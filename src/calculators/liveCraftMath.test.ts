import { describe, expect, it } from "vitest";
import { NBA_GAMEPLAY_TIER_META } from "../shared/constants";
import type {
  CraftPoolPlayer,
  LiveCraftCard,
  LiveCraftClueType,
  LiveCraftSnapshot,
} from "../shared/types";
import {
  classifyLiveCraftDrawType,
  computeEffectiveTierDistribution,
  evaluateLiveCraftBoard,
  formatCraftEventCountdown,
  getCraftEventsForRarity,
  getOtherRarityCraftHighlights,
  normalizeNbaDivision,
  normalizeNbaGameplayTier,
  normalizeNbaPosition,
} from "./liveCraftMath";

function makePlayer(overrides: Partial<CraftPoolPlayer>): CraftPoolPlayer {
  return {
    playerSlug: "p-default",
    playerName: "Default Player",
    age: 24,
    positions: ["basketball_guard"],
    teamName: "San Antonio Spurs",
    teamSlug: "san-antonio-spurs",
    conference: "WEST",
    division: "SOUTHWEST",
    countryCode: "US",
    gameplayTier: "ROSTER",
    starCost: 2.0,
    averageL10: 25,
    qualityTier: "TIER_4",
    availableSupply: 100,
    floorCents: 200,
    floorCardSlug: "p-default-card",
    marketUrl: "https://sorare.com/nba/cards/p-default-card",
    ...overrides,
  };
}

function makeCard(index: number, overrides: Partial<LiveCraftCard> = {}): LiveCraftCard {
  return {
    index,
    id: `card-${index}`,
    picked: false,
    fiftyFiftySelected: null,
    division: null,
    divisionLabel: null,
    position: null,
    countryCode: null,
    countryName: null,
    quality: null,
    gameplayTier: null,
    revealedCard: null,
    ...overrides,
  };
}

const SAMPLE_POOL: CraftPoolPlayer[] = [
  makePlayer({
    playerSlug: "victor-wembanyama",
    playerName: "Victor Wembanyama",
    teamSlug: "san-antonio-spurs",
    teamName: "San Antonio Spurs",
    division: "SOUTHWEST",
    positions: ["basketball_center", "basketball_forward"],
    gameplayTier: "GOAT",
    starCost: 5.0,
    qualityTier: "TIER_0",
    averageL10: 66,
    availableSupply: 100,
    floorCents: 18000,
  }),
  makePlayer({
    playerSlug: "nikola-jokic",
    playerName: "Nikola Jokic",
    teamSlug: "denver-nuggets",
    teamName: "Denver Nuggets",
    division: "NORTHWEST",
    positions: ["basketball_center"],
    gameplayTier: "GOAT",
    starCost: 5.0,
    qualityTier: "TIER_0",
    averageL10: 64,
    availableSupply: 100,
    floorCents: 15000,
  }),
  makePlayer({
    playerSlug: "kawhi-leonard",
    playerName: "Kawhi Leonard",
    teamSlug: "la-clippers", // alias should canonicalize to los-angeles-clippers
    teamName: "LA Clippers",
    division: "PACIFIC",
    positions: ["basketball_forward"],
    gameplayTier: "STAR_PLUS",
    starCost: 4.5,
    qualityTier: "TIER_1",
    averageL10: 49,
    availableSupply: 100,
    floorCents: 6500,
  }),
  makePlayer({
    playerSlug: "jayson-tatum",
    playerName: "Jayson Tatum",
    teamSlug: "boston-celtics",
    teamName: "Boston Celtics",
    division: "ATLANTIC",
    positions: ["basketball_forward"],
    gameplayTier: "STAR",
    starCost: 4.0,
    qualityTier: "TIER_1",
    averageL10: 47,
    availableSupply: 100,
    floorCents: 5200,
  }),
  makePlayer({
    playerSlug: "darius-garland",
    playerName: "Darius Garland",
    teamSlug: "cleveland-cavaliers",
    teamName: "Cleveland Cavaliers",
    division: "CENTRAL",
    positions: ["basketball_guard"],
    gameplayTier: "IMPACT_PLUS",
    starCost: 3.5,
    qualityTier: "TIER_2",
    averageL10: 38,
    availableSupply: 100,
    floorCents: 1800,
  }),
  makePlayer({
    playerSlug: "paolo-banchero",
    playerName: "Paolo Banchero",
    teamSlug: "orlando-magic",
    teamName: "Orlando Magic",
    division: "SOUTHEAST",
    positions: ["basketball_forward"],
    gameplayTier: "IMPACT",
    starCost: 3.0,
    qualityTier: "TIER_2",
    averageL10: 36,
    availableSupply: 100,
    floorCents: 1500,
  }),
  makePlayer({
    playerSlug: "spurs-guard",
    playerName: "Stephon Castle",
    teamSlug: "san-antonio-spurs",
    teamName: "San Antonio Spurs",
    division: "SOUTHWEST",
    positions: ["basketball_guard"],
    gameplayTier: "ROSTER_PLUS",
    starCost: 2.5,
    qualityTier: "TIER_3",
    averageL10: 29,
    availableSupply: 100,
    floorCents: 600,
  }),
  makePlayer({
    playerSlug: "heat-guard",
    playerName: "Davion Mitchell",
    teamSlug: "miami-heat",
    teamName: "Miami Heat",
    division: "SOUTHEAST",
    positions: ["basketball_guard"],
    gameplayTier: "ROSTER",
    starCost: 2.0,
    qualityTier: "TIER_4",
    averageL10: 21,
    availableSupply: 100,
    floorCents: 150,
  }),
  makePlayer({
    playerSlug: "heat-dnp-plus",
    playerName: "Bench Wing",
    teamSlug: "miami-heat",
    teamName: "Miami Heat",
    division: "SOUTHEAST",
    positions: ["basketball_forward"],
    gameplayTier: "DNP_PLUS",
    starCost: 1.5,
    qualityTier: "TIER_5",
    averageL10: 12,
    availableSupply: 100,
    floorCents: 60,
  }),
  makePlayer({
    playerSlug: "wizards-dnp",
    playerName: "Deep Bench Guard",
    teamSlug: "washington-wizards",
    teamName: "Washington Wizards",
    division: "SOUTHEAST",
    positions: ["basketball_guard"],
    gameplayTier: "DNP",
    starCost: 1.0,
    qualityTier: "TIER_5",
    averageL10: 5,
    availableSupply: 100,
    floorCents: 40,
  }),
];

describe("liveCraftMath", () => {
  it("normalizes Sorare gameplay tiers, divisions, positions, and draw types", () => {
    expect(normalizeNbaGameplayTier("GOAT")).toBe("GOAT");
    expect(normalizeNbaGameplayTier("Star+")).toBe("STAR_PLUS");
    expect(normalizeNbaGameplayTier("Key+")).toBe("IMPACT_PLUS");
    expect(normalizeNbaGameplayTier("Reserve")).toBe("DNP");
    expect(normalizeNbaDivision("Pacific Division")).toBe("PACIFIC");
    expect(normalizeNbaDivision("southwest")).toBe("SOUTHWEST");
    expect(normalizeNbaPosition("G")).toBe("basketball_guard");
    expect(normalizeNbaPosition("basketball_center")).toBe("basketball_center");
    expect(classifyLiveCraftDrawType("Full Key")).toBe("full_key");
    expect(classifyLiveCraftDrawType("Full Roster Draw")).toBe("full_roster");
    expect(classifyLiveCraftDrawType("Special Star")).toBe("special_star");
    expect(classifyLiveCraftDrawType("Standard")).toBe("standard");
  });

  it("models exact 4 Pro Draw Types and 50/50 Keep Best 5 order-statistic shifts", () => {
    const std = computeEffectiveTierDistribution("standard");
    expect(std.GOAT * 100).toBeCloseTo(0.3, 3);
    expect(std.DNP * 100).toBeCloseTo(41.0, 3);

    const std50 = computeEffectiveTierDistribution("standard", { fiftyFiftyActive: true });
    expect(std50.GOAT).toBeGreaterThan(std.GOAT * 1.9);
    expect(std50.DNP).toBeLessThan(std.DNP * 0.4);

    const roster = computeEffectiveTierDistribution("full_roster");
    expect(roster.DNP).toBe(0);
    expect(roster.DNP_PLUS).toBe(0);
    expect(roster.ROSTER * 100).toBeCloseTo(47.6, 2);

    const fullKey = computeEffectiveTierDistribution("full_key");
    expect(fullKey.ROSTER_PLUS).toBe(0);
    expect(fullKey.IMPACT * 100).toBeCloseTo(69.3, 2);

    const specialStar = computeEffectiveTierDistribution("special_star");
    const starPlusNo50 = (specialStar.GOAT + specialStar.STAR_PLUS + specialStar.STAR) * 100;
    expect(starPlusNo50).toBeCloseTo(10 + 0.9 * 1.7, 2);

    const specialStar50 = computeEffectiveTierDistribution("special_star", { fiftyFiftyActive: true });
    const starPlusWith50 = (specialStar50.GOAT + specialStar50.STAR_PLUS + specialStar50.STAR) * 100;
    expect(starPlusWith50).toBeGreaterThan(22);
  });

  it("handles pre_craft mode cleanly and canonicalizes la-clippers into 30 NBA teams", () => {
    const analysis = evaluateLiveCraftBoard(SAMPLE_POOL, null);
    expect(analysis.mode).toBe("pre_craft");
    expect(analysis.topTeams.some((t) => t.teamSlug === "los-angeles-clippers")).toBe(true);
    expect(analysis.topTeams.length + analysis.ruledOutTeams.length).toBe(30);
    expect(analysis.topBestPlayers[0].playerSlug).toBe("victor-wembanyama");
  });

  it("updates team odds, ruled-out teams, and best face-down card slot live as Division + Position + 50/50 clues activate", () => {
    const cards: LiveCraftCard[] = [
      makeCard(0, { fiftyFiftySelected: true, division: "SOUTHWEST", position: "basketball_center" }),
      makeCard(1, { fiftyFiftySelected: true, division: "ATLANTIC", position: "basketball_forward" }),
      makeCard(2, { fiftyFiftySelected: true, division: "SOUTHEAST", position: "basketball_guard" }),
      makeCard(3, { fiftyFiftySelected: true, division: "SOUTHEAST", position: "basketball_guard" }),
      makeCard(4, { fiftyFiftySelected: true, division: "CENTRAL", position: "basketball_guard" }),
      makeCard(5, { fiftyFiftySelected: false, division: "NORTHWEST", position: "basketball_center" }),
      makeCard(6, { fiftyFiftySelected: false, division: "PACIFIC", position: "basketball_forward" }),
      makeCard(7, { fiftyFiftySelected: false, division: "SOUTHEAST", position: "basketball_forward" }),
      makeCard(8, { fiftyFiftySelected: false, division: "SOUTHEAST", position: "basketball_guard" }),
      makeCard(9, { fiftyFiftySelected: false, division: "SOUTHWEST", position: "basketball_guard" }),
    ];

    const snapshot: LiveCraftSnapshot = {
      rarity: "limited",
      pageUrl: "https://sorare.com/nba/essence/limited",
      userSlug: "pjampjam",
      essenceBalance: 2400,
      activePull: {
        id: "pull-1",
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
        cards,
      },
      clueBalances: [
        { clueType: "BEST_STAR_RANK", currencyKey: "LIMITED_BEST_STAR_RANK_CRAFT_CLUE", rarity: "limited", amount: 12, cap: 50 },
      ],
      promoEvent: null,
      scannedAt: Date.now(),
    };

    const res = evaluateLiveCraftBoard(SAMPLE_POOL, snapshot);
    expect(res.mode).toBe("active_draw");
    expect(res.fiftyFiftyActive).toBe(true);
    expect(res.selectableSlotCount).toBe(5);
    expect(res.slotsDifferentiated).toBe(true);
    // Slot #0 is Southwest + Center -> 100% Wemby (5* GOAT, 18000c floor) -> must be Best Slot!
    expect(res.bestSlotIndex).toBe(0);
    expect(res.slots[0].isBestSlot).toBe(true);
    expect(res.slots[0].goatPct).toBeCloseTo(100, 1);

    // NORTHWEST & PACIFIC were eliminated by 50/50 -> Denver Nuggets & LA Clippers must be ruled out 100%!
    const ruledOutSlugs = new Set(res.ruledOutTeams.map((t) => t.teamSlug));
    expect(ruledOutSlugs.has("denver-nuggets")).toBe(true);
    expect(ruledOutSlugs.has("los-angeles-clippers")).toBe(true);
    expect(ruledOutSlugs.has("san-antonio-spurs")).toBe(false);
    expect(res.topTeams.length + res.ruledOutTeams.length).toBe(30);
  });

  it("applies BEST_STAR_RANK upper-tier elimination AND single-slot GOAT cross-slot deduction", () => {
    // Case A: BEST_STAR_RANK = IMPACT_PLUS -> eliminates all GOAT/STAR_PLUS/STAR players completely
    const cardsNoClues = Array.from({ length: 10 }, (_, i) => makeCard(i));
    const capSnapshot: LiveCraftSnapshot = {
      rarity: "limited",
      pageUrl: "https://sorare.com/nba/essence/limited",
      userSlug: "pjampjam",
      essenceBalance: 1000,
      activePull: {
        id: "pull-cap",
        rarity: "limited",
        drawType: "standard",
        drawName: "Standard Draw",
        drawDescription: null,
        expiresAt: null,
        refundAmountInShards: 100,
        bestQuality: null,
        bestGameplayTier: "IMPACT_PLUS",
        reshuffled: false,
        revealCosts: {},
        cards: cardsNoClues,
      },
      clueBalances: [],
      promoEvent: null,
      scannedAt: Date.now(),
    };
    const capped = evaluateLiveCraftBoard(SAMPLE_POOL, capSnapshot);
    expect(capped.boardGoatPct).toBe(0);
    expect(capped.boardStarPlusPct).toBe(0);
    expect(capped.topBestPlayers.every((p) => p.gameplayTier !== "GOAT" && p.gameplayTier !== "STAR")).toBe(true);

    // Case B: BEST_STAR_RANK = GOAT + Division revealed where ONLY slot #2 is SOUTHWEST (only division with a GOAT among selectable slots)
    const goatCards: LiveCraftCard[] = [
      makeCard(0, { fiftyFiftySelected: true, division: "SOUTHEAST" }),
      makeCard(1, { fiftyFiftySelected: true, division: "CENTRAL" }),
      makeCard(2, { fiftyFiftySelected: true, division: "SOUTHWEST" }),
      makeCard(3, { fiftyFiftySelected: true, division: "SOUTHEAST" }),
      makeCard(4, { fiftyFiftySelected: true, division: "ATLANTIC" }),
      makeCard(5, { fiftyFiftySelected: false, division: "NORTHWEST" }),
      makeCard(6, { fiftyFiftySelected: false, division: "PACIFIC" }),
      makeCard(7, { fiftyFiftySelected: false, division: "SOUTHEAST" }),
      makeCard(8, { fiftyFiftySelected: false, division: "CENTRAL" }),
      makeCard(9, { fiftyFiftySelected: false, division: "ATLANTIC" }),
    ];
    const goatSnap: LiveCraftSnapshot = {
      ...capSnapshot,
      activePull: {
        ...capSnapshot.activePull!,
        bestGameplayTier: "GOAT",
        cards: goatCards,
      },
    };
    const deduced = evaluateLiveCraftBoard(SAMPLE_POOL, goatSnap);
    // Slot #2 is the ONLY selectable slot that can hold a GOAT -> cross-slot deduction boosts it to 100% GOAT!
    expect(deduced.bestSlotIndex).toBe(2);
    expect(deduced.slots[2].goatPct).toBeCloseTo(100, 1);
    expect(deduced.slots[0].goatPct).toBe(0);
  });

  it("evaluates post-pick 10% Refund & Snowglobe Reshuffle verdicts accurately", () => {
    const postCards: LiveCraftCard[] = [
      makeCard(0, {
        picked: true,
        revealedCard: {
          slug: "wizards-dnp-2026-limited-1",
          playerSlug: "wizards-dnp",
          playerName: "Deep Bench Guard",
          teamSlug: "washington-wizards",
          teamName: "Washington Wizards",
          positions: ["basketball_guard"],
          seasonYear: 2026,
          serialNumber: 1,
          supply: 1000,
          averageScore: 5,
        },
      }),
      makeCard(1, {
        revealedCard: {
          slug: "wemby-2026-limited-1",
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
      }),
      makeCard(2, {
        revealedCard: {
          slug: "tatum-2026-limited-1",
          playerSlug: "jayson-tatum",
          playerName: "Jayson Tatum",
          teamSlug: "boston-celtics",
          teamName: "Boston Celtics",
          positions: ["basketball_forward"],
          seasonYear: 2026,
          serialNumber: 1,
          supply: 1000,
          averageScore: 47,
        },
      }),
    ];

    const snap: LiveCraftSnapshot = {
      rarity: "limited",
      pageUrl: "https://sorare.com/nba/essence/limited",
      userSlug: "pjampjam",
      essenceBalance: 500,
      activePull: {
        id: "pull-post",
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
        cards: postCards,
      },
      clueBalances: [
        { clueType: "RESHUFFLE", currencyKey: "LIMITED_SPECIAL_EVENT_CRAFT_CLUE", rarity: "limited", amount: 10, cap: 50 },
      ],
      promoEvent: { slug: "wntr-shuffle-nba", name: "Snowglobe Shuffle", endDate: "2026-12-31T22:59:00Z" },
      scannedAt: Date.now(),
    };

    const res = evaluateLiveCraftBoard(SAMPLE_POOL, snap);
    expect(res.mode).toBe("post_pick");
    expect(res.postPick).not.toBeNull();
    expect(res.postPick?.pickedPlayerSlug).toBe("wizards-dnp");
    expect(res.postPick?.reshuffleFreeCluesReady).toBe(true);
    expect(res.postPick?.reshuffleVerdict).toBe("SHUFFLE");
    expect(res.postPick?.reshuffleNetGainCents).toBeGreaterThan(0);

    // Already reshuffled -> UNAVAILABLE
    const reshuffledRes = evaluateLiveCraftBoard(SAMPLE_POOL, {
      ...snap,
      activePull: { ...snap.activePull!, reshuffled: true },
    });
    expect(reshuffledRes.postPick?.canReshuffle).toBe(false);
    expect(reshuffledRes.postPick?.reshuffleVerdict).toBe("UNAVAILABLE");
  });

  describe("clue advice", () => {
    const clue = (clueType: LiveCraftClueType, amount: number) => ({ clueType, currencyKey: clueType, rarity: "limited" as const, amount, cap: 70 });
    const pre = (clueBalances: LiveCraftSnapshot["clueBalances"]): LiveCraftSnapshot => ({
      rarity: "limited",
      pageUrl: "https://sorare.com/nba/essence/limited",
      userSlug: null,
      essenceBalance: 1000,
      activePull: null,
      clueBalances,
      promoEvent: null,
      scannedAt: Date.now(),
    });
    const verdict = (res: ReturnType<typeof evaluateLiveCraftBoard>, t: LiveCraftClueType) => res.clueAdvice.find((a) => a.clueType === t)!;

    it("suggests a free 50/50 and shows what all free clues do together", () => {
      const res = evaluateLiveCraftBoard(SAMPLE_POOL, pre([clue("FIFTY_FIFTY", 5), clue("DIVISION", 20)]));
      expect(verdict(res, "FIFTY_FIFTY").verdict).toBe("RECOMMENDED");
      expect(res.cluePlan!.clues).toEqual(["50/50", "Div"]);
      expect(res.cluePlan!.fourStarPlusPlanPct).toBeGreaterThan(res.cluePlan!.fourStarPlusNowPct);
      expect(evaluateLiveCraftBoard(SAMPLE_POOL, pre([])).cluePlan).toBeNull();
    });

    it("puts scouting before the 50/50 and keeps the shuffle for after the pick", () => {
      const res = evaluateLiveCraftBoard(SAMPLE_POOL, pre([clue("FIFTY_FIFTY", 5), clue("BEST_STAR_RANK", 10), clue("RESHUFFLE", 20)]));
      expect(res.clueAdvice[0].clueType).toBe("BEST_STAR_RANK");
      expect(verdict(res, "RESHUFFLE").verdict).toBe("CAUTION");
    });

    it("does not advise paying Essence for a clue that is worth less than the Essence", () => {
      // Every card shows the same position, so the clue cannot help.
      const guards = SAMPLE_POOL.map((p) => ({ ...p, positions: ["basketball_guard" as const] }));
      const res = evaluateLiveCraftBoard(guards, pre([]));
      expect(verdict(res, "POSITION").verdict).not.toBe("RECOMMENDED");
    });

    it("uses Sorare's live costs and refund share", () => {
      const rules = { refundRatio: 0.1, revealCosts: { standard: { FIFTY_FIFTY: { essenceCost: 700, clueCost: 3 } } } };
      const res = evaluateLiveCraftBoard(SAMPLE_POOL, pre([clue("FIFTY_FIFTY", 3)]), { rules });
      expect(verdict(res, "FIFTY_FIFTY")).toMatchObject({ essenceCost: 700, clueCost: 3, canUseFreeClues: true });
    });
  });

  it("handles empty pool without NaN or crashes", () => {
    const res = evaluateLiveCraftBoard([], null);
    expect(res.totalPoolCount).toBe(0);
    expect(res.topTeams).toEqual([]);
    expect(res.ruledOutTeams.length).toBe(30);
    expect(Number.isFinite(res.boardGoatPct)).toBe(true);
  });

  it("does not over-count GOAT odds across 5 GOAT-bearing slots or after GOAT is already revealed", () => {
    const basePull = {
      id: "pull-bayes",
      rarity: "limited" as const,
      drawType: "standard" as const,
      drawName: "Standard Draw",
      drawDescription: null,
      expiresAt: null,
      refundAmountInShards: 100,
      bestQuality: null,
      bestGameplayTier: "GOAT" as const,
      reshuffled: false,
      revealCosts: {},
    };
    const makeSnap = (cards: LiveCraftCard[]): LiveCraftSnapshot => ({
      rarity: "limited",
      pageUrl: "https://sorare.com/nba/essence/limited",
      userSlug: "pjampjam",
      essenceBalance: 1000,
      activePull: { ...basePull, cards },
      clueBalances: [],
      promoEvent: null,
      scannedAt: Date.now(),
    });

    // Case 1: All 5 kept 50/50 slots are SOUTHWEST (which holds a GOAT + non-GOAT).
    // Joint Bayes P(slot_i = GOAT | at least one GOAT) = g / (1 - (1-g)^5) should be ~20-23%, NOT 40%+.
    const fiveSwCards: LiveCraftCard[] = [
      makeCard(0, { fiftyFiftySelected: true, division: "SOUTHWEST" }),
      makeCard(1, { fiftyFiftySelected: true, division: "SOUTHWEST" }),
      makeCard(2, { fiftyFiftySelected: true, division: "SOUTHWEST" }),
      makeCard(3, { fiftyFiftySelected: true, division: "SOUTHWEST" }),
      makeCard(4, { fiftyFiftySelected: true, division: "SOUTHWEST" }),
      ...Array.from({ length: 5 }, (_, i) =>
        makeCard(i + 5, { fiftyFiftySelected: false, division: "SOUTHEAST" }),
      ),
    ];
    const fiveSwRes = evaluateLiveCraftBoard(SAMPLE_POOL, makeSnap(fiveSwCards));
    expect(fiveSwRes.boardGoatPct).toBeGreaterThan(19);
    expect(fiveSwRes.boardGoatPct).toBeLessThan(25);

    // Case 2: GOAT (Jokic) is already revealed on slot 0 while slots 1..9 are face-down.
    // Remaining slots should use unboosted base GOAT odds (~0.3%), NOT inflated ~11%.
    const revealedGoatCards: LiveCraftCard[] = [
      makeCard(0, {
        gameplayTier: "GOAT",
        revealedCard: {
          slug: "jokic-1",
          playerSlug: "nikola-jokic",
          playerName: "Nikola Jokic",
          teamSlug: "denver-nuggets",
          teamName: "Denver Nuggets",
          positions: ["basketball_center"],
          seasonYear: 2026,
          serialNumber: 1,
          supply: 1000,
          averageScore: 64,
        },
      }),
      ...Array.from({ length: 9 }, (_, i) => makeCard(i + 1)),
    ];
    const afterReveal = evaluateLiveCraftBoard(SAMPLE_POOL, makeSnap(revealedGoatCards));
    expect(afterReveal.boardGoatPct).toBeLessThan(1.0);
    expect(afterReveal.boardGoatPct).toBeGreaterThan(0.1);
  });

  it("falls back to bestQuality when bestGameplayTier is null, handles 0-match slots without diluting team sum, and falls back to pre_craft when activePull has 0 cards", () => {
    // 1. bestQuality = TIER_2 -> maps to IMPACT_PLUS (eliminates GOAT/STAR_PLUS/STAR, keeps IMPACT_PLUS)
    const qualSnap: LiveCraftSnapshot = {
      rarity: "limited",
      pageUrl: "https://sorare.com/nba/essence/limited",
      userSlug: "pjampjam",
      essenceBalance: 1000,
      activePull: {
        id: "pull-q",
        rarity: "limited",
        drawType: "standard",
        drawName: "Standard Draw",
        drawDescription: null,
        expiresAt: null,
        refundAmountInShards: 100,
        bestQuality: "TIER_2",
        bestGameplayTier: null,
        reshuffled: false,
        revealCosts: {},
        cards: Array.from({ length: 10 }, (_, i) => makeCard(i)),
      },
      clueBalances: [],
      promoEvent: null,
      scannedAt: Date.now(),
    };
    const qualRes = evaluateLiveCraftBoard(SAMPLE_POOL, qualSnap);
    expect(qualRes.bestGameplayTier).toBe("IMPACT_PLUS");
    expect(qualRes.boardStarPlusPct).toBe(0);
    expect(qualRes.topBestPlayers[0]?.gameplayTier).toBe("IMPACT_PLUS");

    // 2. Slot 0 has impossible clues (SOUTHEAST + CENTER = 0 players in SAMPLE_POOL), Slot 1 has SOUTHWEST + CENTER (Wemby).
    // Team probability sum across active slots must still normalize to ~100% (not diluted to 50%).
    const impossibleSlotSnap: LiveCraftSnapshot = {
      ...qualSnap,
      activePull: {
        ...qualSnap.activePull!,
        bestQuality: null,
        cards: [
          makeCard(0, { division: "SOUTHEAST", position: "basketball_center" }),
          makeCard(1, { division: "SOUTHWEST", position: "basketball_center" }),
        ],
      },
    };
    const impRes = evaluateLiveCraftBoard(SAMPLE_POOL, impossibleSlotSnap);
    const totalTeamPct = impRes.topTeams.reduce((s, t) => s + t.probabilityPct, 0);
    expect(totalTeamPct).toBeCloseTo(100, 0);

    // 3. activePull with 0 cards falls back to pre_craft (not active_draw with 30/30 ruled out)
    const emptyCardsSnap: LiveCraftSnapshot = {
      ...qualSnap,
      activePull: { ...qualSnap.activePull!, bestQuality: null, cards: [] },
    };
    const emptyCardsRes = evaluateLiveCraftBoard(SAMPLE_POOL, emptyCardsSnap);
    expect(emptyCardsRes.mode).toBe("pre_craft");
    expect(emptyCardsRes.topTeams.length).toBeGreaterThan(0);
  });

  it("defaults post-pick refund to 20% (200E on 1,000E), prefers live refundAmountInShards, and computes dynamic refundPct", () => {
    const pickedCard = makeCard(0, {
      picked: true,
      revealedCard: {
        slug: "wizards-dnp-1",
        playerSlug: "wizards-dnp",
        playerName: "Deep Bench Guard",
        teamSlug: "washington-wizards",
        teamName: "Washington Wizards",
        positions: ["basketball_guard"],
        seasonYear: 2026,
        serialNumber: 1,
        supply: 1000,
        averageScore: 5,
      },
    });
    const baseSnap: LiveCraftSnapshot = {
      rarity: "limited",
      pageUrl: "https://sorare.com/nba/essence/limited",
      userSlug: "pjampjam",
      essenceBalance: 1200,
      activePull: {
        id: "pull-ref",
        rarity: "limited",
        drawType: "standard",
        drawName: "Standard",
        drawDescription: null,
        expiresAt: null,
        refundAmountInShards: null,
        bestQuality: null,
        bestGameplayTier: null,
        reshuffled: false,
        revealCosts: {},
        cards: [pickedCard],
      },
      clueBalances: [],
      promoEvent: null,
      scannedAt: Date.now(),
    };

    // Fallback when refundAmountInShards is null -> 20% (200E on 1,000E)
    const fallbackRes = evaluateLiveCraftBoard(SAMPLE_POOL, baseSnap);
    expect(fallbackRes.postPick?.refundEssence).toBe(200);
    expect(fallbackRes.postPick?.refundPct).toBe(20);

    // Live refundAmountInShards = 250 -> 25%
    const live250 = evaluateLiveCraftBoard(SAMPLE_POOL, {
      ...baseSnap,
      activePull: { ...baseSnap.activePull!, refundAmountInShards: 250 },
    });
    expect(live250.postPick?.refundEssence).toBe(250);
    expect(live250.postPick?.refundPct).toBe(25);
  });

  it("formats upcoming/active/ended event countdowns, splits per-rarity events & other-Essence highlights, and matches live Sorare NBA tier UI labels", () => {
    expect(NBA_GAMEPLAY_TIER_META.IMPACT_PLUS.label).toBe("Key+ (3.5★)");
    expect(NBA_GAMEPLAY_TIER_META.IMPACT.label).toBe("Key (3.0★)");
    expect(NBA_GAMEPLAY_TIER_META.DNP_PLUS.label).toBe("Reserve+ (1.5★)");
    expect(NBA_GAMEPLAY_TIER_META.DNP.label).toBe("Reserve (1.0★)");

    const nowMs = Date.UTC(2026, 11, 13, 12, 0, 0);
    expect(
      formatCraftEventCountdown(
        {
          startDate: new Date(nowMs + (2 * 86_400 + 3 * 3_600) * 1000).toISOString(),
          endDate: new Date(nowMs + 10 * 86_400_000).toISOString(),
        },
        nowMs,
      ),
    ).toMatchObject({ status: "upcoming", label: "Starts in 2d 3h" });

    expect(
      formatCraftEventCountdown(
        {
          startDate: new Date(nowMs - 3_600_000).toISOString(),
          endDate: new Date(nowMs + (5 * 3_600 + 15 * 60) * 1000).toISOString(),
        },
        nowMs,
      ),
    ).toMatchObject({ status: "active", label: "5h 15m left" });

    expect(
      formatCraftEventCountdown({ endDate: new Date(nowMs - 1000).toISOString() }, nowMs),
    ).toMatchObject({ status: "ended", label: null });

    const multiSnap: LiveCraftSnapshot = {
      rarity: "limited",
      pageUrl: "https://sorare.com/nba/essence/limited",
      userSlug: "pjampjam",
      essenceBalance: 1211,
      activePull: null,
      clueBalances: [],
      promoEvent: {
        slug: "wntr-shuffle-nba",
        name: "WNTR SHUFFLE",
        endDate: new Date(nowMs + 18 * 86_400_000).toISOString(),
        rarities: "all",
      },
      promoEvents: [
        {
          slug: "wntr-shuffle-nba",
          name: "WNTR SHUFFLE",
          endDate: new Date(nowMs + 18 * 86_400_000).toISOString(),
          rarities: "all",
        },
        {
          slug: "rare-spotlight",
          name: "Rare Spotlight",
          endDate: new Date(nowMs + 3 * 86_400_000).toISOString(),
          rarities: ["rare"],
        },
      ],
      chestsByRarity: {
        limited: { rarity: "limited", balance: 1211 },
        rare: { rarity: "rare", balance: 750 },
        common: {
          rarity: "common",
          balance: 420,
          cardSetName: "Divination",
          cardSetEndDate: new Date(nowMs + 4 * 86_400_000).toISOString(),
        },
      },
      scannedAt: nowMs,
    };

    const limEvents = getCraftEventsForRarity(multiSnap, "limited", nowMs);
    expect(limEvents.matchingEvents.map((e) => e.slug)).toEqual(["wntr-shuffle-nba"]);
    expect(limEvents.otherRarityEvents).toHaveLength(1);
    expect(limEvents.otherRarityEvents[0].event.slug).toBe("rare-spotlight");

    const rareEvents = getCraftEventsForRarity(multiSnap, "rare", nowMs);
    expect(rareEvents.matchingEvents.map((e) => e.slug)).toEqual([
      "rare-spotlight",
      "wntr-shuffle-nba",
    ]);

    const otherHighlights = getOtherRarityCraftHighlights(multiSnap, "limited", nowMs);
    expect(otherHighlights).toHaveLength(2);
    expect(otherHighlights[0]).toMatchObject({
      rarity: "rare",
      balance: 750,
      eventLabel: "Rare Spotlight",
      countdownLabel: "3d 0h left",
    });
    expect(otherHighlights[1]).toMatchObject({
      rarity: "common",
      label: "Set (Divination)",
      balance: 420,
      countdownLabel: "4d 0h left",
    });

    // Reshuffle advice label adapts dynamically to the active promo event
    const analysis = evaluateLiveCraftBoard(SAMPLE_POOL, multiSnap);
    const reshuffleAdvice = analysis.clueAdvice.find((c) => c.clueType === "RESHUFFLE");
    expect(reshuffleAdvice?.label).toBe("WNTR SHUFFLE");
  });

  it("computes exact Snowglobe odds, best target, and unpriced Take vs Use Snowglobe verdicts", () => {
    const mkRevCard = (
      idx: number,
      slug: string,
      name: string,
      teamSlug: string,
      teamName: string,
      l10: number,
      tier: LiveCraftCard["gameplayTier"],
      picked = false,
    ): LiveCraftCard =>
      makeCard(idx, {
        picked,
        gameplayTier: tier,
        revealedCard: {
          slug: `${slug}-1`,
          playerSlug: slug,
          playerName: name,
          teamSlug,
          teamName,
          positions: ["basketball_guard"],
          seasonYear: 2026,
          serialNumber: 100 + idx,
          supply: 1000,
          averageScore: l10,
        },
      });

    // Case A: Weak 1-star pick + Snowglobe available + Donovan Mitchell 4.5* + Mikal Bridges 3* on board (10 cards total -> 9 left = 11.1% each)
    const cardsWeakPick: LiveCraftCard[] = [
      mkRevCard(0, "maliq-brown", "Maliq Brown", "san-antonio-spurs", "San Antonio Spurs", 1, "DNP", true),
      mkRevCard(1, "donovan-mitchell", "Donovan Mitchell", "cleveland-cavaliers", "Cleveland Cavaliers", 43, "STAR_PLUS"),
      mkRevCard(2, "mikal-bridges", "Mikal Bridges", "new-york-knicks", "New York Knicks", 31, "IMPACT"),
      mkRevCard(3, "sidy-cissoko", "Sidy Cissoko", "portland-trail-blazers", "Portland Trail Blazers", 21, "ROSTER"),
      mkRevCard(4, "goga-bitadze", "Goga Bitadze", "orlando-magic", "Orlando Magic", 17, "ROSTER"),
      mkRevCard(5, "christian-anderson", "Christian Anderson Jr.", "charlotte-hornets", "Charlotte Hornets", 19, "ROSTER"),
      mkRevCard(6, "egor-demin", "Egor Demin", "brooklyn-nets", "Brooklyn Nets", 16, "ROSTER"),
      mkRevCard(7, "rayan-rupert", "Rayan Rupert", "philadelphia-76ers", "Philadelphia 76ers", 23, "ROSTER_PLUS"),
      mkRevCard(8, "jaylin-williams", "Jaylin Williams", "oklahoma-city-thunder", "Oklahoma City Thunder", 20, "ROSTER"),
      mkRevCard(9, "jaron-pierre", "Jaron Pierre Jr.", "new-orleans-pelicans", "New Orleans Pelicans", 9, "DNP_PLUS"),
    ];

    const unpricedSnap: LiveCraftSnapshot = {
      rarity: "limited",
      pageUrl: "https://sorare.com/nba/essence/limited",
      userSlug: "pjampjam",
      essenceBalance: 0,
      activePull: {
        id: "pull-sg-1",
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
        cards: cardsWeakPick,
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

    const resWeak = evaluateLiveCraftBoard([], unpricedSnap);
    expect(resWeak.mode).toBe("post_pick");
    expect(resWeak.postPick?.snowglobeDetected).toBe(true);
    expect(resWeak.postPick?.snowglobePoolCount).toBe(10);
    expect(resWeak.postPick?.snowglobePerCardChancePct).toBe(10);
    expect(resWeak.postPick?.snowglobeUpgradeChancePct).toBe(90);
    expect(resWeak.postPick?.snowglobeBestTarget?.playerName).toBe("Donovan Mitchell");
    expect(resWeak.postPick?.snowglobeAvgL10).toBe(20);
    expect(resWeak.postPick?.reshuffleVerdict).toBe("SHUFFLE");
    expect(resWeak.postPick?.primaryAction).toBe("USE_SNOWGLOBE");

    // Case B: Picked strong Mikal Bridges (3* IMPACT) -> only Donovan Mitchell beats him (1 of 10, his own card is back in the globe) -> Claim Mikal Bridges!
    const cardsStrongPick = cardsWeakPick.map((c, idx) => ({
      ...c,
      picked: idx === 2,
    }));
    const resStrong = evaluateLiveCraftBoard([], {
      ...unpricedSnap,
      activePull: { ...unpricedSnap.activePull!, cards: cardsStrongPick },
    });
    expect(resStrong.postPick?.pickedPlayerName).toBe("Mikal Bridges");
    expect(resStrong.postPick?.snowglobeUpgradeChancePct).toBe(10);
    expect(resStrong.postPick?.reshuffleVerdict).toBe("KEEP");
    expect(resStrong.postPick?.primaryAction).toBe("CLAIM_PLAYER");

    // Case C: Already reshuffled -> Snowglobe marked used & weak 1* pull advises Return & Get +200E
    const resAfterGlobe = evaluateLiveCraftBoard([], {
      ...unpricedSnap,
      activePull: { ...unpricedSnap.activePull!, reshuffled: true, canReshuffle: false },
    });
    expect(resAfterGlobe.postPick?.snowglobeAlreadyUsed).toBe(true);
    expect(resAfterGlobe.postPick?.canReshuffle).toBe(false);
    expect(resAfterGlobe.postPick?.primaryAction).toBe("REFUND_ESSENCE");
  });
});
