import type { CardRarity, LineupAgeFilter, LineupFormat, Rarity } from "./types";

/**
 * Single source for Sorare NBA competition rules (star caps, entry limits, team limits,
 * In-Season minimums, Arena entry cost, age rooms, fees).
 *
 * The background worker reads these live from Sorare's public API and calls `setLiveGameRules`;
 * everything else asks the getters below. `BUILTIN_GAME_RULES` is only the fallback until the
 * first live read. `npm run rules:check` compares the fallback with Sorare from the command line.
 */

export type CompetitionScope = "in_season" | "classic" | "arena";

export interface CompetitionRule {
  /** Stable board id without the Game Week, e.g. "limited_in_season_champion". */
  kind: string;
  displayName: string;
  rarity: Rarity;
  scope: CompetitionScope;
  /** Lineup format this board maps to; null = a competition type this build does not know yet. */
  format: LineupFormat | null;
  ageScope: LineupAgeFilter;
  /** Max total stars; null = uncapped. */
  starCap: number | null;
  maxPerTeam: number | null;
  minInSeason: number;
  /** Max lineups per manager; null = Sorare gives no limit (Arena Rooms). */
  entryLimit: number | null;
  /** Essence needed to enter (Arena Rooms), 0 when free. */
  entryCost: number;
  allowedRarities: Rarity[];
}

export interface GameRules {
  source: "live" | "builtin";
  /** Game Week the rules were read from. */
  fixtureSlug: string | null;
  checkedAt: number;
  boards: CompetitionRule[];
  /** Market sale fee in basis points (500 = 5%). */
  marketFeeBps: number;
  unsealPeriodDays: number;
  unsealsPerPeriod: number;
}

export type GameRuleField =
  | "starCap"
  | "maxPerTeam"
  | "minInSeason"
  | "entryLimit"
  | "entryCost"
  | "allowedRarities"
  | "marketFeeBps"
  | "unsealPeriodDays"
  | "unsealsPerPeriod";

export interface GameRuleChange {
  type: "changed" | "new" | "removed";
  /** Board kind, or "global" for fees and Vault settings. */
  kind: string;
  label: string;
  field?: GameRuleField;
  from?: string;
  to?: string;
}

const RARITIES_LONGEST_FIRST: Rarity[] = ["super_rare", "limited", "unique", "rare"];

const RARITY_NAME: Record<Rarity, string> = {
  limited: "Limited",
  rare: "Rare",
  super_rare: "Super Rare",
  unique: "Unique",
};

/** Values last confirmed against Sorare's API on this date (see docs/SORARE_FACTS.md). */
export const BUILTIN_RULES_CHECKED_ON = "2026-12-23";

function builtinBoards(): CompetitionRule[] {
  const out: CompetitionRule[] = [];
  const add = (
    rarity: Rarity,
    suffix: string,
    name: string,
    rest: Pick<CompetitionRule, "scope" | "format" | "starCap"> & Partial<CompetitionRule>,
  ) =>
    out.push({
      kind: `${rarity}_${suffix}`,
      displayName: name,
      rarity,
      ageScope: "all",
      maxPerTeam: 4,
      minInSeason: rest.scope === "in_season" ? 4 : 0,
      entryLimit: rest.scope === "arena" ? null : rest.scope === "in_season" ? 5 : 3,
      entryCost: 0,
      allowedRarities: rarity === "super_rare" ? ["super_rare", "unique"] : [rarity],
      ...rest,
    });
  for (const rarity of ["limited", "rare", "super_rare", "unique"] as const) {
    const n = RARITY_NAME[rarity];
    add(rarity, "champion", `${n} Champion`, { scope: "classic", format: "champion_16", starCap: 16 });
    if (rarity === "unique") continue;
    add(rarity, "contender", `${n} Contender`, { scope: "classic", format: "contender_11", starCap: 11 });
    add(rarity, "in_season_champion", `${n} Champion`, { scope: "in_season", format: "champion_16", starCap: 16 });
    add(rarity, "in_season_contender", `${n} Contender`, { scope: "in_season", format: "contender_11", starCap: 11 });
    add(rarity, "arena_75", "Contender", { scope: "arena", format: "arena_contender_12", starCap: 11, entryCost: 75 });
    add(rarity, "arena_140", "Champion", { scope: "arena", format: "arena_champion_15", starCap: 16, entryCost: 150 });
    add(rarity, "arena_uncapped", "Uncapped", { scope: "arena", format: "uncapped", starCap: null, entryCost: 200 });
    if (rarity === "super_rare") continue;
    add(rarity, "arena_140_under_twenty_one", "U23", {
      scope: "arena", format: "arena_champion_15", starCap: 11, entryCost: 150, ageScope: "u23",
    });
    add(rarity, "arena_140_veterans", "Veterans", {
      scope: "arena", format: "arena_champion_15", starCap: 11, entryCost: 150, ageScope: "veterans",
    });
  }
  return out;
}

export const BUILTIN_GAME_RULES: GameRules = {
  source: "builtin",
  fixtureSlug: null,
  checkedAt: Date.parse(`${BUILTIN_RULES_CHECKED_ON}T00:00:00Z`),
  boards: builtinBoards(),
  marketFeeBps: 500,
  unsealPeriodDays: 14,
  unsealsPerPeriod: 1,
};

let activeRules: GameRules = BUILTIN_GAME_RULES;

export function getGameRules(): GameRules {
  return activeRules;
}

/** Installs rules read live from Sorare. `null` goes back to the built-in fallback. */
export function setLiveGameRules(rules: GameRules | null | undefined): void {
  activeRules = rules && Array.isArray(rules.boards) && rules.boards.length > 0 ? rules : BUILTIN_GAME_RULES;
}

export interface RawRuleBoard {
  slug: string;
  displayName?: string | null;
  rarityType?: string | null;
  teamsCap?: number | null;
  isArena?: boolean | null;
  seasonality?: string | null;
  displayedTypedRules?: Array<{
    __typename?: string;
    averageType?: string | null;
    max?: number | null;
    boundaries?: { min?: number | null; max?: number | null } | null;
    age?: { min?: number | null; max?: number | null } | null;
    rarities?: string[] | null;
    entryItem?: { quantity?: number | null } | null;
  }> | null;
}

/** "nba-19-21-dec-2026-nba_limited_arena_75-df09ea25-..." -> "limited_arena_75" (Game Week and room id removed). */
export function boardKindFromSlug(slug: string): string {
  const tail = slug.toLowerCase().split("-nba_").pop() ?? slug.toLowerCase();
  return tail.replace(/^nba_/, "").replace(/[-~].*$/, "");
}

const inRange = (n: unknown, min: number, max: number): number | null =>
  typeof n === "number" && Number.isFinite(n) && n >= min && n <= max ? n : null;

/** Turns one live Sorare board into a rule; null when it is not a Pro rarity board. */
export function parseRuleBoard(raw: RawRuleBoard): CompetitionRule | null {
  const kind = boardKindFromSlug(raw.slug);
  const rarity = RARITIES_LONGEST_FIRST.find((r) => kind === r || kind.startsWith(`${r}_`));
  if (!rarity) return null;
  const rest = kind.slice(rarity.length + 1);
  const rules = raw.displayedTypedRules ?? [];
  const byType = (t: string) => rules.find((r) => r.__typename === t);

  const starCap = inRange(
    rules.find((r) => r.__typename === "So5AverageScoresRule" && r.averageType === "STARS")?.max,
    3,
    40,
  );
  const age = byType("So5AgeRule")?.age;
  const ageScope: LineupAgeFilter =
    age?.max || /under_twenty|u23/.test(rest) ? "u23" : age?.min || /veteran/.test(rest) ? "veterans" : "all";
  const scope: CompetitionScope =
    raw.isArena || rest.startsWith("arena")
      ? "arena"
      : raw.seasonality === "IN_SEASON" || rest.startsWith("in_season")
        ? "in_season"
        : "classic";

  const name = `${rest} ${raw.displayName ?? ""}`.toLowerCase();
  let format: LineupFormat | null = null;
  if (scope === "arena") {
    if (ageScope !== "all") format = "arena_champion_15";
    else if (/uncapped/.test(name)) format = "uncapped";
    else if (/champion/.test(name)) format = "arena_champion_15";
    else if (/contender/.test(name)) format = "arena_contender_12";
  } else if (/^(?:in_season_)?champion$/.test(rest)) format = "champion_16";
  else if (/^(?:in_season_)?contender$/.test(rest)) format = "contender_11";

  // A value Sorare stops sending (or renames) keeps the known one: a wrong "no cap" builds illegal lineups.
  const known = BUILTIN_GAME_RULES.boards.find((b) => b.kind === kind);
  const allowed = (byType("So5ScarcityRule")?.rarities ?? []).filter((r): r is Rarity =>
    (RARITIES_LONGEST_FIRST as string[]).includes(r),
  );
  return {
    kind,
    displayName: raw.displayName?.trim() || kind,
    rarity,
    scope,
    format,
    ageScope,
    starCap: starCap ?? known?.starCap ?? null,
    maxPerTeam: inRange(byType("So5SameActiveClubRule")?.boundaries?.max, 1, 5) ?? known?.maxPerTeam ?? null,
    minInSeason: inRange(byType("So5SeasonBonusRule")?.boundaries?.min, 0, 5) ?? 0,
    entryLimit: inRange(raw.teamsCap, 1, 50) ?? known?.entryLimit ?? null,
    entryCost: inRange(byType("So5EntryItemRule")?.entryItem?.quantity, 0, 100_000) ?? 0,
    allowedRarities: allowed.length > 0 ? allowed : [rarity],
  };
}

export interface CompetitionRuleQuery {
  format: LineupFormat;
  scope?: CompetitionScope;
  rarity?: CardRarity | "ALL";
  ageScope?: LineupAgeFilter;
}

/** Best matching rule: exact rarity first, then any rarity with the same format and scope. */
export function findCompetitionRule(query: CompetitionRuleQuery): CompetitionRule | null {
  const isArenaFormat =
    query.format === "arena_champion_15" || query.format === "arena_contender_12" || query.format === "uncapped";
  const scope = isArenaFormat ? "arena" : query.scope;
  const age = isArenaFormat ? (query.ageScope ?? "all") : "all";
  const search = (boards: CompetitionRule[]) => {
    const hits = boards.filter(
      (b) =>
        (age !== "all" ? b.scope === "arena" : b.format === query.format) &&
        b.ageScope === age &&
        (!scope || b.scope === scope),
    );
    return hits.find((b) => b.rarity === query.rarity) ?? hits[0] ?? null;
  };
  return search(activeRules.boards) ?? search(BUILTIN_GAME_RULES.boards);
}

/** Rule of one board by its stable id, e.g. "limited_arena_75". */
export function findCompetitionRuleByKind(kind: string): CompetitionRule | null {
  return (
    activeRules.boards.find((b) => b.kind === kind) ??
    BUILTIN_GAME_RULES.boards.find((b) => b.kind === kind) ??
    null
  );
}

/** Pro / Arena star cap for a format; null = uncapped or a format without a star cap. */
export function starCapFor(format: LineupFormat, ageScope: LineupAgeFilter = "all"): number | null {
  if (format === "daily_120_mvp") return null;
  return findCompetitionRule({ format, ageScope })?.starCap ?? null;
}

/** Max players from one NBA team in a lineup. */
export function maxPerTeamDefault(): number {
  return findCompetitionRule({ format: "champion_16" })?.maxPerTeam ?? 4;
}

/** Rarities a lobby accepts (Super Rare also takes Unique). */
export function allowedRaritiesFor(rarity: Rarity): Rarity[] {
  return findCompetitionRule({ format: "champion_16", rarity })?.allowedRarities ?? [rarity];
}

/** Share of a sale price you keep after Sorare's market fee, e.g. 0.95. */
export function netSaleFactor(): number {
  return 1 - activeRules.marketFeeBps / 10_000;
}

const FIELD_LABEL: Record<GameRuleField, string> = {
  starCap: "star cap",
  maxPerTeam: "max per team",
  minInSeason: "min In-Season cards",
  entryLimit: "entries",
  entryCost: "entry cost (Essence)",
  allowedRarities: "allowed rarities",
  marketFeeBps: "market fee",
  unsealPeriodDays: "unseal wait (days)",
  unsealsPerPeriod: "unseals per period",
};

function show(field: GameRuleField, value: unknown): string {
  if (Array.isArray(value)) return [...value].sort().map((r) => RARITY_NAME[r as Rarity] ?? String(r)).join(" + ");
  if (value === null || value === undefined) return field === "starCap" ? "uncapped" : "no limit";
  if (field === "marketFeeBps") return `${Number(value) / 100}%`;
  return String(value);
}

/** Readable board name, e.g. "Limited In-Season Champion" or "Rare Arena U23". */
export function describeRuleBoard(b: CompetitionRule): string {
  const scope = b.scope === "arena" ? "Arena" : b.scope === "in_season" ? "In-Season" : "Classic";
  const name = b.displayName.replace(new RegExp(`^${RARITY_NAME[b.rarity]}\\s+`, "i"), "");
  return `${RARITY_NAME[b.rarity]} ${scope} ${name}`;
}

/** What Sorare changed, added or removed between two rule sets. */
export function diffGameRules(prev: GameRules, next: GameRules): GameRuleChange[] {
  const changes: GameRuleChange[] = [];
  const prevByKind = new Map(prev.boards.map((b) => [b.kind, b]));
  const nextKinds = new Set(next.boards.map((b) => b.kind));
  const push = (kind: string, label: string, field: GameRuleField, a: unknown, b: unknown) => {
    const from = show(field, a);
    const to = show(field, b);
    if (from !== to) changes.push({ type: "changed", kind, label: `${label}: ${FIELD_LABEL[field]}`, field, from, to });
  };
  for (const b of next.boards) {
    const old = prevByKind.get(b.kind);
    if (!old) {
      changes.push({ type: "new", kind: b.kind, label: describeRuleBoard(b) });
      continue;
    }
    for (const f of ["starCap", "maxPerTeam", "minInSeason", "entryLimit", "entryCost", "allowedRarities"] as const) {
      push(b.kind, describeRuleBoard(b), f, old[f], b[f]);
    }
  }
  for (const b of prev.boards) {
    if (!nextKinds.has(b.kind)) changes.push({ type: "removed", kind: b.kind, label: describeRuleBoard(b) });
  }
  for (const f of ["marketFeeBps", "unsealPeriodDays", "unsealsPerPeriod"] as const) {
    push("global", "Sorare", f, prev[f], next[f]);
  }
  return changes;
}
