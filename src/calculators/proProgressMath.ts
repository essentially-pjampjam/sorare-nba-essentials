import type { CurrentLineupEntry, LeaderboardBenchmark, PageLineup, ProProgressRecord } from "../shared/types";

/** "nba-21-23-nov-2026-nba_limited_in_season_champion" -> "nba-21-23-nov-2026". */
export function fixtureFromLeaderboard(leaderboardSlug: string): string {
  const i = leaderboardSlug.indexOf("-nba_");
  return i > 0 ? leaderboardSlug.slice(0, i) : leaderboardSlug;
}

/** "nba-21-23-nov-2026-nba_limited_in_season_contender" -> "nba_limited_in_season_contender". */
export function leaderboardKind(leaderboardSlug: string): string {
  const i = leaderboardSlug.indexOf("-nba_");
  return i > 0 ? leaderboardSlug.slice(i + 1) : leaderboardSlug;
}

/**
 * Benchmark for a leaderboard: the exact one, else the same competition from the last closed
 * Game Week (slugs change every week), with its paid / cash places scaled to this field size.
 */
export function benchmarkFor(
  leaderboardSlug: string,
  benchmarks: LeaderboardBenchmark[],
  entries: number | null,
): { displayName: string | null; paid: number | null; cash: number | null; paidCutoffScore: number | null } {
  const exact = benchmarks.find((b) => b.leaderboardSlug === leaderboardSlug);
  const b = exact ?? benchmarks.find((x) => leaderboardKind(x.leaderboardSlug) === leaderboardKind(leaderboardSlug));
  if (!b) return { displayName: null, paid: null, cash: null, paidCutoffScore: null };
  const scale = !exact && entries && b.totalEntries > 0 ? entries / b.totalEntries : 1;
  const cash = (b as { cashPlaces?: number | null }).cashPlaces ?? null;
  return {
    displayName: b.displayName,
    paid: Math.round(b.paidPlaces * scale) || null,
    cash: cash ? Math.max(1, Math.round(cash * scale)) : null,
    paidCutoffScore: b.paidCutoffScore,
  };
}

/** "ranked" = has a rank but the reward places are unknown (no benchmark for that competition). */
export type ProLineupStatus = "cash" | "rewarded" | "outside" | "ranked" | "unranked";

export interface ProLineupProgress {
  lineupId: string;
  name: string;
  leaderboardName: string;
  rank: number | null;
  score: number | null;
  totalEntries: number | null;
  status: ProLineupStatus;
  /** Top x% of the leaderboard. */
  topPct: number | null;
  /** Ranks to climb into the paid places (0 when inside). */
  ranksToReward: number | null;
  /** Points to the last paid score of a closed GW, when known. */
  pointsToRewardCut: number | null;
}

function statusOf(rank: number | null, paid: number | null, cash: number | null): ProLineupStatus {
  if (rank === null || rank <= 0) return "unranked";
  if (cash && rank <= cash) return "cash";
  if (paid && rank <= paid) return "rewarded";
  return paid ? "outside" : "ranked";
}

/** Live standing of each open Pro lineup against its leaderboard's reward and cash places. */
export function summarizeProProgress(
  lineups: CurrentLineupEntry[],
  benchmarks: LeaderboardBenchmark[],
): ProLineupProgress[] {
  return lineups
    .filter((l) => l.leaderboardSlug && !l.draft)
    .map((l) => {
      const b = benchmarks.find((x) => x.leaderboardSlug === l.leaderboardSlug);
      const rank = l.rank ?? null;
      const entries = b?.totalEntries ?? null;
      const paid = b?.paidPlaces ?? null;
      const status = statusOf(rank, paid, b?.cashPlaces ?? null);
      return {
        lineupId: l.id,
        name: l.name,
        leaderboardName: b?.displayName ?? l.leaderboardName,
        rank,
        score: l.score ?? null,
        totalEntries: entries,
        status,
        topPct: rank && entries ? Math.max(0.1, Math.round((rank / entries) * 1000) / 10) : null,
        ranksToReward: rank && paid ? Math.max(0, rank - paid) : null,
        pointsToRewardCut:
          l.score != null && b?.paidCutoffScore != null ? Math.max(0, Math.round((b.paidCutoffScore - l.score) * 10) / 10) : null,
      };
    })
    .sort((a, b) => (a.topPct ?? 999) - (b.topPct ?? 999));
}

/** Upserts the latest standings into the local history (newest 300 records kept). */
export function mergeProProgressHistory(
  history: ProProgressRecord[],
  lineups: CurrentLineupEntry[],
  benchmarks: LeaderboardBenchmark[],
  nowMs: number,
): ProProgressRecord[] {
  const byId = new Map(history.map((r) => [r.lineupId, r]));
  for (const l of lineups) {
    if (!l.leaderboardSlug || l.draft || l.source === "dom") continue;
    const b = benchmarks.find((x) => x.leaderboardSlug === l.leaderboardSlug);
    const prev = byId.get(l.id);
    if (prev?.final && !l.final) continue;
    const bm = benchmarkFor(l.leaderboardSlug, benchmarks, l.totalEntries ?? b?.totalEntries ?? prev?.totalEntries ?? null);
    const next: ProProgressRecord = {
      lineupId: l.id,
      fixtureSlug: b?.fixtureSlug ?? fixtureFromLeaderboard(l.leaderboardSlug),
      leaderboardSlug: l.leaderboardSlug,
      leaderboardName: b?.displayName ?? prev?.leaderboardName ?? l.leaderboardName,
      rank: l.rank ?? prev?.rank ?? null,
      score: l.score ?? prev?.score ?? null,
      totalEntries: l.totalEntries ?? b?.totalEntries ?? prev?.totalEntries ?? null,
      paidPlaces: bm.paid ?? prev?.paidPlaces ?? null,
      cashPlaces: bm.cash ?? prev?.cashPlaces ?? null,
      updatedAt: prev?.updatedAt ?? nowMs,
      final: l.final === true,
      ...(l.weekEndMs ?? prev?.weekEndMs ? { weekEndMs: l.weekEndMs ?? prev?.weekEndMs } : {}),
    };
    // Same reading as before: keep its time, so nothing is saved or synced again.
    const isSame = prev && (Object.keys(next) as Array<keyof ProProgressRecord>).every((k) => next[k] === prev[k]);
    byId.set(l.id, isSame ? prev : { ...next, updatedAt: nowMs });
  }
  // A page reading has no reward places; the benchmarks of a closed Game Week have them exactly.
  for (const r of byId.values()) {
    const exact = benchmarks.find((b) => b.leaderboardSlug === r.leaderboardSlug);
    if (!exact || (r.paidPlaces && r.totalEntries)) continue;
    byId.set(r.lineupId, {
      ...r,
      totalEntries: r.totalEntries ?? exact.totalEntries,
      paidPlaces: r.paidPlaces ?? (exact.paidPlaces || null),
      cashPlaces: r.cashPlaces ?? exact.cashPlaces ?? null,
    });
  }
  return newestFirst(byId.values());
}

const MAX_HISTORY_RECORDS = 300;

function newestFirst(records: Iterable<ProProgressRecord>): ProProgressRecord[] {
  return Array.from(records)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_HISTORY_RECORDS);
}

/** Joins the histories of two devices: per lineup a final result wins, else the newer reading. */
export function combineProHistories(a: ProProgressRecord[], b: ProProgressRecord[]): ProProgressRecord[] {
  const byId = new Map<string, ProProgressRecord>();
  for (const r of [...a, ...b]) {
    if (!r?.lineupId || !r.fixtureSlug) continue;
    const other = byId.get(r.lineupId);
    const wins =
      !other || (r.final === true) !== (other.final === true)
        ? !other || r.final === true
        : r.updatedAt > other.updatedAt;
    if (wins) byId.set(r.lineupId, r);
  }
  return newestFirst(byId.values());
}

export interface ProGameWeekSummary {
  fixtureSlug: string;
  lineups: number;
  rewarded: number;
  cash: number;
  bestTopPct: number | null;
  totalScore: number;
  /** False while a rank was only seen during the games: it can still change. */
  isFinal: boolean;
}

/** Per Game Week: lineups played, how many finished in rewards / cash, best placement. */
export function summarizeProHistory(history: ProProgressRecord[]): ProGameWeekSummary[] {
  const byFixture = new Map<string, ProProgressRecord[]>();
  for (const r of history) {
    // No rank = not played yet, so it is no miss.
    if (!r.rank) continue;
    const list = byFixture.get(r.fixtureSlug);
    if (list) list.push(r);
    else byFixture.set(r.fixtureSlug, [r]);
  }
  return Array.from(byFixture.entries())
    .map(([fixtureSlug, recs]) => {
      const pcts = recs
        .filter((r) => r.rank && r.totalEntries)
        .map((r) => Math.max(0.1, Math.round(((r.rank as number) / (r.totalEntries as number)) * 1000) / 10));
      return {
        fixtureSlug,
        lineups: recs.length,
        rewarded: recs.filter((r) => r.rank && r.paidPlaces && r.rank <= r.paidPlaces).length,
        cash: recs.filter((r) => r.rank && r.cashPlaces && r.rank <= r.cashPlaces).length,
        bestTopPct: pcts.length ? Math.min(...pcts) : null,
        totalScore: Math.round(recs.reduce((s, r) => s + (r.score ?? 0), 0) * 10) / 10,
        isFinal: recs.every((r) => r.final !== false),
        // A finished week can be opened on Sorare much later: its own end date orders it.
        orderMs: Math.max(...recs.map((r) => r.weekEndMs ?? r.updatedAt)),
      };
    })
    .sort((a, b) => b.orderMs - a.orderMs)
    .map(({ orderMs: _orderMs, ...week }) => week);
}

export interface ProSeasonPulse {
  gameWeeks: number;
  totalLineups: number;
  rewardedLineups: number;
  cashLineups: number;
  rewardHitRatePct: number;
  cashHitRatePct: number;
  bestTopPct: number | null;
  /** Consecutive most-recent Game Weeks with at least 1 rewarded lineup. */
  currentRewardStreak: number;
}

/** Aggregated hit rates, best finish, and active reward streak. Ranks that can still change do not count. */
export function summarizeProSeasonPulse(history: ProProgressRecord[]): ProSeasonPulse | null {
  const weeks = summarizeProHistory(history.filter((r) => r.final !== false));
  if (weeks.length === 0) return null;
  const totalLineups = weeks.reduce((s, w) => s + w.lineups, 0);
  const rewardedLineups = weeks.reduce((s, w) => s + w.rewarded, 0);
  const cashLineups = weeks.reduce((s, w) => s + w.cash, 0);
  const pcts = weeks
    .map((w) => w.bestTopPct)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  let currentRewardStreak = 0;
  for (const w of weeks) {
    if (w.rewarded > 0) currentRewardStreak += 1;
    else break;
  }
  return {
    gameWeeks: weeks.length,
    totalLineups,
    rewardedLineups,
    cashLineups,
    rewardHitRatePct: totalLineups > 0 ? Math.round((rewardedLineups / totalLineups) * 100) : 0,
    cashHitRatePct: totalLineups > 0 ? Math.round((cashLineups / totalLineups) * 100) : 0,
    bestTopPct: pcts.length > 0 ? Math.min(...pcts) : null,
    currentRewardStreak,
  };
}

export interface PageLineupRow extends ProLineupProgress {
  liveProjectedRank: number | null;
  playerNames: string[];
}

export interface PageGameWeekGroup {
  fixtureSlug: string;
  fixtureName: string;
  /** live = games running, upcoming = before cutoff (still editable). */
  phase: "live" | "upcoming" | "finished";
  cutOffDate: string | null;
  rows: PageLineupRow[];
}

/** Groups the manager's page lineups by Game Week (live first) with rank and reward status. */
export function summarizePageLineups(lineups: PageLineup[], benchmarks: LeaderboardBenchmark[]): PageGameWeekGroup[] {
  const groups = new Map<string, PageGameWeekGroup>();
  for (const l of lineups) {
    const phase: PageGameWeekGroup["phase"] =
      l.fixtureState === "opened" ? "upcoming" : l.fixtureState === "closed" ? "finished" : "live";
    let g = groups.get(l.fixtureSlug);
    if (!g) {
      g = { fixtureSlug: l.fixtureSlug, fixtureName: l.fixtureName || l.fixtureSlug.replace(/^nba-/, ""), phase, cutOffDate: l.cutOffDate, rows: [] };
      groups.set(l.fixtureSlug, g);
    }
    const entries = l.totalEntries;
    const b = benchmarkFor(l.leaderboardSlug, benchmarks, entries);
    const rank = phase === "upcoming" ? null : l.rank;
    g.rows.push({
      lineupId: l.id,
      name: l.name,
      leaderboardName: l.leaderboardName || b.displayName || "Sorare Pro",
      rank,
      score: l.score != null ? Math.round(l.score * 10) / 10 : null,
      totalEntries: entries,
      status: statusOf(rank, b.paid, b.cash),
      topPct: rank && entries ? Math.max(0.1, Math.round((rank / entries) * 1000) / 10) : null,
      ranksToReward: rank && b.paid ? Math.max(0, rank - b.paid) : null,
      pointsToRewardCut:
        l.score != null && b.paidCutoffScore != null ? Math.max(0, Math.round((b.paidCutoffScore - l.score) * 10) / 10) : null,
      liveProjectedRank: phase === "live" ? l.liveProjectedRank : null,
      playerNames: l.playerNames,
    });
  }
  const order = { live: 0, upcoming: 1, finished: 2 } as const;
  return Array.from(groups.values())
    .map((g) => ({ ...g, rows: g.rows.sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9)) }))
    .sort((a, b) => order[a.phase] - order[b.phase]);
}
