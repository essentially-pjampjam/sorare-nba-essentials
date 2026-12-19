import { afterEach, describe, expect, it, vi } from "vitest";
import type { GalleryCard } from "../shared/types";
import { applySealedOverrides, saveBoostCooldownOverridesBatch } from "./cardStateScanner";

function makeCard(slug: string): GalleryCard {
  return {
    slug,
    rarity: "limited",
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 1,
    powerMultiplier: 1.08,
    teamName: "Denver Nuggets",
    teamSlug: "denver-nuggets",
    playerSlug: "demar-derozan",
    playerName: "DeMar DeRozan",
    positions: ["basketball_guard"],
    l10: 17,
    l5: 19,
    sorareClassicProjected: 18,
    sorareDailyProjected: 18,
    starCost: 1.5,
  };
}

function installMockStorage(initial: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = { ...initial };
  const setSpy = vi.fn(async (patch: Record<string, unknown>) => {
    Object.assign(store, patch);
  });
  const getSpy = vi.fn(async (keys: string | string[]) => {
    const out: Record<string, unknown> = {};
    const list = Array.isArray(keys) ? keys : [keys];
    for (const k of list) {
      if (k in store) out[k] = store[k];
    }
    return out;
  });
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: { local: { get: getSpy, set: setSpy } },
  };
  return { store, setSpy, getSpy };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("cardStateScanner boost cooldown validation & self-healing", () => {
  it("rejects corrupted >35d / concatenated cooldowns on save and prunes bad stored entries", async () => {
    const now = Date.now();
    const { store } = installMockStorage({
      jamassist_card_cooldowns_v1: {
        "corrupted-card": {
          label: "09723h 59m",
          expiresAtMs: now + 405 * 86_400_000,
          at: now - 1000,
        },
        "valid-old": {
          label: "23h 59m",
          expiresAtMs: now + 23 * 3_600_000 + 30 * 60_000,
          at: now - 1000,
        },
      },
    });

    const savedCount = await saveBoostCooldownOverridesBatch([
      {
        cardSlug: "bad-concat",
        cooldownLabel: "12523h 59m",
        expiresAtMs: now + 520 * 86_400_000,
      },
      {
        cardSlug: "good-new",
        cooldownLabel: "6d 23h",
        expiresAtMs: now + 6 * 86_400_000 + 23 * 3_600_000,
      },
    ]);

    expect(savedCount).toBe(1);
    const saved = store.jamassist_card_cooldowns_v1 as Record<string, { label: string }>;
    expect(saved["corrupted-card"]).toBeUndefined();
    expect(saved["bad-concat"]).toBeUndefined();
    expect(saved["valid-old"]).toBeDefined();
    expect(saved["good-new"]).toBeDefined();
  });

  it("auto-purges corrupted stored cooldowns in applySealedOverrides and computes live labels", async () => {
    const now = Date.now();
    const { store, setSpy } = installMockStorage({
      jamassist_card_cooldowns_v1: {
        "demar-derozan-2026-limited-267": {
          label: "09723h 59m",
          expiresAtMs: now + 405 * 86_400_000,
          at: now - 5000,
        },
        "desmond-bane-2026-limited-10": {
          label: "99h 99m",
          expiresAtMs: now + 2 * 86_400_000,
          at: now - 5000,
        },
        "pj-washington-2026-limited-25": {
          label: "14d",
          expiresAtMs: now + 23 * 3_600_000 + 58 * 60_000,
          at: now - 5000,
        },
      },
    });

    const cards = await applySealedOverrides(
      [
        makeCard("demar-derozan-2026-limited-267"),
        makeCard("desmond-bane-2026-limited-10"),
        makeCard("pj-washington-2026-limited-25"),
      ],
      now - 10_000,
    );

    expect(cards[0].boostCooldownUntilMs).toBeUndefined();
    expect(cards[1].boostCooldownUntilMs).toBeUndefined();
    expect(cards[2].boostCooldownUntilMs).toBeGreaterThan(now);
    expect(cards[2].boostCooldownLabel).toMatch(/^23h \d+m$|^24h$/);
    expect(setSpy).toHaveBeenCalledTimes(1);
    const cleaned = store.jamassist_card_cooldowns_v1 as Record<string, unknown>;
    expect(Object.keys(cleaned)).toEqual(["pj-washington-2026-limited-25"]);
  });
});
