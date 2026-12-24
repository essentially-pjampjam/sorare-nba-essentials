import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadWrappedLedger,
  MAX_ACQUISITIONS,
  mergeWrappedAcquisitions,
  mergeWrappedPortfolioSync,
  mergeWrappedSales,
  recordEssenceBalancesToLedger,
  recordGalleryXpToLedger,
  recordScrapEventToLedger,
  recordSoloProgressToLedger,
  recordSquadSnapshotToLedger,
} from "./wrappedHistoryStore";
import type { CardOwnershipRecord, GalleryCard, SquadSnapshot } from "../shared/types";

describe("wrappedHistoryStore persistence & deduplication", () => {
  let mem: Record<string, unknown> = {};

  beforeEach(() => {
    mem = {};
    (globalThis as unknown as { chrome: unknown }).chrome = {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: mem[key] })),
          set: vi.fn(async (obj: Record<string, unknown>) => {
            Object.assign(mem, obj);
          }),
        },
      },
    };
  });

  it("tracks only positive Essence gains, XP deltas, Squad #1/carries, Solo highest level, scraps, and deduplicates deals", async () => {
    // 1. Essence baseline -> gain -> spend (spend must NOT add a negative delta)
    await recordEssenceBalancesToLedger("pjampjam", { limited: 500, common: 100 }, "balance_sync", 1000);
    await recordEssenceBalancesToLedger("pjampjam", { limited: 750, common: 220 }, "balance_sync", 2000);
    await recordEssenceBalancesToLedger("pjampjam", { limited: 200, common: 50 }, "balance_sync", 3000);

    // 2. Gallery XP snapshots
    const cardV1: GalleryCard = {
      slug: "jokic-1",
      rarity: "limited",
      seasonYear: 2026,
      inSeasonEligible: true,
      grade: 3,
      xp: 1200,
      powerMultiplier: 1.06,
      teamName: "Denver Nuggets",
      teamSlug: "denver-nuggets",
      playerSlug: "nikola-jokic",
      playerName: "Nikola Jokic",
      positions: ["basketball_center"],
      l10: 54,
      l5: 56,
      sorareClassicProjected: 55,
      sorareDailyProjected: 55,
      starCost: 5,
    };
    await recordGalleryXpToLedger("pjampjam", [cardV1], 1000);
    await recordGalleryXpToLedger("pjampjam", [{ ...cardV1, xp: 2450, grade: 5 }], 2000);

    // 3. Squad snapshot (#1 & carried)
    const snap: SquadSnapshot = {
      squadName: "Buckets",
      membersCount: 10,
      maxMembersCount: 10,
      captainSlug: "pjampjam",
      members: [],
      scannedAt: 2000,
      steps: [
        {
          state: "CLAIMED",
          target: 580,
          totalLineups: 6,
          minimumLineups: 3,
          totalScore: 640,
          lineupUsers: [{ slug: "pjampjam", nickname: "pjampjam" }],
        },
      ],
    };
    await recordSquadSnapshotToLedger("pjampjam", snap, 2000);
    // Re-scanning same week deduplicates rather than double-counting
    await recordSquadSnapshotToLedger("pjampjam", snap, 2500);

    // 4. Solo & Scraps & Sales & Acquisitions
    await recordSoloProgressToLedger("pjampjam", 4, 240, 4, 2000);
    await recordSoloProgressToLedger("pjampjam", 2, 180, 2, 3000); // Keeps max
    await recordScrapEventToLedger("pjampjam", 8, 200, 2500);
    await mergeWrappedSales(
      "pjampjam",
      [
        {
          id: "s1",
          cardSlug: "c1",
          playerName: "Luka Doncic",
          rarity: "limited",
          priceCents: 8900,
          currency: "EUR",
          soldAtMs: 2500,
        },
      ],
      "oauth",
    );
    await mergeWrappedAcquisitions(
      "pjampjam",
      [
        {
          cardSlug: "jokic-1",
          playerSlug: "nikola-jokic",
          playerName: "Nikola Jokic",
          teamSlug: "denver-nuggets",
          rarity: "limited",
          seasonYear: 2026,
          acquiredAtMs: 1500,
          acquiredPriceCents: 5500,
          acquisitionType: "auction",
          currentFloorCents: 6000,
          currency: "EUR",
        },
      ],
      "oauth",
      true,
    );

    const ledger = await loadWrappedLedger("pjampjam");
    expect(ledger.essenceEarnedEvents.map((e) => e.delta)).toEqual([250, 120, 200]);
    expect(ledger.xpSnapshots["jokic-1"]?.initialXp).toBe(1200);
    expect(ledger.xpSnapshots["jokic-1"]?.latestXp).toBe(2450);
    expect(ledger.squadStages).toHaveLength(1);
    expect(ledger.squadStages[0]?.myRank).toBe(1);
    expect(ledger.squadStages[0]?.carriedStage).toBe(true);
    expect(ledger.soloRecord).toMatchObject({ highestLevel: 4, highestTarget: 240, stagesWon: 4 });
    expect(ledger.scrapEvents).toEqual([{ timestampMs: 2500, count: 8, essence: 200 }]);
    expect(ledger.sales).toHaveLength(1);
    expect(ledger.acquisitions).toHaveLength(1);
    expect(ledger.syncedWithAuth).toBe("oauth");
    expect(ledger.lastSyncedAtMs).toBeGreaterThan(0);
  });

  it("does not double-count Common Essence when a scrap event is followed by a DOM balance sync, and counts FINISHED squad stages", async () => {
    await recordEssenceBalancesToLedger("pjampjam", { common: 100 }, "balance_sync", 1000);
    await recordScrapEventToLedger("pjampjam", 4, 100, 2000);
    // Sorare's DOM Essence pill immediately rises from 100 -> 200 after the scrap
    await recordEssenceBalancesToLedger("pjampjam", { common: 200 }, "balance_sync", 2500);
    // A genuine subsequent +50 reward IS counted
    await recordEssenceBalancesToLedger("pjampjam", { common: 250 }, "balance_sync", 4000);

    await recordSquadSnapshotToLedger(
      "pjampjam",
      {
        squadName: "Buckets",
        membersCount: 10,
        maxMembersCount: 10,
        captainSlug: "pjampjam",
        members: [],
        scannedAt: 5000,
        steps: [
          {
            state: "FINISHED",
            target: 620,
            totalLineups: 6,
            minimumLineups: 3,
            totalScore: 650,
            lineupUsers: [{ slug: "pjampjam", nickname: "pjampjam" }],
          },
        ],
      },
      5000,
    );

    const ledger = await loadWrappedLedger("pjampjam");
    expect(ledger.essenceEarnedEvents.map((e) => ({ delta: e.delta, source: e.source }))).toEqual([
      { delta: 100, source: "scrap" },
      { delta: 50, source: "balance_sync" },
    ]);
    expect(ledger.squadStages).toHaveLength(1);
    expect(ledger.squadStages[0]?.carriedStage).toBe(true);
  });

  it("serializes concurrent ledger writes so parallel updates never clobber each other", async () => {
    // Inject async ticks into storage.local.get/set to expose unserialized read-modify-write races
    (globalThis as unknown as { chrome: unknown }).chrome = {
      storage: {
        local: {
          get: vi.fn(async (key: string) => {
            await new Promise((r) => setTimeout(r, 5));
            return { [key]: mem[key] };
          }),
          set: vi.fn(async (obj: Record<string, unknown>) => {
            await new Promise((r) => setTimeout(r, 5));
            Object.assign(mem, obj);
          }),
        },
      },
    };

    const card: GalleryCard = {
      slug: "curry-1",
      rarity: "limited",
      seasonYear: 2026,
      inSeasonEligible: true,
      grade: 5,
      xp: 3100,
      powerMultiplier: 1.08,
      teamName: "Golden State Warriors",
      teamSlug: "golden-state-warriors",
      playerSlug: "stephen-curry",
      playerName: "Stephen Curry",
      positions: ["basketball_guard"],
      l10: 44,
      l5: 46,
      sorareClassicProjected: 45,
      sorareDailyProjected: 45,
      starCost: 4,
    };

    await Promise.all([
      recordEssenceBalancesToLedger("pjampjam", { limited: 500 }, "balance_sync", 1000),
      recordGalleryXpToLedger("pjampjam", [card], 1000),
      recordSoloProgressToLedger("pjampjam", 3, 210, 3, 1000),
      recordScrapEventToLedger("pjampjam", 5, 125, 1000),
      mergeWrappedSales(
        "pjampjam",
        [
          {
            id: "sale-concurrent",
            cardSlug: "c-sale",
            playerName: "Anthony Edwards",
            rarity: "limited",
            priceCents: 4200,
            currency: "EUR",
            soldAtMs: 1000,
          },
        ],
        "oauth",
      ),
    ]);

    const ledger = await loadWrappedLedger("pjampjam");
    expect(ledger.lastEssenceByRarity?.limited).toBe(500);
    expect(ledger.xpSnapshots["curry-1"]?.latestXp).toBe(3100);
    expect(ledger.soloRecord?.highestLevel).toBe(3);
    expect(ledger.scrapEvents).toHaveLength(1);
    expect(ledger.sales).toHaveLength(1);
  });

  const owned = (cardSlug: string, extra: Partial<CardOwnershipRecord>): CardOwnershipRecord => ({
    cardSlug,
    playerSlug: cardSlug,
    playerName: cardSlug,
    teamSlug: null,
    rarity: "limited",
    seasonYear: 2026,
    acquiredAtMs: 1000,
    acquiredPriceCents: 500,
    acquisitionType: "auction",
    currentFloorCents: null,
    currency: "EUR",
    ...extra,
  });

  it("keeps the costs of owned cards when the list is full", async () => {
    const sold = Array.from({ length: MAX_ACQUISITIONS }, (_, i) => owned(`sold-${i}`, { acquiredAtMs: 5000 + i }));
    const ledger = await mergeWrappedPortfolioSync("pjampjam", {
      acquisitions: [owned("mine", {}), ...sold],
      ownedCardSlugs: new Set(["mine"]),
    });
    expect(ledger.acquisitions).toHaveLength(MAX_ACQUISITIONS);
    expect(ledger.acquisitions[0].cardSlug).toBe("mine");
  });

  it("replaces the first purchase of a card that was bought back or crafted again", async () => {
    await mergeWrappedPortfolioSync("pjampjam", { acquisitions: [owned("a", {})] });
    const ledger = await mergeWrappedPortfolioSync("pjampjam", {
      acquisitions: [
        owned("a", { acquiredAtMs: 9000, acquiredPriceCents: null, acquisitionType: "craft", historyCheckedAtMs: 9500 }),
      ],
    });
    expect(ledger.acquisitions[0]).toMatchObject({ acquiredAtMs: 9000, acquiredPriceCents: null, acquisitionType: "craft" });
  });
});
