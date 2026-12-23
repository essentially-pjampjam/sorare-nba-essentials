import {
  Activity,
  ArrowLeftRight,
  Award,
  Camera,
  ChevronDown,
  ChevronUp,
  Download,
  Info,
  Layers,
  LineChart,
  RefreshCw,
  RotateCcw,
  Shield,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  bucketChartPoints,
  buildHistoricalCostTimeline,
  buildPortfolioHoldingsCsv,
  computeAccountActivityStats,
  computeInitialChartViewport,
  computePortfolioHealth,
  computePortfolioPnl,
  computeRarityBreakdown,
  convertCardPriceCents,
  convertCurrencyCents,
  DEFAULT_EUR_TO_USD,
  filterPriceHistoryByRange,
  formatHoverDateLabel,
  resolvePortfolioBucket,
  selectSpacedAxisTicks,
  splitChartSegmentsByGap,
  summarizePortfolioSeries,
  type BucketedChartPoint,
  type ResolvedPortfolioBucket,
} from "../../calculators/portfolioMath";
import { getActiveNbaSeasonYear } from "../../shared/constants";
import type {
  AccountDealKind,
  CardAcquisitionType,
  Currency,
  GalleryCard,
  GalleryResult,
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
  onGalleryUpdated?: (gallery: GalleryResult) => void;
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

const DEAL_KIND_META: Record<
  AccountDealKind,
  { label: string; badgeClass: string; prefix: "+" | "-" | "" }
> = {
  sale: {
    label: "Sale",
    badgeClass: "border-emerald-400/35 bg-emerald-500/15 text-emerald-200",
    prefix: "+",
  },
  secondary_buy: {
    label: "Buy",
    badgeClass: "border-sky-400/35 bg-sky-500/15 text-sky-200",
    prefix: "-",
  },
  primary_buy: {
    label: "Primary",
    badgeClass: "border-violet-400/35 bg-violet-500/15 text-violet-200",
    prefix: "-",
  },
  auction_win: {
    label: "Auction",
    badgeClass: "border-amber-400/35 bg-amber-500/15 text-amber-200",
    prefix: "-",
  },
  trade: {
    label: "Trade",
    badgeClass: "border-slate-400/35 bg-white/10 text-slate-200",
    prefix: "",
  },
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

function formatShortDayDate(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "2-digit",
    });
  } catch {
    return "";
  }
}

function formatSyncedAge(ms: number): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const h = Math.floor(diffMin / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

type BrushDragMode =
  | { kind: "pan"; startClientX: number; initStart: number; initEnd: number }
  | { kind: "left"; startClientX: number; initStart: number; initEnd: number }
  | { kind: "right"; startClientX: number; initStart: number; initEnd: number };

function SvgTimeSeriesChart({
  points,
  currency,
  bucket,
  resetKey,
  strokeColor = "#34d399",
  gradientTopColor = "rgba(52, 211, 153, 0.34)",
  gradientBottomColor = "rgba(52, 211, 153, 0.02)",
  referenceValueCents = null,
  referenceLabel = "Live Floor",
  markOfflineGaps = false,
  ariaLabel = "Portfolio value chart",
}: {
  points: BucketedChartPoint[];
  currency: Currency;
  bucket: ResolvedPortfolioBucket;
  resetKey?: string;
  strokeColor?: string;
  gradientTopColor?: string;
  gradientBottomColor?: string;
  referenceValueCents?: number | null;
  referenceLabel?: string;
  markOfflineGaps?: boolean;
  ariaLabel?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const brushRef = useRef<SVGSVGElement | null>(null);
  const gradId = useId().replace(/:/g, "_");

  const [chartWidth, setChartWidth] = useState(420);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [viewport, setViewport] = useState<{ startIdx: number; endIdx: number }>(() =>
    computeInitialChartViewport(points.length, bucket),
  );
  const [dragZoom, setDragZoom] = useState<{ anchorX: number; curX: number } | null>(null);
  const [brushDrag, setBrushDrag] = useState<BrushDragMode | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w >= 180) setChartWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset viewport cleanly whenever series/bucket changes.
  useEffect(() => {
    setViewport(computeInitialChartViewport(points.length, bucket));
    setHoverIdx(null);
    setDragZoom(null);
  }, [points.length, bucket, resetKey]);

  if (points.length === 0) {
    return (
      <div className="flex h-32 items-center justify-center rounded-xl border border-white/6 bg-inset text-[11px] text-slate-400">
        No chart points recorded yet.
      </div>
    );
  }

  const maxIdx = points.length - 1;
  const startIdx = Math.max(0, Math.min(viewport.startIdx, maxIdx));
  const endIdx = Math.max(startIdx, Math.min(viewport.endIdx, maxIdx));
  const visiblePoints = points.slice(startIdx, endIdx + 1);
  const defaultVp = computeInitialChartViewport(points.length, bucket);
  const isZoomedOrPanned =
    startIdx !== defaultVp.startIdx || endIdx !== defaultVp.endIdx;
  const showBrush = points.length > 6;

  // 1:1 exact pixel SVG coordinate space -> 0px mouse hover offset.
  const w = Math.max(220, chartWidth);
  const h = 152;
  const padLeft = 52;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 24;
  const plotW = Math.max(40, w - padLeft - padRight);
  const plotH = Math.max(30, h - padTop - padBottom);

  const visibleValues = visiblePoints.map((p) => p.valueCents);
  const hasRef =
    typeof referenceValueCents === "number" &&
    Number.isFinite(referenceValueCents) &&
    referenceValueCents > 0;
  const allValsForScale = hasRef
    ? [...visibleValues, referenceValueCents as number]
    : visibleValues;
  const rawMinVal = Math.min(...allValsForScale);
  const rawMaxVal = Math.max(...allValsForScale);
  const spread = rawMaxVal - rawMinVal;
  const padVal = spread === 0 ? Math.max(100, Math.round(rawMaxVal * 0.08)) : Math.round(spread * 0.08);
  const scaleMin = Math.max(0, rawMinVal - padVal);
  const scaleMax = rawMaxVal + padVal;
  const valSpan = Math.max(1, scaleMax - scaleMin);

  const minTs = visiblePoints[0].timestampMs;
  const maxTs = visiblePoints[visiblePoints.length - 1].timestampMs;
  const tsSpan = Math.max(0, maxTs - minTs);

  const pts = visiblePoints.map((p, i) => {
    const xRatio =
      visiblePoints.length === 1
        ? 0.5
        : tsSpan > 0
          ? (p.timestampMs - minTs) / tsSpan
          : i / (visiblePoints.length - 1);
    const x = padLeft + xRatio * plotW;
    const y = padTop + plotH - ((p.valueCents - scaleMin) / valSpan) * plotH;
    return { ...p, x, y, globalIdx: startIdx + i };
  });

  const segments = markOfflineGaps ? splitChartSegmentsByGap(pts) : [{ points: pts }];
  const baselineY = padTop + plotH;

  const refLineY = hasRef
    ? padTop + plotH - (((referenceValueCents as number) - scaleMin) / valSpan) * plotH
    : null;

  const activeLocalIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < pts.length ? hoverIdx : null;
  const displayIdx = activeLocalIdx ?? pts.length - 1;
  const activePt = pts[displayIdx];
  const windowFirst = pts[0];
  const activeDeltaCents = activePt ? activePt.valueCents - windowFirst.valueCents : 0;
  const activeDeltaPct =
    windowFirst && windowFirst.valueCents > 0
      ? Math.round((activeDeltaCents / windowFirst.valueCents) * 1000) / 10
      : null;

  const midVal = Math.round((scaleMin + scaleMax) / 2);
  const yLabels = [
    { y: padTop + 4, label: formatMoney(scaleMax, currency) },
    { y: padTop + plotH / 2 + 3, label: formatMoney(midVal, currency) },
    { y: padTop + plotH + 2, label: formatMoney(scaleMin, currency) },
  ];

  const xTicks = selectSpacedAxisTicks(
    pts.map((p) => ({ x: p.x, timestampMs: p.timestampMs })),
    bucket,
    tsSpan,
    62,
  );

  // Brush coordinates across ALL `points`
  const brushW = Math.max(160, w - 16);
  const brushH = 26;
  const allMinTs = points[0].timestampMs;
  const allMaxTs = points[points.length - 1].timestampMs;
  const allTsSpan = Math.max(1, allMaxTs - allMinTs);
  const allVals = points.map((p) => p.valueCents);
  const bMinVal = Math.min(...allVals);
  const bMaxVal = Math.max(...allVals);
  const bValSpan = Math.max(1, bMaxVal - bMinVal);
  const brushPts = points.map((p, i) => {
    const xr =
      points.length === 1
        ? 0.5
        : allMaxTs > allMinTs
          ? (p.timestampMs - allMinTs) / allTsSpan
          : i / (points.length - 1);
    const x = xr * brushW;
    const y = brushH - 3 - ((p.valueCents - bMinVal) / bValSpan) * (brushH - 6);
    return { x, y };
  });
  const brushLinePath = brushPts
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const thumbLeft = points.length > 1 ? brushPts[startIdx].x : 0;
  const thumbRight = points.length > 1 ? Math.max(thumbLeft + 14, brushPts[endIdx].x) : brushW;
  const clampedThumbRight = Math.min(brushW, thumbRight);
  const clampedThumbLeft = Math.max(0, Math.min(thumbLeft, clampedThumbRight - 14));

  const resolveLocalIdxFromClientX = (clientX: number): number | null => {
    const svg = svgRef.current;
    if (!svg || pts.length === 0) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const svgX = ((clientX - rect.left) / rect.width) * w;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < pts.length; i += 1) {
      const d = Math.abs(pts[i].x - svgX);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const resolveSvgX = (clientX: number): number => {
    const svg = svgRef.current;
    if (!svg) return padLeft;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return padLeft;
    const raw = ((clientX - rect.left) / rect.width) * w;
    return Math.max(padLeft, Math.min(padLeft + plotW, raw));
  };

  const handleMainPointerDown = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (ev.button !== 0 || pts.length <= 2) return;
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
    const x = resolveSvgX(ev.clientX);
    setDragZoom({ anchorX: x, curX: x });
  };

  const handleMainPointerMove = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (dragZoom) {
      const curX = resolveSvgX(ev.clientX);
      setDragZoom((prev) => (prev ? { ...prev, curX } : null));
      return;
    }
    const idx = resolveLocalIdxFromClientX(ev.clientX);
    if (idx !== null) setHoverIdx(idx);
  };

  const handleMainPointerUp = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (!dragZoom) return;
    ev.currentTarget.releasePointerCapture?.(ev.pointerId);
    const leftX = Math.min(dragZoom.anchorX, dragZoom.curX);
    const rightX = Math.max(dragZoom.anchorX, dragZoom.curX);
    setDragZoom(null);
    if (rightX - leftX < 10) return;
    const inRange = pts.filter((p) => p.x >= leftX - 4 && p.x <= rightX + 4);
    if (inRange.length >= 2) {
      setViewport({
        startIdx: inRange[0].globalIdx,
        endIdx: inRange[inRange.length - 1].globalIdx,
      });
      setHoverIdx(null);
    }
  };

  const handleBrushPointerDown = (
    mode: BrushDragMode["kind"],
    ev: React.PointerEvent<SVGElement>,
  ) => {
    ev.stopPropagation();
    brushRef.current?.setPointerCapture?.(ev.pointerId);
    setBrushDrag({
      kind: mode,
      startClientX: ev.clientX,
      initStart: startIdx,
      initEnd: endIdx,
    });
  };

  const handleBrushPointerMove = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (!brushDrag || points.length <= 1) return;
    const deltaPx = ev.clientX - brushDrag.startClientX;
    const deltaIdx = Math.round((deltaPx / brushW) * (points.length - 1));
    const span = brushDrag.initEnd - brushDrag.initStart;
    if (brushDrag.kind === "pan") {
      const nextStart = Math.max(0, Math.min(maxIdx - span, brushDrag.initStart + deltaIdx));
      setViewport({ startIdx: nextStart, endIdx: nextStart + span });
    } else if (brushDrag.kind === "left") {
      const nextStart = Math.max(0, Math.min(brushDrag.initEnd - 2, brushDrag.initStart + deltaIdx));
      setViewport({ startIdx: nextStart, endIdx: brushDrag.initEnd });
    } else {
      const nextEnd = Math.min(maxIdx, Math.max(brushDrag.initStart + 2, brushDrag.initEnd + deltaIdx));
      setViewport({ startIdx: brushDrag.initStart, endIdx: nextEnd });
    }
  };

  const handleBrushPointerUp = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (!brushDrag) return;
    brushRef.current?.releasePointerCapture?.(ev.pointerId);
    setBrushDrag(null);
  };

  const resetZoom = () => {
    setViewport({ startIdx: 0, endIdx: maxIdx });
    setHoverIdx(null);
  };

  const lowVis = Math.min(...visibleValues);
  const highVis = Math.max(...visibleValues);
  const dragLeft = dragZoom ? Math.min(dragZoom.anchorX, dragZoom.curX) : 0;
  const dragWidth = dragZoom ? Math.abs(dragZoom.curX - dragZoom.anchorX) : 0;
  const flipTooltipLeft = activePt ? activePt.x > w * 0.58 : false;

  return (
    <div ref={containerRef} className="rounded-xl border border-white/8 bg-inset p-2">
      {/* Top status strip: Active Hover Value + Reset Zoom */}
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
        <span className="truncate text-slate-400">
          {activePt ? formatHoverDateLabel(activePt.timestampMs, bucket) : ""}
          {activePt?.tooltipLabel && activePt.tooltipLabel.includes("•")
            ? ` • ${activePt.tooltipLabel.split("•").slice(1).join("•").trim()}`
            : ""}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {isZoomedOrPanned && (
            <button
              type="button"
              onClick={resetZoom}
              title="Show full range (or double-click chart)"
              className="jam-btn-secondary inline-flex items-center gap-0.5 rounded px-1.5 py-px text-[11px] font-semibold"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              Reset Zoom
            </button>
          )}
          <span className="font-semibold tabular-nums text-slate-100">
            {activePt ? formatMoney(activePt.valueCents, currency) : "--"}
          </span>
        </div>
      </div>

      {/* Top History Minimap / Brush Scrollbar (pan back in time or drag handles) */}
      {showBrush && (
        <div className="mb-1.5 select-none rounded-lg border border-white/6 bg-inset px-2 py-1">
          <svg
            ref={brushRef}
            viewBox={`0 0 ${brushW} ${brushH}`}
            style={{ width: "100%", height: `${brushH}px` }}
            className="block touch-none overflow-visible"
            onPointerMove={handleBrushPointerMove}
            onPointerUp={handleBrushPointerUp}
            onPointerCancel={handleBrushPointerUp}
          >
            <path d={brushLinePath} fill="none" stroke={strokeColor} strokeOpacity={0.45} strokeWidth="1.2" />
            {/* Left & Right dimmed outside masks */}
            <rect x={0} y={0} width={clampedThumbLeft} height={brushH} fill="rgba(2,6,23,0.7)" />
            <rect
              x={clampedThumbRight}
              y={0}
              width={Math.max(0, brushW - clampedThumbRight)}
              height={brushH}
              fill="rgba(2,6,23,0.7)"
            />
            {/* Active draggable brush viewport thumb */}
            <rect
              x={clampedThumbLeft}
              y={1}
              width={Math.max(14, clampedThumbRight - clampedThumbLeft)}
              height={brushH - 2}
              rx={3}
              fill="rgba(56,189,248,0.14)"
              stroke="rgba(125,211,252,0.55)"
              strokeWidth={1}
              className="cursor-grab active:cursor-grabbing"
              onPointerDown={(e) => handleBrushPointerDown("pan", e)}
            />
            {/* Wide-hitbox Left & Right resize handles */}
            <rect
              x={Math.max(0, clampedThumbLeft - 5)}
              y={0}
              width={10}
              height={brushH}
              fill="transparent"
              className="cursor-ew-resize"
              onPointerDown={(e) => handleBrushPointerDown("left", e)}
            />
            <rect
              x={clampedThumbLeft - 1.5}
              y={5}
              width={3}
              height={brushH - 10}
              rx={1.5}
              fill="#7dd3fc"
              className="pointer-events-none"
            />
            <rect
              x={Math.min(brushW - 10, clampedThumbRight - 5)}
              y={0}
              width={10}
              height={brushH}
              fill="transparent"
              className="cursor-ew-resize"
              onPointerDown={(e) => handleBrushPointerDown("right", e)}
            />
            <rect
              x={clampedThumbRight - 1.5}
              y={5}
              width={3}
              height={brushH - 10}
              rx={1.5}
              fill="#7dd3fc"
              className="pointer-events-none"
            />
          </svg>
        </div>
      )}

      {/* Main 1:1 Pixel-Aligned Interactive SVG Chart */}
      <div className="relative select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${w} ${h}`}
          style={{ width: "100%", height: `${h}px` }}
          className="block cursor-crosshair touch-none overflow-visible"
          role="img"
          aria-label={ariaLabel}
          onPointerDown={handleMainPointerDown}
          onPointerMove={handleMainPointerMove}
          onPointerUp={handleMainPointerUp}
          onPointerLeave={() => {
            if (!dragZoom) setHoverIdx(null);
          }}
          onDoubleClick={resetZoom}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={gradientTopColor} />
              <stop offset="100%" stopColor={gradientBottomColor} />
            </linearGradient>
          </defs>

          {/* Horizontal Y-grid & left currency labels */}
          {[padTop, padTop + plotH / 2, padTop + plotH].map((yPos, idx) => (
            <g key={yPos}>
              <line
                x1={padLeft}
                y1={yPos}
                x2={w - padRight}
                y2={yPos}
                stroke={idx === 1 ? "rgba(148,163,184,0.08)" : "rgba(148,163,184,0.14)"}
                strokeDasharray="3 3"
              />
              <text
                x={padLeft - 6}
                y={yLabels[idx].y}
                textAnchor="end"
                fill="rgba(148,163,184,0.75)"
                fontSize="8.5"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {yLabels[idx].label}
              </text>
            </g>
          ))}

          {/* Optional Today Live Floor dashed reference line (Account History) */}
          {refLineY !== null && (
            <g>
              <line
                x1={padLeft}
                y1={refLineY}
                x2={w - padRight}
                y2={refLineY}
                stroke="rgba(52,211,153,0.55)"
                strokeDasharray="4 3"
                strokeWidth="1.1"
              />
              <text
                x={w - padRight}
                y={Math.max(padTop + 9, refLineY - 3)}
                textAnchor="end"
                fill="#6ee7b7"
                fontSize="8"
                fontWeight="600"
              >
                {referenceLabel} {formatMoney(referenceValueCents as number, currency)}
              </text>
            </g>
          )}

          {/* Hover vertical crosshair */}
          {activeLocalIdx !== null && activePt && (
            <line
              x1={activePt.x}
              y1={padTop}
              x2={activePt.x}
              y2={baselineY}
              stroke="rgba(226,232,240,0.28)"
              strokeDasharray="2 2"
            />
          )}

          {segments.map((seg, segIdx) => {
            const bridge = seg.dashedBridgeFromPrev;
            const segLine = seg.points
              .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
              .join(" ");
            const segArea =
              seg.points.length >= 2
                ? `${segLine} L${seg.points[seg.points.length - 1].x.toFixed(1)},${baselineY.toFixed(1)} L${seg.points[0].x.toFixed(1)},${baselineY.toFixed(1)} Z`
                : "";
            return (
              <g key={`seg-${segIdx}`}>
                {bridge && (
                  <line
                    x1={bridge.from.x}
                    y1={bridge.from.y}
                    x2={bridge.to.x}
                    y2={bridge.to.y}
                    stroke={strokeColor}
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                    strokeOpacity="0.55"
                  />
                )}
                {segArea && <path d={segArea} fill={`url(#${gradId})`} />}
                {seg.points.length >= 2 && (
                  <path
                    d={segLine}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
              </g>
            );
          })}

          {/* Click-and-drag region zoom box */}
          {dragZoom && dragWidth >= 4 && (
            <rect
              x={dragLeft}
              y={padTop}
              width={dragWidth}
              height={plotH}
              fill="rgba(56,189,248,0.16)"
              stroke="rgba(125,211,252,0.75)"
              strokeWidth={1}
            />
          )}

          {/* Data dots */}
          {pts.map((p, idx) => (
            <g key={`${p.bucketKey}-${idx}`}>
              {(activeLocalIdx === idx || (activeLocalIdx === null && idx === pts.length - 1)) && (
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
                r={activeLocalIdx === idx ? 4 : pts.length <= 18 ? 3 : 2.1}
                fill={activeLocalIdx === idx ? "#f8fafc" : strokeColor}
                className="pointer-events-none"
              />
            </g>
          ))}

          {/* Exact pixel-aligned bottom X-axis ticks */}
          {xTicks.map((t, i) => {
            const anchor = i === 0 ? "start" : i === xTicks.length - 1 ? "end" : "middle";
            return (
              <text
                key={`${t.x}-${t.label}-${i}`}
                x={t.x}
                y={h - 6}
                textAnchor={anchor}
                fill="rgba(148,163,184,0.8)"
                fontSize="8.5"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {t.label}
              </text>
            );
          })}
        </svg>

        {/* Smart Floating Tooltip on Hover (Date + Value + Window Delta) */}
        {activeLocalIdx !== null && activePt && !dragZoom && (
          <div
            style={{
              left: flipTooltipLeft
                ? Math.max(padLeft, activePt.x - 154)
                : Math.min(w - 156, activePt.x + 10),
              top: Math.max(4, Math.min(h - 68, activePt.y - 26)),
            }}
            className="pointer-events-none absolute z-20 w-[146px] rounded-lg border border-white/15 bg-card/95 px-2 py-1.5 shadow-xl backdrop-blur-sm"
          >
            <div className="truncate text-[11px] font-medium text-slate-400">
              {formatHoverDateLabel(activePt.timestampMs, bucket)}
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-1">
              <span className="text-[11px] font-bold tabular-nums text-white">
                {formatMoney(activePt.valueCents, currency)}
              </span>
              {pts.length > 1 && (
                <span
                  className={`text-[11px] font-semibold tabular-nums ${
                    activeDeltaCents >= 0 ? "text-emerald-300" : "text-rose-300"
                  }`}
                >
                  {activeDeltaCents >= 0 ? "+" : ""}
                  {activeDeltaPct !== null ? `${activeDeltaPct}%` : formatMoney(activeDeltaCents, currency)}
                </span>
              )}
            </div>
            {activePt.tooltipLabel && activePt.tooltipLabel.includes("•") && (
              <div className="mt-0.5 truncate text-[11px] text-slate-400">
                {activePt.tooltipLabel.split("•").slice(1).join("•").trim()}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums text-slate-400">
        <span>Low {formatMoney(lowVis, currency)}</span>
        <span>
          {pts.length}
          {points.length > pts.length ? ` / ${points.length}` : ""} dot
          {pts.length === 1 ? "" : "s"} • Drag plot to zoom
        </span>
        <span>High {formatMoney(highVis, currency)}</span>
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
  onGalleryUpdated,
}: PortfolioTrackerSectionProps) {
  const [expanded, setExpanded] = useState(true);
  const [chartMode, setChartMode] = useState<"live" | "history">("live");
  const [historyMetric, setHistoryMetric] = useState<"cost" | "net">("cost");
  const [range, setRange] = useState<PortfolioTimeRange>("week");
  const [bucketGranularity, setBucketGranularity] =
    useState<PortfolioBucketGranularity>("auto");
  const [snapshots, setSnapshots] = useState<PortfolioSnapshot[]>([]);
  const [snapshotting, setSnapshotting] = useState(false);

  const [pnlResult, setPnlResult] = useState<PortfolioPnlResult | null>(null);
  const [pnlLoading, setPnlLoading] = useState(false);
  const [pnlError, setPnlError] = useState<string | null>(null);
  const [excludeCurrentSeason, setExcludeCurrentSeason] = useState(false);

  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [ledgerTab, setLedgerTab] = useState<"holdings" | "deals">("holdings");
  const [ledgerSort, setLedgerSort] = useState<"pnl" | "roi" | "floor" | "cost">("pnl");

  const [priceRange, setPriceRange] = useState<PortfolioTimeRange>("month");
  const [activePlayer, setActivePlayer] = useState<{
    playerSlug: string;
    playerName: string;
    rarity?: Rarity;
  } | null>(null);
  const [pricePoints, setPricePoints] = useState<PlayerPricePoint[]>([]);
  const [priceLoading, setPriceLoading] = useState(false);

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

  // Hydrate snapshots & persisted account history immediately on mount (0 network calls).
  useEffect(() => {
    getPortfolioSnapshots()
      .then(setSnapshots)
      .catch(() => {});
  }, [scope, currency, liveFloorStats.totalFloorCents, liveFloorStats.pricedCardCount]);

  useEffect(() => {
    const clean = username.trim();
    if (!clean) return;
    let cancelled = false;
    fetchPortfolioPnl(clean, scope, currency, false, { cacheOnly: true })
      .then((res) => {
        if (cancelled) return;
        if (
          res &&
          (res.hasSyncedHistory || res.records.length > 0 || (res.deals?.length ?? 0) > 0)
        ) {
          setPnlResult(res);
          onPnlLoaded?.(res);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [username, scope, currency]);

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

  const scopedDeals = useMemo(() => {
    const allDeals = pnlResult?.deals ?? [];
    const inScope =
      scope === "all"
        ? allDeals.filter((d) => d.rarity !== "common")
        : allDeals.filter((d) => d.rarity === scope);
    return inScope.map((d) => ({
      ...d,
      priceCents: convertCurrencyCents(d.priceCents, d.currency, currency, effectiveFx),
      currency,
    }));
  }, [pnlResult?.deals, scope, currency, effectiveFx]);

  const activityStats = useMemo(
    () => computeAccountActivityStats(scopedDeals),
    [scopedDeals],
  );

  const convertedCashFlow = useMemo(() => {
    const cf = pnlResult?.cashFlow;
    if (!cf) return null;
    if (cf.currency === currency) return cf;
    return {
      ...cf,
      depositedCents: convertCurrencyCents(cf.depositedCents, cf.currency, currency, effectiveFx),
      withdrawnCents: convertCurrencyCents(cf.withdrawnCents, cf.currency, currency, effectiveFx),
      rewardsCents: convertCurrencyCents(cf.rewardsCents, cf.currency, currency, effectiveFx),
      feesCents: convertCurrencyCents(cf.feesCents, cf.currency, currency, effectiveFx),
      currency,
    };
  }, [pnlResult?.cashFlow, currency, effectiveFx]);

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
            undefined,
            scopedDeals,
          )
        : [],
    [
      scopedPnlRecords,
      scopedSales,
      liveFloorStats.totalFloorCents,
      pnlResult?.accountCreatedAtMs,
      scopedDeals,
    ],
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
      valueCents:
        historyMetric === "net" ? p.netInvestedCents : p.cumulativeCostCents,
      cardCount: p.cardCount,
      label: p.label,
      isLiveAnchor: Boolean(p.liveAnchorCents),
    }));
    return bucketChartPoints(raw, resolvedBucket, (item) => ({
      cardCount: item.cardCount,
      suffix: item.isLiveAnchor
        ? `${historyMetric === "net" ? "Net Invested" : "Total Cost"}`
        : `${item.cardCount}c ${historyMetric === "net" ? "net" : "cost"}`,
      isLiveAnchor: item.isLiveAnchor,
    }));
  }, [historicalTimeline, resolvedBucket, historyMetric]);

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
    return {
      bucket: playerBucket,
      points: bucketChartPoints(
        filteredPricePoints.map((p) => ({
          timestampMs: p.timestampMs,
          valueCents: p.priceCents,
          source: p.source,
        })),
        playerBucket,
        (item) => ({ suffix: item.source }),
      ),
    };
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

  const handleSyncPortfolio = async () => {
    if (!username.trim()) return;
    setPnlLoading(true);
    setPnlError(null);
    try {
      const res = await fetchPortfolioPnl(username, scope, currency, true, {
        priceAllFloors: true,
      });
      setPnlResult(res);
      onPnlLoaded?.(res);
      if (res.updatedGallery) {
        onGalleryUpdated?.(res.updatedGallery);
      }
      const nextSnaps = await getPortfolioSnapshots().catch(() => null);
      if (nextSnaps) setSnapshots(nextSnaps);
    } catch (err) {
      setPnlError(err instanceof Error ? err.message : "Failed to sync portfolio history.");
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

  const hasSynced = Boolean(
    pnlResult?.hasSyncedHistory ||
      (pnlResult?.records?.length ?? 0) > 0 ||
      (pnlResult?.deals?.length ?? 0) > 0,
  );
  const needsPreScanBlur =
    (chartMode === "live" && series.points.length === 0 && !hasSynced) ||
    (chartMode === "history" && !hasSynced);

  const memberSinceLabel = pnlResult?.accountCreatedAtMs
    ? formatShortDate(pnlResult.accountCreatedAtMs)
    : null;
  const earliestAcqLabel = pnlSummary?.earliestAcquiredAtMs
    ? formatShortDate(pnlSummary.earliestAcquiredAtMs)
    : null;
  const headerBadgeText =
    liveFloorStats.pricedCardCount > 0
      ? formatMoney(liveFloorStats.totalFloorCents, currency)
      : series.latestValueCents > 0
        ? `Last ${formatMoney(series.latestValueCents, currency)}`
        : `${liveFloorStats.cardCount} cards`;

  return (
    <section className="rounded-2xl border border-white/8 bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-1.5 text-left"
        >
          <LineChart className="h-3.5 w-3.5 text-emerald-300" />
          <span className="text-xs font-semibold text-slate-100">
            Portfolio Value &amp; History
          </span>
          <span className="rounded-full border border-emerald-400/25 bg-emerald-500/10 px-1.5 py-px text-[11px] font-semibold tabular-nums text-emerald-300">
            {headerBadgeText}
          </span>
          {pnlResult?.lastSyncedAtMs && (
            <span className="hidden text-[11px] text-slate-400 sm:inline">
              Synced {formatSyncedAge(pnlResult.lastSyncedAtMs)}
            </span>
          )}
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          )}
        </button>

        <div className="flex items-center gap-1">
          {scopedPnlRecords && scopedPnlRecords.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              title="Export synced holdings & P&L to CSV"
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-semibold text-slate-200 hover:border-emerald-400/40"
            >
              <Download className="h-3 w-3 text-emerald-300" />
              CSV
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSnapshotNow()}
            disabled={snapshotting || liveFloorStats.pricedCardCount === 0}
            title="Save a manual Live Value dot right now"
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-semibold text-slate-200 hover:border-emerald-400/40 disabled:opacity-40"
          >
            <Camera className="h-3 w-3 text-emerald-300" />
            Snap
          </button>
          <button
            type="button"
            onClick={() => void handleSyncPortfolio()}
            disabled={pnlLoading || !username.trim()}
            title="Price all Pro floors, snap Live Value dot, and sync buys, auctions, sales, trades & wallet cash flow"
            className="jam-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-[11px] font-semibold disabled:opacity-40"
          >
            <RefreshCw className={`h-3 w-3 ${pnlLoading ? "animate-spin" : ""}`} />
            {pnlLoading ? "Syncing..." : "Sync Portfolio"}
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
                aria-pressed={scope === "all"}
                className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition ${
                  scope === "all"
                    ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                    : "border-white/10 bg-inset text-slate-400 hover:text-slate-200"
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
                    className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition ${
                      scope === item.rarity
                        ? st.pill
                        : "border-white/10 bg-inset text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {st.short} ({item.cardCount})
                  </button>
                );
              })}
            </div>

            {memberSinceLabel && (
              <span className="text-[11px] text-slate-400">
                Member since {memberSinceLabel}
              </span>
            )}
          </div>

          {/* Rarity Allocation Breakdown Bar */}
          {rarityBreakdown.totalProCards > 0 &&
            (scope === "all" || rarityBreakdown.activeRarityCount > 1) && (
              <div className="rounded-xl border border-white/6 bg-inset p-2">
                <div className="mb-1.5 flex items-center justify-between text-[11px]">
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
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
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
              <div className="flex items-center gap-1.5 text-[11px]">
                <div className="flex items-center gap-0.5 rounded-lg border border-white/8 bg-inset p-0.5">
                  <button
                    type="button"
                    onClick={() => setChartMode("live")}
                    aria-pressed={chartMode === "live"}
                    className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                      chartMode === "live"
                        ? "bg-sky-500/20 text-sky-100"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Live Value
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode("history")}
                    aria-pressed={chartMode === "history"}
                    className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                      chartMode === "history"
                        ? "bg-sky-500/20 text-sky-100"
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

                {chartMode === "history" && (
                  <div className="flex items-center gap-0.5 rounded-lg border border-white/8 bg-inset p-0.5">
                    <button
                      type="button"
                      onClick={() => setHistoryMetric("cost")}
                      aria-pressed={historyMetric === "cost"}
                      className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                        historyMetric === "cost"
                          ? "bg-sky-500/20 text-sky-100"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      Total Cost
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryMetric("net")}
                      aria-pressed={historyMetric === "net"}
                      className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                        historyMetric === "net"
                          ? "bg-sky-500/20 text-sky-100"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      Net Invested
                    </button>
                  </div>
                )}
              </div>

              {chartMode === "live" && (
                <div className="flex items-center gap-0.5 rounded-lg border border-white/8 bg-inset p-0.5">
                  {rangeButtons.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setRange(b.id)}
                      aria-pressed={range === b.id}
                      className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                        range === b.id
                          ? "bg-sky-500/20 text-sky-100"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Dot Interval Selector (Auto / 1H / 1D / 1W / 1M / 1Y) */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
              <div className="flex items-center gap-1">
                <span className="text-slate-400">Dots:</span>
                <div className="flex items-center gap-0.5 rounded-lg border border-white/8 bg-inset p-0.5">
                  {bucketButtons.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBucketGranularity(b.id)}
                      aria-pressed={bucketGranularity === b.id}
                      className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                        bucketGranularity === b.id
                          ? "bg-sky-500/20 text-sky-100"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>
              <span className="text-slate-400">
                Bucket:{" "}
                <span className="font-semibold text-slate-300">
                  {BUCKET_LABELS[resolvedBucket]}
                </span>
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

            {/* Chart Area or Blurred Pre-Scan Teaser Gate */}
            {needsPreScanBlur ? (
              <div className="relative overflow-hidden rounded-xl border border-white/10 bg-inset p-3">
                <svg
                  viewBox="0 0 360 110"
                  className="h-28 w-full select-none blur-[4px] opacity-55"
                  aria-hidden="true"
                >
                  <path
                    d="M8,88 C65,78 95,46 145,54 C195,62 240,26 300,32 C328,35 344,18 352,14"
                    fill="none"
                    stroke={chartMode === "live" ? "#34d399" : "#38bdf8"}
                    strokeWidth="2.5"
                  />
                  <path
                    d="M8,88 C65,78 95,46 145,54 C195,62 240,26 300,32 C328,35 344,18 352,14 L352,102 L8,102 Z"
                    fill={
                      chartMode === "live"
                        ? "rgba(52,211,153,0.18)"
                        : "rgba(56,189,248,0.18)"
                    }
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-inset/55 px-4 text-center backdrop-blur-[2px]">
                  <Sparkles className="mb-1 h-4 w-4 text-sky-300" />
                  <div className="text-[11px] font-semibold text-slate-100">
                    {chartMode === "live"
                      ? "First Sync Needed to Start Live Value Curve"
                      : `Unlock Full Account History (${memberSinceLabel ?? "Since Join"})`}
                  </div>
                  <p className="mt-0.5 max-w-[290px] text-[11px] text-slate-400">
                    Prices every Pro rarity floor, snaps a Live Value dot, and imports card cost basis, auctions, sales &amp; trades.
                  </p>
                  <button
                    type="button"
                    disabled={pnlLoading || !username.trim()}
                    onClick={() => void handleSyncPortfolio()}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-sky-200/60 jam-btn-primary px-3 py-1 text-[11px] font-semibold text-slate-950 shadow hover:brightness-110 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${pnlLoading ? "animate-spin" : ""}`} />
                    {pnlLoading ? "Syncing Portfolio..." : "Sync Portfolio History"}
                  </button>
                </div>
              </div>
            ) : chartMode === "live" ? (
              <SvgTimeSeriesChart
                points={bucketedLivePoints}
                currency={currency}
                bucket={resolvedBucket}
                markOfflineGaps
                resetKey={`live-${scope}-${range}-${bucketGranularity}-${currency}`}
              />
            ) : (
              <SvgTimeSeriesChart
                points={bucketedHistoryPoints}
                currency={currency}
                bucket={resolvedBucket}
                resetKey={`hist-${scope}-${historyMetric}-${bucketGranularity}-${currency}`}
                strokeColor="#38bdf8"
                gradientTopColor="rgba(56, 189, 248, 0.34)"
                gradientBottomColor="rgba(56, 189, 248, 0.02)"
                referenceValueCents={
                  liveFloorStats.totalFloorCents > 0 ? liveFloorStats.totalFloorCents : null
                }
                referenceLabel="Live Floor"
                ariaLabel="Historical cost basis timeline"
              />
            )}
          </div>

          {/* Portfolio Health: Net Cash After 5% Fee, Vault, Lineups & Stagnation */}
          {matchingCards.length > 0 && (
            <div className="rounded-xl border border-white/6 bg-inset p-2">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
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
              <div className="grid grid-cols-2 gap-1.5 text-[11px] sm:grid-cols-4">
                <div className="rounded-lg border border-white/6 bg-card px-2 py-1">
                  <div className="text-slate-400">Tradable</div>
                  <div className="font-semibold tabular-nums text-slate-100">
                    {healthSummary.liquidCount} card{healthSummary.liquidCount === 1 ? "" : "s"}{healthSummary.liquidFloorCents > 0 ? ` • ${formatMoney(healthSummary.liquidFloorCents, currency)}` : ""}
                  </div>
                </div>
                <div className="rounded-lg border border-white/6 bg-card px-2 py-1">
                  <div className="text-violet-300">Vault (Sealed)</div>
                  <div className="font-semibold tabular-nums text-slate-100">
                    {healthSummary.vaultCount} card{healthSummary.vaultCount === 1 ? "" : "s"}{healthSummary.vaultFloorCents > 0 ? ` • ${formatMoney(healthSummary.vaultFloorCents, currency)}` : ""}
                  </div>
                </div>
                <div className="rounded-lg border border-white/6 bg-card px-2 py-1">
                  <div className="text-sky-300">In Lineups</div>
                  <div className="font-semibold tabular-nums text-slate-100">
                    {healthSummary.inLineupCount} card{healthSummary.inLineupCount === 1 ? "" : "s"}{healthSummary.inLineupFloorCents > 0 ? ` • ${formatMoney(healthSummary.inLineupFloorCents, currency)}` : ""}
                  </div>
                </div>
                <div className="rounded-lg border border-white/6 bg-card px-2 py-1">
                  <div className="text-amber-300">No recent games</div>
                  <div className="font-semibold tabular-nums text-slate-100">
                    {healthSummary.stagnantCount} card{healthSummary.stagnantCount === 1 ? "" : "s"}{healthSummary.stagnantFloorCents > 0 ? ` • ${formatMoney(healthSummary.stagnantFloorCents, currency)}` : ""}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Account Activity & Wallet Cash Flow (Deals, Sales, Deposits, Withdrawals) */}
          {(hasSynced || scopedDeals.length > 0 || convertedCashFlow) && (
            <div className="rounded-xl border border-white/6 bg-inset p-2.5">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-200">
                  <ArrowLeftRight className="h-3 w-3 text-emerald-300" />
                  Account Deals &amp; Wallet Cash Flow
                </span>
                <span className="text-[11px] text-slate-400">
                  {scopedDeals.length} NBA deal{scopedDeals.length === 1 ? "" : "s"} synced
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[11px] sm:grid-cols-4">
                <div className="rounded-lg border border-white/6 bg-card px-2 py-1">
                  <div className="text-slate-400">Total Bought ({activityStats.boughtCount})</div>
                  <div className="font-semibold tabular-nums text-sky-200">
                    {formatMoney(activityStats.totalBoughtCents, currency)}
                  </div>
                </div>
                <div className="rounded-lg border border-white/6 bg-card px-2 py-1">
                  <div className="text-slate-400">Total Sold ({activityStats.soldCount})</div>
                  <div className="font-semibold tabular-nums text-emerald-300">
                    {formatMoney(activityStats.totalSoldCents, currency)}
                  </div>
                </div>
                <div className="rounded-lg border border-white/6 bg-card px-2 py-1">
                  <div className="text-slate-400">Auctions Won</div>
                  <div className="font-semibold tabular-nums text-amber-200">
                    {activityStats.auctionWonCount} ({formatMoney(activityStats.auctionWonCents, currency)})
                  </div>
                </div>
                <div className="rounded-lg border border-white/6 bg-card px-2 py-1">
                  <div className="text-slate-400">P2P Trades / Net</div>
                  <div
                    className={`font-semibold tabular-nums ${
                      activityStats.netMarketFlowCents >= 0 ? "text-emerald-300" : "text-rose-300"
                    }`}
                  >
                    {activityStats.tradeCount} tr • {activityStats.netMarketFlowCents >= 0 ? "+" : ""}
                    {formatMoney(activityStats.netMarketFlowCents, currency)}
                  </div>
                </div>
              </div>

              {convertedCashFlow ? (
                <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-[11px] sm:grid-cols-4">
                  <div className="rounded-lg border border-white/6 bg-card px-2 py-1">
                    <div className="flex items-center gap-1 text-slate-400">
                      <Wallet className="h-2.5 w-2.5 text-sky-300" />
                      Deposited ({convertedCashFlow.depositCount})
                    </div>
                    <div className="font-semibold tabular-nums text-slate-100">
                      {formatMoney(convertedCashFlow.depositedCents, currency)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-card px-2 py-1">
                    <div className="text-slate-400">
                      Withdrawn ({convertedCashFlow.withdrawalCount})
                    </div>
                    <div className="font-semibold tabular-nums text-emerald-300">
                      {formatMoney(convertedCashFlow.withdrawnCents, currency)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-card px-2 py-1">
                    <div className="text-slate-400">
                      Cash Rewards ({convertedCashFlow.rewardCount})
                    </div>
                    <div className="font-semibold tabular-nums text-amber-300">
                      {formatMoney(convertedCashFlow.rewardsCents, currency)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-card px-2 py-1">
                    <div className="text-slate-400">
                      Fees ({convertedCashFlow.feeCount}) / Net Out
                    </div>
                    <div className="font-semibold tabular-nums text-slate-200">
                      {formatMoney(convertedCashFlow.feesCents, currency)} |{" "}
                      <span
                        className={
                          convertedCashFlow.withdrawnCents - convertedCashFlow.depositedCents >= 0
                            ? "text-emerald-300"
                            : "text-rose-300"
                        }
                      >
                        {convertedCashFlow.withdrawnCents - convertedCashFlow.depositedCents >= 0
                          ? "+"
                          : ""}
                        {formatMoney(
                          convertedCashFlow.withdrawnCents - convertedCashFlow.depositedCents,
                          currency,
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-1.5 text-[11px] text-slate-400">
                  Sign in with Sorare OAuth (header button) to also unlock total Deposited, Withdrawn, Cash Rewards &amp; Fee totals.
                </div>
              )}
            </div>
          )}

          {/* P&L Cockpit & Highlights */}
          <div className="rounded-xl border border-white/6 bg-inset p-2.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Award className="h-3.5 w-3.5 text-amber-300" />
                <span className="text-[11px] font-semibold text-slate-200">
                  Cost Basis, Realized Sales &amp; P&amp;L
                </span>
                {earliestAcqLabel && (
                  <span className="text-[11px] text-slate-400">
                    from {earliestAcqLabel}
                  </span>
                )}
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={excludeCurrentSeason}
                  onChange={(e) => setExcludeCurrentSeason(e.target.checked)}
                  className="h-3 w-3 rounded border-white/20 bg-slate-900 accent-sky-400"
                />
                Exclude {activeSeasonYear % 100}-{(activeSeasonYear + 1) % 100} mints
              </label>
            </div>

            {pnlError && <div className="mb-2 text-[11px] text-rose-300">{pnlError}</div>}

            {pnlSummary ? (
              <div className="space-y-2.5">
                {/* 4-Card KPI Strip */}
                <div className="grid grid-cols-2 gap-1.5 text-center sm:grid-cols-4">
                  <div className="rounded-lg border border-white/6 bg-card p-1.5">
                    <div className="text-[11px] uppercase text-slate-400">Live Floor</div>
                    <div className="text-[11px] font-bold tabular-nums text-sky-200">
                      {formatMoney(pnlSummary.totalCurrentValueCents, currency)}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {liveFloorStats.pricedCardCount}/{liveFloorStats.cardCount} priced
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/6 bg-card p-1.5">
                    <div className="text-[11px] uppercase text-slate-400">Cost Basis</div>
                    <div className="text-[11px] font-bold tabular-nums text-slate-100">
                      {formatMoney(pnlSummary.totalCostBasisCents, currency)}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {pnlSummary.includedCards} scanned
                      {pnlSummary.unpricedCostCount > 0
                        ? ` (${pnlSummary.unpricedCostCount} $0/unk)`
                        : ""}
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/6 bg-card p-1.5">
                    <div className="text-[11px] uppercase text-slate-400">Unrealized P&amp;L</div>
                    <div
                      className={`text-[11px] font-bold tabular-nums ${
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
                    <div className="text-[11px] text-slate-400">
                      {pnlSummary.unrealizedPnlPct !== null
                        ? `${pnlSummary.unrealizedPnlPct >= 0 ? "+" : ""}${pnlSummary.unrealizedPnlPct}% ROI (${pnlSummary.pairedCards} paired)`
                        : "Need cost + floor"}
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/6 bg-card p-1.5">
                    <div className="text-[11px] uppercase text-slate-400">Realized Sales</div>
                    <div className="text-[11px] font-bold tabular-nums text-emerald-200">
                      {pnlSummary.realizedSalesCount > 0
                        ? formatMoney(pnlSummary.realizedRevenueCents, currency)
                        : "--"}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {pnlSummary.realizedSalesCount > 0
                        ? `${pnlSummary.realizedSalesCount} NBA sale${pnlSummary.realizedSalesCount === 1 ? "" : "s"}`
                        : "0 sales found"}
                    </div>
                  </div>
                </div>

                {/* Top Gainers vs Biggest Drops */}
                {(pnlSummary.topGainers.length > 0 || pnlSummary.topLosers.length > 0) && (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <div className="rounded-lg border border-emerald-500/20 bg-card p-2">
                      <div className="mb-1 text-[11px] font-semibold uppercase text-emerald-300">
                        Top Gainers
                      </div>
                      {pnlSummary.topGainers.length === 0 ? (
                        <div className="text-[11px] text-slate-400">No positive pairs yet</div>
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
                              className="flex w-full items-center justify-between gap-2 text-left text-[11px] hover:text-white"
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

                    <div className="rounded-lg border border-rose-500/20 bg-card p-2">
                      <div className="mb-1 text-[11px] font-semibold uppercase text-rose-300">
                        Biggest Drops
                      </div>
                      {pnlSummary.topLosers.length === 0 ? (
                        <div className="text-[11px] text-slate-400">No drawdowns yet</div>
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
                              className="flex w-full items-center justify-between gap-2 text-left text-[11px] hover:text-white"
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
                  <div className="rounded-lg border border-white/6 bg-card px-2 py-1.5">
                    <div className="text-[11px] uppercase text-slate-400">Biggest Spend</div>
                    <div className="truncate text-[11px] font-semibold text-slate-100">
                      {pnlSummary.biggestSpend
                        ? `${pnlSummary.biggestSpend.playerName} (${formatMoney(pnlSummary.biggestSpend.acquiredPriceCents, currency)})`
                        : "--"}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-card px-2 py-1.5">
                    <div className="text-[11px] uppercase text-slate-400">Best Auction Won</div>
                    <div className="truncate text-[11px] font-semibold text-emerald-300">
                      {pnlSummary.bestAuctionWon && pnlSummary.bestAuctionWon.pnlCents !== null
                        ? `${pnlSummary.bestAuctionWon.playerName} (${pnlSummary.bestAuctionWon.pnlCents >= 0 ? "+" : ""}${formatMoney(pnlSummary.bestAuctionWon.pnlCents, currency)})`
                        : "--"}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-card px-2 py-1.5">
                    <div className="text-[11px] uppercase text-slate-400">Best Trade</div>
                    <div className="truncate text-[11px] font-semibold text-sky-300">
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
                          className="rounded-md border border-white/8 bg-card px-1.5 py-0.5 text-[11px] text-slate-300"
                        >
                          {ACQ_LABELS[t]}: {bucket.count}
                          {bucket.costCents > 0
                            ? ` (${formatMoney(bucket.costCents, currency)})`
                            : ""}
                        </span>
                      );
                    })}
                </div>

                {/* Expandable Dual Ledger: Holdings P&L + Deals & Sales History */}
                {(sortedLedgerRows.length > 0 || scopedDeals.length > 0) && (
                  <div className="rounded-lg border border-white/6 bg-card p-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => setLedgerOpen((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-200 hover:text-white"
                      >
                        {ledgerOpen ? (
                          <ChevronUp className="h-3 w-3 text-slate-400" />
                        ) : (
                          <ChevronDown className="h-3 w-3 text-slate-400" />
                        )}
                        Ledger ({sortedLedgerRows.length} cards • {scopedDeals.length} deals)
                      </button>

                      {ledgerOpen && (
                        <div className="flex items-center gap-1.5">
                          <div className="flex items-center gap-0.5 rounded-md border border-white/8 bg-inset p-0.5">
                            <button
                              type="button"
                              onClick={() => setLedgerTab("holdings")}
                              aria-pressed={ledgerTab === "holdings"}
                              className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                ledgerTab === "holdings"
                                  ? "bg-sky-500/20 text-sky-100"
                                  : "text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              Holdings ({sortedLedgerRows.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setLedgerTab("deals")}
                              aria-pressed={ledgerTab === "deals"}
                              className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                ledgerTab === "deals"
                                  ? "bg-sky-500/20 text-sky-100"
                                  : "text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              Deals ({scopedDeals.length})
                            </button>
                          </div>
                          {ledgerTab === "holdings" && (
                            <div className="flex items-center gap-0.5 rounded-md border border-white/8 bg-inset p-0.5">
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
                                  aria-pressed={ledgerSort === opt.id}
                                  className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                    ledgerSort === opt.id
                                      ? "bg-sky-500/20 text-sky-100"
                                      : "text-slate-400 hover:text-slate-200"
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {ledgerOpen && ledgerTab === "holdings" && (
                      <div className="mt-2 max-h-52 space-y-1 overflow-y-auto pr-1">
                        {sortedLedgerRows.slice(0, 80).map((row) => {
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
                              className="flex w-full items-center justify-between gap-2 rounded-md border border-white/5 bg-inset px-2 py-1 text-left text-[11px] hover:border-sky-400/35"
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span
                                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`}
                                />
                                <span className="truncate font-medium text-slate-200">
                                  {row.playerName}
                                </span>
                                <span className="shrink-0 rounded bg-white/5 px-1 text-[11px] text-slate-400">
                                  {ACQ_LABELS[row.acquisitionType]}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-2 tabular-nums">
                                <span className="text-slate-400">
                                  {row.acquiredPriceCents > 0
                                    ? formatMoney(row.acquiredPriceCents, currency)
                                    : formatMoney(0, currency)}
                                  {" -> "}
                                  {row.currentFloorCents !== null
                                    ? formatMoney(row.currentFloorCents, currency)
                                    : "--"}
                                </span>
                                <span
                                  className={`font-semibold ${
                                    row.pnlCents === null
                                      ? "text-slate-400"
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

                    {ledgerOpen && ledgerTab === "deals" && (
                      <div className="mt-2 max-h-52 space-y-1 overflow-y-auto pr-1">
                        {pnlResult?.tradesTruncated && (
                          <div className="mb-1 flex items-center gap-1 rounded-md border border-amber-400/25 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200">
                            <Info className="h-3 w-3 shrink-0 text-amber-300" />
                            <span>
                              Recent {pnlResult.deals?.length ?? scopedDeals.length} NBA trades synced (older history capped by API page limit).
                            </span>
                          </div>
                        )}
                        {scopedDeals.length === 0 ? (
                          <div className="py-3 text-center text-[11px] text-slate-400">
                            No NBA deals recorded in this scope yet. Click Sync Portfolio to fetch history.
                          </div>
                        ) : (
                          scopedDeals.slice(0, 80).map((d) => {
                            const meta = DEAL_KIND_META[d.kind];
                            const dotClass =
                              d.rarity !== "common"
                                ? RARITY_STYLES[d.rarity].dot
                                : "bg-slate-400";
                            return (
                              <div
                                key={d.id}
                                className="flex items-center justify-between gap-2 rounded-md border border-white/5 bg-inset px-2 py-1 text-[11px]"
                              >
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <span
                                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`}
                                  />
                                  <span
                                    className={`shrink-0 rounded border px-1 text-[11px] font-semibold ${meta.badgeClass}`}
                                  >
                                    {meta.label}
                                  </span>
                                  <span className="truncate font-medium text-slate-200">
                                    {d.playerName}
                                    {d.cardCount > 1 ? ` (+${d.cardCount - 1})` : ""}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-center gap-2 tabular-nums">
                                  <span className="text-[11px] text-slate-400">
                                    {formatShortDayDate(d.occurredAtMs)}
                                  </span>
                                  <span
                                    className={`font-semibold ${
                                      d.kind === "sale"
                                        ? "text-emerald-300"
                                        : d.kind === "trade"
                                          ? "text-slate-300"
                                          : "text-sky-200"
                                    }`}
                                  >
                                    {d.priceCents > 0
                                      ? `${meta.prefix}${formatMoney(d.priceCents, currency)}`
                                      : "Swap"}
                                  </span>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                )}

                {excludeCurrentSeason && pnlSummary.excludedCurrentSeasonCards > 0 && (
                  <div className="text-[11px] text-slate-400">
                    Excluded {pnlSummary.excludedCurrentSeasonCards} current-season cards for prior-year comparison.
                  </div>
                )}

                {pnlResult?.totalGalleryCardsInScope &&
                  pnlSummary.includedCards < pnlResult.totalGalleryCardsInScope && (
                    <div className="text-[11px] text-amber-300/90">
                      Showing {pnlSummary.includedCards} of {pnlResult.totalGalleryCardsInScope} cards in this scope (click Sync Portfolio to hydrate more).
                    </div>
                  )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">
                Click <span className="font-semibold text-sky-200">Sync Portfolio</span> to price all Pro floors, save a Live Value dot, and import your Sorare cost basis, buys, sales &amp; wallet cash flow.
              </p>
            )}

            {/* Honest Historical P&L Disclaimer */}
            <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-400/20 bg-amber-500/5 px-2 py-1.5 text-[11px] leading-snug text-slate-400">
              <Info className="mt-0.5 h-3 w-3 shrink-0 text-amber-300" />
              <span>
                Historical P&amp;L notice: reconstructed from Sorare ownership transfers, NBA marketplace trades, and wallet entries. Multi-card bundles, card-for-card swaps, ETH/SOL rate swings, marketplace fees, $0 crafts/rewards, and unpriced cards can make historical totals approximate. Live floor uses lowest Instant Buy asks, and Net Cash applies a 5% secondary sale fee estimate.
              </span>
            </div>
          </div>

          {/* Per-Player Recent Market Sales History */}
          {activePlayer && (
            <div className="rounded-xl border border-sky-400/20 bg-inset p-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Activity className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                  <span className="truncate text-[11px] font-semibold text-slate-100">
                    {activePlayer.playerName} Price History (
                    {activePlayer.rarity ?? (scope === "all" ? rarity : scope)})
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <div className="flex items-center gap-0.5 rounded-lg border border-white/8 bg-card p-0.5">
                    {rangeButtons.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setPriceRange(b.id)}
                        aria-pressed={priceRange === b.id}
                        className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                          priceRange === b.id
                            ? "bg-sky-500/20 text-sky-100"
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
                    className="rounded px-1.5 py-0.5 text-[11px] text-slate-400 hover:text-slate-200"
                  >
                    Close
                  </button>
                </div>
              </div>

              {priceLoading ? (
                <div className="flex h-24 items-center justify-center text-[11px] text-slate-400">
                  Loading Sorare recent sales...
                </div>
              ) : (
                <SvgTimeSeriesChart
                  points={bucketedPricePoints.points}
                  currency={currency}
                  bucket={bucketedPricePoints.bucket}
                  resetKey={`player-${activePlayer.playerSlug}-${priceRange}-${currency}`}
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
