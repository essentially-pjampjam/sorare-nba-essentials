import { useEffect, useState } from "react";
import { bestRecentScores, scoresWithoutMissing } from "../../calculators/withWithoutMath";
import type { InjuryReportEntry, RecentScoresByTeam } from "../../shared/types";
import { getRecentScores } from "../api";

export interface ScoreLoad {
  byTeam: RecentScoresByTeam;
  pending: string[];
  failed: string[];
}

export const teamsToAsk = (load: ScoreLoad, wanted: string[]): string[] =>
  wanted.filter((t) => !load.byTeam[t] && !load.pending.includes(t));

export const askedFor = (load: ScoreLoad, teams: string[]): ScoreLoad => ({
  ...load,
  pending: [...load.pending, ...teams],
  failed: load.failed.filter((t) => !teams.includes(t)),
});

/** Scores belong to a team, so an answer is kept even when the lineups changed in the meantime. */
export const answered = (load: ScoreLoad, teams: string[], loaded: RecentScoresByTeam): ScoreLoad => ({
  byTeam: { ...load.byTeam, ...loaded },
  pending: load.pending.filter((t) => !teams.includes(t)),
  failed: [...load.failed, ...teams.filter((t) => !loaded[t])],
});

export const loadStatus = (load: ScoreLoad, wanted: string[]) => ({
  loading: wanted.some((t) => load.pending.includes(t)),
  /** Some team did not load. */
  incomplete: wanted.some((t) => load.failed.includes(t)),
});

/** Real scores of these teams. Only teams that are not loaded yet are asked for. */
export function useRecentScores(teamSlugs: string[]) {
  const [load, setLoad] = useState<ScoreLoad>({ byTeam: {}, pending: [], failed: [] });
  const wanted = [...new Set(teamSlugs)].sort();
  useEffect(() => {
    const teams = teamsToAsk(load, wanted);
    if (teams.length === 0) return;
    setLoad((prev) => askedFor(prev, teams));
    void getRecentScores(teams)
      .catch((): RecentScoresByTeam => ({}))
      .then((loaded) => setLoad((prev) => answered(prev, teams, loaded)));
    // A team that failed is asked again when the list of teams changes, not in a loop.
  }, [wanted.join()]);
  return { byTeam: load.byTeam, ...loadStatus(load, wanted) };
}

interface PlayerRef {
  playerSlug: string;
  teamSlug: string | null;
}

/** "Without Embiid: median 14 in 5 games (with: 8 in 7)", or null when it cannot be said safely. */
export function withoutText(
  player: PlayerRef,
  byTeam: RecentScoresByTeam,
  injuriesByName: Record<string, InjuryReportEntry>,
): string | null {
  const team = player.teamSlug ? byTeam[player.teamSlug] : undefined;
  const s = team && scoresWithoutMissing(player.playerSlug, team, injuriesByName);
  if (!s) return null;
  return `Without ${s.missingName}: median ${Math.round(s.without.median)} in ${s.without.games} games (with: ${Math.round(s.with.median)} in ${s.with.games})`;
}

/** "Best of last 15 team games: 43.5, then 15.4 (played 13)", or null when not loaded. */
export function bestScoresText(player: PlayerRef, byTeam: RecentScoresByTeam): string | null {
  const scores = (player.teamSlug ? byTeam[player.teamSlug] : undefined)?.find((p) => p.playerSlug === player.playerSlug)?.scores;
  const best = scores && bestRecentScores(scores);
  if (!best) return null;
  const next = best.secondBest === null ? "" : `, then ${best.secondBest}`;
  return `Best of last ${scores.length} team games: ${best.best}${next} (played ${best.played})`;
}

/** Both texts under each other, for places that are already folded. */
export function RecentScoreLines({
  player,
  byTeam,
  injuriesByName,
}: {
  player: PlayerRef;
  byTeam: RecentScoresByTeam;
  injuriesByName: Record<string, InjuryReportEntry>;
}) {
  const lines = [withoutText(player, byTeam, injuriesByName), bestScoresText(player, byTeam)];
  return lines.map((line) => line && <div key={line} className="text-[11px] tabular-nums text-slate-400">{line}</div>);
}
