/** Sorare's rules window: "You have 10 minutes to pick a card - after that, one will be chosen for you!" */
const PICK_WINDOW_MS = 10 * 60_000;

export interface CraftClock {
  text: string;
  /** Minutes and seconds only; null when the time left is not known. */
  short: string | null;
  level: "calm" | "soon" | "now" | "over";
}

/** Time left to pick a card. A time that does not fit the 10 minutes is not shown: it would promise too much. */
export function craftClock(expiresAtMs: number | null, nowMs: number): CraftClock {
  // One minute of slack, because the clock of the PC can be a little behind.
  if (expiresAtMs === null || expiresAtMs - nowMs > PICK_WINDOW_MS + 60_000) {
    return { text: "You have 10 minutes to pick", short: null, level: "calm" };
  }
  const left = Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000));
  if (left === 0) return { text: "Time is up: Sorare picks a card for you", short: "0:00", level: "over" };
  const short = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return { text: `${short} left to pick`, short, level: left < 60 ? "now" : left < 180 ? "soon" : "calm" };
}
