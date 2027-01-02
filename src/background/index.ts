import { IS_WEB } from "../shared/platform";
import { webLoginEnded, webUser } from "../shared/webSession";
import { buildMarketPriceKey } from "../calculators/collectionEssenceMath";
import { doesListingMatchWatchRule } from "../calculators/alertTrackerMath";
import { enrichBargainListingsWithHealth } from "../calculators/bargainHunterMath";
import { isValidCardTagSlug, sanitizeCardTagsMap, setCardTagInMap } from "../calculators/cardTagsMath";
import { annotateSeasonActivity, evaluateStarTierShift, isInactiveThisSeason } from "../calculators/lineupOptimizerMath";
import {
  convertCardPriceCents,
  convertCurrencyCents,
  getLiveFloorCents,
  needsOwnershipCheck,
} from "../calculators/portfolioMath";
import { projectionFromDay, selectOpenGameWeek } from "../calculators/countdownMath";
import { selectDailySlate } from "../calculators/dailySlateMath";
import { loadGameData, raritiesToTrack, refreshGameData } from "./gameRulesStore";
import { combineProHistories, mergeProProgressHistory } from "../calculators/proProgressMath";
import {
  ALERT_TRACKER_ALARM_NAME,
  CUTOFF_REMINDER_ALARM_NAME,
  getAlertFeed,
  runAlertTracker,
  saveAlertSnapshot,
  saveWatchlistMatches,
  sendTestAlertNotification,
  syncAlertTrackerAlarm,
  takeNotificationTarget,
  wantsFreshInjuries,
} from "./alertTracker";
import {
  AUTO_PRICE_TOP_N,
  CACHE_TTL_MS,
  COOLDOWN_429_MS,
  DEFAULT_CLOUD_SYNC_WORKER_URL,
  DEFAULT_SETTINGS,
  FAST_MODE_REQUESTS_PER_MINUTE,
  FAST_MODE_SPACING_MS,
  getActiveNbaSeasonYear,
  LEGACY_TEAM_PRESET_RULE_IDS,
  MAX_ESSENCE_BALANCE,
  MAX_REQUESTS_PER_MINUTE,
  MIN_REQUEST_SPACING_MS,
  OAUTH_MODE_REQUESTS_PER_MINUTE,
  OAUTH_MODE_SPACING_MS,
  RESERVED_USER_SLUGS,
  SORARE_NBA_CARD_URL,
} from "../shared/constants";
import { keepRealDomLineups, mergeApiAndDomLineups, upsertDomLineups } from "../shared/domLineupMerge";
import { mergeUserSettingsPatch } from "../shared/settingsMerge";
import {
  buildProPlayUrl,
  isAllowedSorareUrl as isVerifiedSorareNavUrl,
} from "../shared/routes";
import {
  evaluateLiveCraftBoard,
} from "../calculators/liveCraftMath";
import type {
  AccountCashFlowSummary,
  CardOwnershipRecord,
  AccountDealRecord,
  BackgroundRequest,
  BackgroundResponse,
  BargainListing,
  BargainMode,
  BargainsResult,
  CardTag,
  CloudSyncStatePayload,
  CollectionRaw,
  CraftPoolResult,
  Currency,
  CurrentLineupEntry,
  PageLineup,
  PageLineupSnapshot,
  DailyPickerPool,
  EssenceBalances,
  GalleryCard,
  GalleryPool,
  GalleryResult,
  LiveCollectQuestProgress,
  LiveCraftOverlayPayload,
  LiveCraftSnapshot,
  MissingSlot,
  PortfolioPnlResult,
  PortfolioRarityScope,
  QuestCardSummary,
  Rarity,
  ScanProgress,
  ScanResult,
  StorageUsageInfo,
  UserSettings,
  WalletBalanceInfo,
  WatchlistAlert,
  SetPackAdvisorData,
  ProProgressRecord,
  LeaderboardBenchmark,
  WrappedActivityLedger,
} from "../shared/types";
import { ensureAlarm } from "./alarms";
import { createSerialQueue } from "./serialQueue";
import { type CloudSyncBase, isSameCloudState, mergeCloudState } from "./cloudSyncMerge";
import { clearAllCache, getCached, invalidateCacheMatching, pruneExpiredCache, setCached } from "./cache";
import {
  fetchDailySlateGames,
  fetchExternalNbaContext,
  fetchInjuriesOnly,
  fetchNbaFinalsResult,
  fetchPlayerSeasonStats,
} from "./externalDataClient";
import {
  RateLimitedError,
  RateLimitQueue,
  ScanCancelledError,
} from "./rateLimitQueue";
import { loadSetCollections } from "./setCollections";
import { loadOwnedPack, readPagePacks } from "./ownedPack";
import { loadActiveSet, loadSetEnd, watchCollectPage } from "./setEnd";
import { loadSetShop } from "./setShop";
import { getTeamRosters, type TeamRosters } from "./teamRosters";
import { type ExchangeRates, getLiveEurToUsdRate, setExchangeRates, SorareClient } from "./sorareClient";
import { confirmScrap, createGalleryLive, expectScrap, notScrapped, rememberScrapped, withoutScrapped } from "./galleryLive";
import { getRecentScores, teamsWithRunningGame } from "./recentScores";
import { getGameProjections } from "./gameScores";
import { readSoloBoard } from "./soloBoard";
import { getSetPlayCalls, getSoloLive, saveSetCardPool, type ActiveSetsResponse } from "./setPlayCalls";
import { getSavedSquadSnapshot, scanSquadFromOpenTab } from "./squadScanner";
import {
  loadWrappedLedger,
  MAX_ACQUISITIONS,
  mergeWrappedPortfolioSync,
  recordEssenceBalancesToLedger,
  recordGalleryXpToLedger,
  recordScrapEventToLedger,
  recordSquadSnapshotToLedger,
} from "./wrappedHistoryStore";
import { decryptSecret, isEncryptedSecret, MASK_PREFIX, maskSecret, sealForStorage } from "./secretStore";
import { openPageLineupsAsEntries, setLineupsReadListener, syncLineupsFromOpenTabs, watchLineupPages } from "./lineupScanner";
import { getDiscoveredPacks, getSavedShopStatus, scanShopStatusFromOpenTab, syncPacksFromOpenTabs, syncShopStatusFromOpenTabs, syncShopStatusFromTab, watchShopPages } from "./shopScanner";
import { getSavedPickerMissions, scanPickerMissionsFromOpenTabs, syncAllMissionTabs, syncMissionTab, watchMissionPages } from "./missionScanner";
import { applySealedOverrides, saveBoostCooldownOverride, syncSealedStatesFromOpenTabs, watchSealedStates } from "./cardStateScanner";
import {
  getSavedAdventStatus,
  syncAccountStateFromOpenTabs,
  watchAccountStatePages,
} from "./accountStateScanner";
import {
  getSavedLiveCraftSnapshot,
  scanLiveCraftFromOpenTabs,
  scanLiveCraftFromTab,
} from "./craftScanner";
import {
  checkForExtensionUpdate,
  ensureUpdateCheckAlarm,
  UPDATE_CHECK_ALARM_NAME,
} from "./updateChecker";
import {
  getPortfolioSnapshots,
  PORTFOLIO_BASELINES_KEY,
  PORTFOLIO_SNAPSHOTS_KEY,
  recordGalleryPortfolioSnapshots,
} from "./portfolioStore";
import {
  clearCloudSession,
  deleteCloudAccount,
  extractSyncablePreferences,
  loadSorareOAuthAccessToken,
  loginWithSorareOAuth,
  type OAuthRefreshResult,
  pullCloudSyncState,
  pushCloudSyncState,
  refreshSorareOAuthAccessToken,
  saveSorareOAuthTokens,
  startCloudBioAuth,
  verifyCloudBioAuth,
} from "./cloudSyncClient";

const SETTINGS_KEY = "jamassist_settings_v2";
const LEGACY_SETTINGS_KEY = "jamassist_settings_v1";
const API_ACCESS_SLOT = "jamassist_api_key_v1";
const CONTENT_FLAGS_KEY = "jamassist_content_flags_v1";
const DETECTED_USER_KEY = "jamassist_detected_username_v2";
/** Up to 3.1.4-exp2 this could hold a badge name ("star") or another manager. Never shown again. */
const OLD_DETECTED_USER_KEY = "jamassist_detected_username";
const DETECTED_LINEUPS_KEY = "jamassist_detected_lineups_v1";
const PENDING_TAB_KEY = "jamassist_pending_tab";
const PENDING_LINEUP_HUD_KEY = "jamassist_pending_lineup_hud";
const PENDING_SCRAP_HUD_KEY = "jamassist_pending_scrap_hud";
const SCRAP_ESSENCE_CACHE_KEY = "jamassist_scrap_essence_cache_v1";
const COLLECT_QUEST_PROGRESS_KEY = "jamassist_collect_quest_progress_v1";
const QUEST_HIGHWATER_CARDS_KEY = "jamassist_quest_first_owner_history_v1";
const OVERLAY_LOOKUP_KEY = "jamassist_overlay_lookup_v1";
const WATCHLIST_ALARM_NAME = "jamassist-watchlist-sniper";
const COOLDOWN_KEY = "jamassist_cooldown_until";
/** Quest progress is left out: it remembers first-owner cards you sold, and no scan can rebuild that. */
const LOCAL_HISTORY_STORAGE_KEYS = [
  "wrapped_activity_ledger_v1",
  PORTFOLIO_SNAPSHOTS_KEY,
  PORTFOLIO_BASELINES_KEY,
  "pro_progress_history_v1",
  "page_lineups_v1",
];
const HISTORY_RESET_KEY = "jamassist_history_reset_at_v1";
const CLOUD_BASE_KEY = "jamassist_cloud_sync_base_v1";
const SLUG_REGEX = /^[a-z0-9_-]{2,40}$/i;

function isValidUsernameSlug(slug: string): boolean {
  const clean = slug.trim().toLowerCase();
  return Boolean(clean && SLUG_REGEX.test(clean) && !RESERVED_USER_SLUGS.has(clean));
}

const CONTENT_ALLOWED_TYPES = new Set<string>([
  "OPEN_SIDE_PANEL",
  "OPEN_DASHBOARD_TAB",
  "DETECTED_USERNAME_FROM_CONTENT",
  "SORARE_PAGE_CONTEXT",
  "SYNC_DAILIES_FROM_OPEN_TABS",
  "DETECTED_ESSENCE_FROM_CONTENT",
  "DETECTED_COLLECT_QUESTS_FROM_CONTENT",
  "DETECTED_WALLET_FROM_CONTENT",
  "DETECTED_LINEUPS_FROM_CONTENT",
  "SET_CARD_TAG_FROM_CONTENT",
  "DETECTED_BOOST_COOLDOWN_FROM_CONTENT",
  "DETECTED_SCRAP_ESSENCE_FROM_CONTENT",
  "RECORD_WRAPPED_SCRAP_EVENT",
  "SCRAP_PRESSED_ON_PAGE",
  "STAMP_SCRAP_GALLERY_CELLS",
  "STAMP_DRAWER_CARD_CELLS",
  "SYNC_ACCOUNT_STATE_FROM_TABS",
  "SORARE_PURCHASE_OR_CLAIM_DETECTED",
  "GET_LIVE_CRAFT_ANALYSIS",
  "GET_SET_PLAY_CALLS",
  "GET_SET_SHOP",
  "GET_PAGE_PACKS",
  "GET_OWNED_PACK",
  "SCAN_LIVE_CRAFT_STATE",
]);

function isAllowedSorareUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === "https:" &&
      (parsed.hostname === "sorare.com" || parsed.hostname.endsWith(".sorare.com"))
    );
  } catch {
    return false;
  }
}

/** True when both URLs point at the same origin + path (ignores query, hash, trailing slash). */
function isSameNavTarget(currentUrl: string | undefined, targetUrl: string): boolean {
  if (!currentUrl) return false;
  try {
    const a = new URL(currentUrl);
    const b = new URL(targetUrl);
    const trim = (p: string) => p.replace(/\/+$/, "").toLowerCase();
    return a.origin === b.origin && trim(a.pathname) === trim(b.pathname);
  } catch {
    return false;
  }
}

function isAllowedNavTargetUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  // Sorare targets must be https sorare.com AND never a known-404 route (/nba/arena, /nba/set).
  if (isAllowedSorareUrl(rawUrl)) return isVerifiedSorareNavUrl(rawUrl);
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "github.com" &&
      parsed.pathname.toLowerCase().startsWith("/essentially-pjampjam/")
    );
  } catch {
    return false;
  }
}

function isExtensionPageSender(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id) return false;
  const extOrigin = chrome.runtime.getURL("");
  return Boolean(sender.url && sender.url.startsWith(extOrigin));
}

const activePorts = new Set<chrome.runtime.Port>();
const activeScanAborts = new Map<string, AbortController>();

function startDomainScan(domain: string): AbortController {
  const prev = activeScanAborts.get(domain);
  if (prev) {
    prev.abort();
    queue.pruneAborted("Superseded by newer scan");
  }
  lastProgress = null;
  const controller = new AbortController();
  activeScanAborts.set(domain, controller);
  return controller;
}

function broadcastMessage(payload: Record<string, unknown>): void {
  for (const port of activePorts) {
    try {
      port.postMessage(payload);
    } catch {
      activePorts.delete(port);
    }
  }
}

let lastProgress: ScanProgress | null = null;

function broadcastProgress(progress: ScanProgress): void {
  lastProgress = progress;
  broadcastMessage({ type: "SCAN_PROGRESS", progress });
}

function broadcastPartialResult(result: ScanResult): void {
  broadcastMessage({ type: "SCAN_PARTIAL_RESULT", result });
}

const queue = new RateLimitQueue({
  maxPerMinute: MAX_REQUESTS_PER_MINUTE,
  concurrency: 1,
  minSpacingMs: MIN_REQUEST_SPACING_MS,
  // The website's server says when the minute of this manager is full, so waiting is normal there.
  maxRetries: IS_WEB ? 10 : 0,
  onWait: (waitMs, reason) => {
    const sec = Math.max(1, Math.ceil(waitMs / 1000));
    broadcastProgress({
      phase: "collections",
      // A pause is not a step: keep the bar where it is.
      completed: lastProgress?.completed ?? 0,
      total: lastProgress?.total ?? 0,
      message:
        reason === "cooldown"
          ? IS_WEB
            ? `Waiting for a free turn (${sec}s), it goes on by itself...`
            : `Sorare cooldown (${sec}s) - protecting your session...`
          : `Pacing requests (${sec}s) to stay under Sorare limits...`,
    });
  },
});

const sorareClient = new SorareClient(queue);
// Keep the Daily Play pickers in sync with Sorare whenever its missions page is opened.
watchMissionPages();
watchCollectPage();
// Cards sealed on sorare.com drop out of lineup suggestions right away (no refresh needed).
watchSealedStates();
watchShopPages();
watchLineupPages((snap) => {
  broadcastMessage({ type: "PAGE_LINEUPS_UPDATED", snapshot: snap });
});
setLineupsReadListener((lineups) => {
  void recordProProgress(pageLineupsForHistory(lineups), []);
});

const lastOwnedCardSlugsByUser = new Map<string, Set<string>>();
const lastOwnedCardCountByUser = new Map<string, { total: number; common: number | null }>();
let essenceFollowUpSyncTimer: ReturnType<typeof setTimeout> | null = null;

async function hasSorareNbaTab(): Promise<boolean> {
  const tabs = await chrome.tabs
    .query({ url: ["https://sorare.com/nba/*", "https://sorare.com/*/nba/*"] })
    .catch(() => []);
  return tabs.length > 0;
}

/** Loads the cards again by itself after a change on Sorare. Only while the panel and a Sorare tab are open. */
const galleryLive = createGalleryLive({
  username: async () => (await loadSettings()).username.trim().toLowerCase(),
  isOpen: async () => activePorts.size > 0 && (await hasSorareNbaTab()),
  busyMs: (username) =>
    Math.max(queue.getCooldownRemainingMs(), inFlightGalleryByKey.has(`${GALLERY_CACHE_PREFIX}:${username}`) ? 5000 : 0),
  whenQuiet: () => queue.whenQuiet(),
  load: async (username, scope) => {
    let gallery: GalleryResult | null;
    try {
      gallery = await fetchGalleryForLineups(username, true, false, scope, true);
    } catch (err) {
      if (err instanceof RateLimitedError && err.status === 429) await recordRateLimitCooldown(err.retryAfterMs);
      throw err;
    }
    if (!gallery) return;
    void recordGalleryXpToLedger(gallery.username, gallery.cards).catch(() => {});
    broadcastMessage({ type: "GALLERY_REFRESHED", gallery });
  },
  announce: (status) => broadcastMessage({ type: "GALLERY_LIVE_STATUS", status }),
});

/** Something on Sorare's page says the player's cards changed. Changes on another manager's page do not count. */
async function markGalleryChanged(...pools: GalleryPool[]): Promise<void> {
  const [{ username }, raw] = await Promise.all([loadSettings(), chrome.storage.local.get(DETECTED_USER_KEY)]);
  const signedIn = raw[DETECTED_USER_KEY];
  if (typeof signedIn === "string" && signedIn && signedIn.toLowerCase() !== username.trim().toLowerCase()) return;
  await galleryLive.markChanged(...pools);
}

/** Gems only go down when something is bought with them: Set packs. */
function markGemsSpent(before: WalletBalanceInfo, after: WalletBalanceInfo): void {
  if ((after.gemsAmount ?? 0) < (before.gemsAmount ?? 0)) void markGalleryChanged("set").catch(() => {});
}

/** All zero means the Pro balances were not read yet. */
const hasProEssence = (settings: UserSettings): boolean =>
  Object.values(settings.essenceByRarity).some((amount) => amount > 0);

/** Essence moves when cards are scrapped, crafted, or bought with it. The first reading is not a change. */
function markEssenceChange(changedPro: boolean, changedCommon: boolean): void {
  const pools: GalleryPool[] = [...(changedPro ? (["pro"] as const) : []), ...(changedCommon ? (["set"] as const) : [])];
  void markGalleryChanged(...pools).catch(() => {});
}

/** Takes scrapped cards out of the panel and the saved gallery, once Sorare paid the promised Essence. */
async function removeScrappedCards(setEssence: number | undefined): Promise<void> {
  const slugs = setEssence === undefined ? null : confirmScrap(setEssence);
  if (!slugs) return;
  await rememberScrapped(slugs);
  broadcastMessage({ type: "GALLERY_CARDS_REMOVED", slugs });
  const username = (await loadSettings()).username.trim().toLowerCase();
  const cacheKey = `${GALLERY_CACHE_PREFIX}:${username}`;
  const cached = await getCached<GalleryResult>(cacheKey).catch(() => null);
  if (!cached) return;
  const gone = new Set(slugs);
  const commonCards = (cached.value.commonCards ?? []).filter((c) => !gone.has(c.slug.toLowerCase()));
  // The rest of the list is not newer than before: keep its age.
  await setCached(cacheKey, { ...cached.value, commonCards }, Math.max(1, CACHE_TTL_MS - (Date.now() - cached.storedAt)));
  await syncOverlayLookup(cached.value.cards, commonCards, username);
  await saveSetCardPool({
    username,
    commonCards,
    injuriesByName: cached.value.injuriesByName,
    scheduleByTeam: cached.value.scheduleByTeam,
    projectionFromDay: projectionFromDay(cached.value.fixtures, Date.now()),
  });
}

/** Cards changed: quest counts load again. The gallery stays until its own reload, so its prices are kept. */
async function invalidateUserCollectionCache(username?: string): Promise<void> {
  const cleanUser = username?.trim().toLowerCase() ?? "";
  await invalidateCacheMatching((cacheKey) => {
    const kl = cacheKey.toLowerCase();
    const isTargetDomain =
      kl.startsWith("scan_") ||
      kl.startsWith("collections") ||
      kl.startsWith("quest");
    if (!isTargetDomain) return false;
    return cleanUser ? kl.includes(`:${cleanUser}`) || kl.includes(cleanUser) : true;
  }).catch(() => 0);
}

function computeEssenceDeltas(
  prev: EssenceBalances,
  next: EssenceBalances,
  prevCommon: number,
  nextCommon: number,
): Partial<Record<Rarity | "set", number>> {
  const deltas: Partial<Record<Rarity | "set", number>> = {};
  for (const r of ["limited", "rare", "super_rare", "unique"] as const) {
    const diff = (next[r] ?? 0) - (prev[r] ?? 0);
    if (diff !== 0) deltas[r] = diff;
  }
  const commonDiff = nextCommon - prevCommon;
  if (commonDiff !== 0) deltas.set = commonDiff;
  return deltas;
}

function scheduleEssenceFollowUpSync(delayMs = 950): void {
  if (essenceFollowUpSyncTimer !== null) return;
  essenceFollowUpSyncTimer = setTimeout(() => {
    essenceFollowUpSyncTimer = null;
    void syncAccountStateFromTabsHelper().catch(() => {});
  }, delayMs);
}

async function syncAccountStateFromTabsHelper(): Promise<{
  synced: boolean;
  cooldownsUpdated: number;
}> {
  return syncAccountStateFromOpenTabs({
    onEssence: async (byRarity) => {
      const current = await loadSettings();
      const changedEssence: Partial<EssenceBalances> = {};
      const proRarities = ["limited", "rare", "super_rare", "unique"] as const;
      for (const r of proRarities) {
        const val = byRarity[r];
        if (typeof val === "number" && Number.isFinite(val) && current.essenceByRarity[r] !== val) {
          changedEssence[r] = val;
        }
      }
      const nextEssence = { ...current.essenceByRarity, ...changedEssence };
      const changedPro = Object.keys(changedEssence).length > 0;
      const nextCommon =
        typeof byRarity.common === "number" && Number.isFinite(byRarity.common)
          ? byRarity.common
          : (current.commonEssence ?? 0);
      const changedCommon = nextCommon !== (current.commonEssence ?? 0);
      if (!changedPro && !changedCommon) return;
      const deltasByRarity = computeEssenceDeltas(
        current.essenceByRarity,
        nextEssence,
        current.commonEssence ?? 0,
        nextCommon,
      );
      await saveSettings((latest) => ({
        ...(changedPro ? { essenceByRarity: { ...latest.essenceByRarity, ...changedEssence } } : {}),
        ...(changedCommon ? { commonEssence: nextCommon } : {}),
      }));
      await removeScrappedCards(nextCommon).catch(() => {});
      markEssenceChange(changedPro && hasProEssence(current), changedCommon && current.commonEssence !== undefined);
      if (current.username) {
        void recordEssenceBalancesToLedger(current.username, byRarity, "balance_sync").catch(() => {});
      }
      broadcastMessage({
        type: "ESSENCE_UPDATED",
        essenceByRarity: nextEssence,
        commonEssence: nextCommon,
        deltasByRarity,
      });
    },
    onOwnedCards: async ({ userSlug, ownedCardSlugs, ownedCardCount, ownedCommonCount }) => {
      const key = userSlug.trim().toLowerCase();
      if (!key) return;
      const cacheKey = `${GALLERY_CACHE_PREFIX}:${key}`;
      const cached = await getCached<GalleryResult>(cacheKey).catch(() => null);
      const cachedKnownSlugs = new Set<string>();
      if (cached?.value) {
        for (const c of cached.value.cards) cachedKnownSlugs.add(c.slug.toLowerCase());
        for (const c of cached.value.commonCards ?? []) cachedKnownSlugs.add(c.slug.toLowerCase());
      }
      const prevSlugs = lastOwnedCardSlugsByUser.get(key);
      const prevCount = lastOwnedCardCountByUser.get(key);

      // Ignore slugs that are already present in the cached gallery (kills false-positive rescan storms on SW restart or gallery paging).
      let candidateMissing: string[] = [];
      for (const s of ownedCardSlugs) {
        const sl = s.trim().toLowerCase();
        if (!sl) continue;
        if (cachedKnownSlugs.size > 0 && cachedKnownSlugs.has(sl)) continue;
        if (prevSlugs && prevSlugs.has(sl)) continue;
        if (prevSlugs || cachedKnownSlugs.size > 0) {
          candidateMissing.push(sl);
        }
      }

      if (prevSlugs) {
        const merged = new Set(prevSlugs);
        for (const s of ownedCardSlugs) {
          if (merged.size < 1200) merged.add(s.trim().toLowerCase());
        }
        lastOwnedCardSlugsByUser.set(key, merged);
      } else {
        const seed = new Set<string>();
        for (const s of cachedKnownSlugs) {
          if (seed.size < 1200) seed.add(s);
        }
        for (const s of ownedCardSlugs) {
          if (seed.size < 1200) seed.add(s.trim().toLowerCase());
        }
        lastOwnedCardSlugsByUser.set(key, seed);
      }

      const count = typeof ownedCardCount === "number" ? { total: ownedCardCount, common: ownedCommonCount } : null;
      const countIncreased = count !== null && prevCount !== undefined && count.total > prevCount.total;
      if (count) lastOwnedCardCountByUser.set(key, count);
      if (count && prevCount && (count.total !== prevCount.total || count.common !== prevCount.common)) {
        const split = count.common !== null && prevCount.common !== null;
        const pools: GalleryPool[] = !split
          ? ["pro", "set"]
          : [
              ...(count.common !== prevCount.common ? (["set"] as const) : []),
              ...(count.total - count.common! !== prevCount.total - prevCount.common! ? (["pro"] as const) : []),
            ];
        // Sorare's page can show the new number after the panel already loaded it.
        const stale = pools.filter((pool) => {
          if (!cached || count.common === null) return true;
          return pool === "set"
            ? (cached.value.commonCards ?? []).length !== count.common
            : cached.value.cards.length !== count.total - count.common;
        });
        void markGalleryChanged(...stale).catch(() => {});
      }
      candidateMissing = await notScrapped(candidateMissing);

      if (candidateMissing.length === 0 && !countIncreased) return;

      // Fast path: incrementally hydrate the newly acquired card(s) straight into the cached gallery (<1s, zero full rescan).
      if (cached?.value && candidateMissing.length > 0 && activePorts.size === 0) {
        // Nobody is looking: the cards load when the panel opens.
        await markGalleryChanged(
          ...(candidateMissing.some((s) => s.includes("-common-")) ? (["set"] as const) : []),
          ...(candidateMissing.some((s) => !s.includes("-common-")) ? (["pro"] as const) : []),
        );
      } else if (cached?.value && candidateMissing.length > 0) {
        const hydrated = await hydrateNewCardsIntoCachedGallery(key, candidateMissing, "purchase");
        if (hydrated) {
          // Only invalidate Collections cache so Quest counts update; keep the freshly-hydrated gallery intact!
          await invalidateCacheMatching((k) => {
            const kl = k.toLowerCase();
            return kl.startsWith("scan_") && kl.includes(`:${key}:`);
          });
          return;
        }
      }

      if (countIncreased) {
        await invalidateUserCollectionCache(key);
        broadcastMessage({
          type: "ACCOUNT_ACTIVITY_DETECTED",
          reason: "purchase",
          ts: Date.now(),
        });
      }
    },
    onWallet: async (patch) => {
      const current = await loadSettings();
      const prev = current.walletBalance ?? DEFAULT_SETTINGS.walletBalance!;
      const applyWallet = (wallet: WalletBalanceInfo): WalletBalanceInfo => ({
        ...wallet,
        ...(typeof patch.energyAmount === "number" ? { energyAmount: patch.energyAmount } : {}),
        ...(typeof patch.gemsAmount === "number" ? { gemsAmount: patch.gemsAmount } : {}),
        ...(Array.isArray(patch.marketCredits) ? { marketCredits: patch.marketCredits } : {}),
        ...(patch.xpReserveByRarity
          ? { xpReserveByRarity: { ...(wallet.xpReserveByRarity ?? {}), ...patch.xpReserveByRarity } }
          : {}),
        updatedAt: Date.now(),
      });
      const nextWallet = applyWallet(prev);
      const xpChanged =
        (nextWallet.energyAmount ?? null) !== (prev.energyAmount ?? null) ||
        JSON.stringify(nextWallet.xpReserveByRarity ?? {}) !==
          JSON.stringify(prev.xpReserveByRarity ?? {});
      const walletChanged =
        xpChanged ||
        (nextWallet.gemsAmount ?? null) !== (prev.gemsAmount ?? null) ||
        JSON.stringify(nextWallet.marketCredits ?? []) !==
          JSON.stringify(prev.marketCredits ?? []);
      if (!walletChanged) return;
      const saved = await saveSettings((latest) => ({
        walletBalance: applyWallet(latest.walletBalance ?? prev),
        ...(xpChanged && latest.energyBalance !== null ? { energyBalance: null } : {}),
      }));
      broadcastMessage({ type: "WALLET_UPDATED", walletBalance: saved.walletBalance });
      markGemsSpent(prev, nextWallet);
    },
  });
}
watchAccountStatePages(async () => {
  await syncAccountStateFromTabsHelper().catch(() => {});
  // A change that waited for a Sorare tab can load now.
  await galleryLive.check();
});

function applyQueueLimitsFromClient(): void {
  const tier = sorareClient.getAuthTier();
  if (tier === "api_key") {
    // Pipeline up to 3 in-flight queries in Fast Mode while strictly enforcing 60/min & 150ms spacing.
    queue.setLimits(FAST_MODE_REQUESTS_PER_MINUTE, FAST_MODE_SPACING_MS, 3);
  } else if (tier === "oauth") {
    // Authenticated OAuth Bearer tier: Sorare allows 60/min & 5,000 complexity; cap safely at 45/min.
    queue.setLimits(OAUTH_MODE_REQUESTS_PER_MINUTE, OAUTH_MODE_SPACING_MS, 2);
  } else {
    queue.setLimits(MAX_REQUESTS_PER_MINUTE, MIN_REQUEST_SPACING_MS, 1);
  }
}

/** The signed-in manager's own Solo teams, but only while his own cards are shown: other people's cards do not fit them. */
const soloBoardByLogin = (settings: UserSettings) => async (onSetPage: boolean) => {
  const me = (IS_WEB ? webUser()?.slug : settings.cloudSyncUsername)?.trim().toLowerCase();
  if (!me || me !== settings.username.trim().toLowerCase()) return null;
  await loginReady;
  return readSoloBoard(me, () => sorareClient.fetchSoloBoard(), onSetPage);
};

/** The saved login is decrypted after the settings are there. Whoever needs the login itself waits for it. */
let loginReady: Promise<void> = Promise.resolve();

// Not inside the function: settings can be loaded again (new hooks) while a refresh is running.
let lastOAuthRefresh: OAuthRefreshResult["status"] = "ok";

async function syncOAuthBearerToClient(settings: UserSettings): Promise<void> {
  if (IS_WEB) {
    // Only a mark that there is a login: the server holds the real one and renews it.
    sorareClient.setOAuthToken(webUser() ? "session" : null, {
      onInvalidated: webLoginEnded,
    });
    applyQueueLimitsFromClient();
    return;
  }
  if (!settings.cloudSyncUsername) {
    sorareClient.setOAuthToken(null);
    applyQueueLimitsFromClient();
    return;
  }
  const workerUrl = resolveCloudWorkerUrl(undefined, settings.cloudSyncWorkerUrl);
  const announceExpired = () => broadcastMessage({ type: "OAUTH_SESSION_EXPIRED" });
  const accessToken = await loadSorareOAuthAccessToken(workerUrl, announceExpired).catch(() => null);
  sorareClient.setOAuthToken(accessToken, {
    onRefresh: async () => {
      const result = await refreshSorareOAuthAccessToken(workerUrl);
      lastOAuthRefresh = result.status;
      return result.status === "ok" ? result.accessToken : null;
    },
    onInvalidated: () => {
      applyQueueLimitsFromClient();
      // A server fault is no sign-out: go on without the login and try again later.
      if (lastOAuthRefresh === "temporary") return;
      void saveSorareOAuthTokens(null);
      announceExpired();
    },
  });
  applyQueueLimitsFromClient();
}

function applyNetworkMode(settings: UserSettings): void {
  const key = settings.sorareApiKey?.trim() ?? "";
  sorareClient.setApiKey(key);
  applyQueueLimitsFromClient();
  loginReady = syncOAuthBearerToClient(settings).catch(() => {});
}

function ensureWatchlistAlarm(): void {
  // On the website a check runs when you ask for it.
  if (IS_WEB) return;
  void ensureAlarm(WATCHLIST_ALARM_NAME, 10);
}

chrome.runtime.onInstalled.addListener(() => {
  ensureWatchlistAlarm();
  ensureUpdateCheckAlarm();
  // Value dots are saved by real price checks only, so the old hourly alarm goes.
  void chrome.alarms?.clear("jamassist-portfolio-snapshot");
  void pruneExpiredCache().catch(() => {});
  void chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {});
});

if (chrome.runtime?.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    ensureWatchlistAlarm();
    ensureUpdateCheckAlarm();
    void pruneExpiredCache().catch(() => {});
  });
}

ensureWatchlistAlarm();
ensureUpdateCheckAlarm();
void pruneExpiredCache().catch(() => {});

const GALLERY_CACHE_PREFIX = "gallery_v9";
const BENCHMARKS_CACHE_PREFIX = "benchmarks_v1";
const BENCHMARKS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const SCOPED_PRESERVE_MAX_AGE_MS = 60 * 60 * 1000;

/** Keeps Sorare's rules and the reward line forecast current for the rarities the manager owns. */
async function refreshGameDataForUser(force = false): Promise<void> {
  // The history needs 20+ small requests: they must never slow down what the user is waiting for.
  const waitForTurn = force ? undefined : () => queue.whenQuiet();
  const settings = await loadSettings();
  const cached = settings.username
    ? await getCached<GalleryResult>(`${GALLERY_CACHE_PREFIX}:${settings.username.trim().toLowerCase()}`).catch(() => null)
    : null;
  await refreshGameData(
    sorareClient,
    raritiesToTrack(cached?.value.cards ?? []),
    (snapshot) => broadcastMessage({ type: "GAME_DATA_UPDATED", gameData: snapshot }),
    force,
    waitForTurn,
  );
  broadcastMessage({ type: "GAME_DATA_CHECKED" });
  await queue.whenQuiet();
  await refreshExchangeRates().catch(() => {});
}

void loadGameData().catch(() => {});

const EXCHANGE_RATES_KEY = "jamassist_exchange_rates_v1";
const EXCHANGE_RATES_MAX_AGE_MS = 24 * 3_600_000;
type StoredExchangeRates = ExchangeRates & { fetchedAt: number };

async function loadExchangeRates(): Promise<StoredExchangeRates | null> {
  const raw = await chrome.storage.local.get(EXCHANGE_RATES_KEY);
  const stored = (raw[EXCHANGE_RATES_KEY] as StoredExchangeRates | undefined) ?? null;
  if (stored) setExchangeRates(stored);
  return stored;
}
void loadExchangeRates().catch(() => {});

/** Reads Sorare's own ETH, euro and dollar rates once a day (one small public request). */
async function refreshExchangeRates(): Promise<void> {
  const stored = await loadExchangeRates();
  if (stored && Date.now() - stored.fetchedAt < EXCHANGE_RATES_MAX_AGE_MS) return;
  const rates = await sorareClient.fetchExchangeRates();
  if (!rates) return;
  setExchangeRates(rates);
  await chrome.storage.local.set({ [EXCHANGE_RATES_KEY]: { ...rates, fetchedAt: Date.now() } });
}

async function runAlertTrackerFromStorage(): Promise<ReturnType<typeof runAlertTracker>> {
  const settings = await loadSettings();
  // Cards, lineups and prices come from the last gallery load, so this never adds Sorare traffic.
  // Injuries are read fresh from ESPN: late news matters most when the panel is closed.
  const injuries = (await wantsFreshInjuries(settings)) ? await fetchInjuriesOnly() : null;
  const events = await runAlertTracker(settings, injuries);
  if (events.length > 0) {
    broadcastMessage({ type: "ALERT_FEED_UPDATED", events: await getAlertFeed() });
  }
  return events;
}

if (chrome.alarms?.onAlarm) {
  // Returning the promise keeps the MV3 worker alive until the check finishes.
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === WATCHLIST_ALARM_NAME) {
      // Market scan can take minutes behind the rate-limited queue: fire and forget.
      void queue
        .whenQuiet()
        .then(() => runWatchlistCheck(false, true))
        .catch(async (err: unknown) => {
          if (err instanceof RateLimitedError && err.status === 429) {
            await recordRateLimitCooldown(err.retryAfterMs);
          }
        });
      return undefined;
    }
    if (alarm.name === ALERT_TRACKER_ALARM_NAME || alarm.name === CUTOFF_REMINDER_ALARM_NAME) {
      return runAlertTrackerFromStorage().then(() => undefined);
    }
    if (alarm.name === UPDATE_CHECK_ALARM_NAME) {
      return loadSettings()
        .then((s) => checkForExtensionUpdate(s.dismissedUpdateVersion, true))
        .then(() => undefined);
    }
    return undefined;
  });
}

if (chrome.notifications?.onClicked) {
  chrome.notifications.onClicked.addListener((notificationId) => {
    return (async () => {
      const target = await takeNotificationTarget(notificationId);
      const url = target && isAllowedNavTargetUrl(target) ? target : buildProPlayUrl();
      await chrome.tabs.create({ url });
      chrome.notifications.clear(notificationId);
    })();
  });
}

void loadSettings().then(syncAlertTrackerAlarm).catch(() => {});

if (chrome.sidePanel?.setPanelBehavior) {
  void chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {});
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "jamassist-sidepanel") return;
  if (!port.sender || !isExtensionPageSender(port.sender)) {
    port.disconnect();
    return;
  }
  activePorts.add(port);
  void syncCloudOnPanelOpen();
  // Cards that changed while the panel was closed load now.
  void galleryLive.check().catch(() => {});
  port.onDisconnect.addListener(() => {
    activePorts.delete(port);
  });
});

function sanitizeMilestoneRulesMap(
  raw: UserSettings["milestoneRulesByRarity"] | undefined,
): UserSettings["milestoneRulesByRarity"] {
  const merged = {
    ...DEFAULT_SETTINGS.milestoneRulesByRarity,
    ...(raw ?? {}),
  };
  for (const r of ["limited", "rare", "super_rare", "unique"] as const) {
    const list = merged[r] ?? [];
    if (
      list.length > 0 &&
      list.every((rule) => LEGACY_TEAM_PRESET_RULE_IDS.has(rule.id))
    ) {
      merged[r] = [];
    }
  }
  return merged;
}

async function loadSettings(): Promise<UserSettings> {
  const raw = await chrome.storage.local.get([
    SETTINGS_KEY,
    LEGACY_SETTINGS_KEY,
    API_ACCESS_SLOT,
    COOLDOWN_KEY,
  ]);

  const cooldownUntil = raw[COOLDOWN_KEY] as number | undefined;
  if (typeof cooldownUntil === "number" && cooldownUntil > Date.now()) {
    queue.setCooldown(cooldownUntil);
  }

  let stored = raw[SETTINGS_KEY] as Partial<UserSettings> | undefined;
  if (!stored && raw[LEGACY_SETTINGS_KEY]) {
    const legacy = raw[LEGACY_SETTINGS_KEY] as Partial<UserSettings>;
    stored = {
      username: legacy.username ?? "",
      usernameLockedByUser: legacy.usernameLockedByUser ?? false,
      essenceByRarity: legacy.essenceByRarity,
      currency: legacy.currency ?? "USD",
      selectedRarity: legacy.selectedRarity ?? "limited",
      milestoneRulesByRarity: legacy.milestoneRulesByRarity,
    };
    await chrome.storage.local.set({ [SETTINGS_KEY]: stored });
  }

  // API key: its own storage key, encrypted at rest (secretStore.ts). Older builds stored it as
  // plain text: it is encrypted on the first load.
  const storedKey = raw[API_ACCESS_SLOT];
  let isolatedApiKey = isEncryptedSecret(storedKey)
    ? await decryptSecret(storedKey)
    : typeof storedKey === "string"
      ? storedKey
      : "";
  if (typeof storedKey === "string" && storedKey) {
    await chrome.storage.local.set({ [API_ACCESS_SLOT]: await sealForStorage(storedKey) });
  }
  if (stored?.sorareApiKey && typeof stored.sorareApiKey === "string") {
    if (!isolatedApiKey) {
      isolatedApiKey = stored.sorareApiKey;
      await chrome.storage.local.set({ [API_ACCESS_SLOT]: await sealForStorage(isolatedApiKey) });
    }
    const { sorareApiKey: _stripped, ...rest } = stored;
    stored = rest;
    await chrome.storage.local.set({ [SETTINGS_KEY]: rest });
  }

  const merged: UserSettings = !stored
    ? { ...DEFAULT_SETTINGS, sorareApiKey: isolatedApiKey }
    : {
        ...DEFAULT_SETTINGS,
        ...stored,
        username:
          typeof stored.username === "string" && isValidUsernameSlug(stored.username)
            ? stored.username.trim().toLowerCase()
            : "",
        sorareApiKey: isolatedApiKey,
        walletBalance: { ...DEFAULT_SETTINGS.walletBalance!, ...stored.walletBalance },
        // Alerts used to include the cutoff reminder. Users who never set the reminder keep it.
        cutoffReminderEnabled: stored.cutoffReminderEnabled ?? stored.alertsEnabled === true,
        starDisplayMode:
          stored.starDisplayMode === "vertical" ||
          stored.starDisplayMode === "constellation" ||
          stored.starDisplayMode === "number_star" ||
          stored.starDisplayMode === "both" ||
          stored.starDisplayMode === "number_only"
            ? stored.starDisplayMode
            : "vertical",
        launcherPosition:
          stored.launcherPosition === "bottom_left" ||
          stored.launcherPosition === "bottom_center" ||
          stored.launcherPosition === "bottom_right" ||
          stored.launcherPosition === "top_center" ||
          stored.launcherPosition === "middle_left" ||
          stored.launcherPosition === "middle_right" ||
          stored.launcherPosition === "top_bar"
            ? stored.launcherPosition
            : "bottom_left",
        showCardOverlays:
          typeof stored.showCardOverlays === "boolean"
            ? stored.showCardOverlays
            : true,
        autoShowInPageWizards:
          typeof stored.autoShowInPageWizards === "boolean"
            ? stored.autoShowInPageWizards
            : true,
        showEssenceMilestones:
          typeof stored.showEssenceMilestones === "boolean"
            ? stored.showEssenceMilestones
            : false,
        trackDailyTasks:
          typeof stored.trackDailyTasks === "boolean"
            ? stored.trackDailyTasks
            : true,
        density: stored.density === "compact" ? "compact" : "cozy",
        watchlist: Array.isArray(stored.watchlist) ? stored.watchlist : [],
        watchlistAlerts: Array.isArray(stored.watchlistAlerts)
          ? stored.watchlistAlerts
          : [],
        essenceByRarity: {
          ...DEFAULT_SETTINGS.essenceByRarity,
          ...(stored.essenceByRarity ?? {}),
        },
        milestoneRulesByRarity: sanitizeMilestoneRulesMap(
          stored.milestoneRulesByRarity,
        ),
        cardTags: sanitizeCardTagsMap(stored.cardTags),
      };

  sorareClient.setApiKey(merged.sorareApiKey?.trim() ?? "");
  await syncOAuthBearerToClient(merged);
  return merged;
}

let cloudAutoSyncTimer: ReturnType<typeof setTimeout> | null = null;

function resolveCloudWorkerUrl(explicit?: string, stored?: string): string {
  const pick = (raw?: string): string => {
    const clean = typeof raw === "string" ? raw.trim().replace(/\/+$/, "") : "";
    if (!clean) return "";
    if (
      /^https:\/\/sorare-nba-essentials-tags\.[^/]+\.workers\.dev$/i.test(clean) &&
      clean.toLowerCase() !== DEFAULT_CLOUD_SYNC_WORKER_URL.toLowerCase()
    ) {
      return "";
    }
    return clean;
  };
  return pick(explicit) || pick(stored) || DEFAULT_CLOUD_SYNC_WORKER_URL;
}

const enqueueCloudSync = createSerialQueue();
const CLOUD_SYNC_ON_OPEN_AFTER_MS = 30 * 60_000;

/** A new server address ends the current session, so it is saved before signing in there. */
async function saveCloudWorkerUrl(workerUrl: string, current: UserSettings): Promise<void> {
  if (workerUrl === current.cloudSyncWorkerUrl) return;
  await saveSettings({ cloudSyncWorkerUrl: workerUrl }, { skipCloudSync: true });
}

/** The last synced copy, or null when it belongs to another account or the cloud is empty. */
async function loadCloudBase(workerUrl: string, remote: CloudSyncStatePayload): Promise<CloudSyncBase | null> {
  const raw = await chrome.storage.local.get(CLOUD_BASE_KEY);
  const base = raw[CLOUD_BASE_KEY] as CloudSyncBase | undefined;
  if (!base || remote.updatedAtIso === null) return null;
  return base.workerUrl === workerUrl && base.username === remote.username ? base : null;
}

/**
 * One full sync: download, merge into this device, then upload the result. The server replaces its
 * whole copy with an upload, so uploading without the merge would delete what another PC added.
 */
function syncCloudNow(
  workerUrlOverride?: string,
  isSignIn = false,
): Promise<{
  state: CloudSyncStatePayload;
  restored: { tags: number; rosters: number; progress: number };
}> {
  return enqueueCloudSync(async () => {
    const settings = await loadSettings();
    const workerUrl = resolveCloudWorkerUrl(workerUrlOverride, settings.cloudSyncWorkerUrl);
    const remote = await pullCloudSyncState(workerUrl);
    const base = await loadCloudBase(workerUrl, remote);

    const saved = await saveSettings(
      (latest) => {
        const merged = mergeCloudState(
          base,
          {
            tags: latest.cardTags ?? {},
            savedRosters: latest.savedRosters ?? [],
            preferences: extractSyncablePreferences(latest),
          },
          remote,
          isSignIn,
        );
        return { ...merged.preferences, cardTags: merged.tags, savedRosters: merged.savedRosters };
      },
      { skipCloudSync: true },
    );
    const resetAt = ((await chrome.storage.local.get(HISTORY_RESET_KEY))[HISTORY_RESET_KEY] as number | undefined) ?? 0;
    await updateProHistory((history) =>
      combineProHistories(history, remote.proProgressHistory.filter((r) => r.updatedAt > resetAt)),
    );

    const mine = {
      tags: saved.cardTags ?? {},
      savedRosters: saved.savedRosters ?? [],
      preferences: extractSyncablePreferences(saved),
      proProgressHistory: await loadProProgressHistory(),
    };
    const state = isSameCloudState(mine, remote) ? remote : await pushCloudSyncState(workerUrl, mine);
    const nextBase: CloudSyncBase = {
      workerUrl,
      username: remote.username,
      tags: mine.tags,
      savedRosters: mine.savedRosters,
      preferences: mine.preferences,
    };
    await chrome.storage.local.set({ [CLOUD_BASE_KEY]: nextBase });
    const synced = await saveSettings(
      { cloudLastSyncedAtIso: new Date().toISOString(), cloudSyncError: "" },
      { skipCloudSync: true },
    );
    broadcastMessage({
      type: "SETTINGS_CHANGED",
      settings: {
        ...extractSyncablePreferences(synced),
        cardTags: synced.cardTags,
        savedRosters: synced.savedRosters,
        cloudLastSyncedAtIso: synced.cloudLastSyncedAtIso,
        cloudSyncError: "",
      },
    });
    return {
      state,
      restored: {
        tags: Object.keys(remote.tags).length,
        rosters: remote.savedRosters.length,
        progress: remote.proProgressHistory.length,
      },
    };
  });
}

async function runAutoCloudSync(): Promise<void> {
  const { cloudSyncUsername } = await loadSettings();
  if (!cloudSyncUsername) return;
  try {
    await syncCloudNow();
  } catch (err) {
    const noAnswer = err instanceof Error && (err.name === "TimeoutError" || err instanceof TypeError);
    const cloudSyncError = noAnswer
      ? "the sync server did not answer. Your next change tries again."
      : err instanceof Error
        ? err.message
        : "unknown error.";
    // Without a session every later sync fails too: show the sign-in button again.
    const signedOut = /not authenticated|session expired/i.test(cloudSyncError);
    const patch = { cloudSyncError, ...(signedOut ? { cloudSyncUsername: "", cloudSyncUserId: "" } : {}) };
    await saveSettings(patch, { skipCloudSync: true });
    broadcastMessage({ type: "SETTINGS_CHANGED", settings: patch });
  }
}

function scheduleAutoCloudSync(): void {
  if (cloudAutoSyncTimer !== null) {
    clearTimeout(cloudAutoSyncTimer);
  }
  cloudAutoSyncTimer = setTimeout(() => {
    cloudAutoSyncTimer = null;
    void runAutoCloudSync().catch(() => undefined);
  }, 2500);
}

/** Fetches what another PC changed when the panel opens and the last sync is a while ago. */
async function syncCloudOnPanelOpen(): Promise<void> {
  const settings = await loadSettings().catch(() => null);
  if (!settings?.cloudSyncUsername) return;
  const lastMs = Date.parse(settings.cloudLastSyncedAtIso ?? "");
  if (settings.cloudSyncError || !(Date.now() - lastMs < CLOUD_SYNC_ON_OPEN_AFTER_MS)) scheduleAutoCloudSync();
}

type SettingsPatch = Partial<UserSettings> | ((current: UserSettings) => Partial<UserSettings>);

const enqueueSettingsSave = createSerialQueue();

/**
 * Saves run one after another, each on a fresh read. Pass a function when the new value is built
 * from the old one (tags, balances), so a save that came in between is not lost.
 */
function saveSettings(
  patch: SettingsPatch,
  options?: { skipCloudSync?: boolean },
): Promise<UserSettings> {
  return enqueueSettingsSave(() => saveSettingsNow(patch, options));
}

/** Only for the queue in `saveSettings`: calling `saveSettings` from here would wait for itself. */
async function saveSettingsNow(
  patchOrBuild: SettingsPatch,
  options?: { skipCloudSync?: boolean },
): Promise<UserSettings> {
  const current = await loadSettings();
  const patch = typeof patchOrBuild === "function" ? patchOrBuild(current) : patchOrBuild;
  // The panel only ever sees a masked key ("••••abcd"): a masked value means "unchanged".
  const newApiKey =
    typeof patch.sorareApiKey === "string" && !patch.sorareApiKey.startsWith(MASK_PREFIX)
      ? patch.sorareApiKey.trim()
      : null;
  const nextApiKey = newApiKey ?? current.sorareApiKey;
  const { next, workerUrlChanged } = mergeUserSettingsPatch(current, patch, nextApiKey);

  const { sorareApiKey: _omitSecret, ...publicSettings } = next;
  await chrome.storage.local.set({
    [SETTINGS_KEY]: publicSettings,
    ...(newApiKey !== null ? { [API_ACCESS_SLOT]: await sealForStorage(newApiKey) } : {}),
    [CONTENT_FLAGS_KEY]: {
      autoOpenOnCraft: next.autoOpenOnCraft,
      autoOpenOnSorare: next.autoOpenOnSorare,
      autoShowInPageWizards: next.autoShowInPageWizards ?? true,
      trackDailyTasks: next.trackDailyTasks ?? true,
      launcherPosition: next.launcherPosition ?? "bottom_left",
      showCardOverlays: next.showCardOverlays ?? true,
    },
  });
  if (patch.cardTags !== undefined || patch.username !== undefined) {
    try {
      const existingOverlay = await chrome.storage.local.get(OVERLAY_LOOKUP_KEY);
      const prevOverlay = (existingOverlay[OVERLAY_LOOKUP_KEY] as Record<string, unknown> | undefined) ?? {};
      await chrome.storage.local.set({
        [OVERLAY_LOOKUP_KEY]: {
          ...prevOverlay,
          ownCardTags: next.cardTags ?? {},
          ownUsername: next.username ?? "",
          updatedAt: Date.now(),
        },
      });
    } catch {
      // Ignore overlay storage sync error
    }
  }
  if (workerUrlChanged) {
    await clearCloudSession();
  }
  applyNetworkMode(next);
  await syncAlertTrackerAlarm(next);
  if (!options?.skipCloudSync && next.cloudSyncUsername && resolveCloudWorkerUrl(undefined, next.cloudSyncWorkerUrl)) {
    const syncTriggers: Array<keyof UserSettings> = [
      "cardTags",
      "savedRosters",
      "theme",
      "density",
      "currency",
      "starDisplayMode",
      "launcherPosition",
      "showCardOverlays",
      "showEssenceMilestones",
      "trackDailyTasks",
      "autoOpenOnCraft",
      "autoOpenOnSorare",
      "cutoffReminderEnabled",
      "cutoffReminderMinutesBefore",
      "alertsEnabled",
    ];
    if (syncTriggers.some((k) => patch[k] !== undefined)) {
      scheduleAutoCloudSync();
    }
  }
  return next;
}

async function assertNoCooldown(): Promise<void> {
  // The website shares its requests, so waiting for a turn is normal there. The queue waits by itself.
  if (IS_WEB) return;
  const raw = await chrome.storage.local.get(COOLDOWN_KEY);
  const storedUntil = (raw[COOLDOWN_KEY] as number | undefined) ?? 0;
  const until = Math.max(storedUntil, Date.now() + queue.getCooldownRemainingMs());
  const remaining = until - Date.now();
  if (remaining > 500) {
    const sec = Math.ceil(remaining / 1000);
    throw new Error(
      `Sorare cooldown active (${sec}s remaining) - wait briefly so Sorare doesn't throttle your browser.`,
    );
  }
}

async function recordRateLimitCooldown(retryAfterMs?: number): Promise<void> {
  const until = Date.now() + (retryAfterMs ?? COOLDOWN_429_MS);
  queue.setCooldown(until);
  await chrome.storage.local.set({ [COOLDOWN_KEY]: until });
  cancelActiveScan();
}

function buildScanCacheKey(
  username: string,
  rarity: Rarity,
  currency: Currency,
  inSeasonOnly: boolean,
): string {
  return `scan_v5:${username}:${rarity}:${currency}:${inSeasonOnly ? "inseason" : "all"}`;
}

function pickTopCollectionsToAutoPrice(
  collections: CollectionRaw[],
  limit: number,
): CollectionRaw[] {
  const incomplete = collections.filter((c) => !c.complete);
  return [...incomplete]
    .sort((a, b) => {
      const aStarted = a.fulfilledSlotsCount > 0 ? 0 : 1;
      const bStarted = b.fulfilledSlotsCount > 0 ? 0 : 1;
      if (aStarted !== bStarted) return aStarted - bStarted;
      const aPct = a.slotsCount > 0 ? a.fulfilledSlotsCount / a.slotsCount : 0;
      const bPct = b.slotsCount > 0 ? b.fulfilledSlotsCount / b.slotsCount : 0;
      if (aPct !== bPct) return bPct - aPct;
      return a.slotsCount - b.slotsCount;
    })
    .slice(0, limit);
}

function cancelActiveScan(domain?: string): void {
  if (domain) {
    const existing = activeScanAborts.get(domain);
    if (existing) {
      existing.abort();
      activeScanAborts.delete(domain);
      queue.pruneAborted("Superseded or cancelled by user");
    }
    return;
  }
  for (const controller of activeScanAborts.values()) {
    controller.abort();
  }
  activeScanAborts.clear();
  queue.clearPending("Superseded or cancelled by user");
}

async function getLiveCollectQuestProgress(
  username: string,
  rarity: Rarity,
): Promise<LiveCollectQuestProgress | null> {
  const key = `${username.trim().toLowerCase()}:${rarity}`;
  try {
    const raw = await chrome.storage.local.get(COLLECT_QUEST_PROGRESS_KEY);
    const map =
      (raw[COLLECT_QUEST_PROGRESS_KEY] as Record<string, LiveCollectQuestProgress> | undefined) ??
      {};
    return map[key] ?? null;
  } catch {
    return null;
  }
}

async function upsertLiveCollectQuestProgress(
  incoming: LiveCollectQuestProgress,
  fallbackUser?: string,
): Promise<LiveCollectQuestProgress | null> {
  const cleanUser = (incoming.username ?? fallbackUser ?? "").trim().toLowerCase();
  if (!cleanUser || !incoming.quests || Object.keys(incoming.quests).length === 0) {
    return null;
  }
  const key = `${cleanUser}:${incoming.rarity}`;
  try {
    const raw = await chrome.storage.local.get(COLLECT_QUEST_PROGRESS_KEY);
    const map =
      (raw[COLLECT_QUEST_PROGRESS_KEY] as Record<string, LiveCollectQuestProgress> | undefined) ??
      {};
    const prev = map[key];
    const mergedQuests: LiveCollectQuestProgress["quests"] = { ...(prev?.quests ?? {}) };
    for (const [qId, entry] of Object.entries(incoming.quests)) {
      if (!entry || typeof entry.current !== "number" || !Number.isFinite(entry.current)) continue;
      const oldEntry = mergedQuests[qId];
      if (!oldEntry || entry.current >= oldEntry.current) {
        mergedQuests[qId] = {
          current: Math.max(0, Math.floor(entry.current)),
          ...(typeof entry.target === "number" && entry.target > 0 ? { target: Math.floor(entry.target) } : {}),
          ...(typeof entry.rewardEssence === "number" && entry.rewardEssence > 0 ? { rewardEssence: Math.floor(entry.rewardEssence) } : {}),
          ...(entry.label ? { label: entry.label } : {}),
        };
      }
    }
    const next: LiveCollectQuestProgress = {
      quests: mergedQuests,
      rarity: incoming.rarity,
      username: cleanUser,
      syncedAt: incoming.syncedAt || Date.now(),
      source: incoming.source,
    };
    map[key] = next;
    await chrome.storage.local.set({ [COLLECT_QUEST_PROGRESS_KEY]: map });
    return next;
  } catch {
    return null;
  }
}

async function mergeHighWaterFirstOwnerCards(
  username: string,
  rarity: Rarity,
  freshCards: QuestCardSummary[],
): Promise<QuestCardSummary[]> {
  const key = `${username.trim().toLowerCase()}:${rarity}`;
  const activeSeason = Math.max(
    getActiveNbaSeasonYear(),
    ...freshCards.map((c) => c.seasonYear),
  );
  const ownedPlayerSlugs = new Set(
    freshCards
      .filter((c) => c.seasonYear >= activeSeason && c.isFirstOwner)
      .map((c) => c.playerSlug),
  );
  try {
    const raw = await chrome.storage.local.get(QUEST_HIGHWATER_CARDS_KEY);
    const map =
      (raw[QUEST_HIGHWATER_CARDS_KEY] as Record<string, QuestCardSummary[]> | undefined) ?? {};
    const existing = Array.isArray(map[key]) ? map[key] : [];
    const byPlayer = new Map<string, QuestCardSummary>();
    for (const c of existing) {
      if (c && c.seasonYear >= activeSeason && c.isFirstOwner && c.playerSlug) {
        byPlayer.set(c.playerSlug, c);
      }
    }
    for (const c of freshCards) {
      if (c && c.seasonYear >= activeSeason && c.isFirstOwner && c.playerSlug) {
        byPlayer.set(c.playerSlug, c);
      }
    }
    const mergedList = Array.from(byPlayer.values());
    if (mergedList.length > 0) {
      map[key] = mergedList;
      await chrome.storage.local.set({ [QUEST_HIGHWATER_CARDS_KEY]: map });
    }
    return mergedList.filter((c) => !ownedPlayerSlugs.has(c.playerSlug));
  } catch {
    return [];
  }
}

async function scanUserCollections(
  username: string,
  rarity: Rarity,
  currency: Currency,
  inSeasonOnly: boolean,
  forceRefresh = false,
  cacheOnly = false,
): Promise<ScanResult | null> {
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser) {
    if (cacheOnly) return null;
    throw new Error("Enter a Sorare username or slug first.");
  }

  const cacheKey = buildScanCacheKey(cleanUser, rarity, currency, inSeasonOnly);
  if (!forceRefresh) {
    const cached = await getCached<ScanResult>(cacheKey);
    // A scan without its quest cards stays usable for pricing, but the next load tries again.
    if (cached && (cacheOnly || !cached.value.questCardsFailed)) {
      const [liveCollectProgress, soldFirstOwnerQuestCards] = await Promise.all([
        getLiveCollectQuestProgress(cleanUser, rarity),
        mergeHighWaterFirstOwnerCards(cleanUser, rarity, cached.value.questCards ?? []),
      ]);
      broadcastProgress({
        phase: "done",
        completed: 1,
        total: 1,
        message: "Loaded from 10-minute cache",
      });
      return {
        ...cached.value,
        liveCollectProgress,
        soldFirstOwnerQuestCards,
        fromCache: true,
      };
    }
    if (cacheOnly) {
      return null;
    }
  }

  const settings = await loadSettings();
  await assertNoCooldown();

  const controller = startDomainScan("collections");
  const signal = controller.signal;

  broadcastProgress({
    phase: "collections",
    completed: 0,
    total: 1,
    message: `${
      sorareClient.getAuthTier() === "api_key"
        ? "Fast Mode"
        : sorareClient.getAuthTier() === "oauth"
          ? "OAuth Mode"
          : "Safe Mode"
    }: loading ${inSeasonOnly ? "active-season" : "all-season"} ${rarity.replace("_", " ")} collections...`,
  });

  const missingSlotsByCollection: Record<string, MissingSlot[]> = {};
  let marketPrices: ScanResult["marketPrices"] = {};
  const pricedSlugs = new Set<string>();

  const { collections, cardCounts } = await sorareClient.fetchUserCollections(
    cleanUser,
    rarity,
    inSeasonOnly,
    signal,
    (collectionsSoFar, latestCounts) => {
      broadcastProgress({
        phase: "collections",
        completed: collectionsSoFar.length,
        total: collectionsSoFar.length,
        message: `Loaded ${collectionsSoFar.length} collections...`,
      });
      // Stream partial collection list live to Side Panel after each page!
      broadcastPartialResult({
        username: cleanUser,
        rarity,
        inSeasonOnly,
        cardCounts: latestCounts,
        collections: collectionsSoFar,
        missingSlotsByCollection,
        marketPrices,
        pricedCollectionSlugs: [],
        liveSessionSynced: false,
        fetchedAt: Date.now(),
        fromCache: false,
      });
    },
  );

  let questCardsFailed = false;
  const questCards = !signal.aborted
    ? await sorareClient.fetchUserQuestCards(cleanUser, rarity, signal).catch(() => {
        questCardsFailed = !signal.aborted;
        return [];
      })
    : [];
  const [soldFirstOwnerQuestCards, liveCollectProgress] = await Promise.all([
    mergeHighWaterFirstOwnerCards(cleanUser, rarity, questCards),
    getLiveCollectQuestProgress(cleanUser, rarity),
  ]);

  const stage1Result: ScanResult = {
    username: cleanUser,
    rarity,
    inSeasonOnly,
    cardCounts,
    collections,
    missingSlotsByCollection,
    marketPrices,
    pricedCollectionSlugs: [],
    questCards,
    ...(questCardsFailed ? { questCardsFailed } : {}),
    soldFirstOwnerQuestCards,
    liveCollectProgress,
    liveSessionSynced: false,
    fetchedAt: Date.now(),
    fromCache: false,
  };
  broadcastPartialResult(stage1Result);

  const topN = Math.max(0, Math.min(5, settings.autoPriceTopN ?? AUTO_PRICE_TOP_N));
  const topTargets =
    topN > 0 ? pickTopCollectionsToAutoPrice(collections, topN) : [];

  if (topTargets.length > 0 && !signal.aborted) {
    const slotsToPrice: MissingSlot[] = [];

    for (let i = 0; i < topTargets.length; i += 1) {
      if (signal.aborted) break;
      const col = topTargets[i];
      broadcastProgress({
        phase: "slots",
        completed: i,
        total: topTargets.length,
        message: `Pricing ${i + 1}/${topTargets.length}: ${col.name}...`,
      });

      const missing = await sorareClient.fetchMissingSlotsForCollection(
        col,
        cleanUser,
        signal,
      );
      missingSlotsByCollection[col.slug] = missing;
      slotsToPrice.push(...missing);
      pricedSlugs.add(col.slug);
    }

    if (slotsToPrice.length > 0 && !signal.aborted) {
      broadcastProgress({
        phase: "market",
        completed: 0,
        total: topTargets.length,
        message: `Fetching live floor prices for ${topTargets.length} collections...`,
      });

      marketPrices = await sorareClient.fetchMarketPricesForMissingSlots(
        slotsToPrice,
        currency,
        signal,
        (done, total) => {
          broadcastProgress({
            phase: "market",
            completed: done,
            total,
            message: `Checking market floors (${done}/${total})...`,
          });
        },
      );
    }
  }

  const finalResult: ScanResult = {
    ...stage1Result,
    missingSlotsByCollection,
    marketPrices,
    pricedCollectionSlugs: Array.from(pricedSlugs),
    fetchedAt: Date.now(),
    fromCache: false,
  };

  if (!signal.aborted) {
    await setCached(cacheKey, finalResult);
    broadcastProgress({
      phase: "done",
      completed: 1,
      total: 1,
      message: "Ready",
    });
  }

  return finalResult;
}

async function priceCollectionsBatch(
  username: string,
  collectionSlugs: string[],
  rarity: Rarity,
  currency: Currency,
  inSeasonOnly: boolean,
): Promise<ScanResult | null> {
  await loadSettings();
  await assertNoCooldown();

  const cleanUser = username.trim().toLowerCase();
  const cacheKey = buildScanCacheKey(cleanUser, rarity, currency, inSeasonOnly);
  const cached = await getCached<ScanResult>(cacheKey);
  if (!cached) return null;

  let current = cached.value;
  const targets = collectionSlugs
    .map((slug) => current.collections.find((c) => c.slug === slug))
    .filter((c): c is CollectionRaw => Boolean(c));

  if (targets.length === 0) return current;

  const controller = startDomainScan("price");
  const signal = controller.signal;

  const newMissingMap = { ...current.missingSlotsByCollection };
  const nextPricedSlugs = new Set(current.pricedCollectionSlugs);
  const newPrices = { ...current.marketPrices };

  const chunkSize = sorareClient.hasElevatedAuth() ? 8 : 5;
  for (let start = 0; start < targets.length; start += chunkSize) {
    if (signal.aborted) break;
    const slice = targets.slice(start, start + chunkSize);
    const chunkSlots: MissingSlot[] = [];

    for (let j = 0; j < slice.length; j += 1) {
      if (signal.aborted) break;
      const col = slice[j];
      const overallIdx = start + j + 1;
      broadcastProgress({
        phase: "slots",
        completed: overallIdx,
        total: targets.length,
        message: `Loading ${col.name} (${overallIdx}/${targets.length})...`,
      });
      const missing = await sorareClient.fetchMissingSlotsForCollection(
        col,
        cleanUser,
        signal,
      );
      newMissingMap[col.slug] = missing;
      chunkSlots.push(...missing);
      nextPricedSlugs.add(col.slug);
    }

    if (chunkSlots.length > 0 && !signal.aborted) {
      broadcastProgress({
        phase: "market",
        completed: Math.min(start + slice.length, targets.length),
        total: targets.length,
        message: `Pricing floors (${Math.min(start + slice.length, targets.length)}/${targets.length} teams)...`,
      });
      const chunkPrices = await sorareClient.fetchMarketPricesForMissingSlots(
        chunkSlots,
        currency,
        signal,
      );
      Object.assign(newPrices, chunkPrices);
    }

    current = {
      ...current,
      missingSlotsByCollection: { ...newMissingMap },
      marketPrices: { ...newPrices },
      pricedCollectionSlugs: Array.from(nextPricedSlugs),
      fromCache: false,
    };
    await setCached(cacheKey, current);
    broadcastPartialResult(current);
  }

  if (!signal.aborted) {
    broadcastProgress({
      phase: "done",
      completed: 1,
      total: 1,
      message: `Priced ${nextPricedSlugs.size} collections`,
    });
  }
  return current;
}

/** v2: prices of this season only; older saved pools hold prices of any season. */
const craftPoolCacheKey = (rarity: Rarity, currency: Currency): string => `craft_pool_v2:${rarity}:${currency}`;

async function fetchCraftPoolResult(
  rarity: Rarity,
  currency: Currency,
  forceRefresh = false,
  options: { background?: boolean } = {},
): Promise<CraftPoolResult> {
  const cacheKey = craftPoolCacheKey(rarity, currency);
  if (!forceRefresh) {
    const cached = await getCached<CraftPoolResult>(cacheKey);
    if (cached) {
      return { ...cached.value, fromCache: true };
    }
  }

  await loadSettings();
  await assertNoCooldown();

  const isBg = Boolean(options.background);
  const controller = isBg ? new AbortController() : startDomainScan("craft");
  if (!isBg) {
    broadcastProgress({
      phase: "market",
      completed: 0,
      total: 6,
      message: `Loading live ${rarity.replace("_", " ")} NBA crafting pool...`,
    });
  }

  const rulesRequest = sorareClient.fetchCraftRules(rarity, controller.signal);
  const { computedAt, players } = await sorareClient.fetchCraftPool(
    rarity,
    controller.signal,
    isBg
      ? undefined
      : (done, total, tier) => {
          broadcastProgress({
            phase: "market",
            completed: done,
            total,
            message: `Loading craft pool (${tier.replace("_", " ")} • ${done}/${total})...`,
          });
        },
  );

  if (controller.signal.aborted) {
    throw new Error("Craft pool load cancelled.");
  }

  const result: CraftPoolResult = {
    rarity,
    currency,
    computedAt,
    rules: await rulesRequest,
    players,
    pricedSlugs: [],
    fetchedAt: Date.now(),
    fromCache: false,
  };

  await setCached(cacheKey, result);
  if (!isBg) {
    broadcastProgress({
      phase: "done",
      completed: 1,
      total: 1,
      message: "Craft pool ready",
    });
  }

  return result;
}

async function priceCraftCandidates(
  rarity: Rarity,
  currency: Currency,
  playerSlugs: string[],
): Promise<CraftPoolResult | null> {
  await loadSettings();
  await assertNoCooldown();

  const cacheKey = craftPoolCacheKey(rarity, currency);
  const cached = await getCached<CraftPoolResult>(cacheKey);
  if (!cached) return null;

  const existing = cached.value;
  // In the order asked for: the cards on the board come first.
  const targets = Array.from(new Set(playerSlugs))
    .flatMap((slug) => existing.players.find((p) => p.playerSlug === slug) ?? [])
    .slice(0, 30);

  if (targets.length === 0) return existing;

  broadcastProgress({
    phase: "market",
    completed: 0,
    total: targets.length,
    message: `Getting prices of ${targets.length} players...`,
  });

  const floors = await sorareClient.priceCraftPlayers(
    targets,
    rarity,
    currency,
  );

  const updatedPlayers = existing.players.map((p) => {
    const hit = floors[p.playerSlug];
    if (!hit) return p;
    return {
      ...p,
      floorCents: hit.floorCents,
      floorCardSlug: hit.floorCardSlug,
      marketUrl: hit.floorCardSlug
        ? `${SORARE_NBA_CARD_URL}/${hit.floorCardSlug}`
        : p.marketUrl,
    };
  });

  const merged: CraftPoolResult = {
    ...existing,
    players: updatedPlayers,
    pricedSlugs: Array.from(
      new Set([...existing.pricedSlugs, ...Object.keys(floors)]),
    ),
    fromCache: false,
  };

  await setCached(cacheKey, merged);
  broadcastProgress({
    phase: "done",
    completed: 1,
    total: 1,
    message: "Craft prices updated",
  });
  void pushUpdatedLiveCraftIfCached(rarity, currency, merged).catch(() => {});
  return merged;
}

const craftPoolBgFetchInFlight = new Map<string, Promise<CraftPoolResult | null>>();
const craftPoolBgFailBackoff = new Map<string, { until: number; message: string }>();
const CRAFT_POOL_BG_BACKOFF_MS = 60_000;

function extractCraftRarityFromTabUrl(rawUrl: string | undefined): Rarity {
  if (!rawUrl) return "limited";
  const m = rawUrl.match(/\/nba\/essence\/(limited|rare|super[_-]rare|unique)\b/i);
  if (!m?.[1]) return "limited";
  const norm = m[1].toLowerCase().replace(/-/g, "_");
  if (norm === "rare" || norm === "super_rare" || norm === "unique") return norm;
  return "limited";
}

async function getCachedCollectionNeedSlugs(
  rarity: Rarity,
  currency: Currency,
): Promise<Set<string>> {
  const needs = new Set<string>();
  const settings = await loadSettings();
  if (!settings.username) return needs;
  const key = buildScanCacheKey(settings.username, rarity, currency, settings.inSeasonOnly);
  const cached = await getCached<ScanResult>(key);
  if (!cached) return needs;
  for (const slots of Object.values(cached.value.missingSlotsByCollection ?? {})) {
    for (const s of slots) {
      // A craft gives a card of this season, so it cannot fill a slot of an older one.
      if (s.playerSlug && (s.seasonYear === null || s.seasonYear === getActiveNbaSeasonYear())) needs.add(s.playerSlug);
    }
  }
  return needs;
}

async function pushUpdatedLiveCraftIfCached(
  rarity: Rarity,
  currency: Currency,
  pool: CraftPoolResult,
  targetTabId?: number,
): Promise<void> {
  const settings = await loadSettings();
  const snapshot = await getSavedLiveCraftSnapshot();
  const needs = await getCachedCollectionNeedSlugs(rarity, currency);
  const analysis = evaluateLiveCraftBoard(pool.players, snapshot, {
    rules: pool.rules,
    rarity,
    collectionNeedSlugs: needs,
    craftCostEssence: settings.craftThreshold,
    currency,
    pricedSlugs: pool.pricedSlugs,
  });
  const payload: LiveCraftOverlayPayload = {
    snapshot,
    analysis,
    currency,
    poolStatus: "ready",
    poolCount: pool.players.length,
    pricedCount: pool.pricedSlugs.length,
    updatedAt: Date.now(),
  };
  broadcastMessage({ type: "LIVE_CRAFT_STATE_UPDATED", payload });
  if (typeof targetTabId === "number") {
    chrome.tabs.sendMessage(targetTabId, {
      type: "LIVE_CRAFT_ANALYSIS_UPDATED",
      payload,
    }).catch(() => {});
  } else {
    const craftTabs = await chrome.tabs
      .query({
        url: [
          "https://sorare.com/nba/essence*",
          "https://sorare.com/*/nba/essence*",
        ],
      })
      .catch(() => []);
    for (const t of craftTabs) {
      if (t.id !== undefined && extractCraftRarityFromTabUrl(t.url) === rarity) {
        chrome.tabs.sendMessage(t.id, {
          type: "LIVE_CRAFT_ANALYSIS_UPDATED",
          payload,
        }).catch(() => {});
      }
    }
  }
}

async function buildLiveCraftOverlayPayload(args: {
  tabId?: number;
  tabUrl?: string;
  requestedRarity?: Rarity;
  loadPoolIfMissing?: boolean;
  forceRefreshPool?: boolean;
  useSavedOnly?: boolean;
}): Promise<LiveCraftOverlayPayload> {
  const settings = await loadSettings();
  let snapshot: LiveCraftSnapshot | null = null;
  if (args.useSavedOnly) {
    snapshot = await getSavedLiveCraftSnapshot();
  } else if (args.tabId !== undefined && isAllowedSorareUrl(args.tabUrl)) {
    snapshot = await scanLiveCraftFromTab(args.tabId);
  } else {
    snapshot = (await scanLiveCraftFromOpenTabs()) ?? (await getSavedLiveCraftSnapshot());
  }

  const rarity: Rarity =
    args.requestedRarity ??
    snapshot?.activePull?.rarity ??
    snapshot?.rarity ??
    settings.selectedRarity;
  const currency = settings.currency;
  const cacheKey = craftPoolCacheKey(rarity, currency);
  const cachedPool = args.forceRefreshPool
    ? null
    : await getCached<CraftPoolResult>(cacheKey);
  const needs = await getCachedCollectionNeedSlugs(rarity, currency);

  if (cachedPool) {
    const analysis = evaluateLiveCraftBoard(cachedPool.value.players, snapshot, {
      rules: cachedPool.value.rules,
      rarity,
      collectionNeedSlugs: needs,
      craftCostEssence: settings.craftThreshold,
      currency,
      pricedSlugs: cachedPool.value.pricedSlugs,
    });
    const payload: LiveCraftOverlayPayload = {
      snapshot,
      analysis,
      currency,
      poolStatus: "ready",
      poolCount: cachedPool.value.players.length,
      pricedCount: cachedPool.value.pricedSlugs.length,
      updatedAt: Date.now(),
    };
    broadcastMessage({ type: "LIVE_CRAFT_STATE_UPDATED", payload });
    if (args.tabId === undefined && chrome.tabs?.query) {
      const craftTabs = await chrome.tabs
        .query({
          url: [
            "https://sorare.com/nba/essence*",
            "https://sorare.com/*/nba/essence*",
          ],
        })
        .catch(() => []);
      for (const t of craftTabs) {
        if (t.id !== undefined && extractCraftRarityFromTabUrl(t.url) === rarity) {
          chrome.tabs.sendMessage(t.id, {
            type: "LIVE_CRAFT_ANALYSIS_UPDATED",
            payload,
          }).catch(() => {});
        }
      }
    }
    return payload;
  }

  const shouldLoad = Boolean(args.loadPoolIfMissing || args.forceRefreshPool);
  const flightKey = `${rarity}:${currency}`;
  const nowMs = Date.now();
  const activeBackoff = args.forceRefreshPool
    ? undefined
    : craftPoolBgFailBackoff.get(flightKey);
  const inBackoff = Boolean(activeBackoff && activeBackoff.until > nowMs);

  let poolStatus: LiveCraftOverlayPayload["poolStatus"] = inBackoff
    ? "error"
    : shouldLoad
      ? "loading"
      : "missing";
  const errMsg = inBackoff ? activeBackoff?.message : undefined;

  if (shouldLoad && !inBackoff) {
    if (args.forceRefreshPool) {
      craftPoolBgFailBackoff.delete(flightKey);
    }
    if (!craftPoolBgFetchInFlight.has(flightKey)) {
      const p = (async (): Promise<CraftPoolResult | null> => {
        try {
          const freshPool = await fetchCraftPoolResult(
            rarity,
            currency,
            Boolean(args.forceRefreshPool),
            { background: true },
          );
          craftPoolBgFailBackoff.delete(flightKey);
          await pushUpdatedLiveCraftIfCached(rarity, currency, freshPool, args.tabId);
          return freshPool;
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to load craft pool.";
          craftPoolBgFailBackoff.set(flightKey, {
            until: Date.now() + CRAFT_POOL_BG_BACKOFF_MS,
            message: msg,
          });
          const errPayload: LiveCraftOverlayPayload = {
            snapshot,
            analysis: snapshot
              ? evaluateLiveCraftBoard([], snapshot, {
                  rarity,
                  collectionNeedSlugs: needs,
                  craftCostEssence: settings.craftThreshold,
                })
              : null,
            currency,
            poolStatus: "error",
            poolCount: 0,
            pricedCount: 0,
            error: msg,
            updatedAt: Date.now(),
          };
          broadcastMessage({ type: "LIVE_CRAFT_STATE_UPDATED", payload: errPayload });
          if (args.tabId !== undefined) {
            try {
              await chrome.tabs.sendMessage(args.tabId, {
                type: "LIVE_CRAFT_ANALYSIS_UPDATED",
                payload: errPayload,
              });
            } catch {
              // Tab closed or navigated
            }
          }
          return null;
        } finally {
          craftPoolBgFetchInFlight.delete(flightKey);
        }
      })();
      craftPoolBgFetchInFlight.set(flightKey, p);
    }
  }

  const partialAnalysis = snapshot
    ? evaluateLiveCraftBoard([], snapshot, {
        rarity,
        collectionNeedSlugs: needs,
        craftCostEssence: settings.craftThreshold,
      })
    : null;
  const payload: LiveCraftOverlayPayload = {
    snapshot,
    analysis: partialAnalysis,
    currency,
    poolStatus,
    poolCount: 0,
    pricedCount: 0,
    ...(errMsg ? { error: errMsg } : {}),
    updatedAt: Date.now(),
  };
  broadcastMessage({ type: "LIVE_CRAFT_STATE_UPDATED", payload });
  return payload;
}

function mergeCurrentLineups(
  apiLineups: CurrentLineupEntry[],
  domLineups: CurrentLineupEntry[],
  openFixtureSlug: string | null = null,
): CurrentLineupEntry[] {
  // Page captures from a Game Week that is no longer open are finished lineups: drop them.
  const current = openFixtureSlug
    ? domLineups.filter((l) => !l.fixtureSlug || l.fixtureSlug === openFixtureSlug)
    : domLineups;
  return mergeApiAndDomLineups(apiLineups, current, "load");
}

/**
 * Lineups read from Sorare's own page data are authoritative for the open Game Week: they replace
 * heuristic DOM captures and the API lineups they match.
 */
function withPageLineups(base: CurrentLineupEntry[], snap: PageLineupSnapshot | null): CurrentLineupEntry[] {
  const page = openPageLineupsAsEntries(snap);
  if (page.length === 0) return base;
  const uuids = page.map((p) => p.sorareLineupId ?? "").filter(Boolean);
  const keep = base.filter((b) => b.source !== "dom" && b.source !== "page" && !uuids.some((u) => b.id.endsWith(u)));
  return [...page, ...keep];
}

/** Page lineups with a rank, as history records (field size comes from the page). */
function pageLineupsForHistory(lineups: PageLineup[]): CurrentLineupEntry[] {
  return lineups
    .filter((l) => l.rank != null && l.leaderboardSlug)
    .map((l) => ({
      id: l.id,
      name: l.name,
      leaderboardSlug: l.leaderboardSlug,
      leaderboardName: l.leaderboardName,
      draft: false,
      cardSlugs: l.cardSlugs,
      captainCardSlug: null,
      source: "page" as const,
      rank: l.rank,
      score: l.score,
      totalEntries: l.totalEntries,
      final: l.fixtureState === "closed",
      ...(l.endDate && Number.isFinite(Date.parse(l.endDate)) ? { weekEndMs: Date.parse(l.endDate) } : {}),
    }));
}

async function readStoredDomLineups(): Promise<CurrentLineupEntry[]> {
  try {
    const raw = await chrome.storage.local.get(DETECTED_LINEUPS_KEY);
    const list = raw[DETECTED_LINEUPS_KEY];
    if (!Array.isArray(list)) return [];
    return keepRealDomLineups(list as CurrentLineupEntry[], Date.now());
  } catch {
    return [];
  }
}

const PRO_PROGRESS_KEY = "pro_progress_history_v1";

async function loadProProgressHistory(): Promise<ProProgressRecord[]> {
  const stored = await chrome.storage.local.get(PRO_PROGRESS_KEY);
  const list = stored[PRO_PROGRESS_KEY];
  return Array.isArray(list) ? (list as ProProgressRecord[]) : [];
}

const enqueueProHistory = createSerialQueue();

/** Changes the saved lineup history, one job at a time. Returns true when something changed. */
function updateProHistory(change: (history: ProProgressRecord[]) => ProProgressRecord[]): Promise<boolean> {
  return enqueueProHistory(async () => {
    const before = await loadProProgressHistory();
    const next = change(before);
    if (JSON.stringify(next) === JSON.stringify(before)) return false;
    await chrome.storage.local.set({ [PRO_PROGRESS_KEY]: next });
    return true;
  });
}

/** Keeps each Pro lineup's latest rank / score per Game Week (local only) for the progress tracker. */
async function recordProProgress(lineups: CurrentLineupEntry[], benchmarks: LeaderboardBenchmark[]): Promise<void> {
  if (!lineups.some((l) => l.rank != null)) return;
  const changed = await updateProHistory((history) =>
    mergeProProgressHistory(history, lineups, benchmarks, Date.now()),
  );
  if (changed) scheduleAutoCloudSync();
}

type GalleryFetchScope = "all" | "pro" | "set";
const inFlightGalleryByKey = new Map<
  string,
  { scope: GalleryFetchScope; promise: Promise<GalleryResult | null> }
>();

/**
 * Incrementally fetches newly acquired card slugs via `anyCards(slugs:)` and merges them
 * directly into the cached gallery so purchases/crafts/pack pulls appear in <1s without
 * triggering a full paginated gallery rescan.
 */
async function hydrateNewCardsIntoCachedGallery(
  cleanUser: string,
  candidateSlugs: string[],
  reason: "purchase" | "claim" | "craft",
): Promise<boolean> {
  const cacheKey = `${GALLERY_CACHE_PREFIX}:${cleanUser}`;
  const cached = await getCached<GalleryResult>(cacheKey).catch(() => null);
  if (!cached?.value) return false;

  const known = new Set<string>();
  for (const c of cached.value.cards) known.add(c.slug.toLowerCase());
  for (const c of cached.value.commonCards ?? []) known.add(c.slug.toLowerCase());

  const missingSlugs = Array.from(
    new Set(
      candidateSlugs
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.length > 0 && !known.has(s)),
    ),
  ).slice(0, 20);
  if (missingSlugs.length === 0) return false;

  let fetched: GalleryCard[] = [];
  try {
    fetched = await sorareClient.fetchCardsBySlugs(missingSlugs);
  } catch {
    return false;
  }
  if (fetched.length === 0) return false;

  const seasonStats = await fetchPlayerSeasonStats().catch(() => ({}));
  const annotated = await applySealedOverrides(
    annotateSeasonActivity(fetched, seasonStats),
    Date.now(),
  );

  const proMap = new Map(cached.value.cards.map((c) => [c.slug.toLowerCase(), c] as const));
  const commonMap = new Map(
    (cached.value.commonCards ?? []).map((c) => [c.slug.toLowerCase(), c] as const),
  );
  const addedPlayerNames: string[] = [];

  for (const card of annotated) {
    const slugLower = card.slug.toLowerCase();
    const isCommon = card.rarity === "common";
    if (isCommon) {
      if (!commonMap.has(slugLower)) addedPlayerNames.push(card.playerName);
      commonMap.set(slugLower, card);
    } else {
      if (!proMap.has(slugLower)) addedPlayerNames.push(card.playerName);
      proMap.set(slugLower, card);
    }
  }
  if (addedPlayerNames.length === 0) return false;

  const updatedGallery: GalleryResult = {
    ...cached.value,
    cards: Array.from(proMap.values()),
    commonCards: Array.from(commonMap.values()),
    fetchedAt: Date.now(),
    fromCache: false,
  };
  await setCached(cacheKey, updatedGallery);
  await syncOverlayLookup(updatedGallery.cards, updatedGallery.commonCards ?? [], updatedGallery.username, true);
  broadcastMessage({
    type: "GALLERY_UPDATED",
    gallery: updatedGallery,
    addedPlayerNames: Array.from(new Set(addedPlayerNames)).slice(0, 6),
    reason,
  });
  return true;
}

async function fetchGalleryForLineups(
  username: string,
  forceRefresh = false,
  cacheOnly = false,
  requestedScope: GalleryFetchScope = "all",
  automatic = false,
): Promise<GalleryResult | null> {
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser) {
    if (cacheOnly) return null;
    throw new Error("Enter a Sorare username or slug first.");
  }

  const cacheKey = `${GALLERY_CACHE_PREFIX}:${cleanUser}`;
  const staleFloorSnapshot = await getCached<GalleryResult>(cacheKey).catch(() => null);
  if (!forceRefresh) {
    const cached = staleFloorSnapshot;
    // The website loads Pro and Set cards apart: a group that was never loaded is not in the saved copy.
    const lacksPool =
      !cacheOnly && requestedScope !== "all" && cached?.value.poolFetchedAt?.[requestedScope] === 0;
    if (cached && !lacksPool) {
      void syncOverlayLookup(cached.value.cards, cached.value.commonCards ?? [], cached.value.username);
      const [domLineups, , pageLineups] = await Promise.all([
        readStoredDomLineups(),
        syncSealedStatesFromOpenTabs(),
        syncLineupsFromOpenTabs(cleanUser),
      ]);
      const cachedOpenGw = selectOpenGameWeek(cached.value.fixtures, Date.now());
      return {
        ...cached.value,
        cards: await applySealedOverrides(cached.value.cards, cached.value.fetchedAt),
        currentLineups: withPageLineups(
          mergeCurrentLineups(
            cached.value.currentLineups ?? [],
            domLineups,
            cachedOpenGw?.fixture.slug ?? null,
          ),
          pageLineups,
        ),
        pageLineups,
        fromCache: true,
      };
    }
    if (cacheOnly) {
      return null;
    }
  }

  // Decide effective scope: preserve the other side only when it is cached and < 60 min old.
  const snapVal = staleFloorSnapshot?.value;
  const snapPoolAt = snapVal ? (snapVal.poolFetchedAt ?? { pro: snapVal.fetchedAt, set: snapVal.fetchedAt }) : null;
  const snapAgeMs = snapPoolAt ? Date.now() - snapPoolAt[requestedScope === "pro" ? "set" : "pro"] : Infinity;
  let effectiveScope: GalleryFetchScope = requestedScope;
  if (IS_WEB) {
    // A signed-in manager has 45 requests a minute there: load only the cards on screen.
  } else if (
    requestedScope === "pro" &&
    (!snapVal || (snapVal.commonCards ?? []).length === 0 || snapAgeMs > SCOPED_PRESERVE_MAX_AGE_MS)
  ) {
    effectiveScope = "all";
  } else if (
    requestedScope === "set" &&
    (!snapVal || snapVal.cards.length === 0 || snapAgeMs > SCOPED_PRESERVE_MAX_AGE_MS)
  ) {
    effectiveScope = "all";
  }

  // Coalesce duplicate concurrent live loads when an in-flight scan already covers the requested scope.
  const existingFlight = inFlightGalleryByKey.get(cacheKey);
  if (
    existingFlight &&
    (existingFlight.scope === "all" || existingFlight.scope === effectiveScope)
  ) {
    return existingFlight.promise;
  }
  // Starting now would cancel the load the player asked for.
  if (existingFlight && automatic) return null;

  const task = (async (): Promise<GalleryResult | null> => {
    await loadSettings();
    await assertNoCooldown();

    const controller = startDomainScan("gallery");
    const startedAt = Date.now();

    const scopeLabel =
      effectiveScope === "pro"
        ? "Pro cards"
        : effectiveScope === "set"
          ? "Set cards"
          : "NBA gallery (Pro + Common)";

    broadcastProgress({
      phase: "collections",
      completed: 0,
      total: 0,
      message: `Loading ${cleanUser}'s ${scopeLabel}, live cutoffs & ESPN injuries...`,
    });

    const cachedClosedFixture =
      snapVal?.fixtures?.find((f) => f.aasmState === "closed") ?? null;
    const benchmarkCacheKey = cachedClosedFixture
      ? `${BENCHMARKS_CACHE_PREFIX}:${cachedClosedFixture.slug}:limited`
      : null;
    const cachedBmEntry = benchmarkCacheKey
      ? await getCached<LeaderboardBenchmark[]>(benchmarkCacheKey, BENCHMARKS_CACHE_TTL_MS).catch(
          () => null,
        )
      : null;

    let loadSteps = 0;
    // Run independent non-Sorare work (ESPN season stats + local tab readers + persisted ledger) in parallel with Sorare GraphQL.
    const [
      {
        cards: fetchedProCards,
        commonCards: fetchedCommonCards,
        fixtures,
        currentLineups: fetchedCurrentLineups,
        leaderboardBenchmarks,
        partialOf: fetchedPartialOf,
      },
      domLineups,
      pageLineups,
      seasonStats,
      ,
      persistedLedger,
    ] = await Promise.all([
      sorareClient.fetchUserGalleryAndFixtures(cleanUser, controller.signal, {
        scope: effectiveScope,
        cachedFixtures: snapVal?.fixtures,
        cachedBenchmarks: cachedBmEntry?.value ?? snapVal?.leaderboardBenchmarks,
        cachedClosedFixtureSlug: cachedClosedFixture?.slug ?? null,
        expectedCounts: snapVal
          ? { pro: snapVal.cards.length, common: (snapVal.commonCards ?? []).length }
          : null,
        onProgress: (p) => {
          loadSteps = p.total;
          if (!controller.signal.aborted) {
            broadcastProgress({
              phase: "collections",
              completed: p.completed,
              total: p.total,
              message: p.message,
            });
          }
        },
      }),
      readStoredDomLineups(),
      syncLineupsFromOpenTabs(cleanUser),
      fetchPlayerSeasonStats().catch(() => ({})),
      syncSealedStatesFromOpenTabs().catch(() => undefined),
      loadWrappedLedger(cleanUser).catch(() => null),
    ]);

    const cards =
      effectiveScope === "set" && snapVal ? snapVal.cards : fetchedProCards;
    const commonCards =
      effectiveScope === "pro" && snapVal ? (snapVal.commonCards ?? []) : fetchedCommonCards;
    const currentLineups =
      effectiveScope === "set" && snapVal
        ? (snapVal.currentLineups ?? [])
        : fetchedCurrentLineups;

    const freshClosedFixture = fixtures.find((f) => f.aasmState === "closed") ?? null;
    if (freshClosedFixture && leaderboardBenchmarks.length > 0) {
      void setCached(
        `${BENCHMARKS_CACHE_PREFIX}:${freshClosedFixture.slug}:limited`,
        leaderboardBenchmarks,
        BENCHMARKS_CACHE_TTL_MS,
      ).catch(() => {});
    }

    if (!controller.signal.aborted) {
      broadcastProgress({
        phase: "collections",
        completed: Math.max(0, loadSteps - 1),
        total: loadSteps,
        message: "Syncing ESPN schedule & injuries...",
      });
    }
    // Count ESPN games inside the opened Game Week (cutoff -> end), not a rolling window.
    const openGw = selectOpenGameWeek(fixtures, Date.now());
    const external = await fetchExternalNbaContext(
      openGw ? { startIso: openGw.fixture.cutOffDate, endIso: openGw.fixture.endDate } : null,
    );

    const prevCardBySlug = new Map<string, GalleryCard>(
      (staleFloorSnapshot?.value.cards ?? []).map((c) => [c.slug, c] as const),
    );
    const ledgerAcqBySlug = new Map(
      (persistedLedger?.acquisitions ?? []).map((a) => [a.cardSlug, a] as const),
    );
    const mergedFloorCards = cards.map((card) => {
      const prev = prevCardBySlug.get(card.slug);
      if (
        prev &&
        (typeof prev.lowestAskCents === "number" ||
          typeof prev.auctionBidCents === "number" ||
          prev.floorCheckedAtMs !== undefined)
      ) {
        return {
          ...card,
          lowestAskCents: prev.lowestAskCents ?? card.lowestAskCents ?? null,
          lowestAskCurrency:
            prev.lowestAskCurrency ??
            (typeof prev.lowestAskCents === "number"
              ? staleFloorSnapshot?.value.floorsCurrency
              : undefined),
          lowestAskCardSlug: prev.lowestAskCardSlug ?? card.lowestAskCardSlug ?? null,
          ...pickFloorCheck(prev),
          auctionBidCents: prev.auctionBidCents ?? card.auctionBidCents ?? null,
          auctionBidCurrency:
            prev.auctionBidCurrency ??
            (typeof prev.auctionBidCents === "number"
              ? staleFloorSnapshot?.value.floorsCurrency
              : undefined),
        };
      }
      const acq = ledgerAcqBySlug.get(card.slug);
      if (acq && typeof acq.currentFloorCents === "number" && acq.currentFloorCents > 0) {
        return {
          ...card,
          lowestAskCents: acq.currentFloorCents,
          lowestAskCurrency: acq.currency,
          ...pickFloorCheck(acq),
        };
      }
      return card;
    });

    const fetchedAt = Date.now();
    // Players with no NBA game this season (L10 from last season) are never suggested or "hot".
    const annotatedProCards = await applySealedOverrides(
      annotateSeasonActivity(mergedFloorCards, seasonStats),
      fetchedAt,
    );
    const result: GalleryResult = {
      username: cleanUser,
      cards: annotatedProCards,
      commonCards: await withoutScrapped(
        annotateSeasonActivity(commonCards, seasonStats),
        effectiveScope === "pro" && snapPoolAt ? snapPoolAt.set : startedAt,
      ),
      partialOf: {
        pro: effectiveScope === "set" ? snapVal?.partialOf?.pro : fetchedPartialOf.pro,
        common: effectiveScope === "pro" ? snapVal?.partialOf?.common : fetchedPartialOf.common,
      },
      fixtures,
      currentLineups: withPageLineups(
        mergeCurrentLineups(currentLineups, domLineups, openGw?.fixture.slug ?? null),
        pageLineups,
      ),
      leaderboardBenchmarks,
      pageLineups,
      injuriesByName: external.injuriesByName,
      gamesPerTeam: external.gamesPerTeam,
      scheduleByTeam: external.scheduleByTeam,
      nbaFeed: external.nbaFeed,
      ...(staleFloorSnapshot?.value.floorsCurrency
        ? { floorsCurrency: staleFloorSnapshot.value.floorsCurrency }
        : {}),
      fxEurToUsd: getLiveEurToUsdRate(),
      fetchedAt,
      poolFetchedAt: {
        pro: effectiveScope === "set" ? (snapPoolAt?.pro ?? 0) : fetchedAt,
        set: effectiveScope === "pro" ? (snapPoolAt?.set ?? 0) : fetchedAt,
      },
      fromCache: false,
    };

    if (!controller.signal.aborted) {
      // Fresh API lineups supersede stored page captures (they may predate edits made
      // while the panel was closed); later page syncs start from a clean slate.
      if (currentLineups.some((l) => l.source !== "dom")) {
        await chrome.storage.local.set({ [DETECTED_LINEUPS_KEY]: [] });
      }
      await setCached(cacheKey, result);
      await saveSetCardPool({
        username: result.username,
        commonCards: result.commonCards ?? [],
        injuriesByName: result.injuriesByName,
        scheduleByTeam: result.scheduleByTeam,
        projectionFromDay: projectionFromDay(result.fixtures, Date.now()),
      });
      await saveAlertSnapshot({
        cards: result.cards,
        currentLineups: result.currentLineups,
        fixtures: result.fixtures,
        currency: (await loadSettings()).currency,
        injuriesByName: result.injuriesByName,
        gamesPerTeam: result.gamesPerTeam,
      });
      await syncOverlayLookup(result.cards, result.commonCards ?? [], result.username, true);
      await recordProProgress(
        [...currentLineups, ...pageLineupsForHistory(pageLineups?.lineups ?? [])],
        leaderboardBenchmarks ?? [],
      );
      void galleryLive.noteLoaded(cleanUser, effectiveScope, startedAt).catch(() => {});
      broadcastProgress({
        phase: "done",
        completed: 1,
        total: 1,
        message: "Lineup data ready",
      });
    }

    return result;
  })();

  inFlightGalleryByKey.set(cacheKey, { scope: effectiveScope, promise: task });
  const cleanup = () => {
    const cur = inFlightGalleryByKey.get(cacheKey);
    if (cur && cur.promise === task) {
      inFlightGalleryByKey.delete(cacheKey);
    }
  };
  task.then(cleanup, cleanup);
  return task;
}

/** The cards to price. A load that is still running is awaited: its new cards must not be overwritten. */
async function galleryForPricing(cleanUser: string): Promise<GalleryResult | null> {
  await inFlightGalleryByKey.get(`${GALLERY_CACHE_PREFIX}:${cleanUser}`)?.promise.catch(() => null);
  return (await fetchGalleryForLineups(cleanUser, false, true)) ?? (await fetchGalleryForLineups(cleanUser, false, false));
}

/** The part of a saved price that says when it was checked and whether it still counts. */
function pickFloorCheck(
  source: GalleryCard | CardOwnershipRecord,
): Pick<GalleryCard, "floorCheckedAtMs" | "floorSeenAtMs" | "floorIsOwnListing"> {
  return {
    floorCheckedAtMs: source.floorCheckedAtMs,
    floorSeenAtMs: source.floorSeenAtMs,
    floorIsOwnListing: source.floorIsOwnListing,
  };
}

/**
 * Prices the specified Pro rarities on `gallery`, caches the updated gallery (preserving existing
 * floor values across all other rarities), and saves a portfolio value dot. A checked card without
 * a listing keeps its old price as "last seen", which no total counts.
 */
async function priceGalleryRaritiesAndRecordSnapshots(
  gallery: GalleryResult,
  cleanUser: string,
  rarities: Rarity[],
  currency: Currency,
  signal?: AbortSignal,
): Promise<{ updatedGallery: GalleryResult }> {
  let workingCards = gallery.cards;
  const ownSlugs = new Set(gallery.cards.map((c) => c.slug));
  const rarityLabels = rarities.map((r) => r.replace("_", " "));
  for (const [index, targetRarity] of rarities.entries()) {
    if (signal?.aborted) break;
    const { prices: priceMap, checkedKeys } = await sorareClient.priceGalleryCards(
      workingCards,
      targetRarity,
      currency,
      signal,
      (done, total) =>
        broadcastProgress({
          phase: "market",
          completed: done,
          total,
          message: `Checking ${rarityLabels[index]} prices: team ${Math.min(done, total - 1)} of ${total - 1}...`,
        }),
    );
    if (signal?.aborted) break;
    const checkedAtMs = Date.now();
    workingCards = workingCards.map((card) => {
      if (card.rarity !== targetRarity) return card;
      const exactKey = buildMarketPriceKey(card.playerSlug, targetRarity, card.seasonYear);
      const anyKey = buildMarketPriceKey(card.playerSlug, targetRarity, null);
      if (!checkedKeys.has(exactKey)) return card;
      const mp = priceMap[exactKey] ?? priceMap[anyKey];
      const hasAsk = typeof mp?.instantBuyCents === "number";
      const hasBid = typeof mp?.auctionBidCents === "number";
      const askSlug = hasAsk ? (mp.instantBuyCardSlug ?? null) : null;
      return {
        ...card,
        lowestAskCents: hasAsk ? mp.instantBuyCents : card.lowestAskCents ?? null,
        lowestAskCurrency: hasAsk ? currency : card.lowestAskCurrency,
        lowestAskCardSlug: askSlug,
        floorCheckedAtMs: checkedAtMs,
        floorSeenAtMs: hasAsk ? checkedAtMs : (card.floorSeenAtMs ?? 0),
        floorIsOwnListing: askSlug !== null && ownSlugs.has(askSlug),
        auctionBidCents: hasBid ? mp.auctionBidCents : card.auctionBidCents ?? null,
        auctionBidCurrency: hasBid ? currency : card.auctionBidCurrency,
      };
    });
  }

  const fxRate = getLiveEurToUsdRate();
  const updatedGallery: GalleryResult = {
    ...gallery,
    cards: workingCards,
    commonCards: await withoutScrapped(
      gallery.commonCards ?? [],
      gallery.poolFetchedAt?.set ?? gallery.fetchedAt,
    ),
    floorsCurrency: currency,
    fxEurToUsd: fxRate,
    fetchedAt: Date.now(),
    fromCache: false,
  };
  if (!signal?.aborted) {
    await setCached(`${GALLERY_CACHE_PREFIX}:${cleanUser}`, updatedGallery);
    await recordGalleryPortfolioSnapshots({
      cards: workingCards,
      username: cleanUser,
      ownerUsername: (await loadSettings()).username,
      currency,
      eurToUsd: fxRate,
    });
  }
  return { updatedGallery };
}

/** Projects a persisted `WrappedActivityLedger` + gallery floors into `PortfolioPnlResult`. */
function buildPortfolioPnlResultFromLedger(args: {
  cleanUser: string;
  rarity: PortfolioRarityScope;
  currency: Currency;
  gallery: GalleryResult | null;
  ledger: WrappedActivityLedger;
  fxRate: number;
  updatedGallery: GalleryResult | null;
}): PortfolioPnlResult {
  const { cleanUser, rarity, currency, gallery, ledger, fxRate, updatedGallery } = args;
  const galleryCards = gallery?.cards ?? [];
  const targetCards =
    rarity === "all"
      ? galleryCards.filter((c) => c.rarity !== "common")
      : galleryCards.filter((c) => c.rarity === rarity);

  const floorBySlug = new Map<string, number>();
  for (const c of targetCards) {
    const convertedFloor = convertCardPriceCents(
      getLiveFloorCents(c),
      c.lowestAskCurrency ?? gallery?.floorsCurrency,
      currency,
      fxRate,
    );
    if (convertedFloor !== null && convertedFloor > 0) {
      floorBySlug.set(c.slug, convertedFloor);
    }
  }

  const mergedBySlug = new Map(ledger.acquisitions.map((a) => [a.cardSlug, a] as const));
  const sourceAcqList =
    targetCards.length > 0
      ? targetCards
          .map((c) => mergedBySlug.get(c.slug))
          .filter((r): r is NonNullable<typeof r> => Boolean(r))
      : ledger.acquisitions.filter((r) =>
          rarity === "all" ? r.rarity !== "common" : r.rarity === rarity,
        );

  const scopedRecords = sourceAcqList.map((r) => {
    const liveFloor = floorBySlug.get(r.cardSlug);
    const acquiredPriceCents = convertCardPriceCents(
      r.acquiredPriceCents,
      r.currency,
      currency,
      fxRate,
    );
    const fallbackFloor = convertCardPriceCents(
      getLiveFloorCents({ lowestAskCents: r.currentFloorCents, ...pickFloorCheck(r) }),
      r.currency,
      currency,
      fxRate,
    );
    return {
      ...r,
      acquiredPriceCents,
      // A loaded gallery knows best: no counted price there means no price today.
      currentFloorCents: liveFloor ?? (targetCards.length > 0 ? null : fallbackFloor),
      currency,
    };
  });

  const scopedSales = (
    rarity === "all"
      ? (ledger.sales ?? []).filter((s) => s.rarity !== "common")
      : (ledger.sales ?? []).filter((s) => s.rarity === rarity)
  ).map((s) => ({
    ...s,
    priceCents: convertCurrencyCents(s.priceCents, s.currency, currency, fxRate),
    currency,
  }));

  const scopedDeals: AccountDealRecord[] = (
    rarity === "all"
      ? (ledger.deals ?? []).filter((d) => d.rarity !== "common")
      : (ledger.deals ?? []).filter((d) => d.rarity === rarity)
  ).map((d) => ({
    ...d,
    priceCents: convertCurrencyCents(d.priceCents, d.currency, currency, fxRate),
    currency,
  }));

  const cashFlow: AccountCashFlowSummary | null = ledger.cashFlow
    ? {
        ...ledger.cashFlow,
        depositedCents: convertCurrencyCents(
          ledger.cashFlow.depositedCents,
          ledger.cashFlow.currency,
          currency,
          fxRate,
        ),
        withdrawnCents: convertCurrencyCents(
          ledger.cashFlow.withdrawnCents,
          ledger.cashFlow.currency,
          currency,
          fxRate,
        ),
        rewardsCents: convertCurrencyCents(
          ledger.cashFlow.rewardsCents,
          ledger.cashFlow.currency,
          currency,
          fxRate,
        ),
        feesCents: convertCurrencyCents(
          ledger.cashFlow.feesCents,
          ledger.cashFlow.currency,
          currency,
          fxRate,
        ),
        currency,
      }
    : null;

  const hasSyncedHistory = Boolean(
    ledger.lastSyncedAtMs ||
      ledger.acquisitions.length > 0 ||
      (ledger.deals?.length ?? 0) > 0,
  );

  return {
    username: cleanUser,
    rarity,
    currency,
    records: scopedRecords,
    scannedCards: scopedRecords.length,
    totalGalleryCardsInScope: targetCards.length,
    accountCreatedAtMs: ledger.accountCreatedAtMs ?? null,
    sales: scopedSales,
    deals: scopedDeals,
    tradesTruncated: Boolean(ledger.tradesTruncated),
    cashFlow,
    updatedGallery,
    hasSyncedHistory,
    lastSyncedAtMs: ledger.lastSyncedAtMs ?? null,
    fxEurToUsd: fxRate,
    fetchedAtMs: Date.now(),
  };
}

interface RarityOverlayBucket {
  ownedPlayerSlugs: string[];
  firstOwnerPlayerSlugs: string[];
  hotByPlayerSlug: Record<string, string>;
}

function buildRarityOverlayBucket(cards: GalleryCard[]): RarityOverlayBucket {
  const ownedPlayerSlugs = [...new Set(cards.map((c) => c.playerSlug))];
  const firstOwnerPlayerSlugs = [
    ...new Set(cards.filter((c) => c.isFirstOwner).map((c) => c.playerSlug)),
  ];
  const hotByPlayerSlug: Record<string, string> = {};
  for (const c of cards) {
    if (hotByPlayerSlug[c.playerSlug]) continue;
    if (isInactiveThisSeason(c)) continue;
    const shift = evaluateStarTierShift(c.l10, c.l5, { starCost: c.starCost });
    if (shift.direction === "value_lock" && shift.label) {
      hotByPlayerSlug[c.playerSlug] = shift.label;
    } else if (c.l5 !== null && c.l10 !== null && c.l5 - c.l10 >= 3.5) {
      hotByPlayerSlug[c.playerSlug] = `+${(c.l5 - c.l10).toFixed(1)} 🔥`;
    }
  }
  return { ownedPlayerSlugs, firstOwnerPlayerSlugs, hotByPlayerSlug };
}

async function syncOverlayLookup(
  cards: GalleryCard[],
  commonCards: GalleryCard[] = [],
  scannedUsername?: string,
  pruneStaleTags = false,
): Promise<void> {
  try {
    const settings = await loadSettings();
    let activeTags = settings.cardTags ?? {};
    const cleanScannedUser = (scannedUsername ?? "").trim().toLowerCase();

    // Reconcile local cardTags when a fresh full Pro gallery scan confirms cards were sold/burned.
    if (
      pruneStaleTags &&
      cleanScannedUser &&
      cleanScannedUser === settings.username &&
      // Looking at another manager must not delete the signed-in manager's tags here and in the cloud.
      (!settings.cloudSyncUsername || settings.cloudSyncUsername === cleanScannedUser) &&
      cards.length > 0 &&
      Object.keys(activeTags).length > 0
    ) {
      const ownedProSlugs = new Set(cards.map((c) => c.slug.toLowerCase()));
      const ownedOnly = (tags: Record<string, CardTag>): Record<string, CardTag> =>
        Object.fromEntries(Object.entries(tags).filter(([slug]) => ownedProSlugs.has(slug.toLowerCase())));
      if (Object.keys(ownedOnly(activeTags)).length < Object.keys(activeTags).length) {
        const updated = await saveSettings((latest) => ({ cardTags: ownedOnly(latest.cardTags ?? {}) }));
        activeTags = updated.cardTags ?? {};
        broadcastMessage({ type: "SETTINGS_CHANGED", settings: { cardTags: activeTags } });
      }
    }

    const combined = [...cards, ...commonCards];
    const proBucket = buildRarityOverlayBucket(cards);
    const byRarity: Record<string, RarityOverlayBucket> = {};
    const grouped = new Map<string, GalleryCard[]>();
    for (const c of combined) {
      const list = grouped.get(c.rarity) ?? [];
      list.push(c);
      grouped.set(c.rarity, list);
    }
    for (const [r, list] of grouped.entries()) {
      byRarity[r] = buildRarityOverlayBucket(list);
    }

    const byCardSlug: Record<string, { rarity: string; isFirstOwner: boolean; sealed: boolean; hotLabel?: string }> = {};
    for (const c of combined) {
      const shift = isInactiveThisSeason(c) ? null : evaluateStarTierShift(c.l10, c.l5, { starCost: c.starCost });
      const hotLabel =
        shift?.direction === "value_lock" && shift.label
          ? shift.label
          : !isInactiveThisSeason(c) && c.l5 !== null && c.l10 !== null && c.l5 - c.l10 >= 3.5
            ? `+${(c.l5 - c.l10).toFixed(1)} 🔥`
            : undefined;
      byCardSlug[c.slug.toLowerCase()] = {
        rarity: c.rarity,
        isFirstOwner: Boolean(c.isFirstOwner),
        sealed: Boolean(c.sealed),
        ...(hotLabel ? { hotLabel } : {}),
      };
    }

    await chrome.storage.local.set({
      [OVERLAY_LOOKUP_KEY]: {
        ownedPlayerSlugs: proBucket.ownedPlayerSlugs,
        firstOwnerPlayerSlugs: proBucket.firstOwnerPlayerSlugs,
        hotByPlayerSlug: proBucket.hotByPlayerSlug,
        byRarity,
        byCardSlug,
        ownCardTags: activeTags,
        ownUsername: settings.username ?? "",
        updatedAt: Date.now(),
      },
    });
  } catch {
    // Ignore storage quota issues
  }
}

let inFlightWatchlistCheck: Promise<WatchlistAlert[]> | null = null;

/** Throws when the market could not be read, so "no deals" always means that it was. */
async function runWatchlistCheck(forceRefresh = false, background = false): Promise<WatchlistAlert[]> {
  if (inFlightWatchlistCheck) {
    return inFlightWatchlistCheck;
  }
  const run = (async (): Promise<WatchlistAlert[]> => {
    const settings = await loadSettings();
    const rules = settings.watchlist ?? [];
    if (rules.length === 0) {
      if (chrome.action?.setBadgeText) {
        await chrome.action.setBadgeText({ text: "" });
      }
      if ((settings.watchlistAlerts?.length ?? 0) > 0) {
        await saveSettings({ watchlistAlerts: [] });
        broadcastMessage({ type: "WATCHLIST_ALERTS_UPDATED", alerts: [] });
      }
      return [];
    }

    const rarities = [...new Set(rules.map((r) => r.rarity))];
    const allListings: BargainListing[] = [];
    for (const r of rarities) {
      const instant = await fetchBargainsResult(
        r,
        "primary_instant",
        settings.currency,
        forceRefresh,
        false,
        { background },
      );
      if (instant?.listings) allListings.push(...instant.listings);
      const auctions = await fetchBargainsResult(
        r,
        "ending_auctions",
        settings.currency,
        forceRefresh,
        false,
        { background },
      );
      if (auctions?.listings) allListings.push(...auctions.listings);
    }

    const byCard = new Map<string, WatchlistAlert>();
    const now = Date.now();
    for (const listing of allListings) {
      for (const rule of rules) {
        if (listing.rarity !== rule.rarity) continue;
        if (!doesListingMatchWatchRule(listing, rule)) continue;
        if (listing.priceCents === null) continue;
        if (byCard.has(listing.cardSlug)) continue;
        byCard.set(listing.cardSlug, {
          id: `${rule.id}:${listing.cardSlug}`,
          ruleId: rule.id,
          ruleLabel: rule.label,
          cardSlug: listing.cardSlug,
          playerSlug: listing.playerSlug,
          playerName: listing.playerName,
          rarity: listing.rarity,
          priceCents: listing.priceCents,
          currency: listing.currency,
          saleType: listing.saleType,
          isPrimaryOffer: Boolean(listing.isPrimaryOffer),
          marketUrl: listing.marketUrl,
          detectedAt: now,
        });
      }
    }

    const alerts = [...byCard.values()]
      .sort((a, b) => a.priceCents - b.priceCents)
      .slice(0, 15);

    await saveSettings({ watchlistAlerts: alerts });
    // The alert tracker reports these; auctions are no Instant Buy price and stay out.
    await saveWatchlistMatches(
      allListings.filter((l) => l.saleType === "instant_buy" && byCard.has(l.cardSlug)),
    );
    if (chrome.action?.setBadgeText) {
      await chrome.action.setBadgeText({
        text: alerts.length > 0 ? String(alerts.length) : "",
      });
    }
    if (chrome.action?.setBadgeBackgroundColor) {
      await chrome.action.setBadgeBackgroundColor({ color: "#f59e0b" });
    }
    broadcastMessage({ type: "WATCHLIST_ALERTS_UPDATED", alerts });
    return alerts;
  })();
  inFlightWatchlistCheck = run;
  const clear = () => {
    if (inFlightWatchlistCheck === run) inFlightWatchlistCheck = null;
  };
  run.then(clear, clear);
  return run;
}

async function fetchBargainsResult(
  rarity: Rarity,
  mode: BargainMode,
  currency: Currency,
  forceRefresh = false,
  cacheOnly = false,
  options: { background?: boolean } = {},
): Promise<BargainsResult | null> {
  const cacheKey = `bargains_v8:${rarity}:${mode}:${currency}`;
  if (!forceRefresh) {
    const cached = await getCached<BargainsResult>(cacheKey);
    if (cached) {
      return { ...cached.value, fromCache: true };
    }
    if (cacheOnly) {
      return null;
    }
  }

  await loadSettings();
  await assertNoCooldown();

  // The 10-minute check must not stop a scan the user started, nor show a loading bar.
  const isBg = Boolean(options.background);
  const controller = isBg ? new AbortController() : startDomainScan("bargains");

  if (!isBg) {
    broadcastProgress({
      phase: "market",
      completed: 0,
      total: 1,
      message: `Scanning NBA ${rarity} marketplace for ${
        mode === "ending_auctions"
          ? "1st-owner & ending auctions"
          : mode === "primary_instant"
            ? "Sorare 1st-owner Instant Buys"
            : "underpriced deals"
      }...`,
    });
  }

  const [rawListings, seasonStats, extCtx] = await Promise.all([
    sorareClient.fetchNbaBargains(
      rarity,
      mode,
      currency,
      controller.signal,
    ),
    fetchPlayerSeasonStats().catch(() => ({})),
    fetchExternalNbaContext().catch(() => null),
  ]);
  const listings = enrichBargainListingsWithHealth(
    rawListings,
    seasonStats,
    extCtx?.injuriesByName ?? {},
  );

  const result: BargainsResult = {
    rarity,
    mode,
    currency,
    listings,
    fetchedAt: Date.now(),
    fromCache: false,
  };

  if (!controller.signal.aborted) {
    await setCached(cacheKey, result);
    if (!isBg) {
      broadcastProgress({
        phase: "done",
        completed: 1,
        total: 1,
        message: `Found ${listings.length} deals`,
      });
    }
  }

  return result;
}

async function handleMessage(
  msg: BackgroundRequest,
  sender?: chrome.runtime.MessageSender,
): Promise<BackgroundResponse<unknown>> {
  try {
    switch (msg.type) {
      case "GET_SETTINGS": {
        const settings = await loadSettings();
        return { ok: true, data: { ...settings, sorareApiKey: maskSecret(settings.sorareApiKey) } };
      }
      case "SAVE_SETTINGS": {
        const settings = await saveSettings(msg.settings);
        return { ok: true, data: { ...settings, sorareApiKey: maskSecret(settings.sorareApiKey) } };
      }
      case "GET_DETECTED_USERNAME": {
        const raw = await chrome.storage.local.get(DETECTED_USER_KEY);
        const val = typeof raw[DETECTED_USER_KEY] === "string" ? raw[DETECTED_USER_KEY] : "";
        if (val && !isValidUsernameSlug(val)) {
          await chrome.storage.local.remove(DETECTED_USER_KEY);
          return { ok: true, data: null };
        }
        return { ok: true, data: val || null };
      }
      case "DETECTED_USERNAME_FROM_CONTENT": {
        const slug =
          typeof msg.username === "string"
            ? msg.username.trim().toLowerCase()
            : "";
        if (isValidUsernameSlug(slug)) {
          const wrong = (await chrome.storage.local.get(OLD_DETECTED_USER_KEY))[OLD_DETECTED_USER_KEY];
          await chrome.storage.local.set({ [DETECTED_USER_KEY]: slug });
          const current = await loadSettings();
          // An empty name, or one that the old detection filled in by itself, follows the signed-in user.
          if (!current.usernameLockedByUser && (!current.username || current.username === wrong)) {
            await saveSettings({ username: slug });
          }
          await chrome.storage.local.remove(OLD_DETECTED_USER_KEY);
          return { ok: true, data: slug };
        }
        return { ok: true, data: "" };
      }
      case "SORARE_PAGE_CONTEXT": {
        if (typeof msg.username === "string") {
          const slug = msg.username.trim().toLowerCase();
          if (isValidUsernameSlug(slug)) {
            await chrome.storage.local.set({ [DETECTED_USER_KEY]: slug });
          }
        }
        if (msg.isCraftPage === true) {
          await chrome.storage.local.set({ [PENDING_TAB_KEY]: "craft" });
          broadcastMessage({ type: "SWITCH_TAB", tab: "craft" });
        }
        const tabId = sender?.tab?.id;
        const pageUrl = msg.url || sender?.tab?.url || "";
        if (typeof tabId === "number" && /^https:\/\/sorare\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?nba\//i.test(pageUrl)) {
          const settings = await loadSettings();
          if (settings.trackDailyTasks !== false) {
            if (/\/nba\/(play|series)(\/|$|\?)/i.test(pageUrl)) {
              void syncMissionTab(tabId);
            }
            if (/\/nba\/series(\/|$|\?)/i.test(pageUrl)) {
              void syncShopStatusFromTab(tabId);
            }
          }
        }
        return { ok: true, data: true };
      }
      case "SYNC_DAILIES_FROM_OPEN_TABS": {
        const settings = await loadSettings();
        if (settings.trackDailyTasks === false) {
          return { ok: true, data: false };
        }
        await Promise.all([
          syncAllMissionTabs().catch(() => undefined),
          syncShopStatusFromOpenTabs().catch(() => undefined),
        ]);
        return { ok: true, data: true };
      }
      case "DETECTED_WALLET_FROM_CONTENT": {
        const incoming = msg.wallet ?? {};
        const current = await loadSettings();
        const prev = current.walletBalance ?? DEFAULT_SETTINGS.walletBalance!;
        let resolvedEnergy: number | null = prev.energyAmount ?? null;
        if (
          typeof incoming.energyAmount === "number" &&
          Number.isFinite(incoming.energyAmount) &&
          incoming.energyAmount >= 0 &&
          incoming.energyAmount <= 250_000
        ) {
          const flooredEnergy = Math.floor(incoming.energyAmount);
          const existingEnergy = prev.energyAmount ?? null;
          const skipApproxEnergyClobber =
            Boolean(msg.energyApproximate) &&
            existingEnergy !== null &&
            existingEnergy >= 1000 &&
            (Math.floor(existingEnergy / 100) * 100 === flooredEnergy ||
              Math.round(existingEnergy / 100) * 100 === flooredEnergy ||
              Math.floor(existingEnergy / 1000) * 1000 === flooredEnergy);
          if (!skipApproxEnergyClobber) {
            resolvedEnergy = flooredEnergy;
          }
        }
        const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
        const energyChanged = resolvedEnergy !== (prev.energyAmount ?? null);
        const applyWallet = (wallet: WalletBalanceInfo): WalletBalanceInfo => ({
          ...wallet,
          ...(isNumber(incoming.cashAmount) ? { cashAmount: incoming.cashAmount } : {}),
          ...(typeof incoming.cashSymbol === "string" && incoming.cashSymbol
            ? { cashSymbol: incoming.cashSymbol }
            : {}),
          ...(isNumber(incoming.ethAmount) ? { ethAmount: incoming.ethAmount } : {}),
          ...(isNumber(incoming.cluesCount) ? { cluesCount: incoming.cluesCount } : {}),
          ...(energyChanged ? { energyAmount: resolvedEnergy } : {}),
          ...(isNumber(incoming.gemsAmount) ? { gemsAmount: incoming.gemsAmount } : {}),
          ...(Array.isArray(incoming.marketCredits) ? { marketCredits: incoming.marketCredits } : {}),
          ...(incoming.xpReserveByRarity
            ? { xpReserveByRarity: { ...(wallet.xpReserveByRarity ?? {}), ...incoming.xpReserveByRarity } }
            : {}),
          updatedAt: Date.now(),
        });
        const nextWallet = applyWallet(prev);
        const xpReserveChanged =
          JSON.stringify(nextWallet.xpReserveByRarity ?? {}) !==
          JSON.stringify(prev.xpReserveByRarity ?? {});
        const xpChanged = energyChanged || xpReserveChanged;
        const changed =
          xpChanged ||
          nextWallet.cashAmount !== prev.cashAmount ||
          nextWallet.cashSymbol !== prev.cashSymbol ||
          nextWallet.ethAmount !== prev.ethAmount ||
          nextWallet.cluesCount !== prev.cluesCount ||
          (nextWallet.gemsAmount ?? null) !== (prev.gemsAmount ?? null) ||
          JSON.stringify(nextWallet.marketCredits ?? []) !==
            JSON.stringify(prev.marketCredits ?? []);
        if (changed) {
          const saved = await saveSettings((latest) => ({
            walletBalance: applyWallet(latest.walletBalance ?? prev),
            ...(xpChanged && latest.energyBalance !== null ? { energyBalance: null } : {}),
          }));
          broadcastMessage({
            type: "WALLET_UPDATED",
            walletBalance: saved.walletBalance,
          });
          markGemsSpent(prev, nextWallet);
          if (xpChanged) {
            void syncAccountStateFromTabsHelper().catch(() => {});
            scheduleEssenceFollowUpSync(950);
          }
        }
        return { ok: true, data: nextWallet };
      }
      case "DETECTED_ESSENCE_FROM_CONTENT": {
        const current = await loadSettings();
        const incoming = msg.balances ?? {};
        const approximateKeys = new Set<string>(
          Array.isArray(msg.approximateKeys) ? msg.approximateKeys.map(String) : [],
        );
        const nextBalances = { ...current.essenceByRarity };
        const changedEssence: Partial<EssenceBalances> = {};
        for (const key of ["limited", "rare", "super_rare", "unique"] as const) {
          const val = incoming[key];
          if (
            typeof val === "number" &&
            Number.isFinite(val) &&
            val >= 0 &&
            val <= MAX_ESSENCE_BALANCE
          ) {
            const floored = Math.floor(val);
            const existing = nextBalances[key] ?? 0;
            const skipApproxClobber =
              approximateKeys.has(key) &&
              existing >= 1000 &&
              (Math.floor(existing / 100) * 100 === floored ||
                Math.round(existing / 100) * 100 === floored ||
                Math.floor(existing / 1000) * 1000 === floored);
            if (!skipApproxClobber && nextBalances[key] !== floored) {
              nextBalances[key] = floored;
              changedEssence[key] = floored;
            }
          }
        }
        const changed = Object.keys(changedEssence).length > 0;
        const common = incoming.common;
        const rawCommon =
          typeof common === "number" && Number.isFinite(common) && common >= 0 && common <= MAX_ESSENCE_BALANCE
            ? Math.floor(common)
            : undefined;
        const prevCommonVal = current.commonEssence ?? 0;
        const skipCommonApproxClobber =
          rawCommon !== undefined &&
          approximateKeys.has("common") &&
          prevCommonVal >= 1000 &&
          (Math.floor(prevCommonVal / 100) * 100 === rawCommon ||
            Math.round(prevCommonVal / 100) * 100 === rawCommon ||
            Math.floor(prevCommonVal / 1000) * 1000 === rawCommon);
        const nextCommon = skipCommonApproxClobber ? undefined : rawCommon;
        const commonChanged = nextCommon !== undefined && nextCommon !== current.commonEssence;
        if (changed || commonChanged) {
          const deltasByRarity = computeEssenceDeltas(
            current.essenceByRarity,
            nextBalances,
            prevCommonVal,
            nextCommon ?? prevCommonVal,
          );
          await saveSettings((latest) => ({
            ...(changed ? { essenceByRarity: { ...latest.essenceByRarity, ...changedEssence } } : {}),
            ...(commonChanged ? { commonEssence: nextCommon } : {}),
          }));
          await removeScrappedCards(approximateKeys.has("common") ? undefined : nextCommon).catch(() => {});
          markEssenceChange(changed && hasProEssence(current), commonChanged && current.commonEssence !== undefined);
          if (current.username) {
            void recordEssenceBalancesToLedger(
              current.username,
              {
                ...nextBalances,
                ...(nextCommon !== undefined ? { common: nextCommon } : {}),
              },
              "balance_sync",
            ).catch(() => {});
          }
          broadcastMessage({
            type: "ESSENCE_UPDATED",
            essenceByRarity: nextBalances,
            ...(commonChanged ? { commonEssence: nextCommon } : {}),
            deltasByRarity,
          });
          // Pull exact Apollo CardShardsChest counts immediately + after animation settles
          void syncAccountStateFromTabsHelper().catch(() => {});
          scheduleEssenceFollowUpSync(950);
        }
        return { ok: true, data: nextBalances };
      }
      case "DETECTED_COLLECT_QUESTS_FROM_CONTENT": {
        const current = await loadSettings();
        const incomingProgress = msg.progress as LiveCollectQuestProgress | undefined;
        let questIncreased = false;
        if (incomingProgress?.quests && incomingProgress.rarity) {
          const cleanUser = (incomingProgress.username ?? current.username ?? "").trim().toLowerCase();
          if (cleanUser) {
            const prev = await getLiveCollectQuestProgress(cleanUser, incomingProgress.rarity);
            for (const [qId, entry] of Object.entries(incomingProgress.quests)) {
              const oldCur = prev?.quests?.[qId]?.current ?? -1;
              if (entry && typeof entry.current === "number" && oldCur >= 0 && entry.current > oldCur) {
                questIncreased = true;
                break;
              }
            }
          }
        }
        const saved = await upsertLiveCollectQuestProgress(incomingProgress!, current.username);
        if (saved) {
          broadcastMessage({
            type: "COLLECT_QUESTS_UPDATED",
            progress: saved,
          });
          if (questIncreased) {
            await invalidateUserCollectionCache(current.username);
            void markGalleryChanged("pro").catch(() => {});
            void syncAccountStateFromTabsHelper().catch(() => {});
            scheduleEssenceFollowUpSync(950);
            broadcastMessage({
              type: "ACCOUNT_ACTIVITY_DETECTED",
              reason: "collect_progress",
              ts: Date.now(),
            });
          }
        }
        return { ok: true, data: saved };
      }
      case "DETECTED_LINEUPS_FROM_CONTENT": {
        const rawList = Array.isArray(msg.lineups) ? msg.lineups : [];
        const sanitized: CurrentLineupEntry[] = rawList
          .slice(0, 12)
          .filter(
            (item): item is CurrentLineupEntry =>
              Boolean(item) &&
              typeof item === "object" &&
              typeof item.id === "string" &&
              typeof item.leaderboardName === "string",
          )
          .map((item) => ({
            id: item.id.slice(0, 80),
            name: String(item.name || item.leaderboardName).slice(0, 60),
            leaderboardSlug: String(item.leaderboardSlug || "").slice(0, 80),
            leaderboardName: String(item.leaderboardName).slice(0, 60),
            draft: Boolean(item.draft),
            cardSlugs: Array.isArray(item.cardSlugs)
              ? item.cardSlugs
                  .filter((s): s is string => typeof s === "string" && s.length > 0)
                  .slice(0, 5)
              : [],
            playerNames: Array.isArray(item.playerNames)
              ? item.playerNames
                  .filter((n): n is string => typeof n === "string" && n.length > 0)
                  .slice(0, 5)
              : [],
            captainCardSlug:
              typeof item.captainCardSlug === "string" ? item.captainCardSlug : null,
            source: "dom",
            contestKind:
              item.contestKind === "arena" || item.contestKind === "pro"
                ? item.contestKind
                : undefined,
            seasonScope:
              item.seasonScope === "in_season" || item.seasonScope === "classic"
                ? item.seasonScope
                : undefined,
            starCap:
              typeof item.starCap === "number" && item.starCap > 0 && item.starCap <= 40
                ? item.starCap
                : null,
            fixtureSlug:
              typeof item.fixtureSlug === "string" ? item.fixtureSlug.slice(0, 80) : null,
            sorareLineupId:
              typeof item.sorareLineupId === "string"
                ? item.sorareLineupId.slice(0, 64)
                : null,
            detectedAt: Date.now(),
          }));

        if (sanitized.length > 0) {
          const merged = upsertDomLineups(
            await readStoredDomLineups(),
            sanitized,
            msg.partial === true,
          );
          await chrome.storage.local.set({ [DETECTED_LINEUPS_KEY]: merged });
          broadcastMessage({
            type: "DETECTED_LINEUPS_UPDATED",
            lineups: merged,
          });
          return { ok: true, data: merged };
        }
        return { ok: true, data: sanitized };
      }
      case "SCAN_COLLECTIONS": {
        if (!msg.cacheOnly) {
          void syncAccountStateFromTabsHelper().catch(() => {});
        }
        const result = await scanUserCollections(
          msg.username,
          msg.rarity,
          msg.currency,
          msg.inSeasonOnly,
          msg.forceRefresh,
          msg.cacheOnly,
        );
        return { ok: true, data: result };
      }
      case "PRICE_COLLECTION": {
        const result = await priceCollectionsBatch(
          msg.username,
          [msg.collectionSlug],
          msg.rarity,
          msg.currency,
          msg.inSeasonOnly,
        );
        return { ok: true, data: result };
      }
      case "PRICE_TOP_COLLECTIONS": {
        const result = await priceCollectionsBatch(
          msg.username,
          Array.isArray(msg.collectionSlugs)
            ? msg.collectionSlugs.slice(0, 60)
            : [],
          msg.rarity,
          msg.currency,
          msg.inSeasonOnly,
        );
        return { ok: true, data: result };
      }
      case "FETCH_CRAFT_POOL": {
        const result = await fetchCraftPoolResult(
          msg.rarity,
          msg.currency,
          msg.forceRefresh,
        );
        return { ok: true, data: result };
      }
      case "PRICE_CRAFT_CANDIDATES": {
        const result = await priceCraftCandidates(
          msg.rarity,
          msg.currency,
          msg.playerSlugs,
        );
        return { ok: true, data: result };
      }
      case "FETCH_GALLERY_FOR_LINEUPS": {
        if (!msg.cacheOnly) {
          void syncAccountStateFromTabsHelper().catch(() => {});
        }
        const scope =
          msg.scope === "pro" || msg.scope === "set" ? msg.scope : "all";
        if (msg.automatic && !msg.forceRefresh) {
          // Saved cards ask Sorare for nothing, so they do not use up the turn.
          const saved = await fetchGalleryForLineups(msg.username, false, true, scope);
          if (saved) return { ok: true, data: saved };
        }
        if (msg.automatic && !(await galleryLive.takeAutoTurn(msg.username.trim().toLowerCase()))) {
          // Too soon after the last automatic load: it runs by itself when its turn comes.
          if (msg.forceRefresh) await galleryLive.markChanged(...(scope === "all" ? (["pro", "set"] as const) : [scope]));
          return { ok: true, data: await fetchGalleryForLineups(msg.username, false, true, scope) };
        }
        const result = await fetchGalleryForLineups(
          msg.username,
          msg.forceRefresh,
          msg.cacheOnly,
          scope,
          msg.automatic,
        );
        if (result && result.cards.length > 0 && result.username) {
          void recordGalleryXpToLedger(result.username, result.cards).catch(() => {});
        }
        return { ok: true, data: result };
      }
      case "FETCH_BARGAINS": {
        const result = await fetchBargainsResult(
          msg.rarity,
          msg.mode,
          msg.currency,
          msg.forceRefresh,
          msg.cacheOnly,
        );
        return { ok: true, data: result };
      }
      case "PRICE_GALLERY_CARDS": {
        const cleanUser = msg.username.trim().toLowerCase();
        if (!cleanUser) {
          throw new Error("Enter a Sorare username or slug first.");
        }
        const gallery = await galleryForPricing(cleanUser);
        if (!gallery) {
          throw new Error("No gallery data found.");
        }
        await loadSettings();
        await assertNoCooldown();
        const controller = startDomainScan("price");

        broadcastProgress({
          phase: "market",
          completed: 0,
          total: 1,
          message: `Pricing ${cleanUser}'s ${msg.rarity} cards (lowest floor & active auctions)...`,
        });

        const { updatedGallery } = await priceGalleryRaritiesAndRecordSnapshots(
          gallery,
          cleanUser,
          [msg.rarity],
          msg.currency,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          broadcastProgress({
            phase: "done",
            completed: 1,
            total: 1,
            message: "Gallery floor asks updated",
          });
        }
        return { ok: true, data: updatedGallery };
      }
      case "APPLY_LINEUP_HIGHLIGHT": {
        const targetUrl = msg.targetUrl?.trim() || undefined;
        if (targetUrl !== undefined && !isVerifiedSorareNavUrl(targetUrl)) {
          return { ok: false, error: "Blocked disallowed highlight target." };
        }
        const autoHighlightFirst = Boolean(msg.autoHighlightFirst);
        await chrome.storage.local.set({
          [PENDING_LINEUP_HUD_KEY]: {
            playerNames: msg.playerNames,
            slots: msg.slots,
            formatLabel: msg.formatLabel,
            projectedTotal: msg.projectedTotal,
            autoHighlightFirst,
            createdAt: Date.now(),
          },
        });
        const tabs = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        const activeTab = tabs[0];
        if (activeTab?.id !== undefined) {
          const onSorare = isAllowedSorareUrl(activeTab.url);
          const needsTargetNav =
            targetUrl !== undefined && !isSameNavTarget(activeTab.url, targetUrl);
          if (!onSorare || needsTargetNav) {
            // Leave the pending HUD staged; the destination page's content script picks it up.
            await chrome.tabs.update(activeTab.id, {
              url: targetUrl ?? buildProPlayUrl(),
            });
          } else {
            const hudPayload = {
              type: "SHOW_LINEUP_CHECKLIST" as const,
              playerNames: msg.playerNames,
              slots: msg.slots,
              formatLabel: msg.formatLabel,
              projectedTotal: msg.projectedTotal,
              autoHighlightFirst,
            };
            let delivered = false;
            try {
              await chrome.tabs.sendMessage(activeTab.id, hudPayload);
              delivered = true;
            } catch {
              // Content script may be disconnected after extension reload; inject and retry once.
              try {
                if (chrome.scripting?.executeScript) {
                  await chrome.scripting.executeScript({
                    target: { tabId: activeTab.id },
                    files: ["content/sorareDetector.js"],
                  });
                  await chrome.tabs.sendMessage(activeTab.id, hudPayload);
                  delivered = true;
                }
              } catch {
                // Leave PENDING_LINEUP_HUD_KEY staged so checkPendingLineupHud() consumes it on load.
              }
            }
            if (delivered) {
              await chrome.storage.local.remove(PENDING_LINEUP_HUD_KEY);
            }
          }
        }
        return { ok: true, data: true };
      }
      case "OPEN_DASHBOARD_TAB": {
        const dashUrl = chrome.runtime.getURL(
          `sidepanel.html?view=dashboard${msg.targetTab ? `&tab=${encodeURIComponent(msg.targetTab)}` : ""}`,
        );
        await chrome.tabs.create({ url: dashUrl });
        return { ok: true, data: true };
      }
      case "CANCEL_SCAN": {
        cancelActiveScan();
        broadcastProgress({
          phase: "idle",
          completed: 0,
          total: 0,
          message: "Scan cancelled",
        });
        return { ok: true, data: true };
      }
      case "RELOAD_EXTENSION": {
        chrome.runtime.reload();
        return { ok: true, data: true };
      }
      case "OPEN_URL_IN_ACTIVE_TAB": {
        if (!isAllowedNavTargetUrl(msg.url)) {
          return { ok: false, error: "Blocked disallowed navigation target." };
        }
        // From the full-tab view the active tab is this extension: open a new tab, never replace it.
        if (sender?.tab && sender.url?.startsWith(chrome.runtime.getURL(""))) {
          await chrome.tabs.create({ url: msg.url });
          return { ok: true, data: true };
        }
        const tabs = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        const activeTab = tabs[0];
        if (activeTab?.id !== undefined) {
          await chrome.tabs.update(activeTab.id, { url: msg.url });
        } else {
          await chrome.tabs.create({ url: msg.url });
        }
        return { ok: true, data: true };
      }
      case "CLEAR_CACHE": {
        await clearAllCache();
        return { ok: true, data: true };
      }
      case "GET_STORAGE_USAGE": {
        const allData = await chrome.storage.local.get(null);
        const jsonBytes = (val: unknown): number => {
          try {
            return new TextEncoder().encode(JSON.stringify(val ?? null)).length;
          } catch {
            return 0;
          }
        };
        let historyBytes = 0;
        let cacheBytes = 0;
        let fallbackTotalBytes = 0;
        for (const [k, v] of Object.entries(allData)) {
          const size = jsonBytes(v);
          fallbackTotalBytes += size;
          if (LOCAL_HISTORY_STORAGE_KEYS.includes(k)) historyBytes += size;
          else if (k.startsWith("jamassist_cache:")) cacheBytes += size;
        }
        let bytesInUse = fallbackTotalBytes;
        if (typeof chrome.storage.local.getBytesInUse === "function") {
          try {
            bytesInUse = await chrome.storage.local.getBytesInUse(null);
          } catch {
            bytesInUse = fallbackTotalBytes;
          }
        }
        const quotaBytes =
          typeof chrome.storage.local.QUOTA_BYTES === "number" &&
          chrome.storage.local.QUOTA_BYTES > 0
            ? chrome.storage.local.QUOTA_BYTES
            : 10 * 1024 * 1024;
        return {
          ok: true,
          data: {
            bytesInUse,
            quotaBytes,
            historyBytes,
            cacheBytes,
          } satisfies StorageUsageInfo,
        };
      }
      case "GET_GAME_DATA": {
        const snapshot = await loadGameData();
        void refreshGameDataForUser(msg.refresh === true);
        return { ok: true, data: snapshot };
      }
      case "RESET_LOCAL_HISTORY": {
        await chrome.storage.local.remove(LOCAL_HISTORY_STORAGE_KEYS);
        // Cloud Sync must not bring the deleted lineup history back.
        await chrome.storage.local.set({ [HISTORY_RESET_KEY]: Date.now() });
        return { ok: true, data: true };
      }
      case "RUN_WATCHLIST_CHECK": {
        const alerts = await runWatchlistCheck(true);
        return { ok: true, data: alerts };
      }
      case "RUN_ALERT_CHECK": {
        const events = await runAlertTrackerFromStorage();
        return { ok: true, data: events };
      }
      case "SEND_TEST_ALERT_NOTIFICATION": {
        const sent = await sendTestAlertNotification(await loadSettings());
        return { ok: true, data: sent };
      }
      case "GET_ALERT_FEED": {
        return { ok: true, data: await getAlertFeed() };
      }
      case "SYNC_PAGE_LINEUPS": {
        const snap = await syncLineupsFromOpenTabs(msg.username);
        return { ok: true, data: snap };
      }
      case "SCAN_SQUAD_ACTIVITY": {
        const snap = await scanSquadFromOpenTab();
        const current = await loadSettings();
        if (current.username) {
          void recordSquadSnapshotToLedger(current.username, snap).catch(() => {});
        }
        return { ok: true, data: snap };
      }
      case "GET_SET_PACK_ADVISOR": {
        await loadSettings();
        let packs: SetPackAdvisorData["packs"] = [];
        let error: string | undefined;
        try {
          await syncPacksFromOpenTabs().catch(() => undefined);
          const discovered = await getDiscoveredPacks();
          // The odds are one request per pack, so most callers only ask for names and prices.
          const withOdds = msg.withOdds === true;
          const key = `set_pack_advisor_v1:${withOdds ? "odds" : "prices"}:${discovered.map((d) => d.slug).join(",")}`;
          const cached = await getCached<SetPackAdvisorData["packs"]>(key);
          packs = cached?.value ?? (await sorareClient.fetchSetPacks(discovered, undefined, withOdds && sorareClient.hasElevatedAuth()));
          if (!cached && packs.length > 0) await setCached(key, packs);
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
        const advisor: SetPackAdvisorData = { packs, fetchedAt: Date.now(), error, shopStatus: await getSavedShopStatus() };
        return { ok: true, data: advisor };
      }
      case "GET_SET_SHOP": {
        const settings = await loadSettings();
        // The panel can run in a tab of its own: only a Sorare tab has pack data to read.
        const tabId = isAllowedSorareUrl(sender?.tab?.url) ? sender?.tab?.id : undefined;
        return { ok: true, data: await loadSetShop(sorareClient, settings, { full: msg.full, refresh: msg.refresh, tabId }) };
      }
      case "GET_PAGE_PACKS": {
        const tabId = isAllowedSorareUrl(sender?.tab?.url) ? sender?.tab?.id : undefined;
        return { ok: true, data: tabId === undefined ? [] : await readPagePacks(tabId) };
      }
      case "GET_OWNED_PACK": {
        return { ok: true, data: await loadOwnedPack(sorareClient, (await loadSettings()).username, msg.slug, msg.full === true) };
      }
      case "GET_SET_COLLECTIONS": {
        await loadSettings();
        return { ok: true, data: await loadSetCollections(sorareClient, msg.username, { refresh: msg.refresh, missing: msg.missing }) };
      }
      case "GET_SET_END": {
        await loadSettings();
        return { ok: true, data: await loadSetEnd(sorareClient, msg.username, msg.packs) };
      }
      case "GET_ACTIVE_SET": {
        await loadSettings();
        return { ok: true, data: await loadActiveSet(sorareClient) };
      }
      case "SCAN_SET_SHOP_STATUS": {
        return { ok: true, data: await scanShopStatusFromOpenTab() };
      }
      case "GET_SEAL_DEALS": {
        const settings = await loadSettings();
        await assertNoCooldown();
        const listings = await sorareClient.fetchNbaBargains(msg.rarity, "seal_value", settings.currency);
        return { ok: true, data: listings };
      }
      case "GET_PICKER_MISSIONS": {
        return { ok: true, data: await getSavedPickerMissions() };
      }
      case "SCAN_PICKER_MISSIONS": {
        return { ok: true, data: await scanPickerMissionsFromOpenTabs() };
      }
      case "GET_PRO_PROGRESS_HISTORY": {
        // After the saves that are still waiting, so a page that was just read is included.
        return { ok: true, data: await enqueueProHistory(loadProProgressHistory) };
      }
      case "GET_NBA_FINALS_RESULT": {
        return { ok: true, data: await fetchNbaFinalsResult(msg.seasonEndYear) };
      }
      case "GET_SQUAD_SNAPSHOT": {
        return { ok: true, data: await getSavedSquadSnapshot() };
      }
      case "GET_SET_PLAY_CALLS": {
        const settings = await loadSettings();
        if (!settings.username) return { ok: true, data: null };
        const fromSetPage = sender?.tab?.id !== undefined && isAllowedSorareUrl(sender.tab.url);
        return {
          ok: true,
          data: await getSetPlayCalls(
            settings.username,
            settings.projectionSource,
            (query, key) => sorareClient.postGraphQL<ActiveSetsResponse>(query, {}, key),
            fromSetPage ? sender?.tab?.id : undefined,
            fromSetPage ? undefined : msg.timing,
            () => getGameProjections(sorareClient, Date.now(), !sorareClient.hasElevatedAuth()),
            soloBoardByLogin(settings),
          ),
        };
      }
      case "GET_GAME_PROJECTIONS": {
        await loadSettings();
        return { ok: true, data: await getGameProjections(sorareClient, Date.now()) };
      }
      case "GET_SOLO_LIVE": {
        const settings = await loadSettings();
        return { ok: true, data: await getSoloLive(sorareClient, soloBoardByLogin(settings)) };
      }
      case "GET_RECENT_SCORES": {
        await loadSettings();
        const slate = await fetchDailySlateGames(Date.now());
        const running = slate && teamsWithRunningGame(slate, Date.now());
        return {
          ok: true,
          data: await getRecentScores(msg.teamSlugs, (team) => sorareClient.fetchTeamRecentGames(team), running, Date.now()),
        };
      }
      case "GET_DAILY_PICKER_POOL": {
        // Load settings first: after a service-worker restart the API key is not applied yet.
        await loadSettings();
        const now = Date.now();
        const [slate, statsByName, dayContext] = await Promise.all([
          fetchDailySlateGames(now, Boolean(msg.refresh)),
          fetchPlayerSeasonStats().catch(() => ({})),
          fetchExternalNbaContext().catch(() => null),
        ]);
        const slateGames = slate ?? [];
        const { window, laterTeamSlugs } = selectDailySlate(slateGames, now);
        const rosterPending = msg.withRosters === false;
        const roster: TeamRosters = rosterPending
          ? { cards: [], teamsLoaded: 0, teamsRequested: window.teamSlugs.length }
          : await getTeamRosters(window.teamSlugs, (teams) => sorareClient.fetchTeamRosterCards(teams), Boolean(msg.refresh)).catch((err: unknown) => ({
              cards: [],
              teamsLoaded: 0,
              teamsRequested: window.teamSlugs.length,
              error: err instanceof Error ? err.message : String(err),
            }));
        const pool: DailyPickerPool = {
          window,
          ...(slate === null ? { slateUnavailable: true } : {}),
          rosterCards: roster.cards,
          statsByName,
          fetchedAt: now,
          laterTeamSlugs,
          slateGames,
          ...(dayContext?.nbaFeed.scheduleAt ? { dayScheduleByTeam: dayContext.scheduleByTeam } : {}),
          rosterTeamsLoaded: roster.teamsLoaded,
          rosterTeamsRequested: roster.teamsRequested,
          rosterError: roster.error,
          ...(rosterPending ? { rosterPending: true } : {}),
        };
        return { ok: true, data: pool };
      }
      case "CLEAR_WATCHLIST_ALERTS": {
        await saveSettings({ watchlistAlerts: [] });
        if (chrome.action?.setBadgeText) {
          await chrome.action.setBadgeText({ text: "" });
        }
        broadcastMessage({ type: "WATCHLIST_ALERTS_UPDATED", alerts: [] });
        return { ok: true, data: true };
      }
      case "GET_UPDATE_STATUS": {
        const settings = await loadSettings();
        const status = await checkForExtensionUpdate(
          settings.dismissedUpdateVersion,
          Boolean(msg.force),
        );
        return { ok: true, data: status };
      }
      case "DISMISS_UPDATE": {
        const cleanVersion = msg.version.trim().replace(/^v/i, "");
        await saveSettings({ dismissedUpdateVersion: cleanVersion });
        return { ok: true, data: true };
      }
      case "GET_PORTFOLIO_SNAPSHOTS": {
        const snapshots = await getPortfolioSnapshots(
          msg.username,
          (await loadSettings()).username,
        );
        return { ok: true, data: snapshots };
      }
      case "FETCH_PORTFOLIO_PNL": {
        const cleanUser = msg.username.trim().toLowerCase();
        if (!cleanUser) {
          throw new Error("Enter a Sorare username or slug first.");
        }
        if (msg.cacheOnly) {
          const cachedGallery = await fetchGalleryForLineups(cleanUser, false, true);
          const ledger = await loadWrappedLedger(cleanUser);
          const fxRate = cachedGallery?.fxEurToUsd ?? getLiveEurToUsdRate();
          const result = buildPortfolioPnlResultFromLedger({
            cleanUser,
            rarity: msg.rarity,
            currency: msg.currency,
            gallery: cachedGallery,
            ledger,
            fxRate,
            updatedGallery: null,
          });
          return { ok: true, data: result };
        }

        const cacheKey = `portfolio_pnl_v3:${cleanUser}:${msg.rarity}:${msg.currency}`;
        if (!msg.forceRefresh) {
          const cached = await getCached<PortfolioPnlResult>(cacheKey);
          if (cached) return { ok: true, data: cached.value };
        }
        let gallery = await galleryForPricing(cleanUser);
        if (!gallery) {
          throw new Error("Load your gallery first, then sync your portfolio.");
        }
        await loadSettings();
        await assertNoCooldown();
        const { signal } = startDomainScan("portfolio");

        let updatedGallery: GalleryResult | null = null;
        if (msg.priceAllFloors !== false) {
          const raritiesToPrice = Array.from(
            new Set(
              gallery.cards
                .filter((c) => c.rarity !== "common")
                .filter((c) => msg.forceRefresh || typeof c.lowestAskCents !== "number")
                .map((c) => c.rarity as Rarity),
            ),
          );
          if (raritiesToPrice.length > 0) {
            const priced = await priceGalleryRaritiesAndRecordSnapshots(
              gallery,
              cleanUser,
              raritiesToPrice,
              msg.currency,
              signal,
            );
            gallery = priced.updatedGallery;
            updatedGallery = priced.updatedGallery;
          }
        }
        if (signal.aborted) throw new ScanCancelledError();
        broadcastProgress({
          phase: "market",
          completed: 0,
          total: 1,
          message: "Prices are saved. Reading your buys and sales...",
        });

        const targetCards =
          msg.rarity === "all"
            ? gallery.cards.filter((c) => c.rarity !== "common")
            : gallery.cards.filter((c) => c.rarity === msg.rarity);
        const existingLedger = await loadWrappedLedger(cleanUser);
        const existingBySlug = new Map(
          existingLedger.acquisitions.map((a) => [a.cardSlug, a] as const),
        );
        const [fetchedCreatedAtMs, tradeHistory, cashFlow] = await Promise.all([
          existingLedger.accountCreatedAtMs
            ? Promise.resolve(existingLedger.accountCreatedAtMs)
            : sorareClient.fetchUserCreatedAtMs(cleanUser),
          sorareClient
            .fetchUserNbaTradeHistory(cleanUser, msg.currency, signal)
            .catch(() => ({
              deals: [] as AccountDealRecord[],
              sales: [],
              tradesTruncated: existingLedger.tradesTruncated,
            })),
          sorareClient.fetchCurrentUserCashFlow(msg.currency, signal).catch(() => null),
        ]);
        const lastBuyBySlug = new Map<string, number>();
        for (const d of tradeHistory.deals) {
          if (d.kind === "sale") continue;
          lastBuyBySlug.set(d.cardSlug, Math.max(lastBuyBySlug.get(d.cardSlug) ?? 0, d.occurredAtMs));
        }
        const missingCards = targetCards.filter((c) =>
          needsOwnershipCheck(existingBySlug.get(c.slug), lastBuyBySlug.get(c.slug)),
        );
        const newlyFetched =
          missingCards.length > 0
            ? await sorareClient.fetchCardAcquisitionHistory(
                missingCards,
                msg.currency,
                signal,
                missingCards.length,
              )
            : [];

        const fxRate = getLiveEurToUsdRate();
        // Also refresh stored floors on existing acquisitions so they persist past 10m cache expiry.
        const cardBySlug = new Map(gallery.cards.map((c) => [c.slug, c] as const));
        const withLatestFloor = (a: CardOwnershipRecord): CardOwnershipRecord => {
          const matchingCard = cardBySlug.get(a.cardSlug);
          const convertedFloor = matchingCard
            ? convertCardPriceCents(
                matchingCard.lowestAskCents,
                matchingCard.lowestAskCurrency ?? gallery!.floorsCurrency,
                msg.currency,
                fxRate,
              )
            : null;
          return matchingCard && convertedFloor !== null && convertedFloor > 0
            ? {
                ...a,
                ...pickFloorCheck(matchingCard),
                acquiredPriceCents: convertCardPriceCents(
                  a.acquiredPriceCents,
                  a.currency,
                  msg.currency,
                  fxRate,
                ),
                currentFloorCents: convertedFloor,
                currency: msg.currency,
              }
            : a;
        };

        const nextLedger = await mergeWrappedPortfolioSync(cleanUser, {
          acquisitions: [...existingLedger.acquisitions, ...newlyFetched].map(withLatestFloor),
          ownedCardSlugs: new Set(cardBySlug.keys()),
          sales: tradeHistory.sales,
          deals: tradeHistory.deals,
          tradesTruncated: tradeHistory.tradesTruncated,
          cashFlow,
          accountCreatedAtMs: fetchedCreatedAtMs ?? existingLedger.accountCreatedAtMs ?? null,
          authMode: sorareClient.hasApiKey()
            ? "api_key"
            : sorareClient.hasOAuthToken()
              ? "oauth"
              : "public",
          markSynced: true,
        });

        const result = buildPortfolioPnlResultFromLedger({
          cleanUser,
          rarity: msg.rarity,
          currency: msg.currency,
          gallery,
          ledger: nextLedger,
          fxRate,
          updatedGallery,
        });
        await setCached(cacheKey, result);
        broadcastProgress({ phase: "done", completed: 1, total: 1, message: "Portfolio is up to date" });
        return { ok: true, data: result };
      }
      case "FETCH_PLAYER_PRICE_HISTORY": {
        const cleanSlug = msg.playerSlug.trim().toLowerCase();
        if (!cleanSlug) return { ok: true, data: [] };
        const cacheKey = `player_price_hist_v2:${cleanSlug}:${msg.rarity}:${msg.seasonEligibility}:${msg.currency}`;
        if (!msg.forceRefresh) {
          const cached = await getCached(cacheKey);
          if (cached) return { ok: true, data: cached.value };
        }
        await loadSettings();
        await assertNoCooldown();
        const points = await sorareClient.fetchPlayerPriceHistory(
          cleanSlug,
          msg.rarity,
          msg.currency,
          msg.seasonEligibility,
        );
        await setCached(cacheKey, points);
        return { ok: true, data: points };
      }
      case "CLOUD_START_AUTH": {
        const current = await loadSettings();
        const url = resolveCloudWorkerUrl(msg.workerUrl, current.cloudSyncWorkerUrl);
        const challenge = await startCloudBioAuth(url, msg.username);
        return { ok: true, data: challenge };
      }
      case "CLOUD_VERIFY_AUTH": {
        const current = await loadSettings();
        const url = resolveCloudWorkerUrl(msg.workerUrl, current.cloudSyncWorkerUrl);
        await saveCloudWorkerUrl(url, current);
        const verified = await verifyCloudBioAuth(
          url,
          msg.username,
          msg.challengeCode,
        );
        await saveSettings({ cloudSyncUsername: verified.username });
        return { ok: true, data: verified };
      }
      case "CLOUD_DELETE_ACCOUNT":
      case "CLOUD_LOGOUT": {
        // A sync waiting to run would store the data again.
        if (cloudAutoSyncTimer !== null) {
          clearTimeout(cloudAutoSyncTimer);
          cloudAutoSyncTimer = null;
        }
        // In the sync queue: an upload that is still running must not land after the delete.
        await enqueueCloudSync(async () => {
          if (msg.type === "CLOUD_DELETE_ACCOUNT") {
            const settings = await loadSettings();
            await deleteCloudAccount(resolveCloudWorkerUrl(undefined, settings.cloudSyncWorkerUrl));
          }
          await clearCloudSession();
          await chrome.storage.local.remove(CLOUD_BASE_KEY);
          sorareClient.setOAuthToken(null);
          applyQueueLimitsFromClient();
          await saveSettings(
            { cloudSyncUsername: "", cloudSyncUserId: "", cloudLastSyncedAtIso: "", cloudSyncError: "" },
            { skipCloudSync: true },
          );
        });
        return { ok: true, data: true };
      }
      case "CLOUD_OAUTH_LOGIN": {
        const current = await loadSettings();
        const workerUrl = resolveCloudWorkerUrl(msg.workerUrl, current.cloudSyncWorkerUrl);
        await saveCloudWorkerUrl(workerUrl, current);
        const loginRes = await loginWithSorareOAuth(workerUrl);
        const { restored } = await syncCloudNow(workerUrl, true);
        const saved = await saveSettings(
          {
            cloudSyncUsername: loginRes.username,
            cloudSyncUserId: loginRes.userId,
          },
          { skipCloudSync: true },
        );
        await syncOAuthBearerToClient(saved);
        return { ok: true, data: { ...loginRes, restored } };
      }
      case "CLOUD_SYNC_NOW": {
        const { state } = await syncCloudNow(msg.workerUrl);
        return { ok: true, data: state };
      }
      case "SET_CARD_TAG_FROM_CONTENT": {
        const cleanSlug = typeof msg.cardSlug === "string" ? msg.cardSlug.trim().toLowerCase() : "";
        if (!isValidCardTagSlug(cleanSlug)) {
          return { ok: false, error: "Invalid card slug" };
        }
        const updated = await saveSettings((latest) => ({
          cardTags: setCardTagInMap(latest.cardTags ?? {}, cleanSlug, msg.tag ?? null),
        }));
        broadcastMessage({ type: "SETTINGS_CHANGED", settings: { cardTags: updated.cardTags } });
        return { ok: true, data: updated.cardTags ?? {} };
      }
      case "DETECTED_BOOST_COOLDOWN_FROM_CONTENT": {
        const cleanSlug = typeof msg.cardSlug === "string" ? msg.cardSlug.trim().toLowerCase() : "";
        if (!cleanSlug || !msg.cooldownLabel || typeof msg.expiresAtMs !== "number") {
          return { ok: false, error: "Invalid boost cooldown payload" };
        }
        await saveBoostCooldownOverride(cleanSlug, msg.cooldownLabel, msg.expiresAtMs);
        return { ok: true, data: true };
      }
      case "GET_SCRAP_ESSENCE_CACHE": {
        const raw = await chrome.storage.local.get(SCRAP_ESSENCE_CACHE_KEY);
        const map =
          raw[SCRAP_ESSENCE_CACHE_KEY] && typeof raw[SCRAP_ESSENCE_CACHE_KEY] === "object"
            ? (raw[SCRAP_ESSENCE_CACHE_KEY] as Record<string, number>)
            : {};
        return { ok: true, data: map };
      }
      case "DETECTED_SCRAP_ESSENCE_FROM_CONTENT": {
        const incoming = msg.entries && typeof msg.entries === "object" ? msg.entries : {};
        const raw = await chrome.storage.local.get(SCRAP_ESSENCE_CACHE_KEY);
        const existing =
          raw[SCRAP_ESSENCE_CACHE_KEY] && typeof raw[SCRAP_ESSENCE_CACHE_KEY] === "object"
            ? { ...(raw[SCRAP_ESSENCE_CACHE_KEY] as Record<string, number>) }
            : {};
        let changed = false;
        for (const [slugRaw, val] of Object.entries(incoming)) {
          const slug = slugRaw.trim().toLowerCase();
          if (
            slug &&
            slug.length <= 160 &&
            typeof val === "number" &&
            Number.isFinite(val) &&
            val > 0 &&
            val <= 25_000
          ) {
            const rounded = Math.round(val);
            if (existing[slug] !== rounded) {
              existing[slug] = rounded;
              changed = true;
            }
          }
        }
        // Keep cache bounded at 1,500 most recent entries.
        const keys = Object.keys(existing);
        if (keys.length > 1500) {
          for (const dropKey of keys.slice(0, keys.length - 1500)) {
            delete existing[dropKey];
          }
          changed = true;
        }
        if (changed) {
          await chrome.storage.local.set({ [SCRAP_ESSENCE_CACHE_KEY]: existing });
        }
        return { ok: true, data: Object.keys(existing).length };
      }
      case "GET_WRAPPED_ACTIVITY_LEDGER": {
        const current = await loadSettings();
        const targetUser = (msg.username || current.username || "").trim().toLowerCase();
        const ledger = await loadWrappedLedger(targetUser);
        return { ok: true, data: ledger };
      }
      case "RECORD_WRAPPED_SCRAP_EVENT": {
        const current = await loadSettings();
        if (!current.username) return { ok: true, data: false };
        await recordScrapEventToLedger(current.username, msg.count, msg.essence);
        return { ok: true, data: true };
      }
      case "SCRAP_PRESSED_ON_PAGE": {
        const slugs = Array.isArray(msg.cardSlugs) ? msg.cardSlugs : [];
        return { ok: true, data: expectScrap(slugs, msg.essence, (await loadSettings()).commonEssence) };
      }
      case "STAMP_SCRAP_GALLERY_CELLS": {
        const tabId = sender?.tab?.id;
        if (
          tabId === undefined ||
          !isAllowedSorareUrl(sender?.tab?.url) ||
          !chrome.scripting?.executeScript
        ) {
          return { ok: true, data: 0 };
        }
        try {
          const execRes = await chrome.scripting.executeScript({
            target: { tabId },
            world: "MAIN",
            func: () => {
              type Rec = Record<string, unknown>;
              const apolloExtract = (() => {
                try {
                  const client = (
                    window as unknown as {
                      __APOLLO_CLIENT__?: { cache?: { extract?: () => Record<string, Rec> } };
                    }
                  ).__APOLLO_CLIENT__;
                  return client?.cache?.extract ? client.cache.extract() : null;
                } catch {
                  return null;
                }
              })();
              const deref = (val: unknown): Rec | null => {
                if (!val || typeof val !== "object") return null;
                const rec = val as Rec;
                if (typeof rec.__ref === "string" && apolloExtract && apolloExtract[rec.__ref]) {
                  return apolloExtract[rec.__ref];
                }
                return rec;
              };
              const uuidOf = (raw: unknown): string => {
                if (typeof raw !== "string") return "";
                const m = raw.match(/cardsamplepicture\/([0-9a-f-]{8,})/i);
                if (m?.[1]) return m[1].toLowerCase();
                const mCard = raw.match(/\/card\/([0-9a-f-]{8,})/i);
                if (mCard?.[1]) return mCard[1].toLowerCase();
                const m2 = raw.match(/\/picture\/(tinified-[0-9a-f]{8,})/i);
                return m2?.[1] ? m2[1].toLowerCase() : "";
              };
              const resolveBonusStr = (
                isCommon: boolean,
                benchBonus: unknown,
                skinBonus: unknown,
                skinStr: string,
                cardPower: unknown,
              ): string => {
                const normPwr = (raw: unknown): number | null => {
                  if (raw === null || raw === undefined || raw === "") return null;
                  const n = Number(raw);
                  if (!Number.isFinite(n) || n <= 0) return null;
                  return n >= 3 ? 1 + n / 100 : n;
                };
                const sNum = normPwr(skinBonus);
                const bNum = normPwr(benchBonus);
                const bestBonus =
                  sNum !== null && sNum > 1.0001
                    ? sNum
                    : bNum !== null && bNum > 1.0001
                      ? bNum
                      : null;
                if (bestBonus !== null) {
                  return Number(bestBonus.toFixed(3)).toString();
                }
                const pNum = normPwr(cardPower);
                if (pNum !== null && (!isCommon || pNum > 1.0001)) {
                  return Number(pNum.toFixed(3)).toString();
                }
                if (isCommon && skinStr === "standard") {
                  return "1";
                }
                return "";
              };
              // Sorare reuses page elements for other cards, and such an element can still point at its
              // previous card. Only React's current tree says which card it shows now.
              const currentFiber = new Map<unknown, Rec>();
              const currentParent = new Map<Rec, Rec>();
              for (const el of Array.from(document.querySelectorAll("main, main *"))) {
                const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
                let top = key ? (el as unknown as Record<string, Rec | null>)[key] : null;
                while (top?.return) top = top.return as Rec;
                const root = (top?.stateNode as { current?: Rec } | null | undefined)?.current;
                if (!root) continue;
                const open: Rec[] = [root];
                for (let fiber = open.pop(); fiber; fiber = open.pop()) {
                  if (typeof fiber.type === "string") currentFiber.set(fiber.stateNode, fiber);
                  for (let kid = fiber.child as Rec | null; kid; kid = kid.sibling as Rec | null) {
                    currentParent.set(kid, fiber);
                    open.push(kid);
                  }
                }
                break;
              }
              const findCardPropsInFiber = (
                el: Element,
              ): {
                slug: string;
                player: string;
                edition: string;
                skin: string;
                variant: string;
                power: string;
                uuid: string;
                sealed: boolean;
              } | null => {
                let cur: Rec | null = currentFiber.get(el) ?? null;
                for (let hops = 0; hops < 22 && cur; hops += 1) {
                  const props = (cur.memoizedProps ?? cur.pendingProps ?? cur) as Rec | undefined;
                  const bench = deref(props?.benchObject);
                  if (bench) {
                    const anyCard = deref(bench.anyCard) ?? deref(bench.card);
                    const anyPlayer = deref(bench.anyPlayer) ?? deref(bench.player);
                    const slot = deref(anyCard?.myCardCollectionSlot);
                    const skinEd = deref(slot?.skinEdition) ?? deref(anyCard?.skinEdition);
                    const slug =
                      (typeof anyCard?.slug === "string" && anyCard.slug) ||
                      (typeof bench.slug === "string" && bench.slug) ||
                      "";
                    if (slug && /-common-|-\d{4}-/.test(slug)) {
                      const slugLower = slug.trim().toLowerCase();
                      const editionRaw =
                        anyCard?.cardEditionName ??
                        anyCard?.editionName ??
                        skinEd?.skin ??
                        anyCard?.cardSkin ??
                        "";
                      const skinRaw = String(skinEd?.skin ?? skinEd?.skinName ?? anyCard?.cardSkin ?? "")
                        .trim()
                        .toLowerCase();
                      const variantRaw = String(skinEd?.variantName ?? skinEd?.variant ?? "")
                        .trim()
                        .toLowerCase();
                      const powerStr = resolveBonusStr(
                        slugLower.includes("-common-"),
                        bench.bonus,
                        skinEd?.bonus,
                        skinRaw,
                        anyCard?.power,
                      );
                      const uuid =
                        uuidOf(bench.pictureUrl) ||
                        uuidOf(anyCard?.pictureUrl) ||
                        uuidOf(anyCard?.picture);
                      return {
                        slug: slugLower,
                        player: String(anyPlayer?.displayName ?? anyPlayer?.name ?? "").trim(),
                        edition: String(editionRaw ?? "").trim().toLowerCase(),
                        skin: skinRaw,
                        variant: variantRaw,
                        power: powerStr,
                        uuid,
                        sealed: Boolean(anyCard?.sealed ?? bench.sealed),
                      };
                    }
                  }
                  const card =
                    deref(props?.card) ??
                    deref(props?.anyCard) ??
                    deref(props?.nbaCard) ??
                    deref(props?.commonCard) ??
                    deref(props?.nft) ??
                    deref(props?.item) ??
                    deref(props?.node);
                  const cand =
                    card && typeof card.slug === "string"
                      ? card
                      : props && typeof props.slug === "string"
                        ? props
                        : null;
                  if (cand && typeof cand.slug === "string" && /-common-|-\d{4}-/.test(cand.slug)) {
                    const slugLower = cand.slug.trim().toLowerCase();
                    const editionObj = deref(cand.cardEdition);
                    const slot = deref(cand.myCardCollectionSlot);
                    const skinEd = deref(cand.skinEdition) ?? deref(slot?.skinEdition);
                    const anyPlayer = deref(cand.anyPlayer) ?? deref(cand.player);
                    const editionRaw =
                      cand.cardEditionName ??
                      cand.editionName ??
                      editionObj?.name ??
                      skinEd?.skin ??
                      cand.cardSkin ??
                      "";
                    const skinRaw = String(skinEd?.skin ?? skinEd?.skinName ?? cand.cardSkin ?? "")
                      .trim()
                      .toLowerCase();
                    const variantRaw = String(skinEd?.variantName ?? skinEd?.variant ?? "")
                      .trim()
                      .toLowerCase();
                    const powerStr = resolveBonusStr(
                      slugLower.includes("-common-"),
                      cand.bonus,
                      skinEd?.bonus,
                      skinRaw,
                      cand.powerMultiplier ?? cand.power,
                    );
                    const uuid = uuidOf(cand.pictureUrl) || uuidOf(cand.picture);
                    return {
                      slug: slugLower,
                      player: String(anyPlayer?.displayName ?? anyPlayer?.name ?? "").trim(),
                      edition: String(editionRaw ?? "").trim().toLowerCase(),
                      skin: skinRaw,
                      variant: variantRaw,
                      power: powerStr,
                      uuid,
                      sealed: Boolean(cand.sealed),
                    };
                  }
                  cur = currentParent.get(cur) ?? null;
                }
                return null;
              };

              const distinctCardsIn = (container: Element): number => {
                const keys = new Set<string>();
                const addUuid = (raw: string | null | undefined) => {
                  const u = uuidOf(raw);
                  if (u) keys.add(`u:${u}`);
                };
                container.querySelectorAll("[data-jamassist-card-slug], [data-card-slug]").forEach((n) => {
                  const s = (n.getAttribute("data-jamassist-card-slug") ?? n.getAttribute("data-card-slug") ?? "")
                    .trim()
                    .toLowerCase();
                  if (s) keys.add(`s:${s}`);
                });
                container.querySelectorAll('a[href*="card="], a[href*="/nba/cards/"]').forEach((a) => {
                  const h = (a.getAttribute("href") ?? "").trim().toLowerCase();
                  if (h) keys.add(`h:${h}`);
                });
                container
                  .querySelectorAll('video, img[src*="cardsamplepicture"], img[src*="/card/"], [style*="--mask-shape"]')
                  .forEach((m) => {
                    addUuid(m.getAttribute("src"));
                    addUuid(m.getAttribute("poster"));
                    addUuid(m.getAttribute("style"));
                  });
                return keys.size;
              };
              // Copies of one card share the same picture, so only their slugs tell them apart.
              const holdsOtherCards = (container: Element): boolean => {
                const slugs = new Set<string>();
                for (const el of Array.from(container.querySelectorAll("img, video, button, a"))) {
                  const slug = findCardPropsInFiber(el)?.slug;
                  if (slug) slugs.add(slug);
                }
                return slugs.size > 1;
              };
              let stamped = 0;
              const seenCells = new Set<HTMLElement>();
              const nodes = document.querySelectorAll(
                'main video, main img[src*="assets.sorare.com"], main [style*="--mask-shape"], main a[href*="card="], main button',
              );
              for (const node of Array.from(nodes)) {
                if (!(node instanceof Element)) continue;
                let cell: HTMLElement | null =
                  node instanceof HTMLElement ? node : node.parentElement;
                let bestCell: HTMLElement | null = null;
                for (let d = 0; d < 14 && cell && cell !== document.body; d += 1) {
                  const tag = cell.tagName.toLowerCase();
                  if (tag === "main" || tag === "body" || tag === "html") break;
                  const r = cell.getBoundingClientRect();
                  if (r.width > 460 || r.height > 760) break;
                  if (distinctCardsIn(cell) > 1 || holdsOtherCards(cell)) break;
                  if (r.width >= 100 && r.height >= 150) {
                    bestCell = cell;
                  }
                  cell = cell.parentElement;
                }
                if (!bestCell || seenCells.has(bestCell)) continue;
                let info = findCardPropsInFiber(node) ?? findCardPropsInFiber(bestCell);
                if (!info) {
                  const artBtn = bestCell.querySelector("button.c50jwwu8b");
                  if (artBtn) info = findCardPropsInFiber(artBtn);
                }
                if (!info) {
                  for (const btn of Array.from(bestCell.querySelectorAll("button, a"))) {
                    info = findCardPropsInFiber(btn);
                    if (info) break;
                  }
                }
                if (!info) continue;
                seenCells.add(bestCell);
                bestCell.setAttribute("data-jamassist-card-slug", info.slug);
                bestCell.setAttribute("data-jamassist-card-edition", info.edition);
                if (info.player) bestCell.setAttribute("data-jamassist-card-player", info.player);
                else bestCell.removeAttribute("data-jamassist-card-player");
                if (info.skin) bestCell.setAttribute("data-jamassist-card-skin", info.skin);
                else bestCell.removeAttribute("data-jamassist-card-skin");
                if (info.variant) bestCell.setAttribute("data-jamassist-card-variant", info.variant);
                else bestCell.removeAttribute("data-jamassist-card-variant");
                if (info.power) bestCell.setAttribute("data-jamassist-card-power", info.power);
                else bestCell.removeAttribute("data-jamassist-card-power");
                if (info.uuid) bestCell.setAttribute("data-jamassist-card-uuid", info.uuid);
                else bestCell.removeAttribute("data-jamassist-card-uuid");
                bestCell.setAttribute("data-jamassist-card-sealed", info.sealed ? "1" : "0");
                stamped += 1;
              }
              return stamped;
            },
          });
          return { ok: true, data: execRes?.[0]?.result ?? 0 };
        } catch {
          return { ok: true, data: 0 };
        }
      }
      case "SYNC_ACCOUNT_STATE_FROM_TABS": {
        const res = await syncAccountStateFromTabsHelper();
        return { ok: true, data: res };
      }
      case "SORARE_PURCHASE_OR_CLAIM_DETECTED": {
        const current = await loadSettings();
        const reason = msg.kind === "claim" ? "claim" : "purchase";
        // Sync Apollo first so newly acquired cards hydrate incrementally (<1s) without wiping the gallery cache.
        await syncAccountStateFromTabsHelper().catch(() => undefined);
        scheduleEssenceFollowUpSync(1200);
        const onSetPage = typeof msg.sourceUrl === "string" && /\/nba\/series\b/i.test(msg.sourceUrl);
        await markGalleryChanged(...(onSetPage ? (["set"] as const) : (["pro", "set"] as const)));
        // Only invalidate Collections cache and notify Side Panel for a lightweight scoped check.
        if (current.username) {
          const clean = current.username.trim().toLowerCase();
          await invalidateCacheMatching((k) => {
            const kl = k.toLowerCase();
            return kl.startsWith("scan_") && (!clean || kl.includes(`:${clean}:`));
          });
        }
        broadcastMessage({
          type: "ACCOUNT_ACTIVITY_DETECTED",
          reason,
          ts: Date.now(),
        });
        return { ok: true, data: true };
      }
      case "GET_LIVE_CRAFT_ANALYSIS": {
        const payload = await buildLiveCraftOverlayPayload({
          tabId: sender?.tab?.id,
          tabUrl: sender?.tab?.url,
          requestedRarity: msg.rarity,
          loadPoolIfMissing: msg.loadPoolIfMissing,
          forceRefreshPool: msg.forceRefreshPool,
        });
        return { ok: true, data: payload };
      }
      case "SCAN_LIVE_CRAFT_STATE": {
        const payload = await buildLiveCraftOverlayPayload({
          tabId: sender?.tab?.id,
          tabUrl: sender?.tab?.url,
          loadPoolIfMissing: true,
        });
        return { ok: true, data: payload };
      }
      case "GET_SAVED_LIVE_CRAFT_STATE": {
        const payload = await buildLiveCraftOverlayPayload({
          useSavedOnly: true,
          loadPoolIfMissing: false,
        });
        return { ok: true, data: payload };
      }
      case "GET_ADVENT_STATUS": {
        return { ok: true, data: await getSavedAdventStatus() };
      }
      case "STAMP_DRAWER_CARD_CELLS": {
        const tabId = sender?.tab?.id;
        if (
          tabId === undefined ||
          !isAllowedSorareUrl(sender?.tab?.url) ||
          !chrome.scripting?.executeScript
        ) {
          return { ok: true, data: 0 };
        }
        try {
          const execRes = await chrome.scripting.executeScript({
            target: { tabId },
            world: "MAIN",
            func: () => {
              type Rec = Record<string, unknown>;
              const apolloExtract = (() => {
                try {
                  const client = (
                    window as unknown as {
                      __APOLLO_CLIENT__?: { cache?: { extract?: () => Record<string, Rec> } };
                    }
                  ).__APOLLO_CLIENT__;
                  return client?.cache?.extract ? client.cache.extract() : null;
                } catch {
                  return null;
                }
              })();
              const deref = (val: unknown): Rec | null => {
                if (!val || typeof val !== "object") return null;
                const rec = val as Rec;
                if (typeof rec.__ref === "string" && apolloExtract && apolloExtract[rec.__ref]) {
                  return apolloExtract[rec.__ref];
                }
                return rec;
              };
              const uuidOf = (raw: unknown): string => {
                if (typeof raw !== "string") return "";
                const m = raw.match(/cardsamplepicture\/([0-9a-f-]{8,})/i);
                if (m?.[1]) return m[1].toLowerCase();
                const mCard = raw.match(/\/card\/([0-9a-f-]{8,})/i);
                if (mCard?.[1]) return mCard[1].toLowerCase();
                const m2 = raw.match(/\/picture\/(tinified-[0-9a-f]{8,})/i);
                return m2?.[1] ? m2[1].toLowerCase() : "";
              };
              const isTopSiteHeader = (hdr: Element): boolean => {
                if (hdr.closest('[role="dialog"], [aria-modal="true"], aside, [role="tabpanel"]')) {
                  return false;
                }
                if (
                  hdr.querySelector(
                    'nav, a[href="/"], a[href="/nba"], a[href*="/deposit"], button[aria-label*="Deposit" i]',
                  )
                ) {
                  return true;
                }
                const r = hdr.getBoundingClientRect();
                const vw = typeof window !== "undefined" ? window.innerWidth : 0;
                return vw >= 700 && r.width >= vw * 0.82 && r.top <= 12 && r.height <= 96;
              };
              const isSiteChrome = (el: Element): boolean => {
                if (el.closest("#jamassist-sorare-root, #jamassist-lineup-hud, nav")) return true;
                const hdr = el.closest("header");
                return Boolean(hdr && isTopSiteHeader(hdr));
              };
              const resolveBonusStr = (
                isCommon: boolean,
                benchBonus: unknown,
                skinBonus: unknown,
                skinStr: string,
                cardPower: unknown,
              ): string => {
                const normPwr = (raw: unknown): number | null => {
                  if (raw === null || raw === undefined || raw === "") return null;
                  const n = Number(raw);
                  if (!Number.isFinite(n) || n <= 0) return null;
                  return n >= 3 ? 1 + n / 100 : n;
                };
                const sNum = normPwr(skinBonus);
                const bNum = normPwr(benchBonus);
                const bestBonus =
                  sNum !== null && sNum > 1.0001
                    ? sNum
                    : bNum !== null && bNum > 1.0001
                      ? bNum
                      : null;
                if (bestBonus !== null) {
                  return Number(bestBonus.toFixed(3)).toString();
                }
                const pNum = normPwr(cardPower);
                if (pNum !== null && (!isCommon || pNum > 1.0001)) {
                  return Number(pNum.toFixed(3)).toString();
                }
                if (isCommon && skinStr === "standard") {
                  return "1";
                }
                return "";
              };
              const findCardPropsInFiber = (
                el: Element,
              ): {
                slug: string;
                player: string;
                edition: string;
                skin: string;
                variant: string;
                power: string;
                uuid: string;
                selected: boolean;
              } | null => {
                const keys = Object.keys(el);
                const fiberKey =
                  keys.find((k) => k.startsWith("__reactFiber$")) ??
                  keys.find((k) => k.startsWith("__reactInternalInstance$")) ??
                  keys.find((k) => k.startsWith("__reactProps$"));
                if (!fiberKey) return null;
                let cur: Rec | null = (el as unknown as Record<string, Rec | null>)[fiberKey];
                for (let hops = 0; hops < 22 && cur; hops += 1) {
                  const props = (cur.memoizedProps ?? cur.pendingProps ?? cur) as Rec | undefined;
                  const bench = deref(props?.benchObject);
                  if (bench) {
                    const anyCard = deref(bench.anyCard) ?? deref(bench.card);
                    const anyPlayer = deref(bench.anyPlayer) ?? deref(bench.player);
                    const slot = deref(anyCard?.myCardCollectionSlot);
                    const skinEd = deref(slot?.skinEdition) ?? deref(anyCard?.skinEdition);
                    const slug =
                      (typeof anyCard?.slug === "string" && anyCard.slug) ||
                      (typeof bench.slug === "string" && bench.slug) ||
                      "";
                    if (slug && /-common-|-\d{4}-/.test(slug)) {
                      const slugLower = slug.trim().toLowerCase();
                      const editionRaw =
                        anyCard?.cardEditionName ??
                        anyCard?.editionName ??
                        skinEd?.skin ??
                        anyCard?.cardSkin ??
                        "";
                      const skinRaw = String(skinEd?.skin ?? skinEd?.skinName ?? anyCard?.cardSkin ?? "")
                        .trim()
                        .toLowerCase();
                      const variantRaw = String(skinEd?.variantName ?? skinEd?.variant ?? "")
                        .trim()
                        .toLowerCase();
                      const powerStr = resolveBonusStr(
                        slugLower.includes("-common-"),
                        bench.bonus,
                        skinEd?.bonus,
                        skinRaw,
                        anyCard?.power,
                      );
                      const uuid =
                        uuidOf(bench.pictureUrl) ||
                        uuidOf(anyCard?.pictureUrl) ||
                        uuidOf(anyCard?.picture);
                      return {
                        slug: slugLower,
                        player: String(anyPlayer?.displayName ?? anyPlayer?.name ?? "").trim(),
                        edition: String(editionRaw ?? "").trim().toLowerCase(),
                        skin: skinRaw,
                        variant: variantRaw,
                        power: powerStr,
                        uuid,
                        selected: Boolean(props?.selected === true || bench.selected === true),
                      };
                    }
                  }
                  const card =
                    deref(props?.card) ??
                    deref(props?.anyCard) ??
                    deref(props?.nbaCard) ??
                    deref(props?.commonCard) ??
                    deref(props?.nft) ??
                    deref(props?.item) ??
                    deref(props?.node);
                  const cand =
                    card && typeof card.slug === "string"
                      ? card
                      : props && typeof props.slug === "string"
                        ? props
                        : null;
                  if (cand && typeof cand.slug === "string" && /-common-|-\d{4}-/.test(cand.slug)) {
                    const slugLower = cand.slug.trim().toLowerCase();
                    const editionObj = deref(cand.cardEdition);
                    const slot = deref(cand.myCardCollectionSlot);
                    const skinEd = deref(cand.skinEdition) ?? deref(slot?.skinEdition);
                    const anyPlayer = deref(cand.anyPlayer) ?? deref(cand.player);
                    const editionRaw =
                      cand.cardEditionName ??
                      cand.editionName ??
                      editionObj?.name ??
                      skinEd?.skin ??
                      cand.cardSkin ??
                      "";
                    const skinRaw = String(skinEd?.skin ?? skinEd?.skinName ?? cand.cardSkin ?? "")
                      .trim()
                      .toLowerCase();
                    const variantRaw = String(skinEd?.variantName ?? skinEd?.variant ?? "")
                      .trim()
                      .toLowerCase();
                    const powerStr = resolveBonusStr(
                      slugLower.includes("-common-"),
                      cand.bonus,
                      skinEd?.bonus,
                      skinRaw,
                      cand.powerMultiplier ?? cand.power,
                    );
                    const uuid = uuidOf(cand.pictureUrl) || uuidOf(cand.picture);
                    return {
                      slug: slugLower,
                      player: String(anyPlayer?.displayName ?? anyPlayer?.name ?? "").trim(),
                      edition: String(editionRaw ?? "").trim().toLowerCase(),
                      skin: skinRaw,
                      variant: variantRaw,
                      power: powerStr,
                      uuid,
                      selected: Boolean(props?.selected === true || cand.selected === true),
                    };
                  }
                  cur = (cur.return as Rec | null) ?? null;
                }
                return null;
              };

              const distinctCardsIn = (container: Element): number => {
                const keys = new Set<string>();
                const addUuid = (raw: string | null | undefined) => {
                  const u = uuidOf(raw);
                  if (u) keys.add(`u:${u}`);
                };
                container.querySelectorAll("[data-jamassist-card-slug], [data-card-slug]").forEach((n) => {
                  const s = (n.getAttribute("data-jamassist-card-slug") ?? n.getAttribute("data-card-slug") ?? "")
                    .trim()
                    .toLowerCase();
                  if (s) keys.add(`s:${s}`);
                });
                container.querySelectorAll('a[href*="card="], a[href*="/nba/cards/"]').forEach((a) => {
                  const h = (a.getAttribute("href") ?? "").trim().toLowerCase();
                  if (h) keys.add(`h:${h}`);
                });
                container
                  .querySelectorAll('video, img[src*="cardsamplepicture"], img[src*="/card/"], [style*="--mask-shape"]')
                  .forEach((m) => {
                    addUuid(m.getAttribute("src"));
                    addUuid(m.getAttribute("poster"));
                    addUuid(m.getAttribute("style"));
                  });
                return keys.size;
              };
              let stamped = 0;
              const explicitRoots = Array.from(
                document.querySelectorAll(
                  '[role="dialog"], [aria-modal="true"], aside, [role="tabpanel"], main',
                ),
              ).filter((el) => {
                if (isSiteChrome(el)) return false;
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
              });
              // On split-pane /compose-team (main is null, [role="dialog"] is 0x0), scan body
              // while strictly excluding left-court [data-field-card="true"] slots.
              const roots = explicitRoots.length > 0 ? explicitRoots : [document.body];
              const seenCells = new Set<HTMLElement>();
              for (const root of roots) {
                const mediaNodes = root.querySelectorAll(
                  'video, [style*="--mask-shape"], img[src*="cardsamplepicture"], img[src*="assets.sorare.com"], [data-testid*="card" i], .c4aesdd50, button, a[href*="card="]',
                );
                for (const node of Array.from(mediaNodes)) {
                  if (!(node instanceof Element)) continue;
                  if (
                    isSiteChrome(node) ||
                    node.closest('[data-field-card="true"]') ||
                    node.hasAttribute("data-jamassist-tag-btn")
                  ) {
                    continue;
                  }
                  let cell: HTMLElement | null =
                    node instanceof HTMLElement ? node : node.parentElement;
                  let bestCell: HTMLElement | null = null;
                  for (let d = 0; d < 12 && cell && cell !== root && cell !== document.body; d += 1) {
                    const tag = cell.tagName.toLowerCase();
                    if (tag === "main" || tag === "aside" || tag === "body" || tag === "html") break;
                    // Never stamp inner card navigation links as the canonical cell
                    if (tag === "a") {
                      cell = cell.parentElement;
                      continue;
                    }
                    const r = cell.getBoundingClientRect();
                    if (r.width > 560 || r.height > 760) break;
                    if (distinctCardsIn(cell) > 1) break;
                    if (r.width >= 30 && r.height >= 30) {
                      bestCell = cell;
                    }
                    cell = cell.parentElement;
                  }
                  if (
                    !bestCell ||
                    seenCells.has(bestCell) ||
                    isSiteChrome(bestCell) ||
                    bestCell.closest('[data-field-card="true"]')
                  ) {
                    continue;
                  }
                  seenCells.add(bestCell);

                  let info = findCardPropsInFiber(node) ?? findCardPropsInFiber(bestCell);
                  if (!info) {
                    for (const btn of Array.from(bestCell.querySelectorAll("button"))) {
                      info = findCardPropsInFiber(btn);
                      if (info) break;
                    }
                  }
                  if (!info) {
                    if (bestCell.hasAttribute("data-jamassist-card-slug")) {
                      bestCell.removeAttribute("data-jamassist-card-slug");
                      bestCell.removeAttribute("data-jamassist-card-player");
                      bestCell.removeAttribute("data-jamassist-card-edition");
                      bestCell.removeAttribute("data-jamassist-card-skin");
                      bestCell.removeAttribute("data-jamassist-card-variant");
                      bestCell.removeAttribute("data-jamassist-card-power");
                      bestCell.removeAttribute("data-jamassist-card-uuid");
                      bestCell.removeAttribute("data-jamassist-card-selected");
                    }
                    continue;
                  }
                  bestCell.setAttribute("data-jamassist-card-slug", info.slug);
                  bestCell.setAttribute("data-jamassist-card-edition", info.edition);
                  if (info.player) bestCell.setAttribute("data-jamassist-card-player", info.player);
                  else bestCell.removeAttribute("data-jamassist-card-player");
                  if (info.skin) bestCell.setAttribute("data-jamassist-card-skin", info.skin);
                  else bestCell.removeAttribute("data-jamassist-card-skin");
                  if (info.variant) bestCell.setAttribute("data-jamassist-card-variant", info.variant);
                  else bestCell.removeAttribute("data-jamassist-card-variant");
                  if (info.power) bestCell.setAttribute("data-jamassist-card-power", info.power);
                  else bestCell.removeAttribute("data-jamassist-card-power");
                  if (info.uuid) bestCell.setAttribute("data-jamassist-card-uuid", info.uuid);
                  else bestCell.removeAttribute("data-jamassist-card-uuid");
                  if (info.selected) bestCell.setAttribute("data-jamassist-card-selected", "true");
                  else bestCell.removeAttribute("data-jamassist-card-selected");
                  stamped += 1;
                }
              }
              return stamped;
            },
          });
          return { ok: true, data: execRes?.[0]?.result ?? 0 };
        } catch {
          return { ok: true, data: 0 };
        }
      }
      case "SYNC_WRAPPED_ACTIVITY": {
        const cleanUser = msg.username.trim().toLowerCase();
        if (!cleanUser) {
          throw new Error("Enter a Sorare username or sign in first.");
        }
        const current = await loadSettings();
        let ledger = await loadWrappedLedger(cleanUser);
        // Seed Essence baseline once from saved settings so the very next gain is recorded.
        if (
          Object.keys(ledger.lastEssenceByRarity ?? {}).length === 0 &&
          (current.essenceByRarity || typeof current.commonEssence === "number")
        ) {
          ledger = await recordEssenceBalancesToLedger(
            cleanUser,
            {
              ...(current.essenceByRarity ?? {}),
              ...(typeof current.commonEssence === "number"
                ? { common: current.commonEssence }
                : {}),
            },
            "balance_sync",
          );
        }
        const gallery =
          (await fetchGalleryForLineups(cleanUser, false, true)) ??
          (await fetchGalleryForLineups(cleanUser, false, false));
        if (gallery && gallery.cards.length > 0) {
          ledger = await recordGalleryXpToLedger(cleanUser, gallery.cards);
        }
        const savedSquad = await getSavedSquadSnapshot();
        if (savedSquad) {
          ledger = await recordSquadSnapshotToLedger(cleanUser, savedSquad);
        }
        const staleMs = 12 * 60 * 60 * 1000;
        const batchCooldownMs = 10 * 60 * 1000;
        const alreadyKnown = new Set(
          msg.forceRefresh ? [] : ledger.acquisitions.map((a) => a.cardSlug),
        );
        const sinceLastSyncMs = ledger.lastSyncedAtMs ? Date.now() - ledger.lastSyncedAtMs : Infinity;
        const hasUnscannedBelowCap =
          ledger.acquisitions.length < MAX_ACQUISITIONS &&
          sinceLastSyncMs > batchCooldownMs &&
          Boolean(
            gallery &&
              gallery.cards.some((c) => c.rarity !== "common" && !alreadyKnown.has(c.slug)),
          );
        const needsGraphqlSync =
          Boolean(msg.forceRefresh) ||
          !ledger.lastSyncedAtMs ||
          sinceLastSyncMs > staleMs ||
          hasUnscannedBelowCap;
        if (needsGraphqlSync && gallery) {
          await assertNoCooldown();
          const fetched = await sorareClient.fetchWrappedAccountActivity({
            username: cleanUser,
            cards: gallery.cards,
            currency: msg.currency,
            knownCardSlugs: alreadyKnown,
          });
          ledger = await mergeWrappedPortfolioSync(cleanUser, {
            acquisitions: fetched.acquisitions,
            sales: fetched.sales,
            deals: fetched.deals,
            ownedCardSlugs: new Set(gallery.cards.map((c) => c.slug)),
            authMode: fetched.authMode,
            markSynced: true,
          });
        }
        return { ok: true, data: ledger };
      }
      case "START_SET_SCRAP_HELPER": {
        const targetUrl = msg.targetUrl?.trim();
        if (!targetUrl || !isVerifiedSorareNavUrl(targetUrl)) {
          return { ok: false, error: "Blocked disallowed scrap helper target." };
        }
        const safeTargets = Array.isArray(msg.targets)
          ? msg.targets
              .filter(
                (t) =>
                  t &&
                  typeof t.playerName === "string" &&
                  t.playerName.trim().length > 0 &&
                  typeof t.count === "number" &&
                  t.count >= 1 &&
                  Array.isArray(t.cardSlugs) &&
                  t.cardSlugs.length > 0,
              )
          : [];
        if (safeTargets.length === 0) {
          return { ok: false, error: "No eligible duplicate cards to scrap." };
        }
        if (safeTargets.length > 5000) {
          return { ok: false, error: `The scrap helper takes up to 5000 players at once, this list has ${safeTargets.length}.` };
        }
        const payload = {
          targets: safeTargets,
          totalCards: safeTargets.reduce((sum, t) => sum + t.count, 0),
          totalEssence: msg.totalEssence,
          hasEstimates: Boolean(msg.hasEstimates),
          createdAt: Date.now(),
        };
        await chrome.storage.local.set({ [PENDING_SCRAP_HUD_KEY]: payload });
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const activeTab = tabs[0];
        if (activeTab?.id !== undefined) {
          const onSetCardsPage = Boolean(
            activeTab.url &&
              isAllowedSorareUrl(activeTab.url) &&
              /\/nba\/series\/my-cards\/cards\/common/i.test(activeTab.url) &&
              !/[?&]card=/i.test(activeTab.url),
          );
          if (!onSetCardsPage) {
            await chrome.tabs.update(activeTab.id, { url: targetUrl });
          } else {
            await chrome.storage.local.remove(PENDING_SCRAP_HUD_KEY);
            void chrome.tabs
              .sendMessage(activeTab.id, {
                type: "SHOW_SCRAP_HELPER",
                ...payload,
              })
              .catch(() => {});
          }
        }
        return { ok: true, data: true };
      }
      default:
        return { ok: false, error: "Unknown request type" };
    }
  } catch (err) {
    if (err instanceof RateLimitedError && err.status === 429) {
      await recordRateLimitCooldown(err.retryAfterMs);
    }
    if (
      err instanceof ScanCancelledError ||
      (err instanceof Error && err.name === "AbortError")
    ) {
      return { ok: false, error: "Scan cancelled." };
    }
    const message = err instanceof Error ? err.message : String(err);
    broadcastProgress({
      phase: "error",
      completed: 0,
      total: 1,
      message,
    });
    return { ok: false, error: message };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (
    !message ||
    typeof message !== "object" ||
    typeof (message as { type?: unknown }).type !== "string"
  ) {
    sendResponse({ ok: false, error: "Malformed request." });
    return false;
  }

  const req = message as BackgroundRequest;
  const fromExtension = isExtensionPageSender(sender);
  const fromSorareContent =
    sender.id === chrome.runtime.id &&
    Boolean(sender.tab) &&
    isAllowedSorareUrl(sender.url ?? sender.tab?.url) &&
    CONTENT_ALLOWED_TYPES.has(req.type);

  if (!fromExtension && !fromSorareContent) {
    sendResponse({ ok: false, error: "Unauthorized sender." });
    return false;
  }

  // Open Side Panel synchronously on message receipt before any `await` so Chrome preserves the user gesture token
  if (req.type === "OPEN_SIDE_PANEL") {
    if (req.targetTab) {
      void chrome.storage.local.set({
        [PENDING_TAB_KEY]: req.targetTab,
        ...(req.targetMode || req.targetSubTab
          ? {
              jamassist_pending_nav: {
                tab: req.targetTab,
                mode: req.targetMode,
                subTab: req.targetSubTab,
              },
            }
          : {}),
      });
      broadcastMessage({
        type: "SWITCH_TAB",
        tab: req.targetTab,
        ...(req.targetMode ? { mode: req.targetMode } : {}),
        ...(req.targetSubTab ? { subTab: req.targetSubTab } : {}),
      });
    }
    if (sender.tab?.id !== undefined) {
      chrome.sidePanel
        .open({ tabId: sender.tab.id })
        .then(() => sendResponse({ ok: true, data: true }))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    }
    if (sender.tab?.windowId !== undefined) {
      chrome.sidePanel
        .open({ windowId: sender.tab.windowId })
        .then(() => sendResponse({ ok: true, data: true }))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    }
    sendResponse({
      ok: false,
      error: "No active tab found for sidePanel.open",
    });
    return false;
  }

  void handleMessage(req, sender)
    .then(sendResponse)
    .catch((err) =>
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  return true;
});
