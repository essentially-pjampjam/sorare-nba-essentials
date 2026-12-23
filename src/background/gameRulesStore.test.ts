import { beforeEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_GAME_RULES, setLiveGameRules } from "../shared/gameRules";
import type { LeaderboardBenchmark } from "../shared/types";
import { loadGameData, raritiesToTrack, refreshGameData } from "./gameRulesStore";
import type { SorareClient } from "./sorareClient";

const store: Record<string, unknown> = {};
const fixture = (slug: string, aasmState: string, day: number) => ({
  slug,
  displayName: slug,
  cutOffDate: "",
  endDate: new Date(Date.UTC(2026, 11, day)).toISOString(),
  aasmState,
});

function fakeClient(starCap = 16) {
  const rows = (slug: string): LeaderboardBenchmark[] => [
    { leaderboardSlug: `${slug}-nba_limited_champion`, rarity: "limited", format: "champion_16", seasonScope: "classic", paidCutoffScore: 200, fixtureName: slug } as LeaderboardBenchmark,
  ];
  return {
    fetchRecentFixtures: vi.fn(async () => [fixture("next", "opened", 28), fixture("a", "closed", 21), fixture("b", "closed", 18)]),
    fetchFixtureGameCount: vi.fn(async () => 25),
    fetchClosedLeaderboardBenchmarks: vi.fn(async (slug: string) => rows(slug)),
    fetchGameRules: vi.fn(async () => ({
      games: 25,
      rules: {
        ...BUILTIN_GAME_RULES,
        source: "live" as const,
        checkedAt: Date.now(),
        boards: BUILTIN_GAME_RULES.boards.map((b) => (b.kind === "limited_champion" ? { ...b, starCap } : b)),
      },
    })),
  };
}
const asClient = (c: ReturnType<typeof fakeClient>) => c as unknown as SorareClient;

describe("gameRulesStore", () => {
  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k];
    setLiveGameRules(null);
    vi.stubGlobal("chrome", {
      storage: {
        local: {
          get: async (k: string) => ({ [k]: store[k] }),
          set: async (o: Record<string, unknown>) => void Object.assign(store, structuredClone(o)),
        },
      },
    });
  });

  it("stores rules, logs a change once and fetches each closed Game Week once", async () => {
    const first = fakeClient(15);
    const seen = vi.fn();
    await refreshGameData(asClient(first), ["limited"], seen);
    const data = await loadGameData();
    expect(data.log).toHaveLength(1);
    expect(data.log[0].changes[0]).toMatchObject({ field: "starCap", from: "16", to: "15" });
    expect(data.gameWeeksKnown).toBe(2);
    expect(data.benchmarks[0].paidCutoffScore).toBe(200);
    expect(seen).toHaveBeenCalled();
    expect(first.fetchClosedLeaderboardBenchmarks).toHaveBeenCalledTimes(2);

    const second = fakeClient(15);
    await refreshGameData(asClient(second), ["limited"], seen, true);
    expect(second.fetchClosedLeaderboardBenchmarks).not.toHaveBeenCalled();
    expect((await loadGameData()).log).toHaveLength(1);

    const third = fakeClient(15);
    await refreshGameData(asClient(third), ["limited"], seen);
    expect(third.fetchRecentFixtures).not.toHaveBeenCalled();
  });

  it("keeps working on the built-in copy when Sorare cannot be reached", async () => {
    const c = fakeClient();
    c.fetchRecentFixtures.mockRejectedValue(new Error("offline"));
    await refreshGameData(asClient(c), ["limited"], vi.fn());
    expect((await loadGameData()).rules.source).toBe("builtin");
  });

  it("tracks only rarities with a full lineup", () => {
    expect(raritiesToTrack([])).toEqual(["limited"]);
    expect(raritiesToTrack(Array.from({ length: 5 }, () => ({ rarity: "rare" })))).toEqual(["rare"]);
  });
});
