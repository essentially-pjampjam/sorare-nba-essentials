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
  const [loading, setLoading] = useState(false);
  const wanted = [...new Set(teamSlugs)].sort().join(",");
  useEffect(() => {
    const missing = wanted.split(",").filter((t) => t && !byTeam[t]);
    if (missing.length === 0) return;
    let current = true;
    setLoading(true);
    getRecentScores(missing)
      .then((loaded) => {
        if (current) setByTeam((prev) => ({ ...prev, ...loaded }));
      })
      .catch(() => undefined)
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
      setLoading(false);
    };
    // A team that failed is asked again when the list of teams changes, not in a loop.
  }, [wanted]);
  return { byTeam, loading, incomplete: wanted !== "" && wanted.split(",").some((t) => !byTeam[t]) };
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
