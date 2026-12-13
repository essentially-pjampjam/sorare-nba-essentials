import { describe, expect, it } from "vitest";
import { simulateLineupMonteCarlo, type MonteCarloSlotInput } from "./monteCarloMath";

describe("M2 monteCarloMath (2,000-sample deterministic peak-game simulator)", () => {
  const sampleLineup: MonteCarloSlotInput[] = [
    { slug: "p1", teamSlug: "denver-nuggets", singleGameMean: 42, gamesInWindow: 3, multiplier: 1.1 },
    { slug: "p2", teamSlug: "boston-celtics", singleGameMean: 34, gamesInWindow: 2, multiplier: 1.05 },
    { slug: "p3", teamSlug: "boston-celtics", singleGameMean: 28, gamesInWindow: 2, multiplier: 1.05 },
    { slug: "p4", teamSlug: "miami-heat", singleGameMean: 24, gamesInWindow: 3, multiplier: 1.0 },
    { slug: "p5", teamSlug: "dallas-mavericks", singleGameMean: 18, gamesInWindow: 1, multiplier: 1.0 },
  ];

  it("is 100% deterministic for identical inputs and produces valid ordered percentiles", () => {
    const a = simulateLineupMonteCarlo(sampleLineup, {
      rewardCutoff: 185,
      cashCutoff: 215,
      topTenCutoff: 255,
    });
    const b = simulateLineupMonteCarlo(sampleLineup, {
      rewardCutoff: 185,
      cashCutoff: 215,
      topTenCutoff: 255,
    });
    expect(a).toEqual(b);
    expect(a.samples).toBe(2000);
    expect(a.p10Floor).toBeGreaterThan(0);
    expect(a.p50Median).toBeGreaterThanOrEqual(a.p10Floor);
    expect(a.p90Ceiling).toBeGreaterThanOrEqual(a.p50Median);
    expect(a.p95Moonshot).toBeGreaterThanOrEqual(a.p90Ceiling);
    expect(a.rewardOddsPct!).toBeGreaterThanOrEqual(a.cashOddsPct!);
    expect(a.cashOddsPct!).toBeGreaterThanOrEqual(a.topTenOddsPct!);
  });

  it("models Sorare NBA best-of-N peak-game upside (3 games beats 1 game)", () => {
    const oneGame = simulateLineupMonteCarlo(
      sampleLineup.map((s) => ({ ...s, gamesInWindow: 1 })),
      { rewardCutoff: 180 },
    );
    const threeGames = simulateLineupMonteCarlo(
      sampleLineup.map((s) => ({ ...s, gamesInWindow: 3 })),
      { rewardCutoff: 180 },
    );
    expect(threeGames.mean).toBeGreaterThan(oneGame.mean + 20);
    expect(threeGames.p90Ceiling).toBeGreaterThan(oneGame.p90Ceiling);
    expect(threeGames.rewardOddsPct!).toBeGreaterThan(oneGame.rewardOddsPct!);
  });

  it("scores 0-game, 0-mean, OUT (playProbability 0), and empty lineups honestly at 0", () => {
    const empty = simulateLineupMonteCarlo([], { rewardCutoff: 150 });
    expect(empty.mean).toBe(0);
    expect(empty.rewardOddsPct).toBe(0);

    const outLineup = simulateLineupMonteCarlo([
      { slug: "out-1", singleGameMean: 40, gamesInWindow: 3, playProbability: 0 },
      { slug: "nogame-2", singleGameMean: 35, gamesInWindow: 0, playProbability: 1 },
      { slug: "dnp-3", singleGameMean: 0, gamesInWindow: 2, playProbability: 1 },
    ]);
    expect(outLineup.mean).toBe(0);
    expect(outLineup.p90Ceiling).toBe(0);
  });

  it("applies exact negative teammate correlation by default (-0.05) and reduces same-team spread vs positive correlation", () => {
    const stackedTeam: MonteCarloSlotInput[] = [
      { slug: "s1", teamSlug: "boston-celtics", singleGameMean: 32, gamesInWindow: 1 },
      { slug: "s2", teamSlug: "boston-celtics", singleGameMean: 30, gamesInWindow: 1 },
      { slug: "s3", teamSlug: "boston-celtics", singleGameMean: 28, gamesInWindow: 1 },
      { slug: "s4", teamSlug: "boston-celtics", singleGameMean: 26, gamesInWindow: 1 },
    ];
    const negCorr = simulateLineupMonteCarlo(stackedTeam, {}, { samples: 3000 });
    const posCorr = simulateLineupMonteCarlo(stackedTeam, {}, { samples: 3000, teamCorrelation: 0.35 });
    const negSpread = negCorr.p90Ceiling - negCorr.p10Floor;
    const posSpread = posCorr.p90Ceiling - posCorr.p10Floor;
    expect(negSpread).toBeLessThan(posSpread);
  });
});
