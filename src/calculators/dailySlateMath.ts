import type { DailyPickerPool, DailyPickerWindow, DailySlateGame } from "../shared/types";
import { nextDailyResetMs } from "./countdownMath";
import { usGameDay } from "./vegasMath";

export type { DailyPickerWindow, DailySlateGame };

/**
 * Games the live Daily Picker offers (checked 2026-11-19: `DecisivePlayerPickerTask.pickableGames`
 * = the not-yet-started games before the next 07:00 UTC reset). When every game in today's window
 * has started, the next day's window is returned instead.
 */
export function selectDailyPickerWindow(games: DailySlateGame[], nowMs: number): DailyPickerWindow {
  const build = (startMs: number): DailyPickerWindow => {
    const endMs = nextDailyResetMs(startMs);
    const picked = games
      .filter((g) => {
        const t = Date.parse(g.tipOffIso);
        return g.state === "pre" && Number.isFinite(t) && t >= startMs && t < endMs;
      })
      .sort((a, b) => Date.parse(a.tipOffIso) - Date.parse(b.tipOffIso));
    const teamSlugs = Array.from(new Set(picked.flatMap((g) => [g.homeTeamSlug, g.awayTeamSlug])));
    return {
      startIso: new Date(startMs).toISOString(),
      endIso: new Date(endMs).toISOString(),
      games: picked,
      teamSlugs,
    };
  };
  const today = build(nowMs);
  if (today.games.length > 0) return today;
  const nextStart = nextDailyResetMs(nowMs);
  const lockedGames = games
    .filter((g) => {
      const t = Date.parse(g.tipOffIso);
      return (g.state !== "pre" || t < nowMs) && Number.isFinite(t) && t >= nextStart - 24 * 3_600_000 && t < nextStart;
    })
    .sort((a, b) => Date.parse(a.tipOffIso) - Date.parse(b.tipOffIso));
  const tomorrow = build(nextStart);
  return tomorrow.games.length > 0 ? { ...tomorrow, rolledToNext: true, lockedGames } : { ...today, lockedGames };
}

/** US game day of each team's next game that has not started. */
export function nextGameDayByTeam(games: DailySlateGame[], nowMs: number): Record<string, string> {
  const out: Record<string, string> = {};
  const open = games
    .filter((g) => g.state === "pre" && Date.parse(g.tipOffIso) > nowMs)
    .sort((a, b) => Date.parse(a.tipOffIso) - Date.parse(b.tipOffIso));
  for (const g of open) {
    for (const team of [g.homeTeamSlug, g.awayTeamSlug]) out[team] ??= usGameDay(g.tipOffIso);
  }
  return out;
}

const laterTeams = (games: DailySlateGame[], current: DailyPickerWindow): string[] => {
  const later = selectDailyPickerWindow(games, Date.parse(current.endIso));
  return later.startIso === current.endIso ? later.teamSlugs : [];
};

/** The picker window and the following day's teams at `nowMs`. */
export function selectDailySlate(
  games: DailySlateGame[],
  nowMs: number,
): { window: DailyPickerWindow; laterTeamSlugs: string[] } {
  const current = selectDailyPickerWindow(games, nowMs);
  return { window: current, laterTeamSlugs: laterTeams(games, current) };
}

/**
 * The loaded pool as of `nowMs`: games that tipped off since it was fetched are gone, and it rolls
 * to the next day by itself. Returns the same object while nothing changed.
 */
export function liveDailyPool(pool: DailyPickerPool | null, nowMs: number): DailyPickerPool | null {
  if (!pool?.slateGames || pool.slateUnavailable) return pool;
  const next = selectDailySlate(pool.slateGames, nowMs);
  const sig = (w: DailyPickerWindow, later: string[]) =>
    `${w.endIso}|${w.rolledToNext ?? false}|${w.games.map((g) => g.id).join(",")}|${(w.lockedGames ?? []).length}|${later.join(",")}`;
  if (sig(next.window, next.laterTeamSlugs) === sig(pool.window, pool.laterTeamSlugs ?? [])) return pool;
  return { ...pool, ...next };
}

/** One failed reload does not throw away games we read earlier today; the clock keeps them honest. */
export function keepKnownSlate(prev: DailyPickerPool | null, next: DailyPickerPool): DailyPickerPool {
  if (!next.slateUnavailable || !prev?.slateGames || prev.slateUnavailable) return next;
  if (next.fetchedAt - prev.fetchedAt > 12 * 3_600_000) return next;
  return {
    ...next,
    slateUnavailable: false,
    slateGames: prev.slateGames,
    window: prev.window,
    laterTeamSlugs: prev.laterTeamSlugs,
    fetchedAt: prev.fetchedAt,
  };
}

export type DailySlateState = "loading" | "failed" | "no_games" | "next_day" | "today";

/** What the panel can honestly say about today's games. */
export function dailySlateState(pool: DailyPickerPool | null, loading: boolean, failed: boolean): DailySlateState {
  if (!pool) return failed && !loading ? "failed" : "loading";
  if (pool.slateUnavailable) return loading && !pool.rosterPending ? "loading" : "failed";
  const { games, rolledToNext } = pool.window;
  if (games.length === 0) return "no_games";
  return rolledToNext ? "next_day" : "today";
}

/** First game that has not started yet, also after the next reset. */
export function nextTipOffIso(pool: DailyPickerPool | null, nowMs: number): string | null {
  const upcoming = (pool?.slateGames ?? [])
    .filter((g) => g.state === "pre" && Date.parse(g.tipOffIso) >= nowMs)
    .map((g) => g.tipOffIso)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  return upcoming[0] ?? null;
}
