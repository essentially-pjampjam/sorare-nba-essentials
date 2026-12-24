import { useEffect, useState } from "react";
import { bestRecentScores, scoresWithoutMissing } from "../../calculators/withWithoutMath";
import type { InjuryReportEntry, RecentScoresByTeam } from "../../shared/types";
import { getRecentScores } from "../api";

/** Real scores of these teams. Only teams that are not loaded yet are asked for. */
export function useRecentScores(teamSlugs: string[]): {
  byTeam: RecentScoresByTeam;
  loading: boolean;
  /** Some team did not load. */
  incomplete: boolean;
} {
  const [byTeam, setByTeam] = useState<RecentScoresByTeam>({});
  const [pending, setPending] = useState<string[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const teams = [...new Set(teamSlugs)].sort();
  useEffect(() => {
    const missing = teams.filter((t) => !byTeam[t] && !pending.includes(t));
    if (missing.length === 0) return;
    const others = (prev: string[]) => prev.filter((t) => !missing.includes(t));
    setPending((prev) => [...prev, ...missing]);
    setFailed(others);
    // Scores belong to a team, so an answer is kept even when the lineups changed in the meantime.
    void getRecentScores(missing)
      .catch((): RecentScoresByTeam => ({}))
      .then((loaded) => {
        setByTeam((prev) => ({ ...prev, ...loaded }));
        setPending(others);
        setFailed((prev) => [...others(prev), ...missing.filter((t) => !loaded[t])]);
      });
    // A team that failed is asked again when the list of teams changes, not in a loop.
  }, [teams.join()]);
  return {
    byTeam,
    loading: teams.some((t) => pending.includes(t)),
    incomplete: teams.some((t) => failed.includes(t)),
  };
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
