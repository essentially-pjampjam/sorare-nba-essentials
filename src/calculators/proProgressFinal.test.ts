import { describe, expect, it } from "vitest";
import type { CurrentLineupEntry, LeaderboardBenchmark, ProProgressRecord } from "../shared/types";
import { combineProHistories, mergeProProgressHistory, summarizeProHistory, summarizeProSeasonPulse } from "./proProgressMath";

const lb = "nba-21-23-nov-2026-nba_limited_in_season_champion";
const lineup = (over: Partial<CurrentLineupEntry>): CurrentLineupEntry => ({
  id: "a",
  name: "a",
  leaderboardSlug: lb,
  leaderboardName: "Champion",
  draft: false,
  cardSlugs: [],
  captainCardSlug: null,
  source: "page",
  rank: 20,
  score: 300,
  totalEntries: 1000,
  ...over,
});
const rec = (over: Partial<ProProgressRecord>): ProProgressRecord => ({
  lineupId: "a",
  fixtureSlug: "gw1",
  leaderboardSlug: lb,
  leaderboardName: "Champion",
  rank: 10,
  score: 200,
  totalEntries: 1000,
  paidPlaces: 300,
  cashPlaces: 50,
  updatedAt: 1,
  final: true,
  ...over,
});

describe("final Game Week results", () => {
  it("keeps the final rank when an older page still shows a running one", () => {
    const live = mergeProProgressHistory([], [lineup({ final: false })], [], 1);
    const closed = mergeProProgressHistory(live, [lineup({ rank: 400, final: true, weekEndMs: 5 })], [], 2);
    expect(closed[0]).toMatchObject({ rank: 400, final: true, weekEndMs: 5, updatedAt: 2 });
    expect(mergeProProgressHistory(closed, [lineup({ rank: 20, final: false })], [], 3)).toEqual(closed);
  });

  it("changes nothing for the same reading, and adds the reward places when they are known", () => {
    const first = mergeProProgressHistory([], [lineup({ final: true })], [], 1);
    expect(mergeProProgressHistory(first, [lineup({ final: true })], [], 2)).toEqual(first);
    const bench = { fixtureSlug: "nba-21-23-nov-2026", leaderboardSlug: lb, displayName: "Champion", totalEntries: 1000, paidPlaces: 300, cashPlaces: 50 } as LeaderboardBenchmark;
    expect(mergeProProgressHistory(first, [], [bench], 3)[0]).toMatchObject({ paidPlaces: 300, cashPlaces: 50, updatedAt: 1 });
  });

  it("leaves lineups that did not play yet out, and running weeks out of the hit rate", () => {
    const history = [
      rec({ lineupId: "a" }),
      rec({ lineupId: "b", rank: null, final: false }),
      rec({ lineupId: "c", fixtureSlug: "gw2", rank: 900, final: false, updatedAt: 9 }),
      rec({ lineupId: "d", fixtureSlug: "gw3", rank: null, final: false }),
    ];
    const weeks = summarizeProHistory(history);
    expect(weeks.map((w) => [w.fixtureSlug, w.lineups, w.isFinal])).toEqual([
      ["gw2", 1, false],
      ["gw1", 1, true],
    ]);
    expect(summarizeProSeasonPulse(history)).toMatchObject({ gameWeeks: 1, rewardHitRatePct: 100, currentRewardStreak: 1 });
  });

  it("orders a week that was opened late by its own date", () => {
    const weeks = summarizeProHistory([
      rec({ fixtureSlug: "old", weekEndMs: 100, updatedAt: 900 }),
      rec({ lineupId: "b", fixtureSlug: "new", weekEndMs: 500, updatedAt: 600 }),
    ]);
    expect(weeks.map((w) => w.fixtureSlug)).toEqual(["new", "old"]);
  });

  it("joins two devices: final wins, else the newer reading, newest first, 300 kept", () => {
    const joined = combineProHistories(
      [rec({ lineupId: "x", rank: 5, final: false, updatedAt: 50 }), rec({ lineupId: "y", rank: 1, updatedAt: 3 })],
      [rec({ lineupId: "x", rank: 7, final: true, updatedAt: 10 }), rec({ lineupId: "y", rank: 2, updatedAt: 9 })],
    );
    expect(joined.map((r) => [r.lineupId, r.rank])).toEqual([["x", 7], ["y", 2]]);
    const many = Array.from({ length: 400 }, (_, i) => rec({ lineupId: `l${i}`, updatedAt: i }));
    const capped = combineProHistories(many, []);
    expect(capped).toHaveLength(300);
    expect(capped[0].updatedAt).toBe(399);
  });
});
