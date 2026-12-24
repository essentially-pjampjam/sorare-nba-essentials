import { describe, expect, it } from "vitest";
import {
  DEFAULT_CRAFT_CLUES,
  evaluateCraftPool,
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
    // Sorare's tier odds: 0.3% for 5 stars against 15.5% for 2 stars, however many cards each has.
    const baseline = evaluateCraftPool(pool, DEFAULT_CRAFT_CLUES);
    const t0 = (0.3 / 15.8) * 100;
    expect(baseline.tier0ChancePct).toBeCloseTo(t0, 4);
    expect(baseline.tier0DeltaPct).toBeCloseTo(0, 4);

    // Reveal clue: Center position -> eliminates Bench Guard -> only 5 stars are left
    const afterCenter = evaluateCraftPool(pool, {
      ...DEFAULT_CRAFT_CLUES,
      positions: ["basketball_center"],
    });
    expect(afterCenter.filteredCount).toBe(2);
    expect(afterCenter.tier0ChancePct).toBeCloseTo(100, 4);
    expect(afterCenter.tier0DeltaPct).toBeCloseTo(100 - t0, 4);
    expect(afterCenter.expectedValueCents).toBe(15250);
    expect(afterCenter.candidates[0].oddsMultiplier).toBeCloseTo(100 / t0, 4);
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
    expect(res.candidates[0].advancesCollection).toBe(true);
  });

  it("keeps the real chance of a player when you only search or filter by stars", () => {
    const real = evaluateCraftPool(pool, DEFAULT_CRAFT_CLUES).candidates.find((c) => c.player.playerSlug === "wemby")!.pullChancePct;
    const searched = evaluateCraftPool(pool, { ...DEFAULT_CRAFT_CLUES, searchQuery: "wemb" });
    expect(searched.candidates).toHaveLength(1);
    expect(searched.candidates[0].pullChancePct).toBeCloseTo(real, 8);
    const stars = evaluateCraftPool(pool, { ...DEFAULT_CRAFT_CLUES, minStars: 4 });
    expect(stars.candidates.map((c) => c.player.playerSlug)).toEqual(["wemby", "jokic"]);
    expect(stars.candidates[0].pullChancePct).toBeCloseTo(real, 8);
  });

  it("points out a player with far fewer cards left than others of the same stars", () => {
    const three = [100, 90, 40].map((availableSupply, i) => makePlayer({ playerSlug: `p${i}`, gameplayTier: "STAR", availableSupply }));
    const flagged = evaluateCraftPool(three, DEFAULT_CRAFT_CLUES).candidates.filter((c) => c.fewLeft).map((c) => c.player.playerSlug);
    expect(flagged).toEqual(["p2"]);
  });

  it("raises the chances when a clue rules players out", () => {
    const east = evaluateCraftPool(pool, { ...DEFAULT_CRAFT_CLUES, division: "NORTHWEST" });
    expect(east.candidates.map((c) => c.player.playerSlug)).toEqual(["jokic"]);
    expect(east.candidates[0].pullChancePct).toBeCloseTo(100, 8);
  });

  it("weighs the four draws together before a craft", () => {
    const five = (drawType: "any" | "standard" | "full_key") => evaluateCraftPool(pool, { ...DEFAULT_CRAFT_CLUES, drawType }).tier0ChancePct;
    // Only 5 star cards of this pool fit a Full Key draw.
    expect(five("full_key")).toBeCloseTo(100, 8);
    expect(five("any")).toBeGreaterThan(five("standard"));
    expect(five("any")).toBeLessThan(100);
  });
});
