/** Sorare allows 20 requests a minute without a login, for all visitors together. The rest is room for sign-ins. */
export const SHARED_REQUESTS_PER_MINUTE = 16;
/** With the owner's API key on the server. Sorare allows 150 a minute for NBA questions. */
export const KEY_REQUESTS_PER_MINUTE = 110;
const WINDOW_MS = 60_000;
/** However many people wait, one visitor may always send this many a minute. */
const MIN_SHARE = 3;
const MAX_WAITING = 50;

interface Mark {
  who: string;
  at: number;
}

export interface PaceState {
  sent: Mark[];
  /** Who was refused in the last minute: they get their share before others take more. */
  waiting: Mark[];
  pausedUntil: number;
}

export const NO_REQUESTS: PaceState = { sent: [], waiting: [], pausedUntil: 0 };

/**
 * Takes a place in the shared minute, or says how long to wait. One visitor alone may use all of it.
 * As soon as others wait, everybody gets an equal share.
 */
export function takeTurn(
  before: PaceState,
  who: string,
  now: number,
  limit = SHARED_REQUESTS_PER_MINUTE,
): { state: PaceState; waitMs: number } {
  const recent = (marks: Mark[]) => marks.filter((m) => now - m.at < WINDOW_MS);
  const state: PaceState = { sent: recent(before.sent), waiting: recent(before.waiting), pausedUntil: before.pausedUntil };
  if (state.pausedUntil > now) return { state, waitMs: state.pausedUntil - now };

  const others = new Set(state.waiting.filter((m) => m.who !== who).map((m) => m.who)).size;
  const share = Math.max(Math.min(MIN_SHARE, limit), Math.floor(limit / (1 + others)));
  const mine = state.sent.filter((m) => m.who === who);
  const freeAt = (marks: Mark[], allowed: number) => (marks.length >= allowed ? marks[marks.length - allowed].at + WINDOW_MS : now);
  const waitMs = Math.max(freeAt(state.sent, limit), freeAt(mine, share)) - now;
  if (waitMs <= 0) return { state: { ...state, sent: [...state.sent, { who, at: now }], pausedUntil: 0 }, waitMs: 0 };
  const waiting = [...state.waiting.filter((m) => m.who !== who), { who, at: now }].slice(-MAX_WAITING);
  return { state: { ...state, waiting }, waitMs };
}

/** One home connection has a whole block of IPv6 addresses, so those count as one visitor. */
export function visitorKey(address: string): string {
  if (!address.includes(":")) return address;
  const [head, tail] = address.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const gap = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(gap).fill("0"), ...right].slice(0, 4).map((part) => part.replace(/^0+(?=.)/, "")).join(":");
}
