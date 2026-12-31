import type { TeamSlateSchedule } from "../shared/types";
import { MODEL } from "./modelTuning";

/** Spread (points) from which a game counts as a blowout risk for starters' minutes. */
export const BLOWOUT_SPREAD_THRESHOLD = MODEL.vegas.blowoutSpread;

export interface GameOddsInput {
  overUnder?: number | null;
  /** Line as ESPN reports it (usually the home team's, negative = favourite). */
  spread?: number | null;
  homeFavorite?: boolean | null;
  awayFavorite?: boolean | null;
}

export interface TeamGameOdds {
  overUnder: number;
  /** This team's spread: negative = favourite. */
  spread: number;
  impliedTeamTotal: number;
  blowoutRisk: boolean;
}

/**
 * Turns one game's ESPN odds into each side's implied team total:
 * ITT = (overUnder - teamSpread) / 2. Returns null for a side when no line is posted.
 */
export function deriveGameOdds(
  odds: GameOddsInput | null | undefined,
): { home: TeamGameOdds; away: TeamGameOdds } | null {
  if (!odds) return null;
  const ou = odds.overUnder;
  const raw = odds.spread;
  if (typeof ou !== "number" || !Number.isFinite(ou) || ou <= 0) return null;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const mag = Math.abs(raw);
  let homeFavored: boolean;
  if (odds.homeFavorite === true) homeFavored = true;
  else if (odds.awayFavorite === true) homeFavored = false;
  else homeFavored = raw <= 0;
  const homeSpread = homeFavored ? -mag : mag;
  const blowoutRisk = mag >= BLOWOUT_SPREAD_THRESHOLD;
  const side = (spread: number): TeamGameOdds => ({
    overUnder: ou,
    spread,
    impliedTeamTotal: Math.round(((ou - spread) / 2) * 100) / 100,
    blowoutRisk,
  });
  return { home: side(homeSpread), away: side(-homeSpread) };
}

/** US game day (YYYY-MM-DD) of a tip-off: a day runs 07:00 to 07:00 UTC, so late games keep their US date. */
export function usGameDay(tipOff: string | number): string {
  const t = typeof tipOff === "number" ? tipOff : Date.parse(tipOff);
  return Number.isFinite(t) ? new Date(t - 7 * 3_600_000).toISOString().slice(0, 10) : "";
}

/** True when the team also played on the day before `day` (both YYYY-MM-DD US game days). */
export function playedDayBefore(day: string, playedDays: Iterable<string>): boolean {
  const t = Date.parse(day);
  if (!Number.isFinite(t)) return false;
  const before = new Date(t - 86_400_000).toISOString().slice(0, 10);
  return [...playedDays].includes(before);
}

/** How hard an opponent is, from its share of games won (0..1). */
export function classifyDifficulty(oppWinPct: number): "EASY" | "NEUTRAL" | "TOUGH" {
  return oppWinPct <= 0.46 ? "EASY" : oppWinPct >= 0.55 ? "TOUGH" : "NEUTRAL";
}

/** One US game day for every team, or a day per team (Set Solo teams can mix days). */
export type GameDayChoice = string | Record<string, string> | null | undefined;

export function gameDayOf(teamSlug: string | null | undefined, gameDay: GameDayChoice): string | null {
  if (!gameDay) return null;
  return typeof gameDay === "string" ? gameDay : ((teamSlug && gameDay[teamSlug]) || null);
}

/**
 * Keeps only the one game each team plays on its day: that opponent, rest and betting line. Teams
 * without a known game that day are left out, so games of another day never count.
 */
export function scheduleForGameDay(
  scheduleByTeam: Record<string, TeamSlateSchedule>,
  gameDay: GameDayChoice,
): Record<string, TeamSlateSchedule> {
  const out: Record<string, TeamSlateSchedule> = {};
  for (const [team, sched] of Object.entries(scheduleByTeam)) {
    const day = gameDayOf(team, gameDay);
    const game = day ? sched.gameContexts?.find((g) => g.date === day) : undefined;
    if (!game) continue;
    const difficulty = classifyDifficulty(game.oppWinPct ?? 0.5);
    out[team] = {
      ...sched,
      games: 1,
      matchups: [game.matchup],
      hasBackToBack: game.isBackToBack,
      difficultyTag: difficulty,
      dvpByPos: { G: difficulty, F: difficulty, C: difficulty },
      overUnder: null,
      spread: game.spread,
      impliedTeamTotal: game.impliedTeamTotal,
      blowoutRisk: game.blowoutRisk,
      gameContexts: [game],
    };
  }
  return out;
}

/** Whether a game tip-off falls inside the Game Week range [start, end]. */
export function isInGameWeekRange(
  tipOffIso: string | null | undefined,
  range: { startIso: string; endIso: string } | null | undefined,
): boolean {
  if (!range) return true;
  const t = Date.parse(tipOffIso ?? "");
  const a = Date.parse(range.startIso);
  const b = Date.parse(range.endIso);
  if (!Number.isFinite(t) || !Number.isFinite(a) || !Number.isFinite(b)) return true;
  return t >= a && t <= b;
}

/** Standard normal PDF. */
function stdNormalPdf(z: number): number {
  return 0.3989_4228_0401_4327 * Math.exp(-0.5 * z * z);
}

/** Standard normal CDF (Abramowitz & Stegun 7.1.26). */
function stdNormalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = stdNormalPdf(z);
  const p =
    d *
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - p : p;
}

/**
 * Exact Clark (1961) first-two-moments reduction of max(X1, X2) for independent
 * normals X1 ~ N(m1, s1^2), X2 ~ N(m2, s2^2).
 */
function maxTwoNormals(
  m1: number,
  s1: number,
  m2: number,
  s2: number,
): { mean: number; sd: number } {
  const theta = Math.sqrt(s1 * s1 + s2 * s2);
  if (theta <= 1e-9) {
    return { mean: Math.max(m1, m2), sd: 0 };
  }
  const alpha = (m1 - m2) / theta;
  const phiA = stdNormalPdf(alpha);
  const PhiA = stdNormalCdf(alpha);
  const PhiNegA = 1 - PhiA;
  const mean = m1 * PhiA + m2 * PhiNegA + theta * phiA;
  const secondMoment =
    (m1 * m1 + s1 * s1) * PhiA +
    (m2 * m2 + s2 * s2) * PhiNegA +
    (m1 + m2) * theta * phiA;
  const variance = Math.max(0, secondMoment - mean * mean);
  return { mean, sd: Math.sqrt(variance) };
}

/**
 * Computes both mean and standard deviation (plus effective CV) of
 * max(X_1, ..., X_k) for independent game scores X_i ~ N(mu_i, (mu_i * cv)^2)
 * using recursive Clark moment matching.
 */
export function computePeakOrderStatisticMoments(
  gameMeans: number[],
  cv = 0.35,
): { mean: number; sd: number; effectiveCv: number } {
  const valid = gameMeans.filter((m) => Number.isFinite(m) && m > 0);
  if (valid.length === 0) return { mean: 0, sd: 0, effectiveCv: cv };
  const safeCv = Math.max(0.05, Math.min(0.8, cv));
  if (valid.length === 1) {
    const mean = valid[0];
    return { mean, sd: mean * safeCv, effectiveCv: safeCv };
  }
  // Sort descending so recursive Clark approximation stays maximally accurate
  const sorted = [...valid].sort((a, b) => b - a);
  let accMean = sorted[0];
  let accSd = sorted[0] * safeCv;
  for (let i = 1; i < sorted.length; i += 1) {
    const nextMean = sorted[i];
    const nextSd = nextMean * safeCv;
    const next = maxTwoNormals(accMean, accSd, nextMean, nextSd);
    accMean = next.mean;
    accSd = next.sd;
  }
  return {
    mean: accMean,
    sd: accSd,
    effectiveCv: accMean > 0 ? accSd / accMean : safeCv,
  };
}

/**
 * Computes E[max(X_1, ..., X_k)] for independent game scores X_i ~ N(mu_i, (mu_i * cv)^2)
 * using recursive Clark moment matching. Exact for k=1 and k=2, and within <1% for k=3..4.
 * Used for Sorare NBA "best single game of the Game Week" scoring with per-game Vegas/B2B multipliers.
 */
export function computePeakOrderStatistic(gameMeans: number[], cv = 0.35): number {
  return computePeakOrderStatisticMoments(gameMeans, cv).mean;
}

export interface PerGamePeakInput {
  impliedTeamTotal?: number | null;
  spread?: number | null;
  blowoutRisk?: boolean;
  isBackToBack?: boolean;
}

/**
 * Computes the effective peak-of-GW multiplier from per-game Vegas ITT, blowout, and B2B contexts
 * relative to a 1.0 baseline single-game score, using exact order statistics across each game.
 */
export function computePerGamePeakMultiplier(
  games: PerGamePeakInput[],
  options: {
    leagueAvgTotal?: number;
    ittElasticity?: number;
    b2bMultiplier?: number;
    blowoutMultiplier?: number;
    blowoutSpread?: number;
    cv?: number;
  } = {},
): number {
  if (games.length === 0) return 0;
  const leagueAvg = options.leagueAvgTotal ?? MODEL.vegas.leagueAvgTeamTotal;
  const elasticity = options.ittElasticity ?? MODEL.vegas.elasticity;
  const b2bMult = options.b2bMultiplier ?? MODEL.vegas.backToBack;
  const blowoutMult = options.blowoutMultiplier ?? MODEL.vegas.blowout;
  const blowoutSpread = options.blowoutSpread ?? BLOWOUT_SPREAD_THRESHOLD;
  const cv = options.cv ?? 0.35;

  const perGameMeans = games.map((g) => {
    const itt =
      typeof g.impliedTeamTotal === "number" && Number.isFinite(g.impliedTeamTotal)
        ? g.impliedTeamTotal
        : null;
    const vegasRaw = itt !== null ? 1 + ((itt - leagueAvg) / leagueAvg) * elasticity : 1;
    const vegas = Math.min(1.1, Math.max(0.9, vegasRaw));
    const isBlowout =
      g.blowoutRisk === true ||
      (typeof g.spread === "number" && Math.abs(g.spread) >= blowoutSpread);
    const rest = (g.isBackToBack ? b2bMult : 1) * (isBlowout ? blowoutMult : 1);
    return vegas * rest;
  });

  const rawPeak = computePeakOrderStatistic(perGameMeans, cv);
  return Math.min(MODEL.peakMultiplierCap, Math.max(0.82, Math.round(rawPeak * 1000) / 1000));
}
