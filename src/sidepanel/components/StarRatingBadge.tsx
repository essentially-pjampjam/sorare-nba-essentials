import { useId } from "react";
import type { StarDisplayMode } from "../../shared/types";

interface StarRatingBadgeProps {
  stars: number;
  mode?: StarDisplayMode;
  variant?: "card_corner" | "row_badge";
  est?: boolean;
  title?: string;
}

interface TierVisual {
  wrapper: string;
  starColor: string;
  textColor: string;
  supercharged: boolean;
}

function getStarTierVisual(stars: number): TierVisual {
  if (stars >= 5) {
    return {
      wrapper: "border-amber-300/75 bg-amber-950/90 jam-star-supercharged",
      starColor: "#fcd34d",
      textColor: "text-amber-200",
      supercharged: true,
    };
  }
  if (stars >= 4) {
    return {
      wrapper:
        "border-violet-400/65 bg-violet-950/88 shadow-[0_0_8px_rgba(167,139,250,0.4)]",
      starColor: "#c4b5fd",
      textColor: "text-violet-200",
      supercharged: false,
    };
  }
  if (stars >= 3) {
    return {
      wrapper:
        "border-sky-400/55 bg-sky-950/85 shadow-[0_0_6px_rgba(56,189,248,0.28)]",
      starColor: "#7dd3fc",
      textColor: "text-sky-200",
      supercharged: false,
    };
  }
  if (stars >= 2) {
    return {
      wrapper: "border-emerald-400/45 bg-emerald-950/80",
      starColor: "#6ee7b7",
      textColor: "text-emerald-200",
      supercharged: false,
    };
  }
  return {
    wrapper: "border-white/15 bg-black/80",
    starColor: "#cbd5e1",
    textColor: "text-slate-300",
    supercharged: false,
  };
}

const STAR_PATH =
  "M12 2.2l2.92 5.92 6.53.95-4.72 4.6 1.11 6.5L12 17.1l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.2z";

function StarIcon({
  size,
  color,
  half = false,
  uid,
}: {
  size: number;
  color: string;
  half?: boolean;
  uid: string;
}) {
  if (!half) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="block shrink-0"
      >
        <path d={STAR_PATH} fill={color} />
      </svg>
    );
  }
  const clipId = `half-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="block shrink-0"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="0" width="12" height="24" />
        </clipPath>
      </defs>
      <path d={STAR_PATH} fill={color} fillOpacity={0.22} />
      <path d={STAR_PATH} fill={color} clipPath={`url(#${clipId})`} />
    </svg>
  );
}

function splitStars(raw: number): { full: number; half: boolean } {
  const clamped = Math.max(0.5, Math.min(5, Math.round(raw * 2) / 2));
  const full = Math.floor(clamped);
  const half = clamped - full >= 0.4;
  return { full, half };
}

function ConstellationCluster({
  full,
  half,
  size,
  color,
  uid,
}: {
  full: number;
  half: boolean;
  size: number;
  color: string;
  uid: string;
}) {
  const s = (key: string, isHalf = false) => (
    <StarIcon key={key} size={size} color={color} half={isHalf} uid={`${uid}-${key}`} />
  );

  // Build geometric rows matching requested star formations:
  // 0.5/1: centered single, 2: line of 2, 3: triangle (1 over 2), 4: 2x2 square, 5: 2-1-2 star cluster
  const rows: React.ReactNode[][] = [];
  if (full === 0) {
    rows.push([s("h", true)]);
  } else if (full === 1) {
    rows.push(half ? [s("f0"), s("h", true)] : [s("f0")]);
  } else if (full === 2) {
    rows.push([s("f0"), s("f1")]);
    if (half) rows.push([s("h", true)]);
  } else if (full === 3) {
    rows.push([s("f0")]);
    rows.push([s("f1"), s("f2")]);
    if (half) rows.push([s("h", true)]);
  } else if (full === 4) {
    rows.push([s("f0"), s("f1")]);
    rows.push([s("f2"), s("f3")]);
    if (half) rows.push([s("h", true)]);
  } else {
    rows.push([s("f0"), s("f1")]);
    rows.push([s("f2")]);
    rows.push([s("f3"), s("f4")]);
  }

  return (
    <span className="inline-flex flex-col items-center justify-center gap-[1px]">
      {rows.map((row, idx) => (
        <span key={idx} className="inline-flex items-center justify-center gap-[1px]">
          {row}
        </span>
      ))}
    </span>
  );
}

/**
 * Displays Sorare NBA player star cost using either a stacked vertical column,
 * geometric constellation cluster, or classic numeric pill, with tiered glow styling.
 */
export function StarRatingBadge({
  stars,
  mode = "vertical",
  variant = "card_corner",
  est = false,
  title,
}: StarRatingBadgeProps) {
  const uid = useId();
  const clamped = Math.max(0.5, Math.min(5, Math.round(stars * 2) / 2));
  const label = Number.isInteger(clamped) ? String(clamped) : clamped.toFixed(1);
  const { full, half } = splitStars(clamped);
  const visual = getStarTierVisual(clamped);
  const iconSize = variant === "card_corner" ? 7 : 8.5;
  const hoverTitle = title ?? `${label}★ star rating${est ? " (est.)" : ""}`;

  if (mode === "number_only") {
    return (
      <span
        title={hoverTitle}
        className={`inline-flex items-center rounded border px-1 py-0.5 font-bold leading-none tabular-nums ${
          variant === "card_corner" ? "text-[8.5px]" : "text-[10px]"
        } ${visual.wrapper} ${visual.textColor}`}
      >
        {label}
        {est && <span className="ml-0.5 text-[7.5px] font-normal opacity-70">e</span>}
      </span>
    );
  }

  if (mode === "number_star") {
    return (
      <span
        title={hoverTitle}
        className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.5 font-bold leading-none tabular-nums ${
          variant === "card_corner" ? "text-[8.5px]" : "text-[10px]"
        } ${visual.wrapper} ${visual.textColor}`}
      >
        <span>{label}★</span>
        {est && <span className="text-[7.5px] font-normal opacity-70">est.</span>}
      </span>
    );
  }

  if (mode === "both") {
    return (
      <span
        title={hoverTitle}
        className={`inline-flex items-center gap-1 rounded border px-1 py-0.5 font-bold leading-none tabular-nums ${
          variant === "card_corner" ? "text-[8.5px]" : "text-[9.5px]"
        } ${visual.wrapper} ${visual.textColor}`}
      >
        <ConstellationCluster
          full={full}
          half={half}
          size={iconSize - 1}
          color={visual.starColor}
          uid={uid}
        />
        <span>{label}</span>
      </span>
    );
  }

  if (mode === "constellation") {
    return (
      <span
        title={hoverTitle}
        aria-label={`${label} stars`}
        className={`inline-flex flex-col items-center justify-center rounded border ${
          variant === "card_corner" ? "px-1 py-1" : "min-w-[22px] px-1 py-1"
        } ${visual.wrapper}`}
      >
        <ConstellationCluster
          full={full}
          half={half}
          size={iconSize}
          color={visual.starColor}
          uid={uid}
        />
      </span>
    );
  }

  // Default: "vertical" stack locked from top to bottom + centered half star if any
  return (
    <span
      title={hoverTitle}
      aria-label={`${label} stars`}
      className={`inline-flex flex-col items-center justify-start gap-[1px] rounded border ${
        variant === "card_corner" ? "px-0.5 py-1" : "min-w-[16px] px-1 py-1"
      } ${visual.wrapper}`}
    >
      {Array.from({ length: full }).map((_, i) => (
        <StarIcon
          key={i}
          size={iconSize}
          color={visual.starColor}
          uid={`${uid}-v${i}`}
        />
      ))}
      {half && (
        <StarIcon
          size={iconSize}
          color={visual.starColor}
          half
          uid={`${uid}-vh`}
        />
      )}
    </span>
  );
}
