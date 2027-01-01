import { afterEach, describe, expect, it, vi } from "vitest";
import { RateLimitQueue } from "./rateLimitQueue";
import { getLiveEurToUsdRate, setExchangeRates, SorareClient } from "./sorareClient";

const origFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = origFetch;
});

function mockSorare(answer: (query: string) => unknown): string[] {
  const queries: string[] = [];
  globalThis.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    const { query } = JSON.parse(String(init?.body)) as { query: string };
    queries.push(query);
    return new Response(JSON.stringify(answer(query)), { status: 200 });
  }) as unknown as typeof fetch;
  return queries;
}
const client = () => new SorareClient(new RateLimitQueue({ maxPerMinute: 100 }));

/** Like Sorare: one unknown pack name and the whole answer is an error. */
function shop(known: string[], activeSets: string[]) {
  return (query: string) => {
    if (query.includes("SetShopSections")) {
      return { data: { cardSets: { nodes: activeSets.map((slug) => ({ slug })) }, market: { setSections: [] } } };
    }
    const asked = [...query.matchAll(/(p\d+): cardPack\(slug: "([^"]+)"\)/g)];
    const bad = asked.find(([, , slug]) => !known.includes(slug));
    if (bad) return { errors: [{ message: `PackConfig(slug=${bad[2]}) not found`, extensions: { code: "NOT_FOUND" } }] };
    return { data: { market: Object.fromEntries(asked.map(([, key, slug]) => [key, { slug, title: slug, price: 5, currency: "GEM", cardsCount: 4 }])) } };
  };
}

describe("fetchSetPacks", () => {
  it("drops a pack name Sorare does not know and keeps the others", async () => {
    mockSorare(shop(["stellar-nba-gold-pack", "stellar-nba-silver-pack"], ["stellar"]));
    const packs = await client().fetchSetPacks([{ slug: "special-offer-without-set", firstSeen: 1 }]);
    expect(packs.map((p) => p.slug)).toEqual(["stellar-nba-gold-pack", "stellar-nba-silver-pack"]);
  });

  it("takes the Set from Sorare, never from a pack slug without -nba- or a fixed name", async () => {
    const queries = mockSorare(shop(["odd-offer"], []));
    const packs = await client().fetchSetPacks([{ slug: "odd-offer", firstSeen: 1 }]);
    expect(packs.map((p) => p.slug)).toEqual(["odd-offer"]);
    expect(queries.join()).not.toContain("gold-pack");
  });

  it("asks for the odds of each pack only when told to", async () => {
    const queries = mockSorare(shop(["stellar-nba-gold-pack"], ["stellar"]));
    const odds = () => queries.filter((q) => q.includes("SetShopPackOdds")).length;
    await client().fetchSetPacks([], undefined, false);
    expect(odds()).toBe(0);
    await client().fetchSetPacks([], undefined, true);
    expect(odds()).toBe(1);
  });

  it("gives up after three unknown names", async () => {
    mockSorare(shop([], ["stellar"]));
    await expect(client().fetchSetPacks([{ slug: "a", firstSeen: 1 }, { slug: "b", firstSeen: 1 }])).rejects.toThrow(/not found/);
  });
});

describe("fetchExchangeRates", () => {
  it("reads euro and dollar from the ETH rates", async () => {
    mockSorare(() => ({ data: { config: { exchangeRate: { rates: { eth: { eur: 1430.87, usd: 1529.3 } } } } } }));
    const rates = await client().fetchExchangeRates();
    expect(rates).toEqual({ eurToUsd: 1.0688, ethCents: { EUR: 143_087, USD: 152_930 } });
    setExchangeRates(rates!);
    expect(getLiveEurToUsdRate()).toBe(1.0688);
  });

  it("returns null for an answer without usable rates", async () => {
    mockSorare(() => ({ data: { config: { exchangeRate: null } } }));
    expect(await client().fetchExchangeRates()).toBeNull();
  });
});
