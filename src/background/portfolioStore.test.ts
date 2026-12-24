import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GalleryCard } from "../shared/types";
import {
  getPortfolioSnapshots,
  PORTFOLIO_SNAPSHOTS_KEY,
  recordGalleryPortfolioSnapshots,
} from "./portfolioStore";

const NOW = Date.UTC(2026, 11, 24, 12);
let mem: Record<string, unknown> = {};

beforeEach(() => {
  mem = {};
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: async (key: string) => ({ [key]: mem[key] }),
        set: async (items: Record<string, unknown>) => {
          Object.assign(mem, items);
        },
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

const priced = (cents: number, atMs: number) =>
  [
    {
      slug: "a",
      rarity: "limited",
      teamName: "Denver Nuggets",
      lowestAskCents: cents,
      lowestAskCurrency: "EUR",
      floorCheckedAtMs: atMs,
      floorSeenAtMs: atMs,
    } as GalleryCard,
  ];

describe("portfolio dots in storage", () => {
  it("gives old dots without a name to the manager in the settings, once", async () => {
    const old = {
      date: "2026-12-01",
      totalFloorCents: 100,
      cardCount: 1,
      pricedCardCount: 1,
      rarity: "all",
      currency: "EUR",
      capturedAtMs: NOW - 23 * 86400_000,
    };
    mem[PORTFOLIO_SNAPSHOTS_KEY] = [old];
    expect(await getPortfolioSnapshots("friend", "Me")).toEqual([]);
    expect(await getPortfolioSnapshots("me", "someone-else")).toEqual([{ ...old, username: "me" }]);
  });

  it("saves the price change since the last check and keeps managers apart", async () => {
    const save = (username: string, cents: number, atMs: number) =>
      recordGalleryPortfolioSnapshots({
        cards: priced(cents, atMs),
        username,
        ownerUsername: "me",
        currency: "EUR",
        eurToUsd: 1.08,
        nowMs: atMs,
      });
    // Started together: neither may overwrite the other.
    await Promise.all([save("me", 1000, NOW - 86400_000), save("friend", 9000, NOW - 86400_000)]);
    await save("me", 1150, NOW);
    const mine = (await getPortfolioSnapshots("me", "me")).filter((s) => s.rarity === "all");
    expect(mine.map((s) => [s.totalFloorCents, s.priceChangeCents])).toEqual([
      [1000, undefined],
      [1150, 150],
    ]);
    expect(await getPortfolioSnapshots("friend", "me")).toHaveLength(2);
  });
});
