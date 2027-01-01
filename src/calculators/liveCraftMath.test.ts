import { describe, expect, it } from "vitest";
import { NBA_GAMEPLAY_TIER_META } from "../shared/constants";
import type {
  CraftPoolPlayer,
  LiveCraftCard,
  LiveCraftClueType,
  LiveCraftSnapshot,
  NbaGameplayTier,
} from "../shared/types";
import {
  classifyLiveCraftDrawType,
  computeEffectiveTierDistribution,
  evaluateLiveCraftBoard,
  normalizeNbaDivision,
  normalizeNbaGameplayTier,
  normalizeNbaPosition,
} from "./liveCraftMath";
import { formatCraftEventCountdown, getCraftEventsForRarity, getOtherRarityCraftHighlights } from "./countdownMath";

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

function drawSnapshot(
  pull: Partial<NonNullable<LiveCraftSnapshot["activePull"]>>,
  clueBalances: LiveCraftSnapshot["clueBalances"] = [],
): LiveCraftSnapshot {
  return {
    rarity: "limited",
    pageUrl: "https://sorare.com/nba/essence/limited",
    userSlug: null,
    essenceBalance: 1000,
    activePull: {
      id: "pull",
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
      cards: Array.from({ length: 10 }, (_, i) => makeCard(i)),
      ...pull,
    },
    clueBalances,
    promoEvent: null,
    scannedAt: 0,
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

  it("handles pre_craft mode cleanly and knows both Clippers slugs", () => {
    const analysis = evaluateLiveCraftBoard(SAMPLE_POOL, null);
    expect(analysis.mode).toBe("pre_craft");
    expect(analysis.before).not.toBeNull();
    // The la-clippers slug without a division still counts as Pacific.
    const pool = SAMPLE_POOL.map((p) => ({ ...p, division: null }));
    const pacific = evaluateLiveCraftBoard(pool, drawSnapshot({ cards: [makeCard(0, { division: "PACIFIC" }), makeCard(1)] }));
    expect(pacific.slots[0].eligibleCount).toBeGreaterThan(0);
  });

  it("updates the best face-down card live as Division + Position + 50/50 clues activate", () => {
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
    expect(res.step).toMatchObject({ stage: 2, title: "Pick card 1", slotIndex: 0 });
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

    const res = evaluateLiveCraftBoard(SAMPLE_POOL, snap, { nowMs: Date.parse("2026-12-30T12:00:00Z") });
    expect(res.mode).toBe("post_pick");
    expect(res.postPick).not.toBeNull();
    expect(res.postPick?.pickedPlayerSlug).toBe("wizards-dnp");
    expect(res.postPick?.shuffleIsFree).toBe(true);
    expect(res.postPick?.shuffleVerdict).toBe("SHUFFLE");
    expect(res.postPick?.shuffleGainCents).toBeGreaterThan(0);
    expect(res.step).toMatchObject({ stage: 3, title: 'Use "Snowglobe Shuffle"', short: "Shuffle" });

    // Already reshuffled -> UNAVAILABLE
    const reshuffledRes = evaluateLiveCraftBoard(SAMPLE_POOL, {
      ...snap,
      activePull: { ...snap.activePull!, reshuffled: true },
    });
    expect(reshuffledRes.postPick?.canReshuffle).toBe(false);
    expect(reshuffledRes.postPick?.shuffleVerdict).toBe("UNAVAILABLE");
  });

  describe("clue advice", () => {
    // As many players per star tier as the real Limited pool of 2026-12-24. Like there, the stars are not spread evenly over the divisions.
    const counts: Array<[NbaGameplayTier, number]> = [
      ["GOAT", 7], ["STAR_PLUS", 6], ["STAR", 12], ["IMPACT_PLUS", 22], ["IMPACT", 49], ["ROSTER_PLUS", 45], ["ROSTER", 52], ["DNP_PLUS", 72], ["DNP", 209],
    ];
    const divisions = ["ATLANTIC", "CENTRAL", "SOUTHEAST", "NORTHWEST", "PACIFIC", "SOUTHWEST"] as const;
    const positions = ["basketball_guard", "basketball_forward", "basketball_center"] as const;
    const spread = (i: number, t: number, n: number) => ((Math.imul(i + 31 * t + 1, 2654435761) >>> 0) % 9973) % n;
    const POOL = counts.flatMap(([tier, n], t) =>
      Array.from({ length: n }, (_, i) =>
        makePlayer({ playerSlug: `${tier}-${i}`, gameplayTier: tier, division: divisions[spread(i, t, 6)], positions: [positions[spread(i, t + 9, 3)]], floorCents: null }),
      ),
    );
    const clue = (clueType: LiveCraftClueType, amount: number, cap = 50) => ({ clueType, currencyKey: clueType, rarity: "limited" as const, amount, cap });
    const verdict = (res: ReturnType<typeof evaluateLiveCraftBoard>, t: LiveCraftClueType) => res.clueAdvice.find((a) => a.clueType === t)!;
    const pre = (clueBalances: LiveCraftSnapshot["clueBalances"], essenceBalance: number | null = 1311): LiveCraftSnapshot => ({
      ...drawSnapshot({}, clueBalances),
      essenceBalance,
      activePull: null,
    });
    const picks = (fifty: number) => [clue("FIFTY_FIFTY", fifty), clue("DIVISION", 10), clue("POSITION", 10)];
    const used = (best: NbaGameplayTier, fifty: number) => {
      const res = evaluateLiveCraftBoard(POOL, drawSnapshot({ bestGameplayTier: best }, picks(fifty)));
      return (["FIFTY_FIFTY", "DIVISION", "POSITION"] as const).filter((t) => verdict(res, t).verdict === "RECOMMENDED");
    };

    it("starts with Best Star when other clues are free, but not on a Special Star draw", () => {
      const clues = [clue("BEST_STAR_RANK", 10), ...picks(5)];
      expect(evaluateLiveCraftBoard(POOL, drawSnapshot({}, clues)).step).toMatchObject({ stage: 0, title: 'Use "Reveal Highest rank"', short: "Use a clue" });
      expect(evaluateLiveCraftBoard(POOL, drawSnapshot({ drawType: "special_star" }, clues)).step).toMatchObject({ stage: 1, title: 'Use "Keep best five"' });
      expect(evaluateLiveCraftBoard(POOL, drawSnapshot({}, [clue("BEST_STAR_RANK", 10)])).step).toMatchObject({ stage: 2, title: "All cards are equal. Pick any." });
    });

    it("uses the clues on a good board and saves them on a weak one", () => {
      expect(used("STAR", 5)).toEqual(["FIFTY_FIFTY", "DIVISION", "POSITION"]);
      expect(used("IMPACT_PLUS", 5)).toEqual(["DIVISION", "POSITION"]);
      expect(used("IMPACT_PLUS", 10)).toEqual(["FIFTY_FIFTY", "DIVISION", "POSITION"]);
      expect(used("IMPACT", 10)).toEqual([]);
      expect(used("ROSTER_PLUS", 10)).toEqual([]);
      // Also when 50/50 is the only clue you have.
      const only = (best: NbaGameplayTier) => verdict(evaluateLiveCraftBoard(POOL, drawSnapshot({ bestGameplayTier: best }, [clue("FIFTY_FIFTY", 10)])), "FIFTY_FIFTY").verdictLabel;
      expect(only("IMPACT_PLUS")).toBe("Use it");
      expect(only("IMPACT")).toBe("Save it");
    });

    it("uses a full clue on a weak board, because new ones would be lost", () => {
      const res = evaluateLiveCraftBoard(POOL, drawSnapshot({ bestGameplayTier: "IMPACT" }, [clue("FIFTY_FIFTY", 50), clue("DIVISION", 10)]));
      expect(res.step?.title).toBe('Use "Keep best five"');
      expect(verdict(res, "DIVISION").verdict).toBe("WAIT");
    });

    it("names the clue first, not the card that is best right now", () => {
      const cards = Array.from({ length: 10 }, (_, i) => makeCard(i, { division: divisions[i % 6] }));
      const res = evaluateLiveCraftBoard(POOL, drawSnapshot({ cards, bestGameplayTier: "GOAT" }, [clue("FIFTY_FIFTY", 5)]));
      expect(res.slotsDifferentiated).toBe(true);
      expect(res.step).toMatchObject({ stage: 1, title: 'Use "Keep best five"', slotIndex: null });
    });

    it("sums up a craft over all four draws, with and without free clues", () => {
      const b = evaluateLiveCraftBoard(POOL, pre([clue("BEST_STAR_RANK", 10), ...picks(5)]), { collectionNeedSlugs: new Set(["DNP-0"]) }).before!;
      expect(b.craftsAffordable).toBe(1);
      expect(b.fourStarPct).toBe(2.7);
      expect(b.fourStarWithCluesPct!).toBeGreaterThan(8);
      expect(b.averageCents).toBeNull();
      expect(b.neededCount).toBe(1);
      expect(evaluateLiveCraftBoard(POOL, pre([])).before!.fourStarWithCluesPct).toBeNull();
    });

    it("does not call unknown Essence zero", () => {
      const res = evaluateLiveCraftBoard(POOL, pre([], null));
      expect(res.before!.craftsAffordable).toBeNull();
      expect(res.step?.title).toBe("Essence not read yet");
      expect(evaluateLiveCraftBoard(POOL, pre([], 311)).step?.title).toBe("Not enough Essence yet");
    });

    it("warns when clues are almost full", () => {
      expect(evaluateLiveCraftBoard(POOL, pre([clue("DIVISION", 48)])).before!.fullClues).toEqual(["Reveal division (48 of 50)"]);
      expect(evaluateLiveCraftBoard(POOL, pre([clue("DIVISION", 40)])).before!.fullClues).toEqual([]);
    });

    it("does not advise paying Essence without prices, nor for a clue that tells nothing", () => {
      const rich = { ...drawSnapshot({ bestGameplayTier: "GOAT" }), essenceBalance: 9000 };
      expect(evaluateLiveCraftBoard(POOL, rich).clueAdvice.some((a) => a.verdict === "RECOMMENDED")).toBe(false);
      const guards = SAMPLE_POOL.map((p) => ({ ...p, positions: ["basketball_guard" as const] }));
      expect(verdict(evaluateLiveCraftBoard(guards, rich), "POSITION").verdict).not.toBe("RECOMMENDED");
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
    expect(res.step).toBeNull();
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

  it("falls back to bestQuality when bestGameplayTier is null, handles 0-match slots without diluting the board, and falls back to pre_craft when activePull has 0 cards", () => {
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

    // 2. Slot 0 has impossible clues (SOUTHEAST + CENTER = 0 players in SAMPLE_POOL), Slot 1 has SOUTHWEST + CENTER (Wemby).
    // The board chance must not be diluted to 50% by the impossible slot.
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
    expect(impRes.boardGoatPct).toBeCloseTo(100, 0);

    // 3. activePull with 0 cards falls back to pre_craft (not active_draw)
    const emptyCardsSnap: LiveCraftSnapshot = {
      ...qualSnap,
      activePull: { ...qualSnap.activePull!, bestQuality: null, cards: [] },
    };
    const emptyCardsRes = evaluateLiveCraftBoard(SAMPLE_POOL, emptyCardsSnap);
    expect(emptyCardsRes.mode).toBe("pre_craft");
    expect(emptyCardsRes.before).not.toBeNull();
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
    expect(otherHighlights[0]).toMatchObject({ rarity: "rare", balance: 750, eventLabel: "Rare Spotlight", countdownLabel: "3d 0h left" });
    expect(otherHighlights[1]).toMatchObject({ rarity: "common", label: "Set (Divination)", balance: 420, countdownLabel: "4d 0h left" });

    expect(evaluateLiveCraftBoard(SAMPLE_POOL, multiSnap, { nowMs }).before?.event).toMatch(/^WNTR SHUFFLE: .* left$/);
  });

  describe("after the pick", () => {
    const shown = (index: number, playerSlug: string, picked = false): LiveCraftCard => {
      const p = SAMPLE_POOL.find((x) => x.playerSlug === playerSlug)!;
      return makeCard(index, {
        picked,
        revealedCard: {
          slug: `${playerSlug}-1`,
          playerSlug,
          playerName: p.playerName,
          teamSlug: p.teamSlug,
          teamName: p.teamName,
          positions: p.positions,
          seasonYear: 2026,
          serialNumber: 1,
          supply: 1000,
          averageScore: p.averageL10,
        },
      });
    };
    const others = ["victor-wembanyama", "jayson-tatum", "heat-guard"];
    const boardWith = (picked: string) => [shown(0, picked, true), ...others.filter((s) => s !== picked).map((s, i) => shown(i + 1, s))];
    const shuffleClues = (amount: number): LiveCraftSnapshot["clueBalances"] => [
      { clueType: "RESHUFFLE", currencyKey: "x", rarity: "limited", amount, cap: 50 },
    ];
    const event = { slug: "wntr-shuffle-nba", name: "WNTR SHUFFLE", endDate: new Date(Date.now() + 86_400_000).toISOString() };
    const unpriced = SAMPLE_POOL.map((p) => ({ ...p, floorCents: null }));

    it("never gives a keep, return or shuffle verdict without real prices", () => {
      for (const picked of ["wizards-dnp", "victor-wembanyama"]) {
        const res = evaluateLiveCraftBoard(unpriced, drawSnapshot({ cards: boardWith(picked) }, shuffleClues(10)));
        expect(res.postPick).toMatchObject({ primaryAction: "NEED_PRICES", refundVerdict: "NEED_PRICES", shuffleVerdict: "NEED_PRICES" });
        expect(res.step).toMatchObject({ title: "Check the prices first", needsPrices: true });
      }
      // Asked before and nobody sells them: say so instead of asking again.
      const asked = evaluateLiveCraftBoard(unpriced, drawSnapshot({ cards: boardWith("wizards-dnp") }), { pricedSlugs: unpriced.map((p) => p.playerSlug) });
      expect(asked.step).toMatchObject({ title: "Your call: some prices are missing", needsPrices: false });
    });

    it("does not call a shuffle free because an event runs", () => {
      const snap = { ...drawSnapshot({ cards: boardWith("wizards-dnp") }, shuffleClues(2)), promoEvent: event };
      const res = evaluateLiveCraftBoard(SAMPLE_POOL, snap);
      expect(res.postPick).toMatchObject({ shuffleIsFree: false, shuffleVerdict: "KEEP" });
      expect(res.step?.title).toMatch(/^Return it for 200 Essence$/);
      // Clues were not read: the advice depends on it.
      const unknown = evaluateLiveCraftBoard(SAMPLE_POOL, drawSnapshot({ cards: boardWith("wizards-dnp"), canReshuffle: true }));
      expect(unknown.step?.title).toBe('Use "Snowglobe Shuffle", if it is free');
    });

    it("keeps a good card, and a card that a collection needs", () => {
      const good = evaluateLiveCraftBoard(SAMPLE_POOL, drawSnapshot({ cards: boardWith("victor-wembanyama") }, shuffleClues(10)));
      expect(good.step).toMatchObject({ stage: 3, tone: "good", title: "Keep Victor Wembanyama" });
      const needed = evaluateLiveCraftBoard(unpriced, drawSnapshot({ cards: boardWith("wizards-dnp") }, shuffleClues(10)), {
        collectionNeedSlugs: new Set(["wizards-dnp"]),
      });
      expect(needed.postPick).toMatchObject({ pickedNeeded: true, primaryAction: "KEEP" });
      expect(needed.slots[0].needed).toBe(true);
    });

    it("counts your own card in the average, and only the 5 kept cards after a 50/50", () => {
      const cut = boardWith("wizards-dnp").map((c, i) => ({ ...c, fiftyFiftySelected: i !== 1 }));
      const all = evaluateLiveCraftBoard(SAMPLE_POOL, drawSnapshot({ cards: boardWith("wizards-dnp") }, shuffleClues(10))).postPick!;
      const five = evaluateLiveCraftBoard(SAMPLE_POOL, drawSnapshot({ cards: cut }, shuffleClues(10))).postPick!;
      expect(all.boardCount).toBe(4);
      expect(five.boardCount).toBe(3);
      expect(five.boardAvgFloorCents!).toBeLessThan(all.boardAvgFloorCents!);
    });

    it("shows equal cards when the shuffled cards are face down", () => {
      const res = evaluateLiveCraftBoard(SAMPLE_POOL, drawSnapshot({ cards: Array.from({ length: 10 }, (_, i) => makeCard(i)), reshuffled: true }));
      expect(res.step).toMatchObject({ title: "Pick any card", facts: ["Each card: 1 in 10"], slotIndex: null });
      expect(res.slotsDifferentiated).toBe(false);
    });

    it("takes the shuffle away only when its event is known to be over", () => {
      const hasShuffle = (snap: LiveCraftSnapshot) => evaluateLiveCraftBoard(SAMPLE_POOL, snap).clueAdvice.some((a) => a.clueType === "RESHUFFLE");
      const snap = { ...drawSnapshot({}, shuffleClues(10)), activePull: null };
      expect(hasShuffle(snap)).toBe(true);
      expect(hasShuffle({ ...snap, promoEvent: event })).toBe(true);
      expect(hasShuffle({ ...snap, promoEvent: { ...event, endDate: "2026-01-01T00:00:00Z" } })).toBe(false);
    });
  });

  it("gives the time to pick only while you still have to pick", () => {
    const expiresAt = "2026-12-24T12:08:12Z";
    const open = evaluateLiveCraftBoard(SAMPLE_POOL, drawSnapshot({ expiresAt })).step!;
    expect(open.clock).toEqual({ expiresAtMs: Date.parse(expiresAt), lateTitle: "Pick now: any card" });
    expect(open.facts).toHaveLength(1);
    const cards = [makeCard(0, { division: "SOUTHEAST" }), makeCard(1, { division: "SOUTHWEST" })];
    expect(evaluateLiveCraftBoard(SAMPLE_POOL, drawSnapshot({ cards })).step?.clock).toEqual({ expiresAtMs: null, lateTitle: "Pick now: card 2" });
    const picked = [{ ...makeCard(0), picked: true }, makeCard(1)];
    expect(evaluateLiveCraftBoard(SAMPLE_POOL, drawSnapshot({ expiresAt, cards: picked })).step?.clock).toBeNull();
    expect(evaluateLiveCraftBoard(SAMPLE_POOL, null).step?.clock).toBeNull();
  });

  it("names a step before the card list is loaded", () => {
    const clue = (clueType: LiveCraftClueType) => ({ clueType, currencyKey: clueType, rarity: "limited" as const, amount: 10, cap: 50 });
    expect(evaluateLiveCraftBoard([], drawSnapshot({})).step).toMatchObject({ short: "Pick any card", clock: { lateTitle: "Pick now: any card" } });
    expect(evaluateLiveCraftBoard([], drawSnapshot({}, [clue("BEST_STAR_RANK"), clue("DIVISION")])).step?.title).toBe('Use "Reveal Highest rank"');
    expect(evaluateLiveCraftBoard([], { ...drawSnapshot({}), activePull: null }).step).toBeNull();
  });

  it("still knows the clues of a new draw after a shuffled one", () => {
    const pool = SAMPLE_POOL.map((p) => ({ ...p, availableSupply: 77 }));
    evaluateLiveCraftBoard(pool, drawSnapshot({ reshuffled: true }));
    const labels = evaluateLiveCraftBoard(pool, drawSnapshot({})).clueAdvice.map((a) => a.verdictLabel);
    expect(labels).not.toContain("Not known yet");
  });

  describe("clue prices of Rare and Super Rare", () => {
    const rules = { refundRatio: 0.2, revealCosts: { standard: { DIVISION: { essenceCost: 500, clueCost: 10 } } } };
    const division = (rarity: "limited" | "rare" | "super_rare", amount: number, live = false) => {
      const snap = drawSnapshot({ rarity, revealCosts: live ? { DIVISION: { essenceCost: 500, clueCost: 10 } } : {} }, [
        { clueType: "DIVISION", currencyKey: "d", rarity, amount, cap: 100 },
      ]);
      return evaluateLiveCraftBoard(SAMPLE_POOL, { ...snap, rarity }, { rarity, rules }).clueAdvice.find((a) => a.clueType === "DIVISION")!;
    };

    it("calls a clue free only when you can pay the higher price too", () => {
      expect(division("limited", 10)).toMatchObject({ priceKnown: true, canUseFreeClues: true });
      expect(division("rare", 10)).toMatchObject({ priceKnown: false, canUseFreeClues: false, verdictLabel: "Check the price on Sorare" });
      expect(division("rare", 20).canUseFreeClues).toBe(true);
      expect(division("super_rare", 30).canUseFreeClues).toBe(false);
      expect(division("super_rare", 40).canUseFreeClues).toBe(true);
      expect(division("super_rare", 5).verdictLabel).toBe("Only with free clues");
    });

    it("uses the price of the draw itself when it is there", () => {
      expect(division("rare", 10, true)).toMatchObject({ priceKnown: true, canUseFreeClues: true });
    });
  });
});
