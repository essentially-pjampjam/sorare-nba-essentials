import { MAX_SAVED_ROSTERS, MAX_TAGS_PER_USER } from "../calculators/cardTagsMath";
import type {
  CardTag,
  CloudSyncPreferences,
  CloudSyncStatePayload,
  SavedRosterPreset,
} from "../shared/types";

/** Lineup history records the sync server keeps. */
export const MAX_CLOUD_HISTORY = 120;

/** What this device and the cloud agreed on after the last sync. */
export interface CloudSyncBase {
  workerUrl: string;
  username: string;
  tags: Record<string, CardTag>;
  savedRosters: SavedRosterPreset[];
  preferences: CloudSyncPreferences;
}

export interface CloudSyncParts {
  tags: Record<string, CardTag>;
  savedRosters: SavedRosterPreset[];
  preferences: CloudSyncPreferences;
}

/** Compares content, not key order: chrome.storage and the server can hand keys back sorted. */
function same(a: unknown, b: unknown): boolean {
  const stable = (value: unknown) =>
    JSON.stringify(value, (_key, v: unknown) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)))
        : v,
    );
  return stable(a) === stable(b);
}

/**
 * Per entry: what changed here since the last sync wins, everything else follows the cloud, so a
 * removal on either side stays removed. Without a last sync nothing is removed.
 */
export function mergeThreeWay<T>(
  base: Record<string, T> | null,
  local: Record<string, T>,
  remote: Record<string, T>,
): Record<string, T> {
  const out: Record<string, T> = {};
  for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const value = base
      ? same(local[key], base[key])
        ? remote[key]
        : local[key]
      : (local[key] ?? remote[key]);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

function byId(rosters: SavedRosterPreset[]): Record<string, SavedRosterPreset> {
  return Object.fromEntries(rosters.filter((r) => r?.id).map((r) => [r.id, r]));
}

/**
 * Merges the cloud copy into this device before anything is uploaded.
 * `isSignIn`: on the first sync of a device the settings from the cloud win.
 */
export function mergeCloudState(
  base: CloudSyncBase | null,
  local: CloudSyncParts,
  remote: CloudSyncStatePayload,
  isSignIn: boolean,
): CloudSyncParts {
  const rosters = mergeThreeWay(
    base ? byId(base.savedRosters) : null,
    byId(local.savedRosters),
    byId(remote.savedRosters),
  );
  const localPrefs = local.preferences as Record<string, unknown>;
  const remotePrefs = remote.preferences as Record<string, unknown>;
  const preferences =
    !base && isSignIn
      ? mergeThreeWay(null, remotePrefs, localPrefs)
      : mergeThreeWay((base?.preferences as Record<string, unknown> | undefined) ?? null, localPrefs, remotePrefs);
  const tags = mergeThreeWay(base?.tags ?? null, local.tags, remote.tags);
  // Saving would cut the list, and the next upload would delete the rest from the other PC too.
  if (Object.keys(tags).length > MAX_TAGS_PER_USER) {
    throw new Error(
      `This device and the cloud have more than ${MAX_TAGS_PER_USER} card tags together. Remove some and sync again.`,
    );
  }
  return {
    tags,
    savedRosters: Object.values(rosters)
      .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))
      .slice(0, MAX_SAVED_ROSTERS),
    preferences: preferences as CloudSyncPreferences,
  };
}

/** True when the cloud already holds exactly this, so no upload is needed. */
export function isSameCloudState(
  mine: CloudSyncParts & Pick<CloudSyncStatePayload, "proProgressHistory">,
  remote: CloudSyncStatePayload,
): boolean {
  return (
    same(mine.tags, remote.tags) &&
    same(mine.preferences, remote.preferences) &&
    same(mine.savedRosters, remote.savedRosters) &&
    same(mine.proProgressHistory.slice(0, MAX_CLOUD_HISTORY), remote.proProgressHistory)
  );
}
