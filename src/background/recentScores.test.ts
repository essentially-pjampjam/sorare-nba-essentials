import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GalleryCard } from "../shared/types";
import { getRecentScores } from "./recentScores";

const rosterCard = (teamSlug: string, playerSlug: string, recentScores?: (number | null)[]) =>
  ({ teamSlug, playerSlug, recentScores }) as GalleryCard;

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
    vi.setSystemTime(Date.parse("2026-12-24T12:00:00Z"));
    const load = vi.fn(async (teams: string[]) => ({
      cards: teams.filter((t) => t !== "down").map((t) => rosterCard(t, `${t}-star`, [30, null])),
    }));
    expect(await getRecentScores(["a", "down", "a"], load, none)).toEqual({ "a-star": [30, null] });
    expect(await getRecentScores(["a", "down", "b"], load, none)).toEqual({ "a-star": [30, null], "b-star": [30, null] });
    expect(load.mock.calls.map(([teams]) => teams)).toEqual([["a", "down"], ["down", "b"]]);
    vi.setSystemTime(Date.parse("2026-12-25T01:00:00Z"));
    await getRecentScores(["a"], load, none);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("leaves out the unfinished score of a running game and does not save it", async () => {
    const load = vi.fn(async () => ({ cards: [rosterCard("a", "a-star", [9.1, 30.7, 44.4])] }));
    expect(await getRecentScores(["a"], load, new Set(["a"]))).toEqual({ "a-star": [30.7, 44.4] });
    expect(await getRecentScores(["a"], load, none)).toEqual({ "a-star": [9.1, 30.7, 44.4] });
    expect(load).toHaveBeenCalledTimes(2);
  });
});
