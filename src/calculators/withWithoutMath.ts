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

/** Sorare can show 0 instead of null for a player who sits out, so 0 is not a played game. */
const played = (score: number | null | undefined): score is number =>
  typeof score === "number" && Number.isFinite(score) && score !== 0;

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
