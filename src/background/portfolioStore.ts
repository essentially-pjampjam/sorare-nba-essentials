import {
  buildPortfolioDots,
  dropPartialCombinedDots,
  upsertPortfolioSnapshot,
  type PriceBaselines,
} from "../calculators/portfolioMath";
import type { Currency, GalleryCard, PortfolioSnapshot } from "../shared/types";

export const PORTFOLIO_SNAPSHOTS_KEY = "jamassist_portfolio_snapshots_v1";
/** Last known price per card and manager, to tell price moves from added or sold cards. */
export const PORTFOLIO_BASELINES_KEY = "jamassist_portfolio_last_prices_v1";
const MAX_BASELINE_USERS = 4;

// One change at a time, so two price checks never overwrite each other's dots.
let writeQueue: Promise<unknown> = Promise.resolve();
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => undefined);
  return next;
}

const userKey = (username: string): string => username.trim().toLowerCase().replace(/^@/, "");

/**
 * Reads every dot. Dots saved before 3.1.4 have no manager name: they are given to `ownerUsername`
 * (the manager in the settings) once, without the combined dots that missed a rarity.
 */
async function readSnapshots(ownerUsername: string): Promise<PortfolioSnapshot[]> {
  const res = await chrome.storage.local.get(PORTFOLIO_SNAPSHOTS_KEY);
  const raw = res[PORTFOLIO_SNAPSHOTS_KEY];
  const list = Array.isArray(raw) ? (raw as PortfolioSnapshot[]) : [];
  const owner = userKey(ownerUsername);
  if (!owner || list.every((s) => s.username)) return list;
  const named = [
    ...dropPartialCombinedDots(list.filter((s) => !s.username)).map((s) => ({ ...s, username: owner })),
    ...list.filter((s) => s.username),
  ];
  await chrome.storage.local.set({ [PORTFOLIO_SNAPSHOTS_KEY]: named });
  return named;
}

/** Saved value dots of one manager. */
export function getPortfolioSnapshots(
  username: string,
  ownerUsername: string,
): Promise<PortfolioSnapshot[]> {
  return enqueue(async () => {
    try {
      const all = await readSnapshots(ownerUsername);
      return all.filter((s) => s.username === userKey(username));
    } catch {
      return [];
    }
  });
}

/** Saves the value dots of one price check. Called after a real check only, never with old prices. */
export function recordGalleryPortfolioSnapshots(args: {
  cards: GalleryCard[];
  username: string;
  ownerUsername: string;
  currency: Currency;
  eurToUsd: number;
  nowMs?: number;
}): Promise<void> {
  return enqueue(async () => {
    const username = userKey(args.username);
    if (!username) return;
    try {
      const existing = await readSnapshots(args.ownerUsername);
      const res = await chrome.storage.local.get(PORTFOLIO_BASELINES_KEY);
      const byUser = (res[PORTFOLIO_BASELINES_KEY] ?? {}) as Record<string, PriceBaselines>;
      const { dots, baselines } = buildPortfolioDots({
        cards: args.cards,
        username,
        currency: args.currency,
        eurToUsd: args.eurToUsd,
        nowMs: args.nowMs ?? Date.now(),
        baselines: byUser[username] ?? {},
      });
      if (dots.length === 0) return;
      const { [username]: _old, ...others } = byUser;
      const keptUsers = Object.entries(others).slice(-(MAX_BASELINE_USERS - 1));
      await chrome.storage.local.set({
        [PORTFOLIO_SNAPSHOTS_KEY]: dots.reduce(
          (list, dot) => upsertPortfolioSnapshot(list, dot),
          existing,
        ),
        [PORTFOLIO_BASELINES_KEY]: Object.fromEntries([...keptUsers, [username, baselines]]),
      });
    } catch {
      // Storage full: the chart keeps its older dots.
    }
  });
}
