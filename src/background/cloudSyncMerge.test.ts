import { describe, expect, it } from "vitest";
import type { CardTag, CloudSyncStatePayload, SavedRosterPreset } from "../shared/types";
import { type CloudSyncBase, isSameCloudState, mergeCloudState, mergeThreeWay } from "./cloudSyncMerge";

const roster = (id: string, createdAtMs: number): SavedRosterPreset => ({
  id,
  name: id,
  formatLabel: "Champion",
  cardSlugs: [],
  playerNames: [],
  projectedTotal: 0,
  createdAtMs,
});
const remote = (over: Partial<CloudSyncStatePayload>): CloudSyncStatePayload => ({
  username: "pjampjam",
  tags: {},
  preferences: {},
  savedRosters: [],
  proProgressHistory: [],
  updatedAtIso: "2026-12-24T00:00:00Z",
  ...over,
});
const base = (over: Partial<CloudSyncBase>): CloudSyncBase => ({
  workerUrl: "https://w",
  username: "pjampjam",
  tags: {},
  savedRosters: [],
  preferences: {},
  ...over,
});

describe("cloud merge before upload", () => {
  it("keeps the tags another PC added and the removals of both sides", () => {
    const old: Record<string, CardTag> = { a: "keep", b: "sell", c: "core" };
    // The other PC removed b and added d. This PC removed c and changed a.
    const merged = mergeThreeWay(old, { a: "trade", b: "sell" }, { a: "keep", c: "core", d: "keep" });
    expect(merged).toEqual({ a: "trade", d: "keep" });
  });

  it("removes nothing when this device never synced", () => {
    expect(mergeThreeWay(null, { a: 1 }, { a: 2, b: 3 })).toEqual({ a: 1, b: 3 });
  });

  it("lets a setting changed here win over the cloud, and the cloud win on a first sign-in", () => {
    const local = { tags: {}, savedRosters: [], preferences: { theme: "court_emerald" as const, density: "cozy" as const } };
    const cloud = remote({ preferences: { theme: "obsidian_gray", density: "compact" } });
    const known = base({ preferences: { theme: "obsidian_gray", density: "cozy" } });
    expect(mergeCloudState(known, local, cloud, false).preferences).toEqual({ theme: "court_emerald", density: "compact" });
    expect(mergeCloudState(null, local, cloud, true).preferences).toEqual({ theme: "obsidian_gray", density: "compact" });
    expect(mergeCloudState(null, local, cloud, false).preferences).toEqual({ theme: "court_emerald", density: "cozy" });
  });

  it("merges saved lineups newest first and does not bring a deleted one back", () => {
    const merged = mergeCloudState(
      base({ savedRosters: [roster("old", 1)] }),
      { tags: {}, savedRosters: [roster("mine", 2)], preferences: {} },
      remote({ savedRosters: [roster("old", 1), roster("theirs", 3)] }),
      false,
    );
    expect(merged.savedRosters.map((r) => r.id)).toEqual(["theirs", "mine"]);
  });

  it("stops instead of dropping tags when both sides together have too many", () => {
    const many = (prefix: string): Record<string, CardTag> =>
      Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`${prefix}-${i}`, "keep" as const]));
    const local = { tags: many("a"), savedRosters: [], preferences: {} };
    expect(() => mergeCloudState(null, local, remote({ tags: many("b") }), false)).toThrow(/more than 500/);
    expect(Object.keys(mergeCloudState(null, local, remote({ tags: many("a") }), false).tags)).toHaveLength(300);
  });

  it("sees equal content in another key order as unchanged", () => {
    const mine = { tags: { a: "keep" as const, b: "sell" as const }, savedRosters: [roster("x", 1)], preferences: { theme: undefined }, proProgressHistory: [] };
    const theirs = remote({ tags: { b: "sell", a: "keep" }, savedRosters: [roster("x", 1)] });
    expect(isSameCloudState(mine, theirs)).toBe(true);
    expect(isSameCloudState({ ...mine, tags: {} }, theirs)).toBe(false);
  });
});
