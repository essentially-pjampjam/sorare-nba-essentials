const WINDOW_MS = 60_000;

/** The requests of one signed-in manager in the last minute. */
export interface PaceState {
  sentAt: number[];
  pausedUntil: number;
}

export const NO_REQUESTS: PaceState = { sentAt: [], pausedUntil: 0 };

/** Takes a place in the running minute, or says how long to wait. A refused try does not count. */
export function takeTurn(before: PaceState, now: number, limit: number): { state: PaceState; waitMs: number } {
  if (before.pausedUntil > now) return { state: before, waitMs: before.pausedUntil - now };
  const sentAt = before.sentAt.filter((at) => now - at < WINDOW_MS);
  if (sentAt.length >= limit) return { state: { ...before, sentAt }, waitMs: sentAt[sentAt.length - limit] + WINDOW_MS - now };
  return { state: { sentAt: [...sentAt, now], pausedUntil: 0 }, waitMs: 0 };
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
