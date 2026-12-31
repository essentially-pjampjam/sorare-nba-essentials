import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getGameProjections, getGameScores, type GameScoreClient } from "./gameScores";

const id = (n: number) => `Game:00000000-0000-0000-0000-00000000000${n}`;
const NOW = Date.parse("2026-12-30T21:00:00Z");
const game = (n: number, date: string, home: string, away: string) => ({ id: id(n), date, homeTeam: { slug: home }, awayTeam: { slug: away } });
const GAMES = [
  game(1, "2026-12-31T02:00:00Z", "phx", "phi"),
  game(2, "2027-01-01T02:00:00Z", "phx", "nyk"),
  game(3, "2027-01-02T01:00:00Z", "mil", "phi"),
  game(4, "2027-01-03T02:00:00Z", "phx", "phi"),
];

describe("scores and projections per game", () => {
  let asked: string[] = [];
  const client: GameScoreClient = {
    hasElevatedAuth: () => true,
    postGraphQL: async <T,>(query: string): Promise<T> => {
      if (query.includes("NbaGameWeeks")) return { so5: { featuredSo5Fixtures: [{ slug: "gw-1", aasmState: "started" }, { slug: "gw-0", aasmState: "closed" }] } } as T;
      if (query.includes("NbaGames")) return { so5: { w0: { anyGames: GAMES } } } as T;
      const g = GAMES.find((x) => query.includes(x.id))!;
      asked.push(g.id);
      const n = GAMES.indexOf(g) + 1;
      return {
        anyGame: {
          date: g.date, statusTyped: "scheduled",
          playerGameScores: [
            { score: 0, projectedScore: n === 3 ? 0 : 30 + n, scoreStatus: "PENDING", anyPlayer: { slug: `star-${g.awayTeam.slug}` } },
          ],
        },
      } as T;
    },
  };
  beforeEach(() => {
    asked = [];
    const store: Record<string, unknown> = {};
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.stubGlobal("chrome", {
      storage: {
        local: {
          get: async (k: string | null) => (k === null ? { ...store } : k in store ? { [k]: store[k] } : {}),
          set: async (o: Record<string, unknown>) => void Object.assign(store, o),
          remove: async (k: string) => void delete store[k],
        },
      },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("asks only games that are some team's next one, once, and skips a game without projections", async () => {
    const p = await getGameProjections(client, NOW);
    expect(asked).toEqual([id(1), id(2), id(3)]);
    expect(p).toEqual({ "star-phi": { points: 31, day: "2026-12-30" }, "star-nyk": { points: 32, day: "2026-12-31" } });
    await getGameProjections(client, NOW + 60_000);
    expect(asked).toHaveLength(3);
  });

  it("sends nothing when only saved numbers may be used", async () => {
    expect(await getGameProjections(client, NOW, true)).toEqual({});
    expect(await getGameScores(client, id(1), NOW, true)).toBeNull();
    expect(asked).toEqual([]);
  });

  it("asks again every minute once the game should be running", async () => {
    await getGameScores(client, id(1), NOW);
    const tip = Date.parse(GAMES[0].date);
    vi.setSystemTime(tip + 1000);
    await getGameScores(client, id(1), tip + 1000);
    await getGameScores(client, id(1), tip + 31_000);
    vi.setSystemTime(tip + 70_000);
    await getGameScores(client, id(1), tip + 70_000);
    expect(asked).toHaveLength(3);
    expect(await getGameScores(client, "Game:bad", NOW)).toBeNull();
  });
});
