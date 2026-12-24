import type { GalleryCard, GalleryLiveStatus, GalleryPool } from "../shared/types";
import { createSerialQueue } from "./serialQueue";

/** Wait this long after the last change on Sorare: pulls, scraps and claims come in bursts. */
export const SETTLE_MS = 10_000;
/** At most one automatic gallery load per this time, also when loads fail. */
export const AUTO_GAP_MS = 2 * 60_000;
/** After this many failed automatic loads the player is asked to press Refresh. */
const MAX_FAILURES = 3;
/** A precaution: a card list read this soon after a scrap may still hold the scrapped cards. */
const SCRAP_LAG_MS = 60_000;
/** Time for the player to answer Sorare's own confirmation after pressing Scrap. */
const SCRAP_CONFIRM_MS = 120_000;

const STATE_KEY = "jamassist_gallery_live_v1";
const SCRAPPED_KEY = "jamassist_scrapped_cards_v1";
const MAX_SCRAPPED = 3000;

export interface GalleryLiveState {
  username: string;
  /** When Sorare last showed a change that the saved cards of this pool do not have yet. */
  changedAt: Partial<Record<GalleryPool, number>>;
  lastAutoAt: number;
  failures: number;
}

const EMPTY: GalleryLiveState = { username: "", changedAt: {}, lastAutoAt: 0, failures: 0 };

/** When and what to load by itself. Null when nothing changed or loading keeps failing. */
export function planAutoRefresh(
  state: GalleryLiveState,
  nowMs: number,
): { waitMs: number; scope: GalleryPool | "all" } | null {
  const { pro, set } = state.changedAt;
  if ((pro === undefined && set === undefined) || state.failures >= MAX_FAILURES) return null;
  const lastChange = Math.max(pro ?? 0, set ?? 0);
  return {
    waitMs: Math.max(0, lastChange + SETTLE_MS - nowMs, state.lastAutoAt + AUTO_GAP_MS - nowMs),
    scope: pro === undefined ? "set" : set === undefined ? "pro" : "all",
  };
}

export interface GalleryLiveDeps {
  username(): Promise<string>;
  /** A panel is open and so is a Sorare NBA tab. */
  isOpen(): Promise<boolean>;
  /** Time until Sorare may be asked again: a cooldown, or another gallery load that is running. */
  busyMs(username: string): number;
  whenQuiet(): Promise<void>;
  load(username: string, scope: GalleryPool | "all"): Promise<void>;
  announce(status: GalleryLiveStatus): void;
}

export function createGalleryLive(deps: GalleryLiveDeps) {
  const enqueue = createSerialQueue();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let checks = 0;

  const read = async (): Promise<GalleryLiveState> => {
    const raw = await chrome.storage.local.get(STATE_KEY);
    return { ...EMPTY, ...(raw[STATE_KEY] as Partial<GalleryLiveState> | undefined) };
  };
  const update = (change: (state: GalleryLiveState) => GalleryLiveState): Promise<GalleryLiveState> =>
    enqueue(async () => {
      const next = change(await read());
      await chrome.storage.local.set({ [STATE_KEY]: next });
      return next;
    });

  /** Takes the one automatic load per AUTO_GAP_MS, shared with the loads the panel starts by itself. */
  async function claimTurn(): Promise<boolean> {
    let mine = false;
    await update((s) => {
      mine = Date.now() - s.lastAutoAt >= AUTO_GAP_MS;
      return mine ? { ...s, lastAutoAt: Date.now() } : s;
    });
    return mine;
  }

  /** Tells the panel where things stand and plans the next automatic load, if one is due. */
  async function check(): Promise<void> {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const checkId = ++checks;
    const [state, username] = await Promise.all([read(), deps.username()]);
    const mine = Boolean(username) && state.username === username;
    const plan = mine ? planAutoRefresh(state, Date.now()) : null;
    const open = plan !== null && (await deps.isOpen());
    // A later check read newer data: this one must not tell the panel something older.
    if (checkId !== checks) return;
    deps.announce({ username, changed: mine ? state.changedAt : {}, updating: open });
    if (!plan || !open || running) return;
    const waitMs = Math.max(plan.waitMs, deps.busyMs(username));
    if (waitMs > 0) {
      timer = setTimeout(() => void check().catch(() => {}), waitMs);
      return;
    }
    running = true;
    try {
      await deps.whenQuiet();
      // The player may have pressed Refresh, changed manager or closed the panel while this waited.
      const now = planAutoRefresh(await read(), Date.now());
      if (!now || now.waitMs > 0 || deps.busyMs(username) > 0 || !(await deps.isOpen())) return;
      if ((await deps.username()) !== username) return;
      if (!(await claimTurn())) return;
      try {
        await deps.load(username, now.scope);
      } catch {
        await update((s) => ({ ...s, failures: s.failures + 1 }));
      }
    } finally {
      running = false;
      void check().catch(() => {});
    }
  }

  return {
    check,
    async markChanged(...pools: GalleryPool[]): Promise<void> {
      const username = await deps.username();
      // Cards that were never loaded are not out of date: the first load stays the player's choice.
      if (!username || pools.length === 0 || (await read()).username !== username) return;
      const at = Date.now();
      await update((s) => ({
        ...s,
        changedAt: { ...s.changedAt, ...Object.fromEntries(pools.map((p) => [p, at])) },
        failures: 0,
      }));
      await check();
    },
    /** A gallery load finished, by hand or not: changes from before it started are in the saved cards now. */
    async noteLoaded(username: string, scope: GalleryPool | "all", startedAt: number): Promise<void> {
      // Another manager's cards, only looked at: the player's own state stays.
      if ((await deps.username()) !== username) return;
      await update((s) => {
        const changedAt = s.username === username ? { ...s.changedAt } : {};
        for (const pool of ["pro", "set"] as const) {
          if ((scope === "all" || scope === pool) && (changedAt[pool] ?? 0) <= startedAt) delete changedAt[pool];
        }
        return { ...s, username, changedAt, failures: 0 };
      });
      await check();
    },
    /** For loads the panel starts by itself. False: too soon after the last one, so not now. */
    async takeAutoTurn(username: string): Promise<boolean> {
      if (deps.busyMs(username) > 0) return false;
      return claimTurn();
    },
  };
}

interface PendingScrap {
  slugs: string[];
  expected: number;
  before: number;
  at: number;
}
let pendingScrap: PendingScrap | null = null;

/** The player pressed Sorare's Scrap button. Nothing is removed before Sorare pays the Essence. */
export function expectScrap(slugs: string[], expected: number, before: number | undefined): boolean {
  const clean = Array.from(
    new Set(slugs.map((s) => String(s).trim().toLowerCase()).filter((s) => /^[a-z0-9_-]+-common-[a-z0-9_-]+$/.test(s))),
  );
  const valid =
    clean.length > 0 && clean.length === slugs.length && clean.length <= 500 && Number.isInteger(expected) && expected > 0;
  pendingScrap = valid && before !== undefined ? { slugs: clean, expected, before, at: Date.now() } : null;
  return pendingScrap !== null;
}

/** The scrapped cards, once Set Essence went up by exactly what Sorare's Scrap bar promised. Else null. */
export function confirmScrap(setEssence: number, nowMs = Date.now()): string[] | null {
  if (!pendingScrap) return null;
  if (nowMs - pendingScrap.at > SCRAP_CONFIRM_MS) pendingScrap = null;
  else if (setEssence - pendingScrap.before === pendingScrap.expected) {
    const { slugs } = pendingScrap;
    pendingScrap = null;
    return slugs;
  }
  return null;
}

const enqueueScrapped = createSerialQueue();

async function readScrapped(): Promise<Record<string, number>> {
  const raw = await chrome.storage.local.get(SCRAPPED_KEY);
  return (raw[SCRAPPED_KEY] as Record<string, number> | undefined) ?? {};
}

export function rememberScrapped(slugs: string[]): Promise<void> {
  return enqueueScrapped(async () => {
    const at = Date.now();
    const all = { ...(await readScrapped()), ...Object.fromEntries(slugs.map((s) => [s, at])) };
    const newest = Object.entries(all).sort((a, b) => b[1] - a[1]).slice(0, MAX_SCRAPPED);
    await chrome.storage.local.set({ [SCRAPPED_KEY]: Object.fromEntries(newest) });
  });
}

/** Leaves out cards scrapped after (or just before) this list was read from Sorare. */
export async function withoutScrapped(cards: GalleryCard[], readAtMs: number): Promise<GalleryCard[]> {
  const scrapped = await readScrapped();
  return cards.filter((c) => {
    const at = scrapped[c.slug.toLowerCase()];
    return at === undefined || at + SCRAP_LAG_MS < readAtMs;
  });
}

/** Data left in an open Sorare tab may still call a scrapped card owned: never add it again. */
export async function notScrapped(slugs: string[]): Promise<string[]> {
  const scrapped = await readScrapped();
  return slugs.filter((s) => scrapped[s.toLowerCase()] === undefined);
}
