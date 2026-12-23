import { describe, expect, it } from "vitest";
import type { LeaderboardBenchmark } from "../shared/types";
import { benchmarksForRarity, forecastBenchmarks, withCutoffUncertainty, type CutoffGameWeek } from "./cutoffForecastMath";

/** Real Limited In-Season Contender lines, Nov-Dec 2026: [Game Week, NBA games, top 20%, top 45%]. */
const REAL: Array<[string, number, number, number]> = [["19-21-dec", 26, 182.27, 160.66], ["15-18-dec", 29, 183.69, 159.05], ["12-14-dec", 15, 153.43, 128.38], ["8-11-dec", 19, 151.24, 132.8], ["5-7-dec", 11, 157.73, 131.4], ["1-4-dec", 29, 185.1, 160.68], ["28-30-nov", 26, 172.92, 149.73], ["24-26-nov", 22, 173.71, 151.79], ["21-23-nov", 22, 171.55, 148.08], ["17-20-nov", 29, 181.78, 159.59], ["14-16-nov", 23, 174.85, 152.49], ["10-13-nov", 28, 179.38, 154.12], ["7-9-nov", 23, 170.8, 144.1], ["3-6-nov", 31, 178.05, 155.37]];

const week = ([gw, games, top20, mid]: (typeof REAL)[number], idx: number): CutoffGameWeek => ({
  fixtureSlug: `nba-${gw}-2026`,
  fixtureName: `Game Week ${idx}`,
  endDate: new Date(Date.UTC(2026, 11, 21) - idx * 3.5 * 86_400_000).toISOString(),
  games,
  benchmarks: [
    {
      fixtureSlug: `nba-${gw}-2026`,
      fixtureName: `Game Week ${idx}`,
      leaderboardSlug: `nba-${gw}-2026-nba_limited_in_season_contender`,
      displayName: "Limited Contender",
      format: "contender_11",
      seasonScope: "in_season",
      rarity: "limited",
      totalEntries: 6000,
      paidPlaces: 2500,
      rewardWinRatePct: 42,
      paidCutoffScore: mid,
      top20Score: top20,
      top5Score: null,
      podiumScore: null,
      top1Score: null,
    } satisfies LeaderboardBenchmark,
  ],
});
const WEEKS = REAL.map(week); // newest first

describe("cutoffForecastMath", () => {
  it("beats using the last Game Week alone on 14 real Game Weeks", () => {
    let last = 0;
    let forecast = 0;
    let n = 0;
    for (let i = 0; i + 3 < WEEKS.length; i += 1) {
      const past = WEEKS.slice(i + 1);
      const real = WEEKS[i].benchmarks[0].paidCutoffScore as number;
      forecast += ((forecastBenchmarks(past, WEEKS[i].games)[0].paidCutoffScore as number) / real - 1) ** 2;
      last += ((past[0].benchmarks[0].paidCutoffScore as number) / real - 1) ** 2;
      n += 1;
    }
    expect(Math.sqrt(forecast / n)).toBeLessThan(0.075);
    expect(Math.sqrt(forecast)).toBeLessThan(Math.sqrt(last) * 0.75);
  });

  it("raises the line for a busier Game Week and reports its uncertainty", () => {
    const quiet = forecastBenchmarks(WEEKS, 12)[0];
    const busy = forecastBenchmarks(WEEKS, 30)[0];
    expect(busy.paidCutoffScore as number).toBeGreaterThan(quiet.paidCutoffScore as number);
    expect(busy.forecast?.gameWeeks).toBe(8);
    expect(busy.forecast?.errorPct).toBeGreaterThanOrEqual(0.05);
    expect(forecastBenchmarks(WEEKS.slice(0, 1), null)[0].forecast?.errorPct).toBe(0.09);
  });

  it("widens odds by the uncertainty of the line", () => {
    expect(withCutoffUncertainty(20, null)).toBe(20);
    const bm = forecastBenchmarks(WEEKS, 25)[0];
    expect(withCutoffUncertainty(20, bm)).toBeGreaterThan(20);
    expect(withCutoffUncertainty(20, bm)).toBeLessThan(26);
  });

  it("keeps rarities apart and falls back only when one has no lines", () => {
    const lim = forecastBenchmarks(WEEKS, 25);
    const rare = lim.map((b) => ({ ...b, rarity: "rare" as const }));
    expect(benchmarksForRarity([...lim, ...rare], "rare")).toEqual(rare);
    expect(benchmarksForRarity(lim, "unique")).toEqual(lim);
  });
});
