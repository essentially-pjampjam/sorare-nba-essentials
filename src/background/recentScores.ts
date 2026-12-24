import type { DailySlateGame, GalleryCard } from "../shared/types";
import { getCached, setCached } from "./cache";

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

export type RecentScoresByPlayer = Record<string, (number | null)[]>;

const cacheKey = (teamSlug: string) => `recent_scores_v1:${teamSlug}`;

/**
 * Last 15 team games per player slug (newest first, null = did not play) for the given NBA teams.
 * Kept per team, so only teams that are not known yet cost a Sorare request. A team that could not
 * be loaded is simply missing from the answer.
 *
 * Sorare already lists a running game, with the score so far: that entry is left out for
 * `runningTeams`, and those teams are not saved. `null` = not known who is playing: nothing is saved.
 */
export async function getRecentScores(
  teamSlugs: string[],
  loadRosters: (teamSlugs: string[]) => Promise<{ cards: GalleryCard[] }>,
  runningTeams: ReadonlySet<string> | null,
): Promise<RecentScoresByPlayer> {
  const wanted = [...new Set(teamSlugs)].slice(0, 30);
  const known = await Promise.all(wanted.map((t) => getCached<RecentScoresByPlayer>(cacheKey(t), RECENT_SCORES_TTL_MS)));
  const out: RecentScoresByPlayer = Object.assign({}, ...known.map((k) => k?.value ?? {}));
  const missing = wanted.filter((_, i) => !known[i]);
  if (missing.length === 0) return out;

  const byTeam = new Map<string, RecentScoresByPlayer>();
  for (const c of (await loadRosters(missing)).cards) {
    if (!c.teamSlug || !c.recentScores) continue;
    const team = byTeam.get(c.teamSlug) ?? {};
    team[c.playerSlug] = runningTeams?.has(c.teamSlug) ? c.recentScores.slice(1) : c.recentScores;
    byTeam.set(c.teamSlug, team);
  }
  for (const [team, scores] of byTeam) {
    if (runningTeams && !runningTeams.has(team)) await setCached(cacheKey(team), scores, RECENT_SCORES_TTL_MS);
    Object.assign(out, scores);
  }
  return out;
}
