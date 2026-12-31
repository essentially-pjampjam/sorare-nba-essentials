import { escapeCsvCell } from "../../shared/csv";
import {
  ArrowLeftRight,
  Banknote,
  ChevronRight,
  Download,
  ExternalLink,
  Flame,
  Layers,
  LineChart,
  Loader2,
  Lock,
  RefreshCw,
  Snowflake,
  Tag,
} from "lucide-react";
import { VaultGuide } from "../components/VaultGuide";
import { PortfolioTrackerSection } from "../components/PortfolioTrackerSection";
import {
  CARD_TAG_META,
  CARD_TAG_VALUES,
  countCardTags,
} from "../../calculators/cardTagsMath";
import { convertCardPriceCents, DEFAULT_EUR_TO_USD } from "../../calculators/portfolioMath";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  evaluateStarTierShift,
  evaluateVaultVsSellRoi,
  normalizePlayerName,
  resolveSyncedLineupCardSlugs,
  type VaultAdviceContext,
  isInactiveThisSeason,
} from "../../calculators/lineupOptimizerMath";
import { countSellable, sellScore } from "../../calculators/gallerySellMath";
import { detectDepressedStarTier } from "../../calculators/starRatings";
import {
  evaluateSealCandidates,
  evaluateUnsealResealOpportunities,
  mergeSealedBaselineSnapshots,
  type SealedBaselineMap,
  unsealCooldownDays,
} from "../../calculators/vaultSealingMath";
import {
  activeSeasonLabel,
  formatCardSeasonLabel,
  NBA_POSITION_LABELS,
  RARITY_META,
  SORARE_NBA_CARD_URL,
} from "../../shared/constants";
import { QUEST_LABEL } from "../../shared/seasonData";
import type {
  CardTag,
  Currency,
  GalleryCard,
  GalleryResult,
  PortfolioPnlResult,
  Rarity,
  StarDisplayMode,
} from "../../shared/types";
import { openInActiveTab } from "../api";
import { HeadToHeadCompareBox } from "../components/HeadToHeadCompareBox";
import { PlayerCardRow } from "../components/PlayerCardRow";
import { StarRatingBadge } from "../components/StarRatingBadge";
import { formatMoney } from "../utils/format";
import { JumpBar } from "../components/JumpBar";
import { PartialCardsNote } from "../components/PartialCardsNote";
import { DuplicateAdvisorSection } from "../components/DuplicateAdvisorSection";

type GallerySortBy =
  | "stars_desc"
  | "l10_desc"
  | "l5_desc"
  | "form_hot"
  | "form_cold"
  | "proj_edge"
  | "ask_desc"
  | "ask_asc"
  | "sell_priority";

function getFormDelta(c: GalleryCard): number | null {
  // No games this season: L5 / L10 are last season's, so there is no current form.
  if (c.l5 === null || c.l10 === null || isInactiveThisSeason(c)) return null;
  return Math.round((c.l5 - c.l10) * 10) / 10;
}

function getProjEdge(c: GalleryCard): number | null {
  const proj = c.sorareClassicProjected ?? c.sorareDailyProjected ?? null;
  if (proj === null || c.l10 === null) return null;
  return Math.round((proj - c.l10) * 10) / 10;
}

function isSealCandidate(c: GalleryCard, ctx: VaultAdviceContext): boolean {
  return evaluateVaultVsSellRoi(c, ctx).action === "SEAL_VAULT";
}

interface GalleryTabProps {
  gallery: GalleryResult | null;
  /** Global Set | Pro switch: "common" shows Set cards. When set, the tab's own toggle is hidden. */
  pool?: "pro" | "common";
  rarity: Rarity;
  currency: Currency;
  hasUsername: boolean;
  isLoading: boolean;
  isPricingGallery: boolean;
  onRefreshGallery: () => void;
  onPriceGallery: () => void;
  cardTags?: Record<string, CardTag>;
  onSetCardTag?: (cardSlug: string, tag: CardTag | null) => void;
  onPnlLoaded?: (pnl: PortfolioPnlResult) => void;
  onGalleryUpdated?: (gallery: GalleryResult) => void;
  starDisplayMode?: StarDisplayMode;
}

/** Sorts that need a market price: Set cards cannot be sold, so they are hidden there. */
const PRICE_SORTS: ReadonlySet<GallerySortBy> = new Set(["ask_desc", "ask_asc", "sell_priority"]);
const SEASON_SHORT = activeSeasonLabel().slice(2);
const CARDS_PER_STEP = 60;
const FILTER_CHIP = "inline-flex min-h-6 items-center gap-0.5 rounded-lg border px-2 py-0.5 font-medium transition";
const chipClass = (on: boolean) =>
  `${FILTER_CHIP} ${on ? "border-sky-400/50 bg-sky-500/20 text-sky-100" : "border-white/8 bg-inset text-slate-300"}`;

export function GalleryTab({
  gallery,
  rarity,
  currency,
  hasUsername,
  isLoading,
  isPricingGallery,
  onRefreshGallery,
  onPriceGallery,
  pool,
  cardTags = {},
  onSetCardTag,
  onPnlLoaded,
  onGalleryUpdated,
  starDisplayMode = "vertical",
}: GalleryTabProps) {
  const [localPoolMode, setPoolMode] = useState<"pro" | "common">("pro");
  const poolMode = pool ?? localPoolMode;
  const [chosenSort, setSortBy] = useState<GallerySortBy>("stars_desc");
  const sortBy = poolMode === "common" && PRICE_SORTS.has(chosenSort) ? "stars_desc" : chosenSort;
  const [inSeasonOnly, setInSeasonOnly] = useState<boolean>(false);
  const [firstOwnerOnly, setFirstOwnerOnly] = useState<boolean>(false);
  const [unlockedOnly, setUnlockedOnly] = useState<boolean>(false);
  const [tagFilter, setTagFilter] = useState<CardTag | "all">("all");
  const [selectedPricePlayer, setSelectedPricePlayer] = useState<{
    playerSlug: string;
    playerName: string;
  } | null>(null);
  // Sealed cards sit in the Vault and cannot play or sell: hidden unless the user unticks it.
  const [hideSealed, setHideSealed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("gallery_hide_sealed") !== "0";
    } catch {
      return true;
    }
  });
  const toggleHideSealed = (next: boolean) => {
    setHideSealed(next);
    try {
      localStorage.setItem("gallery_hide_sealed", next ? "1" : "0");
    } catch {
      // per-viewer convenience only
    }
  };
  const [formFilter, setFormFilter] = useState<
    "all" | "hot" | "cold" | "proj" | "shift" | "seal"
  >("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [compareSlugs, setCompareSlugs] = useState<string[]>([]);

  const toggleCompareCard = (slug: string) => {
    setCompareSlugs((prev) => {
      if (prev.includes(slug)) return prev.filter((s) => s !== slug);
      if (prev.length >= 2) return [prev[1], slug];
      return [...prev, slug];
    });
  };

  const rarityMeta = RARITY_META[rarity];

  const convertedCards = useMemo(() => {
    if (!gallery) return [];
    const fx = gallery.fxEurToUsd ?? DEFAULT_EUR_TO_USD;
    return gallery.cards.map((c) => {
      const askSource = c.lowestAskCurrency ?? gallery.floorsCurrency;
      const bidSource = c.auctionBidCurrency ?? gallery.floorsCurrency;
      if (
        (!askSource || askSource === currency) &&
        (!bidSource || bidSource === currency)
      ) {
        return c;
      }
      return {
        ...c,
        lowestAskCents: convertCardPriceCents(c.lowestAskCents, askSource, currency, fx),
        lowestAskCurrency:
          typeof c.lowestAskCents === "number" ? currency : c.lowestAskCurrency,
        auctionBidCents: convertCardPriceCents(c.auctionBidCents, bidSource, currency, fx),
        auctionBidCurrency:
          typeof c.auctionBidCents === "number" ? currency : c.auctionBidCurrency,
      };
    });
  }, [gallery, currency]);

  const sourceCards = useMemo(() => {
    if (!gallery) return [];
    if (poolMode === "common") return gallery.commonCards;
    return convertedCards.filter((c) => c.rarity === rarity);
  }, [gallery, convertedCards, poolMode, rarity]);

  // Cards in synced (page-captured) lineups and spare duplicates drive the Vault advice.
  const vaultContextBySlug = useMemo(() => {
    const map = new Map<string, VaultAdviceContext>();
    if (!gallery) return map;
    const locked = new Set(resolveSyncedLineupCardSlugs(gallery.currentLineups ?? [], gallery.cards));
    const duplicates = new Set(
      evaluateSealCandidates(gallery.cards, { currentLineups: gallery.currentLineups ?? [] })
        .filter((e) => e.isDuplicate)
        .map((e) => e.cardSlug),
    );
    for (const c of gallery.cards) {
      map.set(c.slug, { locked: locked.has(c.slug), duplicate: duplicates.has(c.slug) });
    }
    return map;
  }, [gallery]);
  const vaultContext = (c: GalleryCard): VaultAdviceContext => vaultContextBySlug.get(c.slug) ?? {};

  const sealedCount = useMemo(() => sourceCards.filter((c) => c.sealed).length, [sourceCards]);
  // Filter chips count what the list can show, so hidden sealed cards are left out.
  const listCards = useMemo(
    () => (hideSealed ? sourceCards.filter((c) => !c.sealed) : sourceCards),
    [hideSealed, sourceCards],
  );

  const starShift = useCallback(
    (c: GalleryCard) =>
      evaluateStarTierShift(c.l10, isInactiveThisSeason(c) ? null : c.l5, {
        starCost: c.starCost,
        injured: (gallery?.injuriesByName?.[normalizePlayerName(c.playerName)]?.status ?? "ACTIVE") !== "ACTIVE",
      }),
    [gallery],
  );

  const formCounts = useMemo(() => {
    let hot = 0;
    let cold = 0;
    let proj = 0;
    let shift = 0;
    let seal = 0;
    for (const c of listCards) {
      const fd = getFormDelta(c);
      const pe = getProjEdge(c);
      const st = starShift(c);
      if (fd !== null && fd >= 3.5) hot += 1;
      if (fd !== null && fd <= -3.5) cold += 1;
      if (pe !== null && pe >= 3.0) proj += 1;
      if (st.direction !== "stable") shift += 1;
      if (isSealCandidate(c, vaultContext(c))) seal += 1;
    }
    return { hot, cold, proj, shift, seal };
  }, [listCards, starShift, vaultContextBySlug]);


  // Sealing Points last seen before a card was sealed (persisted in chrome.storage.local)
  const [sealedBaselines, setSealedBaselines] = useState<SealedBaselineMap>({});
  useEffect(() => {
    if (!gallery?.cards?.length) return;
    let cancelled = false;
    const key = `jamassist_sealed_sp_baselines_v1:${gallery.username || "default"}`;
    void (async () => {
      try {
        const raw = await chrome.storage.local.get(key);
        const existing = (raw?.[key] as SealedBaselineMap | undefined) ?? {};
        const merged = mergeSealedBaselineSnapshots(existing, gallery.cards);
        if (!cancelled) setSealedBaselines(merged);
        if (JSON.stringify(existing) !== JSON.stringify(merged)) {
          await chrome.storage.local.set({ [key]: merged });
        }
      } catch {
        // Fallback for non-extension test environments
        if (!cancelled) {
          setSealedBaselines((prev) => mergeSealedBaselineSnapshots(prev, gallery.cards));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [gallery]);

  const unsealResealOpps = useMemo(() => {
    if (!gallery) return [];
    return evaluateUnsealResealOpportunities(gallery.cards, sealedBaselines).filter((o) => o.netSpGain > 0);
  }, [gallery, sealedBaselines]);

  const tagCounts = useMemo(
    () =>
      countCardTags(
        Object.fromEntries(listCards.filter((c) => cardTags[c.slug]).map((c) => [c.slug, cardTags[c.slug]])),
      ),
    [cardTags, listCards],
  );
  const [openTagPickerSlug, setOpenTagPickerSlug] = useState<string | null>(null);

  useEffect(() => {
    if (!openTagPickerSlug) return;
    const closePicker = () => setOpenTagPickerSlug(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenTagPickerSlug(null);
    };
    window.addEventListener("click", closePicker);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("click", closePicker);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openTagPickerSlug]);

  const filteredAndSorted = useMemo(() => {
    const sellRank = (c: GalleryCard) =>
      sellScore(c, { syncedInLineup: vaultContext(c).locked, tag: cardTags[c.slug] });
    const q = searchQuery.trim().toLowerCase();
    const filtered = sourceCards.filter((c) => {
      if (hideSealed && c.sealed) return false;
      if (inSeasonOnly && !c.inSeasonEligible) return false;
      if (firstOwnerOnly && !c.isFirstOwner) return false;
      if (unlockedOnly && ((c.openedLineupIds?.length ?? 0) > 0 || vaultContext(c).locked)) return false;
      if (poolMode === "pro" && tagFilter !== "all" && cardTags[c.slug] !== tagFilter) return false;
      if (formFilter !== "all") {
        const fd = getFormDelta(c);
        const pe = getProjEdge(c);
        const st = starShift(c);
        if (formFilter === "hot" && (fd === null || fd < 3.5)) return false;
        if (formFilter === "cold" && (fd === null || fd > -3.5)) return false;
        if (formFilter === "proj" && (pe === null || pe < 3.0)) return false;
        if (formFilter === "shift" && st.direction === "stable") return false;
        if (formFilter === "seal" && poolMode === "pro" && !isSealCandidate(c, vaultContext(c))) return false;
      }
      if (q) {
        const hay = `${c.playerName} ${c.teamName ?? ""} ${c.cardTeamName ?? ""} ${c.cardEditionName ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case "l10_desc":
          return (b.l10 ?? -1) - (a.l10 ?? -1);
        case "l5_desc":
          return (b.l5 ?? -1) - (a.l5 ?? -1);
        case "form_hot":
          return (getFormDelta(b) ?? -999) - (getFormDelta(a) ?? -999);
        case "form_cold":
          return (getFormDelta(a) ?? 999) - (getFormDelta(b) ?? 999);
        case "proj_edge":
          return (getProjEdge(b) ?? -999) - (getProjEdge(a) ?? -999);
        case "ask_desc":
          return (b.lowestAskCents ?? -1) - (a.lowestAskCents ?? -1);
        case "ask_asc": {
          const aa = a.lowestAskCents ?? Number.MAX_SAFE_INTEGER;
          const bb = b.lowestAskCents ?? Number.MAX_SAFE_INTEGER;
          return aa - bb;
        }
        case "sell_priority":
          return sellRank(b) - sellRank(a);
        case "stars_desc":
        default:
          if (b.starCost !== a.starCost) return b.starCost - a.starCost;
          return (b.l10 ?? -1) - (a.l10 ?? -1);
      }
    });
  }, [
    cardTags,
    firstOwnerOnly,
    formFilter,
    hideSealed,
    inSeasonOnly,
    poolMode,
    searchQuery,
    sortBy,
    sourceCards,
    tagFilter,
    unlockedOnly,
    vaultContextBySlug,
  ]);

  const firstOwnerCount = useMemo(() => sourceCards.filter((c) => c.isFirstOwner).length, [sourceCards]);
  const sellable = useMemo(
    () => countSellable(sourceCards, (c) => vaultContext(c).locked === true),
    [sourceCards, vaultContextBySlug],
  );
  // The Vault filter and the tags do nothing for Set cards.
  const activeFilterCount = [
    formFilter !== "all" && !(formFilter === "seal" && poolMode === "common"),
    inSeasonOnly,
    firstOwnerOnly,
    unlockedOnly,
    poolMode === "pro" && tagFilter !== "all",
  ].filter(Boolean).length;
  const clearFilters = () => {
    setSearchQuery("");
    setFormFilter("all");
    setTagFilter("all");
    setInSeasonOnly(false);
    setFirstOwnerOnly(false);
    setUnlockedOnly(false);
  };
  // Building 1,000 cards at once froze the panel for a moment on every visit.
  const listKey = [poolMode, rarity, sortBy, searchQuery, formFilter, tagFilter, inSeasonOnly, firstOwnerOnly, unlockedOnly, hideSealed].join("|");
  const [more, setMore] = useState({ key: "", steps: 1 });
  const steps = more.key === listKey ? more.steps : 1;
  const shown = steps * CARDS_PER_STEP;
  const poolLabel = poolMode === "common" ? "Set" : rarityMeta.label;

  const handleExportCsv = () => {
    if (filteredAndSorted.length === 0) return;
    const headers = [
      "Player",
      "Team",
      "Rarity",
      "Season",
      "Edition",
      "Ownership",
      "Stars",
      "L10",
      "L5",
      "Proj",
      `Lowest Ask (${currency})`,
      `Fast Sell -3% (${currency})`,
      `Auction Bid (${currency})`,
      "Locked In Lineup",
      "Card URL",
    ];
    const rows = filteredAndSorted.map((c) => {
      const ask =
        typeof c.lowestAskCents === "number"
          ? (c.lowestAskCents / 100).toFixed(2)
          : "";
      const fastSell =
        typeof c.lowestAskCents === "number"
          ? ((c.lowestAskCents * 0.97) / 100).toFixed(2)
          : "";
      const bid =
        typeof c.auctionBidCents === "number"
          ? (c.auctionBidCents / 100).toFixed(2)
          : "";
      return [
        escapeCsvCell(c.playerName),
        escapeCsvCell(c.teamName ?? ""),
        escapeCsvCell(c.rarity),
        escapeCsvCell(c.seasonYear),
        escapeCsvCell(c.cardEditionName ?? "classic"),
        escapeCsvCell(c.isFirstOwner ? "1ST" : "2ND"),
        escapeCsvCell(c.starCost),
        escapeCsvCell(c.l10?.toFixed(1) ?? ""),
        escapeCsvCell(c.l5?.toFixed(1) ?? ""),
        escapeCsvCell(c.sorareClassicProjected?.toFixed(1) ?? ""),
        escapeCsvCell(ask),
        escapeCsvCell(fastSell),
        escapeCsvCell(bid),
        escapeCsvCell((c.openedLineupIds?.length ?? 0) > 0 || vaultContext(c).locked ? "Yes" : "No"),
        escapeCsvCell(`${SORARE_NBA_CARD_URL}/${c.slug}`),
      ].join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sorare-${gallery?.username ?? "gallery"}-${poolMode}-${rarity}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!gallery && !isLoading) {
    return (
      <div className="rounded-2xl border border-white/8 bg-card p-6 text-center">
        <Layers className="mx-auto mb-2.5 h-7 w-7 text-amber-400" />
        <h2 className="jam-heading-balance text-sm font-semibold text-slate-100">
          My {pool === "common" ? "Set" : rarityMeta.label} cards
        </h2>
        <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
          {hasUsername
            ? "See what your cards are worth, which ones are in form and which extra copies you can let go."
            : "Enter your Sorare username at the top to see your cards here."}
        </p>
        {hasUsername && (
          <button
            type="button"
            onClick={onRefreshGallery}
            className="mt-3.5 rounded-xl jam-btn-primary px-4 py-1.5 text-xs font-semibold text-slate-950 shadow-sm"
          >
            Load my cards
          </button>
        )}
      </div>
    );
  }

  const duplicates = (
    <div id="sec-g-duplicates">
      <DuplicateAdvisorSection gallery={gallery} currency={currency} pool={pool} />
    </div>
  );

  return (
    <div className="space-y-3">
      <JumpBar
        items={[
          ...(poolMode === "pro" ? [{ id: "sec-g-portfolio", label: "Portfolio" }] : []),
          ...(poolMode === "common" ? [{ id: "sec-g-duplicates", label: "Duplicates" }] : []),
          { id: "sec-g-cards", label: "Cards" },
          ...(poolMode === "pro" ? [{ id: "sec-g-duplicates", label: "Duplicates" }] : []),
          ...(poolMode === "pro" ? [{ id: "sec-g-vault", label: "Vault" }] : []),
        ]}
      />

      {poolMode === "pro" && gallery && (
        <div id="sec-g-portfolio">
          <PortfolioTrackerSection
            username={gallery.username}
            rarity={rarity}
            currency={currency}
            cards={gallery.cards}
            floorsCurrency={gallery.floorsCurrency}
            fxEurToUsd={gallery.fxEurToUsd}
            selectedPricePlayer={selectedPricePlayer}
            onPnlLoaded={onPnlLoaded}
            onGalleryUpdated={onGalleryUpdated}
          />
        </div>
      )}

      {/* Set: scrapping extra copies is the main job here, so it comes first. */}
      {poolMode === "common" && duplicates}

      <div id="sec-g-cards" className="space-y-2 rounded-2xl border border-white/8 bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          {pool === undefined ? (
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/8 bg-inset p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setPoolMode("pro")}
              aria-pressed={poolMode === "pro"}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                poolMode === "pro"
                  ? "bg-sky-500/20 text-sky-100"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Pro ({rarityMeta.shortLabel})
            </button>
            <button
              type="button"
              onClick={() => setPoolMode("common")}
              aria-pressed={poolMode === "common"}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                poolMode === "common"
                  ? "bg-sky-500/20 text-sky-100"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Set
            </button>
          </div>
          ) : (
            <span className={`jam-chip ${pool === "common" ? "jam-chip-set" : "jam-chip-info"}`}>
              {`${poolLabel} cards`}
            </span>
          )}

          <div className="flex items-center gap-1">
            {poolMode === "pro" && (
              <button
                type="button"
                disabled={isPricingGallery || sourceCards.length === 0}
                onClick={onPriceGallery}
                className="inline-flex items-center gap-1 rounded-xl border border-sky-200/60 jam-btn-primary px-2.5 py-1 text-[11px] font-semibold text-slate-950 disabled:opacity-50"
              >
                {isPricingGallery ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Tag className="h-3 w-3" />
                )}
                Load prices
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredAndSorted.length === 0}
              className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-inset px-2 py-1 text-[11px] text-slate-300 hover:border-white/25 disabled:opacity-50"
              title="Export gallery to CSV"
            >
              <Download className="h-3 w-3" />
              CSV
            </button>
            <button
              type="button"
              disabled={isLoading}
              onClick={onRefreshGallery}
              className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-inset p-1.5 text-slate-300 hover:border-amber-400/40 disabled:opacity-50"
              title="Refresh gallery from Sorare"
              aria-label="Refresh gallery"
            >
              <RefreshCw className={`h-3 w-3 ${isLoading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {gallery && (
          <p className="text-[11px] text-slate-400">
            <span className="font-semibold text-slate-100">{sourceCards.length} cards</span>, {firstOwnerCount} first-owner
            {poolMode === "pro" && (
              <>
                . <span className="font-semibold text-slate-100">{sellable.free} free to sell</span> (
                {sellable.inLineups} in lineups, {sellable.sealed} sealed)
              </>
            )}
          </p>
        )}
        {gallery && <PartialCardsNote gallery={gallery} pool={poolMode === "common" ? "common" : "pro"} />}

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search player, team, edition"
            aria-label="Search your cards"
            className="min-w-[120px] flex-1 rounded-xl border border-white/8 bg-inset px-2.5 py-1 text-xs text-slate-100 placeholder-slate-400 focus:border-sky-400"
          />
          <select
            value={sortBy}
            aria-label="Sort gallery by"
            onChange={(e) => setSortBy(e.target.value as GallerySortBy)}
            className="rounded-xl border border-white/8 bg-inset px-2 py-1 text-[11px] font-medium text-slate-200 focus:border-sky-400"
          >
            <option value="stars_desc">Most stars</option>
            <option value="l10_desc">Best last 10 games</option>
            <option value="l5_desc">Best last 5 games</option>
            <option value="form_hot">Rising form</option>
            <option value="form_cold">Falling form</option>
            <option value="proj_edge">Predicted above average</option>
            {poolMode === "pro" && (
              <>
                <option value="ask_desc">Highest price</option>
                <option value="ask_asc">Lowest price</option>
                <option value="sell_priority">Best to sell first</option>
              </>
            )}
          </select>
        </div>

        {/* In its own box: the Cards jump link would unfold a fold that sits directly in the section. */}
        <div>
          <details className="cascade-section text-[11px]">
            <summary className="flex min-h-6 cursor-pointer items-center justify-between gap-2 text-slate-300">
              <span className="inline-flex items-center gap-1 font-medium">
                <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-sky-400" />
                Filters{activeFilterCount > 0 && <span className="text-sky-300"> ({activeFilterCount} on)</span>}
              </span>
              <span className="text-slate-400">
                Showing {filteredAndSorted.length} of {sourceCards.length}
              </span>
            </summary>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {(
                [
                  ["hot", `In form (${formCounts.hot})`],
                  ["cold", `Out of form (${formCounts.cold})`],
                  ["proj", `Predicted above average (${formCounts.proj})`],
                  ["shift", `Stars may change (${formCounts.shift})`],
                  ...(poolMode === "pro" ? [["seal", `Good to seal (${formCounts.seal})`]] : []),
                ] as Array<[typeof formFilter, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFormFilter((v) => (v === id ? "all" : id))}
                  aria-pressed={formFilter === id}
                  className={chipClass(formFilter === id)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setInSeasonOnly((v) => !v)}
                aria-pressed={inSeasonOnly}
                className={chipClass(inSeasonOnly)}
              >
                {SEASON_SHORT} only
              </button>
              <button
                type="button"
                onClick={() => setFirstOwnerOnly((v) => !v)}
                aria-pressed={firstOwnerOnly}
                className={chipClass(firstOwnerOnly)}
              >
                First-owner only
              </button>
              <button
                type="button"
                onClick={() => setUnlockedOnly((v) => !v)}
                aria-pressed={unlockedOnly}
                className={chipClass(unlockedOnly)}
              >
                Not in a lineup
              </button>
              {poolMode === "pro" &&
                CARD_TAG_VALUES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTagFilter((prev) => (prev === t ? "all" : t))}
                    aria-pressed={tagFilter === t}
                    className={
                      tagFilter === t ? `${FILTER_CHIP} ${CARD_TAG_META[t].activeClass}` : chipClass(false)
                    }
                  >
                    Tag: {CARD_TAG_META[t].label} ({tagCounts[t]})
                  </button>
                ))}
              {sealedCount > 0 && (
                <label className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-lg border border-white/8 bg-inset px-2 py-0.5 font-medium text-slate-300">
                  <input
                    type="checkbox"
                    checked={hideSealed}
                    onChange={(e) => toggleHideSealed(e.target.checked)}
                    className="h-3 w-3 accent-sky-400"
                  />
                  Hide sealed ({sealedCount})
                </label>
              )}
            </div>
          </details>
        </div>
      </div>

      {/* 2-Player Head-to-Head Compare Matrix */}
      <HeadToHeadCompareBox
        cards={sourceCards.filter((c) => compareSlugs.includes(c.slug))}
        currency={currency}
        scheduleByTeam={gallery?.scheduleByTeam}
        gamesPerTeam={gallery?.gamesPerTeam}
        onRemove={(slug) =>
          setCompareSlugs((prev) => prev.filter((s) => s !== slug))
        }
        onClear={() => setCompareSlugs([])}
      />

      {filteredAndSorted.length === 0 && !isLoading && (
        <div className="rounded-2xl border border-white/8 bg-card p-4 text-center text-xs text-slate-300">
          {sourceCards.length === 0 ? (
            <p>You have no {poolLabel} cards yet.</p>
          ) : searchQuery.trim() || activeFilterCount > 0 ? (
            <>
              <p>No cards match these filters.</p>
              <button
                type="button"
                onClick={clearFilters}
                className="jam-btn-secondary mt-2 rounded-lg px-3 py-1 text-[11px] font-semibold"
              >
                Clear filters
              </button>
            </>
          ) : (
            <>
              <p>All your {poolLabel} cards are sealed in the Vault.</p>
              <button
                type="button"
                onClick={() => toggleHideSealed(false)}
                className="jam-btn-secondary mt-2 rounded-lg px-3 py-1 text-[11px] font-semibold"
              >
                Show sealed cards
              </button>
            </>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 gap-1.5 xl:grid-cols-2">
        {filteredAndSorted.slice(0, shown).map((c) => {
          const posLabel =
            c.positions.map((p) => NBA_POSITION_LABELS[p]).join("/") || "--";
          const isLocked = (c.openedLineupIds?.length ?? 0) > 0 || vaultContext(c).locked === true;
          const isRookie = c.cardEditionName === "rookie";
          const hasAsk =
            typeof c.lowestAskCents === "number" && c.lowestAskCents > 0;
          const fastSell = hasAsk
            ? Math.round((c.lowestAskCents ?? 0) * 0.97)
            : null;
          const formDelta = getFormDelta(c);
          const projEdge = getProjEdge(c);
          const projScore =
            c.sorareClassicProjected ?? c.sorareDailyProjected ?? null;
          const isOnFire = formDelta !== null && formDelta >= 3.5;
          const isCold = formDelta !== null && formDelta <= -3.5;
          const tierShift = starShift(c);
          const cardInjury = gallery?.injuriesByName?.[normalizePlayerName(c.playerName)];
          const isInjured = Boolean(cardInjury && cardInjury.status !== "ACTIVE");
          const depressedTier = detectDepressedStarTier(c, isInjured);
          const vaultAdvice = evaluateVaultVsSellRoi(c, vaultContext(c));
          const showVaultBadge =
            !c.inSeasonEligible &&
            (c.openedLineupIds?.length ?? 0) === 0 &&
            (vaultAdvice.action === "SEAL_VAULT" ||
              vaultAdvice.action === "SELL_CASH");

          return (
            <PlayerCardRow
              key={c.slug}
              stackActions
              playerName={c.playerName}
              teamSlug={c.teamSlug}
              teamName={c.teamName}
              rarity={c.rarity}
              pictureUrl={c.pictureUrl}
              leftBadge={
                <div className="flex min-w-[22px] items-center justify-center">
                  <StarRatingBadge
                    stars={c.starCost}
                    mode={starDisplayMode}
                    variant="row_badge"
                    est={c.starSource !== "live"}
                    title={
                      depressedTier
                        ? `${c.starCost}★ live Sorare rating (temporarily dropped from ~${depressedTier.healthyStars}★ L10 due to injury/DNP)`
                        : c.starSource === "live"
                          ? `${c.starCost}★ live star rating from Sorare`
                          : `${c.starCost}★ estimated from L10 (Sorare rating not loaded)`
                    }
                  />
                </div>
              }
              portraitBadge={
                poolMode === "pro" && cardTags[c.slug] ? (
                  <span
                    className={`pointer-events-none absolute -bottom-1.5 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full border px-1.5 py-[1px] text-[11px] font-extrabold uppercase leading-none tracking-wider shadow-md ring-2 ring-inset ${CARD_TAG_META[cardTags[c.slug]].portraitClass}`}
                  >
                    {CARD_TAG_META[cardTags[c.slug]].label}
                  </span>
                ) : undefined
              }
              statusBadge={
                <div className="flex flex-wrap items-center gap-1">
                  {isInactiveThisSeason(c) && (
                    <span
                      className="rounded border border-slate-500/50 bg-slate-600/30 px-1 text-[11px] font-bold text-slate-300"
                      title="No NBA games this season: L10 / L5 are from last season, so he is left out of lineup suggestions."
                    >
                      No games this season
                    </span>
                  )}
                  {depressedTier && (
                    <span
                      className="rounded border border-amber-400/45 bg-amber-500/15 px-1 text-[11px] font-bold text-amber-200"
                      title="Sorare temporarily drops injured players' live tier and Set scrap payout (e.g. 1★ / 5E) until they return. Hold duplicates until healthy."
                    >
                      Temp {depressedTier.liveStars}★ (norm ~{depressedTier.healthyStars}★)
                    </span>
                  )}
                  {isOnFire && (
                    <span className="inline-flex items-center gap-0.5 rounded border border-amber-400/45 bg-amber-400/20 px-1 text-[11px] font-bold text-amber-200">
                      <Flame className="h-2.5 w-2.5" />
                      +{formDelta}
                    </span>
                  )}
                  {isCold && (
                    <span className="inline-flex items-center gap-0.5 rounded border border-rose-400/40 bg-rose-500/15 px-1 text-[11px] font-bold text-rose-200">
                      <Snowflake className="h-2.5 w-2.5" />
                      {formDelta}
                    </span>
                  )}
                  {projEdge !== null && projEdge >= 3.0 && (
                    <span className="rounded border border-emerald-400/35 bg-emerald-500/15 px-1 text-[11px] font-semibold text-emerald-200">
                      Proj +{projEdge}
                    </span>
                  )}
                  {tierShift.label && (
                    <span
                      className={`rounded border px-1 text-[11px] font-semibold ${
                        tierShift.direction === "value_lock"
                          ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                          : "border-sky-400/40 bg-sky-500/15 text-sky-200"
                      }`}
                    >
                      {tierShift.label}
                    </span>
                  )}
                  {showVaultBadge && (
                    <span
                      className={`inline-flex items-center gap-0.5 rounded border px-1 text-[11px] font-semibold ${
                        vaultAdvice.action === "SELL_CASH"
                          ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                          : "border-violet-400/40 bg-violet-500/15 text-violet-200"
                      }`}
                      title={vaultAdvice.reason}
                    >
                      {vaultAdvice.action === "SELL_CASH" ? (
                        <Banknote className="h-2.5 w-2.5" />
                      ) : (
                        <Lock className="h-2.5 w-2.5" />
                      )}
                      <span>
                        {vaultAdvice.label.replace(/^[\p{Extended_Pictographic}\uFE0F]+\s*/u, "")}
                      </span>
                    </span>
                  )}
                  {c.isFirstOwner && (
                    <span className="rounded border border-emerald-400/35 bg-emerald-500/15 px-1 text-[11px] font-bold text-emerald-300">
                      1ST
                    </span>
                  )}
                  {isRookie && (
                    <span className="rounded border border-violet-400/35 bg-violet-500/15 px-1 text-[11px] font-semibold text-violet-200">
                      {QUEST_LABEL.draft}
                    </span>
                  )}
                  {isLocked && (
                    <span
                      className="inline-flex items-center gap-0.5 rounded border border-sky-400/35 bg-sky-500/15 px-1 text-[11px] font-semibold text-sky-200"
                      title="Currently placed in an open Sorare Pro lineup"
                    >
                      <Lock className="h-2.5 w-2.5" />
                      Lineup
                    </span>
                  )}
                </div>
              }
              subline={
                <>
                  <span>{formatCardSeasonLabel(c.seasonYear, c.inSeasonEligible)}</span>
                  <span>• {posLabel}</span>
                  {hasAsk && <span>• L10 {c.l10?.toFixed(1) ?? "--"}</span>}
                  {c.l5 !== null && (
                    <span className={isCold ? "text-rose-300" : "text-emerald-300"}>
                      • L5 {c.l5.toFixed(1)}
                    </span>
                  )}
                  {projScore !== null && (
                    <span className="text-sky-300">
                      • Proj {projScore.toFixed(1)}
                    </span>
                  )}
                </>
              }
              heroRight={
                hasAsk ? (
                  <span className="text-amber-300">
                    {formatMoney(c.lowestAskCents, currency)}
                  </span>
                ) : (
                  <span className="text-slate-200">
                    {c.l10 !== null ? c.l10.toFixed(1) : "--"} L10
                  </span>
                )
              }
              subRight={
                fastSell !== null ? (
                  <span className="text-emerald-300">
                    Fast Sell ~{formatMoney(fastSell, currency)}
                  </span>
                ) : typeof c.auctionBidCents === "number" ? (
                  <span className="text-sky-300">
                    Bid {formatMoney(c.auctionBidCents, currency)}
                  </span>
                ) : (
                  <span>+{Math.round((c.powerMultiplier - 1) * 100)}% Boost</span>
                )
              }
              actionRight={
                <div className="flex items-center gap-1">
                  {poolMode === "pro" && onSetCardTag && (
                    <div
                      className="relative"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setOpenTagPickerSlug((prev) => (prev === c.slug ? null : c.slug))
                        }
                        className={`rounded-lg border px-1.5 py-1 text-[11px] font-bold transition ${
                          cardTags[c.slug]
                            ? CARD_TAG_META[cardTags[c.slug]].activeClass
                            : "border-white/10 bg-card text-slate-400 hover:text-slate-200"
                        }`}
                        title="Choose card tag (Keep / Sell / Core / Trade)"
                        aria-label={`Tag ${c.playerName}`}
                        aria-expanded={openTagPickerSlug === c.slug}
                      >
                        {cardTags[c.slug] ? CARD_TAG_META[cardTags[c.slug]].shortLabel : "Tag"}
                      </button>
                      {openTagPickerSlug === c.slug && (
                        <div
                          role="menu"
                          className="absolute right-0 top-full z-30 mt-1 flex min-w-[108px] flex-col gap-0.5 rounded-xl border border-white/15 bg-inset/95 p-1.5 shadow-xl backdrop-blur-md"
                        >
                          <div className="px-2 pb-1 pt-0.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                            Card Tag
                          </div>
                          {CARD_TAG_VALUES.map((tagVal) => {
                            const activeTag = cardTags[c.slug] === tagVal;
                            const dotColor =
                              tagVal === "keep"
                                ? "bg-emerald-400"
                                : tagVal === "sell"
                                  ? "bg-rose-400"
                                  : tagVal === "core"
                                    ? "bg-sky-400"
                                    : "bg-amber-400";
                            return (
                              <button
                                key={tagVal}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  onSetCardTag(c.slug, activeTag ? null : tagVal);
                                  setOpenTagPickerSlug(null);
                                }}
                                className={`flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-left text-[11px] font-semibold transition ${
                                  activeTag
                                    ? CARD_TAG_META[tagVal].activeClass
                                    : "border-transparent text-slate-200 hover:bg-white/10 hover:text-white"
                                }`}
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
                                  <span>{CARD_TAG_META[tagVal].label}</span>
                                </span>
                                {activeTag && <span className="text-[11px]">✓</span>}
                              </button>
                            );
                          })}
                          {cardTags[c.slug] && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                onSetCardTag(c.slug, null);
                                setOpenTagPickerSlug(null);
                              }}
                              className="mt-0.5 border-t border-white/10 px-2 py-1 text-left text-[11px] font-semibold text-rose-300 hover:bg-rose-500/15"
                            >
                              Clear Tag
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  {poolMode === "pro" && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedPricePlayer({
                          playerSlug: c.playerSlug,
                          playerName: c.playerName,
                        })
                      }
                      className="rounded-lg border border-white/10 bg-card p-1 text-slate-400 hover:border-sky-400/40 hover:text-sky-200"
                      title="View recent Sorare sale price history chart"
                      aria-label={`Price history for ${c.playerName}`}
                    >
                      <LineChart className="h-3 w-3" />
                    </button>
                  )}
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
                  <button
                    type="button"
                    onClick={() =>
                      void openInActiveTab(`${SORARE_NBA_CARD_URL}/${c.slug}`)
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-white/8 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-amber-400/20 hover:text-amber-200"
                    title="Open this card on sorare.com"
                  >
                    {poolMode === "common" ? "Open" : "Sell"}
                    <ExternalLink className="h-2.5 w-2.5" />
                  </button>
                </div>
              }
            />
          );
        })}
      </div>

      {filteredAndSorted.length > shown && (
        <button
          type="button"
          onClick={() => setMore({ key: listKey, steps: steps + 1 })}
          className="jam-btn-secondary w-full rounded-xl px-3 py-2 text-xs font-semibold"
        >
          Show {Math.min(CARDS_PER_STEP, filteredAndSorted.length - shown)} more ({shown} of {filteredAndSorted.length})
        </button>
      )}

      {poolMode === "pro" && duplicates}

      {/* Sorare has no Common Vault: the sealing guide is for Pro cards only. */}
      {gallery && poolMode === "pro" && (
        <div id="sec-g-vault" className="space-y-2">
        <VaultGuide
          cards={gallery.cards}
          candidates={gallery.cards.filter((c) => !c.sealed && isSealCandidate(c, vaultContext(c)))}
        />
        {unsealResealOpps.length > 0 && (
          <div className="rounded-2xl border border-violet-400/25 bg-card p-2.5 text-[11px]">
            <div className="font-semibold text-violet-200">Worth more Sealing Points now</div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Unseal and seal these again to gain points. You can unseal 1 card per rarity every {unsealCooldownDays()} days.
            </p>
            <div className="mt-1.5 space-y-1">
              {unsealResealOpps.slice(0, 5).map((opp) => (
                <div
                  key={opp.cardSlug}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/6 bg-inset px-2 py-1 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-100">
                      {opp.playerName}{" "}
                      <span className="text-[11px] font-normal text-slate-400">
                        ({opp.rarity.replace("_", " ")})
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-slate-400">
                      {opp.baselineSp} points when sealed, {opp.liveSp} now
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    {opp.status === "PROFIT_READY" ? (
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] font-bold text-emerald-300">
                        +{opp.netSpGain} points, ready
                      </span>
                    ) : (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-bold text-amber-200">
                        +{opp.netSpGain} points, in {opp.cooldownDaysLeft} days
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        </div>
      )}
    </div>
  );
}
