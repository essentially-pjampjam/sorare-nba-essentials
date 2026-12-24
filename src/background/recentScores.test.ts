import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DailySlateGame } from "../shared/types";
import { RateLimitedError } from "./rateLimitQueue";
import { getRecentScores, teamsWithRunningGame, toTeamScores, type RawPlayerGames } from "./recentScores";

const NOW = Date.parse("2026-12-24T02:00:00Z");

/** Newest game 1 hour ago, then one every 2 days. */
const raw = (playerSlug: string, scores: (number | null)[]): RawPlayerGames => ({
  playerSlug,
  playerName: playerSlug,
  scores,
  dates: scores.map((_, i) => new Date(NOW - 3_600_000 - i * 48 * 3_600_000).toISOString()),
});

const none = new Set<string>();

describe("getRecentScores", () => {
  beforeEach(() => {
    const store: Record<string, unknown> = {};
    vi.stubGlobal("chrome", {
      storage: {
        local: {
          get: async (key: string | null) => (key === null ? { ...store } : key in store ? { [key]: store[key] } : {}),
          set: async (obj: Record<string, unknown>) => void Object.assign(store, obj),
          remove: async (key: string) => void delete store[key],
        },
      },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("asks each team once per half day and retries a team that failed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const load = vi.fn(async (team: string) => {
      if (team === "down") throw new Error("no answer");
      return [raw(`${team}-star`, [30, null])];
    });
    const star = (team: string) => [{ playerSlug: `${team}-star`, playerName: `${team}-star`, scores: [30, null], sameTeamThroughout: true }];
    expect(await getRecentScores(["a", "down", "a"], load, none, NOW)).toEqual({ a: star("a") });
    expect(await getRecentScores(["a", "down", "b"], load, none, NOW)).toEqual({ a: star("a"), b: star("b") });
    expect(load.mock.calls.map(([team]) => team)).toEqual(["a", "down", "down", "b"]);
    vi.setSystemTime(NOW + 13 * 3_600_000);
    await getRecentScores(["a"], load, none, NOW);
    expect(load).toHaveBeenCalledTimes(5);
  });

  it("leaves out the unfinished score of a running game and saves the rest for 10 minutes only", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const load = vi.fn(async (team: string) => [raw(`${team}-star`, [9.1, 30.7, 44.4])]);
    const scores = async (team: string, running: Set<string> | null) =>
      (await getRecentScores([team], load, running, NOW))[team][0].scores;
    expect(await scores("a", new Set(["a"]))).toEqual([30.7, 44.4]);
    expect(await scores("b", null)).toEqual([30.7, 44.4]);
    vi.setSystemTime(NOW + 9 * 60_000);
    expect(await scores("a", new Set(["a"]))).toEqual([30.7, 44.4]);
    expect(load).toHaveBeenCalledTimes(2);
    vi.setSystemTime(NOW + 11 * 60_000);
    expect(await scores("a", none)).toEqual([9.1, 30.7, 44.4]);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("does not save an answer without any scores", async () => {
    const load = vi.fn(async () => [raw("a-star", [])]);
    await getRecentScores(["a"], load, none, NOW);
    await getRecentScores(["a"], load, none, NOW);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("stops asking when Sorare says to slow down", async () => {
    const load = vi.fn(async () => {
      throw new RateLimitedError("wait", 1000);
    });
    expect(await getRecentScores(["a", "b"], load, none, NOW)).toEqual({});
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe("toTeamScores", () => {
  it("marks a traded player, whose list holds games of his old team", () => {
    const traded = raw("jordan-poole", [8.2, 19.6, 17.1]);
    traded.dates[2] = "2026-12-11T01:00:00Z";
    const scores = toTeamScores([raw("a", [1, 2, 3]), raw("b", [4, null, 6]), traded]);
    expect(scores.map((p) => p.sameTeamThroughout)).toEqual([true, true, false]);
    expect(scores[2].scores).toEqual([8.2, 19.6, 17.1]);
  });

  it("trusts nobody when no game list belongs to most of the team", () => {
    const other = raw("b", [4, 5]);
    other.dates[1] = "2026-12-11T01:00:00Z";
    expect(toTeamScores([raw("a", [1, 2]), other]).some((p) => p.sameTeamThroughout)).toBe(false);
  });
});

describe("teamsWithRunningGame", () => {
  it("goes by the tip-off time when the saved game state is old", () => {
    const now = Date.parse("2026-12-24T03:00:00Z");
    const game = (home: string, tipOffIso: string, state: DailySlateGame["state"]) =>
      ({ homeTeamSlug: home, awayTeamSlug: `${home}-opp`, tipOffIso, state }) as DailySlateGame;
    const running = teamsWithRunningGame(
      [
        game("just-started", "2026-12-24T02:55Z", "pre"),
        game("just-ended", "2026-12-24T00:30Z", "post"),
        game("long", "2026-12-23T22:30Z", "in"),
        game("over", "2026-12-23T20:00Z", "post"),
        game("later", "2026-12-24T03:30Z", "pre"),
      ],
      now,
    );
    expect([...running]).toEqual(["just-started", "just-started-opp", "just-ended", "just-ended-opp", "long", "long-opp"]);
  });
});
