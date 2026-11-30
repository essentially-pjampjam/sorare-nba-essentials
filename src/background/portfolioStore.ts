import {
  convertCardPriceCents,
  toUtcDateKey,
  toUtcHourKey,
  upsertPortfolioSnapshot,
} from "../calculators/portfolioMath";
import type {
  Currency,
  GalleryCard,
  PortfolioRarityScope,
  PortfolioSnapshot,
  Rarity,
} from "../shared/types";

const SNAPSHOTS_STORAGE_KEY = "jamassist_portfolio_snapshots_v1";
export const PORTFOLIO_SNAPSHOT_ALARM_NAME = "jamassist-portfolio-snapshot";

const PRO_RARITIES: readonly Rarity[] = ["limited", "rare", "super_rare", "unique"];

export function ensurePortfolioSnapshotAlarm(): void {
  if (!chrome.alarms) return;
  try {
    // Hourly check records intraday 1H dots from the cached gallery with zero extra Sorare API calls.
    chrome.alarms.create(PORTFOLIO_SNAPSHOT_ALARM_NAME, { periodInMinutes: 60 });
  } catch {
    // Ignore if alarms unavailable
  }
}

export async function getPortfolioSnapshots(): Promise<PortfolioSnapshot[]> {
  try {
    const res = await chrome.storage.local.get(SNAPSHOTS_STORAGE_KEY);
    const list = res[SNAPSHOTS_STORAGE_KEY];
    return Array.isArray(list) ? (list as PortfolioSnapshot[]) : [];
  } catch {
    return [];
  }
}

export async function recordPortfolioSnapshot(params: {
  totalFloorCents: number;
  cardCount: number;
  pricedCardCount: number;
  rarity: PortfolioRarityScope;
  currency: Currency;
  nowMs?: number;
}): Promise<PortfolioSnapshot[]> {
  const nowMs = params.nowMs ?? Date.now();
  const existing = await getPortfolioSnapshots();
  const next: PortfolioSnapshot = {
    date: toUtcDateKey(nowMs),
    bucketKey: toUtcHourKey(nowMs),
    totalFloorCents: Math.max(0, Math.round(params.totalFloorCents)),
    cardCount: Math.max(0, Math.round(params.cardCount)),
    pricedCardCount: Math.max(0, Math.round(params.pricedCardCount)),
    rarity: params.rarity,
    currency: params.currency,
    capturedAtMs: nowMs,
  };
  const updated = upsertPortfolioSnapshot(existing, next, 900);
  try {
    await chrome.storage.local.set({ [SNAPSHOTS_STORAGE_KEY]: updated });
  } catch {
    // Ignore quota errors
  }
  return updated;
}

/**
 * Records intraday hourly + daily closing snapshots for every Pro rarity with priced cards
 * AND the combined `"all"` Pro portfolio snapshot atomically in a single storage write.
 */
export async function recordGalleryPortfolioSnapshots(
  cards: GalleryCard[],
  currency: Currency,
  nowMs?: number,
): Promise<PortfolioSnapshot[]> {
  const ts = nowMs ?? Date.now();
  const date = toUtcDateKey(ts);
  const bucketKey = toUtcHourKey(ts);
  let updated = await getPortfolioSnapshots();

  let allTotalFloorCents = 0;
  let allCardCount = 0;
  let allPricedCount = 0;

  for (const rarity of PRO_RARITIES) {
    const matching = cards.filter((c) => c.rarity === rarity);
    if (matching.length === 0) continue;
    let totalFloorCents = 0;
    let pricedCardCount = 0;
    for (const c of matching) {
      const val =
        c.lowestAskCurrency && c.lowestAskCurrency !== currency
          ? convertCardPriceCents(c.lowestAskCents, c.lowestAskCurrency, currency)
          : c.lowestAskCents ?? null;
      if (val !== null && val > 0) {
        totalFloorCents += val;
        pricedCardCount += 1;
      }
    }
    allCardCount += matching.length;
    allPricedCount += pricedCardCount;
    allTotalFloorCents += totalFloorCents;

    if (pricedCardCount > 0) {
      updated = upsertPortfolioSnapshot(
        updated,
        {
          date,
          bucketKey,
          totalFloorCents: Math.round(totalFloorCents),
          cardCount: matching.length,
          pricedCardCount,
          rarity,
          currency,
          capturedAtMs: ts,
        },
        900,
      );
    }
  }

  if (allPricedCount > 0) {
    updated = upsertPortfolioSnapshot(
      updated,
      {
        date,
        bucketKey,
        totalFloorCents: Math.round(allTotalFloorCents),
        cardCount: allCardCount,
        pricedCardCount: allPricedCount,
        rarity: "all",
        currency,
        capturedAtMs: ts,
      },
      900,
    );
  }

  try {
    await chrome.storage.local.set({ [SNAPSHOTS_STORAGE_KEY]: updated });
  } catch {
    // Ignore quota errors
  }
  return updated;
}
