import { afterEach, describe, expect, it, vi } from "vitest";
import { RateLimitQueue } from "./rateLimitQueue";
import { editionLabel } from "../calculators/duplicateAdvisorMath";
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

  it("uses the team a traded player is on now and keeps the team printed on the card", async () => {
    const node = makeNode("aaron-gordon-2026-limited-1", "limited", "Aaron Gordon");
    const withClub = (activeClub: { slug: string } | null) => ({ ...node, anyPlayer: { ...node.anyPlayer, activeClub } });
    const load = async (answer: object) => {
      globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ data: { anyCards: [answer] } }), { status: 200, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;
      const client = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, concurrency: 1, minSpacingMs: 0 }));
      return (await client.fetchCardsBySlugs(["aaron-gordon-2026-limited-1"]))[0];
    };
    const printed = { cardTeamName: "Denver Nuggets", cardTeamSlug: "denver-nuggets" };
    expect(await load(withClub({ slug: "la-clippers" }))).toMatchObject({ teamName: "LA Clippers", teamSlug: "la-clippers", ...printed });
    expect(await load(withClub(null))).toMatchObject({ teamName: null, teamSlug: null, ...printed });
    expect(await load(node)).toMatchObject({ teamName: "Denver Nuggets", teamSlug: "denver-nuggets", ...printed });
  });

  it("knows the +25% of a Solstice card without a login and does not call it Legendary", async () => {
    const node = { ...makeNode("tyrese-maxey-2026-common-1", "common", "Tyrese Maxey"), power: "1.000", cardEditionName: "divination_shiny_variant_2" };
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ data: { anyCards: [node] } }), { status: 200, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;
    const client = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, concurrency: 1, minSpacingMs: 0 }));
    const [card] = await client.fetchCardsBySlugs(["tyrese-maxey-2026-common-1"]);
    expect(card.powerMultiplier).toBe(1.25);
    expect(editionLabel(card)).toBe("Solstice");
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

  /** 979 Set cards (a real account, 2026-12-24) in pages of the size that was asked for. */
  function mockLargeSetCollection(owned: number): void {
    globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        query: string;
        variables: { first: number; after?: string | null };
      };
      const done = Number(body.variables.after ?? 0) + body.variables.first;
      return new Response(
        JSON.stringify({
          data: {
            user: {
              cardCounts: { limited: 0, rare: 0, superRare: 0, unique: 0, common: owned },
              cards: { pageInfo: { hasNextPage: done < owned, endCursor: done < owned ? String(done) : null }, nodes: [] },
            },
            so5: { featuredSo5Fixtures: [] },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;
  }

  it("says how many cards are owned when it stops at the page limit without a login", async () => {
    mockLargeSetCollection(979);
    const client = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, concurrency: 1, minSpacingMs: 0 }));
    const steps: string[] = [];
    const res = await client.fetchUserGalleryAndFixtures("pjampjam", undefined, {
      scope: "set",
      onProgress: (p) => steps.push(`${p.completed}/${p.total}`),
    });
    expect(res.partialOf).toEqual({ common: 979 });
    expect(steps.at(-1)).toBe("30/32"); // the bar never plans a page that is not loaded
  });

  it("loads more than 1,500 Set cards completely with a login", async () => {
    mockLargeSetCollection(1720);
    const client = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, concurrency: 1, minSpacingMs: 0 }));
    vi.spyOn(client, "hasElevatedAuth").mockReturnValue(true);
    const steps: string[] = [];
    const res = await client.fetchUserGalleryAndFixtures("pjampjam", undefined, {
      scope: "set",
      onProgress: (p) => steps.push(`${p.completed}/${p.total}`),
    });
    expect(res.partialOf).toEqual({});
    expect(steps.at(-1)).toBe("35/37");
  });
});
