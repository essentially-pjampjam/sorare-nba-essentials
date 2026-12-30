import { buildSetTeams, extractSetSlugFromCard, SET_SOLO_MAX_TEAMS, SET_SOLO_STEP_TARGETS } from "../calculators/commonSetMath";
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
  type PlayDay,
  type SoloTeam,
} from "../calculators/playOrSkipMath";
import { usGameDay } from "../calculators/vegasMath";
import type { GalleryCard, InjuryReportEntry, ProjectionSource, SetPlayCalls, TeamSlateSchedule } from "../shared/types";
import { fetchDailySlateGames, fetchExternalNbaContext, fetchPlayerSeasonStats } from "./externalDataClient";
import { getCached, setCached } from "./cache";
import { readSetBoards } from "./squadScanner";

const SET_POOL_KEY = "set_card_pool_v1";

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

const timeOrNull = (iso: string | null | undefined): number | null => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};

/** Running Sets from Sorare's public list (kept 6 hours). Empty when Sorare does not answer. */
async function fetchActiveSets(ask: (query: string, key: string) => Promise<ActiveSetsResponse>): Promise<ActiveSet[]> {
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
    if (sets.length > 0) await setCached(ACTIVE_SETS_KEY, sets, ACTIVE_SETS_TTL_MS);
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

/** Play-or-skip advice for Set Solo and Squad. Null when no card pool is known for this user yet. */
export async function getSetPlayCalls(
  username: string,
  projectionSource: ProjectionSource,
  askSorare: (query: string, key: string) => Promise<ActiveSetsResponse>,
  tabId?: number,
): Promise<SetPlayCalls | null> {
  const nowMs = Date.now();
  const raw = await chrome.storage.local.get(SET_POOL_KEY);
  const pool = raw[SET_POOL_KEY] as SetCardPool | undefined;
  if (!pool || pool.commonCards.length === 0 || pool.username !== username.trim().toLowerCase()) return null;

  const [boards, games, stats, context, activeSets] = await Promise.all([
    readSetBoards(tabId),
    fetchDailySlateGames(nowMs),
    fetchPlayerSeasonStats().catch(() => ({}) as Awaited<ReturnType<typeof fetchPlayerSeasonStats>>),
    fetchExternalNbaContext().catch(() => null),
    fetchActiveSets(askSorare),
  ]);
  if (!games) return null;
  // Yesterday's step, lives or stage say nothing about today.
  const board = boards.board && readToday(boards.board.scannedAt, nowMs) ? boards.board : null;
  const squad = boards.squad && readToday(boards.squad.scannedAt, nowMs) ? boards.squad : null;

  // With two running Sets (or none) at a change it is not clear which cards count: use them all then.
  const activeSet = activeSets.length === 1 ? activeSets[0] : null;
  const activeSetSlug =
    activeSet && pool.commonCards.some((c) => extractSetSlugFromCard(c) === activeSet.slug) ? activeSet.slug : null;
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
  const teamsOn = (day: PlayDay | null, mode: "solo" | "squad") => {
    if (!day) return [];
    const gameDay = usGameDay(day.firstTipMs);
    const res = buildSetTeams(playable, {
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
      todayTeamSlugs: day.teamSlugs,
      gameDay,
    });
    const list = mode === "solo" ? res.soloTeams : res.squadTeamSummaries;
    return list.map((t) => ({ projected: t.projectedTotal, stdDev: t.stdDev, lineup: t.lineup }));
  };

  const step = currentSoloStep(board);
  const chances = (day: PlayDay | null, target: number) =>
    simulateSoloDay(teamsOn(day, "solo").map((t) => toSoloTeam(t.lineup)), target);
  // Targets of a Set that is over must not stay in the lineup builder.
  const savedBoard = boards.board && !(boardEndMs !== null && boardEndMs < nowMs) ? boards.board : null;
  return {
    solo: step
      ? evaluateSoloPlay({
          target: step.target,
          level: step.level,
          livesLeft: step.pendingLineups + step.remainingLineups,
          teamsLocked: step.lockedLineups,
          today: chances(today, step.target),
          next: chances(usableNext, step.target),
          laterDays: laterPlayDays(usableNext, setEndMs, board!.soloSteps.filter((s) => s.level > step.level).length),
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
    computedAt: nowMs,
  };
}
