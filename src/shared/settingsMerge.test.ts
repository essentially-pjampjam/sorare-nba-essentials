import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "./constants";
import { mergeUserSettingsPatch } from "./settingsMerge";
import type { UserSettings } from "./types";

describe("mergeUserSettingsPatch", () => {
  it("persists every optional UserSettings field including cardTags, savedRosters, cloudSync, update dismissal, commonEssence, and energyBalance", () => {
    const patch: Partial<UserSettings> = {
      cardTags: { "card-1": "keep", "card-2": "sell" },
      savedRosters: [
        {
          id: "r1",
          name: "Contender Core",
          formatLabel: "Contender 11",
          cardSlugs: ["a", "b", "c", "d", "e"],
          playerNames: ["A", "B", "C", "D", "E"],
          projectedTotal: 142.5,
          createdAtMs: 123456,
        },
      ],
      cloudSyncWorkerUrl: " https://sorare-tags.example.workers.dev ",
      cloudSyncUsername: "PJAMPJAM",
      dismissedUpdateVersion: "v3.0.1",
      commonEssence: 450,
      energyBalance: 500,
      starDisplayMode: "constellation",
      launcherPosition: "middle_right",
      showCardOverlays: false,
      walletBalance: {
        cashAmount: 12.5,
        cashSymbol: "€",
        ethAmount: 0.01,
        cluesCount: 3,
        energyAmount: 325,
        updatedAt: 999,
      },
    };

    const { next, workerUrlChanged } = mergeUserSettingsPatch(DEFAULT_SETTINGS, patch, "key123");
    expect(workerUrlChanged).toBe(true);
    expect(next.cardTags).toEqual({ "card-1": "keep", "card-2": "sell" });
    expect(next.savedRosters).toHaveLength(1);
    expect(next.savedRosters?.[0]?.name).toBe("Contender Core");
    expect(next.cloudSyncWorkerUrl).toBe("https://sorare-tags.example.workers.dev");
    // Changing Worker URL clears linked cloudSyncUsername
    expect(next.cloudSyncUsername).toBe("");
    expect(next.dismissedUpdateVersion).toBe("v3.0.1");
    expect(next.commonEssence).toBe(450);
    expect(next.energyBalance).toBe(500);
    expect(next.starDisplayMode).toBe("constellation");
    expect(next.launcherPosition).toBe("middle_right");
    expect(next.showCardOverlays).toBe(false);
    expect(next.walletBalance?.energyAmount).toBe(325);

    // Subsequent save without changing Worker URL preserves cloudSyncUsername & cardTags
    const second = mergeUserSettingsPatch(
      next,
      { cloudSyncUsername: "PJAMPJAM", cloudSyncUserId: "uid-42", cloudLastSyncedAtIso: "2026-11-24T03:00:00Z" },
      "key123",
    );
    expect(second.workerUrlChanged).toBe(false);
    expect(second.next.cloudSyncUsername).toBe("pjampjam");
    expect(second.next.cloudSyncUserId).toBe("uid-42");
    expect(second.next.cloudLastSyncedAtIso).toBe("2026-11-24T03:00:00Z");
    expect(second.next.cardTags).toEqual({ "card-1": "keep", "card-2": "sell" });

    // Nulling energyBalance clears it
    const clearedEnergy = mergeUserSettingsPatch(second.next, { energyBalance: null }, "key123");
    expect(clearedEnergy.next.energyBalance).toBeNull();
    const third = mergeUserSettingsPatch(next, { launcherPosition: "top_bar" }, "key123");
    expect(third.next.launcherPosition).toBe("top_bar");
    expect(DEFAULT_SETTINGS.launcherPosition).toBe("bottom_left");

    // Scrubs bare rarity/route keywords (e.g. "limited") from cardTags while keeping real card slugs
    const scrubbed = mergeUserSettingsPatch(
      next,
      {
        cardTags: {
          limited: "keep",
          rare: "sell",
          "aaron-gordon-2026-limited-42": "core",
        },
      },
      "key123",
    );
    expect(scrubbed.next.cardTags).toEqual({
      "aaron-gordon-2026-limited-42": "core",
    });
  });

  it("keeps Gems, market credits and XP reserve, and clears Gems on an explicit null", () => {
    const wallet = { ...DEFAULT_SETTINGS.walletBalance!, cashAmount: 5, updatedAt: 1 };
    const saved = mergeUserSettingsPatch(
      DEFAULT_SETTINGS,
      { walletBalance: { ...wallet, gemsAmount: 120, marketCredits: [], xpReserveByRarity: { limited: 40 } } },
      "",
    ).next;
    expect(saved.walletBalance).toMatchObject({ gemsAmount: 120, marketCredits: [], xpReserveByRarity: { limited: 40 } });
    const later = mergeUserSettingsPatch(saved, { walletBalance: { ...wallet, cashAmount: null } }, "").next;
    expect(later.walletBalance).toMatchObject({ cashAmount: 5, gemsAmount: 120, xpReserveByRarity: { limited: 40 } });
    const cleared = mergeUserSettingsPatch(saved, { walletBalance: { ...wallet, gemsAmount: null } }, "").next;
    expect(cleared.walletBalance?.gemsAmount).toBeNull();
  });

  it("stores Set Essence up to the same limit the input accepts", () => {
    expect(mergeUserSettingsPatch(DEFAULT_SETTINGS, { commonEssence: 72_500 }, "").next.commonEssence).toBe(72_500);
    expect(mergeUserSettingsPatch(DEFAULT_SETTINGS, { commonEssence: 5_000_000 }, "").next.commonEssence).toBe(1_000_000);
  });
});
