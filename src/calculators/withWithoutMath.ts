import type { InjuryReportEntry, PlayerRecentScores } from "../shared/types";
import { normalizePlayerName } from "./lineupOptimizerMath";
import { MODEL } from "./modelTuning";

/**
 * What a player scores when a teammate is missing. Input: `rawPlayerGameScores` of Sorare, the
 * team's last games, newest first, null = did not play. Leave out a game that is still running:
 * Sorare lists it with the score so far (`getRecentScores` does this).
 */

/** Fewer games than this on one side say nothing. */
const MIN_GAMES = 3;

export interface ScoreSummary {
  games: number;
  median: number;
  best: number;
}

export interface WithWithout {
  /** B's scores in team games A missed. */
  without: ScoreSummary;
  /** B's scores in team games A played. */
  with: ScoreSummary;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** In a finished game null means he did not play; 0 is a real score of a few minutes. */
const played = (score: number | null | undefined): score is number =>
  typeof score === "number" && Number.isFinite(score);

function summarize(scores: number[]): ScoreSummary {
  const sorted = [...scores].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { games: sorted.length, median: round1(median), best: round1(sorted[sorted.length - 1]) };
}

/**
 * Teammate B with and without the injured player A. Null unless both sides have at least 3 games.
 * Position i must be the same team game in both lists, so both players must have been on this team
 * the whole time. Lists of different length cannot be lined up.
 */
export function withWithout(injuredScores: (number | null)[], teammateScores: (number | null)[]): WithWithout | null {
  if (injuredScores.length !== teammateScores.length) return null;
  const withA: number[] = [];
  const withoutA: number[] = [];
  teammateScores.forEach((score, i) => {
    if (played(score)) (played(injuredScores[i]) ? withA : withoutA).push(score);
  });
  if (withA.length < MIN_GAMES || withoutA.length < MIN_GAMES) return null;
  return { without: summarize(withoutA), with: summarize(withA) };
}

/** Best and second best score of the last 15 team games, and how many he played. Null when he played none. */
export function bestRecentScores(scores: (number | null)[]): { best: number; secondBest: number | null; played: number } | null {
  const top = scores.slice(0, 15).filter(played).sort((a, b) => b - a);
  if (top.length === 0) return null;
  return { best: round1(top[0]), secondBest: top.length > 1 ? round1(top[1]) : null, played: top.length };
}

const isMissing = (entry: InjuryReportEntry | undefined): boolean =>
  entry?.status === "OUT" || entry?.status === "DOUBTFUL";

/** ESPN's team name as Sorare's team slug. */
const teamSlugOf = (teamName: string): string =>
  teamName.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim().replace(/\s+/g, "-");

/** Teams of these players that miss someone else: only their scores are worth loading. */
export function teamsMissingSomeone(
  players: { playerName: string; teamSlug: string | null }[],
  injuriesByName: Record<string, InjuryReportEntry>,
): string[] {
  const missing = Object.values(injuriesByName).filter(isMissing);
  const teams = players.flatMap(({ playerName, teamSlug }) => {
    const name = normalizePlayerName(playerName);
    return teamSlug && missing.some((m) => m.normalizedName !== name && teamSlugOf(m.teamName) === teamSlug) ? [teamSlug] : [];
  });
  return [...new Set(teams)];
}

/** "Embiid", or the full name when a teammate has the same last name. */
function shortName(player: PlayerRecentScores, team: PlayerRecentScores[]): string {
  const last = (name: string) => name.trim().split(/\s+/).slice(1).join(" ") || name;
  const own = last(player.playerName);
  return team.some((p) => p !== player && last(p.playerName) === own) ? player.playerName : own;
}

export interface MissingTeammateScores extends WithWithout {
  missingName: string;
}

/**
 * How this player scored without the best teammate who is out or doubtful now. The next best one is
 * used when there are too few games. Null when nothing can be said safely, for example after a trade.
 */
export function scoresWithoutMissing(
  playerSlug: string,
  team: PlayerRecentScores[],
  injuriesByName: Record<string, InjuryReportEntry>,
): MissingTeammateScores | null {
  const player = team.find((p) => p.playerSlug === playerSlug);
  if (!player?.sameTeamThroughout) return null;
  const missing = team
    .filter((p) => p !== player && p.sameTeamThroughout && isMissing(injuriesByName[normalizePlayerName(p.playerName)]))
    .map((p) => ({ p, usual: p.scores.some(played) ? summarize(p.scores.filter(played)).median : 0 }))
    .filter((m) => m.usual >= MODEL.missedPlayerMinScore)
    .sort((a, b) => b.usual - a.usual);
  for (const { p } of missing) {
    const split = withWithout(p.scores, player.scores);
    if (split) return { missingName: shortName(p, team), ...split };
  }
  return null;
}

export type LineupRole = "Star" | "Starter" | "Cheap pick";

/** The player's job in the lineup by his stars. Null for a bench player who is not cheap. */
export function lineupRole(starCost: number, avgMinutes?: number | null): LineupRole | null {
  const { starFrom, cheapTo, benchBelowMinutes } = MODEL.lineupRole;
  if (starCost >= starFrom) return "Star";
  if (starCost <= cheapTo) return "Cheap pick";
  return avgMinutes && avgMinutes < benchBelowMinutes ? null : "Starter";
}
