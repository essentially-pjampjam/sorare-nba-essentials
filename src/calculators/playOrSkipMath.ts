import type { DailySlateGame, SetBoardSnapshot, SetBoardStep, SquadSnapshot } from "../shared/types";
import { nextDailyResetMs } from "./countdownMath";
import { MODEL, singleGameCv } from "./modelTuning";
import { pickCurrentSquadStep } from "./squadActivityMath";

const DAY_MS = 86_400_000;

/** One NBA game day (07:00 UTC to 07:00 UTC) with games that have not started. */
export interface PlayDay {
  startMs: number;
  endMs: number;
  games: number;
  teamSlugs: string[];
  firstTipMs: number;
}

/** The running game day and the next one that has games; days without games are passed over. */
export function selectPlayDays(games: DailySlateGame[], nowMs: number): { today: PlayDay | null; next: PlayDay | null } {
  const dayAt = (startMs: number): PlayDay | null => {
    const endMs = nextDailyResetMs(startMs);
    const open = games.filter((g) => {
      const t = Date.parse(g.tipOffIso);
      return g.state === "pre" && Number.isFinite(t) && t >= startMs && t < endMs;
    });
    if (open.length === 0) return null;
    return {
      startMs,
      endMs,
      games: open.length,
      teamSlugs: Array.from(new Set(open.flatMap((g) => [g.homeTeamSlug, g.awayTeamSlug]))),
      firstTipMs: Math.min(...open.map((g) => Date.parse(g.tipOffIso))),
    };
  };
  const today = dayAt(nowMs);
  let start = nextDailyResetMs(nowMs);
  for (let i = 0; i < 4; i += 1) {
    const next = dayAt(start);
    if (next) return { today, next };
    start += DAY_MS;
  }
  return { today, next: null };
}

/** The day, or null when its first game tips off after the Set's last counted game. */
export function dayBeforeSetEnd(day: PlayDay | null, setEndMs: number | null): PlayDay | null {
  return day && setEndMs !== null && day.firstTipMs > setEndMs ? null : day;
}

/**
 * Game days after `next` that are left for this step: until the Set ends, minus one day for each
 * step still to come. 0 when the Set end is not known.
 */
export function laterPlayDays(next: PlayDay | null, setEndMs: number | null, stepsAfter: number): number {
  if (!next || setEndMs === null) return 0;
  // First games usually tip off at least 12 hours after a game day begins.
  const left = Math.floor((setEndMs - 12 * 3_600_000 - next.startMs) / DAY_MS);
  return Math.max(0, left - Math.max(0, stepsAfter));
}

/** True when some game of the running game day has already tipped off. */
export function gameDayStarted(games: DailySlateGame[], nowMs: number): boolean {
  const end = nextDailyResetMs(nowMs);
  return games.some((g) => {
    const t = Date.parse(g.tipOffIso);
    return Number.isFinite(t) && t >= end - DAY_MS && t < end && (g.state !== "pre" || t <= nowMs);
  });
}

export type PlayCallTone = "play" | "split" | "wait" | "set" | "ask" | "sit_out" | "locked";

export interface PlayCall {
  tone: PlayCallTone;
  title: string;
  reasons: string[];
  target: number | null;
  level: number | null;
  todayPct: number | null;
  nextPct: number | null;
  /** Squad: points needed from each counting team. */
  perTeam?: number;
  /** Solo: teams to enter today; the other lives are kept. */
  enterToday?: number;
  /** Solo: teams already entered for this step. */
  entered?: number;
}

/** Never 0 or 100: a night of basketball is not that certain. */
const pct = (p: number): number => Math.max(1, Math.min(99, Math.round(p * 100)));
/** Chance that at least one of the first `n` teams reaches the target. */
const anyOfBest = (day: SoloDayChances, n: number): number => (n <= 0 ? 0 : (day.any[Math.min(n, day.any.length) - 1] ?? 0));
const teams = (n: number): string => `${n} team${n === 1 ? "" : "s"}`;
const lives = (n: number): string => `${n} ${n === 1 ? "life" : "lives"}`;

const noTeamReason = (gamesToday: number | undefined): string =>
  gamesToday === 0 ? "No NBA games left today." : "No full team from your cards plays today.";

/** True for a reading taken since the current game day began (07:00 UTC). Older ones say nothing about today. */
export function readToday(scannedAt: number, nowMs: number): boolean {
  return scannedAt >= nextDailyResetMs(nowMs) - DAY_MS;
}

/** The Solo step being played: the first one that is not finished. */
export function currentSoloStep(board: SetBoardSnapshot | null): SetBoardStep | null {
  return board?.soloSteps.find((s) => s.state !== "CLAIMED" && s.state !== "CLAIMABLE") ?? null;
}

export interface SoloTeam {
  /** `points` = projection if he plays, `playChance` 0..1. */
  players: Array<{ playerSlug: string; points: number; playChance: number }>;
}

export interface SoloDayChances {
  /** Chance (0..1) of each team to reach the target: the best one first, then the one that adds most. */
  each: number[];
  /** Chance that at least one of the first 1, 2, 3... teams reaches it. */
  any: number[];
}

/**
 * Plays one game day many times. Each player gets one score per run, so teams that share players
 * win or miss together.
 */
export function simulateSoloDay(teamsOfDay: SoloTeam[], target: number): SoloDayChances {
  const samples = 6000;
  const slugs = [...new Set(teamsOfDay.flatMap((t) => t.players.map((p) => p.playerSlug)))];
  const z = normalDraws(samples * slugs.length);
  const plays = uniformDraws(samples * slugs.length);
  const left = teamsOfDay.map((team) => {
    const players = team.players.map((p) => ({ ...p, sd: p.points * singleGameCv(p.points), i: slugs.indexOf(p.playerSlug) }));
    const hits: boolean[] = [];
    for (let s = 0; s < samples; s += 1) {
      let total = 0;
      for (const p of players) {
        const at = s * slugs.length + p.i;
        if (plays[at] < p.playChance) total += p.points + p.sd * z[at];
      }
      hits.push(total >= target);
    }
    return { hits, chance: hits.filter(Boolean).length / samples };
  });
  const anyHit = new Array<boolean>(samples).fill(false);
  const adds = (t: { hits: boolean[] }) => t.hits.filter((hit, s) => hit && !anyHit[s]).length;
  const day: SoloDayChances = { each: [], any: [] };
  while (left.length > 0) {
    // A copy of a team already in adds nothing, so it comes last.
    left.sort((a, b) => adds(b) - adds(a) || b.chance - a.chance);
    const team = left.shift()!;
    team.hits.forEach((hit, s) => {
      if (hit) anyHit[s] = true;
    });
    day.each.push(team.chance);
    day.any.push(anyHit.filter(Boolean).length / samples);
  }
  return day;
}

/** Best chance with `lives` lives for one game day, followed by later days worth `later[lives left]`. */
function bestSplit(day: (teamsIn: number) => number, later: number[], lives: number): number {
  let top = 0;
  for (let k = 0; k <= lives; k += 1) top = Math.max(top, 1 - (1 - day(k)) * (1 - later[lives - k]));
  return top;
}

/** Chance per number of lives kept for the days after the next one, when each is a usual day. */
function laterChances(usual: (teamsIn: number) => number, days: number, livesLeft: number): number[] {
  let chance = new Array<number>(livesLeft + 1).fill(0);
  for (let d = 0; d < Math.min(days, livesLeft); d += 1) {
    const after = chance;
    chance = after.map((_, lives) => bestSplit(usual, after, lives));
  }
  return chance;
}

/** What a new team made of a running team's cards is worth. */
export interface SoloSwap {
  /** Below this chance (percent) of the running team, cancelling it for a new team pays. 0 = never. */
  belowPct: number;
  /** Chance of the best new team, percent. */
  freshPct: number;
}

/**
 * When to give up a running Solo team. Cancelling costs its life, exactly like missing the target, and
 * frees its cards at once. The new team uses one of the other lives, which could also be saved for a
 * later day. So it only pays when the new team is worth more than that.
 */
export function soloSwap(args: {
  livesLeft: number;
  level: number;
  /** Teams possible now without the running team's cards, and with them. */
  other: SoloDayChances;
  freed: SoloDayChances;
  /** A usual later try with all cards, and how many of those are left. */
  usual: SoloDayChances;
  laterTries: number;
}): SoloSwap {
  const freshPct = (args.freed.each[0] ?? 0) * 100;
  if (args.livesLeft <= 0 || freshPct === 0) return { belowPct: 0, freshPct };
  // On step 1 lives are free: losing them all only starts step 1 again.
  const livesLeft = args.level === 1 ? Math.max(args.livesLeft, args.freed.each.length) : args.livesLeft;
  const later = laterChances((k) => anyOfBest(args.usual, k), args.laterTries, livesLeft);
  const keep = bestSplit((k) => anyOfBest(args.other, k), later, livesLeft);
  const swap = bestSplit((k) => anyOfBest(args.freed, k), later, livesLeft);
  return { belowPct: Math.max(0, keep >= 1 ? 0 : 1 - (1 - swap) / (1 - keep)) * 100, freshPct };
}

/**
 * How many Solo teams to enter today. A step gives 4 lives, a missed team costs one, and losing all
 * of them goes back to step 1, so a weak extra team today can cost a stronger try on the next game day.
 */
export function evaluateSoloPlay(args: {
  target: number;
  level: number | null;
  /** Lives without a team. */
  livesLeft: number;
  /** Teams already entered for this step, waiting or playing. Their cards are not in `today` / `next`. */
  entered?: number;
  /** The teams mix game days ("Today + tomorrow", "All days"), so "today" stands for that whole span. */
  mixedDays?: boolean;
  today: SoloDayChances;
  next: SoloDayChances;
  /** Game days left after the next one (see `laterPlayDays`). */
  laterDays?: number;
  nextLabel: string | null;
  /** NBA games left today; 0 = a day without games, not a weak gallery. */
  gamesToday?: number;
}): PlayCall {
  const livesLeft = Math.max(0, Math.floor(args.livesLeft));
  const today = args.today.each.slice(0, livesLeft);
  const next = args.next.each.slice(0, livesLeft);
  const todayAny = (k: number) => anyOfBest(args.today, k);
  const nextAny = (k: number) => anyOfBest(args.next, k);
  const entered = Math.max(0, args.entered ?? 0);
  const more = entered > 0 ? "more " : "";
  const base = {
    target: args.target,
    level: args.level,
    entered,
    todayPct: today.length > 0 ? pct(todayAny(today.length)) : null,
    nextPct: next.length > 0 ? pct(nextAny(next.length)) : null,
  };
  if (livesLeft === 0) {
    return { ...base, tone: "locked", title: "No lives free", reasons: ["Every life of this step has a team. Wait for the scores."] };
  }
  const isIn = `${teams(entered)} ${entered === 1 ? "is" : "are"} in`;
  if (today.length === 0) {
    return {
      ...base,
      tone: entered > 0 ? "set" : "wait",
      enterToday: 0,
      title: entered > 0 ? `${isIn}, no other full team` : args.nextLabel ? `Nothing to enter today, next: ${args.nextLabel}` : "Nothing to enter today",
      reasons: [noTeamReason(args.gamesToday)],
    };
  }

  const strength = `${pct(todayAny(today.length))}% that one of ${teams(today.length)} scores ${args.target}+${args.mixedDays ? "" : " today"}.`;
  const enterAll = entered > 0 ? `Add ${today.length} more ${today.length === 1 ? "team" : "teams"}` : `Play: enter ${teams(today.length)}`;
  if (args.level === 1) {
    return {
      ...base,
      tone: "play",
      enterToday: today.length,
      title: enterAll,
      reasons: [strength, "This is step 1: if all miss, you only start step 1 again."],
    };
  }
  if (next.length === 0) {
    return {
      ...base,
      tone: "play",
      enterToday: today.length,
      title: enterAll,
      reasons: [strength, args.mixedDays ? "The Set ends soon, so use your lives now." : "No later game day is known yet to compare with."],
    };
  }

  // Lives do not expire: k teams now, the other lives on the next game day or a later one.
  const laterDays = Math.max(0, args.laterDays ?? 0);
  const later = laterChances((k) => (todayAny(k) + nextAny(k)) / 2, laterDays, livesLeft);
  let enter = today.length;
  let planChance = -1;
  for (let k = today.length; k >= 0; k -= 1) {
    const c = 1 - (1 - todayAny(k)) * (1 - bestSplit(nextAny, later, livesLeft - k));
    if (c > planChance + MODEL.playOrSkip.tieMargin) {
      planChance = c;
      enter = k;
    }
  }
  // A team that adds no chance today (often the same players again) only costs a life.
  while (enter > 0 && todayAny(enter) - todayAny(enter - 1) < MODEL.playOrSkip.tieMargin) enter -= 1;
  const nextLabel = args.nextLabel ?? "the next game day";
  const best = `Your best ${entered > 0 ? "other " : ""}team`;
  const nextLine = args.mixedDays
    ? `${best} has ${pct(today[0])}%${today.length > 1 ? `, the next one ${pct(today[1])}%` : ""}.`
    : `${nextLabel}: ${pct(next[0])}% for your best team (today ${pct(today[0])}%).`;
  if (enter === 0 && entered > 0) {
    return {
      ...base,
      tone: "set",
      enterToday: 0,
      title: `${isIn}, keep ${lives(livesLeft)}`,
      reasons: [nextLine, args.mixedDays
          ? `Your best cards are in ${entered === 1 ? "it" : "them"}. Wait until they are free again, that is worth more than a weaker team now.`
          : `Another team today adds too little. Use the ${livesLeft === 1 ? "life" : "lives"} on ${nextLabel}.`],
    };
  }
  if (enter === 0 && args.mixedDays) {
    return { ...base, tone: "wait", enterToday: 0, title: "Skip these games", reasons: [nextLine, `Too little for ${args.target} points. Keep all ${lives(livesLeft)}.`] };
  }
  if (enter === 0) {
    return { ...base, tone: "wait", enterToday: 0, title: `Skip today, play ${nextLabel}`, reasons: [nextLine, `Keep all ${lives(livesLeft)} for then.`] };
  }
  if (enter < today.length) {
    const added = todayAny(enter + 1) - todayAny(enter);
    const sharesPlayers = added < 0.5 * today[enter] * (1 - todayAny(enter));
    return {
      ...base,
      tone: "split",
      enterToday: enter,
      title: `${entered > 0 ? "Add" : "Enter"} ${enter} ${more}team${enter === 1 ? "" : "s"}, keep ${lives(livesLeft - enter)}`,
      reasons: [
        nextLine,
        sharesPlayers
          ? "Enter teams with different players: the others mostly share players, so they hardly add a chance."
          : args.mixedDays
            ? "Keep the other lives for later games: a fresh best team beats a second one now."
            : `Your team ${enter + 1} today has only ${pct(today[enter])}%. That life is worth more on ${laterDays > 0 ? "a later game day" : nextLabel}.`,
        entered > 0
          ? `About ${pct(planChance)}% extra chance from your other lives.`
          : args.mixedDays || laterDays > 0
          ? `About ${pct(planChance)}% to pass this step if you spread your lives over the next game days.`
          : `${pct(planChance)}% to pass over both days.`,
      ],
    };
  }
  return { ...base, tone: "play", enterToday: enter, title: enterAll, reasons: [strength, nextLine] };
}

function seededRandom(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function uniformDraws(count: number): number[] {
  return Array.from({ length: count }, seededRandom(0x2f6e2b1));
}

/** Seeded normal draws, so the same teams always show the same chance. */
function normalDraws(count: number): number[] {
  const rand = seededRandom(0x51ed270b);
  return Array.from({ length: count }, () => Math.sqrt(-2 * Math.log(Math.max(1e-7, rand()))) * Math.cos(2 * Math.PI * rand()));
}

/** Chance (0..1) that the squad's best `countingTeams` of `teamCount` teams reach the target together. */
export function squadStageChance(args: {
  target: number;
  /** Usual total of the counting teams. */
  usualTotal: number;
  teamStdDev: number;
  teamCount: number;
  countingTeams: number;
}): number {
  const count = Math.max(1, args.countingTeams);
  const n = Math.max(count, Math.min(20, Math.round(args.teamCount)));
  const samples = 4000;
  const z = normalDraws(samples * n);
  const sums: number[] = [];
  for (let s = 0; s < samples; s += 1) {
    const row = z.slice(s * n, s * n + n).sort((x, y) => y - x);
    sums.push(row.slice(0, count).reduce((t, v) => t + v, 0));
  }
  const mean = sums.reduce((t, v) => t + v, 0) / samples;
  const hits = sums.filter((v) => args.usualTotal + args.teamStdDev * (v - mean) >= args.target).length;
  return hits / samples;
}

/** Captain's call from the last reading, only while it is still about the running game day. */
export function captainCall(squad: SquadSnapshot | null, nowMs: number): "play" | "sit_out" | null {
  if (!squad || typeof squad.playsCurrentMatchday !== "boolean") return null;
  const end = nextDailyResetMs(nowMs);
  // The page can stay open overnight: its own game day tells if the call is about today.
  const dayEnd = squad.nextMatchdayAt ? Date.parse(squad.nextMatchdayAt) : NaN;
  if (Number.isFinite(dayEnd) ? dayEnd !== end : squad.scannedAt < end - DAY_MS) return null;
  return squad.playsCurrentMatchday ? "play" : "sit_out";
}

/** Squad: the captain's call first, then a rough chance from past stages and your own team. */
export function evaluateSquadPlay(args: {
  squad: SquadSnapshot;
  nowMs: number;
  dayStarted: boolean;
  myToday: { projected: number; stdDev: number } | null;
  myNext: { projected: number; stdDev: number } | null;
  nextLabel: string | null;
  gamesToday?: number;
}): PlayCall {
  const steps = [...args.squad.steps].sort((a, b) => a.target - b.target);
  const step = pickCurrentSquadStep(steps);
  const level = step ? steps.indexOf(step) + 1 : null;
  const call = captainCall(args.squad, args.nowMs);
  const callLine =
    call === "play"
      ? "Your captain asks the squad to play today."
      : call === "sit_out"
        ? "Your captain asks the squad to skip today."
        : "Captain's call not read yet today: open your Squad page once.";

  const past = steps.filter((s) => s !== step && s.totalScore > 0 && s.totalLineups >= s.minimumLineups);
  const target = step?.target ?? null;
  let todayP: number | null = null;
  let nextP: number | null = null;
  if (step && target !== null && past.length > 0 && args.myToday) {
    const usual = past.reduce((t, s) => t + s.totalScore, 0) / past.length;
    const teamCount = Math.max(step.totalLineups, past.reduce((t, s) => t + s.totalLineups, 0) / past.length);
    const todayProjected = args.myToday.projected;
    // Past stages say what is usual, so today counts as a usual day. Your own cards only hint at how
    // the next day compares, so that effect stays small.
    const limit = MODEL.playOrSkip.maxDayEffect;
    const at = (day: { projected: number; stdDev: number }) =>
      squadStageChance({
        target,
        usualTotal:
          usual * (todayProjected > 0 ? Math.max(1 - limit, Math.min(1 + limit, day.projected / todayProjected)) : 1),
        teamStdDev: day.stdDev,
        teamCount,
        countingTeams: step.minimumLineups,
      });
    todayP = at(args.myToday);
    nextP = args.myNext ? at(args.myNext) : null;
  }
  const perTeam = step ? Math.round(step.target / step.minimumLineups) : undefined;
  const base = { target, level, perTeam, todayPct: todayP === null ? null : pct(todayP), nextPct: nextP === null ? null : pct(nextP) };
  const nextLabel = args.nextLabel ?? "the next game day";
  const numbers =
    todayP === null
      ? null
      : `Rough chance to reach ${target}: ${pct(todayP)}% today${nextP === null ? "" : `, ${pct(nextP)}% ${nextLabel}`}. Based on ${past.length} past stage${past.length === 1 ? "" : "s"}.`;

  if (call === "sit_out") {
    return {
      ...base,
      tone: "sit_out",
      title: "Skip today: your captain asks",
      reasons: [
        callLine,
        ...(numbers ? [numbers] : []),
        ...(todayP !== null && todayP >= MODEL.playOrSkip.goodSquadChance
          ? ["The numbers look good today, so it may be worth asking your captain."]
          : ["It is a request, not a lock, but the squad plays as one: leave your team out."]),
      ],
    };
  }
  if (step?.state === "LIVE" || (args.dayStarted && !args.myToday)) {
    return { ...base, tone: "locked", title: "Game day is running", reasons: [callLine, "Teams with a started game cannot change anymore."] };
  }
  if (!args.myToday) {
    return { ...base, tone: "wait", title: "No Squad team today", reasons: [callLine, noTeamReason(args.gamesToday)] };
  }
  const myLine = step
    ? `Your best team: ${Math.round(args.myToday.projected)} points. The stage needs about ${perTeam} from each of the best ${step.minimumLineups}.`
    : `Your best team: ${Math.round(args.myToday.projected)} points.`;
  if (call === "play") {
    const better = todayP !== null && nextP !== null && level !== 1 && nextP > todayP + MODEL.playOrSkip.clearGap;
    return {
      ...base,
      tone: "play",
      title: "Set your Squad team",
      reasons: [callLine, ...(numbers ? [numbers] : []), better ? `${nextLabel} looks better, but once the squad plays, one more team can only help.` : myLine],
    };
  }
  if (todayP !== null && nextP !== null && level !== 1 && nextP > todayP + MODEL.playOrSkip.clearGap) {
    return {
      ...base,
      tone: "wait",
      title: `${nextLabel} looks better for the squad`,
      reasons: [callLine, ...(numbers ? [numbers] : []), "A failed stage sends the squad back to level 1. Ask your captain before you set a team."],
    };
  }
  return { ...base, tone: "ask", title: "Check your captain's call first", reasons: [callLine, ...(numbers ? [numbers] : []), myLine] };
}
