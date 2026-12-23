import { describe, expect, it } from "vitest";
import type { DailyPickerPool, DailySlateGame, PlayerSeasonStats, So5FixtureSummary } from "../shared/types";
import { isGameWeekLocked } from "./countdownMath";
import { DAILY_MISSIONS, dailyPicksState } from "./dailyPicksMath";
import { dailySlateState, keepKnownSlate, liveDailyPool, nextTipOffIso, selectDailySlate } from "./dailySlateMath";

const at = (iso: string) => Date.parse(iso);
const game = (tipOffIso: string, homeTeamSlug: string, awayTeamSlug: string): DailySlateGame => ({
  id: `${tipOffIso}:${homeTeamSlug}`,
  tipOffIso,
  homeTeamSlug,
  awayTeamSlug,
  homeAbbr: "H",
  awayAbbr: "A",
  state: "pre",
});
// Dec 23 evening games, no games on Dec 24, then Christmas.
const games = [
  game("2026-12-24T00:00:00Z", "atlanta-hawks", "detroit-pistons"),
  game("2026-12-24T03:30:00Z", "la-clippers", "golden-state-warriors"),
  game("2026-12-25T17:00:00Z", "new-york-knicks", "san-antonio-spurs"),
];
const stats = { "mo bamba": { gamesPlayed: 20 } as PlayerSeasonStats };
const makePool = (now: string, extra: Partial<DailyPickerPool> = {}): DailyPickerPool => ({
  ...selectDailySlate(games, at(now)),
  slateGames: games,
  rosterCards: [],
  statsByName: stats,
  fetchedAt: at(now),
  ...extra,
});
const noon = "2026-12-23T12:00:00Z";
const base = {
  mission: DAILY_MISSIONS.rebounds,
  ownership: "owned" as const,
  pool: makePool(noon),
  poolLoading: false,
  poolFailed: false,
  ideaCount: 0,
};

describe("dailyPicksState", () => {
  it("is loading, not empty, before the first answer", () => {
    expect(dailyPicksState({ ...base, pool: null })).toBe("loading");
    expect(dailyPicksState({ ...base, pool: null, poolLoading: true, poolFailed: true })).toBe("loading");
    expect(dailyPicksState({ ...base, pool: null, poolFailed: true })).toBe("failed");
  });

  it("does not wait for rosters when only your own cards are shown", () => {
    const pool = makePool(noon, { rosterPending: true });
    expect(dailyPicksState({ ...base, pool, poolLoading: true })).toBe("ready");
    expect(dailyPicksState({ ...base, pool, poolLoading: true, ownership: "not_owned" })).toBe("loading_rosters");
    expect(dailyPicksState({ ...base, pool, poolLoading: true, ownership: "all", ideaCount: 3 })).toBe("ready");
  });

  it("says so when stats are missing, but only for pickers that use them", () => {
    const pool = makePool(noon, { statsByName: {} });
    expect(dailyPicksState({ ...base, pool })).toBe("stats_failed");
    expect(dailyPicksState({ ...base, pool, mission: DAILY_MISSIONS.pro_daily })).toBe("ready");
  });

  it("never offers picks when the games are unknown or over", () => {
    expect(dailyPicksState({ ...base, pool: makePool(noon, { slateUnavailable: true }) })).toBe("failed");
    expect(dailyPicksState({ ...base, pool: makePool("2026-12-24T04:00:00Z") })).toBe("no_games");
  });
});

describe("liveDailyPool", () => {
  it("drops a game the moment it starts, without a new request", () => {
    const pool = makePool(noon);
    expect(liveDailyPool(pool, at("2026-12-23T12:01:00Z"))).toBe(pool);
    expect(liveDailyPool(pool, at("2026-12-24T00:01:00Z"))?.window.teamSlugs).toEqual(["la-clippers", "golden-state-warriors"]);
  });

  it("knows the difference between no games and unknown games", () => {
    const after = liveDailyPool(makePool(noon), at("2026-12-24T04:00:00Z"));
    expect(after?.window.teamSlugs).toEqual([]);
    expect(after?.window.lockedGames).toHaveLength(2);
    expect(dailySlateState(after, false, false)).toBe("no_games");
    expect(nextTipOffIso(after, at("2026-12-24T04:00:00Z"))).toBe("2026-12-25T17:00:00Z");
  });

  it("reaches the Christmas games on their own picker day", () => {
    const day = liveDailyPool(makePool(noon), at("2026-12-25T08:00:00Z"));
    expect(dailySlateState(day, false, false)).toBe("today");
    expect(day?.window.teamSlugs).toContain("new-york-knicks");
  });

  it("keeps known games when one reload fails, but not for long", () => {
    const prev = makePool(noon);
    const failed = makePool("2026-12-23T12:10:00Z", { slateUnavailable: true, slateGames: [] });
    expect(keepKnownSlate(prev, failed).slateGames).toBe(games);
    expect(keepKnownSlate(prev, { ...failed, fetchedAt: at("2026-12-24T12:00:00Z") }).slateUnavailable).toBe(true);
  });
});

describe("isGameWeekLocked", () => {
  const gw = (cutOffDate: string): So5FixtureSummary => ({ slug: "gw", displayName: "Game Week 20", cutOffDate, endDate: "", aasmState: "opened" });
  it("is only true when the opened Game Week has passed its cutoff", () => {
    expect(isGameWeekLocked([gw("2026-12-25T17:00:00Z")], at(noon))).toBe(false);
    expect(isGameWeekLocked([gw("2026-12-25T17:00:00Z")], at("2026-12-25T17:00:01Z"))).toBe(true);
    expect(isGameWeekLocked([], at(noon))).toBe(false);
  });
});
