import { boardKindFromSlug } from "../shared/gameRules";
import type { CardRarity, LeaderboardBenchmark } from "../shared/types";
import { MODEL } from "./modelTuning";

/** Reward lines of one closed Game Week plus how many NBA games it had. */
export interface CutoffGameWeek {
  fixtureSlug: string;
  fixtureName: string;
  endDate: string;
  /** NBA games in the Game Week; null when unknown. */
  games: number | null;
  benchmarks: LeaderboardBenchmark[];
}

const SCORE_FIELDS = [
  "paidCutoffScore",
  "top20Score",
  "top5Score",
  "podiumScore",
  "top1Score",
  "cashCutoffScore",
] as const;

const round1 = (n: number) => Math.round(n * 10) / 10;

function gamesFactor(from: number | null, to: number | null): number {
  if (!from || !to) return 1;
  const { changePerGame, maxAdjustment } = MODEL.cutoff;
  const raw = (to - from) * changePerGame;
  return 1 + Math.max(-maxAdjustment, Math.min(maxAdjustment, raw));
}

/**
 * Forecasts the coming Game Week's reward lines: the average of the last closed Game Weeks, each
 * scaled to the coming number of NBA games. One Game Week alone misses by about 9%, this by 5%.
 */
export function forecastBenchmarks(weeks: CutoffGameWeek[], upcomingGames: number | null): LeaderboardBenchmark[] {
  const recent = [...weeks]
    .filter((w) => w.benchmarks.length > 0)
    .sort((a, b) => b.endDate.localeCompare(a.endDate))
    .slice(0, MODEL.cutoff.gameWeeks);

  const groups = new Map<string, Array<{ week: CutoffGameWeek; bm: LeaderboardBenchmark }>>();
  for (const week of recent) {
    for (const bm of week.benchmarks) {
      const key = boardKindFromSlug(bm.leaderboardSlug);
      const list = groups.get(key) ?? [];
      list.push({ week, bm });
      groups.set(key, list);
    }
  }

  const out: LeaderboardBenchmark[] = [];
  for (const rows of groups.values()) {
    const newest = rows[0];
    const next: LeaderboardBenchmark = { ...newest.bm };
    let paidSamples: number[] = [];
    for (const field of SCORE_FIELDS) {
      const samples = rows
        .filter((r) => typeof r.bm[field] === "number" && (r.bm[field] as number) > 0)
        .map((r) => (r.bm[field] as number) * gamesFactor(r.week.games, upcomingGames));
      if (samples.length === 0) continue;
      next[field] = round1(samples.reduce((a, b) => a + b, 0) / samples.length);
      if (field === "paidCutoffScore") paidSamples = samples;
    }
    const n = paidSamples.length;
    const mean = n > 0 ? paidSamples.reduce((a, b) => a + b, 0) / n : 0;
    const scatter =
      n > 1 && mean > 0
        ? Math.sqrt(paidSamples.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) / mean
        : 0;
    const enough = n >= MODEL.cutoff.minGameWeeks;
    next.forecast = {
      gameWeeks: n,
      games: upcomingGames,
      errorPct: Math.max(enough ? MODEL.cutoff.typicalError : MODEL.cutoff.unadjustedError, Math.min(0.2, scatter)),
      low: n > 0 ? round1(Math.min(...paidSamples)) : null,
      high: n > 0 ? round1(Math.max(...paidSamples)) : null,
    };
    if (n > 1) next.fixtureName = `${n} GW avg`;
    out.push(next);
  }
  return out;
}

/** Lineup spread widened by how uncertain the reward line itself is. */
export function withCutoffUncertainty(
  sd: number,
  benchmark: Pick<LeaderboardBenchmark, "paidCutoffScore" | "forecast"> | null | undefined,
): number {
  const cut = benchmark?.paidCutoffScore;
  if (!(sd > 0) || typeof cut !== "number" || !(cut > 0)) return sd;
  const lineSd = cut * (benchmark?.forecast?.errorPct ?? MODEL.cutoff.unadjustedError);
  return Math.sqrt(sd * sd + lineSd * lineSd);
}

/** Reward lines of the selected rarity; other rarities only when that one has none. */
export function benchmarksForRarity(
  benchmarks: LeaderboardBenchmark[] | undefined,
  rarity: CardRarity | "ALL" | undefined,
): LeaderboardBenchmark[] | undefined {
  if (!benchmarks || !rarity || rarity === "ALL") return benchmarks;
  const own = benchmarks.filter((b) => b.rarity === rarity);
  return own.length > 0 ? own : benchmarks;
}
