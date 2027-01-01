import { setPagesChanged } from "../shared/setBoard";
import type { SetShopData } from "../calculators/packChoiceMath";
import type { SetCollectionsData } from "../calculators/setCollectionsMath";
import type { SetEndData } from "../calculators/setEndMath";
import type { NbaFinalsRecord } from "../calculators/wrappedMath";
import type {
  BackgroundRequest,
  BackgroundResponse,
  AdventCalendarStatus,
  BargainMode,
  DailyPickerPool,
  GameProjections,
  SetPlayCalls,
  SoloLive,
  SquadSnapshot,
  PickerMissionsByMode,
  ProProgressRecord,
  SetPackAdvisorData,
  SetShopStatus,
  TrackedAlertEvent,
  BargainsResult,
  CraftPoolResult,
  Currency,
  CurrentLineupEntry,
  PageLineupSnapshot,
  EssenceBalances,
  GalleryLiveStatus,
  GalleryResult,
  GameDataSnapshot,
  LiveCollectQuestProgress,
  LiveCraftOverlayPayload,
  Rarity,
  BargainListing,
  CloudAuthChallenge,
  CloudAuthVerifyResult,
  CloudOAuthLoginResult,
  CloudSyncStatePayload,
  PlayerPricePoint,
  PortfolioPnlResult,
  PortfolioRarityScope,
  PortfolioSnapshot,
  RecentScoresByTeam,
  SeasonEligibility,
  ScanProgress,
  ScanResult,
  StorageUsageInfo,
  UpdateCheckState,
  UserSettings,
  WalletBalanceInfo,
  WatchlistAlert,
  WrappedActivityLedger,
} from "../shared/types";

export async function sendBackground<T>(
  request: BackgroundRequest,
): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as BackgroundResponse<T> | undefined;

  if (!response) {
    throw new Error("Background worker did not respond.");
  }
  if (!response.ok) {
    throw new Error(response.error);
  }
  return response.data;
}

export function getSettings(): Promise<UserSettings> {
  return sendBackground<UserSettings>({ type: "GET_SETTINGS" });
}

export function saveSettings(
  settings: Partial<UserSettings>,
): Promise<UserSettings> {
  return sendBackground<UserSettings>({ type: "SAVE_SETTINGS", settings });
}

export function getDetectedUsername(): Promise<string | null> {
  return sendBackground<string | null>({ type: "GET_DETECTED_USERNAME" });
}

export function scanCollections(
  username: string,
  rarity: Rarity,
  currency: Currency,
  inSeasonOnly: boolean,
  forceRefresh = false,
  cacheOnly = false,
): Promise<ScanResult | null> {
  return sendBackground<ScanResult | null>({
    type: "SCAN_COLLECTIONS",
    username,
    rarity,
    currency,
    inSeasonOnly,
    forceRefresh,
    cacheOnly,
  });
}

export function priceCollection(
  username: string,
  collectionSlug: string,
  rarity: Rarity,
  currency: Currency,
  inSeasonOnly: boolean,
): Promise<ScanResult | null> {
  return sendBackground<ScanResult | null>({
    type: "PRICE_COLLECTION",
    username,
    collectionSlug,
    rarity,
    currency,
    inSeasonOnly,
  });
}

export function priceTopCollections(
  username: string,
  collectionSlugs: string[],
  rarity: Rarity,
  currency: Currency,
  inSeasonOnly: boolean,
): Promise<ScanResult | null> {
  return sendBackground<ScanResult | null>({
    type: "PRICE_TOP_COLLECTIONS",
    username,
    collectionSlugs,
    rarity,
    currency,
    inSeasonOnly,
  });
}

export function fetchCraftPool(
  rarity: Rarity,
  currency: Currency,
  forceRefresh = false,
): Promise<CraftPoolResult> {
  return sendBackground<CraftPoolResult>({
    type: "FETCH_CRAFT_POOL",
    rarity,
    currency,
    forceRefresh,
  });
}

export function priceCraftCandidates(
  rarity: Rarity,
  currency: Currency,
  playerSlugs: string[],
): Promise<CraftPoolResult | null> {
  return sendBackground<CraftPoolResult | null>({
    type: "PRICE_CRAFT_CANDIDATES",
    rarity,
    currency,
    playerSlugs,
  });
}

export function scanLiveCraftState(): Promise<LiveCraftOverlayPayload> {
  return sendBackground<LiveCraftOverlayPayload>({
    type: "SCAN_LIVE_CRAFT_STATE",
  });
}

export function getSavedLiveCraftState(): Promise<LiveCraftOverlayPayload> {
  return sendBackground<LiveCraftOverlayPayload>({
    type: "GET_SAVED_LIVE_CRAFT_STATE",
  });
}

export function fetchGalleryForLineups(
  username: string,
  forceRefresh = false,
  cacheOnly = false,
  scope: "all" | "pro" | "set" = "all",
  automatic = false,
): Promise<GalleryResult | null> {
  return sendBackground<GalleryResult | null>({
    type: "FETCH_GALLERY_FOR_LINEUPS",
    username,
    forceRefresh,
    cacheOnly,
    scope,
    automatic,
  });
}

export function priceGalleryCards(
  username: string,
  rarity: Rarity,
  currency: Currency,
): Promise<GalleryResult> {
  return sendBackground<GalleryResult>({
    type: "PRICE_GALLERY_CARDS",
    username,
    rarity,
    currency,
  });
}

export function openDashboardTab(
  targetTab?: "collections" | "craft" | "lineups" | "bargains" | "gallery",
): Promise<boolean> {
  return sendBackground<boolean>({
    type: "OPEN_DASHBOARD_TAB",
    targetTab,
  });
}

export function fetchBargains(
  rarity: Rarity,
  mode: BargainMode,
  currency: Currency,
  forceRefresh = false,
  cacheOnly = false,
): Promise<BargainsResult | null> {
  return sendBackground<BargainsResult | null>({
    type: "FETCH_BARGAINS",
    rarity,
    mode,
    currency,
    forceRefresh,
    cacheOnly,
  });
}

export function applyLineupHighlight(
  playerNames: string[],
  formatLabel: string,
  projectedTotal: number,
  slots?: Array<{
    slotLabel: string;
    cardSlug: string;
    playerName: string;
    rarity: import("../shared/types").CardRarity;
    seasonYear: number;
    isCaptain: boolean;
    pictureUrl?: string | null;
    starCost?: number | null;
    projectedPts?: number | null;
    teamSlug?: string | null;
    cardEdition?: string | null;
    powerMultiplier?: number | null;
    skin?: string | null;
    variantName?: string | null;
  }>,
  options?: { targetUrl?: string; autoHighlightFirst?: boolean },
): Promise<boolean> {
  return sendBackground<boolean>({
    type: "APPLY_LINEUP_HIGHLIGHT",
    playerNames,
    formatLabel,
    projectedTotal,
    slots,
    targetUrl: options?.targetUrl,
    autoHighlightFirst: options?.autoHighlightFirst,
  });
}

export function cancelScan(): Promise<boolean> {
  return sendBackground<boolean>({ type: "CANCEL_SCAN" });
}

export function reloadExtension(): Promise<boolean> {
  return sendBackground<boolean>({ type: "RELOAD_EXTENSION" });
}

export function openInActiveTab(url: string): Promise<boolean> {
  try {
    const parsed = new URL(url);
    const isSorare =
      parsed.hostname === "sorare.com" || parsed.hostname.endsWith(".sorare.com");
    const isProjectGitHub =
      parsed.hostname === "github.com" &&
      parsed.pathname.toLowerCase().startsWith("/essentially-pjampjam/");
    if (parsed.protocol !== "https:" || (!isSorare && !isProjectGitHub)) {
      return Promise.reject(new Error("Blocked disallowed navigation target."));
    }
  } catch {
    return Promise.reject(new Error("Invalid navigation URL."));
  }
  return sendBackground<boolean>({ type: "OPEN_URL_IN_ACTIVE_TAB", url });
}

export function clearCache(): Promise<boolean> {
  return sendBackground<boolean>({ type: "CLEAR_CACHE" });
}

export function getStorageUsage(): Promise<StorageUsageInfo> {
  return sendBackground<StorageUsageInfo>({ type: "GET_STORAGE_USAGE" });
}

/** Live rules and reward line forecast; the background refreshes them and sends updates. */
export function getGameData(refresh = false): Promise<GameDataSnapshot> {
  return sendBackground<GameDataSnapshot>({ type: "GET_GAME_DATA", refresh });
}

export function resetLocalHistory(): Promise<boolean> {
  return sendBackground<boolean>({ type: "RESET_LOCAL_HISTORY" });
}

export function runWatchlistCheck(): Promise<WatchlistAlert[]> {
  return sendBackground<WatchlistAlert[]>({ type: "RUN_WATCHLIST_CHECK" });
}

export function clearWatchlistAlerts(): Promise<boolean> {
  return sendBackground<boolean>({ type: "CLEAR_WATCHLIST_ALERTS" });
}

/**
 * Keeps a persistent port to the MV3 background service worker while the Side Panel
 * is open and delivers progressive Stage 1, progress, and tab-switch events.
 */
export function connectProgressPort(
  onProgress: (progress: ScanProgress) => void,
  onPartialResult?: (result: ScanResult) => void,
  onSwitchTab?: (
    tab: "collections" | "craft" | "lineups" | "bargains" | "gallery",
    mode?: "pro" | "set",
    subTab?: "daily" | "packs" | "overview" | "upgrades",
  ) => void,
  onEssenceUpdated?: (
    balances: EssenceBalances,
    commonEssence?: number,
    deltasByRarity?: Partial<Record<Rarity | "set", number>>,
  ) => void,
  onWalletUpdated?: (wallet: WalletBalanceInfo) => void,
  onWatchlistAlerts?: (alerts: WatchlistAlert[]) => void,
  onLineupsUpdated?: (lineups: CurrentLineupEntry[]) => void,
  onPageLineups?: (snapshot: PageLineupSnapshot) => void,
  onCollectQuestsUpdated?: (progress: LiveCollectQuestProgress) => void,
  onOAuthExpired?: () => void,
  onLiveCraftUpdated?: (payload: LiveCraftOverlayPayload) => void,
  onAccountActivityDetected?: (event: {
    reason: "purchase" | "collect_progress" | "claim";
    ts: number;
  }) => void,
  onGalleryUpdated?: (payload: {
    gallery: GalleryResult;
    addedPlayerNames: string[];
    reason: "purchase" | "claim" | "craft";
  }) => void,
  onGameData?: (data: GameDataSnapshot | null) => void,
  onSettingsChanged?: (settings: Partial<UserSettings>) => void,
  onGalleryLive?: (event: { status?: GalleryLiveStatus; gallery?: GalleryResult; removedSlugs?: string[] }) => void,
): () => void {
  let activePort: chrome.runtime.Port | null = null;
  let disposed = false;
  let reconnectTimer: number | null = null;

  const listener = (msg: {
    type?: string;
    progress?: ScanProgress | LiveCollectQuestProgress;
    result?: ScanResult;
    payload?: LiveCraftOverlayPayload;
    tab?: "collections" | "craft" | "lineups" | "bargains" | "gallery";
    mode?: "pro" | "set";
    subTab?: "daily" | "packs" | "overview" | "upgrades";
    essenceByRarity?: EssenceBalances;
    commonEssence?: number;
    deltasByRarity?: Partial<Record<Rarity | "set", number>>;
    reason?: "purchase" | "collect_progress" | "claim";
    ts?: number;
    walletBalance?: WalletBalanceInfo;
    alerts?: WatchlistAlert[];
    lineups?: CurrentLineupEntry[];
    snapshot?: PageLineupSnapshot;
    gallery?: GalleryResult;
    addedPlayerNames?: string[];
    gameData?: GameDataSnapshot;
    settings?: Partial<UserSettings>;
    status?: GalleryLiveStatus;
    slugs?: string[];
  }) => {
    if (msg.type === "SCAN_PROGRESS" && msg.progress && "phase" in msg.progress) {
      onProgress(msg.progress);
    } else if (
      msg.type === "COLLECT_QUESTS_UPDATED" &&
      msg.progress &&
      "quests" in msg.progress &&
      onCollectQuestsUpdated
    ) {
      onCollectQuestsUpdated(msg.progress);
    } else if (
      msg.type === "SCAN_PARTIAL_RESULT" &&
      msg.result &&
      onPartialResult
    ) {
      onPartialResult(msg.result);
    } else if (msg.type === "SWITCH_TAB" && msg.tab && onSwitchTab) {
      onSwitchTab(msg.tab, msg.mode, msg.subTab);
    } else if (
      msg.type === "ESSENCE_UPDATED" &&
      msg.essenceByRarity &&
      onEssenceUpdated
    ) {
      onEssenceUpdated(msg.essenceByRarity, msg.commonEssence, msg.deltasByRarity);
    } else if (
      msg.type === "ACCOUNT_ACTIVITY_DETECTED" &&
      msg.reason &&
      onAccountActivityDetected
    ) {
      onAccountActivityDetected({ reason: msg.reason, ts: msg.ts ?? Date.now() });
    } else if (
      msg.type === "WALLET_UPDATED" &&
      msg.walletBalance &&
      onWalletUpdated
    ) {
      onWalletUpdated(msg.walletBalance);
    } else if (
      msg.type === "WATCHLIST_ALERTS_UPDATED" &&
      Array.isArray(msg.alerts) &&
      onWatchlistAlerts
    ) {
      onWatchlistAlerts(msg.alerts);
    } else if (
      msg.type === "DETECTED_LINEUPS_UPDATED" &&
      Array.isArray(msg.lineups) &&
      onLineupsUpdated
    ) {
      onLineupsUpdated(msg.lineups);
    } else if (msg.type === "PAGE_LINEUPS_UPDATED" && msg.snapshot && onPageLineups) {
      onPageLineups(msg.snapshot);
    } else if (msg.type === "OAUTH_SESSION_EXPIRED" && onOAuthExpired) {
      onOAuthExpired();
    } else if (
      msg.type === "LIVE_CRAFT_STATE_UPDATED" &&
      msg.payload &&
      onLiveCraftUpdated
    ) {
      onLiveCraftUpdated(msg.payload);
    } else if (msg.type === "GAME_DATA_UPDATED" && msg.gameData && onGameData) {
      onGameData(msg.gameData);
    } else if (msg.type === "SETTINGS_CHANGED" && msg.settings && onSettingsChanged) {
      onSettingsChanged(msg.settings);
    } else if (msg.type === "GAME_DATA_CHECKED" && onGameData) {
      onGameData(null);
    } else if (msg.type === "GALLERY_LIVE_STATUS" && msg.status) {
      onGalleryLive?.({ status: msg.status });
    } else if (msg.type === "GALLERY_REFRESHED" && msg.gallery) {
      onGalleryLive?.({ gallery: msg.gallery });
    } else if (msg.type === "GALLERY_CARDS_REMOVED" && Array.isArray(msg.slugs)) {
      onGalleryLive?.({ removedSlugs: msg.slugs });
    } else if (msg.type === "GALLERY_UPDATED" && msg.gallery && onGalleryUpdated) {
      onGalleryUpdated({
        gallery: msg.gallery,
        addedPlayerNames: Array.isArray(msg.addedPlayerNames) ? msg.addedPlayerNames : [],
        reason: msg.reason === "claim" ? "claim" : "purchase",
      });
    }
  };

  const connect = () => {
    if (disposed) return;
    try {
      const port = chrome.runtime.connect({ name: "jamassist-sidepanel" });
      activePort = port;
      port.onMessage.addListener(listener);
      port.onDisconnect.addListener(() => {
        port.onMessage.removeListener(listener);
        activePort = null;
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 1000);
        }
      });
    } catch {
      if (!disposed) {
        reconnectTimer = window.setTimeout(connect, 1500);
      }
    }
  };

  connect();
  return () => {
    disposed = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
    }
    if (activePort) {
      activePort.onMessage.removeListener(listener);
      activePort.disconnect();
      activePort = null;
    }
  };
}

export function runAlertCheck(): Promise<TrackedAlertEvent[]> {
  return sendBackground<TrackedAlertEvent[]>({ type: "RUN_ALERT_CHECK" });
}

export function sendTestAlertNotification(): Promise<boolean> {
  return sendBackground<boolean>({ type: "SEND_TEST_ALERT_NOTIFICATION" });
}

export function getAlertFeed(): Promise<TrackedAlertEvent[]> {
  return sendBackground<TrackedAlertEvent[]>({ type: "GET_ALERT_FEED" });
}

export function getSetPackAdvisor(withOdds = false): Promise<SetPackAdvisorData> {
  return sendBackground<SetPackAdvisorData>({ type: "GET_SET_PACK_ADVISOR", withOdds });
}

export function getSetShop(refresh = false): Promise<SetShopData> {
  return sendBackground<SetShopData>({ type: "GET_SET_SHOP", full: true, refresh });
}

export function getSetCollections(
  username: string,
  options: { refresh?: boolean; missing?: "cached" | "nearest" | "all" } = {},
): Promise<SetCollectionsData> {
  return sendBackground<SetCollectionsData>({ type: "GET_SET_COLLECTIONS", username, ...options });
}

/** Null outside the last week of a Set. */
export function getSetEnd(username: string, packs: string[]): Promise<SetEndData | null> {
  return sendBackground<SetEndData | null>({ type: "GET_SET_END", username, packs });
}

export function getActiveSet(): Promise<{ slug: string; endMs: number | null } | null> {
  return sendBackground<{ slug: string; endMs: number | null } | null>({ type: "GET_ACTIVE_SET" });
}

export function scanSetShopStatus(): Promise<SetShopStatus> {
  return sendBackground<SetShopStatus>({ type: "SCAN_SET_SHOP_STATUS" });
}

export function getSealDeals(rarity: Rarity): Promise<BargainListing[]> {
  return sendBackground<BargainListing[]>({ type: "GET_SEAL_DEALS", rarity });
}

export function getPickerMissions(): Promise<PickerMissionsByMode> {
  return sendBackground<PickerMissionsByMode>({ type: "GET_PICKER_MISSIONS" });
}

export function scanPickerMissions(): Promise<PickerMissionsByMode> {
  return sendBackground<PickerMissionsByMode>({ type: "SCAN_PICKER_MISSIONS" });
}

export function getProProgressHistory(): Promise<ProProgressRecord[]> {
  return sendBackground<ProProgressRecord[]>({ type: "GET_PRO_PROGRESS_HISTORY" });
}

export function getNbaFinalsResult(seasonEndYear: number): Promise<NbaFinalsRecord | null> {
  return sendBackground<NbaFinalsRecord | null>({ type: "GET_NBA_FINALS_RESULT", seasonEndYear });
}

/** Re-reads the manager's lineups from open sorare.com tabs (no network request). */
export function syncPageLineups(username?: string): Promise<PageLineupSnapshot | null> {
  return sendBackground<PageLineupSnapshot | null>({ type: "SYNC_PAGE_LINEUPS", username });
}

export function scanSquadActivity(): Promise<SquadSnapshot> {
  return sendBackground<SquadSnapshot>({ type: "SCAN_SQUAD_ACTIVITY" });
}

export function getSquadSnapshot(): Promise<SquadSnapshot | null> {
  return sendBackground<SquadSnapshot | null>({ type: "GET_SQUAD_SNAPSHOT" });
}

/** Play-or-skip advice for Set Solo and Squad; null until the Set cards were loaded once. */
export function getSetPlayCalls(timing: string): Promise<SetPlayCalls | null> {
  return sendBackground<SetPlayCalls | null>({ type: "GET_SET_PLAY_CALLS", timing });
}

export function getGameProjections(): Promise<GameProjections> {
  return sendBackground<GameProjections>({ type: "GET_GAME_PROJECTIONS" });
}

/** Calls back when a Sorare Set page showed something new (step, lives, teams, squad). Returns the stop function. */
export function onSetPagesChanged(callback: () => void): () => void {
  const events = typeof chrome !== "undefined" ? chrome.storage?.onChanged : undefined;
  if (!events) return () => {};
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === "local" && setPagesChanged(changes)) callback();
  };
  events.addListener(listener);
  return () => events.removeListener(listener);
}

export function getSoloLive(): Promise<SoloLive | null> {
  return sendBackground<SoloLive | null>({ type: "GET_SOLO_LIVE" });
}

/** `withRosters: false` answers right after the games and stats, without the 30 roster requests. */
export function getDailyPickerPool(refresh = false, withRosters = true): Promise<DailyPickerPool> {
  return sendBackground<DailyPickerPool>({ type: "GET_DAILY_PICKER_POOL", refresh, withRosters });
}

export function getRecentScores(teamSlugs: string[]): Promise<RecentScoresByTeam> {
  return sendBackground<RecentScoresByTeam>({ type: "GET_RECENT_SCORES", teamSlugs });
}

export function getUpdateStatus(force = false): Promise<UpdateCheckState> {
  return sendBackground<UpdateCheckState>({ type: "GET_UPDATE_STATUS", force });
}

export function dismissUpdate(version: string): Promise<boolean> {
  return sendBackground<boolean>({ type: "DISMISS_UPDATE", version });
}

export function getPortfolioSnapshots(username: string): Promise<PortfolioSnapshot[]> {
  return sendBackground<PortfolioSnapshot[]>({ type: "GET_PORTFOLIO_SNAPSHOTS", username });
}

export function fetchPortfolioPnl(
  username: string,
  rarity: PortfolioRarityScope,
  currency: Currency,
  forceRefresh = false,
  options?: {
    cacheOnly?: boolean;
    priceAllFloors?: boolean;
  },
): Promise<PortfolioPnlResult> {
  return sendBackground<PortfolioPnlResult>({
    type: "FETCH_PORTFOLIO_PNL",
    username,
    rarity,
    currency,
    forceRefresh,
    ...(options?.cacheOnly !== undefined ? { cacheOnly: options.cacheOnly } : {}),
    ...(options?.priceAllFloors !== undefined ? { priceAllFloors: options.priceAllFloors } : {}),
  });
}

export function fetchPlayerPriceHistory(
  playerSlug: string,
  rarity: Rarity,
  currency: Currency,
  seasonEligibility: SeasonEligibility,
): Promise<PlayerPricePoint[]> {
  return sendBackground<PlayerPricePoint[]>({
    type: "FETCH_PLAYER_PRICE_HISTORY",
    playerSlug,
    rarity,
    currency,
    seasonEligibility,
  });
}

export function startCloudAuth(
  username: string,
  workerUrl: string,
): Promise<CloudAuthChallenge> {
  return sendBackground<CloudAuthChallenge>({
    type: "CLOUD_START_AUTH",
    username,
    workerUrl,
  });
}

export function verifyCloudAuth(
  username: string,
  challengeCode: string,
  workerUrl: string,
): Promise<CloudAuthVerifyResult> {
  return sendBackground<CloudAuthVerifyResult>({
    type: "CLOUD_VERIFY_AUTH",
    username,
    challengeCode,
    workerUrl,
  });
}

/** Deletes all data stored on the sync server and signs out. */
export function cloudDeleteAccount(): Promise<boolean> {
  return sendBackground<boolean>({ type: "CLOUD_DELETE_ACCOUNT" });
}

export function cloudLogout(): Promise<boolean> {
  return sendBackground<boolean>({ type: "CLOUD_LOGOUT" });
}

export function cloudOAuthLogin(workerUrl?: string): Promise<CloudOAuthLoginResult> {
  return sendBackground<CloudOAuthLoginResult>({
    type: "CLOUD_OAUTH_LOGIN",
    workerUrl,
  });
}

export function cloudSyncNow(workerUrl?: string): Promise<CloudSyncStatePayload> {
  return sendBackground<CloudSyncStatePayload>({
    type: "CLOUD_SYNC_NOW",
    workerUrl,
  });
}

export function getScrapEssenceCache(): Promise<Record<string, number>> {
  return sendBackground<Record<string, number>>({ type: "GET_SCRAP_ESSENCE_CACHE" });
}

export function startSetScrapHelper(payload: {
  targets: import("../shared/types").ScrapTargetPlayer[];
  totalCards: number;
  totalEssence: number;
  hasEstimates: boolean;
  targetUrl: string;
}): Promise<boolean> {
  return sendBackground<boolean>({
    type: "START_SET_SCRAP_HELPER",
    ...payload,
  });
}

export function getWrappedActivityLedger(username?: string): Promise<WrappedActivityLedger> {
  return sendBackground<WrappedActivityLedger>({
    type: "GET_WRAPPED_ACTIVITY_LEDGER",
    ...(username ? { username } : {}),
  });
}

export function syncWrappedActivity(
  username: string,
  currency: Currency,
  forceRefresh = false,
): Promise<WrappedActivityLedger> {
  return sendBackground<WrappedActivityLedger>({
    type: "SYNC_WRAPPED_ACTIVITY",
    username,
    currency,
    forceRefresh,
  });
}

export function syncAccountStateFromTabs(): Promise<{
  synced: boolean;
  cooldownsUpdated: number;
}> {
  return sendBackground<{ synced: boolean; cooldownsUpdated: number }>({
    type: "SYNC_ACCOUNT_STATE_FROM_TABS",
  });
}

export function getAdventStatus(): Promise<AdventCalendarStatus | null> {
  return sendBackground<AdventCalendarStatus | null>({
    type: "GET_ADVENT_STATUS",
  });
}
