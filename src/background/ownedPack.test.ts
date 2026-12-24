import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadOwnedPack, readPagePacks } from "./ownedPack";
import type { ShopClient } from "./setShop";

const SLUG = "nba-divination-daily-free-pack";
let store: Record<string, unknown>;
let pageCache: Record<string, Record<string, unknown>>;

beforeEach(() => {
  store = {};
  vi.stubGlobal("window", { __APOLLO_CLIENT__: { cache: { extract: () => pageCache } } });
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: async (k: string | null) => (k === null ? { ...store } : k in store ? { [k]: structuredClone(store[k]) } : {}),
        set: async (v: Record<string, unknown>) => void Object.assign(store, structuredClone(v)),
        remove: async (k: string | string[]) => [k].flat().forEach((x) => delete store[x]),
      },
    },
    scripting: { executeScript: async ({ func }: { func: () => unknown }) => [{ result: func() }] },
  });
});
afterEach(() => vi.unstubAllGlobals());

function fakeClient(signedIn: boolean, emptySlot = -1) {
  const asked: string[] = [];
  const client = {
    asked,
    hasElevatedAuth: () => signedIn,
    fetchSetPacks: async () => [],
    postGraphQL: async (query: string) => {
      const name = /query (\w+)/.exec(query)?.[1] ?? "";
      asked.push(name);
      if (name === "OwnedPack") {
        return { market: { cardPack: { title: "Daily Pack", cardsCount: 4, category: null, boostedPackOdds: [{ probabilityBasisPoint: 100, cardPack: { title: "Full Shiny" } }] } } };
      }
      if (name === "OwnedPackOdds") {
        const odds = [{ gameplayTier: "ROSTER", probabilityBasisPoint: 10_000 }];
        return { market: { cardPack: Object.fromEntries([0, 1, 2, 3].map((i) => [`s${i}`, i === emptySlot ? null : odds])) } };
      }
      throw new Error(`unexpected ${name}`);
    },
  };
  return client as typeof client & ShopClient;
}

describe("a pack the manager already has", () => {
  it("reads which packs are on the page and of what kind", async () => {
    pageCache = {
      'Pack:{"id":"1"}': { cardPack: { __ref: 'CardPack:{"slug":"divination-nba-bronze-pack"}' } },
      'Pack:{"id":"2"}': { cardPack: { __ref: "CardPack:x" } },
      'Pack:{"id":"3"}': { cardPack: null },
      "CardPack:x": { slug: SLUG },
      ROOT_QUERY: {},
    };
    expect(await readPagePacks(7)).toEqual([
      { id: 'Pack:{"id":"1"}', slug: "divination-nba-bronze-pack" },
      { id: 'Pack:{"id":"2"}', slug: SLUG },
    ]);
  });

  it("loads the odds of every card once", async () => {
    const client = fakeClient(true);
    const data = await loadOwnedPack(client, "", SLUG, true);
    expect(data).toMatchObject({ missingCount: null, signedIn: true, pack: { title: "Daily Pack", boosted: [{ title: "Full Shiny", pct: 1 }] } });
    expect(data?.pack.slots).toHaveLength(4);
    await loadOwnedPack(client, "", SLUG, false);
    expect(client.asked).toEqual(["OwnedPack", "OwnedPackOdds"]);
  });

  it("shows no odds when one card is missing or without a sign-in", async () => {
    expect((await loadOwnedPack(fakeClient(true, 2), "", SLUG, false))?.pack.slots).toEqual([]);
    store = {};
    const open = fakeClient(false);
    expect(await loadOwnedPack(open, "", SLUG, true)).toMatchObject({ signedIn: false, pack: { slots: [] } });
    expect(open.asked).toEqual(["OwnedPack"]);
  });

  it("never puts odd names into a request", async () => {
    const client = fakeClient(true);
    expect(await loadOwnedPack(client, "", 'x") { slug } #', false)).toBeNull();
    expect(client.asked).toEqual([]);
  });
});
