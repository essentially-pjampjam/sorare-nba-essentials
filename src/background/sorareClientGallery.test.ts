import { afterEach, describe, expect, it, vi } from "vitest";
import { RateLimitQueue } from "./rateLimitQueue";
import { SorareClient } from "./sorareClient";

const ORIGINAL_FETCH = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
  vi.restoreAllMocks();
});

function makeNode(slug: string, rarityTyped: string, displayName: string) {
  return {
    slug,
    rarityTyped,
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 1,
    power: "1.08",
    pictureUrl: null,
    anyTeam: { name: "Denver Nuggets", slug: "denver-nuggets" },
    anyPlayer: {
      slug: displayName.toLowerCase().replace(/\s+/g, "-"),
      displayName,
      age: 28,
      anyPositions: ["basketball_guard"],
      l10: 30,
      l5: 32,
      nextClassicFixtureProjectedScore: 31,
      nextDailyFixtureProjectedScore: 31,
      gameplayTier: "IMPACT",
    },
  };
}

describe("SorareClient gallery scoping & incremental hydration", () => {
  it("hydrates specific cards via anyCards(slugs:) cleanly", async () => {
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { query?: string; variables?: { slugs?: string[] } };
      calls.push(body.query ?? "");
      return new Response(
        JSON.stringify({
          data: {
            config: { gameplayTierRatings: [{ gameplayTier: "IMPACT", stars: 3 }] },
            anyCards: [makeNode("desmond-bane-2026-limited-1", "limited", "Desmond Bane")],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const client = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, concurrency: 1, minSpacingMs: 0 }));
    const cards = await client.fetchCardsBySlugs(["Desmond-Bane-2026-Limited-1"]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("anyCards(slugs: $slugs)");
    expect(cards).toHaveLength(1);
    expect(cards[0].playerName).toBe("Desmond Bane");
    expect(cards[0].starCost).toBe(3);
  });

  it("skips Common pagination in pro scope and omits config/so5 on page 2+", async () => {
    const queries: string[] = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        query?: string;
        variables?: { after?: string | null };
      };
      const q = body.query ?? "";
      queries.push(q);
      const isFirst = !body.variables?.after;
      return new Response(
        JSON.stringify({
          data: {
            user: {
              cards: {
                pageInfo: { hasNextPage: isFirst, endCursor: isFirst ? "cursor-2" : null },
                nodes: [
                  makeNode(
                    isFirst ? "card-1" : "card-2",
                    "limited",
                    isFirst ? "Player One" : "Player Two",
                  ),
                ],
              },
            },
            ...(isFirst
              ? {
                  config: { gameplayTierRatings: [{ gameplayTier: "IMPACT", stars: 3 }] },
                  so5: { featuredSo5Fixtures: [] },
                }
              : {}),
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const client = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, concurrency: 1, minSpacingMs: 0 }));
    const res = await client.fetchUserGalleryAndFixtures("pjampjam", undefined, {
      scope: "pro",
    });

    expect(queries).toHaveLength(2);
    expect(queries[0]).toContain("gameplayTierRatings");
    expect(queries[0]).toContain("featuredSo5Fixtures");
    expect(queries[1]).not.toContain("gameplayTierRatings");
    expect(queries[1]).not.toContain("featuredSo5Fixtures");
    expect(res.cards).toHaveLength(2);
    expect(res.commonCards).toHaveLength(0);
  });

  it("knows the full number of loading steps from the first answer", async () => {
    globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { query: string; variables: { after?: string | null } };
      const isCommon = body.query.includes("[common]");
      const page = Number(body.variables.after ?? 0) + 1;
      const last = isCommon ? 3 : 2;
      return new Response(
        JSON.stringify({
          data: {
            user: {
              ...(body.query.includes("cardCounts")
                ? { cardCounts: { limited: 13, rare: 1, superRare: 0, unique: 0, common: 30 } }
                : {}),
              cards: { pageInfo: { hasNextPage: page < last, endCursor: page < last ? String(page) : null }, nodes: [] },
            },
            so5: { featuredSo5Fixtures: [] },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;
    const client = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, concurrency: 1, minSpacingMs: 0 }));
    const steps: string[] = [];
    await client.fetchUserGalleryAndFixtures("pjampjam", undefined, {
      onProgress: (p) => steps.push(`${p.completed}/${p.total}`),
    });
    // No key: 14 Pro cards at 11 per page = 2 pages, 30 Set cards at 12 per page = 3 pages, plus 2 closing steps.
    expect(steps).toEqual(["0/0", "1/7", "2/7", "3/7", "4/7", "5/7"]);
  });
});
