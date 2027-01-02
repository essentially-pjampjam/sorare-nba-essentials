import {
  buildSetTeams,
  extractSetSlugFromCard,
  normalizeSetSoloTiming,
  SET_SOLO_MAX_TEAMS,
  SET_SOLO_STEP_TARGETS,
  withGameProjections,
  type SetSoloTiming,
} from "../calculators/commonSetMath";
import { nextGameDayByTeam } from "../calculators/dailySlateMath";
import { injuriesForLaterDay } from "../calculators/injuryImpactMath";
import { injuryFactor, type SuggestedLineup } from "../calculators/lineupOptimizerMath";
import {
  currentSoloStep,
  dayBeforeSetEnd,
  evaluateSoloPlay,
  evaluateSquadPlay,
  gameDayStarted,
  laterPlayDays,
  readToday,
  selectPlayDays,
  simulateSoloDay,
  soloSwap,
  type PlayDay,
  type SoloSwap,
  type SoloTeam,
} from "../calculators/playOrSkipMath";
import { usGameDay } from "../calculators/vegasMath";
import type { GalleryCard, GameProjections, SetBoardSnapshot, SetBoardStep, SoloLive, InjuryReportEntry, ProjectionSource, SetPlayCalls, TeamSlateSchedule } from "../shared/types";
import { fetchDailySlateGames, fetchExternalNbaContext, fetchPlayerSeasonStats } from "./externalDataClient";
import { getCached, setCached } from "./cache";
import { getGameScores, type GameScoreClient } from "./gameScores";
import { readSetBoards } from "./squadScanner";

const SET_POOL_KEY = "set_card_pool_v1";
const TIMING_KEY = "set_solo_timing_v1";

/** The Game days picked in the panel. Saved, because the button on Sorare's page must say the same. */
async function soloTiming(picked: string | undefined): Promise<SetSoloTiming> {
  if (picked) {
    await chrome.storage.local.set({ [TIMING_KEY]: picked });
    return normalizeSetSoloTiming(picked);
  }
  const saved = (await chrome.storage.local.get(TIMING_KEY))[TIMING_KEY] as string | undefined;
  return normalizeSetSoloTiming(saved ?? "all_days");
}

/** Sorare counts a started team in both numbers (live 2026-12-31: 2 teams, 1 started = pending 2, locked 1). */
const enteredTeams = (step: SetBoardStep): number => Math.max(step.pendingLineups, step.lockedLineups);

/** Entered teams of the step being played with the scores of their games. Null without any. */
export async function getSoloLive(client: GameScoreClient, byLogin?: (onSetPage: boolean) => Promise<SetBoardSnapshot | null>): Promise<SoloLive | null> {
  const { board } = await readSetBoards(undefined, byLogin);
  const step = currentSoloStep(board);
  // An old reading belongs to a step that is long settled.
  if (!board || !step || enteredTeams(step) === 0 || Date.now() - board.scannedAt > 5 * 86_400_000) return null;
  const teams = board.teams ?? [];
  const ids = [...new Set(teams.flatMap((t) => t.cards.map((c) => c.gameId)))].filter((id): id is string => id !== null);
  const games = await Promise.all(ids.map((id) => getGameScores(client, id, Date.now()).catch(() => null)));
  return {
    target: step.target,
    level: step.level,
    livesFree: step.remainingLineups,
    teams,
    games: Object.fromEntries(games.flatMap((g) => (g ? [[g.gameId, g] as const] : []))),
    readAt: board.scannedAt,
    byLogin: board.byLogin === true,
  };
}

const enteredCards = (board: SetBoardSnapshot | null): string[] => (board?.teams ?? []).flatMap((t) => t.cards.map((c) => c.cardSlug));

interface SetCardPool {
  username: string;
  commonCards: GalleryCard[];
  injuriesByName: Record<string, InjuryReportEntry>;
  scheduleByTeam?: Record<string, TeamSlateSchedule>;
  /** First US game day Sorare's projections are about. */
  projectionFromDay?: string | null;
}

interface ActiveSet {
  slug: string;
  /** Last moment that counts for the Set; null when Sorare gives no date. */
  endMs: number | null;
}

export interface ActiveSetsResponse {
  cardSets: { nodes: Array<{ slug: string; lastGameDate: string | null }> } | null;
}

const ACTIVE_SETS_KEY = "active_sets_v1";
const ACTIVE_SETS_TTL_MS = 6 * 3_600_000;
const ENDED_SETS_TTL_MS = 10 * 60_000;

const timeOrNull = (iso: string | null | undefined): number | null => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};

/** Running Sets from Sorare's public list (kept 6 hours, near a Set's end only 10 minutes). Empty when Sorare does not answer. */
export async function fetchActiveSets(ask: (query: string, key: string) => Promise<ActiveSetsResponse>): Promise<ActiveSet[]> {
  const cached = await getCached<ActiveSet[]>(ACTIVE_SETS_KEY, ACTIVE_SETS_TTL_MS);
  if (cached) return cached.value;
  try {
    const data = await ask(
      `query ActiveSets { cardSets(active: true, first: 3, sport: NBA) { nodes { slug lastGameDate } } }`,
      ACTIVE_SETS_KEY,
    );
    const sets = (data.cardSets?.nodes ?? []).map((s) => ({
      slug: s.slug.toLowerCase(),
      endMs: timeOrNull(s.lastGameDate),
    }));
    // Around its end a Set is replaced at a time nobody knows: a long-kept answer would name the old one.
    const untilEnd = Math.min(...sets.map((s) => (s.endMs === null ? ACTIVE_SETS_TTL_MS : s.endMs - Date.now())));
    if (sets.length > 0) await setCached(ACTIVE_SETS_KEY, sets, Math.min(ACTIVE_SETS_TTL_MS, Math.max(ENDED_SETS_TTL_MS, untilEnd)));
    return sets;
  } catch {
    return [];
  }
}

/** Each player's points if he plays and his chance to play, for the joint simulation. */
function toSoloTeam(lineup: SuggestedLineup): SoloTeam {
  return {
    players: lineup.slots.map(({ evaluated: ev, slotScore }) => {
      const discount = ev.baseProjection > 0 ? ev.injuryAdjustedBase / ev.baseProjection : 1;
      return {
        playerSlug: ev.card.playerSlug,
        points: discount > 0 ? slotScore / discount : 0,
        playChance: injuryFactor(ev.injuryStatus),
      };
    }),
  };
}

/** Called after every gallery load, so the advice on Sorare's pages reads your cards without new requests. */
export async function saveSetCardPool(pool: SetCardPool): Promise<void> {
  const commonCards = pool.commonCards.map((c) => ({ ...c, pictureUrl: null }));
  await chrome.storage.local.set({ [SET_POOL_KEY]: { ...pool, username: pool.username.trim().toLowerCase(), commonCards } });
}

/** Game days start at 07:00 UTC, so the UTC date is the US game date for everyone. */
const weekday = (ms: number): string => new Date(ms).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

/** Projections come after the cards, which can take a minute with many cards. The advice does not wait that long. */
const PROJECTIONS_WAIT_MS = 2_500;

/** Play-or-skip advice for Set Solo and Squad. Null when no card pool is known for this user yet. */
export async function getSetPlayCalls(
  username: string,
  projectionSource: ProjectionSource,
  askSorare: (query: string, key: string) => Promise<ActiveSetsResponse>,
  tabId?: number,
  pickedTiming?: string,
  readProjections: () => Promise<GameProjections> = async () => ({}),
  byLogin?: (onSetPage: boolean) => Promise<SetBoardSnapshot | null>,
): Promise<SetPlayCalls | null> {
  const nowMs = Date.now();
  const raw = await chrome.storage.local.get(SET_POOL_KEY);
  const pool = raw[SET_POOL_KEY] as SetCardPool | undefined;
  if (!pool || pool.commonCards.length === 0 || pool.username !== username.trim().toLowerCase()) return null;

  const inTime = Promise.race([
    readProjections().catch((): GameProjections => ({})),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), PROJECTIONS_WAIT_MS)),
  ]);
  const [boards, games, stats, context, activeSets, projected, timing] = await Promise.all([
    readSetBoards(tabId, byLogin),
    fetchDailySlateGames(nowMs),
    fetchPlayerSeasonStats().catch(() => ({}) as Awaited<ReturnType<typeof fetchPlayerSeasonStats>>),
    fetchExternalNbaContext().catch(() => null),
    fetchActiveSets(askSorare),
    inTime,
    soloTiming(pickedTiming),
  ]);
  const projections = projected ?? {};
  if (!games) return null;
  // Yesterday's step, lives or stage say nothing about today.
  const board = boards.board && readToday(boards.board.scannedAt, nowMs) ? boards.board : null;
  const squad = boards.squad && readToday(boards.squad.scannedAt, nowMs) ? boards.squad : null;

  // With two running Sets (or none) at a change it is not clear which cards count: use them all then.
  const activeSet = activeSets.length === 1 ? activeSets[0] : null;
  // No card of the running Set is fine on its first day: cards of the old one cannot play. Only when Sorare
  // does not say which Set the cards are from, they all count.
  const cardSets = pool.commonCards.map(extractSetSlugFromCard);
  const activeSetSlug =
    activeSet && (cardSets.includes(activeSet.slug) || cardSets.every((s) => s !== null)) ? activeSet.slug : null;
  const boardEndMs = timeOrNull(boards.board?.setEndDate);
  const setEndMs = activeSet?.endMs ?? boardEndMs;
  const days = selectPlayDays(games, nowMs);
  const today = dayBeforeSetEnd(days.today, setEndMs);
  const usableNext = dayBeforeSetEnd(days.next, setEndMs);
  const nextLabel = usableNext ? weekday(usableNext.startMs) : null;
  const injuriesByName = context?.nbaFeed.injuriesAt ? context.injuriesByName : pool.injuriesByName;
  const avgMinutesByName = Object.fromEntries(
    Object.entries(stats).flatMap(([name, s]) => (typeof s.avgMinutes === "number" ? [[name, s.avgMinutes] as const] : [])),
  );
  // A card whose Set cannot be read stays in: it is more likely playable than not.
  const playable = activeSetSlug
    ? pool.commonCards.filter((c) => (extractSetSlugFromCard(c) ?? activeSetSlug) === activeSetSlug)
    : pool.commonCards;
  const inSet = setEndMs === null ? games : games.filter((g) => Date.parse(g.tipOffIso) <= setEndMs);
  const nextDays = nextGameDayByTeam(inSet, nowMs);
  const entered = enteredCards(boards.board);
  /** Teams from every game day picked in the panel: each player counts with his next game. */
  const mixedTeams = (leaveOut: string[]) => {
    const allowed =
      timing === "today_tomorrow" ? [...(today?.teamSlugs ?? []), ...(usableNext?.teamSlugs ?? [])] : Object.keys(nextDays);
    if (allowed.length === 0) return [];
    const games = Object.fromEntries(allowed.map((t) => [t, 1]));
    return buildSetTeams(withGameProjections(playable, projections, nextDays), {
      mode: "solo",
      teamCount: SET_SOLO_MAX_TEAMS,
      projectionSource,
      customProjectionsRaw: "",
      injuriesByName,
      gamesPerTeam: games,
      allGamesPerTeam: games,
      avgMinutesByName,
      scheduleByTeam: context?.nbaFeed.scheduleAt ? context.scheduleByTeam : pool.scheduleByTeam,
      projectionFromDay: pool.projectionFromDay,
      excludeOut: true,
      disjointAcrossTeams: true,
      excludedCardSlugs: leaveOut,
      soloTiming: timing,
      todayTeamSlugs: today?.teamSlugs ?? [],
      laterTeamSlugs: usableNext?.teamSlugs ?? [],
      gameDay: nextDays,
    }).soloTeams;
  };
  const teamsOn = (day: PlayDay | null, mode: "solo" | "squad") => {
    if (!day) return [];
    const gameDay = usGameDay(day.firstTipMs);
    const res = buildSetTeams(withGameProjections(playable, projections, gameDay), {
      mode,
      teamCount: mode === "solo" ? SET_SOLO_MAX_TEAMS : 1,
      projectionSource,
      customProjectionsRaw: "",
      injuriesByName: day === today ? injuriesByName : injuriesForLaterDay(injuriesByName, gameDay),
      gamesPerTeam: Object.fromEntries(day.teamSlugs.map((t) => [t, 1])),
      avgMinutesByName,
      // The saved schedule covers the open Game Week, which can start after these games.
      scheduleByTeam: context?.nbaFeed.scheduleAt ? context.scheduleByTeam : pool.scheduleByTeam,
      projectionFromDay: pool.projectionFromDay,
      excludeOut: true,
      disjointAcrossTeams: true,
      excludedCardSlugs: mode === "solo" ? entered : [],
      todayTeamSlugs: day.teamSlugs,
      gameDay,
    });
    const list = mode === "solo" ? res.soloTeams : res.squadTeamSummaries;
    return list.map((t) => ({ projected: t.projectedTotal, stdDev: t.stdDev, lineup: t.lineup }));
  };

  const step = currentSoloStep(board);
  const chances = (day: PlayDay | null, target: number) =>
    simulateSoloDay(teamsOn(day, "solo").map((t) => toSoloTeam(t.lineup)), target);
  const mixed = timing !== "today_only";
  const stepsAfter = step ? board!.soloSteps.filter((s) => s.level > step.level).length : 0;
  const daysAfterNext = laterPlayDays(usableNext, setEndMs, stepsAfter);
  const soloArgs = () => {
    if (!mixed) return { today: chances(today, step!.target), next: chances(usableNext, step!.target), laterDays: daysAfterNext };
    const of = (leaveOut: string[]) => simulateSoloDay(mixedTeams(leaveOut).map((t) => toSoloTeam(t.lineup)), step!.target);
    const now = of(entered);
    // A team plays about every second day, so two days later nearly every card has a new game and the
    // cards of the entered teams are free again: that try counts as good as one with all cards today.
    const spansLeft = Math.floor((usableNext ? daysAfterNext : 0) / 2);
    const later = spansLeft === 0 ? { each: [], any: [] } : entered.length > 0 ? of([]) : now;
    return { today: now, next: later, laterDays: Math.max(0, spansLeft - 1) };
  };
  const soloSwaps = (): Record<string, SoloSwap> => {
    // Before the first game a team can be changed for free.
    if (!step || step.lockedLineups === 0 || step.remainingLineups === 0) return {};
    const of = (leaveOut: string[]) => simulateSoloDay(mixedTeams(leaveOut).map((t) => toSoloTeam(t.lineup)), step.target);
    const other = of(entered);
    const usual = of([]);
    return Object.fromEntries(
      (boards.board?.teams ?? []).map((team) => {
        const freed = of(entered.filter((slug) => !team.cards.some((c) => c.cardSlug === slug)));
        // A team plays about every second day (see soloArgs).
        const laterTries = Math.floor((usableNext ? daysAfterNext : 0) / 2);
        return [team.id, soloSwap({ livesLeft: step.remainingLineups, level: step.level, other, freed, usual, laterTries })];
      }),
    );
  };
  // Targets of a Set that is over must not stay in the lineup builder.
  const savedBoard = boards.board && !(boardEndMs !== null && boardEndMs < nowMs) ? boards.board : null;
  return {
    solo: step
      ? evaluateSoloPlay({
          target: step.target,
          level: step.level,
          livesLeft: step.remainingLineups,
          entered: enteredTeams(step),
          mixedDays: mixed,
          ...soloArgs(),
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
    soloTargets: savedBoard ? savedBoard.soloSteps.map((s) => s.target) : [...SET_SOLO_STEP_TARGETS],
    activeSetSlug,
    enteredCardSlugs: entered,
    soloSwaps: soloSwaps(),
    setEndMs,
    computedAt: nowMs,
    ...(projected === null ? { projectionsPending: true as const } : {}),
  };
}
