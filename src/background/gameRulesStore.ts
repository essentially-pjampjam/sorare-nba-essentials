import { forecastBenchmarks, type CutoffGameWeek } from "../calculators/cutoffForecastMath";
import { MODEL } from "../calculators/modelTuning";
import {
  BUILTIN_GAME_RULES,
  diffGameRules,
  setLiveGameRules,
  type GameRuleChange,
  type GameRules,
} from "../shared/gameRules";
import type { GameDataSnapshot, LeaderboardBenchmark, Rarity } from "../shared/types";
import type { SorareClient } from "./sorareClient";

export const GAME_RULES_KEY = "jamassist_game_rules_v1";
const CUTOFF_HISTORY_KEY = "jamassist_cutoff_history_v1";
const REFRESH_AFTER_MS = 6 * 60 * 60 * 1000;
const RETRY_AFTER_MS = 15 * 60 * 1000;
const MAX_LOG_ENTRIES = 40;
const MIN_CARDS_FOR_RARITY = 5;

interface StoredRules {
  rules: GameRules;
  /** Newest first. */
  log: Array<{ at: number; fixtureSlug: string | null; changes: GameRuleChange[] }>;
  upcomingGames: number | null;
}

interface StoredWeek extends CutoffGameWeek {
  /** Rarities already fetched (also when Sorare had no boards for one). */
  rarities: Rarity[];
}

async function readRules(): Promise<StoredRules | null> {
  const raw = (await chrome.storage.local.get(GAME_RULES_KEY))[GAME_RULES_KEY] as StoredRules | undefined;
  return raw?.rules?.boards?.length ? { ...raw, log: Array.isArray(raw.log) ? raw.log : [] } : null;
}

async function readWeeks(): Promise<StoredWeek[]> {
  const raw = (await chrome.storage.local.get(CUTOFF_HISTORY_KEY))[CUTOFF_HISTORY_KEY];
  return Array.isArray(raw) ? (raw as StoredWeek[]) : [];
}

/** Rules, change log and reward line forecast as last stored; no network. */
export async function loadGameData(): Promise<GameDataSnapshot> {
  const [stored, weeks] = await Promise.all([readRules(), readWeeks()]);
  setLiveGameRules(stored?.rules);
  return {
    rules: stored?.rules ?? BUILTIN_GAME_RULES,
    log: stored?.log ?? [],
    benchmarks: forecastBenchmarks(weeks, stored?.upcomingGames ?? null),
    upcomingGames: stored?.upcomingGames ?? null,
    gameWeeksKnown: weeks.length,
  };
}

/** Rarities worth fetching reward lines for: those with a full lineup, else Limited. */
export function raritiesToTrack(cards: Array<{ rarity: string }>): Rarity[] {
  const out = (["limited", "rare", "super_rare", "unique"] as Rarity[]).filter(
    (r) => cards.filter((c) => c.rarity === r).length >= MIN_CARDS_FOR_RARITY,
  );
  return out.length > 0 ? out : ["limited"];
}

/** Older weeks keep only the scores; prize tables are read from the newest week. */
function slim(b: LeaderboardBenchmark): LeaderboardBenchmark {
  return { ...b, rewardTiers: undefined };
}

let inFlight: Promise<void> | null = null;
let lastFailureAt = 0;

/**
 * Re-reads Sorare's rules (at most every 6 hours) and the reward lines of closed Game Weeks that
 * are not stored yet. Closed Game Weeks never change, so each one is fetched only once.
 */
export function refreshGameData(
  client: SorareClient,
  rarities: Rarity[],
  onUpdated: (snapshot: GameDataSnapshot) => void,
  force = false,
  waitForTurn: () => Promise<void> = async () => {},
): Promise<void> {
  if (inFlight) return inFlight;
  if (!force && Date.now() - lastFailureAt < RETRY_AFTER_MS) return Promise.resolve();
  inFlight = (async () => {
    const stored = await readRules();
    const weeks = await readWeeks();
    const known = new Set(weeks.flatMap((w) => w.rarities));
    const isFresh =
      stored !== null &&
      Date.now() - stored.rules.checkedAt < REFRESH_AFTER_MS &&
      weeks.length > 0 &&
      rarities.every((r) => known.has(r));
    if (isFresh && !force) return;

    await waitForTurn();
    const fixtures = await client.fetchRecentFixtures(MODEL.cutoff.gameWeeks + 4);
    const upcoming = fixtures.find((f) => f.aasmState === "opened") ?? null;
    if (upcoming) {
      const live = await client.fetchGameRules(upcoming.slug);
      if (live) {
        const prev = stored?.rules ?? BUILTIN_GAME_RULES;
        const changes = diffGameRules(prev, live.rules);
        const log =
          changes.length > 0
            ? [{ at: Date.now(), fixtureSlug: upcoming.slug, changes }, ...(stored?.log ?? [])].slice(0, MAX_LOG_ENTRIES)
            : (stored?.log ?? []);
        await chrome.storage.local.set({
          [GAME_RULES_KEY]: { rules: live.rules, log, upcomingGames: live.games } satisfies StoredRules,
        });
        onUpdated(await loadGameData());
      }
    }

    const closed = fixtures.filter((f) => f.aasmState === "closed").slice(0, MODEL.cutoff.gameWeeks);
    const bySlug = new Map(weeks.map((w) => [w.fixtureSlug, w]));
    for (const f of closed) {
      const week: StoredWeek = bySlug.get(f.slug) ?? {
        fixtureSlug: f.slug,
        fixtureName: f.displayName,
        endDate: f.endDate,
        games: null,
        benchmarks: [],
        rarities: [],
      };
      const missing = rarities.filter((r) => !week.rarities.includes(r));
      if (missing.length === 0 && week.games !== null) continue;
      await waitForTurn();
      if (week.games === null) week.games = await client.fetchFixtureGameCount(f.slug);
      for (const rarity of missing) {
        await waitForTurn();
        const rows = await client.fetchClosedLeaderboardBenchmarks(f.slug, f.displayName, rarity);
        week.benchmarks = [...week.benchmarks.filter((b) => b.rarity !== rarity), ...rows];
        week.rarities = [...week.rarities, rarity];
      }
      bySlug.set(f.slug, week);
      const keep = closed.map((c) => bySlug.get(c.slug)).filter((w): w is StoredWeek => w !== undefined);
      await chrome.storage.local.set({
        [CUTOFF_HISTORY_KEY]: keep.map((w, i) => (i === 0 ? w : { ...w, benchmarks: w.benchmarks.map(slim) })),
      });
    }
    onUpdated(await loadGameData());
  })()
    .catch(() => {
      // Keeps the last stored data; tried again later.
      lastFailureAt = Date.now();
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}
