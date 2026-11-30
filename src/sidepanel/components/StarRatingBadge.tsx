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
  starColor: string;
  textColor: string;
  filterStyle?: string;
  className: string;
}

/**
 * Every star stays golden regardless of rarity or count; higher star tiers gain
 * progressively richer gold tones, drop-shadow halo, and 5★ radiant shimmer.
 */
function getStarTierVisual(stars: number): TierVisual {
  if (stars >= 5) {
    return {
      starColor: "#fef08a",
      textColor: "text-amber-200",
      className: "jam-star-5-glow",
    };
  }
  if (stars >= 4) {
    return {
      starColor: "#fde047",
      textColor: "text-yellow-200",
      filterStyle: "drop-shadow(0 0 4px rgba(250, 204, 21, 0.55))",
      className: "",
    };
  }
  if (stars >= 3) {
    return {
      starColor: "#fcd34d",
      textColor: "text-amber-300",
      filterStyle: "drop-shadow(0 0 2.5px rgba(251, 191, 36, 0.38))",
      className: "",
    };
  }
  if (stars >= 2) {
    return {
      starColor: "#fbbf24",
      textColor: "text-amber-300",
      filterStyle: "drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.7))",
      className: "",
    };
  }
  return {
    starColor: "#f59e0b",
    textColor: "text-amber-400",
    filterStyle: "drop-shadow(0 1px 1px rgba(0, 0, 0, 0.65))",
    className: "",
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

  // Explicit geometric shapes:
  // 0.5 / 1: single centered, 1.5: centered stack/pair, 2: horizontal line,
  // 3: triangle (1 top center over 2 bottom), 4: 2x2 square, 5: 5-point pentagon star shape
  if (full === 5) {
    return (
      <span className="inline-flex flex-col items-center justify-center leading-none">
        <span className="inline-flex items-center justify-center">{s("p0")}</span>
        <span className="inline-flex items-center justify-center gap-[4px] -mt-[1px]">
          {s("p1")}
          {s("p2")}
        </span>
        <span className="inline-flex items-center justify-center gap-[1px] -mt-[0.5px]">
          {s("p3")}
          {s("p4")}
        </span>
      </span>
    );
  }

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
  } else {
    rows.push([s("f0"), s("f1")]);
    rows.push([s("f2"), s("f3")]);
    if (half) rows.push([s("h", true)]);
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
 * Displays Sorare NBA player star cost in pure gold with progressive glow:
 * borderless floating column (vertical) or geometric shape (constellation), plus numeric modes.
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
  const iconSize = variant === "card_corner" ? 7.5 : 8.5;
  const hoverTitle = title ?? `${label}★ star rating${est ? " (est.)" : ""}`;
  const pillChrome =
    variant === "card_corner"
      ? "rounded bg-black/70 px-1 py-0.5 backdrop-blur-xs"
      : "rounded px-1 py-0.5 bg-amber-400/10";

  if (mode === "number_only") {
    return (
      <span
        title={hoverTitle}
        style={visual.filterStyle ? { filter: visual.filterStyle } : undefined}
        className={`inline-flex items-center font-bold leading-none tabular-nums ${pillChrome} ${
          variant === "card_corner" ? "text-[8.5px]" : "text-[10px]"
        } ${visual.textColor} ${visual.className}`}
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
        style={visual.filterStyle ? { filter: visual.filterStyle } : undefined}
        className={`inline-flex items-center gap-0.5 font-bold leading-none tabular-nums ${pillChrome} ${
          variant === "card_corner" ? "text-[8.5px]" : "text-[10px]"
        } ${visual.textColor} ${visual.className}`}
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
        style={visual.filterStyle ? { filter: visual.filterStyle } : undefined}
        className={`inline-flex items-center gap-1 font-bold leading-none tabular-nums ${
          variant === "card_corner" ? "rounded bg-black/65 px-1 py-0.5 text-[8.5px]" : "text-[9.5px]"
        } ${visual.textColor} ${visual.className}`}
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
        style={visual.filterStyle ? { filter: visual.filterStyle } : undefined}
        className={`inline-flex flex-col items-center justify-center bg-transparent ${visual.className}`}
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

  // Default: borderless vertical stack locked from top to bottom + centered half star
  return (
    <span
      title={hoverTitle}
      aria-label={`${label} stars`}
      style={visual.filterStyle ? { filter: visual.filterStyle } : undefined}
      className={`inline-flex flex-col items-center justify-start gap-[0.5px] bg-transparent ${visual.className}`}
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
