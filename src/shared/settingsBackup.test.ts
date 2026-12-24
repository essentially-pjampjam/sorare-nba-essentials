import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "./constants";
import { buildSettingsBackup, parseSettingsBackup } from "./settingsBackup";
import type { SavedRosterPreset, UserSettings } from "./types";

const roster = (id: string): SavedRosterPreset => ({
  id,
  name: `Lineup ${id}`,
  formatLabel: "Champion",
  cardSlugs: ["a", "b"],
  playerNames: ["A", "B"],
  projectedTotal: 200,
  createdAtMs: 1,
});
const base: UserSettings = { ...DEFAULT_SETTINGS, watchlist: [], cardTags: {}, savedRosters: [] };

describe("settings backup", () => {
  it("restores settings, tags and saved lineups, and leaves the API key out", () => {
    const mine: UserSettings = {
      ...base,
      sorareApiKey: "secret-key",
      username: "someone",
      currency: "USD",
      inSeasonOnly: true,
      cardTags: { "card-1": "keep", "card-2": "sell" },
      savedRosters: [roster("r1")],
    };
    const text = JSON.stringify(buildSettingsBackup(mine, "2026-12-24T00:00:00Z"));
    expect(text).not.toContain("secret-key");
    expect(text).not.toContain("someone");
    const back = parseSettingsBackup(text, base);
    expect(back?.patch).toMatchObject({
      currency: "USD",
      inSeasonOnly: true,
      cardTags: { "card-1": "keep", "card-2": "sell" },
    });
    expect(back?.patch.savedRosters?.map((r) => r.id)).toEqual(["r1"]);
    expect([back?.tagCount, back?.lineupCount]).toEqual([2, 1]);
  });

  it("refuses files that are not a backup", () => {
    for (const text of ["{}", "[]", "null", "not json", '{"schema":"other","currency":"USD"}']) {
      expect(parseSettingsBackup(text, base)).toBeNull();
    }
  });

  it("adds to the current tags and lineups instead of deleting them", () => {
    const current: UserSettings = { ...base, cardTags: { old: "core" }, savedRosters: [roster("mine")] };
    const text = JSON.stringify(
      buildSettingsBackup({ ...base, cardTags: { fresh: "trade" }, savedRosters: [roster("new")] }, "x"),
    );
    const patch = parseSettingsBackup(text, current)?.patch;
    expect(patch?.cardTags).toEqual({ old: "core", fresh: "trade" });
    expect(patch?.savedRosters?.map((r) => r.id)).toEqual(["mine", "new"]);
  });

  it("skips broken values and keeps old backups without tags working", () => {
    const text = JSON.stringify({
      schema: "sorare-essentials-backup-v1",
      theme: "no-such-theme",
      currency: "EUR",
      autoPriceTopN: "4",
      watchlist: [null, { id: 1 }],
    });
    const back = parseSettingsBackup(text, base);
    expect(back?.patch).toEqual({ currency: "EUR", watchlist: [] });
    expect(back?.tagCount).toBe(0);
  });
});
