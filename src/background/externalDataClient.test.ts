import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchDailySlateGames, fetchExternalNbaContext, fetchPlayerSeasonStats } from "./externalDataClient";

const injuries = {
  injuries: [{ displayName: "Boston Celtics", injuries: [{ athlete: { displayName: "Jayson Tatum" }, status: "Out" }] }],
};

describe("ESPN feed failures", () => {
  const store = new Map<string, unknown>();
  let espnUp = true;

  beforeEach(() => {
    store.clear();
    espnUp = true;
    vi.stubGlobal("chrome", {
      storage: {
        local: {
          get: async (key: string | null) =>
            key === null ? Object.fromEntries(store) : store.has(key) ? { [key]: store.get(key) } : {},
          set: async (obj: Record<string, unknown>) => {
            for (const [k, v] of Object.entries(obj)) store.set(k, v);
          },
          remove: async (keys: string | string[]) => {
            for (const k of [keys].flat()) store.delete(k);
          },
        },
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        espnUp ? Response.json(url.includes("injuries") ? injuries : { events: [] }) : new Response("no", { status: 403 }),
      ),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("says the injury report is missing instead of reporting nobody injured", async () => {
    espnUp = false;
    const ctx = await fetchExternalNbaContext();
    expect(ctx.nbaFeed).toEqual({ injuriesAt: null, scheduleAt: null });
    expect(await fetchDailySlateGames()).toBeNull();
  });

  it("keeps the last good injuries for a day when ESPN goes down", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-23T08:00:00Z"));
    const good = await fetchExternalNbaContext();
    expect(good.injuriesByName["jayson tatum"]?.status).toBe("OUT");
    espnUp = false;
    vi.setSystemTime(Date.parse("2026-12-23T11:00:00Z"));
    const old = await fetchExternalNbaContext();
    expect(old.injuriesByName["jayson tatum"]?.status).toBe("OUT");
    expect(old.nbaFeed.injuriesAt).toBe(good.nbaFeed.injuriesAt);
    vi.setSystemTime(Date.parse("2026-12-24T11:00:00Z"));
    expect((await fetchExternalNbaContext()).nbaFeed.injuriesAt).toBeNull();
  });
});

describe("ESPN schedule", () => {
  const store = new Map<string, unknown>();
  const failing = new Set<string>();
  let asked: string[] = [];
  const window = { startIso: "2026-12-25T17:00:00Z", endIso: "2026-12-29T06:00:00Z" };
  const tips: Record<string, string[]> = {
    "20261224": ["2026-12-25T01:00Z|Utah Jazz"],
    "20261225": ["2026-12-26T01:00Z|Utah Jazz"],
    "20261226": ["2026-12-26T20:30Z|Atlanta Hawks"],
    "20261227": ["2026-12-27T20:30Z|Oklahoma City Thunder", "2026-12-28T00:00Z|Atlanta Hawks"],
  };

  beforeEach(() => {
    store.clear();
    failing.clear();
    asked = [];
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-24T12:00:00Z"));
    vi.stubGlobal("chrome", {
      storage: {
        local: {
          get: async (key: string | null) =>
            key === null ? Object.fromEntries(store) : store.has(key) ? { [key]: store.get(key) } : {},
          set: async (obj: Record<string, unknown>) => {
            for (const [k, v] of Object.entries(obj)) store.set(k, v);
          },
          remove: async (keys: string | string[]) => {
            for (const k of [keys].flat()) store.delete(k);
          },
        },
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("injuries")) return Response.json(injuries);
        const day = url.match(/dates=(\d+)/)![1];
        asked.push(day);
        if (failing.has(day)) return new Response("no", { status: 500 });
        const events = (tips[day] ?? []).map((g) => {
          const [date, name] = g.split("|");
          return { date, competitions: [{ date, competitors: [{ homeAway: "home", team: { displayName: name } }, { homeAway: "away", team: { displayName: "Miami Heat" } }] }] };
        });
        return Response.json({ events });
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("finds back-to-backs by US game day, also with a game the night before the Game Week", async () => {
    const { scheduleByTeam } = await fetchExternalNbaContext(window);
    expect(scheduleByTeam["atlanta-hawks"].gameContexts?.map((g) => [g.date, g.isBackToBack])).toEqual([
      ["2026-12-26", false],
      ["2026-12-27", true],
    ]);
    expect(scheduleByTeam["oklahoma-city-thunder"].hasBackToBack).toBe(false);
    expect(scheduleByTeam["utah-jazz"]).toMatchObject({ games: 1, hasBackToBack: true });
  });

  it("lists the coming days from the running game day, and knows who played the night before", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // After midnight UTC, while the US game day of December 25 is still running.
    vi.setSystemTime(Date.parse("2026-12-26T00:30:00Z"));
    const jazz = (await fetchExternalNbaContext()).scheduleByTeam["utah-jazz"];
    expect(jazz.gameContexts?.[0]).toMatchObject({ date: "2026-12-25", isBackToBack: true });
    expect(jazz.gameContexts?.some((g) => g.date === "2026-12-24")).toBe(false);
    vi.useRealTimers();
  });

  it("asks a failed day again and never saves a schedule with a missing day", async () => {
    failing.add("20261227");
    const partial = await fetchExternalNbaContext(window);
    expect(asked.filter((d) => d === "20261227")).toHaveLength(2);
    expect(partial.nbaFeed.scheduleIncomplete).toBe(true);
    failing.clear();
    const full = await fetchExternalNbaContext(window);
    expect(full.gamesPerTeam["atlanta-hawks"]).toBe(2);
    expect(full.nbaFeed.scheduleIncomplete).toBeUndefined();
    // Later the same day one day fails: the last full schedule of this Game Week is used.
    vi.setSystemTime(Date.parse("2026-12-24T15:00:00Z"));
    failing.add("20261227");
    const old = await fetchExternalNbaContext(window);
    expect(old.gamesPerTeam["atlanta-hawks"]).toBe(2);
    expect(old.nbaFeed.scheduleAt).toBe(full.nbaFeed.scheduleAt);
  });

  it("does not keep a daily slate with a missing day", async () => {
    failing.add("20261225");
    const first = await fetchDailySlateGames(Date.now());
    failing.clear();
    const second = await fetchDailySlateGames(Date.now());
    expect(second!.length).toBe(first!.length + 1);
  });
});

describe("minutes follow the current role", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("mixes season minutes with the last box scores and asks each finished game once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-23T12:00:00Z"));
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
    const played: Record<string, { day: string; min: string }> = {
      g1: { day: "20261219", min: "33" },
      g2: { day: "20261220", min: "31" },
      g3: { day: "20261222", min: "26" },
    };
    const boxScores: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("byathlete")) {
          return Response.json({
            categories: [{ name: "general", names: ["gamesPlayed", "avgMinutes"] }],
            athletes: [{ athlete: { displayName: "Nikola Vucevic" }, categories: [{ name: "general", values: [28, 16] }] }],
          });
        }
        const id = url.match(/event=(\w+)/)?.[1];
        if (id) {
          boxScores.push(id);
          const athletes = [
            { athlete: { displayName: "Nikola Vučević" }, stats: [played[id].min] },
            { athlete: { displayName: "Jett Howard" }, stats: [] },
          ];
          return Response.json({ boxscore: { players: [{ statistics: [{ names: ["MIN"], athletes }] }] } });
        }
        const day = url.match(/dates=(\d+)/)?.[1];
        const events = Object.entries(played)
          .filter(([, g]) => g.day === day)
          .map(([gameId, g]) => ({
            id: gameId,
            date: `${g.day.slice(0, 4)}-${g.day.slice(4, 6)}-${g.day.slice(6)}T01:00Z`,
            competitions: [{ status: { type: { state: "post" } }, competitors: [{ team: { displayName: gameId } }] }],
          }));
        return Response.json({ events });
      }),
    );
    expect((await fetchPlayerSeasonStats())["nikola vucevic"].avgMinutes).toBe(23);
    vi.setSystemTime(Date.parse("2026-12-23T13:00:00Z"));
    expect((await fetchPlayerSeasonStats())["nikola vucevic"].avgMinutes).toBe(23);
    expect(boxScores.sort()).toEqual(["g1", "g2", "g3"]);
  });
});
