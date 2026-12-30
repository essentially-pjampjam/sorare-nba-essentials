import type { GalleryCard, InjuryReportEntry, PlayerSeasonStats, DailyPickerPool } from "../shared/types";
import { canonicalizeNbaTeamSlug, NBA_CANONICAL_TEAMS } from "../shared/constants";
import { dailySlateState } from "./dailySlateMath";
import { dailyProjection, rankDailyPickerCandidates, unprojectedAbsence } from "./commonSetMath";
import { evaluateCardForLineup, injuryFactor, normalCdf, normalizePlayerName, readL5 } from "./lineupOptimizerMath";
import { singleGameCv } from "./modelTuning";
import { buildTeamOutStarMap } from "./questOptimizerMath";

/** Preset mission ids (used until the live missions are scanned from Sorare). */
export type DailyMission =
  | "set_daily"
  | "pro_daily"
  | "sharpshooter"
  | "rebounds"
  | "playmaker"
  | "double_double";
export type PickStrategy = "best" | "safe" | "risk";
export type OwnershipFilter = "owned" | "not_owned" | "all";

export type PickerKind =
  | "score"
  | "stat"
  | "double_double"
  | "triple_double"
  | "fantasy_threshold"
  | "unsupported";

export type PickerStat =
  | "rebounds"
  | "points"
  | "assists"
  | "steals"
  | "blocks"
  | "three_pointers"
  | "stocks"
  | "pra"
  | "free_throws"
  | "field_goals";

/** One daily picker mission, preset or parsed from Sorare's live task (`DecisivePlayerPickerTask`). */
export interface PickerMissionSpec {
  id: string;
  title: string;
  rule: string;
  reward: string;
  picks: number;
  /** Only cards of this rarity can be picked (Sorare shows only your own cards of it). */
  rarity: GalleryCard["rarity"];
  kind: PickerKind;
  stat?: PickerStat;
  /** Stat or fantasy score target (e.g. 3 three-pointers, 5 rebounds, 35 fantasy pts). */
  target?: number;
  /** Highest star rating allowed (e.g. 1.5), when the mission has one. */
  maxStars?: number | null;
  /** Custom L10 overperformance margin (default 7 for standard Daily Picker). */
  overperformBy?: number | null;
  /** Teams of the games named in the mission ("in Nuggets @ Warriors"): only their players can be picked. */
  gameTeamSlugs?: string[];
  /** True when a DECISIVE picker's rule didn't match a known stat and fell back to score ranking. */
  unrecognizedTheme?: boolean;
  source: "preset" | "detected";
}

/** Kept for older imports: preset missions are full specs. */
export type DailyMissionInfo = PickerMissionSpec;

export const DAILY_MISSIONS: Record<DailyMission, PickerMissionSpec> = {
  set_daily: {
    id: "set_daily",
    title: "Set Daily Picker",
    rule: "Player beats his L10 by 7+ and scores 20+",
    reward: "Common Essence",
    picks: 1,
    rarity: "common",
    kind: "score",
    source: "preset",
  },
  pro_daily: {
    id: "pro_daily",
    title: "Pro Daily Picker",
    rule: "Player beats his L10 by 7+ and scores 20+",
    reward: "100 XP per hit",
    picks: 3,
    rarity: "limited",
    kind: "score",
    source: "preset",
  },
  sharpshooter: {
    id: "sharpshooter",
    title: "Sharpshooter Picker",
    rule: "Player makes 3+ three-pointers in today's games",
    reward: "1 Highest Rank Clue per hit, 10 if all 3 hit",
    picks: 3,
    rarity: "limited",
    kind: "stat",
    stat: "three_pointers",
    target: 3,
    source: "preset",
  },
  rebounds: {
    id: "rebounds",
    title: "Rebounds Picker",
    rule: "Player rated 1.5★ or less grabs 5+ rebounds",
    reward: "1 Division Clue per hit, 10 if all 3 hit",
    picks: 3,
    rarity: "limited",
    kind: "stat",
    stat: "rebounds",
    target: 5,
    maxStars: 1.5,
    source: "preset",
  },
  playmaker: {
    id: "playmaker",
    title: "Playmaker Picker",
    rule: "Player ranked DNP Plus (1.5★) or less records 4+ assists",
    reward: "25 Essence per hit, 250 if all hit",
    picks: 3,
    rarity: "limited",
    kind: "stat",
    stat: "assists",
    target: 4,
    maxStars: 1.5,
    source: "preset",
  },
  double_double: {
    id: "double_double",
    title: "Double Double Picker",
    rule: "Player records a double-double in today's games",
    reward: "$2 market credit per hit, $15 if all 3 hit",
    picks: 3,
    rarity: "limited",
    kind: "double_double",
    source: "preset",
  },
};

/** Raw fields of a live picker task as Sorare's page loads them. */
export interface RawPickerTask {
  title: string;
  description: string;
  mode: string;
  slug: string;
  picks: number;
  decisiveActions?: string[];
  statTarget?: number;
  overperformBy?: number;
}

const DEFAULT_STAT_TARGET: Record<PickerStat, number> = {
  three_pointers: 3,
  rebounds: 5,
  assists: 4,
  points: 20,
  steals: 2,
  blocks: 2,
  stocks: 3,
  pra: 30,
  free_throws: 5,
  field_goals: 8,
};

/** Maps Sorare's structured `DecisivePlayerPickerTask.decisiveActions` tokens into our stat/kind model. */
function detectFromDecisiveActions(
  actions: string[] | undefined,
): { kind: PickerKind; stat?: PickerStat } | null {
  if (!actions || actions.length === 0) return null;
  const joined = actions.map((a) => a.toLowerCase().trim()).join(" ");
  if (/triple.?double/.test(joined)) return { kind: "triple_double" };
  if (/double.?double/.test(joined)) return { kind: "double_double" };
  if (/(?:steal.*block|block.*steal|stocks?)/.test(joined)) return { kind: "stat", stat: "stocks" };
  if (/(?:three|3pt|3pm|made_3|3_point)/.test(joined)) return { kind: "stat", stat: "three_pointers" };
  if (/rebound/.test(joined)) return { kind: "stat", stat: "rebounds" };
  if (/assist/.test(joined)) return { kind: "stat", stat: "assists" };
  if (/steal/.test(joined)) return { kind: "stat", stat: "steals" };
  if (/block/.test(joined)) return { kind: "stat", stat: "blocks" };
  if (/free.?throw|ftm/.test(joined)) return { kind: "stat", stat: "free_throws" };
  if (/field.?goal|fgm/.test(joined)) return { kind: "stat", stat: "field_goals" };
  if (/point/.test(joined)) return { kind: "stat", stat: "points" };
  return null;
}

const STAT_WORDS: Array<[PickerStat, RegExp]> = [
  // Multi-stat combos first so they aren't swallowed by single-stat patterns.
  ["stocks", /(?:steals?\s*(?:and|\+|&)\s*blocks?|blocks?\s*(?:and|\+|&)\s*steals?|\bstocks?\b|\blockdown\b|defensive\s+plays?)/],
  ["pra", /(?:points?,?\s*rebounds?,?\s*(?:and|\+|&)\s*assists?|\bpra\b|p\+r\+a)/],
  // Three-pointers MUST precede generic "points" because "three-pointers" contains "point".
  ["three_pointers", /(?:three[- ]?pointers?|3[- ]?pointers?|\b3pm\b|\b3pt\b|\b3-pt\b|\bthrees\b|sharpshooter|from\s+deep|beyond\s+the\s+arc|made\s+3s?)/],
  ["free_throws", /(?:free[- ]?throws?|\bftm\b)/],
  ["field_goals", /(?:field[- ]?goals?|\bfgm\b)/],
  ["rebounds", /(?:rebounds?|\bboards?\b|glass\s*cleaner)/],
  ["assists", /(?:assists?|\bdimes?\b|playmaker|dimer)/],
  ["steals", /(?:steals?|pickpocket|\bthief\b)/],
  ["blocks", /(?:blocks?|rim\s*protector|shot\s*blocker|\bswats?\b)/],
  ["points", /(?<!fantasy\s)(?<!sorare\s)\bpoints?\b(?!\s+per)/],
];

const NAMED_TIER_STARS: Array<[RegExp, number]> = [
  [/^dnp(?:\s+plus|\s*\+)$/, 1.5],
  [/^dnp$/, 1],
  [/^reserve(?:\s+plus|\s*\+)$/, 1.5],
  [/^reserve$/, 1],
  [/^roster(?:\s+plus|\s*\+)$/, 2.5],
  [/^roster$/, 2],
  [/^impact(?:\s+plus|\s*\+)$/, 3.5],
  [/^impact$/, 3],
  [/^star(?:\s+plus|\s*\+)$/, 4.5],
  [/^star$/, 4],
  [/^goat$/, 5],
  [/^icon$/, 5],
];

function parseNamedTierMaxStars(text: string): number | null {
  const candidates = [
    ...Array.from(text.matchAll(/\b(?:ranked|rated)\s+([a-z]+(?:\s+plus|\s*\+)?)(?=\s|$|[.,;:])/g)).map((m) => m[1]),
    ...Array.from(text.matchAll(/\b([a-z]+(?:\s+plus|\s*\+)?)\s+(?:or\s+(?:less|below|lower)|max)\b/g)).map((m) => m[1]),
  ];
  for (const raw of candidates) {
    const clean = raw.replace(/\s+/g, " ").trim();
    const match = NAMED_TIER_STARS.find(([re]) => re.test(clean));
    if (match) return match[1];
  }
  return null;
}

/**
 * Distinguishes Pro vs Set DecisivePlayerPickerTask items when Sorare's SPA Apollo cache
 * holds tasks from both modes in the same tab.
 */
export function classifyPickerTaskMode(task: RawPickerTask): "pro" | "set" {
  const desc = task.description.trim();
  const slug = task.slug.toLowerCase();
  const title = task.title.toLowerCase();
  if (/^(classic|in-season):/i.test(desc)) return "pro";
  if (/\b(xp|limited|rare|super\s*rare|unique)\b/i.test(desc)) return "pro";
  if (
    /\b(classic|pro|limited|rare|playmaker|rebound|double|triple|sharpshooter|three|3pt|3pm|scorer|steal|block|stock|defender|lockdown|rim|glass|dimer|free.?throw)\b/.test(
      slug,
    )
  ) {
    return "pro";
  }
  if (
    /\b(playmaker|rebound|double[- ]double|triple[- ]double|sharpshooter|three[- ]pointer|scorer|defender|lockdown|rim\s*protector|pickpocket|thief|glass|dimer|stocks)\b/.test(
      title,
    )
  ) {
    return "pro";
  }
  if ((task.picks || 1) > 1) return "pro";
  return "set";
}

/** Filters and deduplicates cached picker tasks so Pro missions never leak into Set mode. */
export function filterPickerTasksForMode<T extends RawPickerTask>(tasks: T[], mode: "pro" | "set"): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const t of tasks) {
    if (classifyPickerTaskMode(t) !== mode) continue;
    const key = (t.slug || `${t.title}::${t.description}`).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

const TEAM_BY_NICKNAME = new Map(NBA_CANONICAL_TEAMS.map((t) => [t.name.toLowerCase().split(" ").at(-1) ?? "", t.slug]));
const NICKNAMES = Array.from(TEAM_BY_NICKNAME.keys()).join("|");
/** Two team names around "@", "at" or "vs". One name alone is not enough: "Heat Check" is no game. */
const GAME_RE = new RegExp(`\\b(${NICKNAMES})\\s*(?:@|at\\b|vs?\\b\\.?)\\s*(?:[a-z.]+\\s+){0,2}?(${NICKNAMES})\\b`, "g");

/** Team slugs of every game named in a mission; empty when it is open to all of today's games. */
export function missionGameTeams(text: string): string[] {
  const slugs = Array.from(text.toLowerCase().matchAll(GAME_RE)).flatMap((m) => [TEAM_BY_NICKNAME.get(m[1]), TEAM_BY_NICKNAME.get(m[2])]);
  return Array.from(new Set(slugs.filter((s): s is string => s !== undefined)));
}

/** The Clippers have two spellings: "la-clippers" at Sorare, "los-angeles-clippers" in our own team list. */
const isTeamOf = (teams: string[], slug: string) => teams.some((t) => canonicalizeNbaTeamSlug(t) === canonicalizeNbaTeamSlug(slug));

/** The games whose players fit a mission. */
export function missionGames<T extends { homeTeamSlug: string; awayTeamSlug: string }>(mission: PickerMissionSpec, games: T[]): T[] {
  const only = mission.gameTeamSlugs;
  return only ? games.filter((g) => isTeamOf(only, g.homeTeamSlug) && isTeamOf(only, g.awayTeamSlug)) : games;
}

/** Turns a live Sorare picker task into a mission spec (rule, reward, stat target, star cap). */
export function parsePickerMission(raw: RawPickerTask, rarity: GalleryCard["rarity"]): PickerMissionSpec {
  const desc = raw.description.replace(/^classic:\s*/i, "").trim();
  const text = `${raw.title} ${desc} ${raw.slug}`.toLowerCase();
  let kind: PickerKind = "stat";
  let stat: PickerStat | undefined;
  let target: number | undefined;

  const fromActions = detectFromDecisiveActions(raw.decisiveActions);
  if (fromActions) {
    kind = fromActions.kind;
    stat = fromActions.stat;
  } else if (/triple[- ]double/.test(text)) {
    kind = "triple_double";
  } else if (/double[- ]double/.test(text)) {
    kind = "double_double";
  } else if (/outperform|\bl10\b|overperformance/.test(text)) {
    kind = "score";
  } else if (/(?:fantasy|sorare)\s+points?/.test(text)) {
    const fNum =
      text.match(/(\d+)\s*\+?\s*(?:or more\s+)?(?:fantasy|sorare)\s+points?/) ??
      text.match(/at least\s+(\d+)\s*(?:fantasy|sorare)\s+points?/);
    if (fNum) {
      kind = "fantasy_threshold";
      target = Number(fNum[1]);
    } else {
      kind = "score";
    }
  } else {
    stat = STAT_WORDS.find(([, re]) => re.test(text))?.[0];
    if (!stat && raw.mode.toUpperCase() === "SCORE") {
      kind = "score";
    }
  }

  let unrecognizedTheme = false;
  if (kind === "stat") {
    const numMatch =
      text.match(
        /(\d+)\s*\+?\s*(?:or more\s+)?(?:three[- ]?pointers?|3[- ]?pointers?|3pm|3-?pt|threes|free[- ]?throws?|ftm|field[- ]?goals?|fgm|rebounds?|boards?|assists?|dimes?|steals?|blocks?|stocks?|pra|points?)/,
      ) ??
      text.match(/(?:at least|minimum of|makes?|scores?|grabs?|records?|gets?)\s+(\d+)\+?/);
    target =
      (numMatch ? Number(numMatch[1]) : undefined) ??
      (typeof raw.statTarget === "number" && raw.statTarget > 0 ? raw.statTarget : undefined) ??
      (stat ? DEFAULT_STAT_TARGET[stat] : undefined);
    if (!stat || !target) {
      kind = "score";
      unrecognizedTheme = true;
    }
  }

  const overperformMatch = text.match(/(?:outperforms?|beats?)\s+(?:his\s+)?l10\s+by\s+(\d+)/);
  const overperformBy =
    kind === "score"
      ? (typeof raw.overperformBy === "number" && raw.overperformBy > 0
          ? raw.overperformBy
          : overperformMatch
            ? Number(overperformMatch[1])
            : null)
      : null;

  const starMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:★|stars?)\s*(?:or less|or below|max)/) ?? text.match(/rated\s+(\d+(?:\.\d+)?)/);
  const gameTeamSlugs = missionGameTeams(`${raw.title} . ${desc}`);
  const maxStars = starMatch ? Number(starMatch[1]) : parseNamedTierMaxStars(text);
  const rewards = Array.from(desc.matchAll(/win (?:a total of )?([^.]+)/gi)).map((m) => m[1].trim());
  const rule = desc
    .split(/(?<=\.)\s+/)
    .filter((sentence) => !/^win a total/i.test(sentence))
    .join(" ")
    .replace(/\s+and win [^.]+/i, "")
    .trim()
    .replace(/\.$/, "");
  return {
    id: raw.slug || raw.title,
    title: raw.title,
    rule: rule || desc,
    reward: rewards.join(", ") || "See Sorare",
    picks: Math.max(1, raw.picks || 1),
    rarity,
    kind,
    stat,
    target,
    maxStars,
    ...(gameTeamSlugs.length > 0 ? { gameTeamSlugs } : {}),
    ...(overperformBy !== null ? { overperformBy } : {}),
    ...(unrecognizedTheme ? { unrecognizedTheme: true } : {}),
    source: "detected",
  };
}

export function resolveMission(mission: DailyMission | PickerMissionSpec): PickerMissionSpec {
  return typeof mission === "string" ? DAILY_MISSIONS[mission] : mission;
}

export const REBOUNDS_TARGET = 5;
export const REBOUNDS_MAX_STARS = 1.5;

export interface DailyPickIdea {
  card: GalleryCard;
  owned: boolean;
  /** Mission id (preset id or Sorare task slug). */
  mission: string;
  /** Projected fantasy score (score missions) or expected rebounds (rebounds). */
  expected: number;
  /** What the pick must reach, e.g. "28 pts" or "5 reb". */
  targetLabel: string;
  hitPct: number;
  /** Strategy score used for sorting (higher first). */
  strategyScore: number;
  upsideTags: string[];
  riskTags: string[];
  reason: string;
}

export interface DailyPickArgs {
  /** Preset id or a live mission spec (see `parsePickerMission`). */
  mission: DailyMission | PickerMissionSpec;
  strategy: PickStrategy;
  ownership: OwnershipFilter;
  /** Manager's cards (all rarities); filtered to the mission's rarity. */
  ownedCards: GalleryCard[];
  /** Roster players of slate teams (not owned stand-ins). */
  extraPlayers: GalleryCard[];
  injuriesByName: Record<string, InjuryReportEntry>;
  /** Teams in today's Daily Picker slate; empty = no slate known (all teams allowed). */
  slateTeamSlugs: string[];
  /** ESPN season averages by normalized player name. */
  statsByName: Record<string, PlayerSeasonStats>;
  limit?: number;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * P(X >= target) for a discrete NBA count stat with mean `mean` using an overdispersed
 * Poisson (Negative Binomial) CDF (dispersion r = 6 -> Var(X) = mean + mean^2 / 6).
 * Much more accurate than a Normal approximation for low-mean count stats (assists, rebounds, steals, blocks).
 */
export function probabilityStatAtLeast(mean: number, target: number): number {
  if (!(mean > 0) || !Number.isFinite(target)) return 0;
  const kTarget = Math.ceil(target);
  if (kTarget <= 0) return 99;
  const r = 6;
  const p = r / (r + mean);
  const q = 1 - p;
  let logP = r * Math.log(p);
  let cdfBelow = 0;
  for (let k = 0; k < kTarget; k += 1) {
    cdfBelow += Math.exp(logP);
    if (cdfBelow >= 1) return 0;
    logP += Math.log(k + r) - Math.log(k + 1) + Math.log(q);
  }
  const tail = Math.max(0, 1 - cdfBelow);
  return Math.max(0, Math.min(99, Math.round(tail * 100)));
}

function tagPlayer(
  card: GalleryCard,
  injury: InjuryReportEntry | undefined,
  usageTag: string | undefined,
  stats: PlayerSeasonStats | undefined,
): { upside: string[]; risk: string[] } {
  const upside: string[] = [];
  const risk: string[] = [];
  const l10 = card.l10 ?? 0;
  // No recent games is not a cold streak.
  const l5 = readL5(card.l5 ?? null, card.l10).l5 ?? l10;
  if (l5 - l10 >= 5) upside.push(`Hot: L5 ${l5.toFixed(0)} vs L10 ${l10.toFixed(0)}`);
  if (usageTag) upside.push(usageTag);
  if (stats && stats.avgMinutes >= 30) upside.push(`${stats.avgMinutes.toFixed(0)} min/game`);
  if (injury && (injury.status === "QUESTIONABLE" || injury.status === "DAY_TO_DAY")) {
    risk.push(`${injury.status === "QUESTIONABLE" ? "Questionable" : "Day-to-day"}`);
  }
  if (l10 - l5 >= 5) risk.push(`Cold: L5 ${l5.toFixed(0)} vs L10 ${l10.toFixed(0)}`);
  if (stats && stats.avgMinutes > 0 && stats.avgMinutes < 20) risk.push(`Low minutes (${stats.avgMinutes.toFixed(0)})`);
  if (stats && stats.gamesPlayed > 0 && stats.gamesPlayed < 5) risk.push(`Small sample (${stats.gamesPlayed} games)`);
  return { upside, risk };
}

function strategyScore(strategy: PickStrategy, hitPct: number, upside: string[], risk: string[]): number {
  switch (strategy) {
    case "safe":
      return hitPct - 12 * risk.length;
    case "risk":
      return hitPct + 15 * upside.length;
    default:
      return hitPct;
  }
}

/**
 * Daily pick ideas for one mission. Your own cards of the mission's rarity are the real options
 * (Sorare only offers those); not-owned players are listed for comparison. Strategies:
 * best = highest hit odds, safe = odds minus risk flags, risk = upside plays (hot form,
 * a star teammate OUT, big minutes) that can beat their usual numbers.
 */
const STAT_LABEL: Record<PickerStat, string> = {
  rebounds: "reb",
  points: "pts",
  assists: "ast",
  steals: "stl",
  blocks: "blk",
  three_pointers: "3PM",
  stocks: "stl+blk",
  pra: "PRA",
  free_throws: "FTM",
  field_goals: "FGM",
};

export function formatPickerRuleBadge(spec: PickerMissionSpec): string {
  if (spec.unrecognizedTheme || spec.kind === "unsupported") return "Custom rule";
  if (spec.kind === "score") {
    const delta = typeof spec.overperformBy === "number" && spec.overperformBy > 0 ? spec.overperformBy : 7;
    return `L10+${delta} & 20+`;
  }
  if (spec.kind === "double_double") return "Double-Double";
  if (spec.kind === "triple_double") return "Triple-Double";
  if (spec.kind === "fantasy_threshold" && spec.target) return `${spec.target}+ FPTS`;
  if (spec.kind === "stat" && spec.stat && spec.target) {
    return `${spec.target}+ ${STAT_LABEL[spec.stat].toUpperCase()}`;
  }
  return "Custom rule";
}

function statMean(stats: PlayerSeasonStats, stat: PickerStat): number {
  switch (stat) {
    case "rebounds":
      return stats.avgRebounds;
    case "points":
      return stats.avgPoints;
    case "assists":
      return stats.avgAssists ?? 0;
    case "steals":
      return stats.avgSteals ?? 0;
    case "blocks":
      return stats.avgBlocks ?? 0;
    case "three_pointers":
      return stats.avgThreePointersMade ?? 0;
    case "stocks":
      return (stats.avgSteals ?? 0) + (stats.avgBlocks ?? 0);
    case "pra":
      return stats.avgPoints + stats.avgRebounds + (stats.avgAssists ?? 0);
    case "free_throws":
      return stats.avgFreeThrowsMade ?? 0;
    case "field_goals":
      return stats.avgFieldGoalsMade ?? 0;
  }
}

function formatStatReason(stats: PlayerSeasonStats, stat: PickerStat, base: number, starCost: number): string {
  const minStr = `${stats.avgMinutes.toFixed(0)} min`;
  if (stat === "three_pointers") {
    const att = stats.avgThreePointersAttempted ?? 0;
    const pct = stats.threePointPct ?? 0;
    const extra = att > 0 ? ` (${att.toFixed(1)} 3PA${pct > 0 ? `, ${Math.round(pct)}%` : ""})` : "";
    return `${base.toFixed(1)} 3PM/g${extra} • ${minStr}, ${starCost}★`;
  }
  if (stat === "stocks") {
    return `${(stats.avgSteals ?? 0).toFixed(1)} stl + ${(stats.avgBlocks ?? 0).toFixed(1)} blk = ${base.toFixed(1)}/g • ${minStr}, ${starCost}★`;
  }
  if (stat === "pra") {
    return `${stats.avgPoints.toFixed(1)} pts / ${stats.avgRebounds.toFixed(1)} reb / ${(stats.avgAssists ?? 0).toFixed(1)} ast • ${minStr}, ${starCost}★`;
  }
  if (stat === "free_throws" && (stats.freeThrowPct ?? 0) > 0) {
    return `${base.toFixed(1)} FTM/g (${Math.round(stats.freeThrowPct!)}%) • ${minStr}, ${starCost}★`;
  }
  if (stat === "field_goals" && (stats.fieldGoalPct ?? 0) > 0) {
    return `${base.toFixed(1)} FGM/g (${Math.round(stats.fieldGoalPct!)}%) • ${minStr}, ${starCost}★`;
  }
  return `${base.toFixed(1)} ${STAT_LABEL[stat]}/game in ${minStr}, ${starCost}★`;
}

/**
 * P(double-double) or P(triple-double) in %: the season rate (ESPN counts) blended with a model
 * from points / rebounds / assists averages (each >= 10, treated as independent). The season rate
 * gets more weight as games played grow.
 */
export function probabilityMultiDouble(stats: PlayerSeasonStats, kind: "double_double" | "triple_double", meanBoost = 1): number {
  const p = [stats.avgPoints, stats.avgRebounds, stats.avgAssists ?? 0].map((m) => probabilityStatAtLeast(m * meanBoost, 10) / 100);
  const [a, b, c] = p;
  const model =
    kind === "triple_double"
      ? a * b * c
      : a * b * (1 - c) + a * (1 - b) * c + (1 - a) * b * c + a * b * c;
  const gp = stats.gamesPlayed;
  const count = kind === "triple_double" ? (stats.tripleDoubles ?? 0) : (stats.doubleDoubles ?? 0);
  const seasonRate = gp > 0 ? count / gp : 0;
  const w = gp > 0 ? Math.min(1, gp / 20) * 0.7 : 0;
  return Math.max(0, Math.min(99, Math.round((w * seasonRate + (1 - w) * model) * 100)));
}

/** Block, rebound, double-double... pickers are ranked from season stats; the score pickers are not. */
export function missionNeedsStats(mission: PickerMissionSpec): boolean {
  return mission.kind === "stat" || mission.kind === "double_double" || mission.kind === "triple_double";
}

export type DailyPicksState = "loading" | "loading_rosters" | "failed" | "stats_failed" | "no_games" | "ready";

/** Tells "nothing fits" apart from "not loaded yet", "could not be loaded" and "no games left". */
export function dailyPicksState(args: {
  mission: PickerMissionSpec;
  ownership: OwnershipFilter;
  pool: DailyPickerPool | null;
  poolLoading: boolean;
  poolFailed: boolean;
  ideaCount: number;
}): DailyPicksState {
  const { pool } = args;
  const slate = dailySlateState(pool, args.poolLoading, args.poolFailed);
  if (!pool || slate === "loading" || slate === "failed" || slate === "no_games") {
    return slate === "no_games" || slate === "failed" ? slate : "loading";
  }
  if (missionNeedsStats(args.mission) && Object.keys(pool.statsByName ?? {}).length === 0) {
    return args.poolLoading && !pool.rosterPending ? "loading" : "stats_failed";
  }
  if (args.ownership !== "owned" && pool.rosterPending && args.ideaCount === 0) return "loading_rosters";
  return "ready";
}

export function buildDailyPickIdeas(args: DailyPickArgs): DailyPickIdea[] {
  const info = resolveMission(args.mission);
  const limit = args.limit ?? 8;
  const owned = args.ownedCards.filter((c) => c.rarity === info.rarity && !c.sealed);
  const only = info.gameTeamSlugs;
  const slateTeams = only ? args.slateTeamSlugs.filter((t) => isTeamOf(only, t)) : args.slateTeamSlugs;
  // The mission's own game has started or is on another day.
  if (only && slateTeams.length === 0) return [];
  const slate = slateTeams.length > 0 ? new Set(slateTeams) : null;
  const inSlate = (c: GalleryCard) => !slate || (c.teamSlug !== null && slate.has(c.teamSlug));
  const usageByTeam = buildTeamOutStarMap([...args.ownedCards, ...args.extraPlayers], args.injuriesByName);

  const ideas: DailyPickIdea[] = [];
  if (info.kind === "stat" || info.kind === "double_double" || info.kind === "triple_double") {
    const seen = new Set<string>();
    for (const card of [...owned, ...args.extraPlayers]) {
      if (seen.has(card.playerSlug) || !inSlate(card)) continue;
      seen.add(card.playerSlug);
      if (info.maxStars != null && card.starCost > info.maxStars) continue;
      const key = normalizePlayerName(card.playerName);
      const injury = args.injuriesByName[key];
      if (injury && (injury.status === "OUT" || injury.status === "DOUBTFUL")) continue;
      const stats = args.statsByName[key];
      if (!stats || !(stats.gamesPlayed > 0)) continue;
      const usageTag = card.teamSlug ? usageByTeam[card.teamSlug] : undefined;
      const boost = (usageTag ? 1.08 : 1) * (injury && injury.status !== "ACTIVE" ? 0.85 : 1);
      let hitPct: number;
      let expected: number;
      let targetLabel: string;
      let reason: string;
      if (info.kind === "stat" && info.stat && info.target) {
        const base = statMean(stats, info.stat);
        if (!(base > 0)) continue;
        expected = round1(base * boost);
        hitPct = probabilityStatAtLeast(base * boost, info.target);
        targetLabel = `${info.target} ${STAT_LABEL[info.stat]}`;
        reason = formatStatReason(stats, info.stat, base, card.starCost);
      } else {
        const multi = info.kind === "triple_double" ? "triple_double" : "double_double";
        hitPct = probabilityMultiDouble(stats, multi, boost);
        const count = multi === "triple_double" ? (stats.tripleDoubles ?? 0) : (stats.doubleDoubles ?? 0);
        expected = round1(stats.gamesPlayed > 0 ? (count / stats.gamesPlayed) * 100 : 0);
        targetLabel = multi === "triple_double" ? "triple-double" : "double-double";
        reason = `${count} ${multi === "triple_double" ? "TD" : "DD"} in ${stats.gamesPlayed} games • ${stats.avgPoints.toFixed(0)} pts / ${stats.avgRebounds.toFixed(1)} reb / ${(stats.avgAssists ?? 0).toFixed(1)} ast`;
        if (hitPct < 3) continue;
      }
      const { upside, risk } = tagPlayer(card, injury, usageTag, stats);
      if (info.maxStars != null && card.starSource !== "live") risk.push("Stars estimated");
      ideas.push({
        card,
        owned: !card.slug.startsWith("roster:"),
        mission: info.id,
        expected,
        targetLabel,
        hitPct,
        strategyScore: strategyScore(args.strategy, hitPct, upside, risk),
        upsideTags: upside,
        riskTags: risk,
        reason,
      });
    }
  } else if (info.kind === "fantasy_threshold" || info.kind === "unsupported" || info.unrecognizedTheme) {
    const seen = new Set<string>();
    const absence = unprojectedAbsence([...args.ownedCards, ...args.extraPlayers], args.injuriesByName);
    const gamesMap = slate ? Object.fromEntries(Array.from(slate).map((t) => [t, 1])) : {};
    for (const card of [...owned, ...args.extraPlayers]) {
      if (seen.has(card.playerSlug) || !inSlate(card)) continue;
      seen.add(card.playerSlug);
      if (info.maxStars != null && card.starCost > info.maxStars) continue;
      const key = normalizePlayerName(card.playerName);
      const injury = args.injuriesByName[key];
      if (injury && (injury.status === "OUT" || injury.status === "DOUBTFUL")) continue;
      const ev = evaluateCardForLineup(card, "blended_smart", new Map(), args.injuriesByName, gamesMap, undefined, {
        singleGameScoring: true,
      });
      if (ev.injuryAdjustedBase <= 0) continue;
      const daily = slate ? dailyProjection(card, absence) : null;
      const expected = round1(daily ?? ev.baseProjection);
      if (expected <= 0) continue;
      const target = info.kind === "fantasy_threshold" && info.target ? info.target : 30;
      const sigma = expected * singleGameCv(expected);
      const z = (expected - target) / sigma;
      const hitPct = Math.round(Math.max(1, Math.min(95, (1 - normalCdf(-z)) * 100 * injuryFactor(ev.injuryStatus))));
      const usageTag = card.teamSlug ? usageByTeam[card.teamSlug] : undefined;
      const { upside, risk } = tagPlayer(card, injury, usageTag, args.statsByName[key]);
      ideas.push({
        card,
        owned: !card.slug.startsWith("roster:"),
        mission: info.id,
        expected,
        targetLabel: info.kind === "fantasy_threshold" ? `${target} fpts` : "custom rule",
        hitPct,
        strategyScore: strategyScore(args.strategy, hitPct, upside, risk),
        upsideTags: upside,
        riskTags: risk,
        reason:
          info.kind === "fantasy_threshold"
            ? `Projected ${expected.toFixed(1)} fantasy pts vs ${target}+ bar`
            : `Custom picker theme: ranked by projected daily score (${expected.toFixed(1)})`,
      });
    }
  } else {
    const scoreOwned =
      info.maxStars != null ? owned.filter((c) => c.starCost <= info.maxStars!) : owned;
    const scoreExtra =
      info.maxStars != null
        ? args.extraPlayers.filter((c) => c.starCost <= info.maxStars!)
        : args.extraPlayers;
    const ranked = rankDailyPickerCandidates(
      scoreOwned,
      args.injuriesByName,
      {},
      200,
      {
        ...(slate ? { allowedTeamSlugs: Array.from(slate) } : {}),
        extraPlayers: scoreExtra,
        overperformBy: info.overperformBy ?? undefined,
      },
    );
    for (const c of ranked) {
      const key = normalizePlayerName(c.card.playerName);
      const usageTag = c.card.teamSlug ? usageByTeam[c.card.teamSlug] : undefined;
      const { upside, risk } = tagPlayer(c.card, args.injuriesByName[key], usageTag, args.statsByName[key]);
      ideas.push({
        card: c.card,
        owned: c.owned,
        mission: info.id,
        expected: c.projectedScore,
        targetLabel: `${c.targetScore} pts`,
        hitPct: c.hitChancePct,
        strategyScore: strategyScore(args.strategy, c.hitChancePct, upside, risk),
        upsideTags: upside,
        riskTags: risk,
        reason: c.rationale,
      });
    }
  }

  return ideas
    .filter((i) => (args.ownership === "all" ? true : args.ownership === "owned" ? i.owned : !i.owned))
    .filter((i) => args.strategy !== "risk" || i.upsideTags.length > 0)
    .sort((a, b) => b.strategyScore - a.strategyScore || b.hitPct - a.hitPct)
    .slice(0, limit);
}
