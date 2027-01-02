import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DailySlateGame, GalleryCard, InjuryReportEntry, SetBoardSnapshot } from "../shared/types";
import { getSetPlayCalls, saveSetCardPool, type ActiveSetsResponse } from "./setPlayCalls";

const NOW = Date.parse("2027-01-06T17:00:00Z");
const feed = vi.hoisted(() => ({
  games: [] as DailySlateGame[],
  board: null as SetBoardSnapshot | null,
  injuries: {} as Record<string, InjuryReportEntry>,
}));

vi.mock("./externalDataClient", () => ({
  fetchDailySlateGames: async () => feed.games,
  fetchPlayerSeasonStats: async () => ({}),
  fetchExternalNbaContext: async () => ({ injuriesByName: feed.injuries, nbaFeed: { injuriesAt: 1, scheduleAt: 1 } }),
}));
vi.mock("./squadScanner", () => ({ readSetBoards: async () => ({ board: feed.board, squad: null }) }));

const card = (i: number, set: string, l10 = 40): GalleryCard => ({
  slug: `${set}-${i}`,
  rarity: "common",
  seasonYear: 2026,
  inSeasonEligible: true,
  grade: 0,
  powerMultiplier: 1,
  cardSet: { slug: set },
  teamName: "T",
  teamSlug: ["miami-heat", "chicago-bulls"][i % 2],
  playerSlug: `${set}-p${i}`,
  playerName: `${set} player ${"abcdefghij"[i]}`,
  positions: [(["basketball_guard", "basketball_forward", "basketball_center"] as const)[i % 3]],
  l10,
  l5: l10,
  sorareClassicProjected: null,
  sorareDailyProjected: null,
  starCost: 3,
});
const game = (tipOffIso: string): DailySlateGame => ({
  id: tipOffIso, tipOffIso, homeTeamSlug: "miami-heat", awayTeamSlug: "chicago-bulls", homeAbbr: "MIA", awayAbbr: "CHI", state: "pre",
});
const sets = (...slugs: string[]) => async (): Promise<ActiveSetsResponse> => ({
  cardSets: { nodes: slugs.map((slug) => ({ slug, lastGameDate: "2027-01-07T03:00:00Z" })) },
});

describe("getSetPlayCalls", () => {
  beforeEach(async () => {
    const store: Record<string, unknown> = {};
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.stubGlobal("chrome", {
      storage: {
        local: {
          get: async (key: string | null) => (key === null ? { ...store } : key in store ? { [key]: store[key] } : {}),
          set: async (obj: Record<string, unknown>) => void Object.assign(store, obj),
          remove: async (key: string) => void delete store[key],
        },
      },
    });
    const step = (level: number, target: number) => ({
      level, target, state: "OPEN", maxLineups: 4, pendingLineups: 0, lockedLineups: 0, remainingLineups: 4,
    });
    feed.board = { soloSteps: [step(1, 111), step(2, 180)], setEndDate: "2027-01-07T15:00:00Z", scannedAt: NOW };
    feed.board.soloSteps[0].state = "CLAIMED";
    feed.games = [game("2027-01-07T00:00:00Z"), game("2027-01-08T00:00:00Z")];
    feed.injuries = {};
    const commonCards = [0, 1, 2, 3, 4].flatMap((i) => [card(i, "divination", 30), card(i, "next-set", 45)]);
    await saveSetCardPool({ username: "me", commonCards, injuriesByName: {} });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const run = (ask: () => Promise<ActiveSetsResponse>) => getSetPlayCalls("me", "blended_smart", ask);

  it("does not wait for projections that come late, and says so", async () => {
    const late = await getSetPlayCalls("me", "blended_smart", sets("divination"), undefined, undefined, () => new Promise(() => {}));
    expect(late?.solo).not.toBeNull();
    expect(late?.projectionsPending).toBe(true);
    expect((await run(sets("divination")))?.projectionsPending).toBeUndefined();
  });

  it("counts a started team once", async () => {
    // Live 2026-12-31: two teams, one of them started.
    Object.assign(feed.board!.soloSteps[1], { pendingLineups: 2, lockedLineups: 1, remainingLineups: 2 });
    const calls = await run(sets("divination"));
    expect(calls?.solo?.entered).toBe(2);
  });

  it("does not save a life for a day after the last game of the Set", async () => {
    const calls = await run(sets("divination"));
    expect(calls?.nextLabel).toBeNull();
    expect(calls?.solo?.nextPct).toBeNull();
    // Same without Sorare's answer: the end date of the saved board is enough.
    expect((await run(async () => Promise.reject(new Error("down"))))?.nextLabel).toBeNull();
  });

  it("uses only cards of the running Set, and all cards while that is unclear", async () => {
    const one = await run(sets("divination"));
    expect(one?.activeSetSlug).toBe("divination");
    vi.setSystemTime(NOW + 7 * 3_600_000 - 60_000);
    const both = await run(sets("divination", "next-set"));
    expect(both?.activeSetSlug).toBeNull();
    expect(both!.solo!.todayPct!).toBeGreaterThan(one!.solo!.todayPct!);
  });

  it("forgets the step targets of a Set that is over", async () => {
    expect((await run(sets("divination")))?.soloTargets).toEqual([111, 180]);
    vi.setSystemTime(Date.parse("2027-01-08T17:00:00Z"));
    expect((await run(sets()))?.soloTargets).not.toContain(111);
  });

  it("builds no team from old cards on the first day of a new Set", async () => {
    const first = await run(sets("brand-new"));
    expect(first?.activeSetSlug).toBe("brand-new");
    expect(first?.solo?.todayPct ?? 0).toBe(0);
  });
});
