import { MODEL } from "./modelTuning";

/** Minutes per normalized player name in one finished NBA game. */
export interface GameMinutes {
  dateIso: string;
  minutes: Record<string, number>;
}

/** Each player's minutes in their latest games, newest first. Games they did not play are not in it. */
export function latestMinutesByName(games: GameMinutes[], perPlayer: number = MODEL.minutes.recentGames): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const game of [...games].sort((a, b) => Date.parse(b.dateIso) - Date.parse(a.dateIso))) {
    for (const [name, minutes] of Object.entries(game.minutes)) {
      if (!(minutes > 0)) continue;
      const list = (out[name] ??= []);
      if (list.length < perPlayer) list.push(minutes);
    }
  }
  return out;
}

/**
 * Minutes to expect in the next game: part latest games, part season average. A player who just became
 * a starter (or lost the job) is judged by the new role within a few games.
 */
export function expectedMinutes(seasonAverage: number, latest: number[] | undefined): number {
  if (!latest || latest.length < MODEL.minutes.minRecentGames) return seasonAverage;
  const recent = latest.reduce((sum, m) => sum + m, 0) / latest.length;
  if (!(seasonAverage > 0)) return recent;
  const w = MODEL.minutes.recentWeight;
  return w * recent + (1 - w) * seasonAverage;
}
