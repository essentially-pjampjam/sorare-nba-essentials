import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GOLD, SILVER_PACK, SOLSTICE } from "../../tests/fixtures/packShop";
import type { SetPackInfo } from "../shared/types";
import { isNbaPack, loadSetShop } from "./setShop";

const FOOTBALL_TWIN = "divination-december-solstice";
const TEAM = "la-clippers-common-2026-27-divination";
const settings = { username: "tester", commonEssence: 2300, walletBalance: { gemsAmount: 70 } } as never;

let store: Record<string, unknown>;
let pageCache: Record<string, Record<string, unknown>>;

beforeEach(() => {
  store = {};
  pageCache = {};
  vi.stubGlobal("window", { __APOLLO_CLIENT__: { cache: { extract: () => pageCache } } });
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: async (k: string | string[] | null) =>
          k === null ? { ...store } : Object.fromEntries([k].flat().filter((x) => x in store).map((x) => [x, structuredClone(store[x])])),
        set: async (v: Record<string, unknown>) => void Object.assign(store, structuredClone(v)),
        remove: async (k: string | string[]) => [k].flat().forEach((x) => delete store[x]),
      },
    },
    tabs: { query: async () => [{ id: 7 }] },
    scripting: { executeScript: async ({ func }: { func: () => unknown }) => [{ result: func() }] },
  });
});
afterEach(() => vi.unstubAllGlobals());

/** Answers like Sorare did on 2026-12-24. `signedIn` false = no slot odds. */
function fakeClient(signedIn: boolean, over: { brokenOdds?: boolean } = {}) {
  const asked: string[] = [];
  const packs = [SOLSTICE, GOLD, SILVER_PACK];
  const client = {
    asked,
    hasElevatedAuth: () => signedIn,
    fetchSetPacks: async (found: Array<{ slug: string }> = []): Promise<SetPackInfo[]> => {
      asked.push("fetchSetPacks");
      const list = packs.map((p) => ({ ...p, slots: signedIn && !over.brokenOdds ? p.slots : [] }));
      return found.some((f) => f.slug === FOOTBALL_TWIN) ? [{ ...list[0], slug: FOOTBALL_TWIN }, ...list] : list;
    },
    postGraphQL: async (query: string, vars: Record<string, unknown>) => {
      const name = /query (\w+)/.exec(query)?.[1] ?? "";
      asked.push(name);
      if (name === "SetSpecialOffers") return { market: { setSections: [{}, { cardPacks: [{ slug: SOLSTICE.slug }] }] } };
      if (name === "SetPackDetails") {
        const wanted = [...query.matchAll(/cardPack\(slug: "([^"]+)"\)/g)].map((m) => m[1]);
        return {
          market: Object.fromEntries(
            wanted.map((slug, i) => [
              `p${i}`,
              {
                slug,
                effectivePrice: null,
                maxPurchasePerPack: slug === SOLSTICE.slug ? 1 : null,
                remainingSupply: null,
                cardPackGroup: { startDate: slug === SOLSTICE.slug ? "2030-01-01T00:00:00Z" : null },
                competition: slug === FOOTBALL_TWIN ? null : { slug: "nba" },
                boostedPackOdds: slug === SOLSTICE.slug ? [{ probabilityBasisPoint: 50, cardPack: { title: "Full Holo" } }, { probabilityBasisPoint: 500, cardPack: { title: "Slot 5" } }] : [],
              },
            ]),
          ),
        };
      }
      if (name === "ActiveSets") return { cardSets: { nodes: [{ slug: "divination", lastGameDate: "2027-01-07T03:00:00Z" }] } };
      if (name === "ActiveSet") return { cardSets: { nodes: [{ slug: "divination", name: "Divination", endDate: null }] } };
      if (name === "SetCollections") {
        const node = { slug: TEAM, name: "LAC", anyTeam: { name: "LA Clippers" }, userCardCollection: { fulfilledSlotsCount: 20, slotsCount: 56, ownedPlayersCount: 17, totalPlayersCount: 18 } };
        return { user: { cardCollections: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [node] } } };
      }
      if (name === "SetMissingPlayers") {
        const slot = (slug: string, n: number) => ({ cardCollectionCardsCount: n, slot: { anyPlayer: { slug, displayName: slug } } });
        return { cardCollection: { userCardCollection: { slots: [slot("owned", 2), slot("wanted", 0)] } } };
      }
      if (name === "SetPackPlayers") {
        const odds = [{ gameplayTier: "KEY", probabilityBasisPoint: 10_000, playerOdds: [{ probabilityBasisPoint: 1000, player: { slug: "wanted" } }, { probabilityBasisPoint: 9000, player: { slug: "owned" } }] }];
        return { market: { cardPack: { s0: odds, s1: odds, s2: odds, s3: odds } } };
      }
      throw new Error(`unexpected ${name} ${JSON.stringify(vars)}`);
    },
  };
  return client as typeof client & Parameters<typeof loadSetShop>[0];
}

describe("Set shop data", () => {
  it("joins limits, special versions, balances and the chance of a missing player", async () => {
    const shop = await loadSetShop(fakeClient(true), settings, { full: true });
    expect(shop).toMatchObject({ gems: 70, essence: 2300, missingCount: 1, signedIn: true });
    expect(shop.packs.map((p) => p.title)).toEqual(["December Solstice", "Gold", "Silver"]);
    expect(shop.packs[0].buysLeft).toBe(1);
    expect(shop.packs[0].boosted.map((b) => b.pct)).toEqual([5, 0.5]);
    expect(shop.packs.map((p) => p.startsAt)).toEqual(["2030-01-01T00:00:00Z", null, null]);
    expect(shop.packs[1].buysLeft).toBeNull();
    shop.packs[1].missingBySlot?.forEach((p) => expect(p).toBeCloseTo(0.1));
    expect(shop.packs[1].missingBySlot).toHaveLength(4);
  });

  it("never offers the football pack with the same name and price", async () => {
    pageCache = {
      a: {},
      [`CardPack:${FOOTBALL_TWIN}`]: { slug: FOOTBALL_TWIN, title: "December Solstice", price: 60 },
    };
    store.discovered_packs_v1 = [{ slug: FOOTBALL_TWIN, title: "December Solstice", endDate: null, firstSeen: Date.now() }];
    const shop = await loadSetShop(fakeClient(true), settings);
    expect(shop.packs.filter((p) => p.title === "December Solstice").map((p) => p.slug)).toEqual([SOLSTICE.slug]);
    expect(isNbaPack(FOOTBALL_TWIN, { competition: null })).toBe(false);
    expect(isNbaPack(FOOTBALL_TWIN, undefined)).toBe(false);
    expect(isNbaPack(GOLD.slug, undefined)).toBe(true);
    // Sorare can leave the competition of an NBA pack empty.
    expect(isNbaPack("divination-nba-bronze-live-today-2026-12-25", { competition: null })).toBe(true);
    expect(isNbaPack("divination-nba-gold-pack", { competition: { slug: "premier-league" } })).toBe(false);
  });

  it("reads the page title and a used limit from the open Shop page", async () => {
    pageCache = { [`CardPack:${SOLSTICE.slug}`]: { slug: SOLSTICE.slug, title: "Solstice de décembre", price: 60, userPurchaseCount: 1 } };
    const shop = await loadSetShop(fakeClient(true), settings, { tabId: 7 });
    expect(shop.packs[0]).toMatchObject({ pageTitle: "Solstice de décembre", buysLeft: 0 });
  });

  it("counts bought packs against the manager's limit, not against Sorare's supply", async () => {
    const client = fakeClient(true);
    const ask = client.postGraphQL;
    client.postGraphQL = (async (query: string, vars: Record<string, unknown>) => {
      const data = await ask(query, vars);
      if (query.includes("SetPackDetails")) Object.assign(Object.values((data as { market: Record<string, object> }).market)[0], { maxPurchasePerPack: 3, remainingSupply: 2 });
      return data;
    }) as typeof ask;
    pageCache = { [`CardPack:${SOLSTICE.slug}`]: { slug: SOLSTICE.slug, title: "December Solstice", price: 60, userPurchaseCount: 1 } };
    expect((await loadSetShop(client, settings, { tabId: 7 })).packs[0].buysLeft).toBe(2);
  });

  it("without a key keeps prices and special versions and asks for no odds", async () => {
    const client = fakeClient(false);
    const shop = await loadSetShop(client, settings, { full: true });
    expect(shop.signedIn).toBe(false);
    expect(shop.packs.every((p) => p.slots.length === 0 && p.oddsAt === null && p.missingBySlot === null)).toBe(true);
    expect(shop.packs[0].boosted).toHaveLength(2);
    expect(client.asked).toEqual(["SetSpecialOffers", "fetchSetPacks", "SetPackDetails", "ActiveSets"]);
  });

  it("uses the last loaded odds with their date after signing out", async () => {
    await loadSetShop(fakeClient(true), settings);
    const shop = await loadSetShop(fakeClient(false), settings);
    expect(shop.packs[1].slots).toHaveLength(4);
    expect(shop.packs[1].oddsAt).toBeGreaterThan(0);
  });

  it("asks Sorare once, then answers from the cache", async () => {
    const client = fakeClient(true);
    await loadSetShop(client, settings, { full: true });
    client.asked.length = 0;
    await loadSetShop(client, settings, { full: true });
    expect(client.asked).toEqual([]);
  });

  it("tries failed odds again after a minute, not at every look", async () => {
    vi.useFakeTimers({ now: Date.now() });
    try {
      const broken = fakeClient(true, { brokenOdds: true });
      await loadSetShop(broken, settings);
      broken.asked.length = 0;
      await loadSetShop(broken, settings);
      expect(broken.asked).toEqual([]);
      vi.advanceTimersByTime(61_000);
      expect((await loadSetShop(fakeClient(true), settings)).packs[1].slots).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports a failed load instead of throwing", async () => {
    const client = { ...fakeClient(true), fetchSetPacks: async () => Promise.reject(new Error("Sorare API HTTP 500")) };
    const shop = await loadSetShop(client, settings);
    expect(shop.packs).toEqual([]);
    expect(shop.error).toContain("500");
  });

  it("avoids deprecated CardPackGroup.cardPacks and deduplicates SpecialOffers, WeeklyDeals and FeaturedMarketSection packs", async () => {
    const queries: string[] = [];
    let passedFound: Array<{ slug: string }> = [];
    const client = fakeClient(false);
    const basePost = client.postGraphQL;
    client.fetchSetPacks = async (found: Array<{ slug: string }> = []) => {
      passedFound = found;
      return [GOLD];
    };
    client.postGraphQL = (async (query: string, vars: Record<string, unknown>) => {
      queries.push(query);
      if (query.includes("SetSpecialOffers")) {
        return {
          market: {
            setSections: [
              {
                __typename: "SpecialOffers",
                cardPacks: [{ slug: SOLSTICE.slug }],
              },
              {
                __typename: "WeeklyDeals",
                cardPacks: [{ slug: "divination-special-offers-weekly-deal-nba" }],
              },
              {
                __typename: "FeaturedMarketSection",
                items: [
                  { marketItem: { slug: SOLSTICE.slug } },
                  { marketItem: { slug: "divination-special-offers-featured-nba" } },
                  { marketItem: {} },
                ],
              },
            ],
          },
        };
      }
      return basePost(query, vars);
    }) as typeof basePost;

    await loadSetShop(client, settings, { refresh: true });
    const specialQuery = queries.find((q) => q.includes("SetSpecialOffers")) ?? "";
    expect(specialQuery).toBeTruthy();
    expect(specialQuery).not.toContain("CardPackGroup");
    expect(specialQuery).not.toContain("onlyForSale");
    expect(passedFound.map((f) => f.slug)).toEqual([
      SOLSTICE.slug,
      "divination-special-offers-weekly-deal-nba",
      "divination-special-offers-featured-nba",
    ]);
  });
});
