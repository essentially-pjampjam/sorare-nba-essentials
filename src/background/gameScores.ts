import type { GameProjections, SetGameScores } from "../shared/types";
import { usGameDay } from "../calculators/vegasMath";
import { getCached, setCached } from "./cache";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The picker offers each card's next game, a few days ahead (seen live: 5 days). */
const AHEAD_MS = 5 * 24 * HOUR;

export interface GameScoreClient {
  hasElevatedAuth(): boolean;
  postGraphQL<T>(query: string, variables: Record<string, unknown>, dedupeKey?: string, signal?: AbortSignal, preferBearer?: boolean, background?: boolean): Promise<T>;
}

interface SorareGame {
  id: string;
  date: string;
  homeTeam: { slug: string } | null;
  awayTeam: { slug: string } | null;
}

const GAME_ID = /^Game:[0-9a-f-]{36}$/;

/** Games of the running and the open Game Week with Sorare's own ids. */
async function listGames(client: GameScoreClient): Promise<SorareGame[]> {
  const key = "sorare_nba_games_v1";
  const cached = await getCached<SorareGame[]>(key, 6 * HOUR);
  if (cached) return cached.value;
  const weeks = await client.postGraphQL<{
    so5: { featuredSo5Fixtures: Array<{ slug: string; aasmState: string }> } | null;
  }>(`query NbaGameWeeks { so5 { featuredSo5Fixtures(sport: NBA, first: 4) { slug aasmState } } }`, {}, "nba_game_weeks_v1");
  const slugs = (weeks.so5?.featuredSo5Fixtures ?? [])
    .filter((f) => f.aasmState !== "closed" && /^[a-z0-9-]+$/.test(f.slug))
    .map((f) => f.slug)
    .slice(0, 3);
  if (slugs.length === 0) return [];
  const data = await client.postGraphQL<{ so5: Record<string, { anyGames: SorareGame[] } | null> | null }>(
    `query NbaGames { so5 { ${slugs
      .map((s, i) => `w${i}: so5Fixture(slug: "${s}") { anyGames { id date homeTeam { slug } awayTeam { slug } } }`)
      .join(" ")} } }`,
    {},
    `nba_games_v1:${slugs.join()}`,
  );
  const games = Object.values(data.so5 ?? {})
    .flatMap((w) => w?.anyGames ?? [])
    .filter((g) => GAME_ID.test(g.id));
  if (games.length > 0) await setCached(key, games, 6 * HOUR);
  return games;
}

const gameKey = (id: string) => `sorare_game_scores_v1:${id}`;

/** How long one game's numbers stay fresh: a running game changes all the time, a finished one is settled soon. */
function freshFor(state: SetGameScores["state"], sinceTipMs: number): number {
  if (state === "live" || (state === "pre" && sinceTipMs >= 0)) return MINUTE;
  if (state === "done") return sinceTipMs < 6 * HOUR ? 10 * MINUTE : 24 * HOUR;
  return 20 * MINUTE;
}

/**
 * Score and projection of every player in one game. The projection is for exactly this game, unlike
 * `nextClassicFixtureProjectedScore`. Sorare allows one game per request.
 */
export async function getGameScores(
  client: GameScoreClient,
  gameId: string,
  nowMs: number,
  cachedOnly = false,
  background = false,
): Promise<SetGameScores | null> {
  if (!GAME_ID.test(gameId)) return null;
  const cached = await getCached<SetGameScores & { readAt: number }>(gameKey(gameId), 24 * HOUR);
  if (cached) {
    const g = cached.value;
    const fresh = nowMs - g.readAt < freshFor(g.state, nowMs - Date.parse(g.tipOffIso));
    if (fresh || cachedOnly) return g;
  }
  if (cachedOnly) return null;
  const data = await client.postGraphQL<{
    anyGame: {
      date: string;
      statusTyped: string;
      playerGameScores: Array<{ score: number; projectedScore: number; scoreStatus: string; anyPlayer: { slug: string } }>;
    } | null;
  }>(
    `query SetGame { anyGame(id: "${gameId}") { date statusTyped playerGameScores { score projectedScore scoreStatus anyPlayer { slug } } } }`,
    {},
    gameKey(gameId),
    undefined,
    false,
    background,
  );
  if (!data.anyGame) return null;
  const { date, statusTyped, playerGameScores } = data.anyGame;
  const value = {
    gameId,
    tipOffIso: date,
    state: statusTyped === "playing" ? ("live" as const) : statusTyped === "played" ? ("done" as const) : ("pre" as const),
    players: Object.fromEntries(
      playerGameScores.map((p) => [
        p.anyPlayer.slug,
        { score: p.score, projected: p.projectedScore, ...(p.scoreStatus === "DID_NOT_PLAY" ? { didNotPlay: true } : {}) },
      ]),
    ),
    readAt: nowMs,
  };
  await setCached(gameKey(gameId), value, 24 * HOUR);
  return value;
}

/**
 * Sorare's projection for each player's next game. Costs one request per game, so without a login
 * only the panel asks for it; elsewhere `cachedOnly` uses what is there.
 */
export async function getGameProjections(client: GameScoreClient, nowMs: number, cachedOnly = false): Promise<GameProjections> {
  const out: GameProjections = {};
  if (cachedOnly && !(await getCached("sorare_nba_games_v1", 6 * HOUR))) return out;
  const open = (await listGames(client).catch(() => []))
    .filter((g) => Date.parse(g.date) > nowMs && Date.parse(g.date) < nowMs + AHEAD_MS)
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const seen = new Set<string>();
  const wanted = open.filter((g) => {
    const teams = [g.homeTeam?.slug, g.awayTeam?.slug].filter((t): t is string => Boolean(t));
    const isNext = teams.some((t) => !seen.has(t));
    teams.forEach((t) => seen.add(t));
    return isNext;
  });
  const games = await Promise.all(wanted.map((g) => getGameScores(client, g.id, nowMs, cachedOnly, true).catch(() => null)));
  for (const g of games) {
    // No positive number at all: Sorare has not projected this game yet, so its zeros say nothing.
    if (!g || !Object.values(g.players).some((p) => p.projected > 0)) continue;
    const day = usGameDay(g.tipOffIso);
    for (const [slug, p] of Object.entries(g.players)) out[slug] ??= { points: p.projected, day };
  }
  return out;
}
