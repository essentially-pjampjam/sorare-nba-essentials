import {
  Activity,
  ArrowLeftRight,
  ArrowRight,
  Bookmark,
  Calendar,
  Check,
  ChevronRight,
  Copy,
  Crown,
  ExternalLink,
  FileSpreadsheet,
  Flame,
  ImageDown,
  Info,
  Loader2,
  Lock,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Trash2,
  TrendingUp,
  Trophy,
  Wallet,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import { LiveRulesCard, describeRuleChange, importantRuleChanges } from "../components/LiveRulesCard";
import { benchmarksForRarity } from "../../calculators/cutoffForecastMath";
import { StatusStrip } from "../components/StatusStrip";
import { isGameWeekLocked, selectOpenGameWeek } from "../../calculators/countdownMath";
import { editableLineups } from "../../calculators/editableLineups";
import { dailySlateState, keepKnownSlate, liveDailyPool } from "../../calculators/dailySlateMath";
import { DailyPlayHub } from "../components/DailyPlayHub";
import { DailySlateNotice } from "../components/DailySlateNotice";
import { probabilityAtLeast } from "../../calculators/entryEvMath";
import { PlayCallNote, useSetPlayCalls } from "../components/PlayCallNote";
import { SquadActivityCard } from "../components/SquadActivityCard";
import { PackAdvisorCard } from "../components/PackAdvisorCard";
import { ProProgressCard } from "../components/ProProgressCard";
import { AdventCard } from "../components/AdventCard";
import { GoButton } from "../components/GoButton";
import { LineupCardStrip } from "../components/LineupCardStrip";
import { LineupRangeBar } from "../components/LineupRangeBar";
import { RewardPreviewStrip } from "../components/RewardPreviewStrip";
import { InjuryImpactPanel } from "../components/InjuryImpactPanel";
import { EnergyBoostAdvisorCard } from "../components/EnergyBoostAdvisorCard";
import { GameweekSuggestorPanel } from "../components/GameweekSuggestorPanel";
import { exportLineupSharePng } from "../utils/lineupShareCard";
import { evaluateInjuryBeneficiaries } from "../../calculators/injuryImpactMath";
import {
  isValidBoostCooldownExpiry,
  lineupContextFromSuggestedLineup,
  lineupContextsFromCurrentLineups,
} from "../../calculators/energyBoostMath";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildSetTeams,
  extractSetEditionTier,
  listAvailableSetSlugs,
  normalizeSetSoloTiming,
  SET_SOLO_LATER_WEIGHT,
  SET_SOLO_MAX_TEAMS,
  SET_SOLO_STEP_TARGETS,
  type SetBuildMode,
  type SetSoloTiming,
} from "../../calculators/commonSetMath";
import { enrichBargainListingsWithHealth } from "../../calculators/bargainHunterMath";
import {
  buildBudgetLineups,
  buildSuggestedLineupFromCurrentEntry,
  compareCurrentVsOptimalLineups,
  computeTeamOutUsageBoostMap,
  explainOmittedLineupCards,
  findMutualCrossLineupSwaps,
  generateTopLineups,
  analyzeFocusStrength,
  getCompetitionEntryLimit,
  getFormatStarCap,
  injuryFactor,
  getSorareNbaLobbyRarityRule,
  isCardRarityEligible,
  normalizePlayerName,
  recommendBestFormat,
  resolveEligibleLineupRarities,
  resolveSyncedLineupCardSlugs,
  recommendLineupMarketBuys,
  recommendTwoCardComboSwaps,
  type BuyAdvisorRankMode,
  type ContestScope,
  type LineupBuyRecommendation,
  type LineupRarityEligibilityMode,
  type LineupSeasonRule,
  type LineupSlotPick,
  type SuggestedLineup,
} from "../../calculators/lineupOptimizerMath";
import { buildTeamOutStarMap } from "../../calculators/questOptimizerMath";
import {
  calibrateSingleGameMeanForPeakMc,
  simulateLineupMonteCarlo,
} from "../../calculators/monteCarloMath";
import {
  planOptimalGameweekPortfolio,
  type AllocatedContestLineup,
  type GameweekPortfolioPlan,
} from "../../calculators/portfolioAllocatorMath";
import { analyzePlanReplacements } from "../../calculators/lineupReplacementMath";
import {
  activeSeasonLabel,
  BOOSTING_GUIDE_RULES,
  NBA_POSITION_LABELS,
  RARITY_META,
} from "../../shared/constants";
import { buildArenaLineupsUrl, buildProPlayUrl, buildSetPlayUrl } from "../../shared/routes";
import type {
  AdventCalendarStatus,
  BargainListing,
  BargainsResult,
  Currency,
  GalleryResult,
  GameDataSnapshot,
  InjuryStatus,
  LineupAgeFilter,
  LineupFormat,
  ProjectionSource,
  Rarity,
  SavedRosterPreset,
  StarDisplayMode,
  WalletBalanceInfo,
  DailyPickerPool,
} from "../../shared/types";
import {
  applyLineupHighlight,
  getAdventStatus,
  getDailyPickerPool,
  openInActiveTab,
  syncAccountStateFromTabs,
} from "../api";
import { HeadToHeadCompareBox } from "../components/HeadToHeadCompareBox";
import { PlayerCardRow } from "../components/PlayerCardRow";
import { formatMoney } from "../utils/format";

function compactSetBadgeLabel(
  card: { skinEdition?: { variantName?: string | null } | null },
  tier: ReturnType<typeof extractSetEditionTier>,
): string | null {
  const variant = card.skinEdition?.variantName?.trim().toUpperCase();
  if (variant) {
    if (variant === "FOUR SUITS") return "4 SUITS";
    if (variant === "ACTION SHOT") return "ACTION";
    return variant;
  }
  if (tier === "legendary") return "LEG";
  if (tier === "holo") return "HOLO";
  if (tier === "shiny") return "SHINY";
  return null;
}

function setTierPillClass(tier: ReturnType<typeof extractSetEditionTier>): string {
  if (tier === "legendary") return "bg-violet-500/25 text-violet-200";
  if (tier === "holo") return "bg-amber-400/25 text-amber-200";
  return "bg-cyan-500/25 text-cyan-200";
}

const RULES_SEEN_KEY = "jamassist_rules_seen_at";

interface LineupsTabProps {
  /** Live Sorare rules and forecast reward lines. */
  gameData?: GameDataSnapshot | null;
  onRefreshRules?: () => void;
  isCheckingRules?: boolean;
  gallery: GalleryResult | null;
  bargains?: BargainsResult | null;
  allScannedBargains?: BargainListing[];
  collectionNeedSlugs?: Set<string>;
  walletBalance?: WalletBalanceInfo;
  currency?: Currency;
  activeRarity: Rarity;
  projectionSource: ProjectionSource;
  customProjectionsRaw: string;
  hasUsername: boolean;
  isLoading: boolean;
  isSyncing?: boolean;
  syncProgressMessage?: string | null;
  galleryUpdateNote?: string | null;
  isMarketLoading?: boolean;
  onUpdateProjectionSource: (source: ProjectionSource) => void;
  onSaveCustomProjections: (raw: string) => void;
  onLoadGallery: (forceRefresh?: boolean) => void;
  onScanMarketForBudget?: () => void;
  cutoffReminderEnabled?: boolean;
  /** Starting view (tests, deep links). */
  initialArenaMode?: "pro" | "set_common";
  /** Global Set | Pro switch (top bar). When set, the tab's own switch is hidden. */
  mode?: "pro" | "set_common";
  onModeChange?: (mode: "pro" | "set_common") => void;
  requestedSetSubTab?: { tab: "daily" | "solo_squad" | "packs" | "overview" | "upgrades"; seq: number } | null;
  onConsumeRequestedSetSubTab?: () => void;
  commonEssence?: number;
  initialFormat?: LineupFormat;
  onToggleCutoffReminder?: (enabled: boolean) => void;
  onTryDemo?: () => void;
  savedRosters?: SavedRosterPreset[];
  onSaveRoster?: (preset: SavedRosterPreset) => void;
  onDeleteRoster?: (id: string) => void;
  energyBalance?: number | null;
  onUpdateEnergyBalance?: (next: number | null) => void;
  starDisplayMode?: StarDisplayMode;
}

const FORMAT_OPTIONS: Array<{ id: LineupFormat; label: string; sub: string }> = [
  { id: "champion_16", label: "Champion", sub: "16★ Cap" },
  { id: "contender_11", label: "Contender", sub: "11★ Cap" },
  { id: "arena_champion_15", label: "Arena Champ", sub: "16★ Cap" },
  { id: "arena_contender_12", label: "Arena Cont", sub: "11★ Cap" },
  { id: "uncapped", label: "Uncapped", sub: "Raw Best" },
];

/** The locked Game Week that was already reloaded, so switching tabs never repeats the request. */
let reloadedGwKey: string | null = null;

/** Full contest name for headings; the short labels are for the five narrow buttons. */
function formatName(id: LineupFormat): string {
  if (id === "arena_champion_15") return "Arena Champion";
  if (id === "arena_contender_12") return "Arena Contender";
  return FORMAT_OPTIONS.find((f) => f.id === id)?.label ?? id;
}

const SOURCE_OPTIONS: Array<{ id: ProjectionSource; label: string }> = [
  { id: "pjampjam_ref", label: "pjampjam Pro (Floor + Matchups)" },
  { id: "blended_smart", label: "Smart Consensus (Inj-Adj)" },
  { id: "sorare_projected", label: "Sorare Fixture Predictor" },
  { id: "sorare_l10", label: "Sorare L10 Baseline" },
  { id: "sorare_l5", label: "Sorare L5 Recent Form" },
  { id: "custom_csv", label: "External CSV / Custom Paste" },
];

function slotBadgeClass(slotLabel: LineupSlotPick["slotLabel"]): string {
  switch (slotLabel) {
    case "MVP":
      return "border-amber-400/50 bg-amber-400/20 text-amber-200";
    case "G":
      return "border-sky-400/45 bg-sky-500/15 text-sky-200";
    case "F":
      return "border-emerald-400/45 bg-emerald-500/15 text-emerald-200";
    case "C":
    case "FLEX":
    default:
      return "border-violet-400/45 bg-violet-500/15 text-violet-200";
  }
}

function injuryBadge(status: InjuryStatus): {
  label: string;
  cls: string;
} | null {
  switch (status) {
    case "OUT":
      return {
        label: "OUT",
        cls: "border-rose-400/50 bg-rose-500/20 text-rose-200",
      };
    case "DOUBTFUL":
      return {
        label: "DBT",
        cls: "border-rose-400/40 bg-rose-500/15 text-rose-200",
      };
    case "QUESTIONABLE":
    case "DAY_TO_DAY":
      return {
        label: "GTD",
        cls: "border-amber-400/45 bg-amber-500/15 text-amber-200",
      };
    case "ACTIVE":
    default:
      return null;
  }
}

function dvpTagClass(tag: "EASY" | "NEUTRAL" | "TOUGH"): string {
  if (tag === "EASY") {
    return "border-emerald-400/35 bg-emerald-500/15 text-emerald-300";
  }
  if (tag === "TOUGH") {
    return "border-rose-400/35 bg-rose-500/15 text-rose-300";
  }
  return "border-white/10 bg-white/5 text-slate-300";
}

function primaryPosKey(positions: readonly string[]): "G" | "F" | "C" {
  const first = positions[0] ?? "";
  if (first === "basketball_center") return "C";
  if (first === "basketball_forward") return "F";
  return "G";
}

export function LineupsTab({
  gameData = null,
  onRefreshRules,
  isCheckingRules = false,
  gallery: loadedGallery,
  bargains,
  allScannedBargains = [],
  collectionNeedSlugs,
  walletBalance,
  currency = "EUR",
  activeRarity,
  projectionSource,
  customProjectionsRaw,
  hasUsername,
  isLoading,
  isSyncing = false,
  syncProgressMessage = null,
  galleryUpdateNote = null,
  isMarketLoading = false,
  onUpdateProjectionSource,
  onSaveCustomProjections,
  onLoadGallery,
  onScanMarketForBudget,
  cutoffReminderEnabled = false,
  initialArenaMode = "pro",
  mode,
  onModeChange,
  requestedSetSubTab,
  onConsumeRequestedSetSubTab,
  commonEssence,
  initialFormat: initialFormatProp,
  onToggleCutoffReminder,
  onTryDemo,
  savedRosters = [],
  onSaveRoster,
  onDeleteRoster,
  energyBalance,
  onUpdateEnergyBalance,
  starDisplayMode = "vertical",
}: LineupsTabProps) {
  const [rulesSeenAt, setRulesSeenAt] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(RULES_SEEN_KEY)) || 0;
    } catch {
      return 0;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(RULES_SEEN_KEY, String(rulesSeenAt));
    } catch {
      // Only the "seen" mark is lost.
    }
  }, [rulesSeenAt]);
  const newRuleChanges = useMemo(() => importantRuleChanges(gameData, rulesSeenAt), [gameData, rulesSeenAt]);
  // Reward lines: forecast for the selected rarity when known, else the last closed Game Week.
  const gallery = useMemo(
    () =>
      loadedGallery
        ? {
            ...loadedGallery,
            leaderboardBenchmarks: benchmarksForRarity(
              gameData && gameData.benchmarks.length > 0
                ? gameData.benchmarks
                : loadedGallery.leaderboardBenchmarks,
              activeRarity,
            ),
          }
        : null,
    [activeRarity, gameData, loadedGallery],
  );
  const initialFormat = initialFormatProp ?? "contender_11";
  const [localArenaMode, setLocalArenaMode] = useState<"pro" | "set_common">(initialArenaMode);
  const arenaMode = mode ?? localArenaMode;
  const setArenaMode = (next: "pro" | "set_common") => (onModeChange ? onModeChange(next) : setLocalArenaMode(next));
  const [format, setFormat] = useState<LineupFormat>(initialFormat);
  const [ageFilter, setAgeFilter] = useState<LineupAgeFilter>("all");
  const [rarityScope, setRarityScope] = useState<Rarity | "ALL">(activeRarity);
  const [rarityEligibilityMode, setRarityEligibilityMode] =
    useState<LineupRarityEligibilityMode>("lobby_rules");
  useEffect(() => {
    setRarityScope(activeRarity);
    setRarityEligibilityMode((prev) => (prev === "all_pro" ? "lobby_rules" : prev));
  }, [activeRarity]);
  const effectiveLobbyRarity: Rarity =
    rarityScope === "ALL" ? activeRarity : rarityScope;
  const lobbyRarityRule = getSorareNbaLobbyRarityRule(effectiveLobbyRarity);
  const resolvedAllowedRarities = useMemo(
    () => resolveEligibleLineupRarities(rarityScope, rarityEligibilityMode),
    [rarityScope, rarityEligibilityMode],
  );
  const effectiveRarityFilter: Rarity | "ALL" =
    rarityEligibilityMode === "all_pro" ? "ALL" : rarityScope;
  const [excludeOut, setExcludeOut] = useState(true);
  const [excludeQuestionable, setExcludeQuestionable] = useState(false);
  const [seasonRule, setSeasonRule] =
    useState<LineupSeasonRule>("4_in_1_classic");
  const [buyRankMode, setBuyRankMode] =
    useState<BuyAdvisorRankMode>("best_value");
  const [buyMaxPriceEuros, setBuyMaxPriceEuros] = useState<string>("");
  const [buySlotFilter, setBuySlotFilter] = useState<
    "split" | "classic" | "in_season"
  >("split");
  const [selectedBuyTargetId, setSelectedBuyTargetId] = useState<string>("");
  const [compareSlugs, setCompareSlugs] = useState<string[]>([]);
  const [disjointLineups, setDisjointLineups] = useState(true);
  const [excludeSubmittedCards, setExcludeSubmittedCards] = useState(false);
  const [excludedCardSlugs, setExcludedCardSlugs] = useState<string[]>([]);
  const [lockedCardSlugs, setLockedCardSlugs] = useState<string[]>([]);
  const toggleLockCard = (slug: string, playerSlug?: string) => {
    setLockedCardSlugs((prev) => {
      if (prev.includes(slug)) return prev.filter((s) => s !== slug);
      const withoutSamePlayer = playerSlug
        ? prev.filter((s) => {
            const existing = gallery?.cards.find((card) => card.slug === s);
            return existing?.playerSlug !== playerSlug;
          })
        : prev;
      if (withoutSamePlayer.length >= 5) return prev;
      return [...withoutSamePlayer, slug];
    });
    setExcludedCardSlugs((prev) => prev.filter((s) => s !== slug));
  };
  const [expandedSlotSlug, setExpandedSlotSlug] = useState<string | null>(null);
  const [setBuildMode, setSetBuildMode] = useState<SetBuildMode>("solo");
  const [setTeamCount, setSetTeamCount] = useState<number>(4);
  // Live Set rules: Solo up to 4 teams, Squad 1 team per manager.
  const setMaxTeams = setBuildMode === "solo" ? 4 : 1;
  const effectiveSetTeams = Math.min(setTeamCount, setMaxTeams);
  const [showCustomEditor, setShowCustomEditor] = useState(false);
  const [customDraft, setCustomDraft] = useState(customProjectionsRaw);
  const [copiedRank, setCopiedRank] = useState<number | null>(null);
  const [sharedCardState, setSharedCardState] = useState<{ key: string; label: string } | null>(null);
  const handleShareLineupCard = useCallback(
    async (key: string, payload: Parameters<typeof exportLineupSharePng>[0]) => {
      setSharedCardState({ key, label: "..." });
      try {
        const result = await exportLineupSharePng(payload);
        setSharedCardState({
          key,
          label: result === "copied" ? "Copied PNG" : "Saved PNG",
        });
      } catch {
        setSharedCardState({ key, label: "Failed" });
      }
      window.setTimeout(() => {
        setSharedCardState((prev) => (prev?.key === key ? null : prev));
      }, 2200);
    },
    [],
  );
  const [buildSeed, setBuildSeed] = useState(0);
  const [rebuildNotice, setRebuildNotice] = useState<string | null>(null);
  const [isRebuildingPro, setIsRebuildingPro] = useState(false);
  const [setModeRebuildNotice, setSetModeRebuildNotice] = useState<string | null>(null);
  const [isRebuildingSet, setIsRebuildingSet] = useState(false);
  const lineupsResultRef = useRef<HTMLDivElement>(null);
  const setTeamsResultRef = useRef<HTMLDivElement>(null);
  const [budgetCents, setBudgetCents] = useState<number>(1000);
  const [includeOwnedInBudget, setIncludeOwnedInBudget] = useState<boolean>(true);
  const [includeArenaInPlan, setIncludeArenaInPlan] = useState<boolean>(true);
  const [selectedPlanIdx, setSelectedPlanIdx] = useState<number>(0);

  const strictInSeasonOnly = seasonRule === "5_in_season";
  // Live entry caps: Arena / In-Season up to 5, Classic 3 (Limited) per competition.
  const entryLimit = getCompetitionEntryLimit({
    format,
    rarity: effectiveLobbyRarity,
    seasonScope: format.startsWith("arena")
      ? "arena"
      : seasonRule === "any_season"
        ? "classic"
        : "in_season",
  });
  const minInSeasonCards =
    seasonRule === "5_in_season" ? 5 : seasonRule === "4_in_1_classic" ? 4 : 0;

  const toggleCompareCard = (slug: string) => {
    setCompareSlugs((prev) => {
      if (prev.includes(slug)) return prev.filter((s) => s !== slug);
      if (prev.length >= 2) return [prev[1], slug];
      return [...prev, slug];
    });
  };

  // Started games and locked Game Weeks drop out by the clock, also right after the computer wakes up.
  const [clockMs, setClockMs] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setClockMs(Date.now());
    const timer = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const openFixture =
    selectOpenGameWeek(gallery?.fixtures ?? [], clockMs)?.fixture ??
    gallery?.fixtures[0] ??
    null;

  // Swap, replace and buy advice only looks at lineups that can still be changed. The key keeps the
  // list (and everything calculated from it) stable while the clock ticks.
  const editableNow = useMemo(
    () =>
      gallery
        ? editableLineups(gallery.currentLineups ?? [], gallery.pageLineups, gallery.fixtures ?? [], clockMs)
        : [],
    [clockMs, gallery],
  );
  const editableKey = editableNow.map((l) => l.id).join("|");
  const openLineups = useMemo(() => editableNow, [gallery, editableKey]);
  const lockedLineupCount = Math.max(0, (gallery?.currentLineups?.length ?? 0) - openLineups.length);

  const teamOutBoostMap = useMemo(() => {
    if (!gallery) return {};
    return buildTeamOutStarMap(
      [...gallery.cards, ...(gallery.commonCards ?? [])],
      gallery.injuriesByName,
    );
  }, [gallery]);

  const [proSubTab, setProSubTab] = useState<"suggested" | "overview" | "daily" | "upgrades">(() => {
    try {
      const savedV2 = localStorage.getItem("jamassist_lineups_pro_subtab_v2");
      if (savedV2 === "overview" || savedV2 === "daily" || savedV2 === "upgrades" || savedV2 === "suggested") {
        return savedV2;
      }
      const legacy = localStorage.getItem("jamassist_lineups_pro_subtab");
      if (legacy === "daily" || legacy === "upgrades") return legacy;
      return "suggested";
    } catch {
      return "suggested";
    }
  });
  const [suggestedMode, setSuggestedMode] = useState<"plan" | "custom">(() => {
    if (initialFormatProp !== undefined) return "custom";
    try {
      const legacy = localStorage.getItem("jamassist_lineups_pro_subtab");
      if (!localStorage.getItem("jamassist_lineups_pro_subtab_v2") && legacy === "builder") {
        return "custom";
      }
    } catch {
      // Ignore storage error
    }
    return "plan";
  });
  const selectProSubTab = (next: "suggested" | "overview" | "daily" | "upgrades") => {
    setProSubTab(next);
    try {
      localStorage.setItem("jamassist_lineups_pro_subtab_v2", next);
    } catch {
      // ignore storage failure
    }
  };

  const [xpSyncBusy, setXpSyncBusy] = useState(false);
  const effectiveRarityXp =
    walletBalance?.xpReserveByRarity?.[activeRarity] ?? walletBalance?.energyAmount ?? null;

  const [adventStatus, setAdventStatus] = useState<AdventCalendarStatus | null>(null);
  useEffect(() => {
    getAdventStatus().then(setAdventStatus).catch(() => {});
  }, [gallery?.fetchedAt]);

  useEffect(() => {
    const onStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName !== "local") return;
      if (changes.jamassist_advent_status_v1?.newValue) {
        setAdventStatus(changes.jamassist_advent_status_v1.newValue as AdventCalendarStatus);
      }
    };
    try {
      chrome.storage?.onChanged?.addListener(onStorageChange);
    } catch {
      // Ignore in SSR / test environments
    }
    return () => {
      try {
        chrome.storage?.onChanged?.removeListener(onStorageChange);
      } catch {
        // Ignore
      }
    };
  }, []);

  const [setSubTab, setSetSubTab] = useState<"daily" | "solo_squad" | "packs">(() => {
    try {
      const saved = localStorage.getItem("jamassist_lineups_set_subtab");
      return saved === "solo_squad" || saved === "packs" ? saved : "daily";
    } catch {
      return "daily";
    }
  });
  const selectSetSubTab = (next: "daily" | "solo_squad" | "packs") => {
    setSetSubTab(next);
    try {
      localStorage.setItem("jamassist_lineups_set_subtab", next);
    } catch {
      // ignore storage failure
    }
  };
  useEffect(() => {
    if (requestedSetSubTab) {
      if (
        requestedSetSubTab.tab === "overview" ||
        requestedSetSubTab.tab === "upgrades" ||
        (arenaMode === "pro" && requestedSetSubTab.tab === "daily")
      ) {
        selectProSubTab(requestedSetSubTab.tab);
      } else if (
        requestedSetSubTab.tab === "daily" ||
        requestedSetSubTab.tab === "solo_squad" ||
        requestedSetSubTab.tab === "packs"
      ) {
        selectSetSubTab(requestedSetSubTab.tab);
      }
      onConsumeRequestedSetSubTab?.();
    }
  }, [requestedSetSubTab, onConsumeRequestedSetSubTab, arenaMode]);

  const submittedCardsCount = useMemo(() => {
    if (!gallery) return 0;
    return resolveSyncedLineupCardSlugs(openLineups, gallery.cards).length;
  }, [gallery, openLineups]);

  const benchmarkSeasonScope: "in_season" | "classic" =
    seasonRule === "any_season" ? "classic" : "in_season";

  // Live Daily Picker slate (today's games before the next 07:00 UTC reset + their rosters).
  const [loadedDailyPool, setDailyPool] = useState<DailyPickerPool | null>(null);
  const dailyPool = useMemo(() => liveDailyPool(loadedDailyPool, clockMs), [loadedDailyPool, clockMs]);

  const avgMinutesByName = useMemo(() => {
    const out: Record<string, number> = {};
    if (dailyPool?.statsByName) {
      for (const [k, st] of Object.entries(dailyPool.statsByName)) {
        if (typeof st.avgMinutes === "number" && Number.isFinite(st.avgMinutes)) {
          out[k] = st.avgMinutes;
        }
      }
    }
    if (gallery) {
      for (const c of [...gallery.cards, ...(gallery.commonCards ?? [])]) {
        if (typeof c.avgMinutes === "number" && Number.isFinite(c.avgMinutes)) {
          const norm = normalizePlayerName(c.playerName);
          if (out[norm] === undefined) out[norm] = c.avgMinutes;
        }
      }
    }
    return out;
  }, [dailyPool?.statsByName, gallery]);

  // Derive teammate-OUT usage boosts once across the entire known roster (Pro + Common + live daily rosters)
  // so every optimizer & replacement advisor shares identical injury-redistribution context.
  const usageBoostPctByTeam = useMemo(() => {
    if (!gallery) return {};
    return computeTeamOutUsageBoostMap(
      [...gallery.cards, ...(gallery.commonCards ?? []), ...(dailyPool?.rosterCards ?? [])],
      gallery.injuriesByName,
    );
  }, [dailyPool?.rosterCards, gallery]);

  const formatRec = useMemo(() => {
    if (!gallery) return null;
    return recommendBestFormat(gallery.cards, {
      rarityFilter: effectiveRarityFilter,
      allowedRarities: resolvedAllowedRarities,
      projectionSource,
      customProjectionsRaw,
      injuriesByName: gallery.injuriesByName,
      gamesPerTeam: gallery.gamesPerTeam,
      scheduleByTeam: gallery.scheduleByTeam,
      avgMinutesByName,
      usageBoostPctByTeam,
      excludeOut,
      excludeQuestionable,
      inSeasonOnly: strictInSeasonOnly,
      minInSeasonCards,
      disjointAcrossLineups: disjointLineups,
      ageFilter,
      captainBonusPct: 0,
      benchmarks: gallery.leaderboardBenchmarks,
      benchmarkSeasonScope,
    });
  }, [
    ageFilter,
    avgMinutesByName,
    benchmarkSeasonScope,
    customProjectionsRaw,
    disjointLineups,
    excludeOut,
    excludeQuestionable,
    gallery,
    minInSeasonCards,
    projectionSource,
    effectiveRarityFilter,
    resolvedAllowedRarities,
    strictInSeasonOnly,
    usageBoostPctByTeam,
  ]);

  const [swapPoolMode, setSwapPoolMode] = useState<"bench_only" | "all">("bench_only");

  const currentLineupComparisons = useMemo(() => {
    if (!gallery || openLineups.length === 0) return [];
    const nonEmpty = openLineups.filter(
      (l) => l.cardSlugs.length > 0 || (l.playerNames?.length ?? 0) > 0,
    );
    if (nonEmpty.length === 0) return [];
    // Highest potential first: best current projection on top (ties: bigger possible gain first).
    return compareCurrentVsOptimalLineups(nonEmpty, gallery.cards, {
      rarityFilter: effectiveRarityFilter,
      allowedRarities: resolvedAllowedRarities,
      projectionSource,
      customProjectionsRaw,
      injuriesByName: gallery.injuriesByName,
      gamesPerTeam: gallery.gamesPerTeam,
      scheduleByTeam: gallery.scheduleByTeam,
      avgMinutesByName,
      usageBoostPctByTeam,
      excludeOut,
      excludeQuestionable,
      inSeasonOnly: strictInSeasonOnly,
      minInSeasonCards,
      disjointAcrossLineups: false,
      captainBonusPct: 0,
      benchmarks: gallery.leaderboardBenchmarks,
      benchmarkSeasonScope,
      swapPoolMode,
    }).sort(
      (a, b) =>
        Math.max(b.currentProjected, b.optimalProjected ?? 0) - Math.max(a.currentProjected, a.optimalProjected ?? 0) ||
        b.currentProjected - a.currentProjected,
    );
  }, [
    avgMinutesByName,
    benchmarkSeasonScope,
    customProjectionsRaw,
    excludeOut,
    excludeQuestionable,
    gallery,
    openLineups,
    minInSeasonCards,
    projectionSource,
    effectiveRarityFilter,
    resolvedAllowedRarities,
    strictInSeasonOnly,
    swapPoolMode,
    usageBoostPctByTeam,
  ]);

  const mutualCrossLineupSwaps = useMemo(() => {
    if (!gallery || openLineups.length === 0 || swapPoolMode !== "bench_only") return [];
    const nonEmpty = openLineups.filter(
      (l) => l.cardSlugs.length > 0 || (l.playerNames?.length ?? 0) > 0,
    );
    if (nonEmpty.length < 2) return [];
    return findMutualCrossLineupSwaps(gallery.cards, nonEmpty, {
      rarityFilter: effectiveRarityFilter,
      allowedRarities: resolvedAllowedRarities,
      projectionSource,
      customProjectionsRaw,
      injuriesByName: gallery.injuriesByName,
      gamesPerTeam: gallery.gamesPerTeam,
      scheduleByTeam: gallery.scheduleByTeam,
      avgMinutesByName,
      usageBoostPctByTeam,
      excludeOut,
      excludeQuestionable,
      inSeasonOnly: strictInSeasonOnly,
      minInSeasonCards,
      disjointAcrossLineups: false,
      captainBonusPct: 0,
      benchmarks: gallery.leaderboardBenchmarks,
      benchmarkSeasonScope,
    });
  }, [
    avgMinutesByName,
    benchmarkSeasonScope,
    customProjectionsRaw,
    excludeOut,
    excludeQuestionable,
    gallery,
    openLineups,
    minInSeasonCards,
    projectionSource,
    effectiveRarityFilter,
    resolvedAllowedRarities,
    strictInSeasonOnly,
    swapPoolMode,
    usageBoostPctByTeam,
  ]);

  const commonPool = gallery?.commonCards ?? [];

  const injuryImpacts = useMemo(() => {
    if (!gallery) return [];
    return evaluateInjuryBeneficiaries(gallery.cards, gallery.injuriesByName, {
      rosterCards: dailyPool?.rosterCards,
      gamesPerTeam: gallery.gamesPerTeam,
    });
  }, [dailyPool?.rosterCards, gallery]);
  const [dailyPoolLoading, setDailyPoolLoading] = useState(false);
  const [dailyPoolFailed, setDailyPoolFailed] = useState(false);
  const dailyPoolRun = useRef(0);
  const loadDailyPool = useCallback(async (refresh: boolean) => {
    const run = ++dailyPoolRun.current;
    const isCurrent = () => dailyPoolRun.current === run;
    setDailyPoolLoading(true);
    setDailyPoolFailed(false);
    // First games and stats (fast, enough for your own cards), then the rosters of all teams.
    const quick = await getDailyPickerPool(refresh, false).catch(() => null);
    if (!isCurrent()) return;
    if (quick?.window) {
      setDailyPool((prev) => ({
        ...keepKnownSlate(prev, quick),
        rosterCards: prev?.rosterCards ?? [],
        rosterTeamsLoaded: prev?.rosterTeamsLoaded ?? quick.rosterTeamsLoaded,
      }));
    }
    const full = await getDailyPickerPool(quick ? false : refresh).catch(() => null);
    if (!isCurrent()) return;
    if (full?.window) setDailyPool((prev) => keepKnownSlate(prev, full));
    else {
      setDailyPool((prev) => (prev ? { ...prev, rosterPending: false, rosterError: "no answer" } : prev));
      setDailyPoolFailed(!quick?.window);
    }
    setDailyPoolLoading(false);
  }, []);
  useEffect(() => {
    if (!gallery) return;
    void loadDailyPool(false);
    // Re-check every 10 min so tip-offs and the 07:00 UTC reset move the slate along.
    const timer = setInterval(() => void loadDailyPool(false), 10 * 60_000);
    return () => clearInterval(timer);
  }, [gallery, loadDailyPool]);
  // A new picker day has other teams: load their players and the newest games.
  const loadedWindowEnd = loadedDailyPool?.window.endIso;
  const liveWindowEnd = dailyPool?.window.endIso;
  useEffect(() => {
    if (loadedWindowEnd && liveWindowEnd && loadedWindowEnd !== liveWindowEnd) void loadDailyPool(true);
  }, [liveWindowEnd, loadedWindowEnd, loadDailyPool]);
  const slateState = dailySlateState(dailyPool, dailyPoolLoading, dailyPoolFailed);

  // The loaded Game Week locked while the panel was open: get the next one once, and hide old lineups.
  const gwLocked = gallery ? isGameWeekLocked(gallery.fixtures, clockMs) : false;
  const lockedGwKey = gwLocked && gallery ? `${gallery.username}:${gallery.fixtures.map((f) => f.slug).join(",")}` : null;
  useEffect(() => {
    if (!lockedGwKey || isLoading || arenaMode !== "pro" || document.visibilityState !== "visible") return;
    if (reloadedGwKey === lockedGwKey) return;
    reloadedGwKey = lockedGwKey;
    onLoadGallery(true);
  }, [arenaMode, clockMs, isLoading, lockedGwKey, onLoadGallery]);


  // Game days timing applies to Set Solo & Squad: today only, today + tomorrow, or full GW slate.
  const [soloTiming, setSoloTiming] = useState<SetSoloTiming>(() => {
    try {
      return normalizeSetSoloTiming(localStorage.getItem("setSoloTiming"));
    } catch {
      return "today_only";
    }
  });
  const chooseSoloTiming = (t: SetSoloTiming) => {
    setSoloTiming(t);
    try {
      localStorage.setItem("setSoloTiming", t);
    } catch {
      // Per-viewer convenience only.
    }
  };

  const [setStrategy, setSetStrategy] = useState<"proj" | "floor" | "ceiling">("proj");
  const playCalls = useSetPlayCalls(commonPool.length > 0, gallery?.fetchedAt);
  const soloTargetsKey = (playCalls?.soloTargets ?? SET_SOLO_STEP_TARGETS).join(",");
  const soloStepTargets = useMemo(() => soloTargetsKey.split(",").map(Number), [soloTargetsKey]);
  const [pickedStageTarget, setSetStageTarget] = useState<number | null>(null);
  // Follows the step you are on until you pick another one.
  const setStageTarget =
    pickedStageTarget !== null && soloStepTargets.includes(pickedStageTarget)
      ? pickedStageTarget
      : (playCalls?.solo?.target ?? soloStepTargets[1] ?? soloStepTargets[0]);
  const [setSlugFilter, setSetSlugFilter] = useState<string>("all");
  const [setSkipGtd, setSetSkipGtd] = useState<boolean>(false);
  const [setLockedSlugs, setSetLockedSlugs] = useState<string[]>([]);
  const [setExcludedSlugs, setSetExcludedSlugs] = useState<string[]>([]);

  const availableSets = useMemo(() => listAvailableSetSlugs(commonPool), [commonPool]);
  const effectiveSetSlugFilter =
    setSlugFilter === "all" || availableSets.some((s) => s.slug === setSlugFilter)
      ? setSlugFilter
      : "all";

  const toggleSetLock = (slug: string) => {
    setSetLockedSlugs((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev.slice(-4), slug],
    );
    setSetExcludedSlugs((prev) => prev.filter((s) => s !== slug));
  };

  const toggleSetExclude = (slug: string) => {
    setSetExcludedSlugs((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    );
    setSetLockedSlugs((prev) => prev.filter((s) => s !== slug));
  };

  const needsDailySlate = setBuildMode === "squad" || soloTiming !== "all_days";
  const setAutoBuilt = useMemo(() => {
    if (!gallery || commonPool.length === 0) return null;
    // "Only today", "Today + tomorrow" and Squad need today's games; without them old teams would show.
    if (needsDailySlate && slateState !== "today" && slateState !== "next_day") return null;
    void buildSeed;
    return buildSetTeams(commonPool, {
      mode: setBuildMode,
      teamCount: effectiveSetTeams,
      projectionSource,
      strategy: setStrategy,
      customProjectionsRaw,
      injuriesByName: gallery.injuriesByName,
      // Set daily slate defaults to today's teams; all_days stretches across full gallery.gamesPerTeam.
      gamesPerTeam:
        dailyPool && dailyPool.window.teamSlugs.length > 0
          ? Object.fromEntries(dailyPool.window.teamSlugs.map((t) => [t, 1]))
          : gallery.gamesPerTeam,
      allGamesPerTeam: gallery.gamesPerTeam,
      scheduleByTeam: gallery.scheduleByTeam,
      avgMinutesByName,
      usageBoostPctByTeam,
      excludeOut,
      excludeQuestionable: setSkipGtd,
      disjointAcrossTeams: disjointLineups,
      lockedCardSlugs: setLockedSlugs,
      excludedCardSlugs: setExcludedSlugs,
      setSlugFilter: effectiveSetSlugFilter === "all" ? null : effectiveSetSlugFilter,
      soloTiming,
      todayTeamSlugs: dailyPool?.window.teamSlugs ?? [],
      laterTeamSlugs: dailyPool?.laterTeamSlugs ?? [],
      stepTargets: soloStepTargets,
    });
  }, [
    soloStepTargets,
    avgMinutesByName,
    buildSeed,
    commonPool,
    dailyPool,
    needsDailySlate,
    slateState,
    soloTiming,
    customProjectionsRaw,
    disjointLineups,
    excludeOut,
    setSkipGtd,
    setLockedSlugs,
    setExcludedSlugs,
    effectiveSetSlugFilter,
    setStrategy,
    gallery,
    projectionSource,
    setBuildMode,
    effectiveSetTeams,
    usageBoostPctByTeam,
  ]);

  // Skip Locked leaves out cards already entered for the open Game Week, also from page readings (names
  // only). Cards in a live Game Week stay available: Sorare lets them play in the next one.
  // The builders get this list instead of `excludeSubmittedCards`, which would also leave out live cards.
  const effectiveExcludedCardSlugs = useMemo(() => {
    if (!gallery || !excludeSubmittedCards) return excludedCardSlugs;
    const synced = resolveSyncedLineupCardSlugs(openLineups, gallery.cards);
    return Array.from(new Set([...excludedCardSlugs, ...synced]));
  }, [excludeSubmittedCards, excludedCardSlugs, gallery, openLineups]);

  // Lineup strategy: max projection, safe floor (p10) or high ceiling (p90), optimized directly in DFS.
  const [lineupStrategy, setLineupStrategy] = useState<"proj" | "floor" | "ceiling">("proj");

  const built = useMemo(() => {
    if (!gallery) return null;
    // Reference buildSeed so clicking Auto-Build triggers explicit recomputation feedback
    void buildSeed;
    return generateTopLineups(gallery.cards, {
      format,
      strategy: lineupStrategy,
      rarityFilter: effectiveRarityFilter,
      allowedRarities: resolvedAllowedRarities,
      projectionSource,
      customProjectionsRaw,
      injuriesByName: gallery.injuriesByName,
      gamesPerTeam: gallery.gamesPerTeam,
      scheduleByTeam: gallery.scheduleByTeam,
      avgMinutesByName,
      usageBoostPctByTeam,
      excludeOut,
      excludeQuestionable,
      inSeasonOnly: strictInSeasonOnly,
      minInSeasonCards,
      disjointAcrossLineups: disjointLineups,
      ageFilter,
      excludedCardSlugs: effectiveExcludedCardSlugs,
      lockedCardSlugs,
      maxLineups: entryLimit,
      captainBonusPct: 0,
      benchmarks: gallery.leaderboardBenchmarks,
      benchmarkSeasonScope,
    });
  }, [
    ageFilter,
    avgMinutesByName,
    benchmarkSeasonScope,
    buildSeed,
    customProjectionsRaw,
    disjointLineups,
    excludeOut,
    excludeQuestionable,
    effectiveExcludedCardSlugs,
    entryLimit,
    format,
    gallery,
    lineupStrategy,
    lockedCardSlugs,
    minInSeasonCards,
    projectionSource,
    effectiveRarityFilter,
    resolvedAllowedRarities,
    strictInSeasonOnly,
    usageBoostPctByTeam,
  ]);

  const shownLineups = useMemo(
    () => (built?.lineups ?? []).slice(0, entryLimit),
    [built, entryLimit],
  );

  const openLineupBoostContexts = useMemo(() => {
    if (!gallery || openLineups.length === 0) return [];
    return lineupContextsFromCurrentLineups(openLineups, gallery.cards, {
      projectionSource,
      customProjectionsRaw,
      injuriesByName: gallery.injuriesByName,
      gamesPerTeam: gallery.gamesPerTeam,
      scheduleByTeam: gallery.scheduleByTeam,
      benchmarks: gallery.leaderboardBenchmarks,
    });
  }, [customProjectionsRaw, gallery, openLineups, projectionSource]);

  const effectiveMarketListings = useMemo(() => {
    const raw =
      allScannedBargains.length > 0
        ? allScannedBargains
        : (bargains?.listings ?? []);
    if (raw.length === 0) return raw;
    // Cross-enrich with live gallery injuries so cached scans immediately reflect OUT/DOUBTFUL/GTD
    // while keeping background seasonGamesPlayed/avgMinutes intact.
    return enrichBargainListingsWithHealth(raw, {}, gallery?.injuriesByName ?? {});
  }, [allScannedBargains, bargains, gallery?.injuriesByName]);

  // Focus grade (computed only while its panel is open: it scans market listings).
  const [focusOpen, setFocusOpen] = useState(false);
  const focusAnalysis = useMemo(() => {
    if (!focusOpen || !gallery) return null;
    return analyzeFocusStrength(
      gallery.cards,
      {
        format,
        rarityFilter: effectiveRarityFilter,
        allowedRarities: resolvedAllowedRarities,
        projectionSource,
        customProjectionsRaw,
        injuriesByName: gallery.injuriesByName,
        gamesPerTeam: gallery.gamesPerTeam,
        scheduleByTeam: gallery.scheduleByTeam,
        avgMinutesByName,
        usageBoostPctByTeam,
        excludeOut,
        excludeQuestionable,
        inSeasonOnly: strictInSeasonOnly,
        minInSeasonCards,
        disjointAcrossLineups: false,
        ageFilter,
        excludedCardSlugs: effectiveExcludedCardSlugs,
        captainBonusPct: 0,
        benchmarks: gallery.leaderboardBenchmarks,
        benchmarkSeasonScope,
      },
      effectiveMarketListings,
      openLineups,
    );
  }, [
    ageFilter,
    avgMinutesByName,
    benchmarkSeasonScope,
    customProjectionsRaw,
    effectiveExcludedCardSlugs,
    effectiveMarketListings,
    excludeOut,
    excludeQuestionable,
    focusOpen,
    format,
    gallery,
    openLineups,
    minInSeasonCards,
    projectionSource,
    effectiveRarityFilter,
    resolvedAllowedRarities,
    strictInSeasonOnly,
    usageBoostPctByTeam,
  ]);

  const budgetLineups = useMemo(() => {
    if (!gallery || effectiveMarketListings.length === 0) return [];
    return buildBudgetLineups(gallery.cards, effectiveMarketListings, {
      format,
      rarityFilter: effectiveRarityFilter,
      allowedRarities: resolvedAllowedRarities,
      projectionSource,
      customProjectionsRaw,
      injuriesByName: gallery.injuriesByName,
      gamesPerTeam: gallery.gamesPerTeam,
      scheduleByTeam: gallery.scheduleByTeam,
      avgMinutesByName,
      usageBoostPctByTeam,
      ageFilter,
      excludeOut,
      budgetCents,
      includeOwned: includeOwnedInBudget,
      inSeasonOnly: strictInSeasonOnly,
      minInSeasonCards,
      captainBonusPct: 0,
    });
  }, [
    ageFilter,
    avgMinutesByName,
    budgetCents,
    customProjectionsRaw,
    effectiveMarketListings,
    excludeOut,
    format,
    gallery,
    includeOwnedInBudget,
    minInSeasonCards,
    projectionSource,
    effectiveRarityFilter,
    resolvedAllowedRarities,
    strictInSeasonOnly,
    usageBoostPctByTeam,
  ]);

  const portfolioPlan = useMemo(() => {
    if (!gallery || arenaMode !== "pro") return null;
    if (proSubTab !== "suggested" && proSubTab !== "upgrades") return null;
    void buildSeed;
    return planOptimalGameweekPortfolio(gallery.cards, {
      rarityFilter: effectiveRarityFilter,
      allowedRarities: resolvedAllowedRarities,
      projectionSource,
      customProjectionsRaw,
      injuriesByName: gallery.injuriesByName,
      gamesPerTeam: gallery.gamesPerTeam,
      scheduleByTeam: gallery.scheduleByTeam,
      avgMinutesByName,
      usageBoostPctByTeam,
      excludeOut,
      excludeQuestionable,
      excludedCardSlugs: effectiveExcludedCardSlugs,
      ageFilter,
      captainBonusPct: 0,
      benchmarks: gallery.leaderboardBenchmarks,
      includeArena: includeArenaInPlan,
      arenaEnergyBudget: null,
      lobbyRarity: effectiveLobbyRarity,
    });
  }, [
    ageFilter,
    arenaMode,
    avgMinutesByName,
    buildSeed,
    customProjectionsRaw,
    effectiveExcludedCardSlugs,
    effectiveLobbyRarity,
    effectiveRarityFilter,
    excludeOut,
    excludeQuestionable,
    gallery,
    includeArenaInPlan,
    proSubTab,
    projectionSource,
    resolvedAllowedRarities,
    usageBoostPctByTeam,
  ]);

  const planChoices = useMemo<GameweekPortfolioPlan[]>(() => {
    if (!portfolioPlan?.recommendedPlan) return [];
    const raw = [portfolioPlan.recommendedPlan, ...portfolioPlan.alternativePlans];
    const seen = new Set<string>();
    return raw.filter((p) => {
      if (seen.has(p.planId)) return false;
      seen.add(p.planId);
      return true;
    });
  }, [portfolioPlan]);

  const activePortfolioPlan = planChoices[selectedPlanIdx] ?? planChoices[0] ?? null;

  const planReplacementReport = useMemo(() => {
    if (!gallery || arenaMode !== "pro" || !activePortfolioPlan) return null;
    const solid =
      activePortfolioPlan.solidEntries.length > 0
        ? activePortfolioPlan.solidEntries
        : activePortfolioPlan.longShotEntries.length > 0
          ? [activePortfolioPlan.longShotEntries[0]]
          : [];
    const drawer =
      activePortfolioPlan.solidEntries.length > 0
        ? activePortfolioPlan.longShotEntries
        : activePortfolioPlan.longShotEntries.slice(1);

    return analyzePlanReplacements({
      solidEntries: solid,
      drawerEntries: drawer,
      currentLineups: openLineups,
      cards: gallery.cards,
      options: {
        rarityFilter: effectiveRarityFilter,
        allowedRarities: resolvedAllowedRarities,
        projectionSource,
        customProjectionsRaw,
        injuriesByName: gallery.injuriesByName,
        gamesPerTeam: gallery.gamesPerTeam,
        scheduleByTeam: gallery.scheduleByTeam,
        avgMinutesByName,
        usageBoostPctByTeam,
        excludeSubmittedCards,
      },
    });
  }, [
    activePortfolioPlan,
    arenaMode,
    avgMinutesByName,
    customProjectionsRaw,
    effectiveRarityFilter,
    excludeSubmittedCards,
    gallery,
    openLineups,
    projectionSource,
    resolvedAllowedRarities,
    usageBoostPctByTeam,
  ]);

  const generatedLineupBoostContexts = useMemo(() => {
    if (!gallery) return [];
    const contexts: ReturnType<typeof lineupContextFromSuggestedLineup>[] = [];
    const seenKeys = new Set<string>();
    const planEntries = activePortfolioPlan
      ? activePortfolioPlan.solidEntries.length > 0
        ? activePortfolioPlan.solidEntries
        : activePortfolioPlan.entries.length > 0
          ? activePortfolioPlan.entries
          : activePortfolioPlan.longShotEntries.slice(0, 1)
      : [];

    for (const entry of planEntries) {
      const slugKey = entry.lineup.slots
        .map((s) => s.evaluated.card.slug)
        .sort()
        .join("|");
      if (seenKeys.has(slugKey)) continue;
      seenKeys.add(slugKey);
      contexts.push(
        lineupContextFromSuggestedLineup(entry.lineup, {
          lineupId: `plan-${entry.contestId}-${entry.entryIndex}`,
          lineupName: `Plan: ${entry.label}${entry.entryIndex > 1 ? ` #${entry.entryIndex}` : ""}`,
          seasonScope: entry.seasonScope,
          benchmarks: gallery.leaderboardBenchmarks,
          ageFilter,
        }),
      );
    }

    const fmtLabel = FORMAT_OPTIONS.find((f) => f.id === format)?.label ?? format;
    for (const lu of shownLineups) {
      const slugKey = lu.slots
        .map((s) => s.evaluated.card.slug)
        .sort()
        .join("|");
      if (seenKeys.has(slugKey)) continue;
      seenKeys.add(slugKey);
      contexts.push(
        lineupContextFromSuggestedLineup(lu, {
          lineupId: `gen-${lu.format}-${lu.rank}`,
          lineupName: `${fmtLabel} #${lu.rank}`,
          seasonScope: format.startsWith("arena") ? "arena" : benchmarkSeasonScope,
          benchmarks: gallery.leaderboardBenchmarks,
          ageFilter,
        }),
      );
    }
    return contexts;
  }, [activePortfolioPlan, ageFilter, benchmarkSeasonScope, format, gallery, shownLineups]);

  useEffect(() => {
    setSelectedPlanIdx(0);
  }, [portfolioPlan?.recommendedPlan?.planId]);

  const sortedSchedule = useMemo(() => {
    const map = gallery?.scheduleByTeam ?? {};
    return Object.values(map).sort((a, b) => {
      if (b.games !== a.games) return b.games - a.games;
      return a.teamName.localeCompare(b.teamName);
    });
  }, [gallery]);

  interface BuyAdvisorTarget {
    id: string;
    label: string;
    source: "plan" | "submitted" | "builder";
    lineup: SuggestedLineup;
    format: LineupFormat;
    seasonRule: LineupSeasonRule;
    seasonScope: ContestScope;
  }

  const buyAdvisorTargets = useMemo<BuyAdvisorTarget[]>(() => {
    if (!gallery) return [];
    const targets: BuyAdvisorTarget[] = [];
    const seenSigs = new Set<string>();
    const sigOf = (lu: SuggestedLineup) =>
      lu.slots
        .map((s) => s.evaluated.card.slug)
        .sort()
        .join("|");

    // 1. Suggested Gameweek Plan lineups
    for (const entry of activePortfolioPlan?.entries ?? []) {
      const sig = sigOf(entry.lineup);
      if (seenSigs.has(sig)) continue;
      seenSigs.add(sig);
      targets.push({
        id: `plan:${entry.contestId}:${entry.entryIndex}`,
        label: `Plan: ${entry.label}${entry.entryIndex > 1 ? ` #${entry.entryIndex}` : ""}`,
        source: "plan",
        lineup: entry.lineup,
        format: entry.format,
        seasonRule: entry.seasonScope === "in_season" ? "4_in_1_classic" : "any_season",
        seasonScope: entry.seasonScope,
      });
    }

    // 2. Current submitted / open lineups
    for (let i = 0; i < openLineups.length; i += 1) {
      const entry = openLineups[i];
      const resolved = buildSuggestedLineupFromCurrentEntry(entry, gallery.cards, {
        projectionSource,
        customProjectionsRaw,
        injuriesByName: gallery.injuriesByName,
        gamesPerTeam: gallery.gamesPerTeam,
        scheduleByTeam: gallery.scheduleByTeam,
        avgMinutesByName,
        usageBoostPctByTeam,
        benchmarks: gallery.leaderboardBenchmarks,
      });
      if (!resolved) continue;
      const sig = sigOf(resolved.lineup);
      if (seenSigs.has(sig)) continue;
      seenSigs.add(sig);
      targets.push({
        id: `submitted:${entry.id ?? entry.leaderboardSlug}:${i}`,
        label: `Submitted: ${resolved.label}`,
        source: "submitted",
        lineup: resolved.lineup,
        format: resolved.format,
        seasonRule: resolved.seasonRule,
        seasonScope: resolved.seasonScope,
      });
    }

    // 3. Custom Builder #1
    const topBuilder = built?.lineups[0];
    if (topBuilder) {
      const sig = sigOf(topBuilder);
      if (!seenSigs.has(sig)) {
        const fmtLabel = FORMAT_OPTIONS.find((f) => f.id === format)?.label ?? format;
        targets.push({
          id: `builder:${format}`,
          label: `Builder: ${fmtLabel} #1`,
          source: "builder",
          lineup: topBuilder,
          format,
          seasonRule,
          seasonScope: format.startsWith("arena") ? "arena" : benchmarkSeasonScope,
        });
      }
    }

    return targets;
  }, [
    activePortfolioPlan,
    avgMinutesByName,
    benchmarkSeasonScope,
    built,
    customProjectionsRaw,
    format,
    gallery,
    openLineups,
    projectionSource,
    seasonRule,
    usageBoostPctByTeam,
  ]);

  const activeBuyTarget = useMemo(
    () =>
      buyAdvisorTargets.find((t) => t.id === selectedBuyTargetId) ??
      buyAdvisorTargets[0] ??
      null,
    [buyAdvisorTargets, selectedBuyTargetId],
  );

  const dualBuyAdvisor = useMemo(() => {
    if (!gallery || !activeBuyTarget || effectiveMarketListings.length === 0) {
      return null;
    }
    const ownedPlayerSlugs = new Set(
      gallery.cards
        .filter((c) => {
          if (c.sealed) return false;
          if (!isCardRarityEligible(c.rarity, effectiveRarityFilter, resolvedAllowedRarities)) {
            return false;
          }
          if (activeBuyTarget.seasonRule === "5_in_season" && !c.inSeasonEligible) {
            return false;
          }
          return true;
        })
        .map((c) => c.playerSlug),
    );
    const maxPriceNum = Number(buyMaxPriceEuros);
    const maxPriceCents =
      buyMaxPriceEuros.trim() && Number.isFinite(maxPriceNum) && maxPriceNum > 0
        ? Math.round(maxPriceNum * 100)
        : null;
    return recommendLineupMarketBuys(
      activeBuyTarget.lineup,
      ownedPlayerSlugs,
      collectionNeedSlugs ?? new Set<string>(),
      effectiveMarketListings,
      {
        format: activeBuyTarget.format,
        rarityFilter: effectiveRarityFilter,
        allowedRarities: resolvedAllowedRarities,
        seasonRule: activeBuyTarget.seasonRule,
        rankMode: buyRankMode,
        maxPriceCents,
        projectionSource,
        customProjectionsRaw,
        injuriesByName: gallery.injuriesByName,
        gamesPerTeam: gallery.gamesPerTeam,
        scheduleByTeam: gallery.scheduleByTeam,
        avgMinutesByName,
        usageBoostPctByTeam,
        ageFilter,
        benchmarks: gallery.leaderboardBenchmarks,
        benchmarkSeasonScope: activeBuyTarget.seasonScope,
        excludeOut,
        excludeQuestionable,
        captainBonusPct: 0,
      },
    );
  }, [
    activeBuyTarget,
    ageFilter,
    avgMinutesByName,
    buyMaxPriceEuros,
    buyRankMode,
    collectionNeedSlugs,
    customProjectionsRaw,
    effectiveMarketListings,
    excludeOut,
    excludeQuestionable,
    gallery,
    projectionSource,
    effectiveRarityFilter,
    resolvedAllowedRarities,
    usageBoostPctByTeam,
  ]);

  const comboSwaps = useMemo(() => {
    if (!gallery || !activeBuyTarget || effectiveMarketListings.length === 0) {
      return [];
    }
    const maxPriceNum = Number(buyMaxPriceEuros);
    const maxPriceCents =
      buyMaxPriceEuros.trim() && Number.isFinite(maxPriceNum) && maxPriceNum > 0
        ? Math.round(maxPriceNum * 100)
        : null;
    return recommendTwoCardComboSwaps(
      activeBuyTarget.lineup,
      gallery.cards,
      effectiveMarketListings,
      {
        format: activeBuyTarget.format,
        rarityFilter: effectiveRarityFilter,
        allowedRarities: resolvedAllowedRarities,
        seasonRule: activeBuyTarget.seasonRule,
        rankMode: buyRankMode,
        maxPriceCents,
        projectionSource,
        customProjectionsRaw,
        injuriesByName: gallery.injuriesByName,
        gamesPerTeam: gallery.gamesPerTeam,
        scheduleByTeam: gallery.scheduleByTeam,
        avgMinutesByName,
        usageBoostPctByTeam,
        ageFilter,
        benchmarks: gallery.leaderboardBenchmarks,
        benchmarkSeasonScope: activeBuyTarget.seasonScope,
        excludeOut,
        excludeQuestionable,
        captainBonusPct: 0,
      },
    );
  }, [
    activeBuyTarget,
    ageFilter,
    avgMinutesByName,
    buyMaxPriceEuros,
    buyRankMode,
    customProjectionsRaw,
    effectiveMarketListings,
    excludeOut,
    excludeQuestionable,
    gallery,
    projectionSource,
    effectiveRarityFilter,
    resolvedAllowedRarities,
    usageBoostPctByTeam,
  ]);

  const compareCards = useMemo(() => {
    if (!gallery || compareSlugs.length === 0) return [];
    const cardMap = new Map(gallery.cards.map((c) => [c.slug, c]));
    return compareSlugs
      .map((s) => cardMap.get(s))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
  }, [compareSlugs, gallery]);

  if (!gallery && !isLoading) {
    return (
      <div className="rounded-2xl border border-white/8 bg-card p-6 text-center">
        <Wand2 className="mx-auto mb-2.5 h-7 w-7 text-amber-400" />
        <h2 className="jam-heading-balance text-sm font-semibold text-slate-100">
          Lineup Builder &amp; Auto-Optimizer
        </h2>
        <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
          Loads your Sorare NBA gallery, upcoming Game Week schedule, and live
          ESPN injury reports to auto-build top lineups and estimate win odds.
        </p>
        <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            disabled={!hasUsername}
            onClick={() => onLoadGallery(false)}
            className="rounded-xl jam-btn-primary px-4 py-1.5 text-xs font-semibold text-slate-950 shadow-sm disabled:opacity-50"
          >
            {hasUsername ? "Load Gallery & Injuries" : "Enter Username First"}
          </button>
          {!hasUsername && onTryDemo && (
            <button
              type="button"
              onClick={onTryDemo}
              className="jam-btn-secondary rounded-xl px-3.5 py-1.5 text-xs font-semibold"
            >
              Try Demo (@pjampjam)
            </button>
          )}
        </div>
      </div>
    );
  }

  // Suggestions for a locked Game Week cannot be entered any more.
  const showSuggested = proSubTab === "suggested" && !gwLocked;

  const proGoUrl = format.startsWith("arena")
    ? buildArenaLineupsUrl(openFixture?.aasmState === "opened" ? openFixture.slug : null)
    : buildProPlayUrl();

  return (
    <div className="space-y-3">
      {isSyncing && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 rounded-xl border border-sky-400/30 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-medium text-sky-100"
        >
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-sky-300" />
          <span className="truncate">
            {syncProgressMessage ?? "Updating gallery & lineups..."}
          </span>
        </div>
      )}
      {!isSyncing && galleryUpdateNote && (
        <div
          role="status"
          className="flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200"
        >
          <Check className="h-3 w-3 shrink-0 text-emerald-300" />
          <span className="truncate">{galleryUpdateNote}</span>
        </div>
      )}
      <StatusStrip
        gallery={gallery}
        mode={arenaMode}
        dailyGamesCount={dailyPool?.slateUnavailable ? undefined : dailyPool?.window.games.length}
        commonPoolCount={commonPool.length}
        reminderEnabled={cutoffReminderEnabled}
        onToggleReminder={onToggleCutoffReminder}
        onShowProgress={() => {
          setArenaMode("pro");
          selectProSubTab("overview");
          setTimeout(() => document.getElementById("sec-progress")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
        }}
      />

      {/* Pro vs Set/Common Mode Switcher (only when the top bar does not drive it) */}
      {mode === undefined && (
      <div className="grid grid-cols-2 gap-1 rounded-2xl border border-white/8 bg-card p-1.5">
        <button
          type="button"
          onClick={() => setArenaMode("pro")}
          aria-pressed={arenaMode === "pro"}
          className={`rounded-xl py-1.5 text-[11px] font-semibold transition ${
            arenaMode === "pro"
              ? "bg-sky-500/20 text-sky-100 ring-1 ring-sky-400/40"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          Pro Lineups ({gallery?.cards.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setArenaMode("set_common")}
          aria-pressed={arenaMode === "set_common"}
          className={`rounded-xl py-1.5 text-[11px] font-semibold transition ${
            arenaMode === "set_common"
              ? "bg-sky-500/20 text-sky-100 ring-1 ring-sky-400/40"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          Set / Common ({commonPool.length})
        </button>
      </div>
      )}

      {/* Focused Sub-Tabs (reduces cognitive overload by splitting Overview, Daily Play, Builder, and XP/Upgrades) */}
      {arenaMode === "pro" ? (
        <div
          role="tablist"
          aria-label="Pro lineup views"
          className="jam-subtabs"
        >
          {(
            [
              { id: "suggested", label: "Suggested" },
              { id: "overview", label: "My Lineups" },
              { id: "daily", label: "Daily" },
              { id: "upgrades", label: "XP & Buys" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={proSubTab === t.id}
              onClick={() => selectProSubTab(t.id)}
              className="jam-subtab cursor-pointer"
            >
              {t.label}
              {t.id === "overview" && currentLineupComparisons.length > 0 && (
                <span className="rounded-full bg-emerald-500/25 px-1.5 py-0.2 text-[11px] font-bold text-emerald-200">
                  {currentLineupComparisons.length}
                </span>
              )}
              {t.id === "upgrades" && injuryImpacts.length > 0 && (
                <span className="rounded-full bg-rose-500/25 px-1.5 py-0.2 text-[11px] font-bold text-rose-200">
                  {injuryImpacts.length}
                </span>
              )}
            </button>
          ))}
        </div>
      ) : (
        <div
          role="tablist"
          aria-label="Set lineup views"
          className="jam-subtabs"
        >
          {(
            [
              { id: "daily", label: "Daily Play" },
              { id: "solo_squad", label: "Solo & Squad" },
              { id: "packs", label: "Packs" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={setSubTab === t.id}
              onClick={() => selectSetSubTab(t.id)}
              className="jam-subtab cursor-pointer"
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {arenaMode === "pro" && (
        <>
        <div
          role="tabpanel"
          aria-label="Overview & Live"
          hidden={proSubTab !== "overview"}
          className={proSubTab === "overview" ? "jam-panel-enter space-y-3" : "hidden"}
        >
          <div id="sec-progress">
            <ProProgressCard gallery={gallery} />
          </div>

          {/* Quick XP Reserve Strip so Reserve Balance & Cooldowns are never buried */}
          {gallery && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-card px-3 py-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                <Zap className="h-3.5 w-3.5 text-amber-400" />
                <span className="font-semibold text-amber-100">
                  XP Reserve:{" "}
                  <strong className="tabular-nums text-amber-300">
                    {typeof (effectiveRarityXp ?? energyBalance) === "number"
                      ? `${Math.floor((effectiveRarityXp ?? energyBalance) as number).toLocaleString()} XP`
                      : "Open Sorare to sync"}
                  </strong>
                </span>
                {typeof effectiveRarityXp === "number" && (
                  <span className="rounded border border-emerald-400/35 bg-emerald-500/10 px-1.5 py-px text-[11px] font-semibold text-emerald-200">
                    Live
                  </span>
                )}
                <button
                  type="button"
                  disabled={xpSyncBusy}
                  onClick={() => {
                    if (xpSyncBusy) return;
                    setXpSyncBusy(true);
                    void syncAccountStateFromTabs()
                      .catch(() => undefined)
                      .finally(() => setXpSyncBusy(false));
                  }}
                  title="Sync XP Reserve, Gems, Cooldowns & Credits from open Sorare tab"
                  className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-md border border-white/10 bg-inset text-slate-400 hover:border-amber-400/40 hover:text-amber-200 disabled:opacity-50"
                  aria-label="Sync XP Reserve from Sorare tab"
                >
                  <RefreshCw className={`h-2.5 w-2.5 ${xpSyncBusy ? "animate-spin" : ""}`} />
                </button>
                {(() => {
                  const now = Date.now();
                  const cdCount = gallery.cards.filter((c) =>
                    isValidBoostCooldownExpiry(c.boostCooldownUntilMs, now),
                  ).length;
                  return cdCount > 0 ? (
                    <span className="rounded border border-sky-400/35 bg-sky-500/10 px-1.5 py-px text-[11px] font-semibold text-sky-200">
                      {cdCount} on cooldown
                    </span>
                  ) : null;
                })()}
              </div>
              <button
                type="button"
                onClick={() => selectProSubTab("upgrades")}
                className="jam-btn-secondary inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-0.5 text-[11px] font-semibold"
              >
                XP Boost &amp; ROI
                <ArrowRight className="h-2.5 w-2.5" />
              </button>
            </div>
          )}

          {savedRosters.some((p) => !/^Set\s/i.test(p.formatLabel)) && (
            <div className="rounded-2xl border border-white/8 bg-card p-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Bookmark className="h-3.5 w-3.5 text-amber-300" />
                  <span className="text-xs font-semibold text-slate-100">
                    Saved Roster Presets ({savedRosters.filter((p) => !/^Set\s/i.test(p.formatLabel)).length})
                  </span>
                </div>
              </div>
              <div className="space-y-1.5">
                {savedRosters.filter((p) => !/^Set\s/i.test(p.formatLabel)).map((preset) => (
                  <div
                    key={preset.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/6 bg-inset px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold text-slate-100">{preset.name}</span>
                        <span className="rounded border border-white/10 bg-white/5 px-1 text-[11px] text-slate-400">
                          {preset.formatLabel}
                        </span>
                        <span className="font-semibold text-emerald-300">
                          {preset.projectedTotal.toFixed(1)} pts
                        </span>
                      </div>
                      <div className="truncate text-[11px] text-slate-400">
                        {preset.playerNames.join(", ")}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          void applyLineupHighlight(
                            preset.playerNames,
                            preset.formatLabel,
                            preset.projectedTotal,
                          )
                        }
                        className="jam-btn-secondary rounded-lg px-2 py-0.5 text-[11px] font-semibold"
                      >
                        Load
                      </button>
                      {onDeleteRoster && (
                        <button
                          type="button"
                          onClick={() => onDeleteRoster(preset.id)}
                          aria-label={`Delete preset ${preset.name}`}
                          className="rounded-lg border border-white/10 p-1 text-slate-400 hover:border-rose-400/40 hover:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

      {/* Current Submitted/Open Lineups & Upgrade Swaps */}
      {gallery && (
        <details id="sec-swaps"
          open={currentLineupComparisons.length > 0}
          className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-card"
        >
          <summary className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-[11px] hover:bg-white/[0.03]">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
              <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-sky-400" />
              <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
              Upcoming Lineups &amp; Upgrade Swaps
            </span>
            <span className="text-[11px] text-slate-400">
              {currentLineupComparisons.length} submitted
            </span>
          </summary>

          <div className="space-y-2 border-t border-white/8 bg-inset p-3 text-[11px]">
            {currentLineupComparisons.length === 0 ? (
              <div className="space-y-2 text-slate-400">
                {lockedLineupCount > 0 && (
                  <p className="leading-relaxed text-slate-300">
                    {lockedLineupCount === 1 ? "1 submitted lineup is" : `${lockedLineupCount} submitted lineups are`} locked and can no longer be changed.
                  </p>
                )}
                <p className="leading-relaxed">
                  No lineups for the upcoming Game Week yet. Sorare keeps lineups private (the public API never returns them), so they are read from your logged-in Sorare tab: open the upcoming Game Week&apos;s Lineups page once and press Refresh. Live Game Week lineups show in Current Pro Progress.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      // Open (pre-lock) lineups live on the upcoming fixture page; /ongoing only shows locked LIVE lineups.
                      void openInActiveTab(
                        buildArenaLineupsUrl(
                          openFixture?.aasmState === "opened" ? openFixture.slug : null,
                        ),
                      )
                    }
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg jam-btn-primary px-2.5 py-1.5 text-[11px] font-bold text-slate-950 shadow-sm"
                  >
                    Open Sorare Arena to Sync
                    <ExternalLink className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void openInActiveTab(buildProPlayUrl())
                    }
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-card px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-white/30"
                  >
                    Open Pro Play
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ) : (
              <>
              {(() => {
                const captured = currentLineupComparisons
                  .map((c) => c.entry.detectedAt)
                  .filter((t): t is number => typeof t === "number");
                if (captured.length === 0) return null;
                const ageMin = Math.max(0, Math.round((Date.now() - Math.min(...captured)) / 60_000));
                const stale = ageMin >= 120;
                const ageText = ageMin < 60 ? `${ageMin}m` : `${Math.round(ageMin / 60)}h`;
                return (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-1 rounded-lg px-2 py-1 text-[11px] ${
                      stale ? "border border-amber-400/30 bg-amber-500/10 text-amber-200" : "text-slate-400"
                    }`}
                  >
                    <span>
                      Page-synced {ageText} ago
                      {stale ? ": edits made on Sorare since then are not shown." : "."}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void openInActiveTab(
                          buildArenaLineupsUrl(
                            openFixture?.aasmState === "opened" ? openFixture.slug : null,
                          ),
                        )
                      }
                      className="rounded-md jam-btn-secondary px-1.5 py-0.5 font-semibold text-sky-100"
                    >
                      Open Sorare Lineups to refresh
                    </button>
                  </div>
                );
              })()}
              <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-white/8 bg-card p-1.5">
                <select
                  value={projectionSource}
                  onChange={(e) => onUpdateProjectionSource(e.target.value as ProjectionSource)}
                  aria-label="Overview projection source"
                  className="min-w-0 flex-1 rounded-lg border border-white/10 bg-inset px-2 py-1 text-[11px] font-medium text-slate-100 focus:border-sky-400"
                >
                  {SOURCE_OPTIONS.map((src) => (
                    <option key={src.id} value={src.id}>
                      Ref: {src.label}
                    </option>
                  ))}
                </select>
                <div className="inline-flex shrink-0 items-center rounded-lg border border-white/10 bg-inset p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSwapPoolMode("bench_only")}
                    aria-pressed={swapPoolMode === "bench_only"}
                    className={`rounded-md px-2 py-0.5 font-semibold transition ${
                      swapPoolMode === "bench_only"
                        ? "bg-sky-500/20 text-sky-100"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                    title="Suggest upgrades only from unused bench cards (plus high-value 2-way mutual swaps)"
                  >
                    Bench Only
                  </button>
                  <button
                    type="button"
                    onClick={() => setSwapPoolMode("all")}
                    aria-pressed={swapPoolMode === "all"}
                    className={`rounded-md px-2 py-0.5 font-semibold transition ${
                      swapPoolMode === "all"
                        ? "bg-sky-500/20 text-sky-100"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                    title="Allow recommending cards currently in your other submitted lineups"
                  >
                    All Cards
                  </button>
                </div>
              </div>
              {swapPoolMode === "bench_only" && mutualCrossLineupSwaps.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-sky-400/25 bg-card p-2.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-semibold text-sky-200">
                      <ArrowLeftRight className="h-3 w-3 text-sky-400" />
                      Cross-Lineup Mutual Swaps
                    </span>
                    <span className="text-[11px] text-slate-400">2-way legal trades</span>
                  </div>
                  {mutualCrossLineupSwaps.map((m) => (
                    <div
                      key={`${m.cardFromA.card.slug}-${m.cardFromB.card.slug}`}
                      title={m.reason}
                      className="rounded-lg border border-white/8 bg-inset px-2 py-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-slate-200">
                          <span className="font-semibold text-sky-300">{m.lineupAName}</span>:{" "}
                          {m.cardFromA.card.playerName} ({m.cardFromA.card.starCost}★)
                          {" <-> "}
                          <span className="font-semibold text-sky-300">{m.lineupBName}</span>:{" "}
                          {m.cardFromB.card.playerName} ({m.cardFromB.card.starCost}★)
                        </span>
                        <span className="shrink-0 font-semibold text-emerald-300">
                          +{m.netGain.toFixed(1)} net pts
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {m.lineupAName}: {m.lineupADelta >= 0 ? "+" : ""}
                        {m.lineupADelta.toFixed(1)} pts • {m.lineupBName}:{" "}
                        {m.lineupBDelta >= 0 ? "+" : ""}
                        {m.lineupBDelta.toFixed(1)} pts
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {currentLineupComparisons.map((cmp) => {
                const lowerName = cmp.entry.leaderboardName.toLowerCase();
                const fallbackTarget = lowerName.includes("contender")
                  ? 145
                  : lowerName.includes("champion")
                    ? 205
                    : 155;
                const essTarget = Math.round(cmp.paidCutoffScore ?? fallbackTarget);
                const progressPct = Math.min(
                  100,
                  Math.round((cmp.currentProjected / Math.max(1, essTarget)) * 100),
                );
                const activeSlugs = new Set(
                  cmp.resolvedCardSlugs ?? cmp.entry.cardSlugs,
                );
                const submittedCards = gallery.cards.filter((gc) =>
                  activeSlugs.has(gc.slug),
                );
                const hotCount = submittedCards.filter(
                  (gc) => gc.l5 !== null && gc.l10 !== null && gc.l5 - gc.l10 >= 3.5,
                ).length;
                const coldCount = submittedCards.filter(
                  (gc) => gc.l5 !== null && gc.l10 !== null && gc.l5 - gc.l10 <= -3.5,
                ).length;

                let totalSlateGames = 0;
                let completedSlateGames = 0;
                let liveSlateGames = 0;
                let remainingSlateGames = 0;
                const liveClocks: string[] = [];
                for (const gc of submittedCards) {
                  const sched = gc.teamSlug
                    ? gallery.scheduleByTeam?.[gc.teamSlug]
                    : undefined;
                  if (!sched) continue;
                  totalSlateGames += sched.games;
                  completedSlateGames += sched.completedGames ?? 0;
                  liveSlateGames += sched.liveGames ?? 0;
                  remainingSlateGames += sched.upcomingGames ?? 0;
                  if (sched.liveClockLabel && liveClocks.length < 2) {
                    liveClocks.push(sched.liveClockLabel);
                  }
                }
                const paceBadge =
                  progressPct >= 95
                    ? { label: "On Pace", kind: "hot" as const, cls: "text-emerald-300" }
                    : progressPct >= 80
                      ? { label: "Close Sweat", kind: "close" as const, cls: "text-amber-300" }
                      : { label: "Behind Cut", kind: "cold" as const, cls: "text-rose-300" };

                return (
                <div
                  key={cmp.entry.id}
                  className="rounded-xl border border-white/8 bg-card p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1 font-semibold text-slate-100">
                      <span>{cmp.entry.leaderboardName}</span>
                      {cmp.entry.source === "dom" && (
                        <span className="rounded border border-emerald-400/35 bg-emerald-500/15 px-1 text-[11px] font-bold text-emerald-200">
                          Live Synced
                        </span>
                      )}
                      {cmp.entry.rank && cmp.entry.rank > 0 ? (
                        <span className="rounded border border-sky-400/35 bg-sky-500/15 px-1 text-[11px] font-bold tabular-nums text-sky-200">
                          #{cmp.entry.rank.toLocaleString()}
                        </span>
                      ) : null}
                      {typeof cmp.entry.score === "number" && cmp.entry.score > 0 ? (
                        <span className="rounded border border-emerald-400/35 bg-emerald-500/15 px-1 text-[11px] font-bold tabular-nums text-emerald-200">
                          {cmp.entry.score.toFixed(1)} pts
                        </span>
                      ) : null}
                      {cmp.entry.draft && (
                        <span className="rounded bg-amber-500/20 px-1 text-[11px] text-amber-300">
                          DRAFT
                        </span>
                      )}
                    </div>
                    <div className="text-[11px]">
                      <span className="font-semibold text-slate-200">
                        {cmp.currentProjected.toFixed(1)}
                      </span>
                      {cmp.optimalProjected !== null && (
                        <span className="text-slate-400">
                          {" "}
                          / Opt {cmp.optimalProjected.toFixed(1)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Visual 5-Card Artwork Preview Strip & p10-mean-p90 Range Bar */}
                  {submittedCards.length > 0 && (
                    <div className="mt-2 space-y-1.5">
                      <LineupCardStrip
                        compact
                        starDisplayMode={starDisplayMode}
                        cards={submittedCards.slice(0, 5).map((gc) => ({
                          key: gc.slug,
                          playerName: gc.playerName,
                          teamSlug: gc.teamSlug,
                          rarity: gc.rarity,
                          pictureUrl: gc.pictureUrl,
                          starCost: gc.starCost,
                          projectedPts:
                            cmp.evaluatedEffectiveBySlug?.[gc.slug] ??
                            gc.sorareClassicProjected ??
                            gc.l10,
                          l10: gc.l10,
                          l5: gc.l5,
                          gamesInSlate: gc.teamSlug ? (gallery?.gamesPerTeam?.[gc.teamSlug] ?? null) : null,
                          powerMultiplier: gc.powerMultiplier,
                          isCaptain: cmp.entry.captainCardSlug === gc.slug,
                        }))}
                      />
                      <LineupRangeBar
                        p10={cmp.overlaySummary?.p10Floor ?? Math.max(0, cmp.currentProjected * 0.78)}
                        mean={cmp.currentProjected}
                        p90={cmp.overlaySummary?.p90Ceiling ?? cmp.currentProjected * 1.24}
                        cutLine={essTarget}
                        label={cmp.entry.leaderboardName}
                      />
                    </div>
                  )}
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-black/50">
                      <div
                        className="h-full bg-emerald-400"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <span className="inline-flex flex-wrap items-center gap-1">
                      <span>
                        {progressPct}% of {essTarget} cut
                        {cmp.estRank && cmp.estTotalEntries
                          ? ` • Est. #${cmp.estRank.toLocaleString()}/${cmp.estTotalEntries.toLocaleString()}`
                          : ""}
                      </span>
                      <strong className={`inline-flex items-center gap-0.5 ${paceBadge.cls}`}>
                        {paceBadge.kind === "hot" ? (
                          <Flame className="h-2.5 w-2.5" />
                        ) : paceBadge.kind === "close" ? (
                          <Zap className="h-2.5 w-2.5" />
                        ) : (
                          <Snowflake className="h-2.5 w-2.5" />
                        )}
                        {paceBadge.label}
                      </strong>
                      {hotCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-amber-300">
                          <Flame className="h-2.5 w-2.5" />
                          {hotCount}
                        </span>
                      )}
                      {coldCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-sky-300">
                          <Snowflake className="h-2.5 w-2.5" />
                          {coldCount}
                        </span>
                      )}
                    </span>
                  </div>
                  {submittedCards.length > 0 && (
                    <div className="mt-1 truncate text-[11px] text-slate-400">
                      Lineup ({submittedCards.length}/5):{" "}
                      {submittedCards.map((sc) => sc.playerName).join(" • ")}
                    </div>
                  )}
                  {cmp.overlaySummary && submittedCards.length > 0 && (
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                      <span title="10th to 90th percentile of the lineup score (variance model)">
                        Floor/Ceiling:{" "}
                        <strong className="text-slate-200">
                          {cmp.overlaySummary.p10Floor.toFixed(0)} / {cmp.overlaySummary.p90Ceiling.toFixed(0)}
                        </strong>
                      </span>
                      {cmp.overlaySummary.totalBoostPct !== 0 && (
                        <span>Avg boost +{cmp.overlaySummary.totalBoostPct}%</span>
                      )}
                      {cmp.overlaySummary.riskFlags.slice(0, 2).map((f) => (
                        <span key={f} className="text-rose-300">
                          {f}
                        </span>
                      ))}
                      {cmp.overlaySummary.upsideFlags.slice(0, 2).map((f) => (
                        <span key={f} className="text-emerald-300">
                          {f}
                        </span>
                      ))}
                    </div>
                  )}
                  {(cmp.editFocusPoints ?? []).filter((p) => p.kind !== "swap").length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-[11px] text-slate-300">
                      {(cmp.editFocusPoints ?? [])
                        .filter((p) => p.kind !== "swap")
                        .slice(0, 4)
                        .map((p, i) => (
                          <li key={`${p.kind}-${i}`} className="flex gap-1">
                            <span className="shrink-0 rounded bg-white/5 px-1 text-[11px] uppercase text-slate-400">
                              {p.kind}
                            </span>
                            <span>{p.text}</span>
                          </li>
                        ))}
                    </ul>
                  )}
                  {totalSlateGames > 0 && (
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-400">
                      <span>
                        GW Sweat: {completedSlateGames}/{totalSlateGames}G played •{" "}
                        {liveSlateGames > 0 && (
                          <strong className="text-emerald-300">
                            {liveSlateGames} LIVE •{" "}
                          </strong>
                        )}
                        {remainingSlateGames}G left
                      </span>
                      {liveClocks.length > 0 && (
                        <span className="text-sky-300">{liveClocks.join(" • ")}</span>
                      )}
                    </div>
                  )}
                  {cmp.swaps.length > 0 ? (
                    <div className="mt-1.5 space-y-1">
                      {cmp.swaps.map((sw, idx) =>
                        sw.kind === "combo_swap" && sw.steps && sw.steps.length === 2 ? (
                          <div
                            key={idx}
                            title={sw.reason}
                            className="space-y-1 rounded-lg border border-emerald-400/25 bg-inset px-2 py-1.5 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                                <span className="rounded bg-emerald-500/20 px-1 text-[11px]">
                                  2-Step Cap Swap
                                </span>
                                {typeof sw.finalStars === "number" && cmp.starCap ? (
                                  <span className="text-[11px] font-normal text-slate-400">
                                    {sw.finalStars}★ / {cmp.starCap}★
                                  </span>
                                ) : null}
                              </span>
                              <span className="flex shrink-0 items-center gap-1">
                                <span className="font-semibold text-emerald-300">
                                  +{sw.deltaPts.toFixed(1)} pts
                                </span>
                                <Info
                                  className="h-3 w-3 cursor-help text-slate-400 hover:text-slate-300"
                                  aria-label={sw.reason}
                                />
                              </span>
                            </div>
                            {sw.steps.map((st, sIdx) => (
                              <div
                                key={sIdx}
                                className="flex items-center justify-between gap-2 text-[11px]"
                              >
                                <span className="flex min-w-0 items-center gap-1 text-slate-300">
                                  <span className="shrink-0 text-slate-400">
                                    {sIdx === 0 ? "1. Free cap:" : "2. Upgrade:"}
                                  </span>
                                  <span className="truncate text-rose-300">
                                    {st.outPlayer} ({st.outStars}★)
                                  </span>
                                  <ArrowRight className="h-2.5 w-2.5 shrink-0 text-slate-400" />
                                  <span className="truncate text-emerald-300">
                                    {st.inPlayer} ({st.inStars}★)
                                  </span>
                                  {st.usedInOtherLineup && (
                                    <span className="shrink-0 rounded bg-sky-500/15 px-1 text-[11px] text-sky-300">
                                      in other lineup
                                    </span>
                                  )}
                                </span>
                                <span
                                  className={`shrink-0 font-semibold ${
                                    st.deltaPts >= 0 ? "text-emerald-300" : "text-amber-300"
                                  }`}
                                >
                                  {st.deltaPts >= 0 ? "+" : ""}
                                  {st.deltaPts.toFixed(1)}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div
                            key={idx}
                            title={sw.reason}
                            className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-[11px] ${
                              sw.kind === "cap_fix"
                                ? "border border-amber-400/25 bg-amber-500/5"
                                : "bg-inset"
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-1 text-slate-300">
                              {sw.kind === "cap_fix" && (
                                <span className="shrink-0 rounded bg-amber-500/20 px-1 text-[11px] font-semibold text-amber-300">
                                  Cap fix
                                </span>
                              )}
                              <span className="truncate text-rose-300">{sw.outPlayer}</span>
                              <ArrowRight className="h-2.5 w-2.5 shrink-0 text-slate-400" />
                              <span className="truncate text-emerald-300">{sw.inPlayer}</span>
                              {sw.usedInOtherLineup && (
                                <span className="shrink-0 rounded bg-sky-500/15 px-1 text-[11px] text-sky-300">
                                  in other lineup
                                </span>
                              )}
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              <span
                                className={`font-semibold ${
                                  sw.deltaPts >= 0 ? "text-emerald-300" : "text-amber-300"
                                }`}
                              >
                                {sw.deltaPts >= 0 ? "+" : ""}
                                {sw.deltaPts.toFixed(1)} pts
                              </span>
                              <Info
                                className="h-3 w-3 cursor-help text-slate-400 hover:text-slate-300"
                                aria-label={sw.reason}
                              />
                            </span>
                          </div>
                        ),
                      )}
                    </div>
                  ) : (
                    <div className="mt-1 text-[11px] text-emerald-300">
                      {cmp.optimalProjected !== null &&
                      cmp.optimalProjected < cmp.currentProjected
                        ? `Your lineup already beats the calculated optimum (${cmp.currentStars}★${cmp.starCap ? ` / ${cmp.starCap}★` : ""}).`
                        : `Matches optimal core (${cmp.currentStars}★${cmp.starCap ? ` / ${cmp.starCap}★` : ""}).`}
                    </div>
                  )}
                  {cmp.betterCaptainName && (
                    <div className="mt-1 text-[11px] text-amber-300">
                      MVP Slot Tip: Assign Cap-Free MVP to{" "}
                      <strong>{cmp.betterCaptainName}</strong>.
                    </div>
                  )}
                </div>
                );
              })}
              </>
            )}
          </div>
        </details>
      )}

      {/* Optimal Entry Disclosure + Recommended Competition Priority */}
      {formatRec && !gwLocked && (
        <details
          id="sec-entry-detail"
          open={currentLineupComparisons.length === 0}
          className="cascade-section rounded-2xl border border-white/8 bg-raised p-3"
        >
          <summary className="flex cursor-pointer list-none items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <ChevronRight className="cascade-chevron mt-1.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
              <div className="mt-0.5 shrink-0 rounded-lg bg-sky-500/20 p-1.5 text-sky-300">
                <SlidersHorizontal className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-sky-200">
                    Recommended Entry: {formatName(formatRec.recommendedFormat)}
                  </span>
                  <span className="rounded border border-sky-400/35 bg-sky-500/15 px-1 text-[11px] font-bold uppercase text-sky-200">
                    Optimal EV
                  </span>
                  {formatRec.fieldPaidPct !== undefined && (
                    <span className="rounded border border-emerald-400/35 bg-emerald-500/15 px-1 text-[11px] font-semibold text-emerald-200">
                      {formatRec.fieldPaidPct}% rewarded
                      {formatRec.paidCutoffScore
                        ? ` • Cut ~${Math.round(formatRec.paidCutoffScore)}`
                        : ""}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-300">
                  {formatRec.reason}
                </p>
                {formatRec.inSeasonVsClassicTip && (
                  <p className="mt-1 text-[11px] font-medium text-amber-300">
                    {formatRec.inSeasonVsClassicTip}
                  </p>
                )}
              </div>
            </div>
            {format !== formatRec.recommendedFormat && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setFormat(formatRec.recommendedFormat);
                  selectProSubTab("suggested");
                  setSuggestedMode("custom");
                }}
                className="jam-btn-primary shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
              >
                Build in Custom
              </button>
            )}
          </summary>
          {formatRec.candidates.length > 1 && (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-[11px] tabular-nums text-slate-300">
                <thead>
                  <tr className="text-left text-slate-400">
                    <th className="font-medium">Contest</th>
                    <th className="text-right font-medium">Top</th>
                    <th
                      className="text-right font-medium"
                      title="Odds of any reward: Essence or cash (XP-only ranks not counted)"
                    >
                      Reward
                    </th>
                    <th className="text-right font-medium" title="Odds of finishing in the real cash (USD) ranks">
                      Cash $
                    </th>
                    <th className="text-right font-medium">Podium</th>
                  </tr>
                </thead>
                <tbody>
                  {formatRec.candidates.slice(0, 5).map((c, i) => (
                    <tr
                      key={`${c.format}-${c.seasonScope}`}
                      className={i === 0 ? "text-sky-200" : c.viable ? "" : "text-slate-400"}
                    >
                      <td className="truncate pr-1">{c.label}</td>
                      <td className="text-right">{c.topScore !== null ? c.topScore.toFixed(0) : "--"}</td>
                      <td className="text-right">{c.cashProb.toFixed(0)}%</td>
                      <td
                        className="text-right"
                        title={
                          c.cashPlaces
                            ? `Cash for the top ${c.cashPlaces}${c.topCashLabel ? `, up to ${c.topCashLabel}` : ""}`
                            : "Cash ranks not loaded"
                        }
                      >
                        {c.moneyProb !== null && c.moneyProb !== undefined ? `${c.moneyProb.toFixed(0)}%` : "--"}
                      </td>
                      <td className="text-right">{c.podiumProb.toFixed(0)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {(() => {
                const topCand = formatRec.candidates[0];
                const tiers = topCand?.rewardTiers ?? [];
                if (
                  tiers.length === 0 &&
                  !topCand?.expectedCashUsd &&
                  !topCand?.expectedEssence
                ) {
                  return null;
                }
                return (
                  <div className="mt-2 space-y-1 border-t border-white/6 pt-2">
                    <div className="text-[11px] font-medium text-slate-400">
                      Live Reward Preview ({topCand.label}, last GW):
                    </div>
                    <RewardPreviewStrip
                      tiers={tiers}
                      expectedCashUsd={topCand.expectedCashUsd}
                      expectedEssence={topCand.expectedEssence}
                    />
                  </div>
                );
              })()}
            </div>
          )}
        </details>
      )}
        </div>

      {arenaMode === "pro" && gwLocked && (proSubTab === "suggested" || proSubTab === "upgrades") && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-card p-3 text-[11px] text-slate-200">
          {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-300" /> : <Lock className="h-3.5 w-3.5 text-amber-300" />}
          <span className="min-w-0 flex-1">
            {isLoading
              ? "This Game Week has locked. Loading the next one..."
              : "This Game Week has locked and Sorare has not opened the next one yet, so there are no lineups to suggest."}
          </span>
          {!isLoading && (
            <button type="button" onClick={() => onLoadGallery(true)} className="jam-btn-secondary rounded-lg px-2 py-0.5 text-[11px] font-semibold">
              Check again
            </button>
          )}
        </div>
      )}

      {/* PRO MODE: Suggested Gameweek Plan + Custom Builder */}
      {arenaMode === "pro" && (
        <div
          role="tabpanel"
          aria-label="Suggested Lineups"
          hidden={!showSuggested}
          className={showSuggested ? "jam-panel-enter space-y-3" : "hidden"}
        >
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/8 bg-card p-1 text-[11px]">
            <button
              type="button"
              onClick={() => setSuggestedMode("plan")}
              aria-pressed={suggestedMode === "plan"}
              className={`cursor-pointer rounded-lg py-1 font-semibold transition ${
                suggestedMode === "plan"
                  ? "bg-sky-500/20 text-sky-100 ring-1 ring-sky-400/40"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Gameweek Plan
            </button>
            <button
              type="button"
              onClick={() => setSuggestedMode("custom")}
              aria-pressed={suggestedMode === "custom"}
              className={`cursor-pointer rounded-lg py-1 font-semibold transition ${
                suggestedMode === "custom"
                  ? "bg-sky-500/20 text-sky-100 ring-1 ring-sky-400/40"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Custom Builder
            </button>
          </div>

          {suggestedMode === "plan" && (
            <>
            <>
            {newRuleChanges.length > 0 && (
              <div className="flex items-start justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
                <div className="min-w-0">
                  <div className="font-semibold">Sorare changed its rules</div>
                  {newRuleChanges.slice(0, 3).map((c, i) => (
                    <div key={`${c.kind}-${c.field ?? c.type}-${i}`}>{describeRuleChange(c)}</div>
                  ))}
                  {newRuleChanges.length > 3 && <div>and {newRuleChanges.length - 3} more (XP &amp; Buys, Competition rules)</div>}
                </div>
                <button
                  type="button"
                  onClick={() => setRulesSeenAt(Date.now())}
                  className="shrink-0 rounded-lg border border-amber-300/40 px-2 py-1 font-semibold hover:bg-amber-400/15"
                >
                  Got it
                </button>
              </div>
            )}
            <GameweekSuggestorPanel
              rarityLabel={
                rarityScope === "ALL" || rarityEligibilityMode === "all_pro"
                  ? "All Pro Rarities"
                  : RARITY_META[effectiveLobbyRarity].label
              }
              portfolioPlan={portfolioPlan}
              activePlan={activePortfolioPlan}
              planChoices={planChoices}
              selectedPlanId={activePortfolioPlan?.planId ?? null}
              onSelectPlanId={(id) => {
                const nextIdx = planChoices.findIndex((p) => p.planId === id);
                if (nextIdx >= 0) setSelectedPlanIdx(nextIdx);
              }}
              includeArenaInPlan={includeArenaInPlan}
              onToggleIncludeArena={() => setIncludeArenaInPlan((v) => !v)}
              excludeOut={excludeOut}
              onToggleExcludeOut={() => setExcludeOut((v) => !v)}
              excludeQuestionable={excludeQuestionable}
              onToggleExcludeQuestionable={() => setExcludeQuestionable((v) => !v)}
              excludeSubmittedCards={excludeSubmittedCards}
              onToggleExcludeSubmittedCards={() => setExcludeSubmittedCards((v) => !v)}
              submittedCardsCount={submittedCardsCount}
              excludedCount={excludedCardSlugs.length}
              onClearExcluded={() => setExcludedCardSlugs([])}
              starDisplayMode={starDisplayMode}
              avgMinutesByName={avgMinutesByName}
              openFixtureSlug={openFixture?.aasmState === "opened" ? openFixture.slug : null}
              replacementReport={planReplacementReport}
              onApplyEntry={(entry: AllocatedContestLineup) => {
                const pl = entry.lineup;
                void applyLineupHighlight(
                  pl.slots.map((s) => s.evaluated.card.playerName),
                  `${entry.label}${entry.entryIndex > 1 ? ` #${entry.entryIndex}` : ""}`,
                  pl.totalScore,
                  pl.slots.map((s) => ({
                    slotLabel: s.slotLabel,
                    cardSlug: s.evaluated.card.slug,
                    playerName: s.evaluated.card.playerName,
                    rarity: s.evaluated.card.rarity,
                    seasonYear: s.evaluated.card.seasonYear,
                    isCaptain: s.isCaptainOrMvp,
                    pictureUrl: s.evaluated.card.pictureUrl,
                    starCost: s.evaluated.card.starCost,
                    projectedPts: s.slotScore,
                    teamSlug: s.evaluated.card.teamSlug,
                    cardEdition: s.evaluated.card.cardEditionName ?? null,
                    powerMultiplier: s.evaluated.card.powerMultiplier ?? null,
                    skin: s.evaluated.card.skinEdition?.skin ?? null,
                    variantName: s.evaluated.card.skinEdition?.variantName ?? null,
                  })),
                );
              }}
              onExcludeCard={(slug) =>
                setExcludedCardSlugs((prev) => (prev.includes(slug) ? prev : [...prev, slug]))
              }
              filtersContent={
                <div className="space-y-2 text-xs">
                  <div className="grid grid-cols-12 gap-1.5">
                    <div className="col-span-8">
                      <select
                        value={projectionSource}
                        onChange={(e) => onUpdateProjectionSource(e.target.value as ProjectionSource)}
                        aria-label="Gameweek plan projection source"
                        className="w-full rounded-xl border border-white/10 bg-inset px-2.5 py-1.5 text-[11px] font-medium text-slate-100 focus:border-sky-400"
                      >
                        {SOURCE_OPTIONS.map((src) => (
                          <option key={src.id} value={src.id}>
                            Ref: {src.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-4">
                      <select
                        value={rarityScope}
                        onChange={(e) => {
                          const next = e.target.value as Rarity | "ALL";
                          setRarityScope(next);
                          if (next === "ALL") {
                            setRarityEligibilityMode("all_pro");
                          } else if (rarityEligibilityMode === "all_pro") {
                            setRarityEligibilityMode("lobby_rules");
                          }
                        }}
                        aria-label="Gameweek plan rarity scope"
                        className="w-full rounded-xl border border-white/10 bg-inset px-2 py-1.5 text-[11px] font-medium text-slate-100 focus:border-sky-400"
                      >
                        <option value="ALL">All Rarities</option>
                        <option value="limited">Limited</option>
                        <option value="rare">Rare</option>
                        <option value="super_rare">Super Rare</option>
                        <option value="unique">Unique</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-white/8 bg-inset px-2 py-1 text-[11px]">
                    <span className="font-medium text-slate-400">Age Room:</span>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { id: "all", label: "All Ages" },
                          { id: "u23", label: "U23 (<=23)" },
                          { id: "veterans", label: "Veterans (30+)" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setAgeFilter(opt.id)}
                          aria-pressed={ageFilter === opt.id}
                          className={`cursor-pointer rounded-md px-2 py-0.5 font-semibold transition ${
                            ageFilter === opt.id
                              ? "bg-sky-500/20 text-sky-100"
                              : "text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              }
              benchmarksContent={
                formatRec && formatRec.candidates.length > 0 ? (
                  <div className="space-y-2 text-[11px]">
                    <table className="w-full tabular-nums text-slate-300">
                      <thead>
                        <tr className="text-left text-slate-400">
                          <th className="font-medium">Contest</th>
                          <th className="text-right font-medium">Top</th>
                          <th className="text-right font-medium">Reward</th>
                          <th className="text-right font-medium">Cash $</th>
                          <th className="text-right font-medium">Podium</th>
                        </tr>
                      </thead>
                      <tbody>
                        {formatRec.candidates.slice(0, 5).map((c, i) => (
                          <tr
                            key={`${c.format}-${c.seasonScope}`}
                            className={i === 0 ? "text-sky-200" : c.viable ? "" : "text-slate-400"}
                          >
                            <td className="truncate pr-1">{c.label}</td>
                            <td className="text-right">{c.topScore !== null ? c.topScore.toFixed(0) : "--"}</td>
                            <td className="text-right">{c.cashProb.toFixed(0)}%</td>
                            <td className="text-right">
                              {c.moneyProb !== null && c.moneyProb !== undefined ? `${c.moneyProb.toFixed(0)}%` : "--"}
                            </td>
                            <td className="text-right">{c.podiumProb.toFixed(0)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null
              }
            />
            </>
            </>
          )}
        </div>
      )}

      {/* Pro Daily Play Sub-Tab (Own Top-Level Tab + Pro Advent Reminder) */}
      <div
        role="tabpanel"
        aria-label="Daily Play"
        hidden={proSubTab !== "daily"}
        className={proSubTab === "daily" ? "jam-panel-enter space-y-3" : "hidden"}
      >
        <AdventCard mode="pro" status={adventStatus} />
        <div id="sec-pro-daily">
          <DailyPlayHub
            gallery={gallery}
            pool={dailyPool}
            poolLoading={dailyPoolLoading} poolFailed={dailyPoolFailed}
            onRefreshPool={() => void loadDailyPool(true)}
            missions={["pro_daily", "sharpshooter", "double_double", "rebounds", "playmaker"]}
          />
        </div>
      </div>
        </>
      )}

      {/* SET / COMMON MODE WORKSPACE */}
      {arenaMode === "set_common" && (
        <div className="space-y-3">
          {/* Set packs: Daily Pack, Bronze+, Live Today, 3★+ odds */}
          <div
            role="tabpanel"
            aria-label="Packs"
            hidden={setSubTab !== "packs"}
            className={setSubTab === "packs" ? "jam-panel-enter" : "hidden"}
          >
            <div id="sec-set-packs"><PackAdvisorCard commonEssence={commonEssence} /></div>
          </div>

          {/* Set Squad & Solo Team Builder */}
          <div
            role="tabpanel"
            aria-label="Solo & Squad"
            hidden={setSubTab !== "solo_squad"}
            className={setSubTab === "solo_squad" ? "jam-panel-enter space-y-3" : "hidden"}
          >
            <div id="sec-set-squad"><SquadActivityCard mySlug={gallery?.username ?? null} /></div>

          {/* Configurable N Teams Auto-Builder for Solo / Squad (16★ Common Set Rules) */}
          <div id="sec-set-builder" className="space-y-2.5 rounded-2xl border border-set-400/20 bg-card p-3">
            <PlayCallNote calls={playCalls} mode={setBuildMode} />
            {/* Mode Switcher + Go */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/8 bg-inset p-0.5">
                <button
                  type="button"
                  onClick={() => setSetBuildMode("solo")}
                  aria-pressed={setBuildMode === "solo"}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    setBuildMode === "solo"
                      ? "bg-sky-500/20 text-sky-100 ring-1 ring-sky-400/40"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Solo Mode (1-4)
                </button>
                <button
                  type="button"
                  onClick={() => setSetBuildMode("squad")}
                  aria-pressed={setBuildMode === "squad"}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    setBuildMode === "squad"
                      ? "bg-sky-500/20 text-sky-100 ring-1 ring-sky-400/40"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Squad Mode (16★)
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {setBuildMode === "solo" ? (
                  <div className="inline-flex items-center gap-0.5 rounded-xl border border-white/8 bg-inset p-0.5 text-[11px]">
                    <span className="px-1.5 text-slate-400">Teams:</span>
                    {([1, 2, 3, 4] as const).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setSetTeamCount(Math.min(SET_SOLO_MAX_TEAMS, n))}
                        aria-pressed={effectiveSetTeams === n}
                        className={`cursor-pointer rounded-lg px-2 py-0.5 font-semibold transition ${
                          effectiveSetTeams === n
                            ? "bg-sky-500/20 text-sky-100"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="rounded-xl border border-set-400/25 bg-set-500/10 px-2 py-1 text-[11px] font-semibold text-set-200">
                    1 Team • Top 3 Squad Scores Count
                  </span>
                )}
                <GoButton
                  url={buildSetPlayUrl(setBuildMode === "squad" ? "squad" : "arcade")}
                  title={setBuildMode === "squad" ? "Open Set Squad on Sorare" : "Open Set Solo play on Sorare"}
                />
              </div>
            </div>

            {/* Live Daily Slate Status Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-inset px-2.5 py-1.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-300">
                <span className="font-semibold text-set-200">
                  {dailyPool?.window.games.length
                    ? `${dailyPool.window.rolledToNext ? "Next" : "Today's"} slate: ${dailyPool.window.games.length} NBA games (${dailyPool.window.teamSlugs.length} teams)`
                    : slateState === "loading"
                      ? "Loading today's games..."
                      : slateState === "no_games"
                        ? "No games left today"
                        : "Today's games not loaded"}
                </span>
                {setAutoBuilt && (
                  <span className="text-slate-400">• {setAutoBuilt.activePoolCount} eligible Common cards</span>
                )}
              </div>
              <button
                type="button"
                disabled={dailyPoolLoading}
                onClick={() => void loadDailyPool(true)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-semibold text-slate-200 hover:border-set-400/40 hover:text-set-200 disabled:opacity-50"
              >
                <RefreshCw className={`h-2.5 w-2.5 ${dailyPoolLoading ? "animate-spin" : ""}`} />
                {dailyPoolLoading ? "Syncing..." : "Refresh Slate"}
              </button>
            </div>

            {/* Modern Set Controls: Projection Source + Strategy */}
            <div className="grid grid-cols-12 gap-1.5 text-[11px]">
              <div className="col-span-6">
                <select
                  value={projectionSource}
                  onChange={(e) => onUpdateProjectionSource(e.target.value as ProjectionSource)}
                  aria-label="Set projection source"
                  className="w-full rounded-xl border border-white/10 bg-inset px-2 py-1.5 text-[11px] font-medium text-slate-100 focus:border-sky-400"
                >
                  <option value="pjampjam_ref">pjampjam Pro (Floor + Matchups)</option>
                  <option value="blended_smart">Smart Consensus (RW + L5 + L10)</option>
                  <option value="sorare_projected">Sorare / RotoWire Projected</option>
                  <option value="sorare_l10">Sorare L10 Baseline</option>
                  <option value="sorare_l5">Sorare L5 Recent Form</option>
                </select>
              </div>
              <div className="col-span-6 grid grid-cols-3 gap-0.5 rounded-xl border border-white/10 bg-inset p-0.5 text-[11px]">
                {(
                  [
                    ["proj", "Max Proj"],
                    ["floor", "Safe"],
                    ["ceiling", "Ceiling"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSetStrategy(id)}
                    aria-pressed={setStrategy === id}
                    className={`cursor-pointer rounded-lg py-1 font-semibold transition ${
                      setStrategy === id
                        ? "bg-sky-500/20 text-sky-100"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Set Collection Filter (auto-shown when owning 2+ distinct Sets) */}
            {availableSets.length > 1 && (
              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                <span className="text-slate-400">Set:</span>
                <button
                  type="button"
                  onClick={() => setSetSlugFilter("all")}
                  aria-pressed={effectiveSetSlugFilter === "all"}
                  className={`cursor-pointer rounded-lg border px-2 py-0.5 font-semibold ${
                    effectiveSetSlugFilter === "all"
                      ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                      : "border-white/10 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  All Sets ({commonPool.length})
                </button>
                {availableSets.map((s) => (
                  <button
                    key={s.slug}
                    type="button"
                    onClick={() => setSetSlugFilter(s.slug)}
                    aria-pressed={effectiveSetSlugFilter === s.slug}
                    className={`cursor-pointer rounded-lg border px-2 py-0.5 font-semibold ${
                      effectiveSetSlugFilter === s.slug
                        ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                        : "border-white/10 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {s.label} ({s.count})
                  </button>
                ))}
              </div>
            )}

            {/* Game Days (Solo only; Squad locks to 1 game day) & Solo Stage Target */}
            <div className="space-y-1.5 rounded-xl border border-white/6 bg-inset/70 p-2 text-[11px]">
              {setBuildMode === "solo" ? (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-slate-400">Game days:</span>
                  {(
                    [
                      ["today_only", "Only today", "Only teams playing before the next 07:00 UTC reset"],
                      [
                        "today_tomorrow",
                        "Today + tomorrow",
                        "Include today's and tomorrow's games (Solo applies a light tie-break to finish earlier)",
                      ],
                      [
                        "all_days",
                        "All days (GW)",
                        "Stretch across all upcoming games in the active Game Week slate",
                      ],
                    ] as Array<[SetSoloTiming, string, string]>
                  ).map(([id, label, hint]) => (
                    <button
                      key={id}
                      type="button"
                      title={hint}
                      onClick={() => chooseSoloTiming(id)}
                      aria-pressed={soloTiming === id}
                      className={`cursor-pointer rounded-lg border px-2 py-0.5 font-semibold ${
                        soloTiming === id
                          ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                          : "border-white/10 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {soloTiming === "today_tomorrow" && (dailyPool?.laterTeamSlugs?.length ?? 0) === 0 && (
                    <span className="text-amber-300">Tomorrow&apos;s slate not loaded yet: using today only.</span>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] text-sky-200">
                  <Lock className="h-3 w-3 text-sky-300" />
                  <span>Squad rule: locked to 1 game day (Today&apos;s NBA slate only)</span>
                </div>
              )}

              {setBuildMode === "solo" && (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-slate-400">Stage target:</span>
                  {soloStepTargets.map((step) => (
                    <button
                      key={step}
                      type="button"
                      onClick={() => setSetStageTarget(step)}
                      aria-pressed={setStageTarget === step}
                      className={`cursor-pointer rounded-md border px-1.5 py-0.5 font-semibold tabular-nums ${
                        setStageTarget === step
                          ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                          : "border-white/10 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {step}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Toggles & Active Lock/Exclude Chips */}
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
              <label className="inline-flex cursor-pointer items-center gap-1">
                <input
                  type="checkbox"
                  checked={excludeOut}
                  onChange={(e) => setExcludeOut(e.target.checked)}
                  className="accent-sky-400"
                />
                Skip OUT
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1">
                <input
                  type="checkbox"
                  checked={setSkipGtd}
                  onChange={(e) => setSetSkipGtd(e.target.checked)}
                  className="accent-sky-400"
                />
                Skip GTD
              </label>
              {setBuildMode === "solo" && effectiveSetTeams > 1 && (
                <label className="inline-flex cursor-pointer items-center gap-1">
                  <input
                    type="checkbox"
                    checked={disjointLineups}
                    onChange={(e) => setDisjointLineups(e.target.checked)}
                    className="accent-sky-400"
                  />
                  Unique players across teams
                </label>
              )}
              {(setLockedSlugs.length > 0 || setExcludedSlugs.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setSetLockedSlugs([]);
                    setSetExcludedSlugs([]);
                  }}
                  className="jam-btn-secondary ml-auto cursor-pointer rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
                >
                  Clear {setLockedSlugs.length}🔒 / {setExcludedSlugs.length}✕
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={isRebuildingSet}
              onClick={() => {
                setIsRebuildingSet(true);
                window.setTimeout(() => {
                  setBuildSeed((s) => s + 1);
                  const modeLabel =
                    setBuildMode === "solo"
                      ? `${effectiveSetTeams} Solo Team${effectiveSetTeams === 1 ? "" : "s"}`
                      : "Squad Team";
                  const topPts =
                    setBuildMode === "solo"
                      ? setAutoBuilt?.soloTeams[0]?.projectedTotal
                      : setAutoBuilt?.squadTeamSummaries[0]?.projectedTotal;
                  setSetModeRebuildNotice(
                    topPts != null
                      ? `Rebuilt ${modeLabel} · ${commonPool.length} eligible Set cards · #1 ${topPts.toFixed(1)} pts`
                      : `Checked ${modeLabel} · ${commonPool.length} eligible Set cards`,
                  );
                  setIsRebuildingSet(false);
                  setTeamsResultRef.current?.scrollIntoView({
                    behavior: "smooth",
                    block: "nearest",
                  });
                  window.setTimeout(() => setSetModeRebuildNotice(null), 2800);
                }, 140);
              }}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl jam-btn-primary py-2 text-xs font-semibold text-slate-950 shadow-sm transition active:scale-[0.99] disabled:opacity-70"
            >
              {isRebuildingSet ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5" />
              )}
              {isRebuildingSet
                ? "Rebuilding..."
                : `Rebuild ${effectiveSetTeams} ${
                    setBuildMode === "solo"
                      ? `Solo Team${effectiveSetTeams === 1 ? "" : "s"} (5 cards, 16★)`
                      : "Squad Team (5 cards, 16★)"
                  }`}
            </button>
            {setModeRebuildNotice && (
              <div
                role="status"
                className="rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-center text-[11px] font-semibold text-emerald-200"
              >
                {setModeRebuildNotice}
              </div>
            )}

            {/* Saved Set Roster Presets */}
            {savedRosters.some((p) => /^Set\s/i.test(p.formatLabel)) && (
              <div className="space-y-1 rounded-xl border border-white/8 bg-inset p-2">
                <div className="flex items-center gap-1 text-[11px] font-semibold text-amber-200">
                  <Bookmark className="h-3 w-3" />
                  Saved Set Presets
                </div>
                {savedRosters
                  .filter((p) => /^Set\s/i.test(p.formatLabel))
                  .map((preset) => (
                    <div
                      key={preset.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-white/6 bg-card px-2 py-1 text-[11px]"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-100">{preset.name}</span>{" "}
                        <span className="text-emerald-300">{preset.projectedTotal.toFixed(1)} pts</span>
                        <div className="truncate text-[11px] text-slate-400">{preset.playerNames.join(", ")}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            void applyLineupHighlight(
                              preset.playerNames,
                              preset.formatLabel,
                              preset.projectedTotal,
                            )
                          }
                          className="jam-btn-secondary cursor-pointer rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
                        >
                          Load
                        </button>
                        {onDeleteRoster && (
                          <button
                            type="button"
                            onClick={() => onDeleteRoster(preset.id)}
                            aria-label={`Delete preset ${preset.name}`}
                            className="cursor-pointer rounded-md border border-white/10 p-1 text-slate-400 hover:text-rose-300"
                          >
                            <Trash2 className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            )}

            {needsDailySlate && (
              <DailySlateNotice state={slateState} pool={dailyPool} busy={dailyPoolLoading} onRetry={() => void loadDailyPool(true)} />
            )}
            {needsDailySlate && slateState === "no_games" && setBuildMode === "solo" && (
              <p className="text-[11px] text-slate-400">Choose &quot;All days (GW)&quot; above to plan for the coming games.</p>
            )}

            {/* SOLO MODE TEAM CARDS */}
            {setAutoBuilt && setBuildMode === "solo" && (
              <div
                ref={setTeamsResultRef}
                className={`space-y-2.5 transition-opacity ${isSyncing || isRebuildingSet ? "opacity-75" : ""}`}
              >
                {setAutoBuilt.soloTeams.length === 0 && (
                  <div className="rounded-xl border border-amber-400/25 bg-amber-500/8 p-2.5 text-xs text-amber-100">
                    Not enough eligible Common cards on today&apos;s slate for a 5-card team under the 16★ cap. Try switching Game days to &quot;Today + tomorrow&quot; or &quot;All days (GW)&quot;, or clearing Lock/Exclude filters.
                  </div>
                )}
                {setAutoBuilt.soloTeams.map((team, idx) => {
                  const lu = team.lineup;
                  const names = lu.slots.map((sl) => sl.evaluated.card.playerName);
                  const label = `Set Solo #${idx + 1}`;
                  const activeStepOdd =
                    team.stepOdds.find((o) => o.target === setStageTarget) ?? team.stepOdds[0];
                  const todayStepOdd =
                    team.todayStepOdds.find((o) => o.target === setStageTarget) ?? team.todayStepOdds[0];
                  const nextTarget =
                    soloStepTargets[Math.min(soloStepTargets.length - 1, soloStepTargets.indexOf(setStageTarget) + 1)];
                  const nextStepOdd = team.stepOdds.find((o) => o.target === nextTarget);
                  const unweightedSlots = lu.slots.map((sl) => {
                    const t = sl.evaluated.card.teamSlug;
                    const isToday = !dailyPool || (t !== null && dailyPool.window.teamSlugs.includes(t));
                    const isTomorrow = Boolean(t && dailyPool?.laterTeamSlugs?.includes(t));
                    const w = soloTiming === "today_tomorrow" && !isToday ? SET_SOLO_LATER_WEIGHT : 1;
                    const edition = extractSetEditionTier(sl.evaluated.card);
                    return {
                      sl,
                      isToday,
                      isTomorrow,
                      realScore: sl.slotScore / w,
                      edition,
                      avgMin:
                        dailyPool?.statsByName?.[normalizePlayerName(sl.evaluated.card.playerName)]?.avgMinutes ??
                        sl.evaluated.card.avgMinutes ??
                        null,
                    };
                  });

                  return (
                    <div
                      key={lu.rank}
                      className="rounded-xl border border-white/10 bg-inset p-2.5 shadow-sm"
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-emerald-300">{label}</span>
                          <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-bold text-emerald-200 tabular-nums">
                            {team.projectedTotal.toFixed(1)} pts
                          </span>
                          <span
                            title={team.capSlackNote ?? undefined}
                            className="rounded-md border border-amber-400/30 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-amber-200 tabular-nums"
                          >
                            {lu.capLimit ? `${lu.capUsed}/${lu.capLimit}★` : `${lu.totalStars}★`}
                          </span>
                          {team.avgBoostPct > 0 && (
                            <span className="rounded-md border border-set-400/30 bg-set-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-set-200">
                              +{team.avgBoostPct}% boost
                            </span>
                          )}
                        </div>
                        <span className="flex items-center gap-1">
                          {onSaveRoster && (
                            <button
                              type="button"
                              onClick={() =>
                                onSaveRoster({
                                  id: `roster-set-solo-${Date.now()}-${idx}`,
                                  name: `${label} (${setStageTarget})`,
                                  formatLabel: "Set Solo 16★",
                                  cardSlugs: lu.slots.map((s) => s.evaluated.card.slug),
                                  playerNames: names,
                                  projectedTotal: team.projectedTotal,
                                  createdAtMs: Date.now(),
                                })
                              }
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-1.5 py-0.5 text-[11px] font-semibold text-slate-200 hover:border-amber-400/45 hover:text-amber-200"
                              title="Save Set Solo roster preset"
                            >
                              <Bookmark className="h-2.5 w-2.5 text-amber-300" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const shareKey = `solo-${idx}`;
                              void handleShareLineupCard(shareKey, {
                                title: label,
                                subtitle:
                                  team.avgBoostPct > 0
                                    ? `Set Solo 16★ • +${team.avgBoostPct}% boost`
                                    : "Set Solo 16★",
                                username: gallery?.username ?? null,
                                rarity: "common",
                                projectedTotal: team.projectedTotal,
                                capLabel: lu.capLimit ? `${lu.capUsed}/${lu.capLimit}★` : `${lu.totalStars}★`,
                                slots: unweightedSlots.map(({ sl, realScore }) => ({
                                  playerName: sl.evaluated.card.playerName,
                                  teamSlug: sl.evaluated.card.teamSlug,
                                  rarity: sl.evaluated.card.rarity,
                                  pictureUrl: sl.evaluated.card.pictureUrl,
                                  starCost: sl.evaluated.card.starCost,
                                  projectedPts: realScore,
                                  boostPct:
                                    sl.evaluated.card.powerMultiplier > 1.005
                                      ? Math.round((sl.evaluated.card.powerMultiplier - 1) * 100)
                                      : null,
                                })),
                                stats: team.stepOdds.slice(0, 3).map((o) => ({
                                  label: `${o.target} pts`,
                                  value: `${o.hitPct}%`,
                                  tone: o.hitPct >= 60 ? "emerald" : o.hitPct >= 30 ? "amber" : "neutral",
                                })),
                              });
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-1.5 py-0.5 text-[11px] font-semibold text-slate-200 hover:border-sky-400/45 hover:text-sky-200"
                            title="Copy or save a shareable 16:9 PNG lineup card"
                            aria-label="Share Set Solo lineup card PNG"
                          >
                            {sharedCardState?.key === `solo-${idx}` ? (
                              <>
                                <Check className="h-2.5 w-2.5 text-emerald-400" />
                                <span className="text-emerald-300">{sharedCardState.label}</span>
                              </>
                            ) : (
                              <>
                                <ImageDown className="h-2.5 w-2.5 text-sky-300" />
                                <span>Card</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void applyLineupHighlight(
                                names,
                                label,
                                team.projectedTotal,
                                unweightedSlots.map(({ sl, realScore }) => ({
                                  slotLabel: sl.slotLabel,
                                  cardSlug: sl.evaluated.card.slug,
                                  playerName: sl.evaluated.card.playerName,
                                  rarity: sl.evaluated.card.rarity,
                                  seasonYear: sl.evaluated.card.seasonYear,
                                  isCaptain: false,
                                  pictureUrl: sl.evaluated.card.pictureUrl,
                                  starCost: sl.evaluated.card.starCost,
                                  projectedPts: realScore,
                                  teamSlug: sl.evaluated.card.teamSlug,
                                  cardEdition: sl.evaluated.card.cardEditionName ?? null,
                                  powerMultiplier: sl.evaluated.card.powerMultiplier ?? null,
                                  skin: sl.evaluated.card.skinEdition?.skin ?? null,
                                  variantName: sl.evaluated.card.skinEdition?.variantName ?? null,
                                })),
                              )
                            }
                            className="jam-btn-secondary inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold"
                          >
                            <Send className="h-2.5 w-2.5" />
                            Apply
                          </button>
                          <GoButton url={buildSetPlayUrl("arcade")} title="Open Set Solo play on Sorare" />
                        </span>
                      </div>

                      {/* Visual 5-card portrait deck with golden tiered stars & day/edition badges */}
                      <LineupCardStrip
                        compact
                        starDisplayMode={starDisplayMode}
                        cards={unweightedSlots.map(({ sl, isToday, isTomorrow, realScore, edition, avgMin }) => ({
                          key: sl.evaluated.card.slug,
                          playerName: sl.evaluated.card.playerName,
                          teamSlug: sl.evaluated.card.teamSlug,
                          rarity: sl.evaluated.card.rarity,
                          pictureUrl: sl.evaluated.card.pictureUrl,
                          starCost: sl.evaluated.card.starCost,
                          projectedPts: realScore,
                          l10: sl.evaluated.card.l10,
                          l5: sl.evaluated.card.l5,
                          gamesInSlate: 1,
                          powerMultiplier: sl.evaluated.card.powerMultiplier,
                          avgMinutes: avgMin,
                          badge:
                            soloTiming !== "today_only"
                              ? isToday
                                ? "TODAY"
                                : isTomorrow
                                  ? "TMRW"
                                  : "GW"
                              : compactSetBadgeLabel(sl.evaluated.card, edition),
                          isCaptain: false,
                        }))}
                      />

                      {/* Floor / Projected / Ceiling vs Selected Stage Target */}
                      <div className="mt-2">
                        <LineupRangeBar
                          p10={team.p10Floor}
                          mean={team.projectedTotal}
                          p90={team.p90Ceiling}
                          cutLine={setStageTarget}
                          label={`${label} (Target ${setStageTarget})`}
                        />
                      </div>

                      {/* 3-Column Stage Odds Strip (matches Pro visual hierarchy) */}
                      <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[11px]">
                        <div className="rounded-lg border border-white/6 bg-card px-1.5 py-1">
                          <div className="truncate text-slate-400">Stage ≥{setStageTarget}</div>
                          <div
                            className={`font-bold ${
                              (activeStepOdd?.hitPct ?? 0) >= 60
                                ? "text-emerald-300"
                                : (activeStepOdd?.hitPct ?? 0) >= 35
                                  ? "text-amber-300"
                                  : "text-rose-300"
                            }`}
                          >
                            {activeStepOdd?.hitPct ?? 0}%
                          </div>
                        </div>
                        <div className="rounded-lg border border-white/6 bg-card px-1.5 py-1">
                          <div className="truncate text-slate-400">
                            {soloTiming !== "today_only"
                              ? `Finish Today (${team.todayPlayers}/5)`
                              : nextTarget > setStageTarget
                                ? `Next ≥${nextTarget}`
                                : "Floor (p10)"}
                          </div>
                          <div className="font-bold text-sky-300">
                            {soloTiming !== "today_only"
                              ? `${todayStepOdd?.hitPct ?? 0}%`
                              : nextTarget > setStageTarget
                                ? `${nextStepOdd?.hitPct ?? 0}%`
                                : `${team.p10Floor.toFixed(0)} pts`}
                          </div>
                        </div>
                        <div className="rounded-lg border border-white/6 bg-card px-1.5 py-1">
                          <div className="truncate text-slate-400">Range (p10-p90)</div>
                          <div className="font-bold text-slate-100 tabular-nums">
                            {team.p10Floor.toFixed(0)}-{team.p90Ceiling.toFixed(0)}
                          </div>
                        </div>
                      </div>

                      {/* Expandable Slot Breakdown + Lock / Exclude Controls */}
                      <details className="mt-2 rounded-lg border border-white/6 bg-card/70">
                        <summary className="cursor-pointer px-2 py-1 text-[11px] font-semibold text-slate-300 hover:text-white">
                          Slot breakdown, edition &amp; Lock / Exclude
                        </summary>
                        <div className="divide-y divide-white/5 border-t border-white/6 px-2 py-1 text-[11px]">
                          {unweightedSlots.map(({ sl, isToday, realScore, edition, avgMin }) => {
                            const slug = sl.evaluated.card.slug;
                            const locked = setLockedSlugs.includes(slug);
                            const boostPct =
                              sl.evaluated.card.powerMultiplier > 1.005
                                ? Math.round((sl.evaluated.card.powerMultiplier - 1) * 100)
                                : 0;
                            return (
                              <div key={slug} className="flex items-center justify-between gap-2 py-1">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="truncate font-semibold text-slate-100">
                                      {sl.evaluated.card.playerName}
                                    </span>
                                    <span className="text-[11px] font-semibold text-amber-300">
                                      {sl.evaluated.card.starCost}★
                                    </span>
                                    {edition !== "standard" && (
                                      <span
                                        className={`rounded px-1 text-[11px] font-bold uppercase ${setTierPillClass(edition)}`}
                                      >
                                        {sl.evaluated.card.skinEdition?.variantName ?? edition}
                                      </span>
                                    )}
                                    {boostPct > 0 && (
                                      <span className="text-[11px] font-semibold text-sky-300">+{boostPct}%</span>
                                    )}
                                    {soloTiming !== "today_only" && (
                                      <span className="text-[11px] text-slate-400">
                                        {isToday ? "Today" : "Tomorrow"}
                                      </span>
                                    )}
                                    {sl.evaluated.staleZeroProjActiveForm && (
                                      <span className="rounded border border-amber-400/40 bg-amber-500/15 px-1 text-[11px] font-semibold text-amber-200">
                                        RW 0 · Active L5?
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    Proj {realScore.toFixed(1)} • L10 {sl.evaluated.card.l10?.toFixed(1) ?? "-"} • L5{" "}
                                    {sl.evaluated.card.l5?.toFixed(1) ?? "-"}
                                    {typeof avgMin === "number" && avgMin > 0 ? ` • ${Math.round(avgMin)}m` : ""}
                                    {sl.evaluated.injuryStatus !== "ACTIVE" ? ` • ${sl.evaluated.injuryStatus}` : ""}
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => toggleSetLock(slug)}
                                    title={locked ? "Unlock card" : "Lock (must-start) in Set builder"}
                                    aria-pressed={locked}
                                    className={`cursor-pointer rounded-md border p-1 ${
                                      locked
                                        ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                                        : "border-white/10 bg-white/5 text-slate-400 hover:text-amber-200"
                                    }`}
                                  >
                                    <Lock className="h-2.5 w-2.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => toggleSetExclude(slug)}
                                    title="Exclude card from Set builder"
                                    className="cursor-pointer rounded-md border border-white/10 bg-white/5 p-1 text-slate-400 hover:border-rose-400/50 hover:text-rose-300"
                                  >
                                    <X className="h-2.5 w-2.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </details>
                      {gallery && (() => {
                        const chosenSlugs = unweightedSlots.map(({ sl }) => sl.evaluated.card.slug);
                        const lowestChosen = Math.min(...unweightedSlots.map(({ realScore }) => realScore));
                        const teamCounts: Record<string, number> = {};
                        for (const { sl } of unweightedSlots) {
                          if (sl.evaluated.card.teamSlug) {
                            teamCounts[sl.evaluated.card.teamSlug] =
                              (teamCounts[sl.evaluated.card.teamSlug] ?? 0) + 1;
                          }
                        }
                        const omitted = explainOmittedLineupCards(commonPool, chosenSlugs, {
                          rarityFilter: "common",
                          format: "champion_16",
                          gamesPerTeam:
                            soloTiming === "all_days"
                              ? gallery.gamesPerTeam
                              : dailyPool && dailyPool.window.teamSlugs.length > 0
                                ? Object.fromEntries(dailyPool.window.teamSlugs.map((t) => [t, 1]))
                                : gallery.gamesPerTeam,
                          injuriesByName: gallery.injuriesByName,
                          excludeOut,
                          excludeQuestionable: setSkipGtd,
                          excludedCardSlugs: setExcludedSlugs,
                          chosenTeamCounts: teamCounts,
                          remainingStarHeadroom: Math.max(0, 16 - team.lineup.capUsed),
                          lowestChosenScore: Number.isFinite(lowestChosen) ? lowestChosen : undefined,
                          maxItems: 6,
                        });
                        if (omitted.length === 0) return null;
                        return (
                          <details className="mt-1.5 rounded-lg border border-white/6 bg-card/70 text-[11px]">
                            <summary className="cursor-pointer px-2 py-1 font-semibold text-slate-300 hover:text-white">
                              Why weren&apos;t other players picked? ({omitted.length})
                            </summary>
                            <div className="space-y-1 border-t border-white/6 px-2 py-1">
                              {omitted.map((o) => (
                                <div key={o.playerSlug} className="flex items-center justify-between gap-2">
                                  <span className="truncate font-medium text-slate-200">
                                    {o.playerName}{" "}
                                    <span className="text-[11px] text-amber-300">{o.starCost}★</span>
                                  </span>
                                  <span className="shrink-0 text-[11px] text-slate-400">{o.reason}</span>
                                </div>
                              ))}
                            </div>
                          </details>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            )}

            {/* SQUAD MODE TEAM CARD */}
            {setAutoBuilt && setBuildMode === "squad" && (
              <div className="space-y-2.5">
                {setAutoBuilt.squadTeamSummaries.length === 0 && (
                  <div className="rounded-xl border border-amber-400/25 bg-amber-500/8 p-2.5 text-xs text-amber-100">
                    Not enough eligible Common cards on today&apos;s slate for a 5-card Squad team under the 16★ cap.
                  </div>
                )}
                {setAutoBuilt.squadTeamSummaries.map((squadTeam) => {
                  const team = squadTeam.lineup;
                  const names = team.slots.map((s) => s.evaluated.card.playerName);
                  const squadLabel = `Set Squad #${team.rank}`;
                  // Your stage's share per counting team; 195 (stage 2) until the Squad page was read today.
                  const perTeam = playCalls?.squad?.perTeam ?? 195;
                  const perTeamPct = Math.round(probabilityAtLeast(squadTeam.projectedTotal, squadTeam.stdDev, perTeam));
                  return (
                    <div
                      key={team.rank}
                      className="rounded-xl border border-white/10 bg-inset p-2.5 shadow-sm"
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-emerald-300">{squadLabel}</span>
                          <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-bold text-emerald-200 tabular-nums">
                            {squadTeam.projectedTotal.toFixed(1)} pts
                          </span>
                          <span
                            title={squadTeam.capSlackNote ?? undefined}
                            className="rounded-md border border-amber-400/30 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-amber-200 tabular-nums"
                          >
                            {team.capLimit ? `${team.capUsed}/${team.capLimit}★` : `${team.totalStars}★`}
                          </span>
                          {squadTeam.avgBoostPct > 0 && (
                            <span className="rounded-md border border-set-400/30 bg-set-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-set-200">
                              +{squadTeam.avgBoostPct}% boost
                            </span>
                          )}
                        </div>
                        <span className="flex items-center gap-1">
                          {onSaveRoster && (
                            <button
                              type="button"
                              onClick={() =>
                                onSaveRoster({
                                  id: `roster-set-squad-${Date.now()}-${team.rank}`,
                                  name: squadLabel,
                                  formatLabel: "Set Squad 16★",
                                  cardSlugs: team.slots.map((s) => s.evaluated.card.slug),
                                  playerNames: names,
                                  projectedTotal: squadTeam.projectedTotal,
                                  createdAtMs: Date.now(),
                                })
                              }
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-1.5 py-0.5 text-[11px] font-semibold text-slate-200 hover:border-amber-400/45 hover:text-amber-200"
                              title="Save Set Squad roster preset"
                            >
                              <Bookmark className="h-2.5 w-2.5 text-amber-300" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const shareKey = `squad-${team.rank}`;
                              void handleShareLineupCard(shareKey, {
                                title: squadLabel,
                                subtitle:
                                  squadTeam.avgBoostPct > 0
                                    ? `Set Squad 16★ • +${squadTeam.avgBoostPct}% boost`
                                    : "Set Squad 16★",
                                username: gallery?.username ?? null,
                                rarity: "common",
                                projectedTotal: squadTeam.projectedTotal,
                                capLabel: team.capLimit ? `${team.capUsed}/${team.capLimit}★` : `${team.totalStars}★`,
                                slots: team.slots.map((s) => ({
                                  playerName: s.evaluated.card.playerName,
                                  teamSlug: s.evaluated.card.teamSlug,
                                  rarity: s.evaluated.card.rarity,
                                  pictureUrl: s.evaluated.card.pictureUrl,
                                  starCost: s.evaluated.card.starCost,
                                  projectedPts: s.slotScore,
                                  boostPct:
                                    s.evaluated.card.powerMultiplier > 1.005
                                      ? Math.round((s.evaluated.card.powerMultiplier - 1) * 100)
                                      : null,
                                })),
                                stats: [
                                  { label: "Cap Used", value: `${team.capUsed}/${team.capLimit ?? 16}★`, tone: "amber" },
                                  { label: "Projected", value: `${squadTeam.projectedTotal.toFixed(1)}`, tone: "emerald" },
                                  { label: "Ceiling p90", value: `${squadTeam.p90Ceiling.toFixed(0)}`, tone: "neutral" },
                                ],
                              });
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-1.5 py-0.5 text-[11px] font-semibold text-slate-200 hover:border-sky-400/45 hover:text-sky-200"
                            title="Copy or save a shareable 16:9 PNG lineup card"
                            aria-label="Share Set Squad lineup card PNG"
                          >
                            {sharedCardState?.key === `squad-${team.rank}` ? (
                              <>
                                <Check className="h-2.5 w-2.5 text-emerald-400" />
                                <span className="text-emerald-300">{sharedCardState.label}</span>
                              </>
                            ) : (
                              <>
                                <ImageDown className="h-2.5 w-2.5 text-sky-300" />
                                <span>Card</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void applyLineupHighlight(
                                names,
                                squadLabel,
                                squadTeam.projectedTotal,
                                team.slots.map((s) => ({
                                  slotLabel: s.slotLabel,
                                  cardSlug: s.evaluated.card.slug,
                                  playerName: s.evaluated.card.playerName,
                                  rarity: s.evaluated.card.rarity,
                                  seasonYear: s.evaluated.card.seasonYear,
                                  isCaptain: false,
                                  pictureUrl: s.evaluated.card.pictureUrl,
                                  starCost: s.evaluated.card.starCost,
                                  projectedPts: s.slotScore,
                                  teamSlug: s.evaluated.card.teamSlug,
                                  cardEdition: s.evaluated.card.cardEditionName ?? null,
                                  powerMultiplier: s.evaluated.card.powerMultiplier ?? null,
                                  skin: s.evaluated.card.skinEdition?.skin ?? null,
                                  variantName: s.evaluated.card.skinEdition?.variantName ?? null,
                                })),
                              )
                            }
                            className="jam-btn-secondary inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold"
                          >
                            <Send className="h-2.5 w-2.5" />
                            Apply
                          </button>
                          <GoButton url={buildSetPlayUrl("squad")} title="Open Set Squad on Sorare" />
                        </span>
                      </div>

                      <LineupCardStrip
                        compact
                        starDisplayMode={starDisplayMode}
                        cards={team.slots.map((s) => {
                          const edition = extractSetEditionTier(s.evaluated.card);
                          return {
                            key: s.evaluated.card.slug,
                            playerName: s.evaluated.card.playerName,
                            teamSlug: s.evaluated.card.teamSlug,
                            rarity: s.evaluated.card.rarity,
                            pictureUrl: s.evaluated.card.pictureUrl,
                            starCost: s.evaluated.card.starCost,
                            projectedPts: s.slotScore,
                            l10: s.evaluated.card.l10,
                            l5: s.evaluated.card.l5,
                            gamesInSlate: 1,
                            powerMultiplier: s.evaluated.card.powerMultiplier,
                            avgMinutes:
                              dailyPool?.statsByName?.[normalizePlayerName(s.evaluated.card.playerName)]?.avgMinutes ??
                              null,
                            badge: compactSetBadgeLabel(s.evaluated.card, edition),
                            isCaptain: false,
                          };
                        })}
                      />

                      <div className="mt-2">
                        <LineupRangeBar
                          p10={squadTeam.p10Floor}
                          mean={squadTeam.projectedTotal}
                          p90={squadTeam.p90Ceiling}
                          cutLine={195}
                          label={`${squadLabel} (195+ strong Squad pace)`}
                        />
                      </div>

                      <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[11px]">
                        <div className="rounded-lg border border-white/6 bg-card px-1.5 py-1">
                          <div className="truncate text-slate-400">Floor (p10)</div>
                          <div className="font-bold text-slate-100">{squadTeam.p10Floor.toFixed(0)} pts</div>
                        </div>
                        <div className="rounded-lg border border-white/6 bg-card px-1.5 py-1">
                          <div className="truncate text-slate-400">{perTeam}+ Pace</div>
                          <div className="font-bold text-emerald-300">{perTeamPct}%</div>
                        </div>
                        <div className="rounded-lg border border-white/6 bg-card px-1.5 py-1">
                          <div className="truncate text-slate-400">Ceiling (p90)</div>
                          <div className="font-bold text-sky-300">{squadTeam.p90Ceiling.toFixed(0)} pts</div>
                        </div>
                      </div>

                      <details className="mt-2 rounded-lg border border-white/6 bg-card/70">
                        <summary className="cursor-pointer px-2 py-1 text-[11px] font-semibold text-slate-300 hover:text-white">
                          Slot breakdown, edition &amp; Lock / Exclude
                        </summary>
                        <div className="divide-y divide-white/5 border-t border-white/6 px-2 py-1 text-[11px]">
                          {team.slots.map((s) => {
                            const slug = s.evaluated.card.slug;
                            const locked = setLockedSlugs.includes(slug);
                            const edition = extractSetEditionTier(s.evaluated.card);
                            const avgMin =
                              dailyPool?.statsByName?.[normalizePlayerName(s.evaluated.card.playerName)]?.avgMinutes ??
                              null;
                            const boostPct =
                              s.evaluated.card.powerMultiplier > 1.005
                                ? Math.round((s.evaluated.card.powerMultiplier - 1) * 100)
                                : 0;
                            return (
                              <div key={slug} className="flex items-center justify-between gap-2 py-1">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="truncate font-semibold text-slate-100">
                                      {s.evaluated.card.playerName}
                                    </span>
                                    <span className="text-[11px] font-semibold text-amber-300">
                                      {s.evaluated.card.starCost}★
                                    </span>
                                    {edition !== "standard" && (
                                      <span
                                        className={`rounded px-1 text-[11px] font-bold uppercase ${setTierPillClass(edition)}`}
                                      >
                                        {s.evaluated.card.skinEdition?.variantName ?? edition}
                                      </span>
                                    )}
                                    {boostPct > 0 && (
                                      <span className="text-[11px] font-semibold text-sky-300">+{boostPct}%</span>
                                    )}
                                    {s.evaluated.staleZeroProjActiveForm && (
                                      <span className="rounded border border-amber-400/40 bg-amber-500/15 px-1 text-[11px] font-semibold text-amber-200">
                                        RW 0 · Active L5?
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    Proj {s.slotScore.toFixed(1)} • L10 {s.evaluated.card.l10?.toFixed(1) ?? "-"} • L5{" "}
                                    {s.evaluated.card.l5?.toFixed(1) ?? "-"}
                                    {typeof avgMin === "number" && avgMin > 0 ? ` • ${Math.round(avgMin)}m` : ""}
                                    {s.evaluated.injuryStatus !== "ACTIVE" ? ` • ${s.evaluated.injuryStatus}` : ""}
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => toggleSetLock(slug)}
                                    title={locked ? "Unlock card" : "Lock (must-start)"}
                                    aria-pressed={locked}
                                    className={`cursor-pointer rounded-md border p-1 ${
                                      locked
                                        ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                                        : "border-white/10 bg-white/5 text-slate-400 hover:text-amber-200"
                                    }`}
                                  >
                                    <Lock className="h-2.5 w-2.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => toggleSetExclude(slug)}
                                    title="Exclude card"
                                    className="cursor-pointer rounded-md border border-white/10 bg-white/5 p-1 text-slate-400 hover:border-rose-400/50 hover:text-rose-300"
                                  >
                                    <X className="h-2.5 w-2.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </details>
                      {gallery && (() => {
                        const chosenSlugs = team.slots.map((s) => s.evaluated.card.slug);
                        const lowestChosen = Math.min(...team.slots.map((s) => s.slotScore));
                        const teamCounts: Record<string, number> = {};
                        for (const s of team.slots) {
                          if (s.evaluated.card.teamSlug) {
                            teamCounts[s.evaluated.card.teamSlug] =
                              (teamCounts[s.evaluated.card.teamSlug] ?? 0) + 1;
                          }
                        }
                        const omitted = explainOmittedLineupCards(commonPool, chosenSlugs, {
                          rarityFilter: "common",
                          format: "champion_16",
                          gamesPerTeam:
                            dailyPool && dailyPool.window.teamSlugs.length > 0
                              ? Object.fromEntries(dailyPool.window.teamSlugs.map((t) => [t, 1]))
                              : gallery.gamesPerTeam,
                          injuriesByName: gallery.injuriesByName,
                          excludeOut,
                          excludeQuestionable: setSkipGtd,
                          excludedCardSlugs: setExcludedSlugs,
                          chosenTeamCounts: teamCounts,
                          remainingStarHeadroom: Math.max(0, 16 - team.capUsed),
                          lowestChosenScore: Number.isFinite(lowestChosen) ? lowestChosen : undefined,
                          maxItems: 6,
                        });
                        if (omitted.length === 0) return null;
                        return (
                          <details className="mt-1.5 rounded-lg border border-white/6 bg-card/70 text-[11px]">
                            <summary className="cursor-pointer px-2 py-1 font-semibold text-slate-300 hover:text-white">
                              Why weren&apos;t other players picked? ({omitted.length})
                            </summary>
                            <div className="space-y-1 border-t border-white/6 px-2 py-1">
                              {omitted.map((o) => (
                                <div key={o.playerSlug} className="flex items-center justify-between gap-2">
                                  <span className="truncate font-medium text-slate-200">
                                    {o.playerName}{" "}
                                    <span className="text-[11px] text-amber-300">{o.starCost}★</span>
                                  </span>
                                  <span className="shrink-0 text-[11px] text-slate-400">{o.reason}</span>
                                </div>
                              ))}
                            </div>
                          </details>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          </div>

          {/* Daily Play: Set Daily Picker (best / safe / risk picks, owned vs not owned) */}
          <div
            role="tabpanel"
            aria-label="Daily Play"
            hidden={setSubTab !== "daily"}
            className={setSubTab === "daily" ? "jam-panel-enter space-y-3" : "hidden"}
          >
              <AdventCard mode="set" status={adventStatus} />
              <div id="sec-set-daily"><DailyPlayHub gallery={gallery} pool={dailyPool} poolLoading={dailyPoolLoading} poolFailed={dailyPoolFailed} onRefreshPool={() => void loadDailyPool(true)} missions={["set_daily"]} /></div>

              {/* Set Quests & Arcade Guide */}
              <details id="sec-set-guide" className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-card">
            <summary className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-[11px] hover:bg-white/[0.03]">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
                <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-set-400" />
                <Sparkles className="h-3.5 w-3.5 text-set-400" />
                Set Daily Quests, Solo &amp; Squad Rules Guide
              </span>
              <span className="text-[11px] text-slate-400">Common 16★</span>
            </summary>
            <div className="space-y-1.5 border-t border-white/8 bg-inset p-3 text-[11px] text-slate-300">
              <div>
                <strong className="text-emerald-300">1. Daily Reset (07:00 UTC):</strong>{" "}
                Claim Free Daily Pack, play Daily Picker, and submit Solo/Squad teams on today&apos;s NBA slate before tip-off.
              </div>
              <div>
                <strong className="text-amber-300">2. Daily Picker:</strong>{" "}
                Must score{" "}
                <strong className="text-slate-100">
                  both ≥ L10 + 7 pts AND ≥ 20 fantasy pts
                </strong>
                . Ideal picks are healthy starters with a dipped L10 (12-18) projecting 24+.
              </div>
              <div>
                <strong className="text-set-300">3. Solo Mode (16★ Cap, up to 4 teams):</strong>{" "}
                5 Common cards under 16★ (no Captain/MVP, the card edition bonus counts). A stage completes immediately once your team reaches the step target (150-290).
              </div>
              <div>
                <strong className="text-sky-300">4. Squad Mode (16★ Cap, 1 team/manager):</strong>{" "}
                Each manager submits 1 Common 5-card team (16★ cap); your Squad&apos;s top 3 manager scores count toward each Squad checkpoint (450-800 pts).
              </div>
            </div>
          </details>
          </div>
        </div>
      )}

      {/* PRO MODE: Format & Projection Reference Controls (Suggested -> Custom Builder) */}
      {arenaMode === "pro" && (
        <>
          <div
            role="tabpanel"
            aria-label="Custom Builder"
            hidden={!showSuggested || suggestedMode !== "custom"}
            className={
              showSuggested && suggestedMode === "custom"
                ? "jam-panel-enter space-y-3"
                : "hidden"
            }
          >
          <div id="sec-builder" className="space-y-2 rounded-2xl border border-white/8 bg-card p-3">
        <div className="grid grid-cols-3 gap-1 sm:grid-cols-5">
          {FORMAT_OPTIONS.map((opt) => {
            const active = format === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFormat(opt.id)}
                aria-pressed={active}
                className={`cursor-pointer rounded-xl border px-1.5 py-1.5 text-center transition ${
                  active
                    ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                    : "border-white/8 bg-inset text-slate-400 hover:text-slate-200"
                }`}
              >
                <div className="text-[11px] font-semibold leading-tight">
                  {opt.label}
                </div>
                <div className="text-[11px] opacity-80">{opt.sub}</div>
              </button>
            );
          })}
        </div>

        {/* Arena Sub-Room Age Eligibility Filter */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-white/8 bg-inset px-2 py-1 text-[11px]">
          <span className="font-medium text-slate-400">Arena Sub-Room:</span>
          <div className="flex items-center gap-1">
            {(
              [
                { id: "all", label: "All Ages" },
                { id: "u23", label: "U23 (<=23)" },
                { id: "veterans", label: "Veterans (30+)" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAgeFilter(opt.id)}
                aria-pressed={ageFilter === opt.id}
                className={`cursor-pointer rounded-md px-2 py-0.5 font-semibold transition ${
                  ageFilter === opt.id
                    ? "bg-sky-500/20 text-sky-100"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-12 gap-1.5 text-xs">
          <div className="col-span-8">
            <select
              value={projectionSource}
              onChange={(e) =>
                onUpdateProjectionSource(e.target.value as ProjectionSource)
              }
              className="w-full rounded-xl border border-white/10 bg-inset px-2.5 py-1.5 text-[11px] font-medium text-slate-100 focus:border-sky-400"
              aria-label="Projection source"
            >
              {SOURCE_OPTIONS.map((src) => (
                <option key={src.id} value={src.id}>
                  Ref: {src.label}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-4">
            <select
              value={rarityScope}
              onChange={(e) => {
                const next = e.target.value as Rarity | "ALL";
                setRarityScope(next);
                if (next === "ALL") {
                  setRarityEligibilityMode("all_pro");
                } else if (rarityEligibilityMode === "all_pro") {
                  setRarityEligibilityMode("lobby_rules");
                }
              }}
              className="w-full rounded-xl border border-white/10 bg-inset px-2 py-1.5 text-[11px] font-medium text-slate-100 focus:border-sky-400"
              aria-label="Gallery rarity scope"
            >
              <option value="ALL">All Rarities</option>
              <option value="limited">Limited</option>
              <option value="rare">Rare</option>
              <option value="super_rare">Super Rare</option>
              <option value="unique">Unique</option>
            </select>
          </div>
        </div>

        {/* Rarity Eligibility Mode: Sorare Lobby Rules vs Exclusive Only vs All Pro Mix */}
        {(() => {
          const ownedUniqueCount =
            gallery?.cards.filter((c) => !c.sealed && c.rarity === "unique").length ?? 0;
          return (
            <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-white/8 bg-inset px-2 py-1 text-[11px]">
              <div className="flex items-center gap-0.5 rounded-lg border border-white/8 bg-card p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    if (rarityScope === "ALL") setRarityScope(activeRarity);
                    setRarityEligibilityMode("lobby_rules");
                  }}
                  title="Use Sorare's live lobby rarity rules (e.g. Super Rare allows Unique cards; Limited/Rare/Unique stay 5/5 exclusive)"
                  aria-pressed={rarityEligibilityMode === "lobby_rules"}
                  className={`rounded px-1.5 py-0.5 font-semibold transition ${
                    rarityEligibilityMode === "lobby_rules"
                      ? "bg-sky-500/20 text-sky-100"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Lobby Rules ({lobbyRarityRule.shortBadge})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (rarityScope === "ALL") setRarityScope(activeRarity);
                    setRarityEligibilityMode("exclusive");
                  }}
                  title="Strictly use cards matching only the selected rarity"
                  aria-pressed={rarityEligibilityMode === "exclusive"}
                  className={`rounded px-1.5 py-0.5 font-semibold transition ${
                    rarityEligibilityMode === "exclusive"
                      ? "bg-sky-500/20 text-sky-100"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Exclusive Only
                </button>
                <button
                  type="button"
                  onClick={() => setRarityEligibilityMode("all_pro")}
                  title="Sandbox planning across all owned Pro rarities combined"
                  aria-pressed={rarityEligibilityMode === "all_pro"}
                  className={`rounded px-1.5 py-0.5 font-semibold transition ${
                    rarityEligibilityMode === "all_pro"
                      ? "bg-sky-500/20 text-sky-100"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  All Pro Mix
                </button>
              </div>
              <span className="truncate text-[11px] text-slate-400">
                {rarityEligibilityMode === "all_pro" || rarityScope === "ALL"
                  ? "Sandbox mix: all Pro rarities combined"
                  : rarityEligibilityMode === "exclusive"
                    ? `${RARITY_META[effectiveLobbyRarity].label} exclusive: 5/5 ${RARITY_META[effectiveLobbyRarity].shortLabel} only`
                    : `${lobbyRarityRule.summaryLabel}${effectiveLobbyRarity === "super_rare" && ownedUniqueCount > 0 ? ` • +${ownedUniqueCount} Unique owned` : ""}`}
              </span>
            </div>
          );
        })()}

        <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/8 bg-inset p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setSeasonRule("4_in_1_classic")}
            aria-pressed={seasonRule === "4_in_1_classic"}
            className={`rounded-lg px-2 py-1 font-semibold transition ${
              seasonRule === "4_in_1_classic"
                ? "bg-sky-500/20 text-sky-100"
                : "text-slate-400 hover:text-slate-200"
            }`}
            title="Allows 1 Out-of-Season Classic card alongside 4 In-Season (26-27) cards"
          >
            4 In-S + 1 Classic
          </button>
          <button
            type="button"
            onClick={() => setSeasonRule("5_in_season")}
            aria-pressed={seasonRule === "5_in_season"}
            className={`rounded-lg px-2 py-1 font-semibold transition ${
              seasonRule === "5_in_season"
                ? "bg-sky-500/20 text-sky-100"
                : "text-slate-400 hover:text-slate-200"
            }`}
            title={`Strictly 5/5 current ${activeSeasonLabel()} In-Season cards`}
          >
            5/5 In-Season
          </button>
          <button
            type="button"
            onClick={() => setSeasonRule("any_season")}
            aria-pressed={seasonRule === "any_season"}
            className={`rounded-lg px-2 py-1 font-semibold transition ${
              seasonRule === "any_season"
                ? "bg-sky-500/20 text-sky-100"
                : "text-slate-400 hover:text-slate-200"
            }`}
            title="No In-Season minimum (unlimited Classic prior-season cards)"
          >
            Any Season
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setExcludeOut((v) => !v)}
              aria-pressed={excludeOut}
              className={`rounded-lg border px-2 py-0.5 transition ${
                excludeOut
                  ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                  : "border-white/8 bg-inset text-slate-400"
              }`}
            >
              Hide OUT
            </button>
            <button
              type="button"
              onClick={() => setExcludeQuestionable((v) => !v)}
              aria-pressed={excludeQuestionable}
              className={`rounded-lg border px-2 py-0.5 transition ${
                excludeQuestionable
                  ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                  : "border-white/8 bg-inset text-slate-400"
              }`}
            >
              Hide GTD
            </button>
            <button
              type="button"
              onClick={() => setDisjointLineups((v) => !v)}
              aria-pressed={disjointLineups}
              className={`rounded-lg border px-2 py-0.5 transition ${
                disjointLineups
                  ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                  : "border-white/8 bg-inset text-slate-400"
              }`}
              title="Prevent reusing the same card across Lineup #1, #2, #3"
            >
              Unique Picks
            </button>
            {submittedCardsCount > 0 && (
              <button
                type="button"
                onClick={() => setExcludeSubmittedCards((v) => !v)}
                aria-pressed={excludeSubmittedCards}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 transition ${
                  excludeSubmittedCards
                    ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                    : "border-white/8 bg-inset text-slate-400"
                }`}
                title="Leave out cards you already entered for the open Game Week"
              >
                <Lock className="h-2.5 w-2.5" />
                Skip Locked ({submittedCardsCount})
              </button>
            )}
            {lockedCardSlugs.length > 0 && (
              <button
                type="button"
                onClick={() => setLockedCardSlugs([])}
                className="jam-btn-secondary inline-flex items-center gap-1 rounded-lg px-2 py-0.5"
                title="Clear all manually locked (must-start) cards"
              >
                <Lock className="h-2.5 w-2.5" />
                Reset ({lockedCardSlugs.length} locked)
              </button>
            )}
            {excludedCardSlugs.length > 0 && (
              <button
                type="button"
                onClick={() => setExcludedCardSlugs([])}
                className="rounded-lg border border-rose-400/35 bg-rose-500/10 px-2 py-0.5 text-rose-200 hover:bg-rose-500/20"
              >
                Reset ({excludedCardSlugs.length} skipped)
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowCustomEditor((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-inset px-2 py-0.5 text-[11px] text-slate-300 hover:border-amber-400/40"
          >
            <FileSpreadsheet className="h-3 w-3 text-amber-400" />
            Import CSV
          </button>
        </div>

        {showCustomEditor && (
          <div className="rounded-xl border border-white/10 bg-inset p-2.5 text-xs">
            <div className="mb-1 text-[11px] text-slate-400">
              Paste external projections (<code>Player Name, Score</code> per
              line from RotoWire / Hashtag Basketball / SorareNBAJet):
            </div>
            <textarea
              rows={4}
              value={customDraft}
              aria-label="Custom external player projections CSV"
              onChange={(e) => setCustomDraft(e.target.value)}
              placeholder={"Victor Wembanyama, 64.5\nLuka Doncic, 68.0"}
              className="w-full rounded-lg border border-white/10 bg-raised p-2 font-mono text-[11px] text-slate-100 placeholder-slate-400 focus:border-sky-400"
            />
            <div className="mt-1.5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCustomEditor(false)}
                className="text-[11px] text-slate-400 hover:text-slate-200"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  onSaveCustomProjections(customDraft);
                  onUpdateProjectionSource("custom_csv");
                  setShowCustomEditor(false);
                }}
                className="jam-btn-primary rounded-lg px-2.5 py-1 text-[11px] font-semibold"
              >
                Apply External Projections
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={isRebuildingPro}
          onClick={() => {
            setIsRebuildingPro(true);
            window.setTimeout(() => {
              setBuildSeed((s) => s + 1);
              const fmtName =
                FORMAT_OPTIONS.find((f) => f.id === format)?.label ?? format;
              const count = built?.lineups.length ?? 0;
              setRebuildNotice(
                count > 0
                  ? `Rebuilt top ${count} ${fmtName} lineup${count > 1 ? "s" : ""} below`
                  : `Checked ${fmtName} pool - adjust filters above`,
              );
              setIsRebuildingPro(false);
              lineupsResultRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "nearest",
              });
              window.setTimeout(() => setRebuildNotice(null), 2600);
            }, 140);
          }}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl jam-btn-primary py-2 text-xs font-semibold text-slate-950 shadow-sm transition active:scale-[0.99] disabled:opacity-70"
        >
          {isRebuildingPro ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Wand2 className="h-3.5 w-3.5" />
          )}
          {isRebuildingPro ? "Rebuilding..." : "Auto-Build Best Pro Lineups"}
        </button>
        {rebuildNotice && (
          <div className="rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-center text-[11px] font-semibold text-emerald-200">
            {rebuildNotice}
          </div>
        )}
      </div>

      {/* 2-Player Head-to-Head Compare Matrix */}
      <HeadToHeadCompareBox
        cards={compareCards}
        currency={currency}
        scheduleByTeam={gallery?.scheduleByTeam}
        gamesPerTeam={gallery?.gamesPerTeam}
        onRemove={(slug) =>
          setCompareSlugs((prev) => prev.filter((s) => s !== slug))
        }
        onClear={() => setCompareSlugs([])}
      />

      {/* Suggested Top Pro Lineups */}
      <div
        ref={lineupsResultRef}
        className={`space-y-3 transition-opacity ${isSyncing || isRebuildingPro ? "opacity-75" : ""}`}
      >
      {built && built.lineups.length > 0 && (
        <div className="px-1 text-[11px] text-slate-400">
          <div className="flex flex-wrap items-center gap-1">
            <span>
              Showing {shownLineups.length} / {entryLimit} lineups (up to {entryLimit} entries for this
              competition) •
            </span>
            {(
              [
                { id: "proj", label: "Max projection", hint: "Highest projected total" },
                { id: "floor", label: "Safe floor", hint: "Best 10th-percentile score: least likely to bust" },
                { id: "ceiling", label: "High ceiling", hint: "Best 90th-percentile score: for podium chasing" },
              ] as const
            ).map((o) => (
              <button
                key={o.id}
                type="button"
                title={o.hint}
                onClick={() => setLineupStrategy(o.id)}
                aria-pressed={lineupStrategy === o.id}
                className={`rounded-lg border px-1.5 py-0.5 text-[11px] font-semibold ${
                  lineupStrategy === o.id
                    ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                    : "border-white/10 text-slate-400 hover:text-slate-200"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {arenaMode === "pro" && gallery && (
        <details
          className="rounded-xl border border-white/8 bg-card px-3 py-2 text-[11px]"
          onToggle={(e) => setFocusOpen((e.currentTarget as HTMLDetailsElement).open)}
        >
          <summary className="cursor-pointer font-semibold text-slate-200">
            Focus strength grade ({FORMAT_OPTIONS.find((f) => f.id === format)?.label ?? format})
          </summary>
          {focusAnalysis && (
            <div className="mt-1.5 space-y-1 text-[11px] text-slate-300">
              <div className="flex items-center gap-2">
                <span className="rounded-md border border-sky-400/40 bg-sky-500/15 px-1.5 py-0.5 text-sm font-bold text-sky-100">
                  {focusAnalysis.grade}
                </span>
                <span>
                  Best {focusAnalysis.bestOwnedScore.toFixed(0)} vs cut {focusAnalysis.cutScore.toFixed(0)}
                </span>
              </div>
              <p>{focusAnalysis.summary}</p>
              {[...focusAnalysis.missingPositions, ...focusAnalysis.weakPositions].slice(0, 3).map((n) => (
                <div key={`${n.position}-${n.reason}`} className="text-amber-200">
                  {n.label}: {n.reason}
                </div>
              ))}
              {focusAnalysis.topReplacements.slice(0, 3).map((r) => (
                <div key={r.cardSlug} className="flex justify-between gap-2">
                  <span className="truncate">
                    {r.outPlayer ? `${r.outPlayer} → ` : ""}
                    {r.inPlayer} (+{r.gainPts.toFixed(1)})
                  </span>
                  <button
                    type="button"
                    onClick={() => void openInActiveTab(r.marketUrl)}
                    className="shrink-0 rounded border border-sky-400/40 px-1 text-sky-200"
                  >
                    Market
                  </button>
                </div>
              ))}
            </div>
          )}
        </details>
      )}
      {built && built.lineups.length === 0 ? (
        <div className="rounded-xl border border-white/8 bg-card p-4 text-center text-xs text-slate-400">
          {lockedCardSlugs.length > 0 ? (
            <div className="space-y-2">
              <div>
                No valid 5-card lineup can fit your {lockedCardSlugs.length} locked must-start card
                {lockedCardSlugs.length > 1 ? "s" : ""} under the current star, team, or season rules.
              </div>
              <button
                type="button"
                onClick={() => setLockedCardSlugs([])}
                className="jam-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
              >
                <Lock className="h-3 w-3" />
                Clear {lockedCardSlugs.length} locked card{lockedCardSlugs.length > 1 ? "s" : ""}
              </button>
            </div>
          ) : (
            <>
              Not enough eligible cards ({built.evaluatedPool.length} available) to
              form a 5-card lineup under current filters. Try{" "}
              {seasonRule !== "any_season" && (
                <>
                  <strong>Any Season</strong>,{" "}
                </>
              )}
              <strong>All Rarities</strong> or <strong>Uncapped</strong>.
            </>
          )}
        </div>
      ) : (
        shownLineups.map((lineup, shownIdx) => {
          const fmtLabel =
            FORMAT_OPTIONS.find((f) => f.id === lineup.format)?.label ??
            lineup.format;
          const names = lineup.slots.map((s) => s.evaluated.card.playerName);

          return (
            <div
              key={lineup.rank}
              className="rounded-2xl border border-white/8 bg-card p-3"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-md bg-amber-400/20 px-1.5 py-0.5 text-[11px] font-bold text-amber-300">
                      #{shownIdx + 1}
                    </span>
                    <span className="text-sm font-bold text-slate-100">
                      {lineup.totalScore.toFixed(1)}{" "}
                      <span className="text-[11px] font-normal text-slate-400">
                        proj pts
                        {lineup.stdDev
                          ? ` • ${(lineup.totalScore - 1.2816 * lineup.stdDev).toFixed(0)}-${(lineup.totalScore + 1.2816 * lineup.stdDev).toFixed(0)}`
                          : ""}
                      </span>
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    {lineup.format === "daily_120_mvp"
                      ? `Cap: ${lineup.capUsed}/120 + MVP`
                      : lineup.capLimit
                        ? `${lineup.capUsed}/${lineup.capLimit}★`
                        : `${lineup.totalStars}★ total`}{" "}
                    • {lineup.inSeasonCount}/5 In-Season
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(names.join(", "));
                      setCopiedRank(lineup.rank);
                      window.setTimeout(() => setCopiedRank(null), 1500);
                    }}
                    className="rounded-lg border border-white/10 bg-inset p-1.5 text-slate-300 hover:border-amber-400/40"
                    title="Copy 5 players"
                    aria-label="Copy 5 players"
                  >
                    {copiedRank === lineup.rank ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const shareKey = `pro-${lineup.rank}`;
                      const p10 =
                        typeof lineup.stdDev === "number" && lineup.stdDev > 0
                          ? Math.max(0, lineup.totalScore - 1.2816 * lineup.stdDev)
                          : null;
                      const p90 =
                        typeof lineup.stdDev === "number" && lineup.stdDev > 0
                          ? lineup.totalScore + 1.2816 * lineup.stdDev
                          : null;
                      const capLabel =
                        lineup.format === "daily_120_mvp"
                          ? `${lineup.capUsed}/120 + MVP`
                          : lineup.capLimit
                            ? `${lineup.capUsed}/${lineup.capLimit}★`
                            : `${lineup.totalStars}★ total`;
                      void handleShareLineupCard(shareKey, {
                        title: fmtLabel,
                        subtitle: `${lineup.inSeasonCount}/5 In-Season`,
                        username: gallery?.username ?? null,
                        rarity: effectiveLobbyRarity,
                        projectedTotal: lineup.totalScore,
                        rangeLabel:
                          p10 !== null && p90 !== null
                            ? `Floor ${p10.toFixed(0)} - Ceiling ${p90.toFixed(0)} pts`
                            : null,
                        capLabel,
                        slots: lineup.slots.map((s) => ({
                          playerName: s.evaluated.card.playerName,
                          teamSlug: s.evaluated.card.teamSlug,
                          rarity: s.evaluated.card.rarity,
                          pictureUrl: s.evaluated.card.pictureUrl,
                          starCost: s.evaluated.card.starCost,
                          projectedPts: s.slotScore,
                          boostPct:
                            s.evaluated.card.powerMultiplier > 1.005
                              ? Math.round((s.evaluated.card.powerMultiplier - 1) * 100)
                              : null,
                          badge: s.isCaptainOrMvp
                            ? lineup.format === "daily_120_mvp"
                              ? "MVP"
                              : "C"
                            : null,
                        })),
                        stats: [
                          { label: lineup.odds.paidLabel ?? "Reward", value: `${lineup.odds.essencePct}%`, tone: "emerald" },
                          { label: lineup.odds.tierLabel ?? "Tier 1", value: `${lineup.odds.tier1Pct}%`, tone: "sky" },
                          {
                            label:
                              lineup.odds.estRank && lineup.odds.totalEntries
                                ? `Est. Rank (Top ${lineup.odds.topPercentilePct}%)`
                                : "Podium",
                            value:
                              lineup.odds.estRank && lineup.odds.totalEntries
                                ? `#${lineup.odds.estRank.toLocaleString()}`
                                : `${lineup.odds.podiumPct}%`,
                            tone: "amber",
                          },
                        ],
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-inset px-1.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-sky-400/45 hover:text-sky-200"
                    title="Copy or save a shareable 16:9 PNG lineup card"
                    aria-label="Share lineup card PNG"
                  >
                    {sharedCardState?.key === `pro-${lineup.rank}` ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" />
                        <span className="text-emerald-300">{sharedCardState.label}</span>
                      </>
                    ) : (
                      <>
                        <ImageDown className="h-3 w-3 text-sky-300" />
                        <span>Card</span>
                      </>
                    )}
                  </button>
                  {onSaveRoster && (
                    <button
                      type="button"
                      onClick={() => {
                        onSaveRoster({
                          id: `roster-${Date.now()}-${lineup.rank}`,
                          name: `${fmtLabel} #${lineup.rank}`,
                          formatLabel: fmtLabel,
                          cardSlugs: lineup.slots.map((s) => s.evaluated.card.slug),
                          playerNames: names,
                          projectedTotal: Math.round(lineup.totalScore * 10) / 10,
                          createdAtMs: Date.now(),
                        });
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-inset px-1.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-amber-400/45 hover:text-amber-200"
                      title="Save this 5-card lineup as a reusable roster preset"
                      aria-label={`Save roster preset ${fmtLabel} #${lineup.rank}`}
                    >
                      <Bookmark className="h-3 w-3 text-amber-300" />
                      <span>Save</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void applyLineupHighlight(
                        names,
                        fmtLabel,
                        lineup.totalScore,
                        lineup.slots.map((s) => ({
                          slotLabel: s.slotLabel,
                          cardSlug: s.evaluated.card.slug,
                          playerName: s.evaluated.card.playerName,
                          rarity: s.evaluated.card.rarity,
                          seasonYear: s.evaluated.card.seasonYear,
                          isCaptain: s.isCaptainOrMvp,
                          pictureUrl: s.evaluated.card.pictureUrl,
                          starCost: s.evaluated.card.starCost,
                          projectedPts: s.slotScore,
                          teamSlug: s.evaluated.card.teamSlug,
                          cardEdition: s.evaluated.card.cardEditionName ?? null,
                          powerMultiplier: s.evaluated.card.powerMultiplier ?? null,
                          skin: s.evaluated.card.skinEdition?.skin ?? null,
                          variantName: s.evaluated.card.skinEdition?.variantName ?? null,
                        })),
                      )
                    }
                    className="jam-btn-secondary inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold"
                    title="Launch Assisted / Semi-Auto Lineup Helper on sorare.com"
                  >
                    <Send className="h-3 w-3" />
                    Apply
                  </button>
                  <GoButton url={proGoUrl} title="Open the Sorare lineup page" />
                </div>
              </div>

              {/* Visual 5-Card Artwork Preview Strip + p10-mean-p90 Range Bar */}
              <div className="mb-2.5 space-y-2">
                <LineupCardStrip
                  starDisplayMode={starDisplayMode}
                  cards={lineup.slots.map((slot) => ({
                    key: slot.evaluated.card.slug,
                    playerName: slot.evaluated.card.playerName,
                    teamSlug: slot.evaluated.card.teamSlug,
                    rarity: slot.evaluated.card.rarity,
                    pictureUrl: slot.evaluated.card.pictureUrl,
                    starCost: slot.evaluated.card.starCost,
                    projectedPts: slot.slotScore,
                    l10: slot.evaluated.card.l10,
                    l5: slot.evaluated.card.l5,
                    gamesInSlate: slot.evaluated.gamesInSlate,
                    powerMultiplier: slot.evaluated.card.powerMultiplier,
                    badge: slot.isCaptainOrMvp ? (lineup.format === "daily_120_mvp" ? "MVP" : "C") : null,
                    isCaptain: slot.isCaptainOrMvp,
                  }))}
                />
                {typeof lineup.stdDev === "number" && lineup.stdDev > 0 && (
                  <LineupRangeBar
                    p10={Math.max(0, lineup.totalScore - 1.2816 * lineup.stdDev)}
                    mean={lineup.totalScore}
                    p90={lineup.totalScore + 1.2816 * lineup.stdDev}
                    cutLine={lineup.odds.essenceTarget}
                    label={`Lineup #${shownIdx + 1}`}
                  />
                )}
              </div>

              {/* Estimated Win Odds Strip + 2,000-Sample Peak-Game Monte Carlo (Display-Only Reference) */}
              {(() => {
                const mc = simulateLineupMonteCarlo(
                  lineup.slots.map((s) => {
                    const ev = s.evaluated;
                    const mult = Math.max(1, ev.card.powerMultiplier || 1);
                    const games = Math.max(0, ev.gamesInSlate ?? 1);
                    // Undo injuryFactor applied inside evaluateCardForLineup so playProbability doesn't double-discount GTD/Doubtful.
                    const appliedInjFactor =
                      projectionSource === "pjampjam_ref" ||
                      projectionSource === "blended_smart" ||
                      projectionSource === "custom_csv"
                        ? injuryFactor(ev.injuryStatus) || 1
                        : 1;
                    const healthyPeakBeforePower =
                      appliedInjFactor > 0 ? Math.max(0, s.slotScore / mult / appliedInjFactor) : 0;
                    const singleMean = calibrateSingleGameMeanForPeakMc(
                      healthyPeakBeforePower,
                      games,
                      ev.singleGameCv ?? ev.cv,
                    );
                    const playProb = injuryFactor(ev.injuryStatus);
                    return {
                      slug: ev.card.slug,
                      teamSlug: ev.card.teamSlug,
                      singleGameMean: singleMean,
                      cv: ev.singleGameCv ?? ev.cv,
                      gamesInWindow: games,
                      multiplier: mult,
                      playProbability: playProb,
                    };
                  }),
                  {
                    rewardCutoff: lineup.odds.essenceTarget,
                    cashCutoff: lineup.odds.tier1Target,
                    topTenCutoff: lineup.odds.podiumTarget,
                  },
                );
                return (
                  <>
                    <div className="mb-1.5 grid grid-cols-3 gap-1.5 text-center text-[11px]">
                      <div className="rounded-lg border border-white/6 bg-inset px-1 py-1">
                        <div className="truncate text-slate-400">
                          {lineup.odds.paidLabel ?? "Essence"} (≥{lineup.odds.essenceTarget})
                        </div>
                        <div className="font-semibold text-emerald-300">
                          {lineup.odds.essencePct}%
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/6 bg-inset px-1 py-1">
                        <div className="truncate text-slate-400">
                          {lineup.odds.tierLabel ?? "Tier 1"} (≥{lineup.odds.tier1Target})
                        </div>
                        <div className="font-semibold text-sky-300">
                          {lineup.odds.tier1Pct}%
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/6 bg-inset px-1 py-1">
                        <div className="truncate text-slate-400">
                          {lineup.odds.estRank && lineup.odds.totalEntries
                            ? `Est. Rank (${lineup.odds.benchmarkFixture ?? "Last GW"})`
                            : `Podium (≥${lineup.odds.podiumTarget})`}
                        </div>
                        <div className="font-semibold text-amber-300">
                          {lineup.odds.estRank && lineup.odds.totalEntries
                            ? `#${lineup.odds.estRank.toLocaleString()}/${lineup.odds.totalEntries.toLocaleString()} (Top ${lineup.odds.topPercentilePct}%)`
                            : `${lineup.odds.podiumPct}%`}
                        </div>
                      </div>
                    </div>
                    <div
                      className="mb-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded-lg border border-indigo-400/20 bg-indigo-500/8 px-2 py-1 text-[11px] text-slate-300"
                      title="Reference only (does not alter lineup ranking): 2,000-sample Peak-Game Monte Carlo simulating best-of-N NBA games with log-normal upside skew and teammate correlation"
                    >
                      <span className="font-semibold text-indigo-200">
                        MC 2k Ref
                      </span>
                      <span>
                        p10 <strong className="text-slate-200">{mc.p10Floor.toFixed(0)}</strong> • med{" "}
                        <strong className="text-white">{mc.p50Median.toFixed(0)}</strong> • p90{" "}
                        <strong className="text-sky-200">{mc.p90Ceiling.toFixed(0)}</strong> • p95{" "}
                        <strong className="text-amber-200">{mc.p95Moonshot.toFixed(0)}</strong>
                      </span>
                      <span>
                        {mc.rewardOddsPct !== null ? (
                          <>
                            Rew <strong className="text-emerald-300">{mc.rewardOddsPct.toFixed(0)}%</strong>
                          </>
                        ) : null}
                        {mc.cashOddsPct !== null ? (
                          <>
                            {" "}• Cash/T1 <strong className="text-sky-300">{mc.cashOddsPct.toFixed(0)}%</strong>
                          </>
                        ) : null}
                      </span>
                    </div>
                  </>
                );
              })()}

              {/* Color-Coded 5-Slot Roster with Sorare Portraits */}
              <div className="space-y-1">
                {lineup.slots.map((slot) => {
                  const ev = slot.evaluated;
                  const c = ev.card;
                  const inj = injuryBadge(ev.injuryStatus);
                  const boostPct = Math.round((c.powerMultiplier - 1) * 100);
                  const capDeltaPts =
                    slot.isCaptainOrMvp
                      ? Math.round(slot.slotScore - ev.effectiveScore)
                      : 0;
                  const usageBoost =
                    c.teamSlug &&
                    ev.injuryStatus === "ACTIVE" &&
                    ev.upsideTags.some((t) => t.startsWith("Usage +"))
                      ? teamOutBoostMap[c.teamSlug]
                      : undefined;
                  const posLabel =
                    c.positions.map((p) => NBA_POSITION_LABELS[p]).join("/") ||
                    "--";
                  const formDelta =
                    c.l5 !== null && c.l10 !== null
                      ? Math.round((c.l5 - c.l10) * 10) / 10
                      : null;
                  const isOnFire = formDelta !== null && formDelta >= 3.5;
                  const isCold = formDelta !== null && formDelta <= -3.5;
                  const posKey = primaryPosKey(c.positions);
                  const posDvp =
                    c.teamSlug
                      ? gallery?.scheduleByTeam?.[c.teamSlug]?.dvpByPos?.[posKey] ??
                        gallery?.scheduleByTeam?.[c.teamSlug]?.difficultyTag
                      : undefined;
                  const isSlotOpen = expandedSlotSlug === `${lineup.rank}:${c.slug}`;
                  const isLockedCard = lockedCardSlugs.includes(c.slug);
                  const avgMinutes = dailyPool?.statsByName?.[normalizePlayerName(c.playerName)]?.avgMinutes;

                  return (
                    <PlayerCardRow
                      key={c.slug}
                      playerName={c.playerName}
                      teamSlug={c.teamSlug}
                      teamName={c.teamName}
                      rarity={c.rarity}
                      pictureUrl={c.pictureUrl}
                      leftBadge={
                        <span
                          className={`inline-flex w-9 items-center justify-center gap-0.5 rounded-md border py-0.5 text-[11px] font-bold ${slotBadgeClass(slot.slotLabel)}`}
                        >
                          {slot.isCaptainOrMvp && (
                            <Crown className="h-2.5 w-2.5" />
                          )}
                          {slot.slotLabel}
                        </span>
                      }
                      statusBadge={
                        <div className="flex flex-wrap items-center gap-1">
                          {(effectiveRarityFilter === "ALL" || c.rarity !== effectiveLobbyRarity) &&
                            c.rarity !== "common" && (
                              <span
                                className={`shrink-0 rounded border px-1 text-[11px] font-bold uppercase ${
                                  c.rarity === "unique"
                                    ? "border-violet-400/45 bg-violet-500/20 text-violet-200"
                                    : c.rarity === "super_rare"
                                      ? "border-sky-400/45 bg-sky-500/20 text-sky-200"
                                      : c.rarity === "rare"
                                        ? "border-rose-400/45 bg-rose-500/20 text-rose-200"
                                        : "border-amber-400/45 bg-amber-500/20 text-amber-200"
                                }`}
                                title={`Cross-rarity card: ${RARITY_META[c.rarity].label}`}
                              >
                                {RARITY_META[c.rarity].shortLabel}
                              </span>
                            )}
                          {isLockedCard && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-sky-400/45 bg-sky-500/20 px-1 text-[11px] font-semibold text-sky-200">
                              <Lock className="h-2 w-2" />
                              Locked
                            </span>
                          )}
                          {typeof avgMinutes === "number" && avgMinutes > 0 && (
                            <span
                              className={
                                avgMinutes < 20
                                  ? "shrink-0 rounded border border-amber-400/35 bg-amber-500/15 px-1 text-[11px] font-semibold text-amber-200"
                                  : "shrink-0 rounded border border-white/10 bg-white/5 px-1 text-[11px] font-medium text-slate-300"
                              }
                              title={
                                avgMinutes < 20
                                  ? `Bench role (${Math.round(avgMinutes)} min/game)`
                                  : `Season average ${Math.round(avgMinutes)} min/game`
                              }
                            >
                              {avgMinutes < 20 ? "Bench (<20m)" : `${Math.round(avgMinutes)}m`}
                            </span>
                          )}
                          {inj && (
                            <span
                              className={`shrink-0 rounded border px-1 text-[11px] font-semibold ${inj.cls}`}
                            >
                              {inj.label}
                            </span>
                          )}
                          {ev.explicitZeroProjection && !inj && (
                            <span
                              className={
                                ev.staleZeroProjActiveForm
                                  ? "shrink-0 rounded border border-amber-400/45 bg-amber-500/15 px-1 text-[11px] font-semibold text-amber-200"
                                  : "shrink-0 rounded border border-rose-400/45 bg-rose-500/15 px-1 text-[11px] font-semibold text-rose-200"
                              }
                              title={
                                ev.staleZeroProjActiveForm
                                  ? "Sorare/RotoWire still shows 0, but ESPN has no OUT tag and L5 is active (injury return / late starter update). Discounted 35% in Smart Consensus - verify starting news before lock; low-star active starters unlock cap for stars in Main lineups."
                                  : "Sorare / RotoWire projects 0 pts in the upcoming slate (likely DNP / out of rotation)"
                              }
                            >
                              {ev.staleZeroProjActiveForm ? "RW 0 · Active L5?" : "RW Proj 0 (DNP)"}
                            </span>
                          )}
                          {!inj &&
                            !ev.explicitZeroProjection &&
                            c.starCost <= 2 &&
                            ev.starSurplus >= 4 &&
                            ev.effectiveScore >= 18 && (
                              <span
                                className="shrink-0 rounded border border-sky-400/35 bg-sky-500/15 px-1 text-[11px] font-semibold text-sky-200"
                                title="High value-per-star starter (+star surplus): frees star cap in Main lineups so you can pair higher-star anchors."
                              >
                                Cap-Saver
                              </span>
                            )}
                          {isOnFire && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-amber-400/40 bg-amber-400/15 px-1 text-[11px] font-bold text-amber-200">
                              <Flame className="h-2.5 w-2.5" />
                              +{formDelta}
                            </span>
                          )}
                          {isCold && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-rose-400/35 bg-rose-500/15 px-1 text-[11px] font-semibold text-rose-200">
                              <Snowflake className="h-2.5 w-2.5" />
                              {formDelta}
                            </span>
                          )}
                          {!inj && usageBoost && (
                            <span className="shrink-0 rounded border border-emerald-400/35 bg-emerald-500/15 px-1 text-[11px] font-semibold text-emerald-300">
                              {usageBoost}
                            </span>
                          )}
                        </div>
                      }
                      subline={
                        <>
                          <span>{posLabel}</span>
                          <span>• {c.starCost}★</span>
                          <span
                            className={
                              ev.gamesInSlate === 0
                                ? "font-semibold text-rose-400"
                                : ev.gamesInSlate >= 3
                                  ? "font-semibold text-emerald-300"
                                  : ev.gamesInSlate === 2
                                    ? "text-sky-300"
                                    : "text-slate-400"
                            }
                            title="Scheduled NBA games in 4-day GW window"
                          >
                            • {ev.gamesInSlate}G
                            {posDvp === "EASY"
                              ? ` (vs ${posKey}: EASY)`
                              : posDvp === "TOUGH"
                                ? ` (vs ${posKey}: TOUGH)`
                                : ""}
                          </span>
                          <span>• x{c.powerMultiplier.toFixed(2)}</span>
                          {slot.isCaptainOrMvp && (
                            <span className="text-amber-300">
                              {capDeltaPts > 0
                                ? `• +${capDeltaPts} MVP`
                                : "• Cap-Free MVP"}
                            </span>
                          )}
                          <span
                            className={
                              c.inSeasonEligible ? "text-sky-300" : "text-slate-400"
                            }
                          >
                            • {c.inSeasonEligible ? "26-27" : c.seasonYear}
                          </span>
                        </>
                      }
                      heroRight={
                        <span className="inline-flex items-center gap-0.5 text-emerald-300">
                          <Activity className="h-3 w-3 text-slate-400" />
                          {slot.slotScore.toFixed(1)}
                        </span>
                      }
                      subRight={<span>L10: {c.l10?.toFixed(0) ?? "--"}</span>}
                      actionRight={
                        <button
                          type="button"
                          onClick={() => toggleCompareCard(c.slug)}
                          aria-pressed={compareSlugs.includes(c.slug)}
                          className={`rounded-lg border p-1 transition ${
                            compareSlugs.includes(c.slug)
                              ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                              : "border-white/10 bg-card text-slate-400 hover:text-slate-200"
                          }`}
                          title="Pin card to Head-to-Head Compare"
                          aria-label={`Compare ${c.playerName}`}
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                        </button>
                      }
                      onToggleExpand={() =>
                        setExpandedSlotSlug((prev) =>
                          prev === `${lineup.rank}:${c.slug}`
                            ? null
                            : `${lineup.rank}:${c.slug}`,
                        )
                      }
                      expandedContent={
                        isSlotOpen ? (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="space-y-0.5">
                              <div>
                                Proj:{" "}
                                {ev.allSources.sorareProjected?.toFixed(1) ?? "--"}{" "}
                                | L10: {ev.allSources.l10?.toFixed(1) ?? "--"} |
                                L5: {ev.allSources.l5?.toFixed(1) ?? "--"} |
                                Boost: +{boostPct}%
                                {c.powerBreakdown
                                  ? ` (S +${Math.round(c.powerBreakdown.season * 100)}%, C +${Math.round(c.powerBreakdown.collection * 100)}%, XP +${Math.round(c.powerBreakdown.xp * 100)}%)`
                                  : ""}
                              </div>
                              {ev.injury && (
                                <div className="text-amber-200">
                                  ESPN {ev.injury.rawStatus}: {ev.injury.comment}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => toggleLockCard(c.slug, c.playerSlug)}
                                disabled={!isLockedCard && lockedCardSlugs.length >= 5}
                                aria-pressed={isLockedCard}
                                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold transition disabled:opacity-40 ${
                                  isLockedCard
                                    ? "border-sky-400/50 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30"
                                    : "border-sky-400/35 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20"
                                }`}
                                title={
                                  isLockedCard
                                    ? "Remove must-start lock on this card"
                                    : "Lock this card as a must-start in generated lineups (max 5)"
                                }
                              >
                                <Lock className="h-2.5 w-2.5" />
                                {isLockedCard ? "Unlock Card" : "Lock (Must-Start)"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setLockedCardSlugs((prev) => prev.filter((s) => s !== c.slug));
                                  setExcludedCardSlugs((prev) =>
                                    prev.includes(c.slug)
                                      ? prev
                                      : [...prev, c.slug],
                                  );
                                }}
                                className="rounded border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25"
                              >
                                Skip Card
                              </button>
                            </div>
                          </div>
                        ) : undefined
                      }
                    />
                  );
                })}
              </div>
              {gallery && (() => {
                const chosenSlugs = lineup.slots.map((s) => s.evaluated.card.slug);
                const lowestChosen = Math.min(...lineup.slots.map((s) => s.slotScore));
                const teamCounts: Record<string, number> = {};
                for (const s of lineup.slots) {
                  if (s.evaluated.card.teamSlug) {
                    teamCounts[s.evaluated.card.teamSlug] =
                      (teamCounts[s.evaluated.card.teamSlug] ?? 0) + 1;
                  }
                }
                const omitted = explainOmittedLineupCards(gallery.cards, chosenSlugs, {
                  rarityFilter: effectiveRarityFilter === "ALL" ? "all" : effectiveRarityFilter,
                  allowCrossRarityUnique:
                    effectiveRarityFilter === "super_rare" && rarityEligibilityMode === "lobby_rules",
                  format: lineup.format,
                  gamesPerTeam: gallery.gamesPerTeam,
                  injuriesByName: gallery.injuriesByName,
                  excludeOut,
                  excludeQuestionable: false,
                  inSeasonOnly: lineup.format !== "champion_16" && seasonRule === "5_in_season",
                  excludedCardSlugs: effectiveExcludedCardSlugs,
                  chosenTeamCounts: teamCounts,
                  remainingStarHeadroom:
                    typeof lineup.capLimit === "number"
                      ? Math.max(0, lineup.capLimit - lineup.capUsed)
                      : undefined,
                  lowestChosenScore: Number.isFinite(lowestChosen) ? lowestChosen : undefined,
                  maxItems: 8,
                });
                if (omitted.length === 0) return null;
                return (
                  <details className="mt-2 rounded-lg border border-white/6 bg-inset text-[11px]">
                    <summary className="cursor-pointer px-2.5 py-1.5 font-semibold text-slate-300 hover:text-white">
                      Why weren&apos;t other players picked? ({omitted.length})
                    </summary>
                    <div className="space-y-1 border-t border-white/6 px-2.5 py-1.5">
                      {omitted.map((o) => (
                        <div key={o.playerSlug} className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-slate-200">
                            {o.playerName}{" "}
                            <span className="text-[11px] text-amber-300">{o.starCost}★</span>
                          </span>
                          <span className="shrink-0 text-[11px] text-slate-400">{o.reason}</span>
                        </div>
                      ))}
                    </div>
                  </details>
                );
              })()}
            </div>
          );
        })
      )}
      </div>
          </div>

      {/* Position-Aware "Who Steps Up" Injury Impact Panel (XP & Upgrades Sub-Tab) */}
      <div
        role="tabpanel"
        aria-label="XP & Upgrades"
        hidden={proSubTab !== "upgrades"}
        className={proSubTab === "upgrades" ? "jam-panel-enter space-y-3" : "hidden"}
      >
          <EnergyBoostAdvisorCard
            defaultOpen
            allOwnedCards={gallery?.cards ?? []}
            openLineupContexts={openLineupBoostContexts}
            generatedLineupContexts={generatedLineupBoostContexts}
            savedEnergyBalance={energyBalance}
            detectedEnergyAmount={effectiveRarityXp}
            activeRarity={activeRarity}
            onUpdateEnergyBalance={onUpdateEnergyBalance}
          />
          <InjuryImpactPanel impacts={injuryImpacts} />

      {/* Dual Lineup Market Buy Advisor (Out-of-Season 1-Slot Classic vs. In-Season) */}
      <details id="sec-market"
        open={Boolean(dualBuyAdvisor)}
        className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-card"
      >
        <summary className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs hover:bg-white/[0.03]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-sky-200">
            <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-sky-400" />
            <TrendingUp className="h-3.5 w-3.5 text-sky-400" />
            Lineup Buy Advisor (1 Classic vs. In-Season)
          </span>
          <span className="text-[11px] text-slate-400">
            {dualBuyAdvisor
              ? `${dualBuyAdvisor.classicSlotBuys.length} Classic • ${dualBuyAdvisor.inSeasonSlotBuys.length} In-S`
              : "Scan market"}
          </span>
        </summary>

        <div className="space-y-2.5 border-t border-white/8 bg-inset p-3 text-[11px]">
          {activeBuyTarget && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-card px-2.5 py-1.5 text-[11px]">
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <span className="shrink-0 font-semibold text-slate-400">Target:</span>
                {buyAdvisorTargets.length > 1 ? (
                  <select
                    value={activeBuyTarget.id}
                    onChange={(e) => setSelectedBuyTargetId(e.target.value)}
                    aria-label="Lineup target for Buy Advisor"
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-inset px-2 py-0.5 text-[11px] font-semibold text-sky-200 focus:border-sky-400"
                  >
                    {buyAdvisorTargets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label} ({t.lineup.totalScore.toFixed(1)} pts)
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="truncate font-semibold text-sky-200">
                    {activeBuyTarget.label}
                  </span>
                )}
              </div>
              <span className="shrink-0 tabular-nums text-slate-300">
                {activeBuyTarget.lineup.totalScore.toFixed(1)} pts •{" "}
                {activeBuyTarget.lineup.totalStars}/{getFormatStarCap(activeBuyTarget.format, ageFilter) ?? "∞"}★ •{" "}
                <strong className="text-emerald-300">
                  {activeBuyTarget.lineup.odds.essencePct}% Rew
                </strong>
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: "best_value", label: "Best Value (+Pts/€)" },
                  { id: "max_upgrade", label: "Max Upgrade (+Pts)" },
                  { id: "quest_synergy", label: "2-in-1 Quest Synergy" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setBuyRankMode(m.id)}
                  aria-pressed={buyRankMode === m.id}
                  className={`rounded-lg border px-2 py-1 font-semibold transition ${
                    buyRankMode === m.id
                      ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                      : "border-white/8 bg-card text-slate-300 hover:border-white/25"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                step={1}
                value={buyMaxPriceEuros}
                onChange={(e) => setBuyMaxPriceEuros(e.target.value)}
                placeholder="Max €"
                aria-label="Maximum buy advisor price"
                className="w-16 rounded-lg border border-white/10 bg-card px-2 py-1 text-right text-[11px] font-semibold text-amber-300 placeholder-slate-400"
              />
              {onScanMarketForBudget && (
                <button
                  type="button"
                  disabled={isMarketLoading}
                  onClick={onScanMarketForBudget}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg jam-btn-primary px-3 py-1.5 text-[11px] font-bold text-slate-950 shadow-sm transition disabled:opacity-50"
                >
                  {isMarketLoading ? "Scanning Market..." : "Scan Market Buys"}
                </button>
              )}
            </div>
          </div>

          {(!dualBuyAdvisor || dualBuyAdvisor.topOverallBuys.length === 0) &&
            comboSwaps.length === 0 && (
              <div className="rounded-xl border border-white/6 bg-card p-3 text-center text-[11px] text-slate-400">
                {effectiveMarketListings.length === 0
                  ? "Click Scan Market Buys above to scan live Sorare NBA Instant Buys (best value + lowest price) for 1-for-1 and 2-Card upgrades."
                  : `Checked ${effectiveMarketListings.length} live market listings - no 1-for-1 or 2-Card market upgrades beat ${
                      activeBuyTarget ? activeBuyTarget.label : "your #1 lineup"
                    } under current cap (${
                      FORMAT_OPTIONS.find((f) => f.id === (activeBuyTarget?.format ?? format))?.sub ??
                      (activeBuyTarget?.format ?? format)
                    }), season rule, and price filter. Try clearing Max € or switching Target / Buy Rank Mode.`}
              </div>
            )}

          {dualBuyAdvisor && dualBuyAdvisor.topOverallBuys.length > 0 && (
            <>
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/8 bg-card p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setBuySlotFilter("split")}
                  aria-pressed={buySlotFilter === "split"}
                  className={`rounded-lg py-1 font-semibold transition ${
                    buySlotFilter === "split"
                      ? "bg-sky-500/20 text-sky-100"
                      : "text-slate-400"
                  }`}
                >
                  Split View
                </button>
                <button
                  type="button"
                  onClick={() => setBuySlotFilter("classic")}
                  aria-pressed={buySlotFilter === "classic"}
                  className={`rounded-lg py-1 font-semibold transition ${
                    buySlotFilter === "classic"
                      ? "bg-sky-500/20 text-sky-100"
                      : "text-slate-400"
                  }`}
                >
                  1 Classic Slot ({dualBuyAdvisor.classicSlotBuys.length})
                </button>
                <button
                  type="button"
                  onClick={() => setBuySlotFilter("in_season")}
                  aria-pressed={buySlotFilter === "in_season"}
                  className={`rounded-lg py-1 font-semibold transition ${
                    buySlotFilter === "in_season"
                      ? "bg-sky-500/20 text-sky-100"
                      : "text-slate-400"
                  }`}
                >
                  In-Season ({dualBuyAdvisor.inSeasonSlotBuys.length})
                </button>
              </div>

              {(
                [
                  ...(buySlotFilter === "split" || buySlotFilter === "classic"
                    ? [
                        {
                          key: "classic",
                          title:
                            (activeBuyTarget?.seasonRule ?? seasonRule) === "5_in_season"
                              ? "Out-of-Season Disabled (5/5 In-Season Rule)"
                              : "Best Out-of-Season Steals (1 Allowed Classic Slot)",
                          tone: "text-violet-300",
                          rows: dualBuyAdvisor.classicSlotBuys,
                        },
                      ]
                    : []),
                  ...(buySlotFilter === "split" || buySlotFilter === "in_season"
                    ? [
                        {
                          key: "in_season",
                          title: "Best In-Season (26-27) Upgrades & Quest Synergy",
                          tone: "text-sky-300",
                          rows: dualBuyAdvisor.inSeasonSlotBuys,
                        },
                      ]
                    : []),
                ] as Array<{
                  key: string;
                  title: string;
                  tone: string;
                  rows: LineupBuyRecommendation[];
                }>
              ).map((group) => (
                <div key={group.key} className="space-y-1">
                  <div className={`text-[11px] font-semibold ${group.tone}`}>
                    {group.title}
                  </div>
                  {group.rows.length === 0 ? (
                    <div className="rounded-lg border border-white/6 bg-card px-2.5 py-1.5 text-[11px] text-slate-400">
                      No qualifying market upgrades in this bucket.
                    </div>
                  ) : (
                    group.rows.slice(0, 4).map((rec) => (
                      <div
                        key={rec.listing.cardSlug}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/6 bg-card px-2.5 py-1.5"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="truncate font-semibold text-slate-100">
                              {rec.listing.playerName}
                            </span>
                            <span className="rounded border border-white/10 bg-white/5 px-1 text-[11px] font-semibold text-slate-300">
                              {rec.listing.inSeasonEligible ? "26-27" : rec.listing.seasonYear}
                            </span>
                            {rec.listing.isPrimaryOffer && (
                              <span className="rounded border border-emerald-400/40 bg-emerald-500/15 px-1 text-[11px] font-bold text-emerald-300">
                                1ST
                              </span>
                            )}
                            {(rec.listing.injuryStatus === "QUESTIONABLE" ||
                              rec.listing.injuryStatus === "DAY_TO_DAY") && (
                              <span
                                className="rounded border border-amber-400/45 bg-amber-400/15 px-1 text-[11px] font-bold text-amber-200"
                                title={rec.listing.injuryDetail ?? "Questionable / Day-to-day"}
                              >
                                GTD
                              </span>
                            )}
                            {rec.advancesCollection && (
                              <span className="inline-flex items-center gap-0.5 rounded border border-violet-400/40 bg-violet-500/15 px-1 text-[11px] font-bold text-violet-200">
                                <Trophy className="h-2 w-2" />
                                Need
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[11px] tabular-nums text-slate-400">
                            {rec.listing.starCost}★ • Replaces {rec.replacesPlayerName} ({rec.replacesSlotLabel}) •{" "}
                            <strong className="text-emerald-300">
                              +{rec.deltaLineupPts} pts
                            </strong>
                            {typeof rec.deltaRewardPct === "number" && rec.deltaRewardPct > 0 && (
                              <span className="ml-1 rounded border border-emerald-400/35 bg-emerald-500/15 px-1 text-[11px] font-bold text-emerald-200">
                                +{rec.deltaRewardPct}% Rew
                              </span>
                            )}{" "}
                            <span className="text-sky-300">
                              ({rec.ptsGainPerEuro} pts/€)
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void openInActiveTab(rec.listing.marketUrl)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-400/15 px-2 py-1 text-[11px] font-semibold tabular-nums text-amber-200 hover:bg-amber-400/25"
                        >
                          {formatMoney(rec.listing.priceCents, currency)}
                          <ExternalLink className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              ))}
            </>
          )}

          {comboSwaps.length > 0 && (
                <div className="mt-2 space-y-1.5 border-t border-white/8 pt-2">
                  <div className="text-[11px] font-semibold text-amber-300">
                    2-Card Cap Re-Allocator Combos (Downgrade 1 + Buy Star)
                  </div>
                  {comboSwaps.map((combo, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-amber-400/20 bg-card p-2 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 font-semibold text-slate-100">
                          {combo.inCards[0].playerName} ({combo.inCards[0].starCost}★) +{" "}
                          {combo.inCards[1].playerName} ({combo.inCards[1].starCost}★)
                        </div>
                        <span className="shrink-0 font-bold text-emerald-300">
                          +{combo.deltaLineupPts} pts
                          {typeof combo.deltaRewardPct === "number" && combo.deltaRewardPct > 0 && (
                            <span className="ml-1 rounded border border-emerald-400/35 bg-emerald-500/15 px-1 text-[11px] font-bold text-emerald-200">
                              +{combo.deltaRewardPct}% Rew
                            </span>
                          )}{" "}
                          ({combo.ptsGainPerEuro} pts/€)
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center justify-between gap-1 text-slate-400">
                        <span>
                          Replaces {combo.outPlayers[0]} ({combo.outSlotLabels[0]}) &amp;{" "}
                          {combo.outPlayers[1]} ({combo.outSlotLabels[1]}) •{" "}
                          {combo.newTotalStars}★ total
                        </span>
                        <div className="flex items-center gap-1">
                          {combo.inCards
                            .filter((ic) => !ic.isOwned)
                            .map((ic) => (
                              <button
                                key={ic.playerName}
                                type="button"
                                onClick={() => void openInActiveTab(ic.marketUrl)}
                                className="inline-flex items-center gap-0.5 rounded bg-amber-400/15 px-1.5 py-0.5 font-semibold text-amber-200 hover:bg-amber-400/25"
                              >
                                {ic.playerName.split(" ").pop()}{" "}
                                {formatMoney(ic.priceCents, currency)}
                                <ExternalLink className="h-2.5 w-2.5" />
                              </button>
                            ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
        </div>
      </details>
      </div>

      {/* Hybrid Budget Lineup Builder (Suggested -> Custom Builder) */}
      <div
        role="tabpanel"
        aria-label="Hybrid Budget"
        hidden={!showSuggested || suggestedMode !== "custom"}
        className={
          showSuggested && suggestedMode === "custom"
            ? "jam-panel-enter space-y-3"
            : "hidden"
        }
      >
      {/* Hybrid Budget Lineup Builder (Owned Cards + Market Buys) */}
      <details
        open
        className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-card"
      >
        <summary className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs hover:bg-white/[0.03]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
            <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <Wallet className="h-3.5 w-3.5 text-emerald-400" />
            Hybrid Budget Lineup Builder ({formatMoney(budgetCents, currency)})
          </span>
          <span className="text-[11px] text-slate-400">
            {effectiveMarketListings.length > 0
              ? `${effectiveMarketListings.length} deals ready`
              : "Scan market"}
          </span>
        </summary>

        <div className="space-y-2.5 border-t border-white/8 bg-inset p-3">
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            {[300, 500, 1000, 2500, 5000].map((cents) => (
              <button
                key={cents}
                type="button"
                onClick={() => setBudgetCents(cents)}
                aria-pressed={budgetCents === cents}
                className={`rounded-lg border px-2 py-1 font-semibold transition ${
                  budgetCents === cents
                    ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                    : "border-white/8 bg-card text-slate-300 hover:border-white/25"
                }`}
              >
                {formatMoney(cents, currency)}
              </button>
            ))}
            {walletBalance?.cashAmount !== null &&
              walletBalance?.cashAmount !== undefined &&
              walletBalance.cashAmount >= 0.5 && (
                <button
                  type="button"
                  onClick={() =>
                    setBudgetCents(Math.round(walletBalance.cashAmount! * 100))
                  }
                  className="jam-btn-secondary rounded-lg px-2 py-1 font-semibold"
                >
                  Wallet ({formatMoney(Math.round(walletBalance.cashAmount * 100), currency)})
                </button>
              )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-200">
              <input
                type="checkbox"
                checked={includeOwnedInBudget}
                onChange={(e) => setIncludeOwnedInBudget(e.target.checked)}
                className="h-3.5 w-3.5 accent-sky-400"
              />
              Include my owned cards (€0)
            </label>

            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                step={1}
                value={Math.round(budgetCents / 100)}
                onChange={(e) =>
                  setBudgetCents(Math.max(100, (Number(e.target.value) || 1) * 100))
                }
                aria-label="Custom cash budget"
                className="w-14 rounded-lg border border-white/10 bg-card px-2 py-0.5 text-right text-xs font-semibold text-amber-300"
              />
              {onScanMarketForBudget && (
                <button
                  type="button"
                  disabled={isMarketLoading}
                  onClick={onScanMarketForBudget}
                  className="jam-btn-secondary rounded-lg px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
                >
                  {isMarketLoading ? "Loading..." : "Load Market Deals"}
                </button>
              )}
            </div>
          </div>

          {budgetLineups.length === 0 ? (
            <div className="rounded-xl border border-white/6 bg-card p-3 text-center text-[11px] text-slate-400">
              Click <strong>Load Market Deals</strong> above (or scan in the
              Deals tab) to generate optimal hybrid lineups within your{" "}
              {formatMoney(budgetCents, currency)} budget.
            </div>
          ) : (
            <div className="space-y-2">
              {budgetLineups.map((pick) => (
                <div
                  key={pick.rank}
                  className="rounded-xl border border-white/8 bg-card p-2.5"
                >
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <div>
                      <span className="mr-1.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] font-bold text-emerald-300">
                        Budget #{pick.rank}
                      </span>
                      <strong className="text-slate-100">
                        {pick.totalScore.toFixed(1)} pts
                      </strong>{" "}
                      <span className="text-[11px] text-slate-400">
                        ({pick.capUsed}/{pick.capLimit ?? "∞"}★ •{" "}
                        {pick.marketBuysCount} buy{pick.marketBuysCount === 1 ? "" : "s"})
                      </span>
                    </div>
                    <span className="font-semibold text-amber-300">
                      {formatMoney(pick.totalCostCents, currency)} /{" "}
                      {formatMoney(budgetCents, currency)}
                    </span>
                  </div>

                  <div className="space-y-1">
                    {pick.slots.map((slot) => {
                      const c = slot.evaluated.card;
                      const meta = pick.slotCostBySlug[c.slug];
                      return (
                        <PlayerCardRow
                          key={c.slug}
                          playerName={c.playerName}
                          teamSlug={c.teamSlug}
                          teamName={c.teamName}
                          rarity={c.rarity}
                          pictureUrl={c.pictureUrl}
                          leftBadge={
                            <span
                              className={`inline-flex w-9 items-center justify-center rounded-md border py-0.5 text-[11px] font-bold ${slotBadgeClass(slot.slotLabel)}`}
                            >
                              {slot.slotLabel}
                            </span>
                          }
                          statusBadge={
                            meta?.isOwned ? (
                              <span className="rounded border border-sky-400/35 bg-sky-500/15 px-1 text-[11px] font-bold text-sky-200">
                                OWNED
                              </span>
                            ) : meta?.isPrimaryOffer ? (
                              <span className="rounded border border-emerald-400/40 bg-emerald-500/20 px-1 text-[11px] font-bold text-emerald-200">
                                1ST BUY
                              </span>
                            ) : (
                              <span className="rounded border border-amber-400/35 bg-amber-400/15 px-1 text-[11px] font-bold text-amber-200">
                                MARKET
                              </span>
                            )
                          }
                          subline={
                            <>
                              <span>{c.starCost}★</span>
                              <span>• L10 {c.l10?.toFixed(1) ?? "--"}</span>
                              {c.l5 !== null && (
                                <span className="text-emerald-300">
                                  • L5 {c.l5.toFixed(1)}
                                </span>
                              )}
                            </>
                          }
                          heroRight={
                            <span
                              className={
                                meta?.isOwned
                                  ? "text-sky-300"
                                  : "text-amber-300"
                              }
                            >
                              {meta?.isOwned
                                ? "€0.00"
                                : formatMoney(meta?.costCents, currency)}
                            </span>
                          }
                          subRight={
                            <span>{slot.slotScore.toFixed(1)} pts</span>
                          }
                          actionRight={
                            !meta?.isOwned && meta?.marketUrl ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void openInActiveTab(meta.marketUrl)
                                }
                                className="jam-btn-secondary inline-flex items-center gap-0.5 rounded-lg px-1.5 py-1 text-[11px] font-semibold"
                              >
                                Buy
                                <ExternalLink className="h-2.5 w-2.5" />
                              </button>
                            ) : undefined
                          }
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </details>
      </div>
        </>
      )}

      {/* 4-Day Gameweek Schedule & Matchups */}
      {arenaMode === "pro" && sortedSchedule.length > 0 && (
        <div hidden={proSubTab !== "upgrades"} className={proSubTab === "upgrades" ? "jam-panel-enter" : "hidden"}>
        <details id="sec-schedule" className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-card">
          <summary className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-[11px] hover:bg-white/[0.03]">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
              <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <Calendar className="h-3.5 w-3.5 text-emerald-400" />
              4-Day Gameweek Schedule &amp; Matchups
            </span>
            <span className="text-[11px] text-slate-400">
              {sortedSchedule.length} teams
            </span>
          </summary>
          <div className="grid grid-cols-1 gap-1.5 border-t border-white/8 bg-inset p-3 sm:grid-cols-2">
            {sortedSchedule.map((tm) => (
              <div
                key={tm.teamSlug}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/6 bg-card px-2.5 py-1.5 text-[11px]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-100">{tm.abbr}</span>
                    <span
                      className={`rounded px-1 text-[11px] font-bold ${
                        tm.games >= 3
                          ? "bg-emerald-500/20 text-emerald-300"
                          : tm.games === 2
                            ? "bg-sky-500/15 text-sky-300"
                            : "bg-white/8 text-slate-300"
                      }`}
                    >
                      {tm.games}G
                    </span>
                    {tm.hasBackToBack && (
                      <span className="rounded bg-amber-400/15 px-1 text-[11px] font-semibold text-amber-300">
                        B2B
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-400">
                    {tm.matchups.join(" • ")}
                  </div>
                  {tm.dvpByPos && (
                    <div className="mt-1 flex flex-wrap gap-1 text-[11px]">
                      {(["G", "F", "C"] as const).map((pos) => (
                        <span
                          key={pos}
                          className={`rounded border px-1 font-semibold ${dvpTagClass(tm.dvpByPos![pos])}`}
                        >
                          vs {pos}: {tm.dvpByPos![pos]}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold ${
                    tm.difficultyTag === "EASY"
                      ? "border border-emerald-400/35 bg-emerald-500/15 text-emerald-300"
                      : tm.difficultyTag === "TOUGH"
                        ? "border border-rose-400/35 bg-rose-500/15 text-rose-300"
                        : "border border-white/10 bg-white/5 text-slate-300"
                  }`}
                >
                  {tm.difficultyTag}
                </span>
              </div>
            ))}
          </div>
        </details>
        </div>
      )}

      {/* Collapsible Boosting & Multiplier Guide (2026-27 Verified Rules) */}
      <div
        hidden={arenaMode === "pro" && proSubTab !== "upgrades"}
        className={arenaMode !== "pro" || proSubTab === "upgrades" ? "space-y-3" : "hidden"}
      >
      <details id="sec-guides" className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-card">
        <summary className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-[11px] hover:bg-white/[0.03]">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
            <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-amber-400" />
            <Flame className="h-3.5 w-3.5 text-amber-400" />
            Best Boosting, Stars &amp; Multiplier Guide
          </span>
          <span className="text-[11px] text-slate-400">
            {BOOSTING_GUIDE_RULES.length} rules
          </span>
        </summary>
        <div className="space-y-1.5 border-t border-white/8 bg-inset p-3 text-[11px]">
          {BOOSTING_GUIDE_RULES.map((rule) => (
            <div
              key={rule.id}
              className="rounded-xl border border-white/8 bg-card p-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-amber-200">
                  {rule.title}
                </span>
                <span className="rounded bg-amber-400/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300">
                  {rule.tag}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                {rule.detail}
              </p>
            </div>
          ))}
        </div>
      </details>

      <LiveRulesCard
        data={gameData}
        rarity={activeRarity}
        onRefresh={() => onRefreshRules?.()}
        isRefreshing={isCheckingRules}
      />
      </div>
    </div>
  );
}
