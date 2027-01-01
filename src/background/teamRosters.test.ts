import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GalleryCard } from "../shared/types";
import { getTeamRosters, type TeamRosters } from "./teamRosters";

const NOW = Date.parse("2027-01-01T20:00:00Z");
const player = (teamSlug: string) => ({ slug: `roster:${teamSlug}`, teamSlug }) as GalleryCard;
const names = (r: TeamRosters) => r.cards.map((c) => c.teamSlug).sort();

describe("getTeamRosters", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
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

  it("asks only for teams that are not saved, and again after 10 minutes or on refresh", async () => {
    const load = vi.fn(async (teams: string[]): Promise<TeamRosters> => ({ cards: teams.map(player), teamsLoaded: teams.length, teamsRequested: teams.length }));
    await getTeamRosters(["jazz", "suns"], load);
    const second = await getTeamRosters(["suns", "jazz", "nets"], load);
    expect(load.mock.calls).toEqual([[["jazz", "suns"]], [["nets"]]]);
    expect(names(second)).toEqual(["jazz", "nets", "suns"]);
    expect(second).toMatchObject({ teamsLoaded: 3, teamsRequested: 3 });
    await getTeamRosters(["jazz"], load, true);
    expect(load).toHaveBeenLastCalledWith(["jazz"]);
    expect(load).toHaveBeenCalledTimes(3);
    vi.setSystemTime(NOW + 11 * 60_000);
    await getTeamRosters(["nets"], load);
    expect(load).toHaveBeenCalledTimes(4);
  });

  it("tries a team that failed again, and keeps the error", async () => {
    const load = vi
      .fn<(teams: string[]) => Promise<TeamRosters>>()
      .mockResolvedValueOnce({ cards: [player("jazz")], teamsLoaded: 1, teamsRequested: 2, error: "no answer" })
      .mockResolvedValueOnce({ cards: [player("suns")], teamsLoaded: 1, teamsRequested: 1 });
    expect(await getTeamRosters(["jazz", "suns"], load)).toMatchObject({ teamsLoaded: 1, teamsRequested: 2, error: "no answer" });
    const again = await getTeamRosters(["jazz", "suns"], load);
    expect(load).toHaveBeenLastCalledWith(["suns"]);
    expect(names(again)).toEqual(["jazz", "suns"]);
    expect(again.error).toBeUndefined();
  });
});
