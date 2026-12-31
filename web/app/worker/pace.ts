/** Sorare allows 20 requests a minute without a login. The website stays below that for all visitors together. */
export const SHARED_REQUESTS_PER_MINUTE = 18;
const WINDOW_MS = 60_000;

export interface PaceState {
  sent: number[];
  pausedUntil: number;
}

/** Takes a place in the shared minute, or says how long to wait. */
export function takeTurn(state: PaceState, now: number, limit = SHARED_REQUESTS_PER_MINUTE): { state: PaceState; waitMs: number } {
  const sent = state.sent.filter((at) => now - at < WINDOW_MS);
  if (state.pausedUntil > now) return { state: { ...state, sent }, waitMs: state.pausedUntil - now };
  if (sent.length >= limit) return { state: { ...state, sent }, waitMs: sent[sent.length - limit] + WINDOW_MS - now };
  return { state: { sent: [...sent, now], pausedUntil: 0 }, waitMs: 0 };
}
