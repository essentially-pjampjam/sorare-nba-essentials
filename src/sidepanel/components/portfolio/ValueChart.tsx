import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  resolveChartGapMs,
  resolveChartScale,
  splitChartSegmentsByGap,
} from "../../../calculators/portfolioMath";
import type { Currency } from "../../../shared/types";
import { formatMoney } from "../../utils/format";

export interface ChartPoint {
  timestampMs: number;
  valueCents: number;
}

const HEIGHT = 150;
const PAD_LEFT = 52;
const PAD_RIGHT = 10;
const PAD_Y = 10;

function axisMoney(cents: number, currency: Currency): string {
  return cents >= 10_000
    ? formatMoney(cents, currency).replace(/\.\d+$/, "")
    : formatMoney(cents, currency);
}

/**
 * Plain value chart: one line (or loose dots for single sales), a dotted guide line and the
 * highest and lowest value on the left. Mouse, touch and arrow keys pick a point; the caller
 * shows its value.
 */
export function ValueChart({
  points,
  currency,
  guideCents,
  label,
  describePoint,
  activeIdx,
  onActiveIdx,
  looseDots = false,
}: {
  points: ChartPoint[];
  currency: Currency;
  guideCents: number;
  label: string;
  describePoint: (point: ChartPoint) => string;
  activeIdx: number | null;
  onActiveIdx: (idx: number | null) => void;
  looseDots?: boolean;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(360);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w >= 180) setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const values = points.map((p) => p.valueCents);
  const high = Math.max(...values);
  const low = Math.min(...values);
  const scale = resolveChartScale(values);
  const startMs = points[0].timestampMs;
  const spanMs = Math.max(1, points[points.length - 1].timestampMs - startMs);
  const x = (ms: number) => PAD_LEFT + ((ms - startMs) / spanMs) * (width - PAD_LEFT - PAD_RIGHT);
  const y = (cents: number) =>
    HEIGHT - PAD_Y - ((cents - scale.min) / (scale.max - scale.min)) * (HEIGHT - 2 * PAD_Y);
  const segments = looseDots ? [] : splitChartSegmentsByGap(points, resolveChartGapMs(points));
  const hasGap = segments.length > 1;
  const showAllDots = looseDots || points.length <= 12;
  const lastIdx = points.length - 1;
  const shownIdx = activeIdx !== null && activeIdx <= lastIdx ? activeIdx : lastIdx;
  const shown = points[shownIdx];

  const pickNearest = (event: PointerEvent<SVGSVGElement>) => {
    const px = event.clientX - event.currentTarget.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < points.length; i += 1) {
      if (Math.abs(x(points[i].timestampMs) - px) < Math.abs(x(points[best].timestampMs) - px)) {
        best = i;
      }
    }
    onActiveIdx(best);
  };

  const handleKey = (event: KeyboardEvent) => {
    const next = {
      ArrowLeft: Math.max(0, shownIdx - 1),
      ArrowRight: Math.min(lastIdx, shownIdx + 1),
      Home: 0,
      End: lastIdx,
      Escape: null,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onActiveIdx(next);
  };

  return (
    <div ref={boxRef}>
      <svg
        width="100%"
        height={HEIGHT}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={lastIdx}
        aria-valuenow={shownIdx}
        aria-valuetext={`${describePoint(shown)}: ${formatMoney(shown.valueCents, currency)}`}
        className="block touch-pan-y rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
        onPointerMove={pickNearest}
        onPointerDown={pickNearest}
        onPointerLeave={() => onActiveIdx(null)}
        onBlur={() => onActiveIdx(null)}
        onKeyDown={handleKey}
      >
        <line
          x1={PAD_LEFT}
          x2={width - PAD_RIGHT}
          y1={y(guideCents)}
          y2={y(guideCents)}
          className="stroke-slate-500"
          strokeWidth={1}
          strokeDasharray="1 4"
          strokeLinecap="round"
        />
        <text x={PAD_LEFT - 8} y={y(high) + 4} textAnchor="end" className="fill-slate-400 text-[11px] tabular-nums">
          {axisMoney(high, currency)}
        </text>
        {y(low) - y(high) >= 16 && (
          <text x={PAD_LEFT - 8} y={y(low) + 4} textAnchor="end" className="fill-slate-400 text-[11px] tabular-nums">
            {axisMoney(low, currency)}
          </text>
        )}
        {segments.map((segment) => (
          <g key={segment.points[0].timestampMs} className="stroke-sky-400" fill="none" strokeWidth={2}>
            {segment.dashedBridgeFromPrev && (
              <line
                x1={x(segment.dashedBridgeFromPrev.from.timestampMs)}
                y1={y(segment.dashedBridgeFromPrev.from.valueCents)}
                x2={x(segment.dashedBridgeFromPrev.to.timestampMs)}
                y2={y(segment.dashedBridgeFromPrev.to.valueCents)}
                strokeDasharray="4 5"
                strokeOpacity={0.6}
              />
            )}
            <polyline
              points={segment.points.map((p) => `${x(p.timestampMs)},${y(p.valueCents)}`).join(" ")}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </g>
        ))}
        {points.map((p, i) =>
          showAllDots || i === lastIdx ? (
            <circle key={`${p.timestampMs}-${i}`} cx={x(p.timestampMs)} cy={y(p.valueCents)} r={3} className="fill-sky-400" />
          ) : null,
        )}
        {activeIdx !== null && (
          <g>
            <line
              x1={x(shown.timestampMs)}
              x2={x(shown.timestampMs)}
              y1={PAD_Y}
              y2={HEIGHT - PAD_Y}
              className="stroke-slate-500"
              strokeWidth={1}
            />
            <circle cx={x(shown.timestampMs)} cy={y(shown.valueCents)} r={5} className="fill-sky-300 stroke-card" strokeWidth={2} />
          </g>
        )}
      </svg>
      <div className="flex justify-between pl-[52px] pr-2.5 text-[11px] text-slate-400">
        <span>{describePoint(points[0])}</span>
        <span>{describePoint(points[lastIdx])}</span>
      </div>
      {hasGap && <p className="mt-1 text-[11px] text-slate-400">Dashed line: no prices were saved then.</p>}
    </div>
  );
}
