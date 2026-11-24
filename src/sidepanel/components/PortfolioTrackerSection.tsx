import {
  Activity,
  Award,
  Camera,
  ChevronDown,
  ChevronUp,
  Download,
  Info,
  Layers,
  LineChart,
  RefreshCw,
  Shield,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  bucketChartPoints,
  buildHistoricalCostTimeline,
  buildPortfolioHoldingsCsv,
  computePortfolioHealth,
  computePortfolioPnl,
  computeRarityBreakdown,
  convertCardPriceCents,
  convertCurrencyCents,
  DEFAULT_EUR_TO_USD,
  filterPriceHistoryByRange,
  resolvePortfolioBucket,
  summarizePortfolioSeries,
  type BucketedChartPoint,
  type ResolvedPortfolioBucket,
} from "../../calculators/portfolioMath";
import { getActiveNbaSeasonYear } from "../../shared/constants";
import type {
  CardAcquisitionType,
  Currency,
  GalleryCard,
  PlayerPricePoint,
  PortfolioBucketGranularity,
  PortfolioPnlResult,
  PortfolioRarityScope,
  PortfolioSnapshot,
  PortfolioTimeRange,
  Rarity,
} from "../../shared/types";
import {
  fetchPlayerPriceHistory,
  fetchPortfolioPnl,
  getPortfolioSnapshots,
  recordPortfolioSnapshotNow,
} from "../api";
import { formatMoney } from "../utils/format";

interface PortfolioTrackerSectionProps {
  username: string;
  rarity: Rarity;
  currency: Currency;
  cards: GalleryCard[];
  floorsCurrency?: Currency;
  fxEurToUsd?: number;
  selectedPricePlayer?: { playerSlug: string; playerName: string } | null;
  onPnlLoaded?: (pnl: PortfolioPnlResult) => void;
}

const RARITY_STYLES: Record<
  Rarity,
  { short: string; bar: string; dot: string; text: string; pill: string }
> = {
  limited: {
    short: "Lim",
    bar: "bg-amber-400",
    dot: "bg-amber-400",
    text: "text-amber-300",
    pill: "border-amber-400/35 bg-amber-500/15 text-amber-200",
  },
  rare: {
    short: "Rare",
    bar: "bg-rose-400",
    dot: "bg-rose-400",
    text: "text-rose-300",
    pill: "border-rose-400/35 bg-rose-500/15 text-rose-200",
  },
  super_rare: {
    short: "SR",
    bar: "bg-sky-400",
    dot: "bg-sky-400",
    text: "text-sky-300",
    pill: "border-sky-400/35 bg-sky-500/15 text-sky-200",
  },
  unique: {
    short: "Uniq",
    bar: "bg-violet-400",
    dot: "bg-violet-400",
    text: "text-violet-300",
    pill: "border-violet-400/35 bg-violet-500/15 text-violet-200",
  },
};

const ACQ_LABELS: Record<CardAcquisitionType, string> = {
  auction: "Auction",
  instant_buy: "Instant",
  trade: "Trade",
  reward: "Reward",
  craft: "Craft",
  unknown: "Unknown",
};

const BUCKET_LABELS: Record<ResolvedPortfolioBucket, string> = {
  hour: "Hourly",
  day: "Daily",
  week: "Weekly",
  month: "Monthly",
  year: "Yearly",
};

function formatShortDate(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      month: "short",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

function SvgTimeSeriesChart({
  points,
  currency,
  strokeColor = "#34d399",
  gradientTopColor = "rgba(52, 211, 153, 0.34)",
  gradientBottomColor = "rgba(52, 211, 153, 0.02)",
  ariaLabel = "Portfolio value chart",
}: {
  points: BucketedChartPoint[];
  currency: Currency;
  strokeColor?: string;
  gradientTopColor?: string;
  gradientBottomColor?: string;
  ariaLabel?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const gradId = useId().replace(/:/g, "_");

  if (points.length === 0) {
    return (
      <div className="flex h-24 items-center justify-center rounded-xl border border-white/6 bg-[#090d16] text-[10.5px] text-slate-500">
        No chart points recorded yet.
      </div>
    );
  }

  const w = 320;
  const h = 100;
  const padX = 12;
  const padY = 12;
  const values = points.map((p) => p.valueCents);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const valSpan = Math.max(1, maxVal - minVal);

  const minTs = points[0].timestampMs;
  const maxTs = points[points.length - 1].timestampMs;
  const tsSpan = Math.max(0, maxTs - minTs);

  const pts = points.map((p, i) => {
    const xRatio =
      points.length === 1
        ? 0.5
        : tsSpan > 0
          ? (p.timestampMs - minTs) / tsSpan
          : i / (points.length - 1);
    const x = padX + xRatio * (w - padX * 2);
    const y = h - padY - ((p.valueCents - minVal) / valSpan) * (h - padY * 2);
    return { ...p, x, y };
  });

  const linePath = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${(h - padY).toFixed(1)} L${pts[0].x.toFixed(1)},${(h - padY).toFixed(1)} Z`;

  const activeIdx =
    hoverIdx !== null && hoverIdx < pts.length ? hoverIdx : pts.length - 1;
  const activePt = pts[activeIdx];
  const midY = padY + (h - padY * 2) / 2;

  // Build up to 4 non-overlapping X-axis tick labels.
  const xTicks: Array<{ idx: number; label: string }> = [];
  if (pts.length === 1) {
    xTicks.push({ idx: 0, label: pts[0].tickLabel });
  } else if (pts.length <= 4) {
    pts.forEach((p, idx) => xTicks.push({ idx, label: p.tickLabel }));
  } else {
    const step = (pts.length - 1) / 3;
    const picks = [0, Math.round(step), Math.round(step * 2), pts.length - 1];
    const seen = new Set<number>();
    for (const idx of picks) {
      if (!seen.has(idx)) {
        seen.add(idx);
        xTicks.push({ idx, label: pts[idx].tickLabel });
      }
    }
  }

  const handleSvgMouseMove = (ev: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg || pts.length <= 1) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((ev.clientX - rect.left) / rect.width) * w;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < pts.length; i += 1) {
      const d = Math.abs(pts[i].x - svgX);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    setHoverIdx(bestIdx);
  };

  return (
    <div className="rounded-xl border border-white/8 bg-[#090d16] p-2.5">
      <div className="mb-1 flex items-center justify-between gap-2 text-[10px]">
        <span className="truncate text-slate-400">{activePt?.tooltipLabel}</span>
        <span className="shrink-0 font-semibold tabular-nums text-slate-100">
          {activePt ? formatMoney(activePt.valueCents, currency) : "--"}
        </span>
      </div>
      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${w} ${h}`}
          className="h-24 w-full cursor-crosshair overflow-visible"
          role="img"
          aria-label={ariaLabel}
          onMouseMove={handleSvgMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={gradientTopColor} />
              <stop offset="100%" stopColor={gradientBottomColor} />
            </linearGradient>
          </defs>
          <line
            x1={padX}
            y1={padY}
            x2={w - padX}
            y2={padY}
            stroke="rgba(148,163,184,0.12)"
            strokeDasharray="3 3"
          />
          <line
            x1={padX}
            y1={midY}
            x2={w - padX}
            y2={midY}
            stroke="rgba(148,163,184,0.08)"
            strokeDasharray="3 3"
          />
          <line
            x1={padX}
            y1={h - padY}
            x2={w - padX}
            y2={h - padY}
            stroke="rgba(148,163,184,0.12)"
            strokeDasharray="3 3"
          />
          {activePt && (
            <line
              x1={activePt.x}
              y1={padY}
              x2={activePt.x}
              y2={h - padY}
              stroke="rgba(226,232,240,0.24)"
              strokeDasharray="2 2"
            />
          )}
          <path d={areaPath} fill={`url(#${gradId})`} />
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {pts.map((p, idx) => (
            <g key={`${p.bucketKey}-${idx}`}>
              {activeIdx === idx && (
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={6.5}
                  fill="none"
                  stroke={strokeColor}
                  strokeOpacity={0.35}
                  strokeWidth={2}
                />
              )}
              <circle
                cx={p.x}
                cy={p.y}
                r={hoverIdx === idx ? 4 : pts.length <= 16 ? 2.8 : 2}
                fill={hoverIdx === idx ? "#f8fafc" : strokeColor}
                className="pointer-events-none transition-all"
              />
            </g>
          ))}
        </svg>
        <div className="mt-1 flex items-center justify-between gap-1 text-[8.5px] tabular-nums text-slate-500">
          {xTicks.map((t) => (
            <span key={`${t.idx}-${t.label}`} className="truncate">
              {t.label}
            </span>
          ))}
        </div>
        <div className="mt-0.5 flex items-center justify-between text-[9px] tabular-nums text-slate-500">
          <span>Low {formatMoney(minVal, currency)}</span>
          <span>
            {points.length} dot{points.length === 1 ? "" : "s"}
          </span>
          <span>High {formatMoney(maxVal, currency)}</span>
        </div>
      </div>
    </div>
  );
}

export function PortfolioTrackerSection({
  username,
  rarity,
  currency,
  cards,
  floorsCurrency,
  fxEurToUsd,
  selectedPricePlayer,
  onPnlLoaded,
}: PortfolioTrackerSectionProps) {
  const [expanded, setExpanded] = useState(true);
  const [chartMode, setChartMode] = useState<"live" | "history">("live");
  const [range, setRange] = useState<PortfolioTimeRange>("week");
  const [bucketGranularity, setBucketGranularity] =
    useState<PortfolioBucketGranularity>("auto");
  const [snapshots, setSnapshots] = useState<PortfolioSnapshot[]>([]);
  const [snapshotting, setSnapshotting] = useState(false);

  const [pnlResult, setPnlResult] = useState<PortfolioPnlResult | null>(null);
  const [pnlLoading, setPnlLoading] = useState(false);
  const [pnlError, setPnlError] = useState<string | null>(null);
  const [excludeCurrentSeason, setExcludeCurrentSeason] = useState(false);

  const effectiveFx = pnlResult?.fxEurToUsd ?? fxEurToUsd ?? DEFAULT_EUR_TO_USD;
  const convertedCards = useMemo(
    () =>
      cards.map((c) => {
        const askSourceCurrency = c.lowestAskCurrency ?? floorsCurrency;
        const bidSourceCurrency = c.auctionBidCurrency ?? floorsCurrency;
        if (
          (!askSourceCurrency || askSourceCurrency === currency) &&
          (!bidSourceCurrency || bidSourceCurrency === currency)
        ) {
          return c;
        }
        return {
          ...c,
          lowestAskCents: convertCardPriceCents(
            c.lowestAskCents,
            askSourceCurrency,
            currency,
            effectiveFx,
          ),
          lowestAskCurrency:
            typeof c.lowestAskCents === "number" ? currency : c.lowestAskCurrency,
          auctionBidCents: convertCardPriceCents(
            c.auctionBidCents,
            bidSourceCurrency,
            currency,
            effectiveFx,
          ),
          auctionBidCurrency:
            typeof c.auctionBidCents === "number" ? currency : c.auctionBidCurrency,
        };
      }),
    [cards, floorsCurrency, currency, effectiveFx],
  );

  const rarityBreakdown = useMemo(
    () => computeRarityBreakdown(convertedCards),
    [convertedCards],
  );
  const [scope, setScope] = useState<PortfolioRarityScope>(() =>
    rarityBreakdown.activeRarityCount > 1 ? "all" : rarity,
  );
  const [scopeTouched, setScopeTouched] = useState(false);

  useEffect(() => {
    if (!scopeTouched) {
      setScope(rarityBreakdown.activeRarityCount > 1 ? "all" : rarity);
    }
  }, [rarity, rarityBreakdown.activeRarityCount, scopeTouched]);

  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [ledgerSort, setLedgerSort] = useState<"pnl" | "roi" | "floor" | "cost">("pnl");

  const [priceRange, setPriceRange] = useState<PortfolioTimeRange>("month");
  const [activePlayer, setActivePlayer] = useState<{
    playerSlug: string;
    playerName: string;
    rarity?: Rarity;
  } | null>(null);
  const [pricePoints, setPricePoints] = useState<PlayerPricePoint[]>([]);
  const [priceLoading, setPriceLoading] = useState(false);

  const activeSeasonYear = getActiveNbaSeasonYear();
  const matchingCards = useMemo(
    () =>
      scope === "all"
        ? convertedCards.filter((c) => c.rarity !== "common")
        : convertedCards.filter((c) => c.rarity === scope),
    [convertedCards, scope],
  );

  const liveFloorStats = useMemo(() => {
    let totalFloorCents = 0;
    let pricedCardCount = 0;
    for (const c of matchingCards) {
      const val = c.lowestAskCents ?? null;
      if (val !== null && val > 0) {
        totalFloorCents += val;
        pricedCardCount += 1;
      }
    }
    return { totalFloorCents, pricedCardCount, cardCount: matchingCards.length };
  }, [matchingCards]);

  const healthSummary = useMemo(
    () => computePortfolioHealth(matchingCards, 5),
    [matchingCards],
  );

  useEffect(() => {
    getPortfolioSnapshots()
      .then(setSnapshots)
      .catch(() => {});
  }, [scope, currency, liveFloorStats.totalFloorCents, liveFloorStats.pricedCardCount]);

  useEffect(() => {
    if (selectedPricePlayer) {
      setActivePlayer({ ...selectedPricePlayer, rarity });
      setExpanded(true);
    }
  }, [selectedPricePlayer, rarity]);

  useEffect(() => {
    if (!activePlayer) return;
    const priceRarity: Rarity =
      activePlayer.rarity ?? (scope === "all" ? rarity : scope);
    setPriceLoading(true);
    fetchPlayerPriceHistory(activePlayer.playerSlug, priceRarity, currency)
      .then(setPricePoints)
      .catch(() => setPricePoints([]))
      .finally(() => setPriceLoading(false));
  }, [activePlayer, scope, rarity, currency]);

  const series = useMemo(
    () => summarizePortfolioSeries(snapshots, scope, currency, range, undefined, effectiveFx),
    [snapshots, scope, currency, range, effectiveFx],
  );

  const scopedPnlRecords = useMemo(() => {
    if (!pnlResult) return null;
    const liveFloorBySlug = new Map<string, number>();
    for (const c of matchingCards) {
      if (typeof c.lowestAskCents === "number" && c.lowestAskCents > 0) {
        liveFloorBySlug.set(c.slug, c.lowestAskCents);
      }
    }
    const matchingSlugs = new Set(matchingCards.map((c) => c.slug));
    const relevant =
      pnlResult.rarity === scope
        ? pnlResult.records
        : pnlResult.records.filter((r) =>
            scope === "all"
              ? r.rarity !== "common"
              : r.rarity === scope && (matchingSlugs.size === 0 || matchingSlugs.has(r.cardSlug)),
          );
    return relevant.map((r) => {
      const liveFloor = liveFloorBySlug.get(r.cardSlug);
      const convertedAcquired = convertCardPriceCents(
        r.acquiredPriceCents,
        r.currency,
        currency,
        effectiveFx,
      );
      const convertedFloor = convertCardPriceCents(
        r.currentFloorCents,
        r.currency,
        currency,
        effectiveFx,
      );
      return {
        ...r,
        acquiredPriceCents: convertedAcquired,
        currentFloorCents: liveFloor !== undefined ? liveFloor : convertedFloor,
        currency,
      };
    });
  }, [pnlResult, matchingCards, scope, currency, effectiveFx]);

  const scopedSales = useMemo(() => {
    const allSales = pnlResult?.sales ?? [];
    const inScope =
      scope === "all"
        ? allSales.filter((s) => s.rarity !== "common")
        : allSales.filter((s) => s.rarity === scope);
    return inScope.map((s) => ({
      ...s,
      priceCents: convertCurrencyCents(s.priceCents, s.currency, currency, effectiveFx),
      currency,
    }));
  }, [pnlResult?.sales, scope, currency, effectiveFx]);

  const pnlSummary = useMemo(
    () =>
      scopedPnlRecords
        ? computePortfolioPnl(scopedPnlRecords, {
            excludeCurrentSeason,
            activeSeasonYear,
            sales: scopedSales,
          })
        : null,
    [scopedPnlRecords, excludeCurrentSeason, activeSeasonYear, scopedSales],
  );

  const historicalTimeline = useMemo(
    () =>
      scopedPnlRecords
        ? buildHistoricalCostTimeline(
            scopedPnlRecords,
            scopedSales,
            liveFloorStats.totalFloorCents,
            pnlResult?.accountCreatedAtMs,
          )
        : [],
    [scopedPnlRecords, scopedSales, liveFloorStats.totalFloorCents, pnlResult?.accountCreatedAtMs],
  );

  const resolvedBucket = useMemo(() => {
    if (chartMode === "history") {
      const span =
        historicalTimeline.length >= 2
          ? historicalTimeline[historicalTimeline.length - 1].timestampMs -
            historicalTimeline[0].timestampMs
          : 0;
      const effectiveRange: PortfolioTimeRange =
        bucketGranularity === "auto" ? "all" : range;
      return resolvePortfolioBucket(effectiveRange, bucketGranularity, span);
    }
    const span =
      series.points.length >= 2
        ? series.points[series.points.length - 1].capturedAtMs - series.points[0].capturedAtMs
        : 0;
    return resolvePortfolioBucket(range, bucketGranularity, span);
  }, [chartMode, historicalTimeline, series.points, range, bucketGranularity]);

  const bucketedLivePoints = useMemo(() => {
    const raw = series.points.map((p) => ({
      timestampMs: p.capturedAtMs,
      valueCents: p.totalFloorCents,
      cardCount: p.cardCount,
      pricedCardCount: p.pricedCardCount,
    }));
    return bucketChartPoints(raw, resolvedBucket, (item) => ({
      cardCount: item.cardCount,
      pricedCardCount: item.pricedCardCount,
      suffix: `${item.pricedCardCount}/${item.cardCount} priced`,
    }));
  }, [series.points, resolvedBucket]);

  const bucketedHistoryPoints = useMemo(() => {
    const raw = historicalTimeline.map((p) => ({
      timestampMs: p.timestampMs,
      valueCents: p.cumulativeCostCents,
      cardCount: p.cardCount,
      label: p.label,
      isLiveAnchor: Boolean(p.liveAnchorCents),
    }));
    return bucketChartPoints(raw, resolvedBucket, (item) => ({
      cardCount: item.cardCount,
      suffix: item.isLiveAnchor ? "Live Floor" : `${item.cardCount} cards cost`,
      isLiveAnchor: item.isLiveAnchor,
    }));
  }, [historicalTimeline, resolvedBucket]);

  const filteredPricePoints = useMemo(
    () => filterPriceHistoryByRange(pricePoints, priceRange),
    [pricePoints, priceRange],
  );

  const bucketedPricePoints = useMemo(() => {
    const span =
      filteredPricePoints.length >= 2
        ? filteredPricePoints[filteredPricePoints.length - 1].timestampMs -
          filteredPricePoints[0].timestampMs
        : 0;
    const playerBucket = resolvePortfolioBucket(priceRange, "auto", span);
    return bucketChartPoints(
      filteredPricePoints.map((p) => ({
        timestampMs: p.timestampMs,
        valueCents: p.priceCents,
        source: p.source,
      })),
      playerBucket,
      (item) => ({ suffix: item.source }),
    );
  }, [filteredPricePoints, priceRange]);

  const sortedLedgerRows = useMemo(() => {
    if (!pnlSummary) return [];
    const rows = [...pnlSummary.allHighlights];
    rows.sort((a, b) => {
      if (ledgerSort === "roi") {
        return (b.pnlPct ?? -1e9) - (a.pnlPct ?? -1e9);
      }
      if (ledgerSort === "floor") {
        return (b.currentFloorCents ?? -1) - (a.currentFloorCents ?? -1);
      }
      if (ledgerSort === "cost") {
        return b.acquiredPriceCents - a.acquiredPriceCents;
      }
      return (
        (b.pnlCents ?? -1e12) - (a.pnlCents ?? -1e12) ||
        (b.currentFloorCents ?? 0) - (a.currentFloorCents ?? 0)
      );
    });
    return rows;
  }, [pnlSummary, ledgerSort]);

  const handleSnapshotNow = async () => {
    if (liveFloorStats.pricedCardCount === 0) return;
    setSnapshotting(true);
    try {
      const next = await recordPortfolioSnapshotNow({
        totalFloorCents: liveFloorStats.totalFloorCents,
        cardCount: liveFloorStats.cardCount,
        pricedCardCount: liveFloorStats.pricedCardCount,
        rarity: scope,
        currency,
      });
      setSnapshots(next);
    } finally {
      setSnapshotting(false);
    }
  };

  const handleScanPnl = async () => {
    if (!username.trim()) return;
    setPnlLoading(true);
    setPnlError(null);
    try {
      const res = await fetchPortfolioPnl(username, scope, currency, true);
      setPnlResult(res);
      onPnlLoaded?.(res);
    } catch (err) {
      setPnlError(err instanceof Error ? err.message : "Failed to scan P&L history.");
    } finally {
      setPnlLoading(false);
    }
  };

  const handleExportCsv = () => {
    if (!scopedPnlRecords || scopedPnlRecords.length === 0) return;
    const csv = buildPortfolioHoldingsCsv(scopedPnlRecords, currency, 5);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sorare-portfolio-${username || "manager"}-${scope}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const rangeButtons: Array<{ id: PortfolioTimeRange; label: string }> = [
    { id: "24h", label: "24H" },
    { id: "day", label: "7D" },
    { id: "week", label: "30D" },
    { id: "month", label: "6M" },
    { id: "year", label: "1Y" },
    { id: "all", label: "ALL" },
  ];

  const bucketButtons: Array<{ id: PortfolioBucketGranularity; label: string }> = [
    { id: "auto", label: "Auto" },
    { id: "hour", label: "1H" },
    { id: "day", label: "1D" },
    { id: "week", label: "1W" },
    { id: "month", label: "1M" },
    { id: "year", label: "1Y" },
  ];

  const memberSinceLabel = pnlResult?.accountCreatedAtMs
    ? formatShortDate(pnlResult.accountCreatedAtMs)
    : null;
  const earliestAcqLabel = pnlSummary?.earliestAcquiredAtMs
    ? formatShortDate(pnlSummary.earliestAcquiredAtMs)
    : null;

  return (
    <section className="rounded-2xl border border-white/8 bg-[#111726] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-1.5 text-left"
        >
          <LineChart className="h-3.5 w-3.5 text-emerald-300" />
          <span className="text-xs font-semibold text-slate-100">
            Portfolio Value &amp; P&amp;L
          </span>
          <span className="rounded-full border border-emerald-400/25 bg-emerald-500/10 px-1.5 py-px text-[9.5px] font-semibold tabular-nums text-emerald-300">
            {liveFloorStats.pricedCardCount > 0
              ? formatMoney(liveFloorStats.totalFloorCents, currency)
              : `${liveFloorStats.cardCount} cards`}
          </span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
          )}
        </button>

        <div className="flex items-center gap-1">
          {scopedPnlRecords && scopedPnlRecords.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              title="Export scanned holdings & P&L to CSV"
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-200 hover:border-emerald-400/40"
            >
              <Download className="h-3 w-3 text-emerald-300" />
              CSV
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSnapshotNow()}
            disabled={snapshotting || liveFloorStats.pricedCardCount === 0}
            title="Save an intraday portfolio floor dot locally"
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-200 hover:border-emerald-400/40 disabled:opacity-40"
          >
            <Camera className="h-3 w-3 text-emerald-300" />
            Snap
          </button>
          <button
            type="button"
            onClick={() => void handleScanPnl()}
            disabled={pnlLoading || !username.trim()}
            title="Scan Sorare ownership, auction, trade & account history for P&L"
            className="inline-flex items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-200 hover:border-sky-300 disabled:opacity-40"
          >
            <RefreshCw className={`h-3 w-3 ${pnlLoading ? "animate-spin" : ""}`} />
            Scan P&amp;L
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-2.5 space-y-2.5">
          {/* Scope Selector: All Pro vs Individual Rarities */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setScopeTouched(true);
                  setScope("all");
                }}
                className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition ${
                  scope === "all"
                    ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-100"
                    : "border-white/10 bg-[#0b101b] text-slate-400 hover:text-slate-200"
                }`}
              >
                All Pro ({rarityBreakdown.totalProCards})
              </button>
              {rarityBreakdown.items.map((item) => {
                if (item.cardCount === 0 && scope !== item.rarity) return null;
                const st = RARITY_STYLES[item.rarity];
                return (
                  <button
                    key={item.rarity}
                    type="button"
                    onClick={() => {
                      setScopeTouched(true);
                      setScope(item.rarity);
                    }}
                    className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition ${
                      scope === item.rarity
                        ? st.pill
                        : "border-white/10 bg-[#0b101b] text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {st.short} ({item.cardCount})
                  </button>
                );
              })}
            </div>

            {memberSinceLabel && (
              <span className="text-[9.5px] text-slate-400">
                Member since {memberSinceLabel}
              </span>
            )}
          </div>

          {/* Rarity Allocation Breakdown Bar */}
          {rarityBreakdown.totalProCards > 0 &&
            (scope === "all" || rarityBreakdown.activeRarityCount > 1) && (
              <div className="rounded-xl border border-white/6 bg-[#0b101b] p-2">
                <div className="mb-1.5 flex items-center justify-between text-[10px]">
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-300">
                    <Layers className="h-3 w-3 text-emerald-300" />
                    Pro Rarity Mix
                  </span>
                  <span className="tabular-nums text-slate-400">
                    {rarityBreakdown.totalPricedCards}/{rarityBreakdown.totalProCards} priced
                  </span>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-900">
                  {rarityBreakdown.items.map((item) => {
                    if (item.sharePct <= 0) return null;
                    return (
                      <div
                        key={item.rarity}
                        style={{ width: `${Math.max(3, item.sharePct)}%` }}
                        title={`${item.label}: ${item.cardCount} cards (${item.sharePct}%)`}
                        className={`${RARITY_STYLES[item.rarity].bar} transition-all`}
                      />
                    );
                  })}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[9.5px]">
                  {rarityBreakdown.items
                    .filter((item) => item.cardCount > 0)
                    .map((item) => (
                      <span
                        key={item.rarity}
                        className="inline-flex items-center gap-1 text-slate-300"
                      >
                        <span
                          className={`inline-block h-1.5 w-1.5 rounded-full ${RARITY_STYLES[item.rarity].bar}`}
                        />
                        <span className="font-semibold">{RARITY_STYLES[item.rarity].short}</span>
                        <span className="tabular-nums text-slate-400">
                          {item.pricedCount > 0
                            ? `${formatMoney(item.totalFloorCents, currency)} (${item.sharePct}%)`
                            : `${item.cardCount}c`}
                        </span>
                      </span>
                    ))}
                </div>
              </div>
            )}

          {/* Chart Mode, Timeframe & Dot Granularity Controls */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 text-[10.5px]">
                <div className="flex items-center gap-0.5 rounded-lg border border-white/8 bg-[#0b101b] p-0.5">
                  <button
                    type="button"
                    onClick={() => setChartMode("live")}
                    className={`rounded px-1.5 py-0.5 text-[9.5px] font-semibold ${
                      chartMode === "live"
                        ? "bg-emerald-500/20 text-emerald-200"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Live Value
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode("history")}
                    className={`rounded px-1.5 py-0.5 text-[9.5px] font-semibold ${
                      chartMode === "history"
                        ? "bg-sky-500/20 text-sky-200"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Account History
                  </button>
                </div>

                {chartMode === "live" && series.points.length >= 2 && (
                  <span
                    className={`inline-flex items-center gap-0.5 font-semibold tabular-nums ${
                      series.deltaCents >= 0 ? "text-emerald-300" : "text-rose-300"
                    }`}
                  >
                    {series.deltaCents >= 0 ? (
                      <TrendingUp className="h-3 w-3" />
                    ) : (
                      <TrendingDown className="h-3 w-3" />
                    )}
                    {series.deltaCents >= 0 ? "+" : ""}
                    {formatMoney(series.deltaCents, currency)}
                    {series.deltaPct !== null
                      ? ` (${series.deltaPct >= 0 ? "+" : ""}${series.deltaPct}%)`
                      : ""}
                  </span>
                )}
              </div>

              {chartMode === "live" && (
                <div className="flex items-center gap-0.5 rounded-lg border border-white/8 bg-[#0b101b] p-0.5">
                  {rangeButtons.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setRange(b.id)}
                      className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                        range === b.id
                          ? "bg-emerald-500/20 text-emerald-200"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* CS2-Style Dot Interval Selector (Auto / 1H / 1D / 1W / 1M / 1Y) */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[9.5px]">
              <div className="flex items-center gap-1">
                <span className="text-slate-500">Dots:</span>
                <div className="flex items-center gap-0.5 rounded-lg border border-white/8 bg-[#0b101b] p-0.5">
                  {bucketButtons.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBucketGranularity(b.id)}
                      className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                        bucketGranularity === b.id
                          ? chartMode === "live"
                            ? "bg-emerald-500/20 text-emerald-200"
                            : "bg-sky-500/20 text-sky-200"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>
              <span className="text-slate-500">
                Bucket: <span className="font-semibold text-slate-300">{BUCKET_LABELS[resolvedBucket]}</span>
                {chartMode === "live" &&
                  series.highValueCents > 0 &&
                  series.drawdownFromHighPct !== null && (
                    <span className="ml-1.5 tabular-nums">
                      | Peak {formatMoney(series.highValueCents, currency)} (
                      {series.drawdownFromHighPct === 0
                        ? "ATH"
                        : `${series.drawdownFromHighPct}%`}
                      )
                    </span>
                  )}
              </span>
            </div>

            {chartMode === "live" ? (
              <>
                <SvgTimeSeriesChart
                  points={bucketedLivePoints}
                  currency={currency}
                />
                {series.points.length === 0 && (
                  <p className="mt-1 text-[10px] text-slate-500">
                    Click &quot;Load Live Floors&quot; then &quot;Snap&quot; (or let the hourly background tracker record from cache) to build your 1H/1D/1W/1M/1Y curve.
                  </p>
                )}
              </>
            ) : (
              <>
                <SvgTimeSeriesChart
                  points={bucketedHistoryPoints}
                  currency={currency}
                  strokeColor="#38bdf8"
                  gradientTopColor="rgba(56, 189, 248, 0.34)"
                  gradientBottomColor="rgba(56, 189, 248, 0.02)"
                  ariaLabel="Historical cost basis timeline"
                />
                {historicalTimeline.length === 0 && (
                  <p className="mt-1 text-[10px] text-slate-400">
                    Click <span className="font-semibold text-sky-200">Scan P&amp;L</span> to reconstruct your cumulative cost &amp; acquisition timeline back to {memberSinceLabel ?? "account creation"}.
                  </p>
                )}
              </>
            )}
          </div>

          {/* CS2-Style Portfolio Health: Net Cash After 5% Fee, Vault, Lineups & Stagnation */}
          {matchingCards.length > 0 && (
            <div className="rounded-xl border border-white/6 bg-[#0b101b] p-2">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-300">
                  <Shield className="h-3 w-3 text-sky-300" />
                  Liquidity &amp; Health
                </span>
                <span className="tabular-nums text-slate-300">
                  Net Cash (-5% fee):{" "}
                  <span className="font-semibold text-emerald-300">
                    {healthSummary.totalFloorCents > 0
                      ? formatMoney(healthSummary.netLiquidationCents, currency)
                      : "--"}
                  </span>
                  {healthSummary.top3ConcentrationPct !== null && (
                    <span className="ml-1.5 text-slate-400">
                      | Top 3: {healthSummary.top3ConcentrationPct}%
                    </span>
                  )}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[9.5px] sm:grid-cols-4">
                <div className="rounded-lg border border-white/6 bg-[#111726] px-2 py-1">
                  <div className="text-slate-500">Tradable</div>
                  <div className="font-semibold tabular-nums text-slate-100">
                    {healthSummary.liquidCount}c ({formatMoney(healthSummary.liquidFloorCents, currency)})
                  </div>
                </div>
                <div className="rounded-lg border border-white/6 bg-[#111726] px-2 py-1">
                  <div className="text-violet-300">Vault (Sealed)</div>
                  <div className="font-semibold tabular-nums text-slate-100">
                    {healthSummary.vaultCount}c ({formatMoney(healthSummary.vaultFloorCents, currency)})
                  </div>
                </div>
                <div className="rounded-lg border border-white/6 bg-[#111726] px-2 py-1">
                  <div className="text-sky-300">In Lineups</div>
                  <div className="font-semibold tabular-nums text-slate-100">
                    {healthSummary.inLineupCount}c ({formatMoney(healthSummary.inLineupFloorCents, currency)})
                  </div>
                </div>
                <div className="rounded-lg border border-white/6 bg-[#111726] px-2 py-1">
                  <div className="text-amber-300">0G Stagnant</div>
                  <div className="font-semibold tabular-nums text-slate-100">
                    {healthSummary.stagnantCount}c ({formatMoney(healthSummary.stagnantFloorCents, currency)})
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* P&L Cockpit & Highlights */}
          <div className="rounded-xl border border-white/6 bg-[#0b101b] p-2.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Award className="h-3.5 w-3.5 text-amber-300" />
                <span className="text-[11px] font-semibold text-slate-200">
                  Cost Basis, Realized Sales &amp; P&amp;L
                </span>
                {earliestAcqLabel && (
                  <span className="text-[9.5px] text-slate-500">
                    from {earliestAcqLabel}
                  </span>
                )}
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10px] text-slate-300">
                <input
                  type="checkbox"
                  checked={excludeCurrentSeason}
                  onChange={(e) => setExcludeCurrentSeason(e.target.checked)}
                  className="h-3 w-3 rounded border-white/20 bg-slate-900 accent-emerald-400"
                />
                Exclude {activeSeasonYear % 100}-{(activeSeasonYear + 1) % 100} mints
              </label>
            </div>

            {pnlError && <div className="mb-2 text-[10px] text-rose-300">{pnlError}</div>}

            {pnlSummary ? (
              <div className="space-y-2.5">
                {/* 4-Card KPI Strip */}
                <div className="grid grid-cols-2 gap-1.5 text-center sm:grid-cols-4">
                  <div className="rounded-lg border border-white/6 bg-[#111726] p-1.5">
                    <div className="text-[9px] uppercase text-slate-500">Live Floor</div>
                    <div className="text-[11.5px] font-bold tabular-nums text-sky-200">
                      {formatMoney(pnlSummary.totalCurrentValueCents, currency)}
                    </div>
                    <div className="text-[8.5px] text-slate-500">
                      {liveFloorStats.pricedCardCount}/{liveFloorStats.cardCount} priced
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/6 bg-[#111726] p-1.5">
                    <div className="text-[9px] uppercase text-slate-500">Cost Basis</div>
                    <div className="text-[11.5px] font-bold tabular-nums text-slate-100">
                      {formatMoney(pnlSummary.totalCostBasisCents, currency)}
                    </div>
                    <div className="text-[8.5px] text-slate-500">
                      {pnlSummary.includedCards} scanned
                      {pnlSummary.unpricedCostCount > 0
                        ? ` (${pnlSummary.unpricedCostCount} $0/unk)`
                        : ""}
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/6 bg-[#111726] p-1.5">
                    <div className="text-[9px] uppercase text-slate-500">Unrealized P&amp;L</div>
                    <div
                      className={`text-[11.5px] font-bold tabular-nums ${
                        pnlSummary.pairedCards === 0
                          ? "text-slate-400"
                          : pnlSummary.unrealizedPnlCents >= 0
                            ? "text-emerald-300"
                            : "text-rose-300"
                      }`}
                    >
                      {pnlSummary.pairedCards === 0 ? (
                        "--"
                      ) : (
                        <>
                          {pnlSummary.unrealizedPnlCents >= 0 ? "+" : ""}
                          {formatMoney(pnlSummary.unrealizedPnlCents, currency)}
                        </>
                      )}
                    </div>
                    <div className="text-[8.5px] text-slate-500">
                      {pnlSummary.unrealizedPnlPct !== null
                        ? `${pnlSummary.unrealizedPnlPct >= 0 ? "+" : ""}${pnlSummary.unrealizedPnlPct}% ROI (${pnlSummary.pairedCards} paired)`
                        : "Need cost + floor"}
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/6 bg-[#111726] p-1.5">
                    <div className="text-[9px] uppercase text-slate-500">Realized Sales</div>
                    <div className="text-[11.5px] font-bold tabular-nums text-emerald-200">
                      {pnlSummary.realizedSalesCount > 0
                        ? formatMoney(pnlSummary.realizedRevenueCents, currency)
                        : "--"}
                    </div>
                    <div className="text-[8.5px] text-slate-500">
                      {pnlSummary.realizedSalesCount > 0
                        ? `${pnlSummary.realizedSalesCount} recent sales`
                        : "Sign in for sales"}
                    </div>
                  </div>
                </div>

                {/* Top Gainers vs Biggest Drops */}
                {(pnlSummary.topGainers.length > 0 || pnlSummary.topLosers.length > 0) && (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <div className="rounded-lg border border-emerald-500/20 bg-[#111726] p-2">
                      <div className="mb-1 text-[9.5px] font-semibold uppercase text-emerald-300">
                        Top Gainers
                      </div>
                      {pnlSummary.topGainers.length === 0 ? (
                        <div className="text-[10px] text-slate-500">No positive pairs yet</div>
                      ) : (
                        <div className="space-y-1">
                          {pnlSummary.topGainers.map((g) => (
                            <button
                              key={g.cardSlug}
                              type="button"
                              onClick={() =>
                                setActivePlayer({
                                  playerSlug: g.playerSlug,
                                  playerName: g.playerName,
                                  rarity: g.rarity === "common" ? "limited" : g.rarity,
                                })
                              }
                              className="flex w-full items-center justify-between gap-2 text-left text-[10.5px] hover:text-white"
                            >
                              <span className="truncate text-slate-200">{g.playerName}</span>
                              <span className="shrink-0 font-semibold tabular-nums text-emerald-300">
                                +{formatMoney(g.pnlCents ?? 0, currency)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-lg border border-rose-500/20 bg-[#111726] p-2">
                      <div className="mb-1 text-[9.5px] font-semibold uppercase text-rose-300">
                        Biggest Drops
                      </div>
                      {pnlSummary.topLosers.length === 0 ? (
                        <div className="text-[10px] text-slate-500">No drawdowns yet</div>
                      ) : (
                        <div className="space-y-1">
                          {pnlSummary.topLosers.map((d) => (
                            <button
                              key={d.cardSlug}
                              type="button"
                              onClick={() =>
                                setActivePlayer({
                                  playerSlug: d.playerSlug,
                                  playerName: d.playerName,
                                  rarity: d.rarity === "common" ? "limited" : d.rarity,
                                })
                              }
                              className="flex w-full items-center justify-between gap-2 text-left text-[10.5px] hover:text-white"
                            >
                              <span className="truncate text-slate-200">{d.playerName}</span>
                              <span className="shrink-0 font-semibold tabular-nums text-rose-300">
                                {formatMoney(d.pnlCents ?? 0, currency)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Highlights + Acquisition Mix */}
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  <div className="rounded-lg border border-white/6 bg-[#111726] px-2 py-1.5">
                    <div className="text-[9px] uppercase text-slate-500">Biggest Spend</div>
                    <div className="truncate text-[10.5px] font-semibold text-slate-100">
                      {pnlSummary.biggestSpend
                        ? `${pnlSummary.biggestSpend.playerName} (${formatMoney(pnlSummary.biggestSpend.acquiredPriceCents, currency)})`
                        : "--"}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-[#111726] px-2 py-1.5">
                    <div className="text-[9px] uppercase text-slate-500">Best Auction Won</div>
                    <div className="truncate text-[10.5px] font-semibold text-emerald-300">
                      {pnlSummary.bestAuctionWon && pnlSummary.bestAuctionWon.pnlCents !== null
                        ? `${pnlSummary.bestAuctionWon.playerName} (${pnlSummary.bestAuctionWon.pnlCents >= 0 ? "+" : ""}${formatMoney(pnlSummary.bestAuctionWon.pnlCents, currency)})`
                        : "--"}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-[#111726] px-2 py-1.5">
                    <div className="text-[9px] uppercase text-slate-500">Best Trade</div>
                    <div className="truncate text-[10.5px] font-semibold text-sky-300">
                      {pnlSummary.bestTrade && pnlSummary.bestTrade.pnlCents !== null
                        ? `${pnlSummary.bestTrade.playerName} (${pnlSummary.bestTrade.pnlCents >= 0 ? "+" : ""}${formatMoney(pnlSummary.bestTrade.pnlCents, currency)})`
                        : "--"}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(Object.keys(pnlSummary.acquisitionMix) as CardAcquisitionType[])
                    .filter((t) => pnlSummary.acquisitionMix[t].count > 0)
                    .map((t) => {
                      const bucket = pnlSummary.acquisitionMix[t];
                      return (
                        <span
                          key={t}
                          className="rounded-md border border-white/8 bg-[#111726] px-1.5 py-0.5 text-[9.5px] text-slate-300"
                        >
                          {ACQ_LABELS[t]}: {bucket.count}
                          {bucket.costCents > 0
                            ? ` (${formatMoney(bucket.costCents, currency)})`
                            : ""}
                        </span>
                      );
                    })}
                </div>

                {/* Expandable Item-Level Holdings Ledger */}
                {sortedLedgerRows.length > 0 && (
                  <div className="rounded-lg border border-white/6 bg-[#111726] p-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => setLedgerOpen((v) => !v)}
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-200 hover:text-white"
                      >
                        {ledgerOpen ? (
                          <ChevronUp className="h-3 w-3 text-slate-400" />
                        ) : (
                          <ChevronDown className="h-3 w-3 text-slate-400" />
                        )}
                        Holdings Ledger ({sortedLedgerRows.length} cards)
                      </button>

                      {ledgerOpen && (
                        <div className="flex items-center gap-0.5 rounded-md border border-white/8 bg-[#0b101b] p-0.5">
                          {(
                            [
                              { id: "pnl", label: "P&L" },
                              { id: "roi", label: "ROI%" },
                              { id: "floor", label: "Floor" },
                              { id: "cost", label: "Cost" },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setLedgerSort(opt.id)}
                              className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                                ledgerSort === opt.id
                                  ? "bg-sky-500/20 text-sky-200"
                                  : "text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {ledgerOpen && (
                      <div className="mt-2 max-h-52 space-y-1 overflow-y-auto pr-1">
                        {sortedLedgerRows.slice(0, 50).map((row) => {
                          const dotClass =
                            row.rarity !== "common"
                              ? RARITY_STYLES[row.rarity].dot
                              : "bg-slate-400";
                          return (
                            <button
                              key={row.cardSlug}
                              type="button"
                              onClick={() =>
                                setActivePlayer({
                                  playerSlug: row.playerSlug,
                                  playerName: row.playerName,
                                  rarity: row.rarity === "common" ? "limited" : row.rarity,
                                })
                              }
                              className="flex w-full items-center justify-between gap-2 rounded-md border border-white/5 bg-[#0b101b] px-2 py-1 text-left text-[10px] hover:border-sky-400/35"
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span
                                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`}
                                />
                                <span className="truncate font-medium text-slate-200">
                                  {row.playerName}
                                </span>
                                <span className="shrink-0 rounded bg-white/5 px-1 text-[8.5px] text-slate-400">
                                  {ACQ_LABELS[row.acquisitionType]}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-2 tabular-nums">
                                <span className="text-slate-400">
                                  {row.acquiredPriceCents > 0
                                    ? formatMoney(row.acquiredPriceCents, currency)
                                    : "$0"}
                                  {" -> "}
                                  {row.currentFloorCents !== null
                                    ? formatMoney(row.currentFloorCents, currency)
                                    : "--"}
                                </span>
                                <span
                                  className={`font-semibold ${
                                    row.pnlCents === null
                                      ? "text-slate-500"
                                      : row.pnlCents >= 0
                                        ? "text-emerald-300"
                                        : "text-rose-300"
                                  }`}
                                >
                                  {row.pnlCents === null
                                    ? "--"
                                    : `${row.pnlCents >= 0 ? "+" : ""}${formatMoney(row.pnlCents, currency)}`}
                                  {row.pnlPct !== null
                                    ? ` (${row.pnlPct >= 0 ? "+" : ""}${row.pnlPct}%)`
                                    : ""}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {excludeCurrentSeason && pnlSummary.excludedCurrentSeasonCards > 0 && (
                  <div className="text-[9.5px] text-slate-500">
                    Excluded {pnlSummary.excludedCurrentSeasonCards} current-season cards for prior-year comparison.
                  </div>
                )}

                {pnlResult?.totalGalleryCardsInScope &&
                  pnlSummary.includedCards < pnlResult.totalGalleryCardsInScope && (
                    <div className="text-[9.5px] text-amber-300/90">
                      Showing {pnlSummary.includedCards} of {pnlResult.totalGalleryCardsInScope} cards in this scope (click Scan P&amp;L again or add an API key to hydrate more).
                    </div>
                  )}
              </div>
            ) : (
              <p className="text-[10px] text-slate-400">
                Click <span className="font-semibold text-sky-200">Scan P&amp;L</span> to fetch your Sorare ownership, auction, trade &amp; account history (rate-limited safely in background).
              </p>
            )}

            {/* Honest Historical P&L Disclaimer */}
            <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-400/20 bg-amber-500/5 px-2 py-1.5 text-[9.5px] leading-snug text-slate-400">
              <Info className="mt-0.5 h-3 w-3 shrink-0 text-amber-300" />
              <span>
                Historical P&amp;L notice: reconstructed from Sorare ownership transfers &amp; single-card cash sales. Multi-card bundles, card-for-card trades, legacy ETH/SOL rate swings, marketplace fees, crafts/rewards (0 direct cost), and unpriced cards can make historical totals approximate. Live floor uses lowest Instant Buy asks, and Net Cash applies a 5% secondary sale fee estimate.
              </span>
            </div>
          </div>

          {/* Per-Player Recent Market Sales History */}
          {activePlayer && (
            <div className="rounded-xl border border-sky-400/20 bg-[#0b101b] p-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Activity className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                  <span className="truncate text-[11px] font-semibold text-slate-100">
                    {activePlayer.playerName} Price History (
                    {activePlayer.rarity ?? (scope === "all" ? rarity : scope)})
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <div className="flex items-center gap-0.5 rounded-lg border border-white/8 bg-[#111726] p-0.5">
                    {rangeButtons.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setPriceRange(b.id)}
                        className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                          priceRange === b.id
                            ? "bg-sky-500/20 text-sky-200"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActivePlayer(null)}
                    className="rounded px-1.5 py-0.5 text-[10px] text-slate-400 hover:text-slate-200"
                  >
                    Close
                  </button>
                </div>
              </div>

              {priceLoading ? (
                <div className="flex h-24 items-center justify-center text-[10.5px] text-slate-400">
                  Loading Sorare recent sales...
                </div>
              ) : (
                <SvgTimeSeriesChart
                  points={bucketedPricePoints}
                  currency={currency}
                  strokeColor="#38bdf8"
                  gradientTopColor="rgba(56, 189, 248, 0.32)"
                  gradientBottomColor="rgba(56, 189, 248, 0.02)"
                  ariaLabel="Player recent sales price chart"
                />
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
