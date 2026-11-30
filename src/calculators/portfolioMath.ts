import type {
  AccountDealRecord,
  CardOwnershipRecord,
  Currency,
  GalleryCard,
  PlayerPricePoint,
  PortfolioBucketGranularity,
  PortfolioRarityScope,
  PortfolioSnapshot,
  PortfolioTimeRange,
  Rarity,
  WrappedSaleRecord,
} from "../shared/types";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const HOURLY_RETENTION_MS = 72 * HOUR_MS;
export const DEFAULT_EUR_TO_USD = 1.08;
const PRO_RARITIES: readonly Rarity[] = ["limited", "rare", "super_rare", "unique"];

/**
 * Converts currency cents between EUR and USD using either a live FX ratio
 * observed from Sorare or `DEFAULT_EUR_TO_USD`.
 */
export function convertCurrencyCents(
  cents: number,
  from: Currency,
  to: Currency,
  eurToUsd: number = DEFAULT_EUR_TO_USD,
): number {
  if (from === to || !Number.isFinite(cents)) return cents;
  const rate =
    Number.isFinite(eurToUsd) && eurToUsd >= 0.5 && eurToUsd <= 2.5
      ? eurToUsd
      : DEFAULT_EUR_TO_USD;
  return from === "EUR" ? Math.round(cents * rate) : Math.round(cents / rate);
}

/**
 * Converts a nullable card floor/bid cent value from its stored currency into `to`.
 * When `from` is omitted, assumes the value is already expressed in `to`.
 */
export function convertCardPriceCents(
  cents: number | null | undefined,
  from: Currency | undefined,
  to: Currency,
  eurToUsd: number = DEFAULT_EUR_TO_USD,
): number | null {
  if (typeof cents !== "number" || !Number.isFinite(cents)) return null;
  return convertCurrencyCents(cents, from ?? to, to, eurToUsd);
}
const RARITY_LABELS: Record<Rarity, string> = {
  limited: "Limited",
  rare: "Rare",
  super_rare: "Super Rare",
  unique: "Unique",
};
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export type ResolvedPortfolioBucket = Exclude<PortfolioBucketGranularity, "auto">;

/** Formats a UTC timestamp into YYYY-MM-DD for daily portfolio snapshots. */
export function toUtcDateKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Formats a UTC timestamp into YYYY-MM-DDTHH for hourly intraday snapshots. */
export function toUtcHourKey(ms: number): string {
  const d = new Date(ms);
  return `${toUtcDateKey(ms)}T${String(d.getUTCHours()).padStart(2, "0")}`;
}

/** Formats a UTC timestamp into YYYY-MM-DD of the Monday starting its UTC ISO week. */
function toUtcWeekMondayKey(ms: number): string {
  const d = new Date(ms);
  const dow = d.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + diffToMonday));
  return toUtcDateKey(monday.getTime());
}

/** Computes ISO week number (1..53) in UTC for compact week tick labels (`W47`). */
function getUtcIsoWeekNumber(ms: number): number {
  const d = new Date(Date.UTC(new Date(ms).getUTCFullYear(), new Date(ms).getUTCMonth(), new Date(ms).getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
}

/**
 * Upserts a portfolio snapshot (retaining hourly `bucketKey` resolution for recent 72h,
 * and compacting snapshots older than 72h down to 1 daily closing snapshot per date+rarity+currency).
 */
export function upsertPortfolioSnapshot(
  existing: PortfolioSnapshot[],
  next: PortfolioSnapshot,
  maxRecords = 900,
): PortfolioSnapshot[] {
  const allRaw = [...existing, next];
  let maxTs = next.capturedAtMs;
  for (const item of existing) {
    if (item.capturedAtMs > maxTs) maxTs = item.capturedAtMs;
  }
  const hourlyCutoffMs = maxTs - HOURLY_RETENTION_MS;

  const map = new Map<string, PortfolioSnapshot>();
  for (const rawItem of allRaw) {
    const keepHourly = Boolean(rawItem.bucketKey) && rawItem.capturedAtMs >= hourlyCutoffMs;
    const item: PortfolioSnapshot = keepHourly
      ? rawItem
      : rawItem.bucketKey
        ? { ...rawItem, bucketKey: undefined }
        : rawItem;
    const key = `${item.bucketKey ?? item.date}|${item.rarity}|${item.currency}`;
    const prev = map.get(key);
    if (!prev || item.capturedAtMs >= prev.capturedAtMs) {
      map.set(key, item);
    }
  }
  return Array.from(map.values())
    .sort((a, b) => a.capturedAtMs - b.capturedAtMs || a.date.localeCompare(b.date))
    .slice(-maxRecords);
}

export interface PortfolioSeriesResult {
  points: PortfolioSnapshot[];
  latestValueCents: number;
  startValueCents: number;
  highValueCents: number;
  lowValueCents: number;
  deltaCents: number;
  deltaPct: number | null;
  drawdownFromHighPct: number | null;
}

function resolveWindowMs(range: PortfolioTimeRange): number {
  if (range === "24h") return DAY_MS;
  if (range === "day") return 7 * DAY_MS;
  if (range === "week") return 30 * DAY_MS;
  if (range === "month") return 180 * DAY_MS;
  if (range === "year") return 365 * DAY_MS;
  return Infinity;
}

function normalizeSnapshotCurrency(
  snapshot: PortfolioSnapshot,
  targetCurrency: Currency,
  eurToUsd: number,
): PortfolioSnapshot {
  if (snapshot.currency === targetCurrency) return snapshot;
  return {
    ...snapshot,
    totalFloorCents: convertCurrencyCents(
      snapshot.totalFloorCents,
      snapshot.currency,
      targetCurrency,
      eurToUsd,
    ),
    currency: targetCurrency,
  };
}

/**
 * Selects one preferred snapshot per `(bucketKey ?? date, rarity)` slot: prefers snapshots
 * already captured in `currency`, and converts opposite-currency snapshots when no native
 * snapshot exists so toggling `USD <-> EUR` preserves chart continuity.
 */
function resolveSnapshotsForCurrency(
  snapshots: PortfolioSnapshot[],
  currency: Currency,
  eurToUsd: number,
): PortfolioSnapshot[] {
  const bestBySlotAndRarity = new Map<string, PortfolioSnapshot>();
  for (const s of snapshots) {
    const slotKey = s.bucketKey ?? s.date;
    const key = `${slotKey}|${s.rarity}`;
    const prev = bestBySlotAndRarity.get(key);
    if (!prev) {
      bestBySlotAndRarity.set(key, s);
      continue;
    }
    const prevNative = prev.currency === currency;
    const nextNative = s.currency === currency;
    if (nextNative && !prevNative) {
      bestBySlotAndRarity.set(key, s);
    } else if (nextNative === prevNative && s.capturedAtMs >= prev.capturedAtMs) {
      bestBySlotAndRarity.set(key, s);
    }
  }
  return Array.from(bestBySlotAndRarity.values()).map((s) =>
    normalizeSnapshotCurrency(s, currency, eurToUsd),
  );
}

/**
 * Filters snapshots for a single rarity OR `"all"` Pro rarities combined, for a currency and range.
 * When `rarity === "all"`, groups by `bucketKey ?? date` so intraday hourly snapshots stay hourly
 * in `24H` while daily history aggregates across distinct Pro rarities. Converts cross-currency
 * snapshots using `eurToUsd` whenever a native snapshot in `currency` is not present.
 */
export function summarizePortfolioSeries(
  snapshots: PortfolioSnapshot[],
  rarity: PortfolioRarityScope,
  currency: Currency,
  range: PortfolioTimeRange,
  nowMs: number = Date.now(),
  eurToUsd: number = DEFAULT_EUR_TO_USD,
): PortfolioSeriesResult {
  const windowMs = resolveWindowMs(range);
  const cutoffMs = Number.isFinite(windowMs) ? nowMs - windowMs : -Infinity;
  const currencySnapshots = resolveSnapshotsForCurrency(snapshots, currency, eurToUsd);

  let matching: PortfolioSnapshot[];
  if (rarity === "all") {
    const bySlot = new Map<string, PortfolioSnapshot[]>();
    for (const s of currencySnapshots) {
      const slotKey = s.bucketKey ?? s.date;
      const list = bySlot.get(slotKey);
      if (list) list.push(s);
      else bySlot.set(slotKey, [s]);
    }
    const combined: PortfolioSnapshot[] = [];
    for (const [, items] of bySlot.entries()) {
      const explicitAll = items.find((item) => item.rarity === "all");
      if (explicitAll) {
        combined.push(explicitAll);
        continue;
      }
      const perRarity = new Map<Rarity, PortfolioSnapshot>();
      for (const item of items) {
        if (PRO_RARITIES.includes(item.rarity as Rarity)) {
          perRarity.set(item.rarity as Rarity, item);
        }
      }
      if (perRarity.size === 0) continue;
      let totalFloorCents = 0;
      let cardCount = 0;
      let pricedCardCount = 0;
      let capturedAtMs = 0;
      let date = items[0].date;
      let bucketKey = items[0].bucketKey;
      for (const item of perRarity.values()) {
        totalFloorCents += item.totalFloorCents;
        cardCount += item.cardCount;
        pricedCardCount += item.pricedCardCount;
        if (item.capturedAtMs >= capturedAtMs) {
          capturedAtMs = item.capturedAtMs;
          date = item.date;
          bucketKey = item.bucketKey;
        }
      }
      combined.push({
        date,
        ...(bucketKey ? { bucketKey } : {}),
        totalFloorCents,
        cardCount,
        pricedCardCount,
        rarity: "all",
        currency,
        capturedAtMs,
      });
    }
    matching = combined.sort((a, b) => a.capturedAtMs - b.capturedAtMs || a.date.localeCompare(b.date));
  } else {
    matching = currencySnapshots
      .filter((s) => s.rarity === rarity)
      .sort((a, b) => a.capturedAtMs - b.capturedAtMs || a.date.localeCompare(b.date));
  }

  const inWindow = Number.isFinite(cutoffMs)
    ? matching.filter((s) => s.capturedAtMs >= cutoffMs)
    : matching;
  const points =
    range === "all"
      ? matching
      : inWindow.length > 0
        ? inWindow
        : range === "24h"
          ? matching.slice(-6)
          : matching.slice(-14);

  if (points.length === 0) {
    return {
      points: [],
      latestValueCents: 0,
      startValueCents: 0,
      highValueCents: 0,
      lowValueCents: 0,
      deltaCents: 0,
      deltaPct: null,
      drawdownFromHighPct: null,
    };
  }

  const startValueCents = points[0].totalFloorCents;
  const latestValueCents = points[points.length - 1].totalFloorCents;
  let highValueCents = points[0].totalFloorCents;
  let lowValueCents = points[0].totalFloorCents;
  for (const p of points) {
    if (p.totalFloorCents > highValueCents) highValueCents = p.totalFloorCents;
    if (p.totalFloorCents < lowValueCents) lowValueCents = p.totalFloorCents;
  }
  const deltaCents = latestValueCents - startValueCents;
  const deltaPct =
    startValueCents > 0 ? Math.round((deltaCents / startValueCents) * 1000) / 10 : null;
  const drawdownFromHighPct =
    highValueCents > 0
      ? Math.round(((latestValueCents - highValueCents) / highValueCents) * 1000) / 10
      : null;

  return {
    points,
    latestValueCents,
    startValueCents,
    highValueCents,
    lowValueCents,
    deltaCents,
    deltaPct,
    drawdownFromHighPct,
  };
}

export interface BucketedChartPoint {
  bucketKey: string;
  timestampMs: number;
  valueCents: number;
  tickLabel: string;
  tooltipLabel: string;
  cardCount?: number;
  pricedCardCount?: number;
  isLiveAnchor?: boolean;
}

/** Chooses the active dot granularity (`hour` / `day` / `week` / `month` / `year`) for a range or override. */
export function resolvePortfolioBucket(
  range: PortfolioTimeRange,
  requested: PortfolioBucketGranularity,
  spanMs: number = 0,
): ResolvedPortfolioBucket {
  if (requested !== "auto") return requested;
  if (range === "24h") return "hour";
  if (range === "day" || range === "week") return "day";
  if (range === "month") return "week";
  if (range === "year") return "month";
  return spanMs > 540 * DAY_MS ? "year" : "month";
}

/** Formats concise X-axis tick labels matching CS2 portfolio chart standards. */
export function formatBucketTickLabel(
  tsMs: number,
  bucket: ResolvedPortfolioBucket,
): string {
  const d = new Date(tsMs);
  if (bucket === "hour") {
    return `${String(d.getUTCHours()).padStart(2, "0")}:00`;
  }
  if (bucket === "day") {
    return `${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  }
  if (bucket === "week") {
    return `W${getUtcIsoWeekNumber(tsMs)}`;
  }
  if (bucket === "month") {
    return `${SHORT_MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(-2)}`;
  }
  return String(d.getUTCFullYear());
}

/**
 * Default maximum number of visible dots displayed in the interactive chart viewport
 * before the user scrolls back via the top history brush or zooms into a custom range.
 */
export const DEFAULT_MAX_VISIBLE_DOTS: Record<ResolvedPortfolioBucket, number> = {
  hour: 48,
  day: 45,
  week: 52,
  month: 36,
  year: 20,
};

/** Computes the initial `[startIdx, endIdx]` viewport window capped per bucket granularity. */
export function computeInitialChartViewport(
  totalPoints: number,
  bucket: ResolvedPortfolioBucket,
): { startIdx: number; endIdx: number } {
  if (totalPoints <= 1) {
    return { startIdx: 0, endIdx: Math.max(0, totalPoints - 1) };
  }
  const cap = DEFAULT_MAX_VISIBLE_DOTS[bucket];
  if (totalPoints <= cap) {
    return { startIdx: 0, endIdx: totalPoints - 1 };
  }
  return { startIdx: totalPoints - cap, endIdx: totalPoints - 1 };
}

/** Formats unambiguous axis tick labels adapted to the visible span and dot bucket. */
export function formatTimeAxisTick(
  tsMs: number,
  bucket: ResolvedPortfolioBucket,
  visibleSpanMs: number = 0,
): string {
  const d = new Date(tsMs);
  const mon = SHORT_MONTHS[d.getUTCMonth()];
  const day = d.getUTCDate();
  const yy = String(d.getUTCFullYear()).slice(-2);
  const hh = String(d.getUTCHours()).padStart(2, "0");

  if (bucket === "hour") {
    return visibleSpanMs > 36 * HOUR_MS ? `${mon} ${day} ${hh}h` : `${hh}:00`;
  }
  if (bucket === "day") {
    return visibleSpanMs > 300 * DAY_MS ? `${mon} ${day} '${yy}` : `${mon} ${day}`;
  }
  if (bucket === "week") {
    return visibleSpanMs > 180 * DAY_MS ? `W${getUtcIsoWeekNumber(tsMs)} '${yy}` : `${mon} ${day}`;
  }
  if (bucket === "month") {
    return `${mon} '${yy}`;
  }
  return String(d.getUTCFullYear());
}

/** Formats crisp date/time header copy inside the floating dot hover tooltip. */
export function formatHoverDateLabel(
  tsMs: number,
  bucket: ResolvedPortfolioBucket,
): string {
  const d = new Date(tsMs);
  const mon = SHORT_MONTHS[d.getUTCMonth()];
  const day = d.getUTCDate();
  const yyyy = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  if (bucket === "hour") return `${mon} ${day}, ${yyyy} • ${hh}:00 UTC`;
  if (bucket === "day") return `${mon} ${day}, ${yyyy}`;
  if (bucket === "week") return `Week of ${mon} ${day}, ${yyyy}`;
  if (bucket === "month") return `${mon} ${yyyy}`;
  return String(yyyy);
}

/** Selects non-overlapping pixel-aligned X-axis ticks separated by at least `minGapPx`. */
export function selectSpacedAxisTicks(
  points: ReadonlyArray<{ x: number; timestampMs: number }>,
  bucket: ResolvedPortfolioBucket,
  visibleSpanMs: number,
  minGapPx = 62,
): Array<{ x: number; label: string }> {
  if (points.length === 0) return [];
  if (points.length === 1) {
    return [{ x: points[0].x, label: formatTimeAxisTick(points[0].timestampMs, bucket, visibleSpanMs) }];
  }
  const first = points[0];
  const last = points[points.length - 1];
  const chosen: Array<{ x: number; label: string }> = [
    { x: first.x, label: formatTimeAxisTick(first.timestampMs, bucket, visibleSpanMs) },
  ];
  let lastX = first.x;
  const maxRightX = last.x - Math.max(36, minGapPx * 0.8);

  for (let i = 1; i < points.length - 1; i += 1) {
    const pt = points[i];
    if (pt.x - lastX >= minGapPx && pt.x <= maxRightX) {
      const label = formatTimeAxisTick(pt.timestampMs, bucket, visibleSpanMs);
      if (chosen[chosen.length - 1]?.label !== label) {
        chosen.push({ x: pt.x, label });
        lastX = pt.x;
      }
    }
  }
  if (last.x - first.x >= 32) {
    const lastLabel = formatTimeAxisTick(last.timestampMs, bucket, visibleSpanMs);
    chosen.push({ x: last.x, label: lastLabel });
  }
  return chosen;
}

function resolveTimeBucketKey(tsMs: number, bucket: ResolvedPortfolioBucket): string {
  const d = new Date(tsMs);
  if (bucket === "hour") return toUtcHourKey(tsMs);
  if (bucket === "day") return toUtcDateKey(tsMs);
  if (bucket === "week") return toUtcWeekMondayKey(tsMs);
  if (bucket === "month") {
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  return String(d.getUTCFullYear());
}

/**
 * Downsamples time-series observations into closing dots per Hour / Day / Week / Month / Year bucket,
 * preserving any explicit live anchor point as the final dot when distinct.
 */
export function bucketChartPoints<T extends { timestampMs: number; valueCents: number }>(
  points: T[],
  bucket: ResolvedPortfolioBucket,
  getMeta?: (item: T) => {
    cardCount?: number;
    pricedCardCount?: number;
    suffix?: string;
    isLiveAnchor?: boolean;
  },
): BucketedChartPoint[] {
  if (points.length === 0) return [];
  const sorted = [...points].sort((a, b) => a.timestampMs - b.timestampMs);
  const byBucket = new Map<
    string,
    {
      item: T;
      meta?: {
        cardCount?: number;
        pricedCardCount?: number;
        suffix?: string;
        isLiveAnchor?: boolean;
      };
    }
  >();
  let liveAnchorEntry: {
    item: T;
    meta?: {
      cardCount?: number;
      pricedCardCount?: number;
      suffix?: string;
      isLiveAnchor?: boolean;
    };
  } | null = null;

  for (const item of sorted) {
    const meta = getMeta?.(item);
    if (meta?.isLiveAnchor) {
      liveAnchorEntry = { item, meta };
      continue;
    }
    const key = resolveTimeBucketKey(item.timestampMs, bucket);
    const prev = byBucket.get(key);
    if (!prev || item.timestampMs >= prev.item.timestampMs) {
      byBucket.set(key, { item, meta });
    }
  }

  const out: BucketedChartPoint[] = [];
  for (const [key, entry] of Array.from(byBucket.entries()).sort(
    (a, b) => a[1].item.timestampMs - b[1].item.timestampMs,
  )) {
    const tick = formatBucketTickLabel(entry.item.timestampMs, bucket);
    const baseLabel =
      bucket === "hour"
        ? `${toUtcDateKey(entry.item.timestampMs)} ${tick} UTC`
        : bucket === "week"
          ? `Week of ${key} (${tick})`
          : key;
    const suffix = entry.meta?.suffix ? ` • ${entry.meta.suffix}` : "";
    out.push({
      bucketKey: key,
      timestampMs: entry.item.timestampMs,
      valueCents: entry.item.valueCents,
      tickLabel: tick,
      tooltipLabel: `${baseLabel}${suffix}`,
      cardCount: entry.meta?.cardCount,
      pricedCardCount: entry.meta?.pricedCardCount,
      isLiveAnchor: false,
    });
  }

  if (liveAnchorEntry) {
    const ts = liveAnchorEntry.item.timestampMs;
    out.push({
      bucketKey: `live_${ts}`,
      timestampMs: ts,
      valueCents: liveAnchorEntry.item.valueCents,
      tickLabel: "Today",
      tooltipLabel: `${toUtcDateKey(ts)} (${liveAnchorEntry.meta?.suffix ?? "Live Floor"})`,
      cardCount: liveAnchorEntry.meta?.cardCount,
      pricedCardCount: liveAnchorEntry.meta?.pricedCardCount,
      isLiveAnchor: true,
    });
  }

  return out;
}

export interface RarityAllocationItem {
  rarity: Rarity;
  label: string;
  cardCount: number;
  pricedCount: number;
  totalFloorCents: number;
  sharePct: number;
}

export interface RarityAllocationBreakdown {
  items: RarityAllocationItem[];
  totalProCards: number;
  totalPricedCards: number;
  totalProFloorCents: number;
  activeRarityCount: number;
}

/** Computes Pro gallery allocation and floor share across Limited, Rare, Super Rare, and Unique. */
export function computeRarityBreakdown(cards: GalleryCard[]): RarityAllocationBreakdown {
  const buckets = new Map<Rarity, { cardCount: number; pricedCount: number; totalFloorCents: number }>();
  for (const r of PRO_RARITIES) {
    buckets.set(r, { cardCount: 0, pricedCount: 0, totalFloorCents: 0 });
  }
  for (const card of cards) {
    if (card.rarity === "common") continue;
    const b = buckets.get(card.rarity as Rarity);
    if (!b) continue;
    b.cardCount += 1;
    if (typeof card.lowestAskCents === "number" && Number.isFinite(card.lowestAskCents) && card.lowestAskCents > 0) {
      b.pricedCount += 1;
      b.totalFloorCents += Math.round(card.lowestAskCents);
    }
  }
  let totalProCards = 0;
  let totalPricedCards = 0;
  let totalProFloorCents = 0;
  let activeRarityCount = 0;
  for (const b of buckets.values()) {
    totalProCards += b.cardCount;
    totalPricedCards += b.pricedCount;
    totalProFloorCents += b.totalFloorCents;
    if (b.cardCount > 0) activeRarityCount += 1;
  }
  const items: RarityAllocationItem[] = PRO_RARITIES.map((rarity) => {
    const b = buckets.get(rarity)!;
    const sharePct =
      totalProFloorCents > 0
        ? Math.round((b.totalFloorCents / totalProFloorCents) * 1000) / 10
        : totalProCards > 0
          ? Math.round((b.cardCount / totalProCards) * 1000) / 10
          : 0;
    return {
      rarity,
      label: RARITY_LABELS[rarity],
      cardCount: b.cardCount,
      pricedCount: b.pricedCount,
      totalFloorCents: b.totalFloorCents,
      sharePct,
    };
  });
  return {
    items,
    totalProCards,
    totalPricedCards,
    totalProFloorCents,
    activeRarityCount,
  };
}

export interface PortfolioHealthSummary {
  totalFloorCents: number;
  netLiquidationCents: number;
  feePct: number;
  liquidFloorCents: number;
  liquidCount: number;
  vaultFloorCents: number;
  vaultCount: number;
  inLineupFloorCents: number;
  inLineupCount: number;
  stagnantFloorCents: number;
  stagnantCount: number;
  top3ConcentrationPct: number | null;
}

/**
 * CS2-style liquidity, storage ("Vault"), lineup-lock, dead-money stagnation,
 * top-3 concentration, and net-after-fee cash liquidation metrics.
 */
export function computePortfolioHealth(
  cards: GalleryCard[],
  feePct = 5,
): PortfolioHealthSummary {
  let totalFloorCents = 0;
  let liquidFloorCents = 0;
  let liquidCount = 0;
  let vaultFloorCents = 0;
  let vaultCount = 0;
  let inLineupFloorCents = 0;
  let inLineupCount = 0;
  let stagnantFloorCents = 0;
  let stagnantCount = 0;
  const pricedFloors: number[] = [];

  for (const card of cards) {
    if (card.rarity === "common") continue;
    const ask =
      typeof card.lowestAskCents === "number" &&
      Number.isFinite(card.lowestAskCents) &&
      card.lowestAskCents > 0
        ? Math.round(card.lowestAskCents)
        : 0;
    if (ask > 0) {
      totalFloorCents += ask;
      pricedFloors.push(ask);
    }
    if (card.sealed) {
      vaultCount += 1;
      vaultFloorCents += ask;
    } else if ((card.openedLineupIds?.length ?? 0) > 0) {
      inLineupCount += 1;
      inLineupFloorCents += ask;
    } else {
      liquidCount += 1;
      liquidFloorCents += ask;
    }
    if (card.seasonGamesPlayed === 0) {
      stagnantCount += 1;
      stagnantFloorCents += ask;
    }
  }

  pricedFloors.sort((a, b) => b - a);
  const top3Sum = pricedFloors.slice(0, 3).reduce((s, v) => s + v, 0);
  const top3ConcentrationPct =
    totalFloorCents > 0 ? Math.round((top3Sum / totalFloorCents) * 1000) / 10 : null;
  const netLiquidationCents = Math.max(0, Math.round(totalFloorCents * (1 - feePct / 100)));

  return {
    totalFloorCents,
    netLiquidationCents,
    feePct,
    liquidFloorCents,
    liquidCount,
    vaultFloorCents,
    vaultCount,
    inLineupFloorCents,
    inLineupCount,
    stagnantFloorCents,
    stagnantCount,
    top3ConcentrationPct,
  };
}

export interface HistoricalTimelinePoint {
  date: string;
  timestampMs: number;
  cumulativeCostCents: number;
  netInvestedCents: number;
  cardCount: number;
  liveAnchorCents?: number | null;
  label: string;
}

export interface AccountActivityStats {
  totalBoughtCents: number;
  boughtCount: number;
  auctionWonCents: number;
  auctionWonCount: number;
  totalSoldCents: number;
  soldCount: number;
  tradeCount: number;
  netMarketFlowCents: number;
}

/** Summarizes NBA buys, auction wins, sales, P2P trades, and net market flow from synced deals. */
export function computeAccountActivityStats(
  deals: ReadonlyArray<AccountDealRecord>,
): AccountActivityStats {
  let totalBoughtCents = 0;
  let boughtCount = 0;
  let auctionWonCents = 0;
  let auctionWonCount = 0;
  let totalSoldCents = 0;
  let soldCount = 0;
  let tradeCount = 0;

  for (const d of deals) {
    if (!d || d.rarity === "common") continue;
    const amt = Math.max(0, Math.round(d.priceCents || 0));
    if (d.kind === "sale") {
      soldCount += 1;
      totalSoldCents += amt;
    } else if (d.kind === "auction_win") {
      auctionWonCount += 1;
      auctionWonCents += amt;
      boughtCount += 1;
      totalBoughtCents += amt;
    } else if (d.kind === "secondary_buy" || d.kind === "primary_buy") {
      boughtCount += 1;
      totalBoughtCents += amt;
    } else if (d.kind === "trade") {
      tradeCount += 1;
    }
  }

  return {
    totalBoughtCents,
    boughtCount,
    auctionWonCents,
    auctionWonCount,
    totalSoldCents,
    soldCount,
    tradeCount,
    netMarketFlowCents: totalSoldCents - totalBoughtCents,
  };
}

/**
 * Reconstructs a chronological historical timeline from earliest account creation / card acquisition
 * & deal history to Today, tracking cumulative cost basis & net invested capital.
 */
export function buildHistoricalCostTimeline(
  records: CardOwnershipRecord[],
  sales: WrappedSaleRecord[],
  currentTotalFloorCents: number,
  accountCreatedAtMs?: number | null,
  nowMs: number = Date.now(),
  deals: ReadonlyArray<AccountDealRecord> = [],
): HistoricalTimelinePoint[] {
  const datedAcq = records
    .filter((r) => typeof r.acquiredAtMs === "number" && Number.isFinite(r.acquiredAtMs) && (r.acquiredAtMs as number) > 0)
    .map((r) => ({
      ts: r.acquiredAtMs as number,
      date: toUtcDateKey(r.acquiredAtMs as number),
      costDelta:
        r.acquiredPriceCents !== null && r.acquiredPriceCents >= 0 ? r.acquiredPriceCents : 0,
      salesDelta: 0,
      cardDelta: 1,
    }));

  const seenSaleIds = new Set<string>();
  const datedSales: Array<{ ts: number; date: string; costDelta: number; salesDelta: number; cardDelta: number }> = [];
  for (const s of sales) {
    if (!Number.isFinite(s.soldAtMs) || s.soldAtMs <= 0 || !(s.priceCents > 0)) continue;
    seenSaleIds.add(s.id);
    datedSales.push({
      ts: s.soldAtMs,
      date: toUtcDateKey(s.soldAtMs),
      costDelta: 0,
      salesDelta: s.priceCents,
      cardDelta: 0,
    });
  }
  for (const d of deals) {
    if (d.kind !== "sale" || seenSaleIds.has(d.id) || !(d.priceCents > 0)) continue;
    seenSaleIds.add(d.id);
    datedSales.push({
      ts: d.occurredAtMs,
      date: toUtcDateKey(d.occurredAtMs),
      costDelta: 0,
      salesDelta: d.priceCents,
      cardDelta: 0,
    });
  }

  const events = [...datedAcq, ...datedSales].sort((a, b) => a.ts - b.ts);
  if (events.length === 0 && !accountCreatedAtMs && currentTotalFloorCents <= 0) {
    return [];
  }

  const out: HistoricalTimelinePoint[] = [];
  if (
    typeof accountCreatedAtMs === "number" &&
    Number.isFinite(accountCreatedAtMs) &&
    accountCreatedAtMs > 0 &&
    (events.length === 0 || accountCreatedAtMs < events[0].ts - DAY_MS)
  ) {
    const startKey = toUtcDateKey(accountCreatedAtMs);
    out.push({
      date: startKey,
      timestampMs: accountCreatedAtMs,
      cumulativeCostCents: 0,
      netInvestedCents: 0,
      cardCount: 0,
      label: `${startKey} (Joined Sorare)`,
    });
  }

  const byDate = new Map<string, { ts: number; cost: number; sold: number; cards: number }>();
  for (const ev of events) {
    const cur = byDate.get(ev.date);
    if (cur) {
      cur.cost += ev.costDelta;
      cur.sold += ev.salesDelta;
      cur.cards += ev.cardDelta;
      cur.ts = Math.max(cur.ts, ev.ts);
    } else {
      byDate.set(ev.date, { ts: ev.ts, cost: ev.costDelta, sold: ev.salesDelta, cards: ev.cardDelta });
    }
  }

  let runningCost = 0;
  let runningSold = 0;
  let runningCards = 0;
  for (const [date, agg] of Array.from(byDate.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    runningCost += agg.cost;
    runningSold += agg.sold;
    runningCards += agg.cards;
    out.push({
      date,
      timestampMs: agg.ts,
      cumulativeCostCents: runningCost,
      netInvestedCents: Math.max(0, runningCost - runningSold),
      cardCount: runningCards,
      label: `${date} (${runningCards} card${runningCards === 1 ? "" : "s"} tracked)`,
    });
  }

  if (currentTotalFloorCents > 0) {
    const todayKey = toUtcDateKey(nowMs);
    out.push({
      date: todayKey,
      timestampMs: nowMs,
      cumulativeCostCents: runningCost,
      netInvestedCents: Math.max(0, runningCost - runningSold),
      cardCount: Math.max(runningCards, records.length),
      liveAnchorCents: currentTotalFloorCents,
      label: `${todayKey} (Today)`,
    });
  }
  return out;
}

export interface CardPnlHighlight {
  cardSlug: string;
  playerSlug: string;
  playerName: string;
  rarity: CardOwnershipRecord["rarity"];
  seasonYear: number;
  acquisitionType: CardOwnershipRecord["acquisitionType"];
  acquiredAtMs: number | null;
  acquiredPriceCents: number;
  currentFloorCents: number | null;
  pnlCents: number | null;
  pnlPct: number | null;
}

export interface PortfolioPnlSummary {
  includedCards: number;
  pairedCards: number;
  excludedCurrentSeasonCards: number;
  totalCostBasisCents: number;
  totalCurrentValueCents: number;
  unrealizedPnlCents: number;
  unrealizedPnlPct: number | null;
  biggestSpend: CardPnlHighlight | null;
  bestAuctionWon: CardPnlHighlight | null;
  bestTrade: CardPnlHighlight | null;
  topGainer: CardPnlHighlight | null;
  topLoser: CardPnlHighlight | null;
  topGainers: CardPnlHighlight[];
  topLosers: CardPnlHighlight[];
  allHighlights: CardPnlHighlight[];
  acquisitionMix: Record<CardOwnershipRecord["acquisitionType"], { count: number; costCents: number }>;
  earliestAcquiredAtMs: number | null;
  unpricedCostCount: number;
  realizedSalesCount: number;
  realizedRevenueCents: number;
}

function toHighlight(r: CardOwnershipRecord): CardPnlHighlight | null {
  if (r.acquiredPriceCents === null || r.acquiredPriceCents < 0) return null;
  const pnlCents =
    r.currentFloorCents !== null ? r.currentFloorCents - r.acquiredPriceCents : null;
  const pnlPct =
    pnlCents !== null && r.acquiredPriceCents > 0
      ? Math.round((pnlCents / r.acquiredPriceCents) * 1000) / 10
      : null;
  return {
    cardSlug: r.cardSlug,
    playerSlug: r.playerSlug,
    playerName: r.playerName,
    rarity: r.rarity,
    seasonYear: r.seasonYear,
    acquisitionType: r.acquisitionType,
    acquiredAtMs: r.acquiredAtMs ?? null,
    acquiredPriceCents: r.acquiredPriceCents,
    currentFloorCents: r.currentFloorCents,
    pnlCents,
    pnlPct,
  };
}

/**
 * Portfolio P&L calculator across cost basis, live floor valuation, realized sales,
 * acquisition mix, item ledger highlights, gainers/drops, and paired-only unrealized ROI.
 */
export function computePortfolioPnl(
  records: CardOwnershipRecord[],
  options?: {
    excludeCurrentSeason?: boolean;
    activeSeasonYear?: number;
    sales?: WrappedSaleRecord[];
  },
): PortfolioPnlSummary {
  const excludeCurrentSeason = Boolean(options?.excludeCurrentSeason);
  const activeSeasonYear = options?.activeSeasonYear ?? 2026;
  const sales = options?.sales ?? [];

  let excludedCurrentSeasonCards = 0;
  const filtered: CardOwnershipRecord[] = [];
  for (const r of records) {
    if (excludeCurrentSeason && r.seasonYear >= activeSeasonYear) {
      excludedCurrentSeasonCards += 1;
      continue;
    }
    filtered.push(r);
  }

  let totalCostBasisCents = 0;
  let totalCurrentValueCents = 0;
  let pairedCostBasisCents = 0;
  let pairedCurrentValueCents = 0;
  let pairedCards = 0;
  let earliestAcquiredAtMs: number | null = null;
  let unpricedCostCount = 0;
  const acquisitionMix: Record<
    CardOwnershipRecord["acquisitionType"],
    { count: number; costCents: number }
  > = {
    auction: { count: 0, costCents: 0 },
    instant_buy: { count: 0, costCents: 0 },
    trade: { count: 0, costCents: 0 },
    reward: { count: 0, costCents: 0 },
    craft: { count: 0, costCents: 0 },
    unknown: { count: 0, costCents: 0 },
  };
  const highlights: CardPnlHighlight[] = [];
  const ledgerRows: CardPnlHighlight[] = [];

  for (const r of filtered) {
    const hasCost = r.acquiredPriceCents !== null && r.acquiredPriceCents >= 0;
    const hasFloor = r.currentFloorCents !== null && r.currentFloorCents >= 0;
    const mixBucket = acquisitionMix[r.acquisitionType];
    mixBucket.count += 1;
    if (hasCost) {
      const c = r.acquiredPriceCents as number;
      totalCostBasisCents += c;
      mixBucket.costCents += c;
    }
    if (
      !hasCost ||
      ((r.acquiredPriceCents ?? 0) === 0 &&
        (r.acquisitionType === "trade" ||
          r.acquisitionType === "unknown" ||
          r.acquisitionType === "reward" ||
          r.acquisitionType === "craft"))
    ) {
      unpricedCostCount += 1;
    }
    if (hasFloor) {
      totalCurrentValueCents += r.currentFloorCents as number;
    }
    if (hasCost && hasFloor) {
      pairedCards += 1;
      pairedCostBasisCents += r.acquiredPriceCents as number;
      pairedCurrentValueCents += r.currentFloorCents as number;
    }
    if (typeof r.acquiredAtMs === "number" && Number.isFinite(r.acquiredAtMs) && r.acquiredAtMs > 0) {
      if (earliestAcquiredAtMs === null || r.acquiredAtMs < earliestAcquiredAtMs) {
        earliestAcquiredAtMs = r.acquiredAtMs;
      }
    }
    const h = toHighlight(r);
    if (h) {
      highlights.push(h);
      ledgerRows.push(h);
    } else {
      ledgerRows.push({
        cardSlug: r.cardSlug,
        playerSlug: r.playerSlug,
        playerName: r.playerName,
        rarity: r.rarity,
        seasonYear: r.seasonYear,
        acquisitionType: r.acquisitionType,
        acquiredAtMs: r.acquiredAtMs ?? null,
        acquiredPriceCents: 0,
        currentFloorCents: r.currentFloorCents,
        pnlCents: null,
        pnlPct: null,
      });
    }
  }

  const unrealizedPnlCents = pairedCurrentValueCents - pairedCostBasisCents;
  const unrealizedPnlPct =
    pairedCards > 0 && pairedCostBasisCents > 0
      ? Math.round((unrealizedPnlCents / pairedCostBasisCents) * 1000) / 10
      : null;

  const paidHighlights = highlights.filter((h) => h.acquiredPriceCents > 0);
  const biggestSpend =
    [...paidHighlights].sort((a, b) => b.acquiredPriceCents - a.acquiredPriceCents)[0] ?? null;

  const auctionHighlights = highlights.filter(
    (h) => h.acquisitionType === "auction" && h.pnlCents !== null,
  );
  const bestAuctionWon =
    [...auctionHighlights].sort((a, b) => (b.pnlCents ?? -1e12) - (a.pnlCents ?? -1e12))[0] ??
    null;

  const tradeHighlights = highlights.filter(
    (h) => h.acquisitionType === "trade" && h.pnlCents !== null,
  );
  const bestTrade =
    [...tradeHighlights].sort((a, b) => (b.pnlCents ?? -1e12) - (a.pnlCents ?? -1e12))[0] ?? null;

  const pricedHighlights = highlights.filter((h) => h.pnlCents !== null);
  const topGainers = [...pricedHighlights]
    .filter((h) => (h.pnlCents ?? 0) > 0)
    .sort((a, b) => (b.pnlCents ?? 0) - (a.pnlCents ?? 0))
    .slice(0, 3);
  const topLosers = [...pricedHighlights]
    .filter((h) => (h.pnlCents ?? 0) < 0)
    .sort((a, b) => (a.pnlCents ?? 0) - (b.pnlCents ?? 0))
    .slice(0, 3);
  const topGainer =
    [...pricedHighlights].sort((a, b) => (b.pnlCents ?? -1e12) - (a.pnlCents ?? -1e12))[0] ?? null;
  const topLoser = topLosers[0] ?? null;

  const allHighlights = [...ledgerRows].sort(
    (a, b) =>
      (b.pnlCents ?? -1e12) - (a.pnlCents ?? -1e12) ||
      (b.currentFloorCents ?? 0) - (a.currentFloorCents ?? 0),
  );

  let realizedSalesCount = 0;
  let realizedRevenueCents = 0;
  for (const s of sales) {
    if (s.priceCents > 0) {
      realizedSalesCount += 1;
      realizedRevenueCents += s.priceCents;
    }
  }

  return {
    includedCards: filtered.length,
    pairedCards,
    excludedCurrentSeasonCards,
    totalCostBasisCents,
    totalCurrentValueCents,
    unrealizedPnlCents,
    unrealizedPnlPct,
    biggestSpend,
    bestAuctionWon,
    bestTrade,
    topGainer,
    topLoser,
    topGainers,
    topLosers,
    allHighlights,
    acquisitionMix,
    earliestAcquiredAtMs,
    unpricedCostCount,
    realizedSalesCount,
    realizedRevenueCents,
  };
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** Exports scanned portfolio holdings & P&L rows to an RFC-4180 CSV spreadsheet string. */
export interface ChartPointSegment<T extends { timestampMs: number }> {
  points: T[];
  dashedBridgeFromPrev?: { from: T; to: T };
}

/**
 * Splits ordered points into contiguous segments whenever consecutive timestamps
 * are separated by more than `gapThresholdMs`, emitting optional dashed bridges.
 */
export function splitChartSegmentsByGap<T extends { timestampMs: number }>(
  pts: T[],
  gapThresholdMs: number = 36 * 3600_000,
): ChartPointSegment<T>[] {
  if (pts.length === 0) return [];
  const threshold =
    Number.isFinite(gapThresholdMs) && gapThresholdMs > 0 ? gapThresholdMs : 36 * 3600_000;
  const segments: ChartPointSegment<T>[] = [{ points: [pts[0]] }];
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    if (curr.timestampMs - prev.timestampMs > threshold) {
      segments.push({
        points: [curr],
        dashedBridgeFromPrev: { from: prev, to: curr },
      });
    } else {
      segments[segments.length - 1].points.push(curr);
    }
  }
  return segments;
}

export function buildPortfolioHoldingsCsv(
  records: CardOwnershipRecord[],
  currency: Currency,
  feePct = 5,
): string {
  const header = [
    "cardSlug",
    "playerName",
    "rarity",
    "seasonYear",
    "acquiredDate",
    "acquisitionType",
    "costBasis",
    "liveFloor",
    "netAfter5PctFee",
    "unrealizedPnl",
    "roiPct",
    "currency",
  ].join(",");

  const fmtAmt = (cents: number | null | undefined): string =>
    typeof cents === "number" && Number.isFinite(cents) ? (cents / 100).toFixed(2) : "";

  const rows = records.map((r) => {
    const floor = typeof r.currentFloorCents === "number" && r.currentFloorCents >= 0 ? r.currentFloorCents : null;
    const cost = typeof r.acquiredPriceCents === "number" && r.acquiredPriceCents >= 0 ? r.acquiredPriceCents : null;
    const netFloor = floor !== null ? Math.round(floor * (1 - feePct / 100)) : null;
    const pnl = floor !== null && cost !== null ? floor - cost : null;
    const roiPct = pnl !== null && cost !== null && cost > 0 ? ((pnl / cost) * 100).toFixed(1) : "";
    const acquiredDate =
      typeof r.acquiredAtMs === "number" && r.acquiredAtMs > 0 ? toUtcDateKey(r.acquiredAtMs) : "";
    return [
      escapeCsvCell(r.cardSlug),
      escapeCsvCell(r.playerName),
      escapeCsvCell(r.rarity),
      escapeCsvCell(r.seasonYear),
      escapeCsvCell(acquiredDate),
      escapeCsvCell(r.acquisitionType),
      escapeCsvCell(fmtAmt(cost)),
      escapeCsvCell(fmtAmt(floor)),
      escapeCsvCell(fmtAmt(netFloor)),
      escapeCsvCell(fmtAmt(pnl)),
      escapeCsvCell(roiPct),
      escapeCsvCell(currency),
    ].join(",");
  });

  return [header, ...rows].join("\n");
}

/** Filters per-player/per-card tokenPrices history by range. */
export function filterPriceHistoryByRange(
  points: PlayerPricePoint[],
  range: PortfolioTimeRange,
  nowMs: number = Date.now(),
): PlayerPricePoint[] {
  const sorted = [...points].sort((a, b) => a.timestampMs - b.timestampMs);
  if (sorted.length === 0) return [];
  if (range === "all") return sorted;
  const windowMs =
    range === "24h"
      ? DAY_MS
      : range === "day"
        ? 3 * DAY_MS
        : range === "week"
          ? 14 * DAY_MS
          : range === "month"
            ? 90 * DAY_MS
            : 365 * DAY_MS;
  const cutoffMs = nowMs - windowMs;
  const inWindow = sorted.filter((p) => p.timestampMs >= cutoffMs);
  return inWindow.length >= 2 ? inWindow : sorted.slice(-Math.min(sorted.length, 10));
}
