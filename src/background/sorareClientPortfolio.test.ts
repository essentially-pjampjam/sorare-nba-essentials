import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GalleryCard } from "../shared/types";
import { RateLimitQueue } from "./rateLimitQueue";
import { convertAmountsToCurrencyCents, getLiveEurToUsdRate, SorareClient } from "./sorareClient";

type Body = { query: string; variables: Record<string, unknown> };

beforeEach(() => {
  vi.stubGlobal("chrome", {
    storage: { local: { get: async () => ({}), set: async () => undefined, remove: async () => undefined } },
  });
});
afterEach(() => vi.unstubAllGlobals());

function answer(handler: (body: Body) => unknown) {
  const mock = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const data = handler(JSON.parse(String(init?.body)) as Body);
    return data === null
      ? new Response("{}", { status: 400 })
      : new Response(JSON.stringify({ data }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}
const client = () => new SorareClient(new RateLimitQueue({ maxPerMinute: 1000, minSpacingMs: 0 }));
const cards = (n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      ({
        slug: `card-${i}`,
        playerSlug: `player-${i}`,
        playerName: `Player ${i}`,
        rarity: "limited",
        seasonYear: 2026,
        teamName: `Team ${i % 5}`,
        teamSlug: null,
      }) as GalleryCard,
  );

describe("priceGalleryCards", () => {
  it("checks every card, not only the first 30, and says which ones have no listing", async () => {
    const rateBefore = getLiveEurToUsdRate();
    answer(({ query, variables }) => {
      if (query.includes("searchGroupedCards")) {
        const team = Number(String(variables.query).replace("Team ", ""));
        const hits = Array.from({ length: 45 }, (_, i) => i).filter((i) => i % 5 === team && i !== 44);
        return {
          searchGroupedCards: {
            groups: hits.map((i) => ({
              hits: [
                {
                  slug: `listed-${i}`,
                  card: { assetId: `asset-${i}`, anyPlayer: { slug: `player-${i}`, displayName: "x" } },
                },
              ],
            })),
          },
        };
      }
      return {
        anyCards: (variables.assetIds as string[]).map((assetId) => ({
          slug: assetId.replace("asset", "listed"),
          assetId,
          anyPlayer: { slug: assetId.replace("asset", "player"), displayName: "x" },
          liveSingleSaleOffer: {
            dealStatus: "opened",
            receiverSide: { amounts: { eurCents: 1000, usdCents: 1200 } },
          },
        })),
      };
    });
    const { prices, checkedKeys } = await client().priceGalleryCards(cards(45), "limited", "EUR");
    expect(Object.values(prices).filter((p) => p.instantBuyCents === 1000)).toHaveLength(44);
    expect(checkedKeys.size).toBe(45);
    expect(rateBefore).not.toBe(1.2);
    expect(getLiveEurToUsdRate()).toBe(1.2);
    // An old deal with the rate of its own day changes nothing.
    convertAmountsToCurrencyCents({ eurCents: 1000, usdCents: 1000 }, "EUR");
    expect(getLiveEurToUsdRate()).toBe(1.2);
  });

  it("does not call a card unlisted when the team's page was full", async () => {
    answer(({ query }) =>
      query.includes("searchGroupedCards")
        ? {
            searchGroupedCards: {
              groups: Array.from({ length: 25 }, (_, i) => ({
                hits: [{ slug: `x-${i}`, card: { assetId: `a-${i}`, anyPlayer: { slug: `other-${i}`, displayName: "x" } } }],
              })),
            },
          }
        : { anyCards: [] },
    );
    const { checkedKeys } = await client().priceGalleryCards(cards(1), "limited", "EUR");
    expect(checkedKeys.size).toBe(0);
  });
});

describe("priceGalleryCards with uncertain answers", () => {
  const group = (i: number) => ({
    searchGroupedCards: {
      groups: [
        { hits: [{ slug: `x-${i}`, card: { assetId: `a-${i}`, anyPlayer: { slug: `player-${i}`, displayName: "x" } } }] },
      ],
    },
  });

  it("does not call a card unlisted when its cheapest listing just closed", async () => {
    answer(({ query }) =>
      query.includes("searchGroupedCards")
        ? group(0)
        : {
            anyCards: [
              {
                slug: "x-0",
                assetId: "a-0",
                anyPlayer: { slug: "player-0", displayName: "x" },
                liveSingleSaleOffer: null,
              },
            ],
          },
    );
    const { checkedKeys } = await client().priceGalleryCards(cards(1), "limited", "EUR");
    expect(checkedKeys.size).toBe(0);
  });

  it("stops with an error when one team fails, instead of calling its cards unlisted", async () => {
    answer(({ query, variables }) =>
      !query.includes("searchGroupedCards") ? { anyCards: [] } : variables.query === "Team 1" ? null : group(0),
    );
    await expect(client().priceGalleryCards(cards(2), "limited", "EUR")).rejects.toThrow();
  });
});

describe("fetchCardAcquisitionHistory", () => {
  it("returns only answered cards and knows crafted cards and accepted offers", async () => {
    answer(({ variables }) => {
      const slugs = variables.slugs as string[];
      if (slugs.includes("card-6")) return null;
      return {
        anyCards: slugs.map((slug, i) => ({
          slug,
          ownershipHistory:
            i === 0
              ? [{ from: "2026-12-19T12:22:35Z", transferType: "SHARDS", amounts: null }]
              : i === 1
                ? [{ from: "2026-12-19T23:57:26Z", transferType: "SINGLE_BUY_OFFER", amounts: { eurCents: 864 } }]
                : [],
        })),
      };
    });
    const records = await client().fetchCardAcquisitionHistory(cards(8), "EUR");
    expect(records.map((r) => r.cardSlug)).toEqual([0, 1, 2, 3, 4, 5].map((i) => `card-${i}`));
    expect(records.slice(0, 3).map((r) => [r.acquisitionType, r.acquiredPriceCents])).toEqual([
      ["craft", null],
      ["instant_buy", 864],
      ["unknown", null],
    ]);
    expect(records.every((r) => (r.historyCheckedAtMs ?? 0) > 0)).toBe(true);
  });
});

describe("fetchCurrentUserCashFlow", () => {
  it("says when older entries were not read", async () => {
    answer(() => ({
      currentUser: {
        accountEntries: {
          nodes: [{ id: "1", entryType: "DEPOSIT", amounts: { eurCents: 500, usdCents: 540 } }],
          pageInfo: { hasNextPage: true, endCursor: "next" },
        },
      },
    }));
    const c = client();
    c.setOAuthToken("test-token");
    const flow = await c.fetchCurrentUserCashFlow("EUR", undefined, 2);
    expect(flow).toMatchObject({ depositedCents: 1000, truncated: true });
  });
});
