import type {
  CardOwnershipRecord,
  Currency,
  GalleryCard,
  PlayerPricePoint,
  PortfolioRarityScope,
  PortfolioSnapshot,
  PortfolioTimeRange,
  Rarity,
  WrappedSaleRecord,
} from "../shared/types";

const DAY_MS = 24 * 60 * 60 * 1000;
const PRO_RARITIES: readonly Rarity[] = ["limited", "rare", "super_rare", "unique"];
const RARITY_LABELS: Record<Rarity, string> = {
  limited: "Limited",
  rare: "Rare",
  super_rare: "Super Rare",
  unique: "Unique",
};

/** Formats a UTC timestamp into YYYY-MM-DD for daily portfolio snapshots. */
export function toUtcDateKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Upserts a daily portfolio snapshot (deduping by date + rarity + currency) and caps storage. */
export function upsertPortfolioSnapshot(
  existing: PortfolioSnapshot[],
  next: PortfolioSnapshot,
  maxRecords = 730,
): PortfolioSnapshot[] {
  const keyOf = (s: PortfolioSnapshot) => `${s.date}|${s.rarity}|${s.currency}`;
  const map = new Map<string, PortfolioSnapshot>();
  for (const item of existing) {
    map.set(keyOf(item), item);
  }
  map.set(keyOf(next), next);
  return Array.from(map.values())
    .sort((a, b) => a.date.localeCompare(b.date) || a.capturedAtMs - b.capturedAtMs)
    .slice(-maxRecords);
}

export interface PortfolioSeriesResult {
  points: PortfolioSnapshot[];
  latestValueCents: number;
  startValueCents: number;
  deltaCents: number;
  deltaPct: number | null;
}

function resolveWindowDays(range: PortfolioTimeRange): number {
  if (range === "day") return 7;
  if (range === "week") return 30;
  if (range === "month") return 180;
  if (range === "year") return 365;
  return Infinity;
}

/**
 * Filters snapshots for a single rarity OR `"all"` Pro rarities combined, for a currency and range.
 * When `rarity === "all"`, prefers explicit `"all"` snapshots per date and otherwise sums distinct
 * per-rarity snapshots recorded on that date.
 */
export function summarizePortfolioSeries(
  snapshots: PortfolioSnapshot[],
  rarity: PortfolioRarityScope,
  currency: Currency,
  range: PortfolioTimeRange,
  nowMs: number = Date.now(),
): PortfolioSeriesResult {
  const windowDays = resolveWindowDays(range);
  const cutoffMs = Number.isFinite(windowDays) ? nowMs - windowDays * DAY_MS : -Infinity;

  let matching: PortfolioSnapshot[];
  if (rarity === "all") {
    const byDate = new Map<string, PortfolioSnapshot[]>();
    for (const s of snapshots) {
      if (s.currency !== currency) continue;
      const list = byDate.get(s.date);
      if (list) list.push(s);
      else byDate.set(s.date, [s]);
    }
    const combined: PortfolioSnapshot[] = [];
    for (const [date, items] of byDate.entries()) {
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
      for (const item of perRarity.values()) {
        totalFloorCents += item.totalFloorCents;
        cardCount += item.cardCount;
        pricedCardCount += item.pricedCardCount;
        capturedAtMs = Math.max(capturedAtMs, item.capturedAtMs);
      }
      combined.push({
        date,
        totalFloorCents,
        cardCount,
        pricedCardCount,
        rarity: "all",
        currency,
        capturedAtMs,
      });
    }
    matching = combined.sort((a, b) => a.date.localeCompare(b.date));
  } else {
    matching = snapshots
      .filter((s) => s.rarity === rarity && s.currency === currency)
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  const inWindow = Number.isFinite(cutoffMs)
    ? matching.filter((s) => s.capturedAtMs >= cutoffMs)
    : matching;
  const points = range === "all" ? matching : inWindow.length > 0 ? inWindow : matching.slice(-14);

  if (points.length === 0) {
    return {
      points: [],
      latestValueCents: 0,
      startValueCents: 0,
      deltaCents: 0,
      deltaPct: null,
    };
  }

  const startValueCents = points[0].totalFloorCents;
  const latestValueCents = points[points.length - 1].totalFloorCents;
  const deltaCents = latestValueCents - startValueCents;
  const deltaPct =
    startValueCents > 0 ? Math.round((deltaCents / startValueCents) * 1000) / 10 : null;

  return {
    points,
    latestValueCents,
    startValueCents,
    deltaCents,
    deltaPct,
  };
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

export interface HistoricalTimelinePoint {
  date: string;
  timestampMs: number;
  cumulativeCostCents: number;
  netInvestedCents: number;
  cardCount: number;
  liveAnchorCents?: number | null;
  label: string;
}

/**
 * Reconstructs a chronological historical timeline from earliest account creation / card acquisition
 * to Today, tracking cumulative acquisition cost basis vs. Today's live floor anchor.
 */
export function buildHistoricalCostTimeline(
  records: CardOwnershipRecord[],
  sales: WrappedSaleRecord[],
  currentTotalFloorCents: number,
  accountCreatedAtMs?: number | null,
  nowMs: number = Date.now(),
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

  const datedSales = sales
    .filter((s) => Number.isFinite(s.soldAtMs) && s.soldAtMs > 0 && s.priceCents > 0)
    .map((s) => ({
      ts: s.soldAtMs,
      date: toUtcDateKey(s.soldAtMs),
      costDelta: 0,
      salesDelta: s.priceCents,
      cardDelta: 0,
    }));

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
      cumulativeCostCents: currentTotalFloorCents,
      netInvestedCents: Math.max(0, runningCost - runningSold),
      cardCount: Math.max(runningCards, records.length),
      liveAnchorCents: currentTotalFloorCents,
      label: `${todayKey} (Live Floor)`,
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
    acquiredPriceCents: r.acquiredPriceCents,
    currentFloorCents: r.currentFloorCents,
    pnlCents,
    pnlPct,
  };
}

/**
 * Portfolio P&L calculator across cost basis, live floor valuation, realized sales,
 * acquisition mix, gainers/drops, and paired-only unrealized ROI.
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
    if (h) highlights.push(h);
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
    acquisitionMix,
    earliestAcquiredAtMs,
    unpricedCostCount,
    realizedSalesCount,
    realizedRevenueCents,
  };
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
  const windowDays = range === "day" ? 3 : range === "week" ? 14 : range === "month" ? 90 : 365;
  const cutoffMs = nowMs - windowDays * DAY_MS;
  const inWindow = sorted.filter((p) => p.timestampMs >= cutoffMs);
  return inWindow.length >= 2 ? inWindow : sorted.slice(-Math.min(sorted.length, 10));
}
