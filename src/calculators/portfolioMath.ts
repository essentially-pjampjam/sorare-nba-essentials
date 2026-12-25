import type {
  AccountDealRecord,
  CardOwnershipRecord,
  Currency,
  GalleryCard,
  PlayerPricePoint,
  PortfolioRarityScope,
  PortfolioSnapshot,
  PortfolioTimeRange,
  Rarity,
} from "../shared/types";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const HOURLY_RETENTION_MS = 72 * HOUR_MS;
export const MAX_PORTFOLIO_SNAPSHOTS = 3000;
export const DEFAULT_EUR_TO_USD = 1.08;
export const PRO_RARITIES: readonly Rarity[] = ["limited", "rare", "super_rare", "unique"];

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

/**
 * The card's price when it counts as today's market value, else null.
 * Left out: cards nobody else sells now (only an old price is known) and cards whose
 * cheapest listing is the manager's own.
 */
export function getLiveFloorCents(
  card: Pick<
    GalleryCard,
    "lowestAskCents" | "floorCheckedAtMs" | "floorSeenAtMs" | "floorIsOwnListing"
  >,
): number | null {
  const ask = card.lowestAskCents;
  if (typeof ask !== "number" || !Number.isFinite(ask) || ask <= 0) return null;
  if (card.floorIsOwnListing) return null;
  if (card.floorCheckedAtMs !== undefined && (card.floorSeenAtMs ?? 0) < card.floorCheckedAtMs) {
    return null;
  }
  return Math.round(ask);
}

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

/** Formats a UTC timestamp into YYYY-MM-DDTHH for hourly intraday snapshots. */
export function toUtcHourKey(ms: number): string {
  const d = new Date(ms);
  return `${toUtcDateKey(ms)}T${String(d.getUTCHours()).padStart(2, "0")}`;
}

/** Keeps one of two dots of the same slot, with the price change of both (unknown if one is unknown). */
function mergeSameSlot(
  a: PortfolioSnapshot,
  b: PortfolioSnapshot,
  keepB: boolean,
): PortfolioSnapshot {
  const kept = { ...(keepB ? b : a) };
  if (a.priceChangeCents !== undefined && b.priceChangeCents !== undefined) {
    kept.priceChangeCents = a.priceChangeCents + b.priceChangeCents;
  } else {
    delete kept.priceChangeCents;
  }
  return kept;
}

/**
 * Upserts a portfolio snapshot (retaining hourly `bucketKey` resolution for recent 72h,
 * and compacting snapshots older than 72h down to 1 daily closing snapshot per date+rarity+currency).
 * Every manager has their own dots. A dot that replaces another keeps the price change of both.
 */
export function upsertPortfolioSnapshot(
  existing: PortfolioSnapshot[],
  next: PortfolioSnapshot,
  maxRecords = MAX_PORTFOLIO_SNAPSHOTS,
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
    const key = `${item.username ?? ""}|${item.bucketKey ?? item.date}|${item.rarity}|${item.currency}`;
    const prev = map.get(key);
    map.set(key, prev ? mergeSameSlot(prev, item, item.capturedAtMs >= prev.capturedAtMs) : item);
  }
  return Array.from(map.values())
    .sort((a, b) => a.capturedAtMs - b.capturedAtMs || a.date.localeCompare(b.date))
    .slice(-maxRecords);
}

/** Last known price per card at the newest dot of one chart (all cards, or one rarity). */
export interface PriceBaseline {
  currency: Currency;
  cents: Record<string, number>;
}
export type PriceBaselines = Partial<Record<PortfolioRarityScope, PriceBaseline>>;

/**
 * Builds the dots to save after a price check: one per rarity checked in the last 24 hours, and
 * an "all" dot only when every rarity was checked, so pricing one rarity never looks like a crash.
 * The price change compares each card with its own last known price, so new cards never count.
 */
export function buildPortfolioDots(args: {
  cards: GalleryCard[];
  username: string;
  currency: Currency;
  eurToUsd: number;
  nowMs: number;
  baselines: PriceBaselines;
}): { dots: PortfolioSnapshot[]; baselines: PriceBaselines } {
  const { cards, username, currency, eurToUsd, nowMs } = args;
  const pro = cards.filter((c) => c.rarity !== "common");
  const isFresh = (c: GalleryCard) =>
    c.floorCheckedAtMs !== undefined && nowMs - c.floorCheckedAtMs <= DAY_MS;
  const checked = PRO_RARITIES.filter((r) => pro.some((c) => c.rarity === r && isFresh(c)));
  // Cards without a team can not be looked up, so they never hold the "all" dot back.
  const allChecked =
    checked.length > 0 &&
    PRO_RARITIES.every(
      (r) => checked.includes(r) || !pro.some((c) => c.rarity === r && Boolean(c.cardTeamName ?? c.teamName)),
    );
  const scopes: PortfolioRarityScope[] = allChecked ? [...checked, "all"] : checked;

  const baselines: PriceBaselines = { ...args.baselines };
  const dots: PortfolioSnapshot[] = [];
  for (const scope of scopes) {
    const inScope = scope === "all" ? pro : pro.filter((c) => c.rarity === scope);
    const before = baselines[scope];
    const nextCents: Record<string, number> = {};
    let totalFloorCents = 0;
    let pricedCardCount = 0;
    let priceChangeCents = 0;
    for (const card of inScope) {
      const known = before?.cents[card.slug];
      const prevCents =
        known !== undefined && before
          ? convertCurrencyCents(known, before.currency, currency, eurToUsd)
          : undefined;
      const nowCents = isFresh(card)
        ? convertCardPriceCents(getLiveFloorCents(card), card.lowestAskCurrency, currency, eurToUsd)
        : null;
      if (nowCents === null) {
        if (prevCents !== undefined) nextCents[card.slug] = prevCents;
        continue;
      }
      nextCents[card.slug] = nowCents;
      totalFloorCents += nowCents;
      pricedCardCount += 1;
      if (prevCents !== undefined) priceChangeCents += nowCents - prevCents;
    }
    if (pricedCardCount === 0) continue;
    baselines[scope] = { currency, cents: nextCents };
    dots.push({
      date: toUtcDateKey(nowMs),
      bucketKey: toUtcHourKey(nowMs),
      totalFloorCents,
      cardCount: inScope.length,
      pricedCardCount,
      rarity: scope,
      currency,
      capturedAtMs: nowMs,
      username,
      ...(before ? { priceChangeCents } : {}),
    });
  }
  return { dots, baselines };
}

export interface PortfolioSeriesResult {
  /** Dots inside the chosen range only, oldest first. */
  points: PortfolioSnapshot[];
  /** Newest dot of the whole history, also when the range is empty. */
  lastPoint: PortfolioSnapshot | null;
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
    ...(snapshot.priceChangeCents !== undefined
      ? {
          priceChangeCents: convertCurrencyCents(
            snapshot.priceChangeCents,
            snapshot.currency,
            targetCurrency,
            eurToUsd,
          ),
        }
      : {}),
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
  const bestBySlotAndRarity = new Map<string, { native: boolean; dot: PortfolioSnapshot }>();
  for (const s of snapshots) {
    const key = `${s.bucketKey ?? s.date}|${s.rarity}`;
    const native = s.currency === currency;
    const dot = normalizeSnapshotCurrency(s, currency, eurToUsd);
    const prev = bestBySlotAndRarity.get(key);
    if (!prev) {
      bestBySlotAndRarity.set(key, { native, dot });
      continue;
    }
    const keepNew =
      native === prev.native ? dot.capturedAtMs >= prev.dot.capturedAtMs : native;
    bestBySlotAndRarity.set(key, {
      native: native || prev.native,
      dot: mergeSameSlot(prev.dot, dot, keepNew),
    });
  }
  return Array.from(bestBySlotAndRarity.values(), (entry) => entry.dot);
}

/**
 * Removes combined dots an older version saved while only some rarities had a price: they count
 * every card but miss the value of a rarity that had one before, so they look like a crash.
 */
export function dropPartialCombinedDots(dots: PortfolioSnapshot[]): PortfolioSnapshot[] {
  const partsBySlot = new Map<string, PortfolioSnapshot[]>();
  const slotOf = (s: PortfolioSnapshot) => `${s.bucketKey ?? s.date}|${s.currency}`;
  for (const s of dots) {
    if (s.rarity !== "all") partsBySlot.set(slotOf(s), [...(partsBySlot.get(slotOf(s)) ?? []), s]);
  }
  const firstSeenMs = new Map<PortfolioRarityScope, number>();
  for (const s of dots) {
    firstSeenMs.set(s.rarity, Math.min(firstSeenMs.get(s.rarity) ?? Infinity, s.capturedAtMs));
  }
  return dots.filter((s) => {
    const parts = partsBySlot.get(slotOf(s)) ?? [];
    if (s.rarity !== "all" || parts.length === 0) return true;
    const countsMoreCards = s.cardCount > parts.reduce((sum, p) => sum + p.cardCount, 0);
    const missesKnownRarity = PRO_RARITIES.some(
      (r) => (firstSeenMs.get(r) ?? Infinity) < s.capturedAtMs && !parts.some((p) => p.rarity === r),
    );
    return !(countsMoreCards && missesKnownRarity);
  });
}

/**
 * Adds up per-rarity dots that have no saved "all" dot. A slot that misses a rarity seen at any
 * time is skipped: adding up what is there would draw a jump that never happened.
 */
function buildAllRarityPoints(dots: PortfolioSnapshot[]): PortfolioSnapshot[] {
  const bySlot = new Map<string, PortfolioSnapshot[]>();
  for (const s of dots) {
    const slotKey = s.bucketKey ?? s.date;
    const list = bySlot.get(slotKey);
    if (list) list.push(s);
    else bySlot.set(slotKey, [s]);
  }
  const seen = new Set(dots.filter((s) => s.rarity !== "all").map((s) => s.rarity));
  const out: PortfolioSnapshot[] = [];
  for (const items of bySlot.values()) {
    const explicitAll = items.find((item) => item.rarity === "all");
    const parts = items.filter((item) => item.rarity !== "all");
    if (explicitAll) {
      out.push(explicitAll);
      continue;
    }
    if (parts.length < seen.size) continue;
    const { priceChangeCents: _unknown, ...newest } = parts[parts.length - 1];
    out.push({
      ...newest,
      rarity: "all",
      totalFloorCents: parts.reduce((sum, p) => sum + p.totalFloorCents, 0),
      cardCount: parts.reduce((sum, p) => sum + p.cardCount, 0),
      pricedCardCount: parts.reduce((sum, p) => sum + p.pricedCardCount, 0),
    });
  }
  return out.sort((a, b) => a.capturedAtMs - b.capturedAtMs);
}

/**
 * Dots of one rarity, or of all Pro rarities together, inside the chosen range. An empty range
 * stays empty: older dots are never shown under the wrong label. Dots saved in the other currency
 * are converted with `eurToUsd` when no dot in `currency` exists for that moment.
 */
export function summarizePortfolioSeries(
  snapshots: PortfolioSnapshot[],
  rarity: PortfolioRarityScope,
  currency: Currency,
  range: PortfolioTimeRange,
  nowMs: number = Date.now(),
  eurToUsd: number = DEFAULT_EUR_TO_USD,
): PortfolioSeriesResult {
  const cutoffMs = nowMs - resolveWindowMs(range);
  const dots = resolveSnapshotsForCurrency(snapshots, currency, eurToUsd).sort(
    (a, b) => a.capturedAtMs - b.capturedAtMs || a.date.localeCompare(b.date),
  );
  const matching = rarity === "all" ? buildAllRarityPoints(dots) : dots.filter((s) => s.rarity === rarity);
  return {
    points: matching.filter((s) => s.capturedAtMs >= cutoffMs),
    lastPoint: matching[matching.length - 1] ?? null,
  };
}

export interface PortfolioChange {
  fromMs: number;
  toMs: number;
  totalCents: number;
  /** Change caused by prices only. Null when a dot was saved before this was tracked. */
  priceCents: number | null;
  pricePct: number | null;
  /** The rest: cards added, sold, or priced for the first time. */
  cardsCents: number | null;
  cardCountDiff: number;
  pricedCountDiff: number;
}

/** Splits the change from the first dot to `endIdx` into price moves and card moves. */
export function describePortfolioChange(
  points: PortfolioSnapshot[],
  endIdx: number = points.length - 1,
): PortfolioChange | null {
  const first = points[0];
  const last = points[endIdx];
  if (!first || !last || endIdx < 1) return null;
  let priceCents: number | null = 0;
  for (const p of points.slice(1, endIdx + 1)) {
    if (p.priceChangeCents === undefined) {
      priceCents = null;
      break;
    }
    priceCents += p.priceChangeCents;
  }
  const totalCents = last.totalFloorCents - first.totalFloorCents;
  const cardsCents = priceCents === null ? null : totalCents - priceCents;
  // Cards that joined later are part of what could gain, so they count in the base.
  const baseCents = first.totalFloorCents + Math.max(0, cardsCents ?? 0);
  return {
    fromMs: first.capturedAtMs,
    toMs: last.capturedAtMs,
    totalCents,
    priceCents,
    pricePct:
      priceCents !== null && baseCents > 0
        ? Math.round((priceCents / baseCents) * 1000) / 10
        : null,
    cardsCents,
    cardCountDiff: last.cardCount - first.cardCount,
    pricedCountDiff: last.pricedCardCount - first.pricedCardCount,
  };
}

/**
 * How long without a dot counts as a gap: at least 36 hours, an eighth of the shown time, and
 * three times the usual pause between dots. So a weekly visitor still gets a solid line.
 */
export function resolveChartGapMs(points: ReadonlyArray<{ timestampMs: number }>): number {
  if (points.length < 2) return 36 * HOUR_MS;
  const pauses = points
    .slice(1)
    .map((p, i) => p.timestampMs - points[i].timestampMs)
    .sort((a, b) => a - b);
  const usual = pauses[Math.floor((pauses.length - 1) / 2)];
  const span = points[points.length - 1].timestampMs - points[0].timestampMs;
  return Math.max(36 * HOUR_MS, span / 8, usual * 3);
}

/** Value scale of the chart: covers at least 10% of the value, so small moves stay small. */
export function resolveChartScale(values: readonly number[]): { min: number; max: number } {
  const high = Math.max(...values);
  const low = Math.min(...values);
  const span = Math.max(high - low, high * 0.1, 1) * 1.16;
  const min = Math.max(0, (high + low) / 2 - span / 2);
  return { min, max: min + span };
}

/** Middle price of a list of sales (null when empty). */
export function medianPriceCents(points: readonly PlayerPricePoint[]): number | null {
  if (points.length === 0) return null;
  const sorted = points.map((p) => p.priceCents).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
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
    const floorCents = getLiveFloorCents(card);
    if (floorCents !== null) {
      b.pricedCount += 1;
      b.totalFloorCents += floorCents;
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
  /** Cash left after the selling fee. Sealed cards can not be sold, so they are not in it. */
  netLiquidationCents: number;
  liquidFloorCents: number;
  liquidCount: number;
  vaultFloorCents: number;
  vaultCount: number;
  inLineupFloorCents: number;
  inLineupCount: number;
}

/** What could be sold today: free cards, cards in a lineup, and sealed cards. */
export function computePortfolioHealth(cards: GalleryCard[], feePct = 5): PortfolioHealthSummary {
  const out: PortfolioHealthSummary = {
    totalFloorCents: 0,
    netLiquidationCents: 0,
    liquidFloorCents: 0,
    liquidCount: 0,
    vaultFloorCents: 0,
    vaultCount: 0,
    inLineupFloorCents: 0,
    inLineupCount: 0,
  };
  for (const card of cards) {
    if (card.rarity === "common") continue;
    const floorCents = getLiveFloorCents(card) ?? 0;
    out.totalFloorCents += floorCents;
    if (card.sealed) {
      out.vaultCount += 1;
      out.vaultFloorCents += floorCents;
    } else if ((card.openedLineupIds?.length ?? 0) > 0) {
      out.inLineupCount += 1;
      out.inLineupFloorCents += floorCents;
    } else {
      out.liquidCount += 1;
      out.liquidFloorCents += floorCents;
    }
  }
  out.netLiquidationCents = Math.round(
    (out.totalFloorCents - out.vaultFloorCents) * (1 - feePct / 100),
  );
  return out;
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

/** True when Sorare should be asked (again) how and when the manager got this card. */
export function needsOwnershipCheck(
  record: CardOwnershipRecord | undefined,
  lastBuyAtMs: number | undefined,
): boolean {
  if (!record) return true;
  if (record.historyCheckedAtMs === undefined && record.acquisitionType === "unknown") return true;
  if (lastBuyAtMs === undefined) return false;
  // Sold and bought back: the saved cost belongs to the first purchase.
  const knownUntilMs =
    record.historyCheckedAtMs ??
    (record.acquiredAtMs ? record.acquiredAtMs + DAY_MS : Number.POSITIVE_INFINITY);
  return lastBuyAtMs > knownUntilMs;
}

/**
 * One record per owned Pro card, with today's price from the gallery. Cards without saved history
 * get a record with an unknown cost, so every total on the screen covers the same cards.
 */
export function buildHoldings(
  cards: GalleryCard[],
  records: CardOwnershipRecord[],
  currency: Currency,
  eurToUsd: number = DEFAULT_EUR_TO_USD,
): CardOwnershipRecord[] {
  const bySlug = new Map(records.map((r) => [r.cardSlug, r] as const));
  return cards
    .filter((c) => c.rarity !== "common")
    .map((c) => {
      const known = bySlug.get(c.slug);
      return {
        cardSlug: c.slug,
        playerSlug: c.playerSlug,
        playerName: c.playerName,
        teamSlug: c.cardTeamSlug ?? c.teamSlug,
        rarity: c.rarity,
        seasonYear: c.seasonYear,
        acquiredAtMs: known?.acquiredAtMs ?? null,
        acquiredPriceCents: convertCardPriceCents(
          known?.acquiredPriceCents,
          known?.currency,
          currency,
          eurToUsd,
        ),
        acquisitionType: known?.acquisitionType ?? "unknown",
        currentFloorCents: convertCardPriceCents(
          getLiveFloorCents(c),
          c.lowestAskCurrency,
          currency,
          eurToUsd,
        ),
        currency,
        historyCheckedAtMs: known?.historyCheckedAtMs,
      };
    });
}

export interface CardPnlHighlight {
  cardSlug: string;
  playerSlug: string;
  playerName: string;
  rarity: CardOwnershipRecord["rarity"];
  seasonYear: number;
  acquisitionType: CardOwnershipRecord["acquisitionType"];
  acquiredAtMs: number | null;
  /** Null when nothing was paid (reward, craft) or Sorare gives no price. */
  acquiredPriceCents: number | null;
  currentFloorCents: number | null;
  pnlCents: number | null;
  pnlPct: number | null;
}

export interface CardValueGroup {
  count: number;
  valueCents: number;
}

export interface PortfolioPnlSummary {
  includedCards: number;
  pairedCards: number;
  excludedCurrentSeasonCards: number;
  totalCostBasisCents: number;
  totalCurrentValueCents: number;
  /** Paid and worth now, only for cards where both are known. */
  pairedCostBasisCents: number;
  pairedCurrentValueCents: number;
  unrealizedPnlCents: number;
  unrealizedPnlPct: number | null;
  /** Rewards and crafted cards: nothing was paid, so they stay out of the profit. */
  freeCards: CardValueGroup;
  /** Other cards without a known price paid. */
  unknownCostCards: CardValueGroup;
  bestAuctionWon: CardPnlHighlight | null;
  topGainers: CardPnlHighlight[];
  topLosers: CardPnlHighlight[];
  allHighlights: CardPnlHighlight[];
}

export function isFreeAcquisition(type: CardOwnershipRecord["acquisitionType"]): boolean {
  return type === "reward" || type === "craft";
}

function toHighlight(r: CardOwnershipRecord): CardPnlHighlight {
  const cost = r.acquiredPriceCents !== null && r.acquiredPriceCents > 0 ? r.acquiredPriceCents : null;
  const pnlCents = r.currentFloorCents !== null && cost !== null ? r.currentFloorCents - cost : null;
  return {
    cardSlug: r.cardSlug,
    playerSlug: r.playerSlug,
    playerName: r.playerName,
    rarity: r.rarity,
    seasonYear: r.seasonYear,
    acquisitionType: r.acquisitionType,
    acquiredAtMs: r.acquiredAtMs ?? null,
    acquiredPriceCents: cost,
    currentFloorCents: r.currentFloorCents,
    pnlCents,
    pnlPct:
      pnlCents !== null && cost !== null ? Math.round((pnlCents / cost) * 1000) / 10 : null,
  };
}

/**
 * What was paid and what it is worth now. Profit only counts cards where both are known, and
 * paid + free + unknown cards together always add up to the total value.
 */
export function computePortfolioPnl(
  records: CardOwnershipRecord[],
  options?: {
    excludeCurrentSeason?: boolean;
    activeSeasonYear?: number;
  },
): PortfolioPnlSummary {
  const activeSeasonYear = options?.activeSeasonYear ?? 2026;
  const filtered = options?.excludeCurrentSeason
    ? records.filter((r) => r.seasonYear < activeSeasonYear)
    : records;

  let totalCostBasisCents = 0;
  let totalCurrentValueCents = 0;
  let pairedCostBasisCents = 0;
  let pairedCurrentValueCents = 0;
  let pairedCards = 0;
  const freeCards: CardValueGroup = { count: 0, valueCents: 0 };
  const unknownCostCards: CardValueGroup = { count: 0, valueCents: 0 };
  const highlights = filtered.map(toHighlight);

  for (const h of highlights) {
    const floorCents = h.currentFloorCents ?? 0;
    totalCurrentValueCents += floorCents;
    if (h.acquiredPriceCents === null) {
      const group = isFreeAcquisition(h.acquisitionType) ? freeCards : unknownCostCards;
      group.count += 1;
      group.valueCents += floorCents;
      continue;
    }
    totalCostBasisCents += h.acquiredPriceCents;
    if (h.currentFloorCents !== null) {
      pairedCards += 1;
      pairedCostBasisCents += h.acquiredPriceCents;
      pairedCurrentValueCents += h.currentFloorCents;
    }
  }

  const unrealizedPnlCents = pairedCurrentValueCents - pairedCostBasisCents;
  const allHighlights = [...highlights].sort(
    (a, b) =>
      (b.pnlCents ?? -1e12) - (a.pnlCents ?? -1e12) ||
      (b.currentFloorCents ?? 0) - (a.currentFloorCents ?? 0),
  );
  const withPnl = allHighlights.filter((h) => h.pnlCents !== null);

  return {
    includedCards: filtered.length,
    pairedCards,
    excludedCurrentSeasonCards: records.length - filtered.length,
    totalCostBasisCents,
    totalCurrentValueCents,
    pairedCostBasisCents,
    pairedCurrentValueCents,
    unrealizedPnlCents,
    unrealizedPnlPct:
      pairedCostBasisCents > 0
        ? Math.round((unrealizedPnlCents / pairedCostBasisCents) * 1000) / 10
        : null,
    freeCards,
    unknownCostCards,
    bestAuctionWon: withPnl.find((h) => h.acquisitionType === "auction") ?? null,
    topGainers: withPnl.filter((h) => (h.pnlCents ?? 0) > 0).slice(0, 3),
    topLosers: withPnl
      .filter((h) => (h.pnlCents ?? 0) < 0)
      .slice(-3)
      .reverse(),
    allHighlights,
  };
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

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

/** Exports scanned portfolio holdings & P&L rows to an RFC-4180 CSV spreadsheet string. */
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
