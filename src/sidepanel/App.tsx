import { mergeApiAndDomLineups } from "../shared/domLineupMerge";
import {
  AlertCircle,
  BookOpen,
  Cloud,
  Gem,
  Zap,
  Heart,
  KeyRound,
  Layers,
  Loader2,
  LogIn,
  LogOut,
  Maximize2,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  TrendingDown,
  Trophy,
  UserCheck,
  Wallet,
  Wand2,
  X,
} from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeCollections } from "../calculators/collectionEssenceMath";
import { normalizeSavedRosters, setCardTagInMap } from "../calculators/cardTagsMath";
import {
  formatBoostCooldownRemaining,
  isValidBoostCooldownExpiry,
} from "../calculators/energyBoostMath";
import {
  API_KEY_SPEEDUP,
  DEFAULT_CLOUD_SYNC_WORKER_URL,
  MAX_ESSENCE_BALANCE,
  DEFAULT_SETTINGS,
  getActiveNbaSeasonYear,
  RARITIES,
  RARITY_META,
  RESERVED_USER_SLUGS,
  SIGN_IN_SPEEDUP,
} from "../shared/constants";
import { setLiveGameRules } from "../shared/gameRules";
import { IS_WEB } from "../shared/platform";
import { takeSignInResult, webSignOut, webUser } from "../shared/webSession";
import { WebSignIn } from "./components/WebSignIn";
import type {
  BargainListing,
  BargainMode,
  BargainsResult,
  CardTag,
  CraftPoolResult,
  Currency,
  EssenceMilestoneRule,
  GalleryLiveStatus,
  GalleryResult,
  GameDataSnapshot,
  LiveCraftOverlayPayload,
  ProjectionSource,
  Rarity,
  SavedRosterPreset,
  ScanProgress,
  ScanResult,
  UpdateCheckState,
  UserSettings,
} from "../shared/types";
import {
  cancelScan,
  clearCache,
  clearWatchlistAlerts,
  cloudOAuthLogin,
  connectProgressPort,
  dismissUpdate,
  fetchBargains,
  fetchCraftPool,
  fetchGalleryForLineups,
  getGameData,
  getDetectedUsername,
  getSavedLiveCraftState,
  getSetPackAdvisor,
  getSettings,
  getUpdateStatus,
  openDashboardTab,
  openInActiveTab,
  priceCollection,
  priceCraftCandidates,
  priceGalleryCards,
  priceTopCollections,
  reloadExtension,
  runWatchlistCheck,
  saveSettings,
  scanCollections,
  scanLiveCraftState,
  syncAccountStateFromTabs,
} from "./api";
import { LoadingStage } from "./components/LoadingStage";
import { ChunkErrorBoundary } from "./components/ChunkErrorBoundary";
import { EssenceTubeBar } from "./components/EssenceTubeBar";
import { GalleryAge } from "./components/GalleryAge";
import { CollectionsTab } from "./tabs/CollectionsTab";
import { formatRelativeAge } from "./utils/format";

const BargainsTab = lazy(() =>
  import("./tabs/BargainsTab").then((m) => ({ default: m.BargainsTab })),
);
const CraftTab = lazy(() =>
  import("./tabs/CraftTab").then((m) => ({ default: m.CraftTab })),
);
const GalleryTab = lazy(() =>
  import("./tabs/GalleryTab").then((m) => ({ default: m.GalleryTab })),
);
const SetCollectionsSection = lazy(() =>
  import("./components/SetCollectionsSection").then((m) => ({ default: m.SetCollectionsSection })),
);
const LineupsTab = lazy(() =>
  import("./tabs/LineupsTab").then((m) => ({ default: m.LineupsTab })),
);

const CommandPaletteModal = lazy(() =>
  import("./components/CommandPaletteModal").then((m) => ({ default: m.CommandPaletteModal })),
);
const GuidesModal = lazy(() =>
  import("./components/GuidesModal").then((m) => ({ default: m.GuidesModal })),
);
const SettingsModal = lazy(() =>
  import("./components/SettingsModal").then((m) => ({ default: m.SettingsModal })),
);
const WhatsNewModal = lazy(() =>
  import("./components/WhatsNewModal").then((m) => ({ default: m.WhatsNewModal })),
);
const SupportModal = lazy(() =>
  import("./components/SupportModal").then((m) => ({ default: m.SupportModal })),
);
const TierEditorModal = lazy(() =>
  import("./components/TierEditorModal").then((m) => ({ default: m.TierEditorModal })),
);

type ActiveTab = "collections" | "craft" | "lineups" | "bargains" | "gallery";

function getExtensionVersion(): string {
  try {
    // version_name carries the human build label (e.g. "2.6.7-exp.M1"); Chrome requires numeric `version`.
    const manifest = chrome.runtime.getManifest();
    return manifest.version_name ?? manifest.version;
  } catch {
    return "0.0.0";
  }
}

export function App() {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [updateState, setUpdateState] = useState<UpdateCheckState | null>(null);
  const [usernameDraft, setUsernameDraft] = useState<string>("");
  const [detectedUsername, setDetectedUsername] = useState<string | null>(null);
  // Global Set | Pro mode (mirrors Sorare's own Set / Pro switch). Per-device convenience.
  const [playMode, setPlayMode] = useState<"pro" | "set">(() => {
    try {
      return localStorage.getItem("jamassist_play_mode") === "set" ? "set" : "pro";
    } catch {
      return "pro";
    }
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => "lineups");
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [craftPool, setCraftPool] = useState<CraftPoolResult | null>(null);
  const [liveCraft, setLiveCraft] = useState<LiveCraftOverlayPayload | null>(null);
  const [isLiveCraftSyncing, setIsLiveCraftSyncing] = useState(false);
  const [gameData, setGameData] = useState<GameDataSnapshot | null>(null);
  const [isCheckingRules, setIsCheckingRules] = useState(false);
  const applyGameData = useCallback((data: GameDataSnapshot) => {
    // Rules first: every calculator reads them while the new state renders.
    setLiveGameRules(data.rules);
    setGameData(data);
  }, []);
  const refreshGameRules = useCallback(() => {
    setIsCheckingRules(true);
    getGameData(true).then(applyGameData, () => setIsCheckingRules(false));
  }, [applyGameData]);
  useEffect(() => {
    getGameData().then(applyGameData, () => undefined);
  }, [applyGameData]);
  const [galleryResult, setGalleryResult] = useState<GalleryResult | null>(
    null,
  );
  const [bargainsResult, setBargainsResult] = useState<BargainsResult | null>(
    null,
  );
  const [bargainPoolByKey, setBargainPoolByKey] = useState<
    Record<string, BargainsResult>
  >({});
  /** The list asked for last; `bargainsResult.mode` is the list on screen. */
  const [bargainMode, setBargainMode] = useState<BargainMode>("instant_value");
  /** Counts live deal scans and cancels: an older scan that ends late must not change the screen. */
  const bargainScanId = useRef(0);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isCollectionsInitialScan, setIsCollectionsInitialScan] =
    useState<boolean>(false);
  const [isCraftLoading, setIsCraftLoading] = useState<boolean>(false);
  const [isGalleryLoading, setIsGalleryLoading] = useState<boolean>(false);
  const [isPricingGallery, setIsPricingGallery] = useState<boolean>(false);
  const [isBargainsLoading, setIsBargainsLoading] = useState<boolean>(false);
  const [isWatchlistChecking, setIsWatchlistChecking] = useState<boolean>(false);
  const [isQuestDealsLoading, setIsQuestDealsLoading] =
    useState<boolean>(false);
  const [hasLoadedQuestDeals, setHasLoadedQuestDeals] =
    useState<boolean>(false);
  const [isCraftPricing, setIsCraftPricing] = useState<boolean>(false);
  const [pricingSlug, setPricingSlug] = useState<string | null>(null);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showTierEditor, setShowTierEditor] = useState<boolean>(false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showSupport, setShowSupport] = useState<boolean>(false);
  const [showWhatsNew, setShowWhatsNew] = useState<boolean>(false);
  const [showGuides, setShowGuides] = useState<boolean>(false);
  const [showHeaderMenu, setShowHeaderMenu] = useState<boolean>(false);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  // The menu closes with a click anywhere else and with Escape.
  useEffect(() => {
    if (!showHeaderMenu) return;
    const onPointer = (e: PointerEvent) => {
      if (e.target instanceof Node && !headerMenuRef.current?.contains(e.target)) setShowHeaderMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Only when the keyboard was inside the menu: after a mouse click this would draw a focus ring.
      const items = document.getElementById("header-menu");
      const refocus = items !== null && items.contains(document.activeElement);
      setShowHeaderMenu(false);
      if (refocus) headerMenuRef.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [showHeaderMenu]);
  const [setPackTarget, setSetPackTarget] = useState<{ label: string; price: number }>({
    label: "Bronze Pack",
    price: 1000,
  });
  const [setSubTabNav, setSetSubTabNav] = useState<{
    tab: "daily" | "solo_squad" | "packs" | "overview" | "upgrades";
    seq: number;
  } | null>(null);
  const selectPlayMode = (next: "pro" | "set") => {
    setPlayMode(next);
    try {
      localStorage.setItem("jamassist_play_mode", next);
    } catch {
      // per-device convenience only
    }
    // Craft and Deals are Pro-only (Limited and up).
    if (next === "set") setActiveTab((t) => (t === "craft" || t === "bargains" ? "lineups" : t));
  };
  const navigateTab = (
    tab: ActiveTab,
    mode?: "pro" | "set",
    subTab?: "daily" | "packs" | "overview" | "upgrades",
  ) => {
    if (mode === "pro" || mode === "set") {
      setPlayMode(mode);
      try {
        localStorage.setItem("jamassist_play_mode", mode);
      } catch {
        // per-device convenience only
      }
    } else if (tab === "collections" || tab === "craft" || tab === "bargains") {
      setPlayMode("pro");
      try {
        localStorage.setItem("jamassist_play_mode", "pro");
      } catch {
        // per-device convenience only
      }
    }
    if (subTab === "daily" || subTab === "packs" || subTab === "overview" || subTab === "upgrades") {
      const targetMode = mode ?? playMode;
      try {
        if (targetMode === "pro" && (subTab === "overview" || subTab === "daily" || subTab === "upgrades")) {
          localStorage.setItem("jamassist_lineups_pro_subtab", subTab);
        } else if (subTab === "daily" || subTab === "packs") {
          localStorage.setItem("jamassist_lineups_set_subtab", subTab);
        }
      } catch {
        // ignore storage failure
      }
      setSetSubTabNav((prev) => ({ tab: subTab, seq: (prev?.seq ?? 0) + 1 }));
    }
    setActiveTab(tab);
  };
  /** Goes up when the Set collections must load again (Refresh, new card). */
  const [setCollectionsRefresh, setSetCollectionsRefresh] = useState(0);
  const [initialized, setInitialized] = useState<boolean>(false);
  // The sticky header's height feeds --jam-header-h so the quick-jump bars stick right below it.
  const stickyHeaderRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = stickyHeaderRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() =>
      document.documentElement.style.setProperty("--jam-header-h", `${Math.round(el.getBoundingClientRect().height)}px`),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, [initialized]);
  const [editingUsername, setEditingUsername] = useState<boolean>(false);
  const [hasUnseenWhatsNew, setHasUnseenWhatsNew] = useState<boolean>(() => {
    try {
      return (
        window.localStorage.getItem("jamassist_last_seen_version") !==
        getExtensionVersion()
      );
    } catch {
      return false;
    }
  });
  const [showCmdPalette, setShowCmdPalette] = useState<boolean>(false);
  const [focusApiKeyInSettings, setFocusApiKeyInSettings] =
    useState<boolean>(false);
  const [isHeaderOAuthBusy, setIsHeaderOAuthBusy] = useState<boolean>(false);
  const [oauthExpired, setOAuthExpired] = useState<boolean>(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<
    "account" | undefined
  >(undefined);
  const scanResultRef = useRef<ScanResult | null>(null);
  scanResultRef.current = scanResult;
  const [essenceGainByRarity, setEssenceGainByRarity] = useState<
    Partial<Record<Rarity | "set", { delta: number; key: number }>>
  >({});
  const [autoActivityNotice, setAutoActivityNotice] = useState<string | null>(null);
  const [galleryUpdateNote, setGalleryUpdateNote] = useState<string | null>(null);
  const galleryNoteTimerRef = useRef<number | null>(null);
  const [galleryLive, setGalleryLive] = useState<GalleryLiveStatus | null>(null);
  const [essenceInputFocused, setEssenceInputFocused] = useState<boolean>(false);
  const gainSeqRef = useRef(0);
  const gainClearTimersRef = useRef<Partial<Record<Rarity | "set", number>>>({});
  const xpDeltaSeqRef = useRef(0);
  const xpDeltaClearTimerRef = useRef<number | null>(null);
  const [xpDelta, setXpDelta] = useState<{ delta: number; key: number } | null>(null);
  const latestXpRef = useRef<number | null>(null);
  const autoRefreshTimerRef = useRef<number | null>(null);
  const lastAutoRefreshAtRef = useRef<number>(0);
  const autoNoticeTimerRef = useRef<number | null>(null);
  const appLiveRef = useRef<{
    username: string;
    activeRarity: Rarity;
    currency: Currency;
    inSeasonOnly: boolean;
    activeTab: ActiveTab;
    playMode: "pro" | "set";
    isLoading: boolean;
  }>({
    username: "",
    activeRarity: "limited",
    currency: "EUR",
    inSeasonOnly: true,
    activeTab: "lineups",
    playMode: "pro",
    isLoading: false,
  });

  const isDashboardMode = useMemo(() => {
    if (IS_WEB) return true;
    try {
      return new URLSearchParams(window.location.search).get("view") === "dashboard";
    } catch {
      return false;
    }
  }, []);

  const version = useMemo(() => getExtensionVersion(), []);
  // "2.7.4-exp1" -> red badge "v2.7.4·exp1" (kept on one line); stable builds stay amber.
  const isExperimentalBuild = /-exp/i.test(version);
  const versionBadgeLabel = isExperimentalBuild
    ? `v${version.replace(/-exp\.?/i, "·exp")}`
    : `v${version}`;
  const activeRarity = settings.selectedRarity;
  const activeEssence = settings.essenceByRarity[activeRarity] ?? 0;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowCmdPalette((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const runScan = useCallback(
    async (
      username: string,
      rarity: Rarity,
      currency: Currency,
      inSeasonOnly: boolean,
      forceRefresh = false,
      cacheOnly = false,
    ) => {
      const clean = username.trim().toLowerCase();
      if (!clean) return;
      if (!cacheOnly) {
        const current = scanResultRef.current;
        const hadMatching = Boolean(
          current &&
            current.rarity === rarity &&
            current.inSeasonOnly === inSeasonOnly,
        );
        setProgress(null);
        setIsCollectionsInitialScan(!hadMatching);
        setIsLoading(true);
        setError(null);
      }
      try {
        const res = await scanCollections(
          clean,
          rarity,
          currency,
          inSeasonOnly,
          forceRefresh,
          cacheOnly,
        );
        if (res) {
          setScanResult(res);
        } else if (cacheOnly) {
          setScanResult(null);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.toLowerCase().includes("cancelled")) {
          setError(msg);
        }
      } finally {
        if (!cacheOnly) {
          setIsLoading(false);
          setIsCollectionsInitialScan(false);
        }
      }
    },
    [],
  );

  const loadCraftPool = useCallback(
    async (rarity: Rarity, currency: Currency, forceRefresh = false) => {
      setProgress(null);
      setIsCraftLoading(true);
      setError(null);
      try {
        const res = await fetchCraftPool(rarity, currency, forceRefresh);
        setCraftPool(res);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.toLowerCase().includes("cancelled")) {
          setError(msg);
        }
      } finally {
        setIsCraftLoading(false);
      }
    },
    [],
  );

  const shownPool = useRef<"pro" | "set">("pro");
  shownPool.current = playMode === "set" ? "set" : "pro";
  const loadGallery = useCallback(
    async (
      username: string,
      forceRefresh = false,
      cacheOnly = false,
      scope: "all" | "pro" | "set" = "all",
      automatic = false,
    ) => {
      const clean = username.trim().toLowerCase();
      if (!clean) return;
      if (!cacheOnly) {
        setProgress(null);
        setIsGalleryLoading(true);
        setError(null);
      }
      try {
        const res = await fetchGalleryForLineups(
          clean,
          forceRefresh,
          cacheOnly,
          IS_WEB && scope === "all" ? shownPool.current : scope,
          automatic,
        );
        if (res) {
          setGalleryResult(res);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.toLowerCase().includes("cancelled")) {
          setError(msg);
        }
      } finally {
        if (!cacheOnly) {
          setIsGalleryLoading(false);
        }
      }
    },
    [],
  );

  const loadBargains = useCallback(
    async (
      rarity: Rarity,
      mode: BargainMode,
      currency: Currency,
      forceRefresh = false,
      cacheOnly = false,
    ) => {
      const scanId = cacheOnly ? bargainScanId.current : ++bargainScanId.current;
      if (!cacheOnly) {
        setBargainMode(mode);
        setProgress(null);
        setIsBargainsLoading(true);
        setError(null);
      }
      try {
        const res = await fetchBargains(
          rarity,
          mode,
          currency,
          forceRefresh,
          cacheOnly,
        );
        if (res && scanId === bargainScanId.current) {
          setBargainsResult(res);
          const poolKey = `${res.rarity}:${res.currency}:${res.mode}`;
          setBargainPoolByKey((prev) => ({ ...prev, [poolKey]: res }));
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (scanId === bargainScanId.current && !msg.toLowerCase().includes("cancelled")) {
          setError(msg);
        }
      } finally {
        if (!cacheOnly && scanId === bargainScanId.current) {
          setIsBargainsLoading(false);
        }
      }
    },
    [],
  );

  const handleLoadQuestDeals = useCallback(async () => {
    setProgress(null);
    setIsQuestDealsLoading(true);
    setError(null);
    try {
      // Force fresh fetch in sequential calls so RateLimitQueue handles both cleanly under caps
      const primaryRes = await fetchBargains(
        activeRarity,
        "primary_instant",
        settings.currency,
        true,
        false,
      );
      if (primaryRes) {
        setBargainPoolByKey((prev) => ({
          ...prev,
          [`${primaryRes.rarity}:${primaryRes.currency}:${primaryRes.mode}`]:
            primaryRes,
        }));
      }
      const auctionRes = await fetchBargains(
        activeRarity,
        "ending_auctions",
        settings.currency,
        true,
        false,
      );
      if (auctionRes) {
        setBargainPoolByKey((prev) => ({
          ...prev,
          [`${auctionRes.rarity}:${auctionRes.currency}:${auctionRes.mode}`]:
            auctionRes,
        }));
      }

      const instantRes = await fetchBargains(
        activeRarity,
        "instant_value",
        settings.currency,
        true,
        false,
      );
      if (instantRes) {
        setBargainPoolByKey((prev) => ({
          ...prev,
          [`${instantRes.rarity}:${instantRes.currency}:${instantRes.mode}`]:
            instantRes,
        }));
      }

      if (scanResult && scanResult.rarity === activeRarity) {
        const closestInSeasonTeam = [...scanResult.collections]
          .filter((c) => !c.complete && c.inSeason && Boolean(c.teamSlug))
          .sort((a, b) => {
            const ra = a.slotsCount - a.fulfilledSlotsCount;
            const rb = b.slotsCount - b.fulfilledSlotsCount;
            if (ra !== rb) return ra - rb;
            return b.fulfilledSlotsCount - a.fulfilledSlotsCount;
          })[0];
        if (closestInSeasonTeam) {
          const pricedScan = await priceCollection(
            scanResult.username,
            closestInSeasonTeam.slug,
            scanResult.rarity,
            settings.currency,
            scanResult.inSeasonOnly,
          );
          if (pricedScan) {
            setScanResult(pricedScan);
          }
        }
      }
      setHasLoadedQuestDeals(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes("cancelled")) {
        setError(msg);
      }
    } finally {
      setIsQuestDealsLoading(false);
    }
  }, [activeRarity, scanResult, settings.currency]);

  const allScannedBargains = useMemo(() => {
    const out: BargainListing[] = [];
    const seen = new Set<string>();
    const prefix = `${activeRarity}:${settings.currency}:`;
    for (const [key, res] of Object.entries(bargainPoolByKey)) {
      if (!key.startsWith(prefix)) continue;
      for (const item of res.listings) {
        const uniq = `${item.cardSlug}:${item.isPrimaryOffer ? "p" : item.saleType}`;
        if (!seen.has(uniq)) {
          seen.add(uniq);
          out.push(item);
        }
      }
    }
    return out;
  }, [activeRarity, bargainPoolByKey, settings.currency]);

  useEffect(() => {
    const disconnect = connectProgressPort(
      (nextProgress) => {
        setProgress(nextProgress);
      },
      (partial) => {
        setScanResult(partial);
      },
      (tab, mode, subTab) => {
        navigateTab(tab, mode, subTab);
      },
      (essenceByRarity, commonEssence, deltasByRarity) => {
        const prevMap = latestEssenceRef.current;
        const prevCommon = latestCommonEssenceRef.current ?? 0;
        const computedDeltas: Array<[Rarity | "set", number]> = [];
        for (const r of ["limited", "rare", "super_rare", "unique"] as const) {
          const explicit = deltasByRarity?.[r];
          const fallback = (essenceByRarity[r] ?? 0) - (prevMap[r] ?? 0);
          const pos = typeof explicit === "number" && explicit > 0 ? explicit : fallback > 0 ? fallback : 0;
          if (pos > 0) computedDeltas.push([r, pos]);
        }
        const explicitSet = deltasByRarity?.set;
        const fallbackSet =
          typeof commonEssence === "number" ? commonEssence - prevCommon : 0;
        const posSet =
          typeof explicitSet === "number" && explicitSet > 0
            ? explicitSet
            : fallbackSet > 0
              ? fallbackSet
              : 0;
        if (posSet > 0) computedDeltas.push(["set", posSet]);

        latestEssenceRef.current = essenceByRarity;
        if (typeof commonEssence === "number") {
          latestCommonEssenceRef.current = commonEssence;
        }

        if (computedDeltas.length > 0) {
          setEssenceGainByRarity((prevGains) => {
            const nextGains = { ...prevGains };
            for (const [keyRarity, pos] of computedDeltas) {
              gainSeqRef.current += 1;
              // Gains that follow each other quickly add up to one total.
              nextGains[keyRarity] = {
                delta: (prevGains[keyRarity]?.delta ?? 0) + pos,
                key: gainSeqRef.current,
              };
              const prevTimer = gainClearTimersRef.current[keyRarity];
              if (prevTimer !== undefined) window.clearTimeout(prevTimer);
              gainClearTimersRef.current[keyRarity] = window.setTimeout(() => {
                delete gainClearTimersRef.current[keyRarity];
                setEssenceGainByRarity((cur) => {
                  if (!cur[keyRarity]) return cur;
                  const copy = { ...cur };
                  delete copy[keyRarity];
                  return copy;
                });
              }, 4000);
            }
            return nextGains;
          });
        }

        setSettings((prev) => ({
          ...prev,
          essenceByRarity,
          ...(typeof commonEssence === "number" ? { commonEssence } : {}),
        }));
      },
      (walletBalance) => {
        const curRarity = appLiveRef.current.activeRarity ?? "limited";
        const nextXp =
          walletBalance.xpReserveByRarity?.[curRarity] ?? walletBalance.energyAmount ?? null;
        const prevXp = latestXpRef.current;
        const liveXpChanged =
          typeof nextXp === "number" && typeof prevXp === "number" && nextXp !== prevXp;
        if (typeof nextXp === "number") {
          if (typeof prevXp === "number" && nextXp !== prevXp) {
            xpDeltaSeqRef.current += 1;
            const key = xpDeltaSeqRef.current;
            // Changes that follow each other quickly add up to one total.
            setXpDelta((prev) => ({ delta: (prev?.delta ?? 0) + nextXp - prevXp, key }));
            if (xpDeltaClearTimerRef.current !== null) {
              window.clearTimeout(xpDeltaClearTimerRef.current);
            }
            xpDeltaClearTimerRef.current = window.setTimeout(() => {
              xpDeltaClearTimerRef.current = null;
              setXpDelta(null);
            }, 3500);
          }
          latestXpRef.current = nextXp;
        }
        setSettings((prev) => ({
          ...prev,
          walletBalance,
          ...(liveXpChanged && prev.energyBalance !== null ? { energyBalance: null } : {}),
        }));
      },
      (watchlistAlerts) => {
        setSettings((prev) => ({
          ...prev,
          watchlistAlerts,
        }));
      },
      (domLineups) => {
        setGalleryResult((prev) => {
          if (!prev) return prev;
          const nextLineups = mergeApiAndDomLineups(prev.currentLineups ?? [], domLineups, "live");
          if (JSON.stringify(prev.currentLineups ?? []) === JSON.stringify(nextLineups)) {
            return prev;
          }
          return {
            ...prev,
            currentLineups: nextLineups,
          };
        });
      },
      (pageLineups) => {
        setGalleryResult((prev) => {
          if (!prev || (prev.username && prev.username !== pageLineups.userSlug)) return prev;
          if (JSON.stringify(prev.pageLineups?.lineups ?? []) === JSON.stringify(pageLineups.lineups)) {
            return prev;
          }
          return { ...prev, pageLineups };
        });
      },
      (collectProgress) => {
        setScanResult((prev) =>
          prev && prev.rarity === collectProgress.rarity
            ? { ...prev, liveCollectProgress: collectProgress }
            : prev,
        );
      },
      () => {
        setOAuthExpired(true);
      },
      (payload) => {
        setLiveCraft(payload);
      },
      (event) => {
        const live = appLiveRef.current;
        if (!live.username) return;
        const label =
          event.reason === "collect_progress"
            ? "Collect synced"
            : event.reason === "claim"
              ? "Reward synced"
              : "New card synced";
        setAutoActivityNotice(label);
        if (autoNoticeTimerRef.current !== null) window.clearTimeout(autoNoticeTimerRef.current);
        autoNoticeTimerRef.current = window.setTimeout(() => {
          autoNoticeTimerRef.current = null;
          setAutoActivityNotice(null);
        }, 3200);

        if (autoRefreshTimerRef.current !== null) return;
        autoRefreshTimerRef.current = window.setTimeout(() => {
          autoRefreshTimerRef.current = null;
          const cur = appLiveRef.current;
          if (!cur.username) return;
          const now = Date.now();
          if (now - lastAutoRefreshAtRef.current < 15_000) return;
          lastAutoRefreshAtRef.current = now;
          // The background loads the cards again by itself (galleryLive.ts).
          if (cur.activeTab === "collections" && cur.playMode === "set") {
            if (event.reason !== "collect_progress") setSetCollectionsRefresh((n) => n + 1);
          } else if (cur.activeTab === "collections" && !cur.isLoading) {
            void runScan(cur.username, cur.activeRarity, cur.currency, cur.inSeasonOnly, true, false);
          }
        }, 1600);
      },
      ({ gallery: updatedGallery, addedPlayerNames }) => {
        setGalleryResult(updatedGallery);
        const note =
          addedPlayerNames.length > 0
            ? `Added ${addedPlayerNames.slice(0, 2).join(", ")}${addedPlayerNames.length > 2 ? ` +${addedPlayerNames.length - 2}` : ""} - lineups updated`
            : "New card added - lineups updated";
        setGalleryUpdateNote(note);
        if (galleryNoteTimerRef.current !== null) window.clearTimeout(galleryNoteTimerRef.current);
        galleryNoteTimerRef.current = window.setTimeout(() => {
          galleryNoteTimerRef.current = null;
          setGalleryUpdateNote(null);
        }, 6000);
      },
      (data) => {
        setIsCheckingRules(false);
        if (data) applyGameData(data);
      },
      // Changed outside this panel: Cloud Sync, or a card tag set on a Sorare page.
      (changed) => {
        setSettings((prev) => ({ ...prev, ...changed }));
      },
      ({ status, gallery: reloaded, removedSlugs }) => {
        if (status) setGalleryLive(status);
        if (reloaded && reloaded.username === appLiveRef.current.username) {
          setGalleryResult(reloaded);
          setSetCollectionsRefresh((n) => n + 1);
        }
        if (removedSlugs) {
          const gone = new Set(removedSlugs);
          setGalleryResult((prev) =>
            prev ? { ...prev, commonCards: prev.commonCards.filter((c) => !gone.has(c.slug.toLowerCase())) } : prev,
          );
        }
      },
    );

    void (async () => {
      try {
        const saved = await getSavedLiveCraftState();
        if (saved?.snapshot || saved?.analysis) setLiveCraft(saved);
      } catch {
        // Ignore
      }
    })();

    void scanLiveCraftState()
      .then((fresh) => {
        if (fresh?.snapshot || fresh?.analysis) setLiveCraft(fresh);
      })
      .catch(() => {});

    void getUpdateStatus()
      .then(setUpdateState)
      .catch(() => {});

    void (async () => {
      try {
        const [loaded, detected, pendingRaw] = await Promise.all([
          getSettings(),
          getDetectedUsername(),
          chrome.storage.local.get(["jamassist_pending_tab", "jamassist_pending_nav"]),
        ]);
        setSettings(loaded);
        const signIn = IS_WEB ? takeSignInResult() : null;
        if (signIn && !signIn.ok) setError(signIn.error);
        // Just signed in: show that manager, with all cards.
        const signedInAs = signIn?.ok ? webUser()?.slug : undefined;
        const safeDetected =
          detected && !RESERVED_USER_SLUGS.has(detected.toLowerCase())
            ? detected
            : null;
        setDetectedUsername(safeDetected);
        const urlTab = new URLSearchParams(window.location.search).get("tab") as
          | ActiveTab
          | null;
        const pendingTab = pendingRaw?.jamassist_pending_tab as
          | ActiveTab
          | undefined;
        const pendingNav = pendingRaw?.jamassist_pending_nav as
          | {
              tab?: ActiveTab;
              mode?: "pro" | "set";
              subTab?: "daily" | "packs" | "overview" | "upgrades";
            }
          | undefined;
        const resolvedTab = urlTab ?? pendingNav?.tab ?? pendingTab;
        if (
          resolvedTab === "craft" ||
          resolvedTab === "collections" ||
          resolvedTab === "lineups" ||
          resolvedTab === "bargains" ||
          resolvedTab === "gallery"
        ) {
          navigateTab(resolvedTab, pendingNav?.mode, pendingNav?.subTab);
          if (pendingTab || pendingNav) {
            void chrome.storage.local.remove(["jamassist_pending_tab", "jamassist_pending_nav"]);
          }
        }
        const initialUser = signedInAs ?? (loaded.username || safeDetected || "");
        if (signedInAs && signedInAs !== loaded.username) setSettings(await saveSettings({ username: signedInAs }));
        setUsernameDraft(initialUser);

        // Cache-only on startup so opening Side Panel never blasts Sorare with automatic API calls.
        // Wait briefly for local cache reads before showing the workspace so the UI never flashes empty.
        const cacheHydrationTasks: Promise<unknown>[] = [
          loadBargains(loaded.selectedRarity, "instant_value", loaded.currency, false, true),
        ];
        if (initialUser) {
          cacheHydrationTasks.push(
            runScan(
              initialUser,
              loaded.selectedRarity,
              loaded.currency,
              loaded.inSeasonOnly,
              false,
              true,
            ),
            loadGallery(initialUser, false, true),
          );
        }
        await Promise.race([
          Promise.allSettled(cacheHydrationTasks),
          new Promise<void>((resolve) => window.setTimeout(resolve, 800)),
        ]);
        setInitialized(true);
        void syncAccountStateFromTabs().catch(() => {});
        if (signedInAs) void loadGallery(signedInAs, true);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setInitialized(true);
      }
    })();

    const onStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName !== "local") return;
      const updatedTags = (
        changes.jamassist_overlay_lookup_v1?.newValue as
          | { ownCardTags?: Record<string, CardTag> }
          | undefined
      )?.ownCardTags;
      if (updatedTags && typeof updatedTags === "object") {
        setSettings((prev) => ({ ...prev, cardTags: updatedTags }));
      }
      const updatedCooldowns = changes.jamassist_card_cooldowns_v1?.newValue as
        | Record<string, { label: string; expiresAtMs: number }>
        | undefined;
      if (updatedCooldowns && typeof updatedCooldowns === "object") {
        const now = Date.now();
        setGalleryResult((prev) => {
          if (!prev) return prev;
          let changed = false;
          const nextCards = prev.cards.map((c) => {
            const cd = updatedCooldowns[c.slug.toLowerCase()];
            if (cd && isValidBoostCooldownExpiry(cd.expiresAtMs, now)) {
              const liveLabel = formatBoostCooldownRemaining(cd.expiresAtMs, now) ?? cd.label;
              if (c.boostCooldownUntilMs !== cd.expiresAtMs || c.boostCooldownLabel !== liveLabel) {
                changed = true;
                return {
                  ...c,
                  boostCooldownUntilMs: cd.expiresAtMs,
                  boostCooldownLabel: liveLabel,
                };
              }
              return c;
            }
            if (c.boostCooldownUntilMs !== undefined || c.boostCooldownLabel !== undefined) {
              changed = true;
              return {
                ...c,
                boostCooldownUntilMs: undefined,
                boostCooldownLabel: undefined,
              };
            }
            return c;
          });
          return changed ? { ...prev, cards: nextCards } : prev;
        });
      }
    };
    try {
      chrome.storage?.onChanged?.addListener(onStorageChange);
    } catch {
      // Ignore in SSR / test environments
    }

    return () => {
      disconnect();
      try {
        chrome.storage?.onChanged?.removeListener(onStorageChange);
      } catch {
        // Ignore
      }
    };
  }, [runScan]);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  useEffect(() => {
    if (playMode !== "set") return;
    let cancelled = false;
    getSetPackAdvisor()
      .then((advisor) => {
        if (cancelled) return;
        const essencePacks = (advisor?.packs ?? [])
          .filter((p) => p.currency === "COMMON_ESSENCE" && p.price > 0)
          .sort((a, b) => a.price - b.price);
        if (essencePacks.length > 0) {
          const cheapest = essencePacks[0];
          const label = /bronze/i.test(cheapest.title) ? "Bronze Pack" : cheapest.title;
          setSetPackTarget({ label, price: cheapest.price });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [playMode]);

  // Keep Craft tab live-synced with open sorare.com/nba/essence tabs (clues, picks, Snowglobe)
  useEffect(() => {
    if (activeTab !== "craft" || playMode !== "pro") return undefined;
    let cancelled = false;
    let inFlight = false;
    const syncOnce = () => {
      if (cancelled || inFlight) return;
      if (typeof document !== "undefined" && document.hidden) return;
      inFlight = true;
      void scanLiveCraftState()
        .then((fresh) => {
          if (!cancelled && (fresh?.snapshot || fresh?.analysis)) {
            setLiveCraft(fresh);
          }
        })
        .catch(() => {})
        .finally(() => {
          inFlight = false;
        });
    };
    syncOnce();
    const id = window.setInterval(syncOnce, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [activeTab, playMode]);

  // Longevity auto-sync: quietly refresh stale live data (>15m old) when returning to the side panel
  useEffect(() => {
    const STALE_MS = 15 * 60_000;
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      const targetUser = (settings.username || detectedUsername || "").trim();
      if (!targetUser || isGalleryLoading || !galleryResult) return;
      if (Date.now() - galleryResult.fetchedAt >= STALE_MS) {
        void loadGallery(targetUser, false, false, "all", true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [detectedUsername, galleryResult, isGalleryLoading, settings.username]);

  const updateSettings = useCallback(async (patch: Partial<UserSettings>) => {
    setSettings((prev) => ({
      ...prev,
      ...patch,
      essenceByRarity: {
        ...prev.essenceByRarity,
        ...(patch.essenceByRarity ?? {}),
      },
      milestoneRulesByRarity: {
        ...prev.milestoneRulesByRarity,
        ...(patch.milestoneRulesByRarity ?? {}),
      },
    }));
    const saved = await saveSettings(patch);
    setSettings(saved);
    return saved;
  }, []);

  /** Loads what the open tab shows. Every other tab except Collections works from the gallery. */
  const loadForManager = async (username: string, cacheOnly = false) => {
    if (galleryResult && galleryResult.username.toLowerCase() !== username.toLowerCase()) {
      setGalleryResult(null);
      setScanResult(null);
    }
    if (activeTab === "collections" && playMode === "pro") {
      await runScan(username, activeRarity, settings.currency, settings.inSeasonOnly, false, cacheOnly);
    } else {
      await loadGallery(username, false, cacheOnly);
    }
  };

  const handleSubmitUsername = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = usernameDraft.trim().toLowerCase();
    if (!clean) {
      setError("Please enter a Sorare username or slug.");
      return;
    }
    await updateSettings({ username: clean, usernameLockedByUser: true });
    await loadForManager(clean);
  };

  const handleUseDetected = async () => {
    if (!detectedUsername) return;
    setUsernameDraft(detectedUsername);
    await updateSettings({
      username: detectedUsername,
      usernameLockedByUser: true,
    });
    await loadForManager(detectedUsername);
  };

  const handleSelectRarity = async (rarity: Rarity) => {
    setHasLoadedQuestDeals(false);
    await updateSettings({ selectedRarity: rarity });
    const targetUser = (settings.username || usernameDraft).trim();
    if (activeTab === "collections" && targetUser) {
      // Load from cache automatically; click Scan/Refresh if not cached yet
      await runScan(
        targetUser,
        rarity,
        settings.currency,
        settings.inSeasonOnly,
        false,
        true,
      );
    }
  };

  const handleToggleCurrency = async () => {
    setHasLoadedQuestDeals(false);
    const prevCurrency: Currency = settings.currency;
    const nextCurrency: Currency = prevCurrency === "USD" ? "EUR" : "USD";
    setGalleryResult((prev) => {
      if (!prev) return prev;
      const defaultCur = prev.floorsCurrency ?? prevCurrency;
      return {
        ...prev,
        floorsCurrency: defaultCur,
        cards: prev.cards.map((c) => ({
          ...c,
          lowestAskCurrency:
            c.lowestAskCurrency ??
            (typeof c.lowestAskCents === "number" ? defaultCur : undefined),
          auctionBidCurrency:
            c.auctionBidCurrency ??
            (typeof c.auctionBidCents === "number" ? defaultCur : undefined),
        })),
      };
    });
    await updateSettings({ currency: nextCurrency });
    const targetUser = (settings.username || usernameDraft).trim();
    if (activeTab === "collections" && playMode === "pro" && targetUser) {
      await runScan(
        targetUser,
        activeRarity,
        nextCurrency,
        settings.inSeasonOnly,
        false,
        true,
      );
    } else if (activeTab === "craft" && craftPool) {
      await loadCraftPool(activeRarity, nextCurrency, false);
    } else if (activeTab === "bargains" && bargainsResult) {
      await loadBargains(activeRarity, bargainsResult.mode, nextCurrency, false, true);
    }
  };

  const handleToggleInSeasonOnly = async () => {
    const nextScope = !settings.inSeasonOnly;
    await updateSettings({ inSeasonOnly: nextScope });
    const targetUser = (settings.username || usernameDraft).trim();
    if (targetUser) {
      await runScan(
        targetUser,
        activeRarity,
        settings.currency,
        nextScope,
        false,
        false,
      );
    }
  };

  const handlePriceCollection = async (collectionSlug: string) => {
    if (!scanResult || pricingSlug) return;
    setPricingSlug(collectionSlug);
    setError(null);
    try {
      const updated = await priceCollection(
        scanResult.username,
        collectionSlug,
        scanResult.rarity,
        settings.currency,
        scanResult.inSeasonOnly,
      );
      if (updated) {
        setScanResult(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPricingSlug(null);
    }
  };

  const handlePriceTopCollections = async (collectionSlugs: string[]) => {
    if (!scanResult || pricingSlug || collectionSlugs.length === 0) return;
    setPricingSlug("__batch__");
    setError(null);
    try {
      const updated = await priceTopCollections(
        scanResult.username,
        collectionSlugs,
        scanResult.rarity,
        settings.currency,
        scanResult.inSeasonOnly,
      );
      if (updated) {
        setScanResult(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPricingSlug(null);
    }
  };

  const handlePriceCraftCandidates = async (playerSlugs: string[]) => {
    if (isCraftPricing || playerSlugs.length === 0) return;
    setIsCraftPricing(true);
    setError(null);
    try {
      const updated = await priceCraftCandidates(
        activeRarity,
        settings.currency,
        playerSlugs,
      );
      if (updated) {
        setCraftPool(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsCraftPricing(false);
    }
  };

  const handleCancelScan = async () => {
    bargainScanId.current += 1;
    await cancelScan();
    setProgress(null);
    setIsLoading(false);
    setIsCollectionsInitialScan(false);
    setIsCraftLoading(false);
    setIsGalleryLoading(false);
    setIsBargainsLoading(false);
    setIsWatchlistChecking(false);
    setIsQuestDealsLoading(false);
    setPricingSlug(null);
  };

  const handleRefreshActiveTab = () => {
    if (activeTab === "collections" && playMode === "set") {
      setSetCollectionsRefresh((n) => n + 1);
      return;
    }
    if (activeTab === "craft") {
      void loadCraftPool(activeRarity, settings.currency, true);
      return;
    }
    if (activeTab === "bargains") {
      void loadBargains(activeRarity, bargainsResult?.mode ?? bargainMode, settings.currency, true, false);
      return;
    }
    const targetUser = (settings.username || usernameDraft).trim();
    if (activeTab === "lineups" || activeTab === "gallery") {
      if (targetUser) {
        const scope = galleryResult ? (playMode === "set" ? "set" : "pro") : "all";
        void loadGallery(targetUser, true, false, scope);
      }
      return;
    }
    if (targetUser) {
      void runScan(
        targetUser,
        activeRarity,
        settings.currency,
        settings.inSeasonOnly,
        true,
        false,
      );
    }
  };

  const handlePriceGallery = useCallback(async () => {
    const targetUser = (settings.username || usernameDraft).trim().toLowerCase();
    if (!targetUser) return;
    setIsPricingGallery(true);
    setError(null);
    try {
      const updated = await priceGalleryCards(
        targetUser,
        activeRarity,
        settings.currency,
      );
      setGalleryResult(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes("cancelled")) {
        setError(msg);
      }
    } finally {
      setIsPricingGallery(false);
    }
  }, [activeRarity, settings.currency, settings.username, usernameDraft]);

  const essenceTimerRef = useRef<number | null>(null);
  const commonEssenceTimerRef = useRef<number | null>(null);
  const latestEssenceRef = useRef(settings.essenceByRarity);
  latestEssenceRef.current = settings.essenceByRarity;
  const latestCommonEssenceRef = useRef(settings.commonEssence);
  latestCommonEssenceRef.current = settings.commonEssence;

  appLiveRef.current = {
    username: (settings.username || usernameDraft || detectedUsername || "").trim().toLowerCase(),
    activeRarity,
    currency: settings.currency,
    inSeasonOnly: settings.inSeasonOnly,
    activeTab,
    playMode,
    isLoading,
  };

  useEffect(() => {
    return () => {
      if (essenceTimerRef.current !== null) window.clearTimeout(essenceTimerRef.current);
      if (commonEssenceTimerRef.current !== null) window.clearTimeout(commonEssenceTimerRef.current);
      if (autoRefreshTimerRef.current !== null) window.clearTimeout(autoRefreshTimerRef.current);
      if (autoNoticeTimerRef.current !== null) window.clearTimeout(autoNoticeTimerRef.current);
      for (const id of Object.values(gainClearTimersRef.current)) {
        if (id !== undefined) window.clearTimeout(id);
      }
    };
  }, []);

  const handleEssenceChange = (val: string) => {
    const parsed = Math.max(0, Math.min(MAX_ESSENCE_BALANCE, Math.floor(Number(val) || 0)));
    const targetRarity = activeRarity;
    setSettings((prev) => {
      const nextMap = {
        ...prev.essenceByRarity,
        [targetRarity]: parsed,
      };
      latestEssenceRef.current = nextMap;
      return {
        ...prev,
        essenceByRarity: nextMap,
      };
    });
    if (essenceTimerRef.current !== null) {
      window.clearTimeout(essenceTimerRef.current);
    }
    essenceTimerRef.current = window.setTimeout(() => {
      essenceTimerRef.current = null;
      void saveSettings({
        essenceByRarity: {
          ...latestEssenceRef.current,
          [targetRarity]: parsed,
        },
      }).catch(() => {});
    }, 250);
  };

  const handleCommonEssenceChange = (val: string) => {
    const trimmed = val.trim();
    const parsed = trimmed === "" ? 0 : Math.max(0, Math.min(MAX_ESSENCE_BALANCE, Math.floor(Number(trimmed) || 0)));
    setSettings((prev) => ({
      ...prev,
      commonEssence: parsed,
    }));
    if (commonEssenceTimerRef.current !== null) {
      window.clearTimeout(commonEssenceTimerRef.current);
    }
    commonEssenceTimerRef.current = window.setTimeout(() => {
      commonEssenceTimerRef.current = null;
      void saveSettings({ commonEssence: parsed }).catch(() => {});
    }, 250);
  };

  const handleSaveTiers = (rules: EssenceMilestoneRule[]) => {
    void updateSettings({
      milestoneRulesByRarity: {
        ...settings.milestoneRulesByRarity,
        [activeRarity]: rules,
      },
    });
  };

  const collectionNeedSlugs = useMemo(() => {
    const set = new Set<string>();
    if (!scanResult) return set;
    for (const slots of Object.values(scanResult.missingSlotsByCollection)) {
      for (const s of slots) {
        set.add(s.playerSlug);
      }
    }
    return set;
  }, [scanResult]);
  // A craft gives a card of this season, so it cannot fill a slot of an older one.
  const craftNeedSlugs = useMemo(() => {
    const slots = scanResult?.rarity === activeRarity ? Object.values(scanResult.missingSlotsByCollection).flat() : [];
    return new Set(
      slots.filter((s) => s.seasonYear === null || s.seasonYear === getActiveNbaSeasonYear()).map((s) => s.playerSlug),
    );
  }, [activeRarity, scanResult]);

  const analysis = useMemo(() => {
    if (!scanResult || scanResult.rarity !== activeRarity) {
      return {
        analyses: [],
        summary: {
          totalEssenceEarnable: 0,
          cheapestNextMilestone: null,
          bestEfficiencyPick: null,
          craftReadyMatches: [],
          remainingEssenceGap: Math.max(
            0,
            settings.craftThreshold - activeEssence,
          ),
        },
      };
    }

    return analyzeCollections({
      collections: scanResult.collections,
      missingSlotsByCollection: scanResult.missingSlotsByCollection,
      marketPrices: scanResult.marketPrices,
      milestoneRules: settings.milestoneRulesByRarity[activeRarity] ?? [],
      currentEssenceBalance: activeEssence,
      craftThreshold: settings.craftThreshold,
      milestoneSource: "preset",
    });
  }, [
    activeEssence,
    activeRarity,
    scanResult,
    settings.craftThreshold,
    settings.milestoneRulesByRarity,
  ]);

  const essencePct = Math.min(
    100,
    Math.round((activeEssence / settings.craftThreshold) * 100),
  );
  const essenceGap = Math.max(0, settings.craftThreshold - activeEssence);
  const craftReadyCount =
    settings.craftThreshold > 0 ? Math.floor(activeEssence / settings.craftThreshold) : 0;
  const commonEssenceVal = typeof settings.commonEssence === "number" ? settings.commonEssence : 0;
  const setEssencePct = Math.min(
    100,
    Math.round((commonEssenceVal / Math.max(1, setPackTarget.price)) * 100),
  );
  const setEssenceGap = Math.max(0, setPackTarget.price - commonEssenceVal);
  const setPackReadyCount =
    setPackTarget.price > 0 ? Math.floor(commonEssenceVal / setPackTarget.price) : 0;
  const isSetBar = playMode === "set";
  // Before anything was read or typed, 0 would be a guess: show "--" instead.
  const essenceKnown =
    typeof settings.commonEssence === "number" ||
    Boolean(settings.walletBalance?.updatedAt) ||
    Object.values(settings.essenceByRarity).some((v) => v > 0);
  const barAmount = isSetBar ? commonEssenceVal : activeEssence;
  const barPct = isSetBar ? setEssencePct : essencePct;
  const barRarity: Rarity | "set" = isSetBar ? "set" : activeRarity;
  const barReady = isSetBar ? setEssenceGap === 0 : essenceGap === 0;
  const activeGain = essenceGainByRarity[barRarity] ?? null;
  const [animatedEssence, setAnimatedEssence] = useState<number>(barAmount);
  const animatedEssenceRef = useRef<number>(barAmount);
  const prevBarRarityRef = useRef<Rarity | "set">(barRarity);

  useEffect(() => {
    const reducedMotion =
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    if (
      prevBarRarityRef.current !== barRarity ||
      essenceInputFocused ||
      reducedMotion ||
      typeof window === "undefined" ||
      typeof window.requestAnimationFrame !== "function"
    ) {
      prevBarRarityRef.current = barRarity;
      animatedEssenceRef.current = barAmount;
      setAnimatedEssence(barAmount);
      return undefined;
    }

    const startVal = animatedEssenceRef.current;
    if (startVal === barAmount) return undefined;
    const diff = barAmount - startVal;
    const startTs = performance.now();
    const durationMs = 650;
    let rafId = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - startTs) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const val = Math.round(startVal + diff * eased);
      animatedEssenceRef.current = val;
      setAnimatedEssence(val);
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        animatedEssenceRef.current = barAmount;
        setAnimatedEssence(barAmount);
      }
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [barAmount, barRarity, essenceInputFocused]);
  const activeLiveXp =
    settings.walletBalance?.xpReserveByRarity?.[activeRarity] ??
    settings.walletBalance?.energyAmount ??
    null;
  latestXpRef.current = activeLiveXp;
  const [animatedLiveXp, setAnimatedLiveXp] = useState<number | null>(activeLiveXp);
  const animatedLiveXpRef = useRef<number | null>(activeLiveXp);

  useEffect(() => {
    const reducedMotion =
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    if (
      activeLiveXp === null ||
      reducedMotion ||
      typeof window === "undefined" ||
      typeof window.requestAnimationFrame !== "function"
    ) {
      animatedLiveXpRef.current = activeLiveXp;
      setAnimatedLiveXp(activeLiveXp);
      return undefined;
    }

    const startVal = animatedLiveXpRef.current;
    if (startVal === null || startVal === activeLiveXp) {
      animatedLiveXpRef.current = activeLiveXp;
      setAnimatedLiveXp(activeLiveXp);
      return undefined;
    }
    const diff = activeLiveXp - startVal;
    const startTs = performance.now();
    const durationMs = 650;
    let rafId = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - startTs) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const val = Math.round(startVal + diff * eased);
      animatedLiveXpRef.current = val;
      setAnimatedLiveXp(val);
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        animatedLiveXpRef.current = activeLiveXp;
        setAnimatedLiveXp(activeLiveXp);
      }
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeLiveXp]);

  const anyLoading =
    isLoading ||
    isCraftLoading ||
    isGalleryLoading ||
    isPricingGallery ||
    isBargainsLoading ||
    isWatchlistChecking ||
    isQuestDealsLoading;

  const hasCollectionsData = Boolean(
    scanResult &&
      scanResult.rarity === activeRarity &&
      scanResult.inSeasonOnly === settings.inSeasonOnly,
  );
  const hasCraftData = Boolean(
    craftPool && craftPool.rarity === activeRarity && craftPool.currency === settings.currency,
  );
  const hasLineupsOrGalleryData = Boolean(galleryResult);
  const hasBargainsData = Boolean(
    bargainsResult &&
      bargainsResult.rarity === activeRarity &&
      bargainsResult.currency === settings.currency,
  );

  const liveLineupBadge = useMemo(() => {
    const lineups = galleryResult?.pageLineups?.lineups ?? [];
    const live = lineups.filter(
      (l) => l.fixtureState === "started" && (l.score !== null || (l.rank !== null && l.rank > 0)),
    );
    if (live.length === 0) return null;
    const sorted = [...live].sort((a, b) => {
      const ra = a.rank && a.rank > 0 ? a.rank : Number.MAX_SAFE_INTEGER;
      const rb = b.rank && b.rank > 0 ? b.rank : Number.MAX_SAFE_INTEGER;
      if (ra !== rb) return ra - rb;
      return (b.score ?? 0) - (a.score ?? 0);
    });
    return {
      rank: sorted[0].rank,
      score: sorted[0].score,
      count: live.length,
    };
  }, [galleryResult?.pageLineups?.lineups]);

  // The website loads Pro and Set cards apart, each when it is first shown.
  const cardPool = playMode === "set" ? "set" : "pro";
  const isPoolMissing = IS_WEB && galleryResult?.poolFetchedAt?.[cardPool] === 0;
  const poolUsername = settings.username;
  useEffect(() => {
    if (!isPoolMissing || !poolUsername || (activeTab !== "lineups" && activeTab !== "gallery")) return;
    void loadGallery(poolUsername, false, false, cardPool);
  }, [activeTab, cardPool, isPoolMissing, loadGallery, poolUsername]);

  const isActiveTabInitialLoading =
    !initialized ||
    (activeTab === "collections" &&
      playMode === "pro" &&
      isLoading &&
      (isCollectionsInitialScan || !hasCollectionsData)) ||
    (activeTab === "craft" && isCraftLoading && !hasCraftData) ||
    (activeTab === "lineups" && isGalleryLoading && (!hasLineupsOrGalleryData || isPoolMissing)) ||
    (activeTab === "bargains" && isBargainsLoading && !hasBargainsData) ||
    (activeTab === "gallery" && isGalleryLoading && (!hasLineupsOrGalleryData || isPoolMissing));

  const loadingStageMeta = useMemo(() => {
    if (!initialized) {
      return {
        title: "Loading Sorare NBA Essentials",
        subtitle: "Restoring cached workspace & settings...",
      };
    }
    const rarityLabel = RARITY_META[activeRarity].label;
    if (activeTab === "collections") {
      return {
        title: `Scanning ${rarityLabel} Collections`,
        subtitle: "Loading collections, League Quests & market floors...",
      };
    }
    if (activeTab === "craft") {
      return {
        title: `Loading ${rarityLabel} Craft Pool`,
        subtitle: "Fetching craft candidates & clue probabilities...",
      };
    }
    if (activeTab === "bargains") {
      return {
        title: `Scanning ${rarityLabel} Market Deals`,
        subtitle: "Fetching live instant buys & ending auctions...",
      };
    }
    if (activeTab === "gallery") {
      return {
        title: playMode === "set" ? "Loading Set Gallery" : `Loading ${rarityLabel} Gallery`,
        subtitle: "Fetching cards, sealed state & season stats...",
      };
    }
    return {
      title: playMode === "set" ? "Loading Set Lineups" : `Loading ${rarityLabel} Lineups`,
      subtitle: "Fetching cards, NBA schedule and injuries...",
    };
  }, [activeRarity, activeTab, initialized, playMode]);

  const progressAccentRarity: Rarity | "set" = playMode === "set" ? "set" : activeRarity;

  return (
    <div
      className="jam-canvas min-h-screen text-slate-100"
      data-theme={settings.theme}
      data-density={settings.density ?? "cozy"}
    >
      <div className={isDashboardMode ? "jam-dashboard-mode" : ""}>
      <div ref={stickyHeaderRef} className="jam-sticky-wrap sticky top-0 z-30 px-2.5 pb-1 pt-2">
        <header className="glass-chrome rounded-2xl px-2.5 py-2">
          <h1 className="sr-only">pjampjam&apos;s Sorare NBA Essentials</h1>
          {/* Row 1: username (left), Fast Mode bolt, Refresh, Guides, overflow menu */}
          <div className="flex items-center gap-1.5">
            {isDashboardMode && (
              <span className="jam-logo-badge flex h-7 w-7 shrink-0 items-center justify-center">
                <img src="/logo.png" alt="pjampjam's Sorare NBA Essentials" className="h-full w-full object-contain" />
              </span>
            )}

            <div className="flex min-w-0 flex-1 items-center gap-1">
              {settings.username && !editingUsername ? (
                <>
                  <button
                    type="button"
                    onClick={() => setEditingUsername(true)}
                    className="glass-pill inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold text-slate-100 hover:border-sky-400/50"
                    title="Change the Sorare manager"
                  >
                    <span className="truncate">@{settings.username}</span>
                    <Pencil className="h-2.5 w-2.5 shrink-0 text-slate-400" />
                  </button>
                  {settings.cloudSyncUsername ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsInitialTab("account");
                        setShowSettings(true);
                      }}
                      className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
                      title={`Signed in as @${settings.cloudSyncUsername}. Click for account settings.`}
                      aria-label="Cloud Sync connected, open Account settings"
                    >
                      <Cloud className="h-3 w-3 shrink-0 text-emerald-300" />
                      <span className="hidden min-[380px]:inline">Synced</span>
                    </button>
                  ) : IS_WEB ? null : (
                    <button
                      type="button"
                      disabled={isHeaderOAuthBusy}
                      onClick={() => {
                        if (isHeaderOAuthBusy) return;
                        setIsHeaderOAuthBusy(true);
                        setError(null);
                        void cloudOAuthLogin(
                          settings.cloudSyncWorkerUrl || DEFAULT_CLOUD_SYNC_WORKER_URL,
                        )
                          .then(async (res) => {
                            const refreshed = await getSettings();
                            setSettings(refreshed);
                            if (!refreshed.username && res.username) {
                              setUsernameDraft(res.username);
                              await updateSettings({ username: res.username });
                              void loadForManager(res.username);
                            }
                          })
                          .catch((err) => {
                            setError(
                              err instanceof Error ? err.message : "Sorare OAuth sign-in failed.",
                            );
                          })
                          .finally(() => {
                            setIsHeaderOAuthBusy(false);
                          });
                      }}
                      className="jam-btn-secondary inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition disabled:opacity-50"
                      title="Sign in with Sorare: faster loading and the same data on all your devices"
                      aria-label="Sign in with Sorare"
                    >
                      {isHeaderOAuthBusy ? (
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                      ) : (
                        <LogIn className="h-3 w-3 shrink-0" />
                      )}
                      <span className="hidden min-[400px]:inline">{isHeaderOAuthBusy ? "..." : "Sign in"}</span>
                    </button>
                  )}
                </>
              ) : (
                <form
                  onSubmit={(e) => {
                    void handleSubmitUsername(e);
                    setEditingUsername(false);
                  }}
                  className="flex w-full items-center gap-1"
                >
                  <input
                    type="text"
                    value={usernameDraft}
                    onChange={(e) => setUsernameDraft(e.target.value)}
                    placeholder="Sorare username..."
                    aria-label="Sorare username or slug"
                    autoFocus={editingUsername}
                    className="glass-pill h-7 w-full min-w-0 rounded-lg px-2.5 text-[11px] text-slate-100 placeholder-slate-400 focus:border-sky-400"
                  />
                  <button
                    type="submit"
                    disabled={anyLoading || !usernameDraft.trim()}
                    className="glass-pill h-7 shrink-0 rounded-lg px-2.5 text-[11px] font-semibold text-slate-100 transition hover:border-sky-400/50 disabled:opacity-50"
                  >
                    Scan
                  </button>
                </form>
              )}
              {IS_WEB && <WebSignIn />}
            </div>

            {!IS_WEB && <button
              type="button"
              onClick={() => {
                setSettingsInitialTab("account");
                setShowSettings(true);
              }}
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition ${
                settings.sorareApiKey
                  ? "border-sky-400/45 bg-sky-500/18 text-sky-300 hover:border-sky-300/70 hover:bg-sky-500/28"
                  : settings.cloudSyncUsername
                    ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-300 hover:border-emerald-300/70 hover:bg-emerald-500/25"
                    : "border-white/10 bg-white/[0.04] text-slate-400 hover:border-white/20 hover:text-slate-200"
              }`}
              title={
                settings.sorareApiKey
                  ? `Loading speed: fastest (your Sorare API key is on). Click for Settings.`
                  : settings.cloudSyncUsername
                    ? `Loading speed: fast (signed in with Sorare). Click for Settings.`
                    : `Loading speed: slow. Sign in with Sorare to load ${SIGN_IN_SPEEDUP}x more at once, or add an API key for ${API_KEY_SPEEDUP}x.`
              }
              aria-label={
                settings.sorareApiKey
                  ? "Fast Mode active, open Account settings"
                  : settings.cloudSyncUsername
                    ? "OAuth Mode active, open Account settings"
                    : "Public mode, open Account settings"
              }
            >
              <Zap
                className="h-3.5 w-3.5"
                fill={settings.sorareApiKey || settings.cloudSyncUsername ? "currentColor" : "none"}
              />
            </button>}

            <button
              type="button"
              disabled={
                anyLoading ||
                ((activeTab === "collections" || activeTab === "lineups" || activeTab === "gallery") &&
                  !(settings.username || usernameDraft).trim())
              }
              onClick={handleRefreshActiveTab}
              className="jam-btn-primary inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              aria-label="Refresh"
              title="Refresh: load the newest data for this tab"
            >
              <RefreshCw className={`h-3 w-3 ${anyLoading ? "animate-spin" : ""}`} />
              <span className="hidden min-[340px]:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => setShowGuides(true)}
              className="glass-pill flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sky-300 transition hover:border-sky-400/50 hover:text-sky-100"
              title="Guides: scoring, star limits, rewards and tips"
              aria-label="Open Guides & Strategy Hub"
            >
              <BookOpen className="h-3.5 w-3.5" />
            </button>

            <div ref={headerMenuRef} className="relative shrink-0">
              <button
                type="button"
                aria-controls="header-menu"
                onClick={() => setShowHeaderMenu((v) => !v)}
                className="glass-pill relative flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition hover:border-sky-400/50 hover:text-slate-100"
                title="More: search, currency, settings, What's New"
                aria-label="More options"
                aria-expanded={showHeaderMenu}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
                {hasUnseenWhatsNew && (
                  <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-400" />
                )}
              </button>
              {showHeaderMenu && (
                <>
                  <div
                    id="header-menu"
                    className="jam-menu absolute right-0 top-full z-50 mt-1 w-56 rounded-xl p-1 text-[11px] text-slate-200"
                    onClick={() => setShowHeaderMenu(false)}
                  >
                    <button type="button" onClick={() => setShowCmdPalette(true)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 hover:bg-white/8">
                      <Search className="h-3.5 w-3.5 text-slate-400" /> Search <span className="ml-auto text-[11px] text-slate-400">Ctrl+K</span>
                    </button>
                    <button type="button" onClick={() => void handleToggleCurrency()} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 hover:bg-white/8">
                      <Wallet className="h-3.5 w-3.5 text-slate-400" /> Currency <span className="ml-auto font-semibold">{settings.currency}</span>
                    </button>
                    {!IS_WEB && (settings.username || usernameDraft).trim() && (
                      <button
                        type="button"
                        disabled={anyLoading}
                        onClick={() => {
                          const targetUser = (settings.username || usernameDraft).trim();
                          if (targetUser) void loadGallery(targetUser, true, false, "all");
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-2 hover:bg-white/8 disabled:opacity-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-sky-400" /> Full sync (Pro + Set)
                      </button>
                    )}
                    {!isDashboardMode && (
                      <button type="button" onClick={() => void openDashboardTab(activeTab)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 hover:bg-white/8">
                        <Maximize2 className="h-3.5 w-3.5 text-slate-400" /> Open in a full tab
                      </button>
                    )}
                    <button type="button" onClick={() => setShowSupport(true)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 hover:bg-white/8">
                      <Heart className="h-3.5 w-3.5 text-amber-400" /> Support
                    </button>
                    <button type="button" onClick={() => setShowSettings(true)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 hover:bg-white/8">
                      <Settings className="h-3.5 w-3.5 text-slate-400" /> Settings &amp; themes
                    </button>
                    {IS_WEB && webUser() && (
                      <button type="button" onClick={() => void webSignOut()} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 hover:bg-white/8">
                        <LogOut className="h-3.5 w-3.5 text-slate-400" /> Sign out <span className="ml-auto truncate text-slate-400">{webUser()?.nickname}</span>
                      </button>
                    )}
                    <div className="my-1 border-t border-white/8" />
                    <button
                      type="button"
                      onClick={() => {
                        setShowWhatsNew(true);
                        setHasUnseenWhatsNew(false);
                        try {
                          window.localStorage.setItem("jamassist_last_seen_version", version);
                        } catch {
                          // Ignore
                        }
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-2 hover:bg-white/8"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                      <span className="whitespace-nowrap">What&apos;s New</span>
                      <span
                        className={`ml-auto inline-flex items-center gap-1 rounded px-1 py-px font-mono text-[11px] font-medium ${
                          isExperimentalBuild
                            ? "border border-rose-400/50 bg-rose-500/15 text-rose-300"
                            : "bg-white/8 text-amber-300"
                        }`}
                      >
                        {versionBadgeLabel}
                        {hasUnseenWhatsNew && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Auto-detected sorare.com username pill */}
          {detectedUsername &&
            !RESERVED_USER_SLUGS.has(detectedUsername.toLowerCase()) &&
            detectedUsername.toLowerCase() !== (settings.username || "").toLowerCase() && (
              <div className="mt-1.5 flex items-center justify-between rounded-xl border border-sky-400/30 bg-sky-500/12 px-2.5 py-1 text-[11px] text-sky-100">
                <span className="flex items-center gap-1">
                  <UserCheck className="h-3 w-3 text-sky-300" />
                  Detected on sorare.com: <strong className="font-semibold">@{detectedUsername}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => void handleUseDetected()}
                  className="jam-btn-secondary rounded-lg px-2 py-1 text-[11px] font-semibold"
                >
                  Use
                </button>
              </div>
            )}

          {/* Mode bar on every tab: Set (Common) | Limited | Rare | Super Rare | Unique | Essence */}
          <div className="mt-1.5 space-y-1">
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => selectPlayMode("set")}
                data-active={playMode === "set" ? "true" : undefined}
                data-rarity="set"
                title="Set (Common cards): Set lineups, packs, Squad, Set gallery and duplicates"
                aria-pressed={playMode === "set"}
                className={`jam-mode-pill h-7 flex-auto whitespace-nowrap rounded-lg border px-1 text-[11px] font-medium transition ${
                  playMode === "set"
                    ? "border-set-400/60 bg-set-500/25 font-semibold text-set-200"
                    : "border-white/8 bg-white/[0.03] text-slate-400 hover:text-slate-200"
                }`}
              >
                Set
                {playMode !== "set" && essenceGainByRarity.set && (
                  <span className="ml-0.5 rounded bg-emerald-500/25 px-1 text-[11px] font-bold text-emerald-300">
                    +{essenceGainByRarity.set.delta}
                  </span>
                )}
              </button>
              {RARITIES.map((rarity) => {
                const meta = RARITY_META[rarity];
                const active = playMode === "pro" && rarity === activeRarity;
                const pillGain = !active ? essenceGainByRarity[rarity] : undefined;
                return (
                  <button
                    key={rarity}
                    type="button"
                    data-active={active ? "true" : undefined}
                    aria-pressed={active}
                    data-rarity={rarity}
                    onClick={() => {
                      selectPlayMode("pro");
                      void handleSelectRarity(rarity);
                    }}
                    className={`jam-mode-pill h-7 flex-auto whitespace-nowrap rounded-lg border px-1 text-[11px] font-medium transition ${
                      active ? `${meta.badgeClass} font-semibold` : "border-white/8 bg-white/[0.03] text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {rarity === "super_rare" ? (
                      <>
                        <span className="min-[440px]:hidden">S. Rare</span>
                        <span className="hidden min-[440px]:inline">{meta.label}</span>
                      </>
                    ) : (
                      meta.label
                    )}
                    {pillGain && (
                      <span className="ml-0.5 rounded bg-emerald-500/25 px-1 text-[11px] font-bold text-emerald-300">
                        +{pillGain.delta}
                      </span>
                    )}
                  </button>
                );
              })}
              {playMode === "set" ? (
                <div
                  className="glass-pill flex h-7 w-[4.5rem] shrink-0 items-center gap-1 rounded-lg px-1.5 focus-within:border-sky-400"
                  title="Set Essence (auto-syncs from sorare.com Set pages, or click to type)"
                >
                  <Sparkles className="h-3 w-3 shrink-0 text-set-300" />
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    step={1}
                    placeholder="--"
                    value={
                      essenceInputFocused
                        ? (typeof settings.commonEssence === "number" ? settings.commonEssence : "")
                        : essenceKnown ? animatedEssence : ""
                    }
                    onFocus={() => setEssenceInputFocused(true)}
                    onBlur={() => setEssenceInputFocused(false)}
                    onChange={(e) => handleCommonEssenceChange(e.target.value)}
                    className="w-full min-w-0 bg-transparent text-[11px] font-semibold tabular-nums text-slate-100 placeholder-slate-400 focus:outline-none"
                    aria-label="Current Set Essence balance"
                  />
                </div>
              ) : (
                <div
                  className="glass-pill flex h-7 w-[4.5rem] shrink-0 items-center gap-1 rounded-lg px-1.5 focus-within:border-sky-400"
                  title={`${RARITY_META[activeRarity].label} Essence (auto-syncs from sorare.com sidebar, or click to type)`}
                >
                  <Sparkles className={`h-3 w-3 shrink-0 ${RARITY_META[activeRarity].accentClass}`} />
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    step={1}
                    placeholder="--"
                    value={!essenceKnown ? "" : essenceInputFocused ? activeEssence : animatedEssence}
                    onFocus={() => setEssenceInputFocused(true)}
                    onBlur={() => setEssenceInputFocused(false)}
                    onChange={(e) => handleEssenceChange(e.target.value)}
                    className="w-full min-w-0 bg-transparent text-[11px] font-semibold tabular-nums text-slate-100 focus:outline-none"
                    aria-label={`Current ${RARITY_META[activeRarity].label} Essence balance`}
                  />
                </div>
              )}
            </div>
            <div data-extension-only={essenceKnown ? undefined : true} className="flex items-center gap-2 text-[11px]">
              <EssenceTubeBar
                rarity={barRarity}
                pct={barPct}
                amount={barAmount}
                ready={barReady}
                gainDelta={activeGain?.delta ?? null}
                gainEventKey={activeGain?.key}
                showMilestones={settings.showEssenceMilestones ?? false}
                ariaLabel={
                  isSetBar
                    ? `Set Essence progress toward ${setPackTarget.label}`
                    : `${RARITY_META[activeRarity].label} Essence progress toward Craft`
                }
              />
              {isSetBar ? (
                <>
                  {setEssenceGap === 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        selectPlayMode("set");
                        setActiveTab("lineups");
                        setSetSubTabNav((prev) => ({ tab: "packs", seq: (prev?.seq ?? 0) + 1 }));
                      }}
                      className="jam-ready-pill shrink-0 cursor-pointer rounded-full px-2 py-1 font-semibold text-emerald-200 transition"
                      title="Open Set Packs & Mission Advisor"
                    >
                      {setPackReadyCount >= 2 ? `${setPackReadyCount}x Packs ready` : "Pack ready"}
                    </button>
                  ) : (
                    <span className="shrink-0 tabular-nums text-slate-400">
                      {essenceKnown ? `${setEssenceGap.toLocaleString()} Essence to ${setPackTarget.label}` : "Essence not read yet"}
                    </span>
                  )}
                  <div
                    className="flex h-5 shrink-0 items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-1.5 focus-within:border-sky-400"
                    title="Set Gems (auto-syncs from sorare.com Set header/Apollo cache, or click to type)"
                  >
                    <Gem className="h-3 w-3 shrink-0 text-emerald-400" />
                    <input
                      type="number"
                      min={0}
                      max={1000000}
                      step={1}
                      placeholder="--"
                      value={
                        typeof settings.walletBalance?.gemsAmount === "number"
                          ? settings.walletBalance.gemsAmount
                          : ""
                      }
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        const parsed = raw === "" ? null : Math.max(0, Math.round(Number(raw) || 0));
                        const prev = settings.walletBalance ?? DEFAULT_SETTINGS.walletBalance!;
                        void updateSettings({
                          walletBalance: {
                            ...prev,
                            gemsAmount: parsed,
                            updatedAt: Date.now(),
                          },
                        });
                      }}
                      className="w-12 min-w-0 bg-transparent text-[11px] font-semibold tabular-nums text-emerald-100 placeholder-emerald-200/50 focus:outline-none"
                      aria-label="Current Set Gems balance"
                    />
                  </div>
                </>
              ) : (
                <>
                  {essenceGap === 0 ? (
                    <button
                      type="button"
                      onClick={() => navigateTab("craft")}
                      className="jam-ready-pill shrink-0 cursor-pointer rounded-full px-2 py-1 font-semibold text-emerald-200 transition"
                      title="Open Craft tab"
                    >
                      {craftReadyCount >= 2 ? `${craftReadyCount}x Craft ready` : "Craft ready"}
                    </button>
                  ) : (
                    <span className="shrink-0 tabular-nums text-slate-400">
                      {essenceKnown ? `${essenceGap.toLocaleString()} Essence to craft` : "Essence not read yet"}
                    </span>
                  )}
                  <button data-extension-only
                    type="button"
                    onClick={() => navigateTab("lineups", "pro", "upgrades")}
                    className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/10 px-2 text-[11px] font-semibold tabular-nums text-amber-200 transition hover:border-amber-400/55 hover:bg-amber-500/20"
                    title="Your XP on Sorare. Click to see which cards to boost"
                  >
                    <Zap className="h-2.5 w-2.5 shrink-0 text-amber-400" />
                    <span>
                      {typeof animatedLiveXp === "number"
                        ? `${animatedLiveXp.toLocaleString()} XP`
                        : "-- XP"}
                    </span>
                    {xpDelta && xpDelta.delta !== 0 && (
                      <span
                        key={xpDelta.key}
                        className={`rounded px-1 py-0 text-[11px] font-bold ${
                          xpDelta.delta > 0
                            ? "bg-emerald-500/25 text-emerald-200"
                            : "bg-rose-500/25 text-rose-200"
                        }`}
                      >
                        {xpDelta.delta > 0 ? `+${xpDelta.delta}` : xpDelta.delta}
                      </span>
                    )}
                  </button>
                  {settings.walletBalance?.cashAmount !== null &&
                    settings.walletBalance?.cashAmount !== undefined && (
                      <span
                        className="shrink-0 tabular-nums text-emerald-300"
                        title="Auto-synced from sorare.com sidebar wallet"
                      >
                        {`${settings.walletBalance.cashSymbol ?? "€"}${settings.walletBalance.cashAmount.toFixed(2)}`}
                      </span>
                    )}
                </>
              )}
            </div>
          </div>

          {/* Accessible Tablist + Scan Age */}
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 border-t border-white/8 pt-1 text-[11px]">
            <div
              role="tablist"
              aria-label="Workspace views"
              onKeyDown={(e) => {
                const order: ActiveTab[] =
                  playMode === "set"
                    ? ["lineups", "collections", "gallery"]
                    : ["lineups", "collections", "craft", "bargains", "gallery"];
                const idx = order.indexOf(activeTab);
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  const next = order[(idx + 1) % order.length];
                  navigateTab(next, next === "collections" ? playMode : undefined);
                  document.getElementById(`tab-${next}`)?.focus();
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  const prev = order[(idx - 1 + order.length) % order.length];
                  navigateTab(prev, prev === "collections" ? playMode : undefined);
                  document.getElementById(`tab-${prev}`)?.focus();
                }
              }}
              className="flex min-w-0 flex-1 items-center gap-0.5 min-[440px]:gap-1"
            >
              <button
                type="button"
                role="tab"
                id="tab-lineups"
                aria-controls="panel-lineups"
                aria-selected={activeTab === "lineups"}
                tabIndex={activeTab === "lineups" ? 0 : -1}
                onClick={() => navigateTab("lineups")}
                className="jam-nav-tab"
              >
                <Wand2 className="hidden h-3 w-3 min-[480px]:block" />
                Lineups
              </button>
              <button
                type="button"
                role="tab"
                id="tab-collections"
                aria-controls="panel-collections"
                aria-selected={activeTab === "collections"}
                tabIndex={activeTab === "collections" ? 0 : -1}
                onClick={() => navigateTab("collections", playMode)}
                className="jam-nav-tab"
              >
                <Trophy className="hidden h-3 w-3 min-[480px]:block" />
                Collections
              </button>
              <button
                type="button"
                role="tab"
                id="tab-craft"
                aria-controls="panel-craft"
                aria-selected={activeTab === "craft"}
                tabIndex={activeTab === "craft" ? 0 : -1}
                onClick={() => navigateTab("craft")}
                disabled={playMode === "set"}
                title={playMode === "set" ? "Only for Pro cards (Limited and up)" : undefined}
                className="jam-nav-tab"
              >
                <Sparkles className="hidden h-3 w-3 min-[480px]:block" />
                Craft
              </button>
              <button
                type="button"
                role="tab"
                id="tab-bargains"
                aria-controls="panel-bargains"
                aria-selected={activeTab === "bargains"}
                tabIndex={activeTab === "bargains" ? 0 : -1}
                onClick={() => navigateTab("bargains")}
                disabled={playMode === "set"}
                title={playMode === "set" ? "Only for Pro cards (Limited and up)" : undefined}
                className="jam-nav-tab"
              >
                <TrendingDown className="hidden h-3 w-3 min-[480px]:block" />
                Deals
                {(settings.watchlistAlerts?.length ?? 0) > 0 && (
                  <span className="rounded-full bg-amber-400 px-1 text-[11px] font-bold leading-tight text-slate-950">
                    {settings.watchlistAlerts!.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                id="tab-gallery"
                aria-controls="panel-gallery"
                aria-selected={activeTab === "gallery"}
                tabIndex={activeTab === "gallery" ? 0 : -1}
                onClick={() => navigateTab("gallery")}
                className="jam-nav-tab"
              >
                <Layers className="hidden h-3 w-3 min-[480px]:block" />
                Gallery
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 pr-1">
              {autoActivityNotice && (
                <span
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-200"
                  role="status"
                >
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  {autoActivityNotice}
                </span>
              )}
              {/* The Lineups tab already shows the live rank in its status row. */}
              {liveLineupBadge && !(activeTab === "lineups" && playMode === "pro") && (
                <button
                  type="button"
                  onClick={() => navigateTab("lineups", "pro", "overview")}
                  title={`Live Game Week (${liveLineupBadge.count} lineup${liveLineupBadge.count === 1 ? "" : "s"}): open Current Pro Progress`}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-400/45 bg-rose-500/15 px-1.5 py-1 text-[11px] font-bold tabular-nums text-rose-200 hover:border-rose-300"
                >
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
                  {liveLineupBadge.rank ? `#${liveLineupBadge.rank.toLocaleString()}` : "LIVE"}
                  {typeof liveLineupBadge.score === "number" ? ` • ${liveLineupBadge.score.toFixed(1)}` : ""}
                </button>
              )}
              {scanResult && activeTab === "collections" && playMode === "pro" && (
                <span className="hidden text-[11px] text-slate-400 min-[400px]:inline">
                  {formatRelativeAge(scanResult.fetchedAt)}
                </span>
              )}
            </div>
          </div>
        </header>
      </div>

      <main className="p-3">
        {updateState?.updateAvailable && updateState.latestVersion && (
          <div className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3 py-1.5 text-[11px] text-emerald-100">
            <div className="min-w-0 truncate">
              <span className="font-semibold text-emerald-300">
                Update available: v{updateState.latestVersion}
              </span>{" "}
              <span className="text-slate-300">(running v{updateState.currentVersion})</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {updateState.releaseUrl && (
                <button
                  type="button"
                  onClick={() => void openInActiveTab(updateState.releaseUrl!)}
                  className="jam-btn-secondary rounded-lg px-2 py-1 text-[11px] font-semibold"
                >
                  Download
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss update banner"
                onClick={() => {
                  const v = updateState.latestVersion!;
                  setUpdateState((prev) =>
                    prev ? { ...prev, updateAvailable: false, dismissedVersion: v } : null,
                  );
                  void dismissUpdate(v);
                }}
                className="rounded p-1.5 text-slate-400 hover:bg-white/10 hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
        {oauthExpired && (
          <div className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-100">
            <div className="min-w-0 truncate">
              <span className="font-semibold text-amber-300">
                Sorare session expired.
              </span>{" "}
              <span className="text-slate-300">
                Reconnect OAuth to keep Fast Mode &amp; wallet sync active.
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setOAuthExpired(false);
                  setSettingsInitialTab("account");
                  setShowSettings(true);
                }}
                className="jam-btn-secondary rounded-lg px-2 py-1 text-[11px] font-semibold"
              >
                Reconnect Sorare
              </button>
              <button
                type="button"
                aria-label="Dismiss OAuth expiry banner"
                onClick={() => setOAuthExpired(false)}
                className="rounded p-1.5 text-slate-400 hover:bg-white/10 hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
        {anyLoading && !isActiveTabInitialLoading && (() => {
          const isThrottled = Boolean(
            progress?.message && /pacing|cooldown|rate limit/i.test(progress.message),
          );
          return (
            <div
              className={`glass-pill mb-3 space-y-1.5 rounded-xl px-3 py-2 text-xs ${
                isThrottled
                  ? "border-amber-400/35 bg-amber-500/12 text-amber-100"
                  : "border-sky-400/30 bg-sky-500/10 text-sky-100"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div role="status" aria-live="polite" className="flex min-w-0 items-center gap-2">
                  <Loader2
                    className={`h-3.5 w-3.5 shrink-0 animate-spin ${
                      isThrottled ? "text-amber-300" : "text-sky-300"
                    }`}
                  />
                  <span className="truncate">
                    {progress?.message ?? "Loading Sorare NBA data..."}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {!IS_WEB && isThrottled && !settings.sorareApiKey && !settings.cloudSyncUsername && (
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsInitialTab("account");
                        setShowSettings(true);
                      }}
                      className="jam-btn-secondary shrink-0 cursor-pointer rounded-lg px-2 py-1 text-[11px] font-semibold"
                    >
                      Sign in for {SIGN_IN_SPEEDUP}x speed
                    </button>
                  )}
                  {progress && progress.total > 0 && (
                    <span
                      className={`tabular-nums text-[11px] font-semibold ${
                        isThrottled ? "text-amber-200" : "text-sky-200"
                      }`}
                    >
                      {Math.min(100, Math.round((progress.completed / progress.total) * 100))}%
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCancelScan()}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-white/15 bg-slate-950/60 px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-sky-400/50 hover:bg-slate-800"
                  >
                    <X className="h-3 w-3" />
                    Cancel
                  </button>
                </div>
              </div>
              {progress && progress.total > 0 ? (
                <progress
                  className="jam-progress"
                  data-rarity={progressAccentRarity}
                  value={Math.min(progress.completed, progress.total)}
                  max={progress.total}
                  aria-label="Scan progress"
                />
              ) : (
                <progress
                  className="jam-progress"
                  data-rarity={progressAccentRarity}
                  aria-label="Scan in progress"
                />
              )}
            </div>
          );
        })()}

        {error && (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-rose-400/35 bg-rose-500/10 p-2.5 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {isActiveTabInitialLoading && (
          <LoadingStage
            title={loadingStageMeta.title}
            subtitle={loadingStageMeta.subtitle}
            progress={progress}
            rarity={progressAccentRarity}
            onCancel={initialized && anyLoading ? () => void handleCancelScan() : undefined}
          />
        )}

        {!isActiveTabInitialLoading && activeTab === "collections" && playMode === "set" && (
          <div role="tabpanel" id="panel-collections" aria-labelledby="tab-collections" tabIndex={0} className="jam-panel-enter">
            <SetCollectionsSection username={settings.username} refreshSeq={setCollectionsRefresh} />
          </div>
        )}

        {!isActiveTabInitialLoading && activeTab === "collections" && playMode === "pro" && (
          <div
            role="tabpanel"
            id="panel-collections"
            aria-labelledby="tab-collections"
            tabIndex={0}
            className="jam-panel-enter"
          >
            {scanResult?.questCardsFailed && (
              <p className="mb-2 rounded-lg border border-amber-400/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                Quest cards could not be loaded, so quest counts may be too low. Refresh to try again.
              </p>
            )}
            <CollectionsTab
              analyses={analysis.analyses}
              summary={analysis.summary}
              cardCounts={scanResult?.cardCounts ?? null}
              questCards={scanResult?.questCards ?? []}
              soldFirstOwnerQuestCards={scanResult?.soldFirstOwnerQuestCards ?? []}
              liveCollectProgress={scanResult?.liveCollectProgress ?? null}
              walletBalance={settings.walletBalance}
              bargains={
                bargainsResult &&
                bargainsResult.rarity === activeRarity &&
                bargainsResult.currency === settings.currency
                  ? bargainsResult
                  : null
              }
              allScannedBargains={allScannedBargains}
              galleryCards={galleryResult?.cards ?? []}
              activeEssence={activeEssence}
              craftThreshold={settings.craftThreshold}
              injuriesByName={galleryResult?.injuriesByName ?? {}}
              pricedSlugs={scanResult?.pricedCollectionSlugs ?? []}
              pricingSlug={pricingSlug}
              isQuestDealsLoading={isQuestDealsLoading}
              hasLoadedQuestDeals={hasLoadedQuestDeals}
              onPriceCollection={(slug) => void handlePriceCollection(slug)}
              onPriceTopCollections={(slugs) =>
                void handlePriceTopCollections(slugs)
              }
              onCancelScan={() => void handleCancelScan()}
              onLoadQuestDeals={() => void handleLoadQuestDeals()}
              onSwitchTab={(tab) => {
                navigateTab(tab);
                if (tab === "bargains" && !bargainsResult && !isBargainsLoading) {
                  void loadBargains(
                    activeRarity,
                    "ending_auctions",
                    settings.currency,
                    false,
                    false,
                  );
                }
              }}
              onScanNow={() =>
                void runScan(
                  settings.username || usernameDraft,
                  activeRarity,
                  settings.currency,
                  settings.inSeasonOnly,
                  false,
                  false,
                )
              }
              currency={settings.currency}
              rarity={activeRarity}
              craftReadyOnly={settings.craftReadyOnly}
              onToggleCraftReadyOnly={() =>
                void updateSettings({
                  craftReadyOnly: !settings.craftReadyOnly,
                })
              }
              inSeasonOnly={settings.inSeasonOnly}
              onToggleInSeasonOnly={() => void handleToggleInSeasonOnly()}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
              hasScanned={hasCollectionsData}
              hasUsername={Boolean((settings.username || usernameDraft).trim())}
              isLoading={isLoading}
              onTryDemo={() => {
                setUsernameDraft("pjampjam");
                void updateSettings({ username: "pjampjam", usernameLockedByUser: false });
                void runScan("pjampjam", activeRarity, settings.currency, settings.inSeasonOnly, false, false);
              }}
            />
          </div>
        )}

        <ChunkErrorBoundary>
        <Suspense
          fallback={
            <LoadingStage
              title={loadingStageMeta.title}
              subtitle={loadingStageMeta.subtitle}
              progress={null}
              rarity={progressAccentRarity}
            />
          }
        >
        {!isActiveTabInitialLoading && activeTab === "craft" && (
          <div
            role="tabpanel"
            id="panel-craft"
            aria-labelledby="tab-craft"
            tabIndex={0}
            className="jam-panel-enter"
          >
            <CraftTab
              craftPool={
                craftPool &&
                craftPool.rarity === activeRarity &&
                craftPool.currency === settings.currency
                  ? craftPool
                  : null
              }
              rarity={activeRarity}
              currency={settings.currency}
              isLoading={isCraftLoading}
              isPricing={isCraftPricing}
              collectionNeedSlugs={craftNeedSlugs}
              injuriesByName={galleryResult?.injuriesByName ?? {}}
              essenceBalance={essenceKnown ? activeEssence : undefined}
              craftThreshold={settings.craftThreshold}
              liveCraft={liveCraft}
              isLiveCraftSyncing={isLiveCraftSyncing}
              onSyncLiveCraft={IS_WEB ? undefined : () => {
                setIsLiveCraftSyncing(true);
                void (async () => {
                  try {
                    const fresh = await scanLiveCraftState();
                    setLiveCraft(fresh);
                  } catch {
                    // Ignore when no craft tab is open
                  } finally {
                    setIsLiveCraftSyncing(false);
                  }
                })();
              }}
              onLoadPool={(force) =>
                void loadCraftPool(activeRarity, settings.currency, force)
              }
              onPriceTopCandidates={(slugs) =>
                void handlePriceCraftCandidates(slugs)
              }
            />
          </div>
        )}

        {!isActiveTabInitialLoading && galleryResult && (activeTab === "lineups" || activeTab === "gallery") && (
          <GalleryAge gallery={galleryResult} pool={playMode === "set" ? "set" : "pro"} status={galleryLive} />
        )}

        {!isActiveTabInitialLoading && activeTab === "lineups" && (
          <div
            role="tabpanel"
            id="panel-lineups"
            aria-labelledby="tab-lineups"
            tabIndex={0}
            className="jam-panel-enter"
          >
            <LineupsTab
              mode={playMode === "set" ? "set_common" : "pro"}
              onModeChange={(m) => selectPlayMode(m === "set_common" ? "set" : "pro")}
              requestedSetSubTab={setSubTabNav}
              onConsumeRequestedSetSubTab={() => setSetSubTabNav(null)}
              commonEssence={settings.commonEssence}
              gameData={gameData}
              onRefreshRules={refreshGameRules}
              isCheckingRules={isCheckingRules}
              gallery={galleryResult}
              bargains={bargainsResult}
              allScannedBargains={allScannedBargains}
              collectionNeedSlugs={collectionNeedSlugs}
              walletBalance={settings.walletBalance}
              currency={settings.currency}
              activeRarity={activeRarity}
              projectionSource={settings.projectionSource}
              customProjectionsRaw={settings.customProjectionsRaw}
              hasUsername={Boolean((settings.username || usernameDraft).trim())}
              isLoading={isGalleryLoading}
              isSyncing={isGalleryLoading}
              galleryUpdateNote={galleryUpdateNote}
              isMarketLoading={isBargainsLoading}
              cutoffReminderEnabled={settings.cutoffReminderEnabled === true}
              onToggleCutoffReminder={(enabled) =>
                void updateSettings({ cutoffReminderEnabled: enabled })
              }
              onScanMarketForBudget={() =>
                void loadBargains(
                  activeRarity,
                  "instant_value",
                  settings.currency,
                  true,
                  false,
                )
              }
              onUpdateProjectionSource={(source: ProjectionSource) =>
                void updateSettings({ projectionSource: source })
              }
              onSaveCustomProjections={(raw: string) =>
                void updateSettings({ customProjectionsRaw: raw })
              }
              onLoadGallery={(force, automatic) => {
                const scope =
                  force && galleryResult ? (playMode === "set" ? "set" : "pro") : "all";
                void loadGallery(
                  settings.username || usernameDraft,
                  Boolean(force),
                  false,
                  scope,
                  Boolean(automatic),
                );
              }}
              onTryDemo={() => {
                setUsernameDraft("pjampjam");
                void updateSettings({ username: "pjampjam", usernameLockedByUser: false });
                void loadGallery("pjampjam", false, false);
              }}
              savedRosters={normalizeSavedRosters(settings.savedRosters)}
              onSaveRoster={(preset: SavedRosterPreset) => {
                const next = normalizeSavedRosters([
                  preset,
                  ...(settings.savedRosters ?? []),
                ]);
                void updateSettings({ savedRosters: next });
              }}
              onDeleteRoster={(id: string) => {
                const next = normalizeSavedRosters(
                  (settings.savedRosters ?? []).filter((r) => r.id !== id),
                );
                void updateSettings({ savedRosters: next });
              }}
              energyBalance={settings.energyBalance ?? null}
              onUpdateEnergyBalance={(next) =>
                void updateSettings({ energyBalance: next })
              }
              starDisplayMode={settings.starDisplayMode ?? "vertical"}
            />
          </div>
        )}

        {!isActiveTabInitialLoading && activeTab === "bargains" && (
          <div
            role="tabpanel"
            id="panel-bargains"
            aria-labelledby="tab-bargains"
            tabIndex={0}
            className="jam-panel-enter"
          >
            <BargainsTab
              bargains={
                bargainsResult &&
                bargainsResult.rarity === activeRarity &&
                bargainsResult.currency === settings.currency
                  ? bargainsResult
                  : null
              }
              collectionNeedSlugs={collectionNeedSlugs}
              rarity={activeRarity}
              currency={settings.currency}
              walletBalance={settings.walletBalance}
              isLoading={isBargainsLoading || isWatchlistChecking}
              loadingMode={isBargainsLoading ? bargainMode : null}
              gallery={galleryResult}
              watchlist={settings.watchlist ?? []}
              watchlistAlerts={settings.watchlistAlerts ?? []}
              onUpdateWatchlist={(next) => void updateSettings({ watchlist: next })}
              onRunWatchlistCheck={() => {
                setIsWatchlistChecking(true);
                setError(null);
                void runWatchlistCheck()
                  .then((alerts) =>
                    setSettings((prev) => ({ ...prev, watchlistAlerts: alerts })),
                  )
                  // The matches found earlier stay on screen: a failed check is not "no deals".
                  .catch((err: unknown) => {
                    const msg = err instanceof Error ? err.message : String(err);
                    if (!msg.toLowerCase().includes("cancelled")) setError(`Watchlist check failed: ${msg}`);
                  })
                  .finally(() => setIsWatchlistChecking(false));
              }}
              onClearWatchlistAlerts={() => {
                void clearWatchlistAlerts().then(() =>
                  setSettings((prev) => ({ ...prev, watchlistAlerts: [] })),
                );
              }}
              onScanBargains={(mode, force) =>
                void loadBargains(
                  activeRarity,
                  mode,
                  settings.currency,
                  Boolean(force),
                  false,
                )
              }
            />
          </div>
        )}
        {!isActiveTabInitialLoading && activeTab === "gallery" && (
          <div
            role="tabpanel"
            id="panel-gallery"
            aria-labelledby="tab-gallery"
            tabIndex={0}
            className="jam-panel-enter"
          >
            <GalleryTab
              pool={playMode === "set" ? "common" : "pro"}
              gallery={galleryResult}
              rarity={activeRarity}
              currency={settings.currency}
              hasUsername={Boolean((settings.username || usernameDraft).trim())}
              isLoading={isGalleryLoading}
              isPricingGallery={isPricingGallery}
              onRefreshGallery={() =>
                void loadGallery(
                  settings.username || usernameDraft,
                  true,
                  false,
                )
              }
              onPriceGallery={() => void handlePriceGallery()}
              cardTags={settings.cardTags ?? {}}
              onSetCardTag={(cardSlug: string, tag: CardTag | null) => {
                const next = setCardTagInMap(settings.cardTags ?? {}, cardSlug, tag);
                void updateSettings({ cardTags: next });
              }}
              onGalleryUpdated={(nextGallery: GalleryResult) => {
                setGalleryResult(nextGallery);
              }}
              starDisplayMode={settings.starDisplayMode ?? "vertical"}
            />
          </div>
        )}
        </Suspense>
        </ChunkErrorBoundary>

        {/* Speed tip, below the lineups so it never pushes them down */}
        {!IS_WEB &&
          !isActiveTabInitialLoading &&
          // First things first: the prompt only makes sense once there is something to speed up.
          settings.username &&
          activeTab === "lineups" &&
          !settings.cloudSyncUsername &&
          !settings.sorareApiKey &&
          !settings.apiKeyPromptDismissed && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-white/10 bg-card p-2.5 text-xs">
              <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-300" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-slate-100">Loading feels slow?</div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-300">
                  Sign in with Sorare above for {SIGN_IN_SPEEDUP}x more requests, or add your own API key for{" "}
                  {API_KEY_SPEEDUP}x. The key stays on this device.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setFocusApiKeyInSettings(true);
                    setShowSettings(true);
                  }}
                  className="jam-btn-secondary mt-2 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                >
                  Add API key
                </button>
              </div>
              <button
                type="button"
                onClick={() => void updateSettings({ apiKeyPromptDismissed: true })}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-slate-100"
                aria-label="Dismiss API key tip"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
      </main>

      <ChunkErrorBoundary>
      <Suspense fallback={null}>
        {showSupport && <SupportModal onClose={() => setShowSupport(false)} />}

        {showWhatsNew && (
          <WhatsNewModal
            version={version}
            onClose={() => setShowWhatsNew(false)}
          />
        )}

        {showGuides && <GuidesModal onClose={() => setShowGuides(false)} />}

        {showCmdPalette && (
          <CommandPaletteModal
            galleryCards={[
              ...(galleryResult?.cards ?? []),
              ...(galleryResult?.commonCards ?? []),
            ]}
            collections={scanResult?.collections ?? []}
            deals={allScannedBargains}
            currency={settings.currency}
            onSwitchTab={(t) => navigateTab(t)}
            onOpenGuides={() => setShowGuides(true)}
            onOpenSettings={() => setShowSettings(true)}
            onOpenDashboard={() => void openDashboardTab(activeTab)}
            onClose={() => setShowCmdPalette(false)}
          />
        )}

        {showSettings && (
          <SettingsModal
            version={version}
            settings={settings}
            focusApiKey={focusApiKeyInSettings}
            initialTab={settingsInitialTab}
            onUpdateSettings={(patch) => void updateSettings(patch)}
            onOpenTierEditor={() => setShowTierEditor(true)}
            onOpenWhatsNew={() => {
              setShowSettings(false);
              setShowWhatsNew(true);
              setHasUnseenWhatsNew(false);
              try {
                window.localStorage.setItem("jamassist_last_seen_version", version);
              } catch {
                // Ignore
              }
            }}
            onClearCache={() => clearCache().then(() => undefined)}
            onHistoryReset={() =>
              setGalleryResult((prev) =>
                prev ? { ...prev, pageLineups: undefined } : prev,
              )
            }
            onReloadExtension={() => void reloadExtension()}
            onClose={() => {
              setFocusApiKeyInSettings(false);
              setSettingsInitialTab(undefined);
              setShowSettings(false);
            }}
          />
        )}

        {showTierEditor && (
          <TierEditorModal
            rarity={activeRarity}
            rules={settings.milestoneRulesByRarity[activeRarity] ?? []}
            onSave={handleSaveTiers}
            onClose={() => setShowTierEditor(false)}
          />
        )}
      </Suspense>
      </ChunkErrorBoundary>

      <footer className="px-3 pb-4 pt-1 text-center text-[11px] text-slate-400">
        <button
          type="button"
          onClick={() => {
            setShowWhatsNew(true);
            setHasUnseenWhatsNew(false);
            try {
              window.localStorage.setItem("jamassist_last_seen_version", version);
            } catch {
              // Ignore
            }
          }}
          className={`mr-1.5 inline-flex items-center rounded px-1 py-1 font-mono text-[11px] font-medium transition ${
            isExperimentalBuild
              ? "border border-rose-400/40 bg-rose-500/12 text-rose-300 hover:bg-rose-500/20"
              : "bg-white/8 text-amber-300 hover:bg-amber-400/20"
          }`}
          title="View What's New & Changelog"
        >
          {versionBadgeLabel}
        </button>
        Use at own risk • Estimates only (not financial advice) • Unofficial
        companion by pjampjam (not affiliated with Sorare or NBA) • Your data stays{" "}
        {IS_WEB ? "in this browser" : "on this device unless you sign in to sync"} • MIT License
        {IS_WEB && <> • <a href="/privacy" className="underline underline-offset-2 hover:text-slate-200">Privacy</a></>}
      </footer>
      </div>
    </div>
  );
}
