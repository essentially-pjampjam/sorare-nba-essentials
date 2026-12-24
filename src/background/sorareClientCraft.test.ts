import { afterEach, describe, expect, it, vi } from "vitest";
import { getActiveNbaSeasonYear } from "../shared/constants";
import type { CraftPoolPlayer, LiveCraftPull, LiveCraftSnapshot } from "../shared/types";
import { getSavedLiveCraftSnapshot, updateRecentCrafts } from "./craftScanner";
import { RateLimitQueue } from "./rateLimitQueue";
import { SorareClient } from "./sorareClient";

const player: CraftPoolPlayer = {
  playerSlug: "devin-booker",
  playerName: "Devin Booker",
  age: 30,
  positions: ["basketball_guard"],
  teamName: null,
  teamSlug: null,
  conference: null,
  averageL10: 40,
  qualityTier: "TIER_1",
  availableSupply: 10,
  floorCents: null,
  floorCardSlug: null,
  marketUrl: "",
};
const pull = (picked: boolean, id = "pull-1"): LiveCraftPull => ({
  id,
  rarity: "limited",
  drawType: "standard",
  drawName: "Standard",
  drawDescription: null,
  expiresAt: "2026-12-24T12:00:00Z",
  refundAmountInShards: 200,
  bestQuality: null,
  bestGameplayTier: null,
  reshuffled: false,
  revealCosts: {},
  cards: [
    {
      index: 0,
      id: "c0",
      picked,
      fiftyFiftySelected: null,
      division: null,
      divisionLabel: null,
      position: null,
      countryCode: null,
      countryName: null,
      quality: null,
      gameplayTier: "STAR",
      revealedCard: {
        slug: "x",
        playerSlug: "devin-booker",
        playerName: "Devin Booker",
        teamSlug: null,
        teamName: null,
        positions: [],
        seasonYear: 2026,
        serialNumber: 1,
        supply: 1000,
        averageScore: 40,
      },
    },
  ],
});

describe("craft prices and saved draws", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("asks only for Instant Buy cards of this season and skips crypto offers", async () => {
    vi.stubGlobal("chrome", { storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} } } });
    let filters: Array<{ field: string; values: Array<{ stringValue: string }> }> = [];
    const hit = (slug: string, eurCents: number | null) => ({
      slug,
      card: { slug, anyPlayer: { slug: "devin-booker" }, liveSingleSaleOffer: { receiverSide: { amounts: { usdCents: null, eurCents, referenceCurrency: "EUR" } } } },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        filters = (JSON.parse(String(init?.body)) as { variables: { filters: typeof filters } }).variables.filters;
        return new Response(JSON.stringify({ data: { searchCards: { hits: [hit("crypto", null), hit("b", 1250), hit("a", 1249)] } } }), { status: 200 });
      }),
    );
    const client = new SorareClient(new RateLimitQueue({ maxPerMinute: 120, minSpacingMs: 0 }));
    const prices = await client.priceCraftPlayers([player], "limited", "EUR");
    expect(prices["devin-booker"]).toEqual({ floorCents: 1249, floorCardSlug: "a" });
    const valueOf = (field: string) => filters.find((f) => f.field === field)?.values[0].stringValue;
    expect(valueOf("sale.type")).toBe("SingleSaleOffer");
    expect(valueOf("season")).toBe(String(getActiveNbaSeasonYear()));
  });

  it("forgets a saved draw once it has closed", async () => {
    const saved = { rarity: "limited", activePull: pull(false), scannedAt: 0 } as unknown as LiveCraftSnapshot;
    vi.stubGlobal("chrome", { storage: { local: { get: async (key: string) => ({ [key]: saved }) } } });
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 24, 11));
    expect((await getSavedLiveCraftSnapshot())?.activePull?.id).toBe("pull-1");
    vi.setSystemTime(Date.UTC(2026, 11, 24, 13));
    expect((await getSavedLiveCraftSnapshot())?.activePull).toBeNull();
  });

  it("keeps one line per craft, only after the pick", () => {
    expect(updateRecentCrafts([], pull(false), 1)).toEqual([]);
    expect(updateRecentCrafts([], null, 1)).toEqual([]);
    const first = updateRecentCrafts([], pull(true), 1);
    expect(first).toEqual([{ id: "pull-1", seenAt: 1, rarity: "limited", drawType: "standard", playerName: "Devin Booker", gameplayTier: "STAR" }]);
    expect(updateRecentCrafts(first, pull(true), 2)).toEqual(first);
    expect(updateRecentCrafts(first, pull(true, "pull-2"), 3).map((c) => c.id)).toEqual(["pull-2", "pull-1"]);
    expect(updateRecentCrafts([], pull(true, "dom-post-pick"), 1)).toEqual([]);
  });
});
