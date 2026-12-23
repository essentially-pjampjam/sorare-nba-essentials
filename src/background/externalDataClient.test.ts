import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchDailySlateGames, fetchExternalNbaContext } from "./externalDataClient";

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
