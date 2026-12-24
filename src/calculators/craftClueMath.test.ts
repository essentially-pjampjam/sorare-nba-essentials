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

  it("prices two players of every star tier", () => {
    const unpriced = pool.map((p) => ({ ...p, floorCents: null }));
    const picks = pickPlayersToPrice(unpriced, ["GOAT-5", "GOAT-6"]);
    expect(picks.slice(0, 2)).toEqual(["GOAT-5", "GOAT-6"]);
    expect(new Set(picks.map((s) => s.split("-")[0])).size).toBe(9);
    expect(picks).toHaveLength(18);
  });

  it("puts the 10 cards of the board first, and never asks again for a player without a listing", () => {
    const unpriced = pool.map((p) => ({ ...p, floorCents: null }));
    const board = Array.from({ length: 10 }, (_, i) => `DNP-${i}`);
    expect(pickPlayersToPrice(unpriced, board).slice(0, 10)).toEqual(board);
    const again = pickPlayersToPrice(unpriced, board, board);
    expect(again.some((s) => board.includes(s))).toBe(false);
    expect(again.filter((s) => s.startsWith("DNP-"))).toHaveLength(2);
  });

  it("names no worth of a craft from one price per star tier", () => {
    const few = (n: number) => pool.map((p) => (Number(p.playerSlug.split("-")[1]) < n ? p : { ...p, floorCents: null }));
    expect(craftValueCents(few(1), 0.2)).toBeNull();
    expect(craftValueCents(few(2), 0.2)).toBeGreaterThan(0);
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
    expect(live.before!.fourStarPct).toBe(100);
    expect(builtIn.before!.fourStarPct).toBeLessThan(20);
  });
});

describe("simulateClues", () => {
  const slot = (change: (c: ClueCandidate) => Partial<ClueCandidate> = () => ({})): ClueCandidate[] => {
    const shares = playerPullShares(pool, "standard");
    return pool.map((p, i) => {
      const meta = NBA_GAMEPLAY_TIER_META[p.gameplayTier as NbaGameplayTier];
      const c = { prob: shares.get(p.playerSlug)!, value: 2 ** meta.stars, tierRank: meta.rank, division: DIVISIONS[i % 6], positions: p.positions };
      return { ...c, ...change(c) };
    });
  };
  const board = (n: number, s = slot()) => ({ slots: Array.from({ length: n }, () => s), bestRank: null });
  const none = {};
  const fifty = { fifty: true };
  const division = { division: true };

  it("matches the exact 50/50 odds", () => {
    const [now, kept] = simulateClues(board(10), [none, fifty], false)!.outcomes;
    const exact = computeEffectiveTierDistribution("standard", { fiftyFiftyActive: true });
    expect(now.fourStarPlus).toBeCloseTo(0.017, 2);
    expect(Math.abs(kept.fourStarPlus - (exact.GOAT + exact.STAR_PLUS + exact.STAR))).toBeLessThan(0.006);
  });

  it("knows how often a 4 star card is on the board", () => {
    const share = simulateClues(board(10), [none], true)!.byBest.filter((b) => b.rank <= 2).reduce((s, b) => s + b.share, 0);
    expect(share).toBeCloseTo(1 - 0.983 ** 10, 6);
  });

  it("puts exactly one sure star card in a Special Star draw", () => {
    const shares = playerPullShares(pool, "special_star");
    const mixed = pool.map((p, i): ClueCandidate => {
      const meta = NBA_GAMEPLAY_TIER_META[p.gameplayTier as NbaGameplayTier];
      return { prob: shares.get(p.playerSlug)!, value: 2 ** meta.stars, tierRank: meta.rank, division: DIVISIONS[i % 6], positions: p.positions };
    });
    const blend = cardTierOdds("special_star");
    const sure: Partial<Record<NbaGameplayTier, number>> = { GOAT: 0.11, STAR_PLUS: 0.3, STAR: 0.59 };
    const sureShare = NBA_GAMEPLAY_TIERS.map((t) => (0.1 * (sure[t] ?? 0)) / blend[t]);
    const sim = simulateClues({ slots: Array.from({ length: 10 }, () => mixed), bestRank: null, sureShare }, [none], true)!;
    expect(sim.byBest.every((b) => b.rank <= 2 || b.share < 1e-9)).toBe(true);
    // One sure card and nine Standard ones: (1 + 9 x 1.7%) / 10 for a blind pick.
    expect(sim.outcomes[0].fourStarPlus).toBeCloseTo((1 + 9 * 0.017) / 10, 2);
  });

  it("gives nothing for a clue that cannot tell the cards apart", () => {
    const [now, after] = simulateClues(board(5, slot(() => ({ division: "PACIFIC" }))), [none, division], false)!.outcomes;
    expect(after.value).toBeCloseTo(now.value, 8);
  });

  it("finds the star when only one division holds one", () => {
    const uneven = board(10, slot((c) => ({ division: c.tierRank <= 2 ? "SOUTHWEST" : "PACIFIC" })));
    // 1 - (1 - 1.7%)^10 = 15.8%: you get it whenever it is on the board.
    expect(simulateClues(uneven, [division], false)!.outcomes[0].fourStarPlus).toBeCloseTo(0.158, 2);
    expect(simulateClues({ slots: [], bestRank: null }, [none], false)).toBeNull();
  });

  it("only plays boards with the best star that Sorare showed", () => {
    const sim = simulateClues({ ...board(10), bestRank: 4 }, [none, { fifty: true, division: true, position: true }], true)!;
    expect(sim.byBest.map((b) => b.rank)).toEqual([4]);
    expect(sim.outcomes[0].fourStarPlus).toBe(0);
    expect(sim.outcomes[1].best).toBeGreaterThan(sim.outcomes[0].best * 1.5);
  });

  it("counts a shuffle only when the picked card is worse than the average card", () => {
    const [now, shuffled] = simulateClues(board(10), [none, { shuffle: true }], false)!.outcomes;
    expect(shuffled.value).toBeGreaterThan(now.value);
  });
});
