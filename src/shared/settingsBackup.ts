import {
  MAX_SAVED_ROSTERS,
  normalizeSavedRosters,
  sanitizeCardTagsMap,
} from "../calculators/cardTagsMath";
import { APP_THEMES, RARITIES } from "./constants";
import type { ProjectionSource, UserSettings, WatchlistEntry } from "./types";

export const BACKUP_SCHEMA = "sorare-essentials-backup-v1";
export const NOT_A_BACKUP_MESSAGE = "This is not an Essentials backup file.";

const PROJECTION_SOURCES: readonly ProjectionSource[] = [
  "pjampjam_ref",
  "blended_smart",
  "sorare_projected",
  "sorare_l10",
  "sorare_l5",
  "custom_csv",
];
const BOOLEAN_KEYS = [
  "inSeasonOnly",
  "craftReadyOnly",
  "autoOpenOnCraft",
  "autoOpenOnSorare",
  "autoShowInPageWizards",
  "showEssenceMilestones",
  "trackDailyTasks",
  "showCardOverlays",
  "alertsEnabled",
  "cutoffReminderEnabled",
] as const;
const NUMBER_KEYS = ["craftThreshold", "autoPriceTopN", "cutoffReminderMinutesBefore"] as const;
/** Checked again by mergeUserSettingsPatch or only used as they are. */
const PLAIN_KEYS = [
  "theme",
  "density",
  "currency",
  "selectedRarity",
  "projectionSource",
  "customProjectionsRaw",
  "milestoneRulesByRarity",
  "starDisplayMode",
  "launcherPosition",
  "alertPreferences",
  "watchlist",
  "cardTags",
  "savedRosters",
] as const;

/** Everything the user set up by hand. The API key, username and cloud sign-in stay out on purpose. */
export function buildSettingsBackup(settings: UserSettings, exportedAt: string): Record<string, unknown> {
  const out: Record<string, unknown> = { schema: BACKUP_SCHEMA, exportedAt };
  for (const key of [...PLAIN_KEYS, ...BOOLEAN_KEYS, ...NUMBER_KEYS]) out[key] = settings[key];
  return out;
}

export interface ParsedBackup {
  patch: Partial<UserSettings>;
  tagCount: number;
  lineupCount: number;
}

function isWatchlistEntry(item: unknown): item is WatchlistEntry {
  const e = item as WatchlistEntry | null;
  return (
    Boolean(e) &&
    typeof e?.id === "string" &&
    typeof e.kind === "string" &&
    typeof e.label === "string" &&
    RARITIES.includes(e.rarity) &&
    Number.isFinite(e.maxPriceCents)
  );
}

/**
 * Reads a backup file. Settings replace the current ones; tags, saved lineups and watchlist rules
 * are added to what is already there, so a restore never deletes any of them.
 * Returns null when the text is not one of our backups.
 */
export function parseSettingsBackup(text: string, current: UserSettings): ParsedBackup | null {
  let raw: (Partial<UserSettings> & { schema?: string }) | null;
  try {
    raw = JSON.parse(text) as typeof raw;
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || raw.schema !== BACKUP_SCHEMA) return null;

  const patch: Partial<UserSettings> = {};
  if (APP_THEMES.some((t) => t.id === raw.theme)) patch.theme = raw.theme;
  if (raw.density === "compact" || raw.density === "cozy") patch.density = raw.density;
  if (raw.currency === "USD" || raw.currency === "EUR") patch.currency = raw.currency;
  if (raw.selectedRarity && RARITIES.includes(raw.selectedRarity)) patch.selectedRarity = raw.selectedRarity;
  if (raw.projectionSource && PROJECTION_SOURCES.includes(raw.projectionSource)) {
    patch.projectionSource = raw.projectionSource;
  }
  if (typeof raw.customProjectionsRaw === "string") patch.customProjectionsRaw = raw.customProjectionsRaw;
  if (typeof raw.starDisplayMode === "string") patch.starDisplayMode = raw.starDisplayMode;
  if (typeof raw.launcherPosition === "string") patch.launcherPosition = raw.launcherPosition;
  if (raw.milestoneRulesByRarity && typeof raw.milestoneRulesByRarity === "object") {
    patch.milestoneRulesByRarity = raw.milestoneRulesByRarity;
  }
  if (raw.alertPreferences && typeof raw.alertPreferences === "object") {
    patch.alertPreferences = raw.alertPreferences;
  }
  for (const key of BOOLEAN_KEYS) {
    const value = raw[key];
    if (typeof value === "boolean") patch[key] = value;
  }
  for (const key of NUMBER_KEYS) {
    const value = raw[key];
    if (typeof value === "number" && Number.isFinite(value)) patch[key] = value;
  }

  if (Array.isArray(raw.watchlist)) {
    const rules = raw.watchlist.filter(isWatchlistEntry);
    const ids = new Set(rules.map((r) => r.id));
    patch.watchlist = [...(current.watchlist ?? []).filter((r) => !ids.has(r.id)), ...rules];
  }

  const tags = sanitizeCardTagsMap(raw.cardTags);
  if (Object.keys(tags).length > 0) {
    patch.cardTags = sanitizeCardTagsMap({ ...current.cardTags, ...tags });
  }
  const lineups = normalizeSavedRosters(raw.savedRosters);
  if (lineups.length > 0) {
    const mine = current.savedRosters ?? [];
    const mineIds = new Set(mine.map((r) => r.id));
    patch.savedRosters = [...mine, ...lineups.filter((r) => !mineIds.has(r.id))].slice(0, MAX_SAVED_ROSTERS);
  }

  // Counts what really comes back: caps can leave some out.
  return {
    patch,
    tagCount: Object.keys(tags).filter((slug) => patch.cardTags?.[slug] === tags[slug]).length,
    lineupCount: lineups.filter((r) => patch.savedRosters?.some((s) => s.id === r.id)).length,
  };
}
