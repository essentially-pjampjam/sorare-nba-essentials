import { CACHE_TTL_MS } from "../shared/constants";
import type { DailySlateGame, PlayerRecentScores, RecentScoresByTeam } from "../shared/types";
import { getCached, setCached } from "./cache";
import { RateLimitedError } from "./rateLimitQueue";

/** Scores only change after a game day, so half a day is fresh enough. */
const RECENT_SCORES_TTL_MS = 12 * 3_600_000;

/** An NBA game with overtime is over well within this time. */
const GAME_MAX_MS = 4 * 3_600_000;

/**
 * Teams whose newest Sorare score may be unfinished. The game list and the rosters can both be 10
 * minutes old, so a game counts as running for 4 hours after tip-off, whatever its state says.
 */
export function teamsWithRunningGame(games: DailySlateGame[], nowMs: number): Set<string> {
  const running = games.filter((g) => {
    const sinceTip = nowMs - Date.parse(g.tipOffIso);
    return g.state === "in" || (sinceTip >= 0 && sinceTip < GAME_MAX_MS);
  });
  return new Set(running.flatMap((g) => [g.homeTeamSlug, g.awayTeamSlug]));
}

/** One player as Sorare lists him: `scores[i]` belongs to the game that started at `dates[i]`. */
export interface RawPlayerGames {
  playerSlug: string;
  playerName: string;
  scores: (number | null)[];
  dates: string[];
}

/** A game of the last hours can still be running; the game before it is at least 20 hours older. */
const MAYBE_RUNNING_MS = 12 * 3_600_000;

/**
 * Marks who was on this team in all listed games. A traded player's list holds the games of his old
 * team, so his dates differ from the list that most of the team shares.
 */
export function toTeamScores(players: RawPlayerGames[], dropFromMs = Infinity): PlayerRecentScores[] {
  const listOf = (p: RawPlayerGames) => p.dates.join();
  const counts = new Map<string, number>();
  for (const p of players) counts.set(listOf(p), (counts.get(listOf(p)) ?? 0) + 1);
  const teamList = [...counts].find(([, n]) => n > players.length / 2)?.[0];
  return players.map((p) => ({
    playerSlug: p.playerSlug,
    playerName: p.playerName,
    scores: p.scores.filter((_, i) => !(Date.parse(p.dates[i]) >= dropFromMs)),
    sameTeamThroughout: listOf(p) === teamList && p.dates.length === p.scores.length && p.dates.every(Boolean),
  }));
}

const cacheKey = (teamSlug: string) => `recent_scores_v2:${teamSlug}`;

/**
 * Last 15 team games of every player of the given NBA teams. Kept per team, so only teams that are
 * not known yet cost a Sorare request. A team that could not be loaded is missing from the answer.
 *
 * Sorare already lists a running game, with the score so far: that entry is left out for
 * `runningTeams`, and those teams are saved for 10 minutes only. `null` = not known who is playing:
 * every team is treated like that.
 */
export async function getRecentScores(
  teamSlugs: string[],
  loadTeam: (teamSlug: string) => Promise<RawPlayerGames[]>,
  runningTeams: ReadonlySet<string> | null,
  nowMs: number,
): Promise<RecentScoresByTeam> {
  const out: RecentScoresByTeam = {};
  let slowDown = false;
  for (const team of [...new Set(teamSlugs)].slice(0, 30)) {
    const known = await getCached<PlayerRecentScores[]>(cacheKey(team), RECENT_SCORES_TTL_MS);
    if (known) {
      out[team] = known.value;
      continue;
    }
    if (slowDown) continue;
    try {
      const maybeRunning = !runningTeams || runningTeams.has(team);
      const players = toTeamScores(await loadTeam(team), maybeRunning ? nowMs - MAYBE_RUNNING_MS : undefined);
      if (players.length === 0) continue;
      out[team] = players;
      if (players.some((p) => p.scores.length > 0)) {
        await setCached(cacheKey(team), players, maybeRunning ? CACHE_TTL_MS : RECENT_SCORES_TTL_MS);
      }
    } catch (err) {
      // Asked to slow down: only answer with teams that are already saved.
      if (err instanceof RateLimitedError) slowDown = true;
    }
  }
  return out;
}
