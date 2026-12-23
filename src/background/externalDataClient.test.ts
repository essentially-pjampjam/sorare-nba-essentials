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
