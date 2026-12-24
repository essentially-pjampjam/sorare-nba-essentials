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

  it("uses OAuth Bearer for currentUser sales in fetchWrappedAccountActivity even when APIKEY is also configured, and skips currentUser when APIKEY-only", async () => {
    const capturedHeaders: Array<Record<string, string>> = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      capturedHeaders.push(hdrs);
      return new Response(
        JSON.stringify({
          data: {
            currentUser: {
              tokenOffers: {
                nodes: [
                  {
                    id: "sale-1",
                    acceptedAt: "2026-11-10T12:00:00Z",
                    senderSide: {
                      nfts: [
                        {
                          slug: "nikola-jokic-2026-limited-1",
                          rarityTyped: "limited",
                          metadata: { playerDisplayName: "Nikola Jokic" },
                        },
                      ],
                    },
                    receiverSide: {
                      amounts: { eurCents: 6500, usdCents: 7000, referenceCurrency: "EUR" },
                    },
                  },
                ],
              },
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    // 1. APIKEY only (no OAuth): should NOT call currentUser
    const clientApiOnly = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, minSpacingMs: 0 }));
    clientApiOnly.setApiKey("test-api-key");
    const resApiOnly = await clientApiOnly.fetchWrappedAccountActivity({
      cards: [],
      currency: "EUR",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(resApiOnly.sales).toEqual([]);

    // 2. APIKEY + OAuth token: MUST send Authorization: Bearer for currentUser sales query
    const clientBoth = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, minSpacingMs: 0 }));
    clientBoth.setApiKey("test-api-key");
    clientBoth.setOAuthToken("test-oauth-jwt");
    const resBoth = await clientBoth.fetchWrappedAccountActivity({
      cards: [],
      currency: "EUR",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(capturedHeaders[0]["Authorization"]).toBe("Bearer test-oauth-jwt");
    expect(resBoth.sales).toHaveLength(1);
    expect(resBoth.sales[0]).toMatchObject({
      id: "sale-1",
      playerName: "Nikola Jokic",
      priceCents: 6500,
    });
  });

  it("captures both SENT and RECEIVED pure cash sales while excluding card-for-card+cash trades", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            currentUser: {
              sentOffers: {
                nodes: [
                  {
                    id: "sent-cash-sale",
                    acceptedAt: "2026-11-10T12:00:00Z",
                    senderSide: {
                      nfts: [
                        {
                          slug: "luka-doncic-2026-limited-1",
                          rarityTyped: "limited",
                          metadata: { playerDisplayName: "Luka Doncic" },
                        },
                      ],
                    },
                    receiverSide: {
                      nfts: [],
                      amounts: { eurCents: 8200, usdCents: 8900, referenceCurrency: "EUR" },
                    },
                  },
                  {
                    id: "sent-card-trade",
                    acceptedAt: "2026-11-11T12:00:00Z",
                    senderSide: {
                      nfts: [
                        {
                          slug: "trade-out-1",
                          rarityTyped: "limited",
                          metadata: { playerDisplayName: "Trade Out" },
                        },
                      ],
                    },
                    receiverSide: {
                      nfts: [{ slug: "trade-in-1" }],
                      amounts: { eurCents: 1500, usdCents: 1600, referenceCurrency: "EUR" },
                    },
                  },
                ],
              },
              receivedOffers: {
                nodes: [
                  {
                    id: "received-direct-sale",
                    acceptedAt: "2026-11-12T12:00:00Z",
                    senderSide: {
                      nfts: [],
                      amounts: { eurCents: 9400, usdCents: 10200, referenceCurrency: "EUR" },
                    },
                    receiverSide: {
                      nfts: [
                        {
                          slug: "victor-wembanyama-2026-rare-3",
                          rarityTyped: "rare",
                          metadata: { playerDisplayName: "Victor Wembanyama" },
                        },
                      ],
                    },
                  },
                ],
              },
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, minSpacingMs: 0 }));
    client.setOAuthToken("test-oauth-jwt");
    const res = await client.fetchWrappedAccountActivity({ cards: [], currency: "EUR" });

    expect(res.sales.map((s) => ({ id: s.id, playerName: s.playerName, priceCents: s.priceCents }))).toEqual([
      { id: "sent-cash-sale", playerName: "Luka Doncic", priceCents: 8200 },
      { id: "received-direct-sale", playerName: "Victor Wembanyama", priceCents: 9400 },
    ]);
  });
});
