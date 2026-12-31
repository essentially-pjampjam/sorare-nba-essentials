import { IS_WEB } from "../../shared/platform";
import type { GalleryResult } from "../../shared/types";
import { JumpBar } from "../components/JumpBar";
import { SealDealsSection } from "../components/SealDealsSection";
import {
  Bell,
  ChevronRight,
  ExternalLink,
  Flame,
  Gavel,
  RefreshCw,
  Tag,
  TrendingDown,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  enrichBargainListingsWithHealth,
  filterAndRankBargains,
  isBargainInactiveOrOut,
} from "../../calculators/bargainHunterMath";
import {
  evaluateCreditDeals,
  type CreditGoalMode,
} from "../../calculators/creditOptimizerMath";
import { evaluateStarTierShift } from "../../calculators/lineupOptimizerMath";
import { convertCardPriceCents, DEFAULT_EUR_TO_USD } from "../../calculators/portfolioMath";
import { NBA_POSITION_LABELS, RARITY_META } from "../../shared/constants";
import type {
  BargainMode,
  BargainsResult,
  BargainSortBy,
  Currency,
  Rarity,
  WalletBalanceInfo,
  WatchlistAlert,
  WatchlistEntry,
  WatchlistRuleKind,
} from "../../shared/types";
import { openInActiveTab } from "../api";
import { PlayerCardRow } from "../components/PlayerCardRow";
import { activeSeasonLabel, QUEST_LABEL } from "../../shared/seasonData";
import { formatMoney, formatTimeLeft } from "../utils/format";

interface BargainsTabProps {
  bargains: BargainsResult | null;
  collectionNeedSlugs?: Set<string>;
  rarity: Rarity;
  currency: Currency;
  walletBalance?: WalletBalanceInfo | null;
  isLoading: boolean;
  /** The list being loaded now, null when none is. */
  loadingMode?: BargainMode | null;
  watchlist?: WatchlistEntry[];
  watchlistAlerts?: WatchlistAlert[];
  onScanBargains: (mode: BargainMode, force?: boolean) => void;
  onUpdateWatchlist?: (next: WatchlistEntry[]) => void;
  onRunWatchlistCheck?: () => void;
  onClearWatchlistAlerts?: () => void;
  /** For the Sealing Deal Finder (moved here from Gallery in 2.7.4-exp3). */
  gallery?: GalleryResult | null;
}

const SORT_OPTIONS: Array<{ id: BargainSortBy; label: string }> = [
  { id: "value_score", label: "Best value" },
  { id: "l10_desc", label: "Highest L10 Avg" },
  { id: "l5_desc", label: "Last Week (L5)" },
  { id: "price_asc", label: "Lowest Price" },
  { id: "ending_soon", label: "Ending Soon" },
];

const CREDIT_GOALS: Array<{ id: CreditGoalMode; label: string }> = [
  { id: "resale_profit", label: "Best to resell" },
  { id: "lineup_upgrade", label: "Best for lineups" },
  { id: "quest_value", label: "Best for quests" },
];

/** Kept while the panel is open: the tab itself is rebuilt on every first load and tab switch. */
let creditsTurnedOn = false;

type DealList = "primary_instant" | "ending_auctions" | "instant_value";

const LIST_INFO: Record<DealList, { sort: BargainSortBy; count: string; loading: string }> = {
  primary_instant: { sort: "price_asc", count: "sold by Sorare, you are the first owner", loading: "Loading 1ST Instant cards..." },
  ending_auctions: { sort: "ending_soon", count: "auctions ending within 1 hour", loading: "Loading 1ST auctions..." },
  instant_value: { sort: "value_score", count: "Instant Buy, best value", loading: "Loading value deals..." },
};

function toDealList(mode: BargainMode | null | undefined): DealList {
  return mode === "primary_instant" || mode === "ending_auctions" ? mode : "instant_value";
}

export function BargainsTab({
  bargains,
  collectionNeedSlugs,
  rarity,
  currency,
  walletBalance = null,
  isLoading,
  loadingMode = null,
  watchlist = [],
  watchlistAlerts = [],
  onScanBargains,
  onUpdateWatchlist,
  onRunWatchlistCheck,
  onClearWatchlistAlerts,
  gallery = null,
}: BargainsTabProps) {
  // The list on screen is always the loaded one, so buttons and texts cannot describe another list:
  // not after a tab switch, and not after a scan that was cancelled or failed.
  const shownList = toDealList(bargains?.mode);
  const mode = loadingMode ? toDealList(loadingMode) : shownList;
  const isSwitchingList = mode !== shownList;
  // Every list starts with its own best sort; a sort picked by hand counts for that list only.
  const [sortChoice, setSortChoice] = useState<{ list: DealList; sort: BargainSortBy } | null>(null);
  const sortBy = sortChoice?.list === shownList ? sortChoice.sort : LIST_INFO[shownList].sort;
  const [minL10, setMinL10] = useState<number>(12);
  const [inSeasonOnly, setInSeasonOnly] = useState<boolean>(false);
  const [firstOwnerEligibleOnly, setFirstOwnerEligibleOnly] = useState<boolean>(false);
  const [hideInactiveOrOut, setHideInactiveOrOut] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");

  const fx = gallery?.fxEurToUsd ?? DEFAULT_EUR_TO_USD;
  const detectedCredits = walletBalance?.marketCredits ?? [];
  const detectedTotalCents = detectedCredits.reduce(
    (sum, c) => sum + (convertCardPriceCents(c.amountCents, c.currency, currency, fx) ?? c.amountCents),
    0,
  );
  const detectedDefaultPct = detectedCredits[0]?.discountPct ?? 50;
  const creditManuallyEdited = useRef(false);
  const [creditsWanted, setCreditsWanted] = useState<boolean>(creditsTurnedOn);
  const setUseCreditsHelper = (on: boolean) => {
    creditsTurnedOn = on;
    setCreditsWanted(on);
  };
  const useCreditsHelper = creditsWanted && shownList !== "instant_value";
  const [creditBalanceDraft, setCreditBalanceDraft] = useState<string>(() =>
    detectedTotalCents > 0 ? (detectedTotalCents / 100).toFixed(2).replace(/\.00$/, "") : "",
  );
  const [creditDiscountPct, setCreditDiscountPct] = useState<number>(() => detectedDefaultPct);
  const [creditGoal, setCreditGoal] = useState<CreditGoalMode>("resale_profit");

  useEffect(() => {
    if (creditManuallyEdited.current || detectedTotalCents <= 0) return;
    setCreditBalanceDraft((detectedTotalCents / 100).toFixed(2).replace(/\.00$/, ""));
    setCreditDiscountPct(detectedDefaultPct);
  }, [detectedTotalCents, detectedDefaultPct]);

  const openList = (next: DealList) => {
    setSortChoice(null);
    // Most of the value list is sold by other managers: credits and first-owner quests do not fit there.
    if (next === "instant_value") {
      setUseCreditsHelper(false);
      setFirstOwnerEligibleOnly(false);
    }
    onScanBargains(next, false);
  };
  /** Credits only work on Sorare's own cards, so every way to turn them on also loads that list. */
  const enableCredits = () => {
    setUseCreditsHelper(true);
    if (!bargains || mode === "instant_value") openList("primary_instant");
    document.getElementById("sec-deals")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const rarityMeta = RARITY_META[rarity];

  const annotatedListings = useMemo(() => {
    if (!bargains) return [];
    // Pass {} for seasonStats so background's full 470-player seasonGamesPlayed/avgMinutes stay intact
    // while live injury updates from the gallery overlay immediately.
    return enrichBargainListingsWithHealth(
      bargains.listings,
      {},
      gallery?.injuriesByName ?? {},
    );
  }, [bargains, gallery?.injuriesByName]);

  const hiddenInactiveCount = useMemo(
    () => annotatedListings.filter(isBargainInactiveOrOut).length,
    [annotatedListings],
  );

  const ranked = useMemo(() => {
    if (!bargains) return [];
    return filterAndRankBargains(annotatedListings, {
      minL10,
      inSeasonOnly,
      firstOwnerEligibleOnly,
      hideInactiveOrOut,
      searchQuery,
      maxPriceCents: null,
      sortBy,
    });
  }, [annotatedListings, bargains, firstOwnerEligibleOnly, hideInactiveOrOut, inSeasonOnly, minL10, searchQuery, sortBy]);

  const secondaryFloorByPlayer = useMemo(() => {
    const out: Record<string, number> = {};
    if (!bargains) return out;
    for (const item of annotatedListings) {
      if (item.isPrimaryOffer || item.saleType === "auction" || item.priceCents === null) continue;
      const converted = convertCardPriceCents(item.priceCents, item.currency, currency, fx) ?? item.priceCents;
      const prev = out[item.playerSlug];
      if (prev === undefined || converted < prev) out[item.playerSlug] = converted;
    }
    return out;
  }, [annotatedListings, bargains, currency, fx]);

  const creditAmountCents = Math.max(0, Math.round((Number(creditBalanceDraft) || 0) * 100));
  const creditSummary = useMemo(() => {
    if (!useCreditsHelper || !bargains) return null;
    const poolForCredits = filterAndRankBargains(annotatedListings, {
      minL10,
      inSeasonOnly,
      firstOwnerEligibleOnly: false,
      hideInactiveOrOut,
      searchQuery,
      maxPriceCents: null,
      sortBy,
    });
    return evaluateCreditDeals(poolForCredits, {
      creditAmountCents,
      discountPct: creditDiscountPct,
      currency,
      goal: creditGoal,
      collectionNeedSlugs,
      secondaryFloorByPlayerSlug: secondaryFloorByPlayer,
      minL10,
      fxEurToUsd: fx,
      hideInactiveOrOut,
    });
  }, [
    useCreditsHelper,
    bargains,
    annotatedListings,
    minL10,
    inSeasonOnly,
    hideInactiveOrOut,
    searchQuery,
    sortBy,
    creditAmountCents,
    creditDiscountPct,
    currency,
    creditGoal,
    collectionNeedSlugs,
    secondaryFloorByPlayer,
    fx,
  ]);

  const creditEvalBySlug = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateCreditDeals>["deals"][number]>();
    if (!creditSummary) return map;
    for (const d of creditSummary.deals) {
      map.set(d.listing.cardSlug, d);
    }
    return map;
  }, [creditSummary]);

  const displayListings = useMemo(
    () => (useCreditsHelper && creditSummary ? creditSummary.deals.map((d) => d.listing) : ranked),
    [useCreditsHelper, creditSummary, ranked],
  );

  const activePlayerRuleSlugs = useMemo(
    () =>
      new Set(
        watchlist
          .filter((w) => w.kind === "player" && w.playerSlug)
          .map((w) => w.playerSlug!),
      ),
    [watchlist],
  );

  const combinedAlerts = useMemo(() => {
    const bySlug = new Map<string, WatchlistAlert>();
    for (const a of watchlistAlerts) {
      bySlug.set(a.cardSlug, a);
    }
    if (bargains && watchlist.length > 0) {
      for (const item of bargains.listings) {
        if (item.priceCents === null || bySlug.has(item.cardSlug)) continue;
        for (const rule of watchlist) {
          if (rule.rarity !== item.rarity) continue;
          if (item.priceCents > rule.maxPriceCents) continue;
          if (rule.firstOwnerOnly && !item.isFirstOwnerEligible) continue;
          const match =
            (rule.kind === "player" && item.playerSlug === rule.playerSlug) ||
            (rule.kind === "quest_draft_26" &&
              item.isFirstOwnerEligible &&
              (item.cardEditionName === "rookie" ||
                item.questLabels?.some((l) => /draft\s*26/i.test(l)))) ||
            (rule.kind === "quest_non_playoffs" &&
              item.isFirstOwnerEligible &&
              item.questLabels?.some((l) => /non[\s-]*playoffs/i.test(l))) ||
            (rule.kind === "quest_conf_finals" &&
              item.isFirstOwnerEligible &&
              item.questLabels?.some((l) => /conf(?:erence)?[\s-]*finals/i.test(l))) ||
            (rule.kind === "any_first_owner" && Boolean(item.isFirstOwnerEligible));
          if (match) {
            bySlug.set(item.cardSlug, {
              id: `live:${rule.id}:${item.cardSlug}`,
              ruleId: rule.id,
              ruleLabel: rule.label,
              cardSlug: item.cardSlug,
              playerSlug: item.playerSlug,
              playerName: item.playerName,
              rarity: item.rarity,
              priceCents: item.priceCents,
              currency: item.currency,
              saleType: item.saleType,
              isPrimaryOffer: Boolean(item.isPrimaryOffer),
              marketUrl: item.marketUrl,
              detectedAt: Date.now(),
            });
            break;
          }
        }
      }
    }
    return [...bySlug.values()].sort((a, b) => a.priceCents - b.priceCents);
  }, [bargains, watchlist, watchlistAlerts]);

  const addPresetRule = (
    kind: WatchlistRuleKind,
    label: string,
    maxPriceCents: number,
  ) => {
    if (!onUpdateWatchlist) return;
    if (watchlist.some((w) => w.kind === kind && w.rarity === rarity)) return;
    const entry: WatchlistEntry = {
      id: `${kind}:${rarity}:${Date.now()}`,
      kind,
      label,
      rarity,
      maxPriceCents,
      firstOwnerOnly: kind !== "player",
      createdAt: Date.now(),
    };
    onUpdateWatchlist([entry, ...watchlist]);
  };

  const togglePlayerWatch = (
    playerSlug: string,
    playerName: string,
    priceCents: number | null,
    isFirstOwnerEligible?: boolean,
  ) => {
    if (!onUpdateWatchlist) return;
    const existing = watchlist.find(
      (w) => w.kind === "player" && w.playerSlug === playerSlug,
    );
    if (existing) {
      onUpdateWatchlist(watchlist.filter((w) => w.id !== existing.id));
    } else {
      const cap =
        priceCents !== null && priceCents > 0 ? Math.max(100, priceCents) : 200;
      const entry: WatchlistEntry = {
        id: `player:${playerSlug}:${Date.now()}`,
        kind: "player",
        label: playerName,
        playerSlug,
        rarity,
        maxPriceCents: cap,
        firstOwnerOnly: Boolean(isFirstOwnerEligible),
        createdAt: Date.now(),
      };
      onUpdateWatchlist([entry, ...watchlist]);
    }
  };

  const sniperWatchlistPanel = (
    <details
      open={combinedAlerts.length > 0 || watchlist.length > 0}
      className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-card"
    >
      <summary className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] hover:bg-white/[0.03]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-200">
          <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-amber-400" />
          <Bell className="h-3.5 w-3.5 text-amber-400" />
          Watchlist ({watchlist.length})
        </span>
        <span className="text-[11px] font-semibold text-emerald-300">
          {combinedAlerts.length > 0
            ? `${combinedAlerts.length} match${combinedAlerts.length === 1 ? "" : "es"} now`
            : IS_WEB
              ? ""
              : "Checks every 10 min"}
        </span>
      </summary>
      <div className="space-y-2 border-t border-white/8 bg-inset p-3 text-[11px]">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => addPresetRule("quest_draft_26", `${QUEST_LABEL.draft} 1ST`, 200)}
            className="jam-btn-secondary rounded-lg px-2 py-1 font-semibold"
          >
            + {QUEST_LABEL.draft} ≤ {formatMoney(200, currency)}
          </button>
          <button
            type="button"
            onClick={() =>
              addPresetRule("quest_non_playoffs", `${QUEST_LABEL.nonPlayoffsDashed} 1ST`, 150)
            }
            className="jam-btn-secondary rounded-lg px-2 py-1 font-semibold"
          >
            + Non-Playoffs ≤ {formatMoney(150, currency)}
          </button>
          <button
            type="button"
            onClick={() =>
              addPresetRule("quest_conf_finals", `${QUEST_LABEL.confFinalsShort} 1ST`, 150)
            }
            className="jam-btn-secondary rounded-lg px-2 py-1 font-semibold"
          >
            + Conf Finals ≤ {formatMoney(150, currency)}
          </button>
          <button
            type="button"
            onClick={() => addPresetRule("any_first_owner", "Any 1ST Deal", 100)}
            className="jam-btn-secondary rounded-lg px-2 py-1 font-semibold"
          >
            + Any 1ST ≤ {formatMoney(100, currency)}
          </button>
          {onRunWatchlistCheck && (
            <button
              type="button"
              disabled={isLoading}
              onClick={onRunWatchlistCheck}
              className="jam-btn-primary ml-auto inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold disabled:opacity-50"
            >
              <Zap className="h-3 w-3" />
              Check now
            </button>
          )}
        </div>

        {watchlist.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {watchlist.map((rule) => (
              <span
                key={rule.id}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-card px-2 py-0.5 text-slate-200"
              >
                <span>
                  {rule.label} ≤{" "}
                  <strong className="text-amber-300">
                    {formatMoney(rule.maxPriceCents, currency)}
                  </strong>
                </span>
                {onUpdateWatchlist && (
                  <button
                    type="button"
                    aria-label={`Remove ${rule.label} rule`}
                    onClick={() =>
                      onUpdateWatchlist(watchlist.filter((w) => w.id !== rule.id))
                    }
                    title="Remove"
                    className="-my-1 p-1.5 text-slate-400 hover:text-rose-300"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}

        {combinedAlerts.length > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-300">
              <span>Matches ({combinedAlerts.length})</span>
              {watchlistAlerts.length > 0 && onClearWatchlistAlerts && (
                <button
                  type="button"
                  onClick={onClearWatchlistAlerts}
                  className="px-1 py-1 text-slate-400 hover:text-slate-200"
                >
                  Clear
                </button>
              )}
            </div>
            {combinedAlerts.slice(0, 6).map((hit) => (
              <div
                key={hit.cardSlug}
                className="flex items-center justify-between gap-2 rounded-lg border border-emerald-400/25 bg-card px-2 py-1"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-slate-100">
                    {hit.playerName}{" "}
                    <span className="text-[11px] text-emerald-300">
                      ({hit.ruleLabel})
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {hit.isPrimaryOffer
                      ? "1ST Instant"
                      : hit.saleType === "auction"
                        ? "Auction"
                        : "Market"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void openInActiveTab(hit.marketUrl)}
                  className="jam-btn-secondary inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold"
                >
                  Open {formatMoney(hit.priceCents, currency)}
                  <ExternalLink className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </details>
  );

  if (!bargains && !isLoading) {
    return (
      <div className="space-y-3">
        <div className="rounded-2xl border border-white/8 bg-card p-6 text-center">
          <TrendingDown className="mx-auto mb-2.5 h-7 w-7 text-amber-400" />
          <h2 className="jam-heading-balance text-sm font-semibold text-slate-100">
            Cheap {rarityMeta.label} cards for sale now
          </h2>
          <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
            Finds the cards that give the most points for their price.
          </p>
          <div className="mt-3.5 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => openList("instant_value")}
              className="rounded-xl jam-btn-primary px-4 py-1.5 text-xs font-semibold text-slate-950 shadow-sm"
            >
              Scan Live Market Deals
            </button>
            {detectedTotalCents > 0 && (
              <button
                type="button"
                onClick={enableCredits}
                className="jam-btn-secondary rounded-xl px-3.5 py-1.5 text-xs font-semibold"
              >
                Use my {formatMoney(detectedTotalCents, currency)} credit
              </button>
            )}
          </div>
        </div>
        {sniperWatchlistPanel}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <JumpBar
        items={[
          { id: "sec-deals", label: "Deals" },
          { id: "sec-watchlist", label: "Watchlist" },
          { id: "sec-credits", label: "Credits" },
          { id: "sec-seal-deals", label: "Cards to seal" },
        ]}
      />
      {/* Which list, and its filters */}
      <div id="sec-deals" className="space-y-2 rounded-2xl border border-white/8 bg-card p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="grid flex-1 grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => openList("primary_instant")}
              aria-pressed={mode === "primary_instant"}
              className={`inline-flex items-center justify-center gap-1 rounded-xl border px-1.5 py-1.5 text-[11px] font-medium transition ${
                mode === "primary_instant"
                  ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                  : "border-white/8 bg-inset text-slate-400 hover:text-slate-200"
              }`}
              title="Sold by Sorare at a fixed price. You are the first owner, which counts for quests"
            >
              <Tag className="hidden h-3 w-3 shrink-0 min-[440px]:block" />
              <span>1ST Instant</span>
            </button>
            <button
              type="button"
              onClick={() => openList("ending_auctions")}
              aria-pressed={mode === "ending_auctions"}
              className={`inline-flex items-center justify-center gap-1 rounded-xl border px-1.5 py-1.5 text-[11px] font-medium transition ${
                mode === "ending_auctions"
                  ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                  : "border-white/8 bg-inset text-slate-400 hover:text-slate-200"
              }`}
              title="Sorare auctions that end within 1 hour. The price is the bid now and can still go up"
            >
              <Gavel className="hidden h-3 w-3 shrink-0 min-[440px]:block" />
              <span>1ST Auctions</span>
            </button>
            <button
              type="button"
              onClick={() => openList("instant_value")}
              aria-pressed={mode === "instant_value"}
              className={`inline-flex items-center justify-center gap-1 rounded-xl border px-1.5 py-1.5 text-[11px] font-medium transition ${
                mode === "instant_value"
                  ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                  : "border-white/8 bg-inset text-slate-400 hover:text-slate-200"
              }`}
              title="Cards for sale now with the lowest price per point (L10 = average of the last 10 games)"
            >
              <TrendingDown className="hidden h-3 w-3 shrink-0 min-[440px]:block" />
              <span>Best value</span>
            </button>
          </div>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => onScanBargains(mode, true)}
            className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-inset px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-amber-400/40 disabled:opacity-50"
            title="Refresh this list"
            aria-label="Refresh this list"
          >
            <RefreshCw className={`h-3 w-3 ${isLoading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter player or team..."
            aria-label="Filter deals by player or team"
            className="min-w-[110px] flex-1 rounded-xl border border-white/8 bg-inset px-2.5 py-1 text-xs text-slate-100 placeholder-slate-400 focus:border-sky-400"
          />
          <label className="inline-flex items-center gap-1 rounded-xl border border-white/8 bg-inset px-2 py-1 text-[11px] text-slate-300">
            Min L10
            <input
              type="number"
              min={0}
              max={60}
              value={minL10}
              onChange={(e) => setMinL10(Math.max(0, Number(e.target.value) || 0))}
              className="w-9 bg-transparent text-right font-semibold text-amber-300"
            />
          </label>
          {useCreditsHelper ? (
            <select
              value={creditGoal}
              aria-label="Sort deals by"
              onChange={(e) => {
                const goal = CREDIT_GOALS.find((g) => g.id === e.target.value);
                if (goal) setCreditGoal(goal.id);
              }}
              className="rounded-xl border border-white/8 bg-inset px-2 py-1 text-[11px] font-medium text-amber-200 focus:border-sky-400"
            >
              {CREDIT_GOALS.map((g) => (
                <option key={g.id} value={g.id}>
                  Sort: {g.label}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={sortBy}
              aria-label="Sort deals by"
              onChange={(e) => setSortChoice({ list: shownList, sort: e.target.value as BargainSortBy })}
              className="rounded-xl border border-white/8 bg-inset px-2 py-1 text-[11px] font-medium text-amber-200 focus:border-sky-400"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  Sort: {opt.label}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setInSeasonOnly((v) => !v)}
            aria-pressed={inSeasonOnly}
            className={`rounded-xl border px-2.5 py-1 text-[11px] font-medium transition ${
              inSeasonOnly
                ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                : "border-white/8 bg-inset text-slate-400 hover:text-slate-200"
            }`}
          >
            In-season only
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !firstOwnerEligibleOnly;
              setFirstOwnerEligibleOnly(next);
              if (next && mode === "instant_value") openList("primary_instant");
            }}
            aria-pressed={firstOwnerEligibleOnly}
            className={`rounded-xl border px-2.5 py-1 text-[11px] font-medium transition ${
              firstOwnerEligibleOnly
                ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                : "border-white/8 bg-inset text-slate-400 hover:text-slate-200"
            }`}
            title="Only cards where you are the first owner, which count for quests"
          >
            For quests
          </button>
          <button
            type="button"
            onClick={() => setHideInactiveOrOut((v) => !v)}
            aria-pressed={hideInactiveOrOut}
            className={`rounded-xl border px-2.5 py-1 text-[11px] font-medium transition ${
              hideInactiveOrOut
                ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                : "border-white/8 bg-inset text-slate-400 hover:text-slate-200"
            }`}
            title="Hide players who will probably not play: out, doubtful, or no games this season"
          >
            Hide OUT / inactive
            {hiddenInactiveCount > 0 ? ` (${hiddenInactiveCount})` : ""}
          </button>
        </div>

        {!isSwitchingList && (
          <div className="text-[11px] text-slate-400">
            {displayListings.length} cards (
            {useCreditsHelper && creditSummary ? "sold by Sorare, prices after your credit" : LIST_INFO[shownList].count})
          </div>
        )}
      </div>

      {/* Results List */}
      <div className="grid grid-cols-1 gap-1.5 xl:grid-cols-2">
        {isSwitchingList ? (
          <div role="status" className="rounded-2xl border border-white/8 bg-card p-5 text-center text-xs text-slate-400">
            {LIST_INFO[mode].loading}
          </div>
        ) : displayListings.length === 0 ? (
          <div className="rounded-2xl border border-white/8 bg-card p-5 text-center text-xs text-slate-400">
            {isLoading
              ? "Loading cards for sale..."
              : useCreditsHelper
                ? "No cards sold by Sorare fit your filters. Try 1ST Instant or 1ST Auctions above."
                : "No cards fit your filters. Lower Min L10 or press Refresh."}
          </div>
        ) : (
          displayListings.map((item) => {
            const creditEval = useCreditsHelper ? creditEvalBySlug.get(item.cardSlug) : undefined;
            const posLabel =
              item.positions.map((p) => NBA_POSITION_LABELS[p]).join("/") || "--";
            const isHot = item.l5 !== null && item.l5 > item.l10 + 3;
            const isNeeded = collectionNeedSlugs?.has(item.playerSlug) ?? false;
            const tierShift = evaluateStarTierShift(item.l10, item.l5, {
              starCost: item.starCost,
              injured: Boolean(item.injuryStatus && item.injuryStatus !== "ACTIVE"),
            });

            return (
              <PlayerCardRow
                key={item.cardSlug}
                playerName={item.playerName}
                teamSlug={item.teamSlug}
                teamName={item.teamName}
                rarity={item.rarity}
                pictureUrl={item.pictureUrl}
                statusBadge={
                  <div className="flex flex-wrap items-center gap-1">
                    {item.seasonGamesPlayed === 0 ? (
                      <span
                        className="rounded border border-rose-400/50 bg-rose-500/20 px-1 text-[11px] font-bold text-rose-200"
                        title="0 NBA games played this season (hiatus, retired, or out all year); L10 is from a prior season"
                      >
                        INACTIVE 0G
                      </span>
                    ) : item.injuryStatus === "OUT" ? (
                      <span
                        className="rounded border border-rose-400/50 bg-rose-500/20 px-1 text-[11px] font-bold text-rose-200"
                        title={item.injuryDetail ?? "Listed OUT on ESPN injury report"}
                      >
                        OUT
                      </span>
                    ) : item.injuryStatus === "DOUBTFUL" ? (
                      <span
                        className="rounded border border-orange-400/45 bg-orange-500/20 px-1 text-[11px] font-bold text-orange-200"
                        title={item.injuryDetail ?? "Listed DOUBTFUL on ESPN injury report"}
                      >
                        DOUBTFUL
                      </span>
                    ) : item.injuryStatus === "QUESTIONABLE" || item.injuryStatus === "DAY_TO_DAY" ? (
                      <span
                        className="rounded border border-amber-400/45 bg-amber-400/15 px-1 text-[11px] font-bold text-amber-200"
                        title={item.injuryDetail ?? "Questionable / Day-to-day on ESPN injury report"}
                      >
                        GTD
                      </span>
                    ) : item.projected === 0 && (item.l5 === null || item.l5 <= 0) ? (
                      <span
                        className="rounded border border-rose-400/45 bg-rose-500/15 px-1 text-[11px] font-bold text-rose-200"
                        title="Projected 0 pts with no recent L5 score (likely DNP)"
                      >
                        DNP (Proj 0)
                      </span>
                    ) : null}
                    {item.isPrimaryOffer ? (
                      <span
                        className="rounded border border-emerald-400/45 bg-emerald-500/20 px-1 text-[11px] font-bold text-emerald-200"
                        title="You are the first owner, which counts for quests"
                      >
                        1ST INSTANT
                      </span>
                    ) : item.isFirstOwnerEligible ? (
                      <span
                        className="rounded border border-emerald-400/40 bg-emerald-500/15 px-1 text-[11px] font-bold text-emerald-300"
                        title="You are the first owner, which counts for quests"
                      >
                        1ST AUCTION
                      </span>
                    ) : null}
                    {tierShift.direction === "value_lock" && tierShift.label && (
                      <span className="rounded border border-amber-400/40 bg-amber-400/15 px-1 text-[11px] font-semibold text-amber-200">
                        {tierShift.label}
                      </span>
                    )}
                    {isNeeded && (
                      <span className="rounded border border-violet-400/40 bg-violet-500/15 px-1 text-[11px] font-bold text-violet-200">
                        Need
                      </span>
                    )}
                    {item.cardEditionName === "rookie" && (
                      <span className="rounded border border-fuchsia-400/40 bg-fuchsia-500/15 px-1 text-[11px] font-semibold text-fuchsia-200">
                        {QUEST_LABEL.draft}
                      </span>
                    )}
                    {isHot ? (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-amber-400/40 bg-amber-400/15 px-1 text-[11px] font-bold text-amber-200">
                        <Flame className="h-2.5 w-2.5" />
                        HOT
                      </span>
                    ) : null}
                    {item.inSeasonEligible && (
                      <span
                        className="shrink-0 rounded border border-sky-400/35 bg-sky-500/15 px-1 text-[11px] font-semibold text-sky-300"
                        title="In-season card"
                      >
                        {activeSeasonLabel()}
                      </span>
                    )}
                  </div>
                }
                subline={
                  <>
                    <span>{item.inSeasonEligible ? posLabel : `${item.seasonYear} • ${posLabel}`}</span>
                    <span>• L10 {item.l10}</span>
                    {item.l5 !== null && (
                      <span className={isHot ? "text-emerald-300" : item.l5 < item.l10 - 3 ? "text-rose-300" : undefined}>
                        • L5 {item.l5.toFixed(1)}
                      </span>
                    )}
                    <span>• {item.starCost}★</span>
                    {typeof item.avgMinutes === "number" && item.avgMinutes > 0 && (
                      <span>• {Math.round(item.avgMinutes)}m</span>
                    )}
                  </>
                }
                heroRight={
                  creditEval ? (
                    <span className="text-emerald-300" title={`List ${formatMoney(item.priceCents, currency)} - ${formatMoney(creditEval.creditUsedCents, currency)} credit`}>
                      Pay {formatMoney(creditEval.outOfPocketCents, currency)}
                    </span>
                  ) : (
                    <span className="text-amber-300">
                      {formatMoney(item.priceCents, currency)}
                    </span>
                  )
                }
                subRight={
                  creditEval ? (
                    <span
                      className={creditEval.netProfitCents >= 0 ? "text-emerald-300" : "text-rose-300"}
                      title={
                        creditEval.estimatedRef
                          ? "What you could earn if you resell it, after your credit and the 5% Sorare fee. A rough guess: no resale price was found"
                          : "What you could earn if you resell it at the lowest price now, after your credit and the 5% Sorare fee"
                      }
                    >
                      Resell {creditEval.netProfitCents >= 0 ? "+" : ""}
                      {formatMoney(creditEval.netProfitCents, currency)} ({creditEval.creditEfficiencyPct}%)
                    </span>
                  ) : item.saleType === "auction" ? (
                    <span>Bid • {formatTimeLeft(item.endDate)}</span>
                  ) : item.centsPerL10 !== null ? (
                    <span className="text-sky-300">
                      {formatMoney(Math.round(item.centsPerL10), currency)}/L10
                    </span>
                  ) : (
                    <span>Instant Buy</span>
                  )
                }
                actionRight={
                  <div className="flex items-center gap-1">
                    {onUpdateWatchlist && (
                      <button
                        type="button"
                        onClick={() =>
                          togglePlayerWatch(
                            item.playerSlug,
                            item.playerName,
                            item.priceCents,
                            item.isFirstOwnerEligible,
                          )
                        }
                        aria-pressed={activePlayerRuleSlugs.has(item.playerSlug)}
                        className={`rounded-lg border p-1.5 transition ${
                          activePlayerRuleSlugs.has(item.playerSlug)
                            ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                            : "border-white/10 bg-card text-slate-400 hover:text-slate-200"
                        }`}
                        title={
                          activePlayerRuleSlugs.has(item.playerSlug)
                            ? "Remove this player from your watchlist"
                            : "Tell me when this player is this cheap again"
                        }
                        aria-label={`Watch ${item.playerName}`}
                      >
                        <Bell className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void openInActiveTab(item.marketUrl)}
                      className="jam-btn-secondary inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold"
                      aria-label={`Open ${item.playerName} on Sorare`}
                    >
                      Open
                      <ExternalLink className="h-2.5 w-2.5" />
                    </button>
                  </div>
                }
              />
            );
          })
        )}
      </div>
      <div id="sec-watchlist">{sniperWatchlistPanel}</div>

      <div id="sec-credits">
        <details
          open={useCreditsHelper || detectedTotalCents > 0}
          className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-card text-[11px]"
        >
          <summary className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 hover:bg-white/[0.03]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
              <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-amber-400" />
              Pay with market credits
            </span>
            <span className="text-slate-400">
              {detectedTotalCents > 0 ? `${formatMoney(detectedTotalCents, currency)} found` : "none found"}
            </span>
          </summary>
          <div className="space-y-2 border-t border-white/8 bg-inset p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => (useCreditsHelper ? setUseCreditsHelper(false) : enableCredits())}
                aria-pressed={useCreditsHelper}
                className={`rounded-lg border px-2.5 py-1 font-bold transition ${
                  useCreditsHelper
                    ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                    : "border-white/10 bg-card text-slate-300 hover:border-white/25"
                }`}
              >
                Show prices with credits
              </button>
              <label className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-card px-2 py-1 text-slate-300">
                <span>Credit ({currency}):</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={creditBalanceDraft}
                  placeholder="0"
                  onChange={(e) => {
                    creditManuallyEdited.current = true;
                    setCreditBalanceDraft(e.target.value);
                  }}
                  className="w-14 bg-transparent text-right font-semibold tabular-nums text-amber-300"
                  aria-label="Market Credit balance"
                />
              </label>
              {[50, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => {
                    creditManuallyEdited.current = true;
                    setCreditDiscountPct(pct);
                  }}
                  aria-pressed={creditDiscountPct === pct}
                  className={`rounded-lg border px-2 py-1 font-semibold ${
                    creditDiscountPct === pct
                      ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                      : "border-white/10 bg-card text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {pct}% off
                </button>
              ))}
            </div>
            {creditAmountCents === 0 && <div className="text-amber-200">Enter your credit first, else prices stay the same.</div>}
            {detectedCredits.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 text-slate-300">
                <span>Your credits:</span>
                {detectedCredits.slice(0, 3).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      const converted = convertCardPriceCents(c.amountCents, c.currency, currency, fx) ?? c.amountCents;
                      creditManuallyEdited.current = true;
                      setCreditBalanceDraft((converted / 100).toFixed(2).replace(/\.00$/, ""));
                      setCreditDiscountPct(c.discountPct);
                      enableCredits();
                    }}
                    className="jam-btn-secondary rounded px-1.5 py-1 font-semibold"
                  >
                    {c.label}: {formatMoney(c.amountCents, c.currency)} ({c.discountPct}%)
                  </button>
                ))}
              </div>
            )}
            <div className="text-slate-400">
              Credits only work on cards sold by Sorare (1ST Instant and 1ST Auctions). You cannot resell those cards for 14
              days (45 days with a Welcome credit).
            </div>
          </div>
        </details>
      </div>

      <div id="sec-seal-deals">
        <SealDealsSection gallery={gallery} rarity={rarity} currency={currency} />
      </div>
    </div>
  );
}
