import { sanitizeCardTagsMap } from "../calculators/cardTagsMath";
import { MAX_ESSENCE_BALANCE } from "./constants";
import type {
  CardTag,
  LauncherPosition,
  SavedRosterPreset,
  StarDisplayMode,
  UserSettings,
} from "./types";

const VALID_STAR_DISPLAY_MODES = new Set<StarDisplayMode>([
  "vertical",
  "constellation",
  "number_star",
  "both",
  "number_only",
]);
const VALID_LAUNCHER_POSITIONS = new Set<LauncherPosition>([
  "bottom_left",
  "bottom_center",
  "bottom_right",
  "top_center",
  "middle_left",
  "middle_right",
  "top_bar",
]);

function sanitizeCardTags(raw: unknown): Record<string, CardTag> {
  return sanitizeCardTagsMap(raw);
}

function sanitizeSavedRosters(raw: unknown): SavedRosterPreset[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is SavedRosterPreset =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as SavedRosterPreset).id === "string" &&
      typeof (item as SavedRosterPreset).name === "string" &&
      Array.isArray((item as SavedRosterPreset).cardSlugs),
  );
}

/**
 * Merges a partial `UserSettings` patch onto the current persisted settings cleanly,
 * ensuring every user-facing field (including tags, saved rosters, energy balance,
 * update dismissal, and Cloud Sync settings) is preserved and validated.
 */
export function mergeUserSettingsPatch(
  current: UserSettings,
  patch: Partial<UserSettings>,
  nextApiKey: string,
): { next: UserSettings; workerUrlChanged: boolean } {
  const nextWorkerUrl =
    typeof patch.cloudSyncWorkerUrl === "string"
      ? patch.cloudSyncWorkerUrl.trim()
      : current.cloudSyncWorkerUrl;
  const workerUrlChanged =
    typeof patch.cloudSyncWorkerUrl === "string" &&
    nextWorkerUrl !== (current.cloudSyncWorkerUrl ?? "").trim();

  const nextCloudUsername = workerUrlChanged
    ? ""
    : typeof patch.cloudSyncUsername === "string"
      ? patch.cloudSyncUsername.trim().toLowerCase()
      : current.cloudSyncUsername;

  const nextCloudUserId = workerUrlChanged
    ? ""
    : typeof patch.cloudSyncUserId === "string"
      ? patch.cloudSyncUserId.trim()
      : current.cloudSyncUserId;

  const nextCloudLastSynced = workerUrlChanged
    ? ""
    : typeof patch.cloudLastSyncedAtIso === "string"
      ? patch.cloudLastSyncedAtIso.trim()
      : current.cloudLastSyncedAtIso;

  const nextEnergyBalance =
    patch.energyBalance === null
      ? null
      : typeof patch.energyBalance === "number" && Number.isFinite(patch.energyBalance)
        ? Math.max(0, Math.min(250000, Math.floor(patch.energyBalance)))
        : current.energyBalance;

  const next: UserSettings = {
    ...current,
    username:
      typeof patch.username === "string"
        ? patch.username.trim().toLowerCase()
        : current.username,
    usernameLockedByUser:
      typeof patch.usernameLockedByUser === "boolean"
        ? patch.usernameLockedByUser
        : current.usernameLockedByUser,
    apiKeyPromptDismissed:
      typeof patch.apiKeyPromptDismissed === "boolean"
        ? patch.apiKeyPromptDismissed
        : current.apiKeyPromptDismissed,
    theme: patch.theme ?? current.theme,
    currency:
      patch.currency === "USD" || patch.currency === "EUR"
        ? patch.currency
        : current.currency,
    selectedRarity: patch.selectedRarity ?? current.selectedRarity,
    craftThreshold:
      typeof patch.craftThreshold === "number" && Number.isFinite(patch.craftThreshold)
        ? Math.max(100, patch.craftThreshold)
        : current.craftThreshold,
    inSeasonOnly:
      typeof patch.inSeasonOnly === "boolean"
        ? patch.inSeasonOnly
        : current.inSeasonOnly,
    craftReadyOnly:
      typeof patch.craftReadyOnly === "boolean"
        ? patch.craftReadyOnly
        : current.craftReadyOnly,
    autoOpenOnCraft:
      typeof patch.autoOpenOnCraft === "boolean"
        ? patch.autoOpenOnCraft
        : current.autoOpenOnCraft,
    autoOpenOnSorare:
      typeof patch.autoOpenOnSorare === "boolean"
        ? patch.autoOpenOnSorare
        : current.autoOpenOnSorare,
    autoPriceTopN:
      typeof patch.autoPriceTopN === "number" && Number.isFinite(patch.autoPriceTopN)
        ? Math.max(0, Math.min(10, patch.autoPriceTopN))
        : current.autoPriceTopN,
    projectionSource: patch.projectionSource ?? current.projectionSource,
    customProjectionsRaw:
      typeof patch.customProjectionsRaw === "string"
        ? patch.customProjectionsRaw
        : current.customProjectionsRaw,
    autoShowInPageWizards:
      typeof patch.autoShowInPageWizards === "boolean"
        ? patch.autoShowInPageWizards
        : current.autoShowInPageWizards ?? true,
    showEssenceMilestones:
      typeof patch.showEssenceMilestones === "boolean"
        ? patch.showEssenceMilestones
        : current.showEssenceMilestones ?? false,
    trackDailyTasks:
      typeof patch.trackDailyTasks === "boolean"
        ? patch.trackDailyTasks
        : current.trackDailyTasks ?? true,
    density: patch.density ?? current.density ?? "cozy",
    watchlist: Array.isArray(patch.watchlist)
      ? patch.watchlist
      : (current.watchlist ?? []),
    watchlistAlerts: Array.isArray(patch.watchlistAlerts)
      ? patch.watchlistAlerts
      : (current.watchlistAlerts ?? []),
    walletBalance: patch.walletBalance
      ? {
          cashAmount:
            patch.walletBalance.cashAmount ??
            current.walletBalance?.cashAmount ??
            null,
          cashSymbol:
            patch.walletBalance.cashSymbol ??
            current.walletBalance?.cashSymbol ??
            "€",
          ethAmount:
            patch.walletBalance.ethAmount ??
            current.walletBalance?.ethAmount ??
            null,
          cluesCount:
            patch.walletBalance.cluesCount ??
            current.walletBalance?.cluesCount ??
            null,
          energyAmount:
            patch.walletBalance.energyAmount ??
            current.walletBalance?.energyAmount ??
            null,
          // An explicit null clears the Gems the user typed in.
          gemsAmount:
            patch.walletBalance.gemsAmount !== undefined
              ? patch.walletBalance.gemsAmount
              : (current.walletBalance?.gemsAmount ?? null),
          marketCredits: patch.walletBalance.marketCredits ?? current.walletBalance?.marketCredits,
          xpReserveByRarity:
            patch.walletBalance.xpReserveByRarity ?? current.walletBalance?.xpReserveByRarity,
          updatedAt:
            patch.walletBalance.updatedAt ??
            current.walletBalance?.updatedAt ??
            Date.now(),
        }
      : current.walletBalance,
    sorareApiKey: nextApiKey,
    essenceByRarity: {
      ...current.essenceByRarity,
      ...(patch.essenceByRarity ?? {}),
    },
    commonEssence:
      typeof patch.commonEssence === "number" && Number.isFinite(patch.commonEssence)
        ? Math.max(0, Math.min(MAX_ESSENCE_BALANCE, Math.floor(patch.commonEssence)))
        : current.commonEssence,
    milestoneRulesByRarity: {
      ...current.milestoneRulesByRarity,
      ...(patch.milestoneRulesByRarity ?? {}),
    },
    alertsEnabled:
      typeof patch.alertsEnabled === "boolean" ? patch.alertsEnabled : current.alertsEnabled,
    cutoffReminderEnabled:
      typeof patch.cutoffReminderEnabled === "boolean"
        ? patch.cutoffReminderEnabled
        : current.cutoffReminderEnabled,
    cutoffReminderMinutesBefore:
      typeof patch.cutoffReminderMinutesBefore === "number" &&
      Number.isFinite(patch.cutoffReminderMinutesBefore)
        ? Math.max(5, Math.min(240, patch.cutoffReminderMinutesBefore))
        : current.cutoffReminderMinutesBefore,
    alertPreferences: patch.alertPreferences
      ? { ...(current.alertPreferences ?? {}), ...patch.alertPreferences }
      : current.alertPreferences,
    cardTags:
      patch.cardTags !== undefined
        ? sanitizeCardTags(patch.cardTags)
        : current.cardTags,
    savedRosters:
      patch.savedRosters !== undefined
        ? sanitizeSavedRosters(patch.savedRosters)
        : current.savedRosters,
    cloudSyncWorkerUrl: nextWorkerUrl,
    cloudSyncUsername: nextCloudUsername,
    cloudSyncUserId: nextCloudUserId,
    cloudLastSyncedAtIso: nextCloudLastSynced,
    cloudSyncError: workerUrlChanged ? "" : (patch.cloudSyncError ?? current.cloudSyncError),
    dismissedUpdateVersion:
      typeof patch.dismissedUpdateVersion === "string"
        ? patch.dismissedUpdateVersion.trim()
        : current.dismissedUpdateVersion,
    energyBalance: nextEnergyBalance,
    starDisplayMode:
      patch.starDisplayMode && VALID_STAR_DISPLAY_MODES.has(patch.starDisplayMode)
        ? patch.starDisplayMode
        : current.starDisplayMode ?? "vertical",
    launcherPosition:
      patch.launcherPosition && VALID_LAUNCHER_POSITIONS.has(patch.launcherPosition)
        ? patch.launcherPosition
        : current.launcherPosition ?? "bottom_left",
    showCardOverlays:
      typeof patch.showCardOverlays === "boolean"
        ? patch.showCardOverlays
        : current.showCardOverlays ?? true,
  };

  return { next, workerUrlChanged };
}
