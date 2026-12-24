import type {
  AccountCashFlowSummary,
  AccountDealRecord,
  CardOwnershipRecord,
  CardRarity,
  GalleryCard,
  SquadSnapshot,
  WrappedActivityLedger,
  WrappedEssenceDeltaEvent,
  WrappedSaleRecord,
  WrappedSquadStageRecord,
} from "../shared/types";

const WRAPPED_LEDGER_STORAGE_KEY = "wrapped_activity_ledger_v1";
export const MAX_ACQUISITIONS = 2000;
const MAX_SALES = 200;
const MAX_DEALS = 500;
const MAX_ESSENCE_EVENTS = 400;
const MAX_XP_SNAPSHOTS = 400;
const MAX_SQUAD_STAGES = 180;
const MAX_SCRAP_EVENTS = 250;

// Serialize read-modify-write mutations against chrome.storage.local so concurrent
// background updates (Essence sync, Gallery XP, P&L acquisitions, Squad, Scraps) never clobber each other.
let ledgerMutationQueue: Promise<unknown> = Promise.resolve();

function enqueueLedgerMutation<T>(fn: () => Promise<T>): Promise<T> {
  const next = ledgerMutationQueue.then(fn, fn);
  ledgerMutationQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/**
 * Joins a saved ownership record with a newer one. An answer from Sorare replaces date, price and
 * type together, so a card that was sold and bought back never keeps the first price.
 */
function mergeOwnershipRecord(
  prev: CardOwnershipRecord,
  next: CardOwnershipRecord,
): CardOwnershipRecord {
  const currentFloorCents = next.currentFloorCents ?? prev.currentFloorCents;
  if (next.historyCheckedAtMs !== undefined) return { ...prev, ...next, currentFloorCents };
  return {
    ...prev,
    ...next,
    acquiredAtMs: next.acquiredAtMs ?? prev.acquiredAtMs,
    acquiredPriceCents: next.acquiredPriceCents ?? prev.acquiredPriceCents,
    acquisitionType: next.acquisitionType !== "unknown" ? next.acquisitionType : prev.acquisitionType,
    currentFloorCents,
  };
}

function normalizeUserKey(username: string): string {
  return username.trim().toLowerCase().replace(/^@/, "");
}

export function createEmptyWrappedLedger(username: string): WrappedActivityLedger {
  return {
    username: normalizeUserKey(username),
    lastSyncedAtMs: null,
    syncedWithAuth: "local",
    acquisitions: [],
    sales: [],
    deals: [],
    cashFlow: null,
    accountCreatedAtMs: null,
    essenceEarnedEvents: [],
    lastEssenceByRarity: {},
    xpSnapshots: {},
    squadStages: [],
    soloRecord: null,
    scrapEvents: [],
  };
}

async function readLedgerMap(): Promise<Record<string, WrappedActivityLedger>> {
  try {
    const raw = await chrome.storage.local.get(WRAPPED_LEDGER_STORAGE_KEY);
    const map = raw?.[WRAPPED_LEDGER_STORAGE_KEY];
    if (map && typeof map === "object") {
      return map as Record<string, WrappedActivityLedger>;
    }
  } catch {
    // Ignore storage read errors
  }
  return {};
}

export async function loadWrappedLedger(username: string): Promise<WrappedActivityLedger> {
  const key = normalizeUserKey(username);
  if (!key) return createEmptyWrappedLedger("");
  const map = await readLedgerMap();
  const existing = map[key];
  if (!existing || typeof existing !== "object") {
    return createEmptyWrappedLedger(key);
  }
  return {
    ...createEmptyWrappedLedger(key),
    ...existing,
    username: key,
    acquisitions: Array.isArray(existing.acquisitions) ? existing.acquisitions : [],
    sales: Array.isArray(existing.sales) ? existing.sales : [],
    deals: Array.isArray(existing.deals) ? existing.deals : [],
    tradesTruncated: Boolean(existing.tradesTruncated),
    cashFlow: existing.cashFlow ?? null,
    accountCreatedAtMs: existing.accountCreatedAtMs ?? null,
    essenceEarnedEvents: Array.isArray(existing.essenceEarnedEvents)
      ? existing.essenceEarnedEvents
      : [],
    lastEssenceByRarity:
      existing.lastEssenceByRarity && typeof existing.lastEssenceByRarity === "object"
        ? existing.lastEssenceByRarity
        : {},
    xpSnapshots:
      existing.xpSnapshots && typeof existing.xpSnapshots === "object"
        ? existing.xpSnapshots
        : {},
    squadStages: Array.isArray(existing.squadStages) ? existing.squadStages : [],
    soloRecord: existing.soloRecord ?? null,
    scrapEvents: Array.isArray(existing.scrapEvents) ? existing.scrapEvents : [],
  };
}

async function saveWrappedLedgerUnlocked(
  ledger: WrappedActivityLedger,
): Promise<WrappedActivityLedger> {
  const key = normalizeUserKey(ledger.username);
  if (!key) return ledger;
  const map = await readLedgerMap();
  const trimmed: WrappedActivityLedger = {
    ...ledger,
    username: key,
    acquisitions: ledger.acquisitions.slice(0, MAX_ACQUISITIONS),
    sales: ledger.sales.slice(0, MAX_SALES),
    deals: (ledger.deals ?? []).slice(0, MAX_DEALS),
    essenceEarnedEvents: ledger.essenceEarnedEvents.slice(-MAX_ESSENCE_EVENTS),
    squadStages: ledger.squadStages.slice(-MAX_SQUAD_STAGES),
    scrapEvents: ledger.scrapEvents.slice(-MAX_SCRAP_EVENTS),
  };
  const xpEntries = Object.entries(trimmed.xpSnapshots);
  if (xpEntries.length > MAX_XP_SNAPSHOTS) {
    trimmed.xpSnapshots = Object.fromEntries(
      xpEntries
        .sort((a, b) => (b[1].updatedAtMs ?? 0) - (a[1].updatedAtMs ?? 0))
        .slice(0, MAX_XP_SNAPSHOTS),
    );
  }
  map[key] = trimmed;
  // Keep at most 4 user profiles in local storage to avoid quota bloat.
  const keys = Object.keys(map);
  if (keys.length > 4) {
    const sorted = keys.sort(
      (a, b) => (map[b].lastSyncedAtMs ?? 0) - (map[a].lastSyncedAtMs ?? 0),
    );
    for (const stale of sorted.slice(4)) {
      if (stale !== key) delete map[stale];
    }
  }
  await chrome.storage.local.set({ [WRAPPED_LEDGER_STORAGE_KEY]: map });
  return trimmed;
}

export async function saveWrappedLedger(
  ledger: WrappedActivityLedger,
): Promise<WrappedActivityLedger> {
  return enqueueLedgerMutation(() => saveWrappedLedgerUnlocked(ledger));
}

export async function mergeWrappedAcquisitions(
  username: string,
  records: CardOwnershipRecord[],
  authMode?: WrappedActivityLedger["syncedWithAuth"],
  markSynced = false,
): Promise<WrappedActivityLedger> {
  return enqueueLedgerMutation(async () => {
    const ledger = await loadWrappedLedger(username);
    if (!ledger.username) return ledger;
    const bySlug = new Map<string, CardOwnershipRecord>();
    for (const existing of ledger.acquisitions) {
      if (existing?.cardSlug) bySlug.set(existing.cardSlug, existing);
    }
    for (const next of records) {
      if (!next?.cardSlug) continue;
      const prev = bySlug.get(next.cardSlug);
      if (!prev) {
        bySlug.set(next.cardSlug, next);
      } else {
        bySlug.set(next.cardSlug, mergeOwnershipRecord(prev, next));
      }
    }
    ledger.acquisitions = Array.from(bySlug.values()).sort(
      (a, b) => (b.acquiredAtMs ?? 0) - (a.acquiredAtMs ?? 0),
    );
    if (authMode) ledger.syncedWithAuth = authMode;
    if (markSynced) ledger.lastSyncedAtMs = Date.now();
    return saveWrappedLedgerUnlocked(ledger);
  });
}

export async function mergeWrappedSales(
  username: string,
  sales: WrappedSaleRecord[],
  authMode?: WrappedActivityLedger["syncedWithAuth"],
): Promise<WrappedActivityLedger> {
  return enqueueLedgerMutation(async () => {
    const ledger = await loadWrappedLedger(username);
    if (!ledger.username) return ledger;
    const byId = new Map<string, WrappedSaleRecord>();
    for (const s of ledger.sales) {
      if (s?.id) byId.set(s.id, s);
    }
    for (const s of sales) {
      if (!s?.id || !(s.priceCents > 0)) continue;
      byId.set(s.id, s);
    }
    ledger.sales = Array.from(byId.values()).sort((a, b) => b.soldAtMs - a.soldAtMs);
    if (authMode) ledger.syncedWithAuth = authMode;
    return saveWrappedLedgerUnlocked(ledger);
  });
}

export async function mergeWrappedPortfolioSync(
  username: string,
  patch: {
    acquisitions?: CardOwnershipRecord[];
    /** Cards the manager owns now: their costs are kept first when the list is full. */
    ownedCardSlugs?: ReadonlySet<string>;
    sales?: WrappedSaleRecord[];
    deals?: AccountDealRecord[];
    tradesTruncated?: boolean;
    cashFlow?: AccountCashFlowSummary | null;
    accountCreatedAtMs?: number | null;
    authMode?: WrappedActivityLedger["syncedWithAuth"];
    markSynced?: boolean;
  },
): Promise<WrappedActivityLedger> {
  return enqueueLedgerMutation(async () => {
    const ledger = await loadWrappedLedger(username);
    if (!ledger.username) return ledger;

    if (patch.acquisitions && patch.acquisitions.length > 0) {
      const bySlug = new Map<string, CardOwnershipRecord>();
      for (const existing of ledger.acquisitions) {
        if (existing?.cardSlug) bySlug.set(existing.cardSlug, existing);
      }
      for (const next of patch.acquisitions) {
        if (!next?.cardSlug) continue;
        const prev = bySlug.get(next.cardSlug);
        if (!prev) {
          bySlug.set(next.cardSlug, next);
        } else {
          bySlug.set(next.cardSlug, mergeOwnershipRecord(prev, next));
        }
      }
      const owned = patch.ownedCardSlugs;
      const isFull = bySlug.size > MAX_ACQUISITIONS;
      const ownedFirst = (r: CardOwnershipRecord) => (isFull && owned?.has(r.cardSlug) ? 1 : 0);
      ledger.acquisitions = Array.from(bySlug.values()).sort(
        (a, b) =>
          ownedFirst(b) - ownedFirst(a) || (b.acquiredAtMs ?? 0) - (a.acquiredAtMs ?? 0),
      );
    }

    if (patch.sales && patch.sales.length > 0) {
      const byId = new Map<string, WrappedSaleRecord>();
      for (const s of ledger.sales) {
        if (s?.id) byId.set(s.id, s);
      }
      for (const s of patch.sales) {
        if (s?.id && s.priceCents > 0) byId.set(s.id, s);
      }
      ledger.sales = Array.from(byId.values()).sort((a, b) => b.soldAtMs - a.soldAtMs);
    }

    if (patch.deals && patch.deals.length > 0) {
      const byDealId = new Map<string, AccountDealRecord>();
      for (const d of ledger.deals ?? []) {
        if (d?.id) byDealId.set(d.id, d);
      }
      for (const d of patch.deals) {
        if (d?.id) byDealId.set(d.id, d);
      }
      ledger.deals = Array.from(byDealId.values()).sort((a, b) => b.occurredAtMs - a.occurredAtMs);
    }

    if (typeof patch.tradesTruncated === "boolean") {
      ledger.tradesTruncated = patch.tradesTruncated;
    }
    if (patch.cashFlow) {
      ledger.cashFlow = patch.cashFlow;
    }
    if (typeof patch.accountCreatedAtMs === "number" && patch.accountCreatedAtMs > 0) {
      ledger.accountCreatedAtMs = patch.accountCreatedAtMs;
    }
    if (patch.authMode) ledger.syncedWithAuth = patch.authMode;
    if (patch.markSynced) ledger.lastSyncedAtMs = Date.now();
    return saveWrappedLedgerUnlocked(ledger);
  });
}

export async function recordEssenceBalancesToLedger(
  username: string,
  balances: Partial<Record<CardRarity, number>>,
  source: WrappedEssenceDeltaEvent["source"] = "balance_sync",
  nowMs = Date.now(),
): Promise<WrappedActivityLedger> {
  return enqueueLedgerMutation(async () => {
    const ledger = await loadWrappedLedger(username);
    if (!ledger.username) return ledger;
    const prevMap = { ...(ledger.lastEssenceByRarity ?? {}) };
    let changed = false;

    for (const rarity of ["limited", "rare", "super_rare", "unique", "common"] as const) {
      const val = balances[rarity];
      if (typeof val !== "number" || !Number.isFinite(val) || val < 0) continue;
      const rounded = Math.round(val);
      const prev = prevMap[rarity];
      if (typeof prev === "number" && Number.isFinite(prev)) {
        const delta = rounded - prev;
        // Only record positive Essence gains (ignore spending on crafts/packs).
        if (delta > 0 && delta <= 50_000) {
          ledger.essenceEarnedEvents.push({
            timestampMs: nowMs,
            rarity,
            delta,
            source,
          });
          changed = true;
        }
        if (rounded !== prev) {
          prevMap[rarity] = rounded;
          changed = true;
        }
      } else {
        prevMap[rarity] = rounded;
        changed = true;
      }
    }

    ledger.lastEssenceByRarity = prevMap;
    return changed ? saveWrappedLedgerUnlocked(ledger) : ledger;
  });
}

export async function recordGalleryXpToLedger(
  username: string,
  cards: GalleryCard[],
  nowMs = Date.now(),
): Promise<WrappedActivityLedger> {
  return enqueueLedgerMutation(async () => {
    const ledger = await loadWrappedLedger(username);
    if (!ledger.username || cards.length === 0) return ledger;
    let changed = false;

    for (const card of cards) {
      if (card.rarity === "common") continue;
      const xp = typeof card.xp === "number" && Number.isFinite(card.xp) ? Math.max(0, Math.round(card.xp)) : null;
      if (xp === null) continue;
      const existing = ledger.xpSnapshots[card.slug];
      if (!existing) {
        ledger.xpSnapshots[card.slug] = {
          cardSlug: card.slug,
          playerSlug: card.playerSlug,
          playerName: card.playerName,
          rarity: card.rarity,
          initialXp: xp,
          latestXp: xp,
          latestGrade: card.grade,
          firstSeenMs: nowMs,
          updatedAtMs: nowMs,
        };
        changed = true;
      } else if (xp !== existing.latestXp || card.grade !== existing.latestGrade) {
        ledger.xpSnapshots[card.slug] = {
          ...existing,
          initialXp: Math.min(existing.initialXp, xp),
          latestXp: Math.max(existing.latestXp, xp),
          latestGrade: Math.max(existing.latestGrade, card.grade),
          updatedAtMs: nowMs,
        };
        changed = true;
      }
    }

    return changed ? saveWrappedLedgerUnlocked(ledger) : ledger;
  });
}

export async function recordSquadSnapshotToLedger(
  username: string,
  snap: SquadSnapshot,
  nowMs = Date.now(),
): Promise<WrappedActivityLedger> {
  return enqueueLedgerMutation(async () => {
    const ledger = await loadWrappedLedger(username);
    const mySlug = normalizeUserKey(username);
    if (!mySlug || !snap || !Array.isArray(snap.steps) || snap.steps.length === 0) {
      return ledger;
    }

    const byKey = new Map<string, WrappedSquadStageRecord>();
    for (const s of ledger.squadStages) {
      if (s?.key) byKey.set(s.key, s);
    }

    const weekBucket = Math.floor(nowMs / (7 * 86_400_000));
    let changed = false;
    for (const step of snap.steps) {
      if (!step || step.lineupUsers.length === 0) continue;
      const rankIdx = step.lineupUsers.findIndex(
        (u) => normalizeUserKey(u.slug) === mySlug || normalizeUserKey(u.nickname) === mySlug,
      );
      const myRank = rankIdx >= 0 ? rankIdx + 1 : null;
      const minLineups = Math.max(1, step.minimumLineups || 3);
      const isCleared = /^(?:CLAIMED|COMPLETED|WON|FINISHED|SETTLED|ACHIEVED)$/i.test(step.state);
      const carriedStage = isCleared && myRank !== null && myRank <= minLineups;
      const key = `${snap.squadName.toLowerCase()}:${step.target}:w${weekBucket}`;
      const prev = byKey.get(key);
      const nextRec: WrappedSquadStageRecord = {
        key,
        squadName: snap.squadName,
        target: step.target,
        state: step.state,
        minimumLineups: minLineups,
        myRank: myRank ?? prev?.myRank ?? null,
        carriedStage: carriedStage || Boolean(prev?.carriedStage),
        recordedAtMs: prev?.recordedAtMs ?? nowMs,
      };
      byKey.set(key, nextRec);
      changed = true;
    }

    if (!changed) return ledger;
    ledger.squadStages = Array.from(byKey.values()).sort((a, b) => a.recordedAtMs - b.recordedAtMs);
    return saveWrappedLedgerUnlocked(ledger);
  });
}

export async function recordSoloProgressToLedger(
  username: string,
  highestLevel: number,
  highestTarget: number,
  stagesWon: number,
  nowMs = Date.now(),
): Promise<WrappedActivityLedger> {
  return enqueueLedgerMutation(async () => {
    const ledger = await loadWrappedLedger(username);
    if (!ledger.username) return ledger;
    if (highestLevel <= 0 && highestTarget <= 0 && stagesWon <= 0) return ledger;
    const prev = ledger.soloRecord;
    ledger.soloRecord = {
      highestLevel: Math.max(prev?.highestLevel ?? 0, highestLevel),
      highestTarget: Math.max(prev?.highestTarget ?? 0, highestTarget),
      stagesWon: Math.max(prev?.stagesWon ?? 0, stagesWon),
      updatedAtMs: nowMs,
    };
    return saveWrappedLedgerUnlocked(ledger);
  });
}

export async function recordScrapEventToLedger(
  username: string,
  count: number,
  essence: number,
  nowMs = Date.now(),
): Promise<WrappedActivityLedger> {
  return enqueueLedgerMutation(async () => {
    const ledger = await loadWrappedLedger(username);
    if (!ledger.username || count <= 0) return ledger;
    const safeCount = Math.max(1, Math.min(500, Math.round(count)));
    const safeEssence = Math.max(0, Math.min(100_000, Math.round(essence)));
    ledger.scrapEvents.push({
      timestampMs: nowMs,
      count: safeCount,
      essence: safeEssence,
    });
    if (safeEssence > 0) {
      ledger.essenceEarnedEvents.push({
        timestampMs: nowMs,
        rarity: "common",
        delta: safeEssence,
        source: "scrap",
      });
      // Advance the stored common Essence baseline so the immediate post-scrap DOM sync
      // does not double-count the exact same Essence gain.
      const prevCommon = ledger.lastEssenceByRarity?.common;
      if (typeof prevCommon === "number" && Number.isFinite(prevCommon)) {
        ledger.lastEssenceByRarity = {
          ...ledger.lastEssenceByRarity,
          common: prevCommon + safeEssence,
        };
      }
    }
    return saveWrappedLedgerUnlocked(ledger);
  });
}
