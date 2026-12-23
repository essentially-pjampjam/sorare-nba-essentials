import { describe, expect, it } from "vitest";
import type { CraftDrawOdds, CraftPoolPlayer, LiveCraftSnapshot, NbaGameplayTier } from "../shared/types";
import { simulateClues, type ClueCandidate } from "./craftClueMath";
import { buildPriceEstimator, cardTierOdds, craftValueCents, pickPlayersToPrice, playerPullShares } from "./craftOdds";
import { computeEffectiveTierDistribution, evaluateLiveCraftBoard } from "./liveCraftMath";
import { DEFAULT_CRAFT_CLUES, evaluateCraftPool } from "./craftAdvisorMath";
import { NBA_GAMEPLAY_TIER_META, NBA_GAMEPLAY_TIERS } from "../shared/constants";

const DIVISIONS = ["ATLANTIC", "CENTRAL", "SOUTHEAST", "NORTHWEST", "PACIFIC", "SOUTHWEST"];
const POSITIONS = ["basketball_guard", "basketball_forward", "basketball_center"] as const;
const player = (tier: NbaGameplayTier, i: number, floorCents: number | null = null, supply = 100): CraftPoolPlayer => ({
  playerSlug: `${tier}-${i}`,
  playerName: `${tier} ${i}`,
  age: 25,
  positions: [POSITIONS[i % 3]],
  teamName: null,
  teamSlug: null,
  conference: null,
  gameplayTier: tier,
  averageL10: 20,
  qualityTier: "TIER_4",
  availableSupply: supply,
  floorCents,
  floorCardSlug: null,
  marketUrl: "",
});
const pool = NBA_GAMEPLAY_TIERS.flatMap((t) => Array.from({ length: 12 }, (_, i) => player(t, i, Math.round(20 * 2 ** (NBA_GAMEPLAY_TIER_META[t].stars * 1.6)))));

describe("craftOdds", () => {
  it("gives each tier Sorare's share, split by supply inside the tier", () => {
    const shares = playerPullShares([player("GOAT", 0, null, 10), player("GOAT", 1, null, 30), ...pool.filter((p) => p.gameplayTier !== "GOAT")], "standard");
    expect(shares.get("GOAT-0")! + shares.get("GOAT-1")!).toBeCloseTo(0.003, 6);
    expect(shares.get("GOAT-1")! / shares.get("GOAT-0")!).toBeCloseTo(3, 6);
    expect(cardTierOdds("special_star").GOAT).toBeCloseTo(0.1 * 0.11 + 0.9 * 0.003, 6);
  });

  it("estimates a missing price from the same or neighbouring tiers, never below the priced ones", () => {
    const price = buildPriceEstimator([player("GOAT", 0, 16000), player("STAR", 0, 4000), player("STAR", 1, 6000), player("ROSTER", 0, 100)]);
    expect(price(player("STAR", 9))).toBe(5000);
    expect(price(player("IMPACT", 9))).toBeGreaterThan(100);
    expect(price(player("IMPACT", 9))).toBeLessThan(5000);
    expect(price(player("DNP", 9))).toBeNull();
  });

  it("values a craft above the plain Standard average, and not at all when most of the odds have no price", () => {
    const shares = playerPullShares(pool, "standard");
    const standard = pool.reduce((s, p) => s + (shares.get(p.playerSlug) ?? 0) * p.floorCents!, 0);
    expect(craftValueCents(pool, 0.2)!).toBeGreaterThan(standard);
    expect(craftValueCents(pool.map((p) => (p.gameplayTier === "GOAT" ? p : { ...p, floorCents: null })), 0.2)).toBeNull();
  });

  it("prices one player of every star tier first", () => {
    const unpriced = pool.map((p) => ({ ...p, floorCents: null }));
    const picks = pickPlayersToPrice(unpriced, ["GOAT-5", "GOAT-6"]);
    expect(new Set(picks.map((s) => s.split("-")[0])).size).toBe(9);
    expect(picks).toHaveLength(10);
  });
});

describe("live odds table", () => {
  // Today the live table equals the built-in one, so only a different table shows that every step uses it.
  const onlyGoat = { tierOddsPct: { GOAT: 100 } };
  const drawOdds: CraftDrawOdds = { standard: onlyGoat, full_roster: onlyGoat, full_key: onlyGoat, special_star: onlyGoat };
  const snapshot = (odds: CraftDrawOdds | null): LiveCraftSnapshot => ({
    rarity: "limited",
    pageUrl: "",
    userSlug: null,
    essenceBalance: 300,
    activePull: null,
    clueBalances: [{ clueType: "DIVISION", currencyKey: "LIMITED_DIVISION_CRAFT_CLUE", rarity: "limited", amount: 50, cap: 50 }],
    promoEvent: null,
    drawOdds: odds,
    scannedAt: 0,
  });

  it("changes the pool list, the craft value, the board and the clue advice", () => {
    const goats = (odds: CraftDrawOdds | null) =>
      evaluateCraftPool(pool, DEFAULT_CRAFT_CLUES, undefined, odds);
    expect(goats(drawOdds).expectedValueCents).toBe(pool.find((p) => p.gameplayTier === "GOAT")!.floorCents);
    expect(goats(null).expectedValueCents!).toBeLessThan(goats(drawOdds).expectedValueCents! / 2);
    expect(craftValueCents(pool, 0.2, undefined, drawOdds)!).toBeGreaterThan(craftValueCents(pool, 0.2)! * 2);

    const live = evaluateLiveCraftBoard(pool, snapshot(drawOdds));
    const builtIn = evaluateLiveCraftBoard(pool, snapshot(null));
    expect(live.boardGoatPct).toBeCloseTo(100, 1);
    expect(builtIn.boardGoatPct).toBeLessThan(10);
    expect(live.cluePlan!.fourStarPlusNowPct).toBe(100);
    expect(builtIn.cluePlan!.fourStarPlusNowPct).toBeLessThan(20);
  });
});

describe("simulateClues", () => {
  const slot = (): ClueCandidate[] => {
    const shares = playerPullShares(pool, "standard");
    return pool.map((p, i) => ({
      prob: shares.get(p.playerSlug)!,
      value: p.floorCents!,
      tierRank: NBA_GAMEPLAY_TIER_META[p.gameplayTier as NbaGameplayTier].rank,
      isFourStarPlus: NBA_GAMEPLAY_TIER_META[p.gameplayTier as NbaGameplayTier].stars >= 4,
      division: DIVISIONS[i % 6],
      positions: p.positions,
    }));
  };
  const board = Array.from({ length: 10 }, slot);
  const sim = simulateClues(board, new Set(["FIFTY_FIFTY", "DIVISION"]))!;

  it("matches the exact 50/50 odds", () => {
    const exact = computeEffectiveTierDistribution("standard", { fiftyFiftyActive: true });
    expect(sim.now.fourStarPlus).toBeCloseTo(0.017, 2);
    expect(Math.abs(sim.after.FIFTY_FIFTY!.fourStarPlus - (exact.GOAT + exact.STAR_PLUS + exact.STAR))).toBeLessThan(0.006);
  });

  it("gives nothing for a clue that cannot tell the cards apart", () => {
    const same = Array.from({ length: 5 }, () => slot().map((c) => ({ ...c, division: "PACIFIC" })));
    const res = simulateClues(same, new Set())!;
    expect(Math.abs(res.after.DIVISION!.value / res.now.value - 1)).toBeLessThan(0.02);
    expect(res.after.FIFTY_FIFTY).toBeUndefined();
  });

  it("finds the star when only one division holds one", () => {
    const uneven = Array.from({ length: 10 }, () => slot().map((c) => ({ ...c, division: c.isFourStarPlus ? "SOUTHWEST" : "PACIFIC" })));
    const res = simulateClues(uneven, new Set())!;
    // 1 - (1 - 1.7%)^10 = 15.8%: you get it whenever it is on the board.
    expect(Math.abs(res.after.DIVISION!.fourStarPlus - 0.158)).toBeLessThan(0.03);
    expect(simulateClues([], new Set())).toBeNull();
  });
});
