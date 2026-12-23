import { buildSetTeams, SET_SOLO_MAX_TEAMS, SET_SOLO_STEP_TARGETS } from "../calculators/commonSetMath";
import { probabilityAtLeast } from "../calculators/entryEvMath";
import {
  currentSoloStep,
  evaluateSoloPlay,
  evaluateSquadPlay,
  gameDayStarted,
  readToday,
  selectPlayDays,
  type PlayDay,
} from "../calculators/playOrSkipMath";
import type { GalleryCard, InjuryReportEntry, ProjectionSource, SetPlayCalls, TeamSlateSchedule } from "../shared/types";
import { fetchDailySlateGames, fetchExternalNbaContext, fetchPlayerSeasonStats } from "./externalDataClient";
import { readSetBoards } from "./squadScanner";

const SET_POOL_KEY = "set_card_pool_v1";

interface SetCardPool {
  username: string;
  commonCards: GalleryCard[];
  injuriesByName: Record<string, InjuryReportEntry>;
  scheduleByTeam?: Record<string, TeamSlateSchedule>;
}

/** Called after every gallery load, so the advice on Sorare's pages needs no Sorare requests of its own. */
export async function saveSetCardPool(pool: SetCardPool): Promise<void> {
  const commonCards = pool.commonCards.map((c) => ({ ...c, pictureUrl: null }));
  await chrome.storage.local.set({ [SET_POOL_KEY]: { ...pool, username: pool.username.trim().toLowerCase(), commonCards } });
}

const weekday = (ms: number): string => new Date(ms).toLocaleDateString("en-US", { weekday: "long" });

/** Play-or-skip advice for Set Solo and Squad. Null when no card pool is known for this user yet. */
export async function getSetPlayCalls(
  username: string,
  projectionSource: ProjectionSource,
  tabId?: number,
): Promise<SetPlayCalls | null> {
  const nowMs = Date.now();
  const raw = await chrome.storage.local.get(SET_POOL_KEY);
  const pool = raw[SET_POOL_KEY] as SetCardPool | undefined;
  if (!pool || pool.commonCards.length === 0 || pool.username !== username.trim().toLowerCase()) return null;

  const [boards, games, stats, context] = await Promise.all([
    readSetBoards(tabId),
    fetchDailySlateGames(nowMs),
    fetchPlayerSeasonStats().catch(() => ({}) as Awaited<ReturnType<typeof fetchPlayerSeasonStats>>),
    fetchExternalNbaContext().catch(() => null),
  ]);
  if (!games) return null;
  // Yesterday's step, lives or stage say nothing about today.
  const board = boards.board && readToday(boards.board.scannedAt, nowMs) ? boards.board : null;
  const squad = boards.squad && readToday(boards.squad.scannedAt, nowMs) ? boards.squad : null;

  const { today, next } = selectPlayDays(games, nowMs);
  const setEndMs = board?.setEndDate ? Date.parse(board.setEndDate) : NaN;
  const usableNext = next && !(next.startMs >= setEndMs) ? next : null;
  const nextLabel = usableNext ? weekday(usableNext.startMs) : null;
  const injuriesByName = context?.nbaFeed.injuriesAt ? context.injuriesByName : pool.injuriesByName;
  const avgMinutesByName = Object.fromEntries(
    Object.entries(stats).flatMap(([name, s]) => (typeof s.avgMinutes === "number" ? [[name, s.avgMinutes] as const] : [])),
  );
  const teamsOn = (day: PlayDay | null, mode: "solo" | "squad") => {
    if (!day) return [];
    const res = buildSetTeams(pool.commonCards, {
      mode,
      teamCount: mode === "solo" ? SET_SOLO_MAX_TEAMS : 1,
      projectionSource,
      customProjectionsRaw: "",
      injuriesByName,
      gamesPerTeam: Object.fromEntries(day.teamSlugs.map((t) => [t, 1])),
      avgMinutesByName,
      scheduleByTeam: pool.scheduleByTeam,
      excludeOut: true,
      disjointAcrossTeams: true,
      todayTeamSlugs: day.teamSlugs,
    });
    const list = mode === "solo" ? res.soloTeams : res.squadTeamSummaries;
    return list.map((t) => ({ projected: t.projectedTotal, stdDev: t.stdDev }));
  };

  const step = currentSoloStep(board);
  const chances = (day: PlayDay | null) =>
    step ? teamsOn(day, "solo").map((t) => probabilityAtLeast(t.projected, t.stdDev, step.target) / 100) : [];
  return {
    solo: step
      ? evaluateSoloPlay({
          target: step.target,
          level: step.level,
          livesLeft: step.pendingLineups + step.remainingLineups,
          teamsLocked: step.lockedLineups,
          todayChances: chances(today),
          nextChances: chances(usableNext),
          nextLabel,
          gamesToday: today?.games ?? 0,
        })
      : null,
    squad: squad
      ? evaluateSquadPlay({
          squad,
          nowMs,
          dayStarted: gameDayStarted(games, nowMs),
          myToday: teamsOn(today, "squad")[0] ?? null,
          myNext: teamsOn(usableNext, "squad")[0] ?? null,
          nextLabel,
          gamesToday: today?.games ?? 0,
        })
      : null,
    readAt: Math.min(...[board?.scannedAt, squad?.scannedAt].filter((t): t is number => t !== undefined), nowMs),
    todayGames: today?.games ?? 0,
    nextLabel,
    soloTargets: boards.board ? boards.board.soloSteps.map((s) => s.target) : [...SET_SOLO_STEP_TARGETS],
    computedAt: nowMs,
  };
}
