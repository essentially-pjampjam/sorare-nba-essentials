import type { AdventCalendarStatus, AdventTrack } from "../shared/types";
import { formatCountdown } from "./countdownMath";

export type AdventMode = "set" | "pro";

export interface AdventDoorState {
  /** ready = a door can be opened now, waiting = opened, next door has a timer. */
  kind: "ready" | "waiting" | "finished" | "unknown";
  nextOpenAtMs: number | null;
  /** Number of the door that is open now or comes next. */
  door: number | null;
  total: number | null;
}

/** A calendar read longer ago than this belongs to another season. */
const TRACK_MAX_AGE_MS = 30 * 86_400_000;
const DAY_MS = 86_400_000;

/**
 * Where a calendar stands now. The time of the next door comes from Sorare, so the state flips to
 * "ready" by itself when the timer runs out, also when no Sorare tab is open.
 */
export function adventDoorState(track: AdventTrack | null | undefined, nowMs = Date.now()): AdventDoorState {
  if (!track || nowMs - track.seenAtMs > TRACK_MAX_AGE_MS) {
    return { kind: "unknown", nextOpenAtMs: null, door: null, total: null };
  }
  const base = { door: track.nextDoor, total: track.total };
  if (track.nextDoor === null) return { ...base, kind: "finished", nextOpenAtMs: null };
  if (track.nextOpenAtMs !== null && track.nextOpenAtMs > nowMs) {
    return { ...base, kind: "waiting", nextOpenAtMs: track.nextOpenAtMs };
  }
  return { ...base, kind: "ready", nextOpenAtMs: null };
}

/** Calendars run December 1-24; a live one that still has doors is shown a little longer. */
export function isAdventVisible(track: AdventTrack | null | undefined, nowMs = Date.now()): boolean {
  const now = new Date(nowMs);
  if (now.getUTCMonth() === 11 && now.getUTCDate() <= 24) return true;
  const { kind } = adventDoorState(track, nowMs);
  return (kind === "ready" || kind === "waiting") && nowMs - track!.seenAtMs < DAY_MS;
}

export function adventStateText(state: AdventDoorState, nowMs = Date.now()): string {
  switch (state.kind) {
    case "ready":
      return `Door ${state.door} of ${state.total} is ready to open`;
    case "waiting":
      return `Opened · Door ${state.door} of ${state.total} in ${formatCountdown(state.nextOpenAtMs! - nowMs)}`;
    case "finished":
      return `All ${state.total} doors are done`;
    default:
      return "Open this Play page on Sorare once to read your calendar";
  }
}

/** Keeps the read that is furthest along: doors never close again, and an old tab may be behind. */
export function newerAdventTrack(a: AdventTrack | null | undefined, b: AdventTrack | null | undefined): AdventTrack | null {
  if (!a || !b) return a ?? b ?? null;
  const [older, newer] = a.seenAtMs <= b.seenAtMs ? [a, b] : [b, a];
  if (newer.seenAtMs - older.seenAtMs > TRACK_MAX_AGE_MS || older.id !== newer.id) return newer;
  const progress = (t: AdventTrack) => t.nextDoor ?? Number.MAX_SAFE_INTEGER;
  return progress(older) > progress(newer) ? { ...older, seenAtMs: newer.seenAtMs } : newer;
}

export function mergeAdventStatus(
  prev: AdventCalendarStatus | null,
  next: AdventCalendarStatus,
): AdventCalendarStatus {
  return {
    set: newerAdventTrack(prev?.set, next.set),
    pro: newerAdventTrack(prev?.pro, next.pro),
  };
}
