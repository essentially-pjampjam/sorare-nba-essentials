import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allMissing, summarizeSet, teamLeftText } from "../calculators/setCollectionsMath";
import { loadSetCollections, NEAREST_TEAMS } from "./setCollections";

let store: Record<string, unknown>;
beforeEach(() => {
  store = {};
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: async (k: string | null) => (k === null ? { ...store } : k in store ? { [k]: store[k] } : {}),
        set: async (v: Record<string, unknown>) => void Object.assign(store, v),
        remove: async (k: string | string[]) => [k].flat().forEach((x) => delete store[x]),
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

/** 12 teams of 16 players: team 0 is complete, team n misses n players. */
function fakeClient(over: { owned?: (i: number) => number; failTeam?: string } = {}) {
  const owned = over.owned ?? ((i: number) => 16 - i);
  const asked: string[] = [];
  return {
    asked,
    hasElevatedAuth: () => false,
    postGraphQL: async (query: string, vars: { after?: string | null; first?: number; collection?: string }) => {
      if (query.includes("ActiveSet")) return { cardSets: { nodes: [{ slug: "divination", name: "Divination", lastGameDate: "2027-01-07T03:00:00Z" }] } };
      if (query.includes("SetCollections(")) {
        asked.push(`list:${vars.after ?? "first"}`);
        const from = Number(vars.after ?? 0);
        const nodes = Array.from({ length: 12 }, (_, i) => ({
          slug: `team-${i}`,
          name: `Team ${i}`,
          anyTeam: { name: `Team ${i}` },
          userCardCollection: { fulfilledSlotsCount: owned(i) + 2, slotsCount: 50, ownedPlayersCount: owned(i), totalPlayersCount: 16 },
        })).slice(from, from + (vars.first ?? 8));
        return { user: { cardCollections: { pageInfo: { hasNextPage: from + 8 < 12, endCursor: String(from + 8) }, nodes } } };
      }
      asked.push(vars.collection ?? "");
      if (vars.collection === over.failTeam) throw new Error("HTTP 500");
      const n = Number(vars.collection?.split("-")[1]);
      const slots = Array.from({ length: 16 }, (_, k) => ({
        cardCollectionCardsCount: k < owned(n) ? 1 : 0,
        slot: { anyPlayer: { slug: `p${n}-${k}`, displayName: `Player ${n}-${k}` } },
      }));
      return { cardCollection: { userCardCollection: { slots } } };
    },
  } as unknown as { asked: string[] } & Parameters<typeof loadSetCollections>[0];
}

describe("Set collections", () => {
  it("adds up players and teams over all pages, nearest team first", async () => {
    const data = await loadSetCollections(fakeClient(), "Tester");
    const sum = summarizeSet(data.teams);
    expect(data.teams).toHaveLength(12);
    expect([sum.ownedPlayers, sum.totalPlayers, sum.complete.length]).toEqual([126, 192, 1]);
    expect(sum.open.slice(0, 2).map((t) => t.name)).toEqual(["Team 1", "Team 2"]);
    expect(teamLeftText(sum.open[0])).toBe("1 player left");
  });

  it("loads missing players only for incomplete teams, nearest first", async () => {
    const client = fakeClient();
    const data = await loadSetCollections(client, "tester", { missing: "nearest" });
    expect(client.asked.filter((a) => a.startsWith("team")).sort()).toEqual(Array.from({ length: NEAREST_TEAMS }, (_, i) => `team-${i + 1}`).sort());
    const open = summarizeSet(data.teams).open;
    expect(teamLeftText(open[0])).toBe("1 player left: Player 1-15");
    expect(teamLeftText(open[4])).toBe("5 players left: Player 5-11, Player 5-12, Player 5-13 +2");
    expect(allMissing(data.teams)).toBeNull();
  });

  it("knows every missing player once all teams are loaded, then asks nothing again", async () => {
    const client = fakeClient();
    expect(allMissing((await loadSetCollections(client, "tester", { missing: "all" })).teams)?.size).toBe(66);
    client.asked.length = 0;
    expect(allMissing((await loadSetCollections(client, "tester")).teams)?.size).toBe(66);
    expect(client.asked).toEqual([]);
  });

  it("loads a team again after a new card, and only that team", async () => {
    await loadSetCollections(fakeClient(), "tester", { missing: "all" });
    const client = fakeClient({ owned: (i) => (i === 3 ? 14 : 16 - i) });
    const data = await loadSetCollections(client, "tester", { missing: "all", refresh: true });
    expect(client.asked).toEqual(["list:first", "list:8", "team-3"]);
    expect(data.teams[3].missing).toHaveLength(2);
  });

  it("keeps the other teams when one fails", async () => {
    const data = await loadSetCollections(fakeClient({ failTeam: "team-2" }), "tester", { missing: "nearest" });
    expect(data.teams[2].missing).toBeNull();
    expect(data.teams[1].missing).toHaveLength(1);
  });
});
