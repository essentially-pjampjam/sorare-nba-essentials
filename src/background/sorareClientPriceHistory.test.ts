import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RateLimitQueue } from "./rateLimitQueue";
import { SorareClient } from "./sorareClient";

function installChromeStorageMock() {
  const store = new Map<string, unknown>();
  const storageLocal = {
    get: vi.fn(async (key: string | string[] | null) => {
      if (typeof key === "string") {
        return key in Object.fromEntries(store) ? { [key]: store.get(key) } : {};
      }
      if (Array.isArray(key)) {
        const out: Record<string, unknown> = {};
        for (const k of key) {
          if (store.has(k)) out[k] = store.get(k);
        }
        return out;
      }
      return Object.fromEntries(store);
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(items)) store.set(k, v);
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
    }),
  };
  vi.stubGlobal("chrome", {
    storage: { local: storageLocal },
  });
  return store;
}

describe("SorareClient.fetchPlayerPriceHistory (live schema contract)", () => {
  beforeEach(() => {
    installChromeStorageMock();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("queries tokens.tokenPrices without invalid collection/last args, asks for 20 sales of one season kind, and sorts ascending", async () => {
    let capturedBody: { query: string; variables: Record<string, unknown> } | null = null;
    const baseMs = Date.UTC(2026, 9, 1, 0, 0, 0);
    // Return 20 sales newest-first (like live Sorare API), plus invalid entries to filter out
    const rawSales = Array.from({ length: 20 }, (_, i) => ({
      date: new Date(baseMs + (19 - i) * 3600_000).toISOString(),
      amounts: { eurCents: 500 + (19 - i) * 10, usdCents: 550 + (19 - i) * 10, referenceCurrency: "WEI" },
      deal: { __typename: i % 2 === 0 ? "TokenAuction" : "TokenOffer" },
    }));
    rawSales.push(
      { date: "", amounts: { eurCents: 999, usdCents: 999, referenceCurrency: "WEI" }, deal: { __typename: "TokenOffer" } },
      { date: "2026-10-01T00:00:00Z", amounts: { eurCents: 0, usdCents: 0, referenceCurrency: "WEI" }, deal: { __typename: "TokenOffer" } },
    );

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as {
        query: string;
        variables: Record<string, unknown>;
      };
      return new Response(JSON.stringify({ data: { tokens: { tokenPrices: rawSales } } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, minSpacingMs: 0 }));
    const pts = await client.fetchPlayerPriceHistory("lebron-james-19841230", "limited", "EUR", "CLASSIC");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(capturedBody).not.toBeNull();
    expect(capturedBody!.query).toContain("tokenPrices(");
    expect(capturedBody!.query).not.toContain("collection:");
    expect(capturedBody!.query).not.toContain("last:");
    expect(capturedBody!.query).toContain("first: 20");
    expect(capturedBody!.query).toContain("seasonEligibility: CLASSIC");
    expect(capturedBody!.variables).toEqual({
      playerSlug: "lebron-james-19841230",
      rarity: "limited",
    });

    // Sorted oldest -> newest, broken entries left out
    expect(pts).toHaveLength(20);
    expect(pts[0].timestampMs).toBeLessThan(pts[pts.length - 1].timestampMs);
    expect(pts[0].priceCents).toBe(500);
    expect(pts[pts.length - 1].priceCents).toBe(500 + 19 * 10);
    expect(pts[pts.length - 1].currency).toBe("EUR");
  });

  it("throws when the request fails, so it is not shown as no sales", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 400 })));
    const client = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, minSpacingMs: 0 }));
    await expect(
      client.fetchPlayerPriceHistory("lebron-james-19841230", "limited", "EUR", "CLASSIC"),
    ).rejects.toThrow();
  });

  it("returns empty array without network call for blank playerSlug", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const client = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, minSpacingMs: 0 }));
    const pts = await client.fetchPlayerPriceHistory("   ", "limited", "USD", "IN_SEASON");
    expect(pts).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("takes sales from the public trade history and sends no other request for them", async () => {
    const queries: string[] = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      queries.push((JSON.parse(String(init?.body)) as { query: string }).query);
      const card = (slug: string, displayName: string) => ({ slug, rarityTyped: "limited", anyPlayer: { displayName } });
      const cash = (eurCents: number) => ({ eurCents, usdCents: eurCents, referenceCurrency: "EUR" });
      const offer = (id: string, senderCards: unknown[], senderCents: number, receiverCards: unknown[], receiverCents: number, seller: string, buyer: string) => ({
        __typename: "TokenOffer",
        id,
        acceptedAt: "2026-11-10T12:00:00Z",
        userSeller: { slug: seller },
        userBuyer: { slug: buyer },
        senderSide: { amounts: cash(senderCents), anyCards: senderCards },
        receiverSide: { amounts: cash(receiverCents), anyCards: receiverCards },
      });
      return new Response(
        JSON.stringify({
          data: {
            user: {
              trades: {
                nodes: [
                  offer("sent-cash-sale", [card("luka-doncic-2026-limited-1", "Luka Doncic")], 0, [], 8200, "manager", "other"),
                  offer("card-trade", [card("trade-out-1", "Trade Out")], 0, [card("trade-in-1", "Trade In")], 1500, "manager", "other"),
                  offer("received-direct-sale", [], 9400, [card("victor-wembanyama-2026-limited-3", "Victor Wembanyama")], 0, "manager", "other"),
                ],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const client = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, minSpacingMs: 0 }));
    client.setOAuthToken("test-oauth-jwt");
    const res = await client.fetchWrappedAccountActivity({ username: "manager", cards: [], currency: "EUR" });
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain("trades(");
    expect(res.sales.map((s) => ({ id: s.id, playerName: s.playerName, priceCents: s.priceCents }))).toEqual([
      { id: "sent-cash-sale", playerName: "Luka Doncic", priceCents: 8200 },
      { id: "received-direct-sale", playerName: "Victor Wembanyama", priceCents: 9400 },
    ]);
  });
});
