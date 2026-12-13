import { describe, expect, it } from "vitest";
import {
  DEFAULT_CRAFT_CLUES,
  evaluateCraftDrawDecisions,
  evaluateCraftPool,
  evaluateShuffleDecision,
  recommendBestCraftClue,
} from "./craftAdvisorMath";
import type { CraftPoolPlayer } from "../shared/types";

function makePlayer(overrides: Partial<CraftPoolPlayer>): CraftPoolPlayer {
  return {
    playerSlug: "p-default",
    playerName: "Player Default",
    age: 24,
    positions: ["basketball_guard"],
    teamName: "San Antonio Spurs",
    teamSlug: "san-antonio-spurs",
    conference: "WEST",
    averageL10: 35,
    qualityTier: "TIER_2",
    availableSupply: 100,
    floorCents: 500,
    floorCardSlug: "p-default-card",
    marketUrl: "https://sorare.com/nba/cards/p-default-card",
    ...overrides,
  };
}

describe("craftAdvisorMath", () => {
  const pool: CraftPoolPlayer[] = [
    makePlayer({
      playerSlug: "wemby",
      playerName: "Victor Wembanyama",
      age: 22,
      positions: ["basketball_center", "basketball_forward"],
      teamSlug: "san-antonio-spurs",
      conference: "WEST",
      averageL10: 66,
      qualityTier: "TIER_0",
      availableSupply: 100,
      floorCents: 18500,
    }),
    makePlayer({
      playerSlug: "jokic",
      playerName: "Nikola Jokic",
      age: 31,
      positions: ["basketball_center"],
      teamSlug: "denver-nuggets",
      conference: "WEST",
      averageL10: 60,
      qualityTier: "TIER_0",
      availableSupply: 100,
      floorCents: 12000,
    }),
    makePlayer({
      playerSlug: "bench-guard",
      playerName: "Bench Guard",
      age: 26,
      positions: ["basketball_guard"],
      teamSlug: "miami-heat",
      teamName: "Miami Heat",
      conference: "EAST",
      averageL10: 18,
      qualityTier: "TIER_4",
      availableSupply: 800,
      floorCents: 50,
    }),
  ];

  it("computes baseline vs post-clue win probability percentage shifts and EV", () => {
    // Baseline: 200 / 1000 = 20% T0
    const baseline = evaluateCraftPool(pool, DEFAULT_CRAFT_CLUES);
    expect(baseline.tier0ChancePct).toBeCloseTo(20, 4);
    expect(baseline.tier0DeltaPct).toBeCloseTo(0, 4);
    expect(baseline.mostExpensivePlayer?.player.playerSlug).toBe("wemby");

    // Reveal clue: Center position -> eliminates Bench Guard -> T0 jumps from 20% to 100% (+80%!)
    const afterCenter = evaluateCraftPool(pool, {
      ...DEFAULT_CRAFT_CLUES,
      positions: ["basketball_center"],
    });
    expect(afterCenter.filteredCount).toBe(2);
    expect(afterCenter.tier0ChancePct).toBeCloseTo(100, 4);
    expect(afterCenter.tier0DeltaPct).toBeCloseTo(80, 4);
    expect(afterCenter.expectedValueCents).toBe(15250);
    expect(afterCenter.candidates[0].oddsMultiplier).toBeCloseTo(5, 4);
  });

  it("excludes seen players and flags incomplete collection overlaps", () => {
    const res = evaluateCraftPool(
      pool,
      {
        ...DEFAULT_CRAFT_CLUES,
        positions: ["basketball_center"],
        excludedPlayerSlugs: ["wemby"],
      },
      new Set(["jokic"]),
    );

    expect(res.filteredCount).toBe(1);
    expect(res.candidates[0].player.playerSlug).toBe("jokic");
    expect(res.candidates[0].pullChancePct).toBeCloseTo(100, 4);
    expect(res.bestCollectionNeedPlayer?.player.playerSlug).toBe("jokic");
  });

  it("filters by NBA division, Special Draw types, nationality & stars, ranks division EVOI, and evaluates Keep 5 / 10% Refund / Shuffle EV", () => {
    const extendedPool: CraftPoolPlayer[] = [
      ...pool.map((p) =>
        p.playerSlug === "wemby"
          ? { ...p, countryCode: "FR", starCost: 5.0 }
          : p.playerSlug === "jokic"
            ? { ...p, countryCode: "RS", starCost: 5.0 }
            : { ...p, countryCode: "US", starCost: 1.5 },
      ),
      makePlayer({
        playerSlug: "ed-dyson",
        playerName: "Dyson Daniels",
        teamSlug: "atlanta-hawks",
        teamName: "Atlanta Hawks",
        conference: "EAST",
        countryCode: "AU",
        positions: ["basketball_guard"],
        qualityTier: "TIER_2",
        averageL10: 36,
        starCost: 3.5,
        availableSupply: 150,
        floorCents: 2200,
      }),
    ];

    // Special T2+ excludes TIER_4 bench guard
    const t2Plus = evaluateCraftPool(extendedPool, {
      ...DEFAULT_CRAFT_CLUES,
      drawType: "special_t2_plus",
    });
    expect(t2Plus.filteredCount).toBe(3);
    expect(t2Plus.candidates.some((c) => c.player.playerSlug === "bench-guard")).toBe(false);

    // Special Full Star restricts strictly to T0 + T1
    const fullStar = evaluateCraftPool(extendedPool, {
      ...DEFAULT_CRAFT_CLUES,
      drawType: "special_full_star",
    });
    expect(fullStar.filteredCount).toBe(2);

    // Aim for Star guarantees >=10% T0 even if raw pool share is lower
    const aimStarPool: CraftPoolPlayer[] = [
      makePlayer({ playerSlug: "star-1", qualityTier: "TIER_0", availableSupply: 20, floorCents: 10000 }),
      makePlayer({ playerSlug: "role-1", qualityTier: "TIER_4", availableSupply: 980, floorCents: 100 }),
    ];
    const aimStar = evaluateCraftPool(aimStarPool, {
      ...DEFAULT_CRAFT_CLUES,
      drawType: "special_aim_star",
    });
    expect(aimStar.tier0ChancePct).toBeGreaterThanOrEqual(10);

    // Division + Nationality + Star filter
    const divIntl = evaluateCraftPool(extendedPool, {
      ...DEFAULT_CRAFT_CLUES,
      division: "NORTHWEST",
      nationalityScope: "INTL",
      minStars: 4.5,
    });
    expect(divIntl.candidates.map((c) => c.player.playerSlug)).toEqual(["jokic"]);

    // 1ST Collect Quest label attached to rookie / playoff / non-playoff pulls
    expect(t2Plus.candidates.find((c) => c.player.playerSlug === "wemby")?.questLabels.length).toBeGreaterThan(0);

    // EVOI ranking includes division & nationality dimensions
    const evoi = recommendBestCraftClue(extendedPool, DEFAULT_CRAFT_CLUES);
    expect(evoi.rankedClues.some((c) => c.id === "division")).toBe(true);
    expect(evoi.rankedClues.some((c) => c.id === "nationality")).toBe(true);

    // Keep Best 5 EV lift + 10% Refund break-even
    const baseEval = evaluateCraftPool(extendedPool, DEFAULT_CRAFT_CLUES);
    const decisions = evaluateCraftDrawDecisions(baseEval, {
      drawType: "standard",
      craftCostEssence: 1000,
      keep5CostEssence: 1000,
      refundPct: 10,
    });
    expect(decisions.keep5.keep5Tier0Pct).toBeGreaterThan(decisions.keep5.baseTier0Pct);
    expect(decisions.keep5.evLiftCents).toBeGreaterThan(0);
    expect(decisions.refund.refundEssence).toBe(100);
    expect(decisions.refund.breakEvenFloorCents).toBeGreaterThan(0);

    // Post-pick Shuffle EV: cheap pull + juicy missed board -> SHUFFLE; keeping top hit -> KEEP
    const doShuffle = evaluateShuffleDecision({
      pulledFloorCents: 100,
      missedBoardFloorsCents: [8000, 3000, 1500, 900],
      shuffleCostEssence: 0,
      essenceValuePer1000Cents: 2500,
    });
    expect(doShuffle.verdict).toBe("SHUFFLE");
    expect(doShuffle.netGainCents).toBeGreaterThan(0);

    const keepHit = evaluateShuffleDecision({
      pulledFloorCents: 12000,
      missedBoardFloorsCents: [200, 150, 100],
      shuffleCostEssence: 1000,
      essenceValuePer1000Cents: 2500,
    });
    expect(keepHit.verdict).toBe("KEEP");
    expect(keepHit.netGainCents).toBeLessThan(0);
  });

  it("defaults Essence Refund rule to 20% (200E on 1,000E) when refundPct is omitted", () => {
    const baseEval = evaluateCraftPool(pool, DEFAULT_CRAFT_CLUES);
    const decisions = evaluateCraftDrawDecisions(baseEval, {
      drawType: "standard",
      craftCostEssence: 1000,
    });
    expect(decisions.refund.refundPct).toBe(20);
    expect(decisions.refund.refundEssence).toBe(200);
    expect(decisions.refund.breakEvenFloorCents).toBe(
      Math.round((baseEval.expectedValueCents ?? 0) * 0.2),
    );
  });
});
