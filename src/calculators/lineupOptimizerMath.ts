import { LINEUP_FORMAT_TARGETS, nbaTeamName } from "../shared/constants";
import { allowedRaritiesFor, findCompetitionRule, maxPerTeamDefault, starCapFor } from "../shared/gameRules";
import { withCutoffUncertainty } from "./cutoffForecastMath";
import { MODEL, peakSpreadFactor, singleGameCv } from "./modelTuning";
import { isBargainInactiveOrOut } from "./bargainHunterMath";
import { estimateSealingPoints } from "./sealingPoints";
import {
  MIN_VIABLE_CASH_PCT,
  buildContestThresholds,
  estimateTierRewardEv,
  evaluateContestEv,
  lineupStdDev,
  probabilityAtLeast,
} from "./entryEvMath";
import { computePerGamePeakMultiplier, computePeakOrderStatistic, gameDayOf, type GameDayChoice } from "./vegasMath";
import type {
  BargainListing,
  NbaPosition,
  CardRarity,
  CurrentLineupEntry,
  GalleryCard,
  InjuryReportEntry,
  InjuryStatus,
  LeaderboardBenchmark,
  LineupAgeFilter,
  LineupFormat,
  ProjectionSource,
  Rarity,
  TeamSlateSchedule,
} from "../shared/types";

/**
 * Returns the Pro / Arena maximum total ★ star cap for capped formats, or null if uncapped / L10-capped.
 *
 * Read live from Sorare (shared/gameRules.ts). The ids `arena_champion_15` / `arena_contender_12`
 * are only stable names; the number in them is not the cap. U23 and Veterans Arena Rooms have
 * their own cap, so pass the age filter when one is active.
 */
export function getFormatStarCap(format: LineupFormat, ageFilter: LineupAgeFilter = "all"): number | null {
  return starCapFor(format, ageFilter);
}

/**
 * Age on February 1 of the running season, the day Sorare counts for U23 and Veterans rooms.
 * Read from the birth date at the end of the player slug; null when the slug has none.
 */
function ageOnCutoffDay(playerSlug: string | undefined, now: Date): number | null {
  const m = playerSlug?.match(/-((?:19|20)\d{2})(\d{2})(\d{2})$/);
  if (!m) return null;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const cutoffYear = now.getUTCMonth() >= 7 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
  return cutoffYear - Number(m[1]) - (month === 1 || (month === 2 && day === 1) ? 0 : 1);
}

export function matchesAgeFilter(
  playerAge: number | null | undefined,
  ageFilter: LineupAgeFilter = "all",
  playerSlug?: string,
  now: Date = new Date(),
): boolean {
  if (ageFilter === "all") return true;
  const age = ageOnCutoffDay(playerSlug, now) ?? playerAge;
  if (typeof age !== "number" || !Number.isFinite(age)) return false;
  if (ageFilter === "u23") return age <= 23;
  if (ageFilter === "veterans") return age >= 30;
  return true;
}

export interface EvaluatedLineupCard {
  card: GalleryCard;
  baseProjection: number;
  injuryAdjustedBase: number;
  effectiveScore: number;
  injury: InjuryReportEntry | null;
  injuryStatus: InjuryStatus;
  gamesInSlate: number;
  /** True when RotoWire / Sorare explicitly projects 0 pts despite scheduled games (DNP / out of rotation). */
  explicitZeroProjection?: boolean;
  /** True when Sorare/RW projects 0 despite active recent L5 and no OUT injury (e.g. injury return / late rotation update). */
  staleZeroProjActiveForm?: boolean;
  /** Skewed (log-normal) score distribution for this slate; all 0 when the player can't score. */
  p10Floor: number;
  p50Median: number;
  p90Ceiling: number;
  /** Coefficient of variation used for the distribution. */
  cv: number;
  /** Spread of one game, before the best-game effect (for simulations). */
  singleGameCv?: number;
  /** Points over a freely available replacement-level card (REPLACEMENT_LEVEL_PTS). */
  vorp: number;
  /** Points over what the card's star cost typically scores (value per star). */
  starSurplus: number;
  riskTags: string[];
  upsideTags: string[];
  /** Multipliers applied on top of the base projection. */
  boostSummary: {
    powerMultiplier: number;
    slateMultiplier: number;
    vegasMultiplier: number;
    restMultiplier: number;
  };
  allSources: {
    sorareProjected: number | null;
    l10: number | null;
    l5: number | null;
    custom: number | null;
    blended: number;
  };
}

export interface LineupSlotPick {
  slotLabel: "MVP" | "G" | "F" | "C" | "FLEX";
  evaluated: EvaluatedLineupCard;
  isCaptainOrMvp: boolean;
  slotScore: number;
}

export interface SuggestedLineup {
  rank: number;
  format: LineupFormat;
  slots: LineupSlotPick[];
  totalScore: number;
  totalStars: number;
  capUsed: number;
  capLimit: number | null;
  inSeasonCount: number;
  hasInjuryRisk: boolean;
  /** Correlation-aware lineup score spread (see computeLineupVariance). */
  stdDev?: number;
  variance?: number;
  /** Estimated win probabilities (%) against target thresholds */
  odds: {
    essenceTarget: number;
    essencePct: number;
    tier1Target: number;
    tier1Pct: number;
    podiumTarget: number;
    podiumPct: number;
    paidLabel?: string;
    tierLabel?: string;
    estRank?: number;
    totalEntries?: number;
    topPercentilePct?: number;
    fieldPaidPct?: number;
    benchmarkFixture?: string;
  };
}

export type LineupBuildStrategy = "proj" | "floor" | "ceiling";

export type LineupRarityEligibilityMode = "lobby_rules" | "exclusive" | "all_pro";

export interface LobbyRarityRule {
  lobbyRarity: Rarity;
  allowedRarities: Rarity[];
  allowsCrossRarity: boolean;
  summaryLabel: string;
  shortBadge: string;
}

/**
 * Returns Sorare NBA's official competition rarity eligibility rule for a given Pro lobby.
 * Verified live on Sorare GraphQL: Super Rare lobbies allow mixing Super Rare and Unique
 * cards (`0-5` each), while Limited, Rare, and Unique lobbies are strict `5/5` exclusive.
 */
export function getSorareNbaLobbyRarityRule(lobbyRarity: Rarity): LobbyRarityRule {
  const name: Record<Rarity, [string, string]> = {
    limited: ["Limited", "Lim"],
    rare: ["Rare", "Rare"],
    super_rare: ["Super Rare", "SR"],
    unique: ["Unique", "Uniq"],
  };
  // Lobby rarity first, then the higher ones Sorare also accepts.
  const allowedRarities = [
    lobbyRarity,
    ...allowedRaritiesFor(lobbyRarity).filter((r) => r !== lobbyRarity),
  ];
  const [label, short] = name[lobbyRarity];
  const allowsCrossRarity = allowedRarities.length > 1;
  return {
    lobbyRarity,
    allowedRarities,
    allowsCrossRarity,
    summaryLabel: allowsCrossRarity
      ? `${label} lobby: ${allowedRarities.map((r) => name[r][0]).join(" + ")} allowed (0-5 each)`
      : `${label} lobby: 5/5 ${label} only`,
    shortBadge: allowsCrossRarity ? allowedRarities.map((r) => name[r][1]).join(" + ") : `5/5 ${short}`,
  };
}

/** Resolves eligible card rarities for Lineups builders from the lobby + eligibility mode. */
export function resolveEligibleLineupRarities(
  lobbyRarity: Rarity | "ALL",
  mode: LineupRarityEligibilityMode = "lobby_rules",
): Rarity[] | "ALL" {
  if (mode === "all_pro" || lobbyRarity === "ALL") {
    return "ALL";
  }
  if (mode === "exclusive") {
    return [lobbyRarity];
  }
  return getSorareNbaLobbyRarityRule(lobbyRarity).allowedRarities;
}

/** Checks whether a card/listing rarity satisfies `rarityFilter` and optional `allowedRarities`. */
export function isCardRarityEligible(
  cardRarity: CardRarity,
  rarityFilter: CardRarity | "ALL",
  allowedRarities?: readonly CardRarity[] | "ALL",
): boolean {
  if (allowedRarities === "ALL") {
    return rarityFilter === "common" ? cardRarity === "common" : cardRarity !== "common";
  }
  if (Array.isArray(allowedRarities) && allowedRarities.length > 0) {
    return allowedRarities.includes(cardRarity);
  }
  return rarityFilter === "ALL" || cardRarity === rarityFilter;
}

/** Sorare NBA competition rule: max players from the same NBA team in a 5-card lineup (live). */
export function defaultMaxPerTeam(): number {
  return maxPerTeamDefault();
}

function exceedsMaxPerTeam(
  cards: Array<{ teamSlug: string | null }>,
  maxPerTeam: number,
): boolean {
  if (maxPerTeam <= 0) return false;
  const counts = new Map<string, number>();
  for (const c of cards) {
    if (!c.teamSlug) continue;
    const next = (counts.get(c.teamSlug) ?? 0) + 1;
    if (next > maxPerTeam) return true;
    counts.set(c.teamSlug, next);
  }
  return false;
}

export interface AutoBuildOptions {
  /**
   * Ranking weight per team slug (default 1). Used by Set Solo "today first" to rank players who
   * play later below today's players; slot scores carry the weight, so callers divide it back out.
   */
  scoreWeightByTeam?: Record<string, number>;
  /** Optimization objective: expected mean ("proj"), safe p10 floor ("floor"), or high p90 ceiling ("ceiling"). */
  strategy?: LineupBuildStrategy;
  /** Max players allowed from a single NBA team (default 4; null or 0 disables). */
  maxPerTeam?: number | null;
  format: LineupFormat;
  rarityFilter: CardRarity | "ALL";
  /** Optional explicit set of eligible rarities (e.g. `["super_rare", "unique"]` for Super Rare lobby). */
  allowedRarities?: CardRarity[] | "ALL";
  projectionSource: ProjectionSource;
  customProjectionsRaw: string;
  injuriesByName: Record<string, InjuryReportEntry>;
  gamesPerTeam: Record<string, number>;
  excludeOut: boolean;
  excludeQuestionable: boolean;
  inSeasonOnly: boolean;
  minInSeasonCards: number;
  disjointAcrossLineups: boolean;
  ageFilter?: LineupAgeFilter;
  excludeSubmittedCards?: boolean;
  excludedCardSlugs?: string[];
  /** Cards manually locked (must-start) by the manager into generated lineups. */
  lockedCardSlugs?: string[];
  maxLineups: number;
  captainBonusPct?: number;
  benchmarks?: LeaderboardBenchmark[];
  benchmarkSeasonScope?: "in_season" | "classic" | "arena";
  /** Per-team slate schedule (games, B2B) for edit-focus notes. */
  scheduleByTeam?: Record<string, TeamSlateSchedule>;
  /** Optional season avg NBA minutes per normalized player name for role reliability & variance. */
  avgMinutesByName?: Record<string, number>;
  /** Optional teammate-OUT usage boost pct per NBA team slug (auto-derived if omitted). */
  usageBoostPctByTeam?: Record<string, number>;
  /** True for single-game modes (Set Solo / Set Squad) where only 1 game counts per card. */
  singleGameScoring?: boolean;
  /** Single-game modes: the US game day played (YYYY-MM-DD), for that game's rest and betting line. */
  gameDay?: GameDayChoice;
  /** First US game day Sorare's Game Week projection is about; earlier games are not in it. */
  projectionFromDay?: string | null;
  /** Teams whose missing star Sorare still projects: its numbers do not know he is out. */
  absenceNotProjected?: Record<string, true>;
  /** Live Instant Buy / auction listings for buy-target notes. */
  marketListings?: BargainListing[];
  targets?: {
    essenceTarget: number;
    tier1Target: number;
    podiumTarget: number;
  };
}

export function normalizePlayerName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Maps L10 average score to Sorare NBA Star cost (1.0 - 5.0 in 0.5 increments), for players whose
 * live tier is not known. All 216 craft-pool players with a known tier fit these limits (2026-12-24).
 */
export function computeStarCost(l10: number | null): number {
  const val = l10 ?? 0;
  if (val >= 50) return 5.0;
  if (val >= 45) return 4.5;
  if (val >= 40) return 4.0;
  if (val >= 35) return 3.5;
  if (val >= 30) return 3.0;
  if (val >= 25) return 2.5;
  if (val >= 20) return 2.0;
  if (val >= 15) return 1.5;
  return 1.0;
}

export interface StarTierShiftInfo {
  currentStars: number;
  projectedStars: number;
  direction: "value_lock" | "cap_drop" | "stable";
  label: string | null;
}

/**
 * True when the player hasn't played an NBA game this season (ESPN season stats). His L10 / L5 can
 * be last season's, so he is never projected, suggested or tagged as in form.
 */
export function isInactiveThisSeason(card: Pick<GalleryCard, "seasonGamesPlayed">): boolean {
  return card.seasonGamesPlayed === 0;
}

/**
 * Marks each card with its games played this season. Only applied when the season stats look
 * complete (200+ players), so an ESPN outage or the first days of a season never bench everyone.
 */
export function annotateSeasonActivity<T extends GalleryCard>(
  cards: T[],
  gamesByName: Record<string, { gamesPlayed: number; avgMinutes?: number | null }>,
): T[] {
  if (Object.keys(gamesByName).length < 200) return cards;
  return cards.map((c) => {
    const entry = gamesByName[normalizePlayerName(c.playerName)];
    return {
      ...c,
      seasonGamesPlayed: entry?.gamesPlayed ?? 0,
      ...(typeof entry?.avgMinutes === "number" && Number.isFinite(entry.avgMinutes)
        ? { avgMinutes: entry.avgMinutes }
        : {}),
    };
  });
}

/**
 * L5 as a real average. Sorare sends 0 when a player missed his last 5 team games: that means
 * "no recent games", not "scored 0 points".
 */
export function readL5(l5: number | null, l10: number | null): { l5: number | null; noRecentGames?: true } {
  return l5 === 0 && (l10 ?? 0) > 0 ? { l5: null, noRecentGames: true } : { l5 };
}

function hasNoRecentGames(card: Pick<GalleryCard, "l5" | "l10" | "noRecentGames">): boolean {
  return card.noRecentGames === true || readL5(card.l5, card.l10).noRecentGames === true;
}

/** L5 far away from L10 is often one or two games, so it says little about the next one. */
function isUnsteadyL5(l5: number | null, l10: number | null): boolean {
  return l5 !== null && l10 !== null && l10 > 0 && Math.abs(l5 - l10) > MODEL.unsteadyL5.gap * l10;
}

/**
 * Computes conservative teammate-OUT usage redistribution boost (0.05 for 1 OUT star, 0.08 for 2+)
 * per NBA team slug so healthy starters playing increased role get sharper projections.
 * Only for a fresh absence: after 5 missed games the teammates' recent scores already include it.
 */
export function computeTeamOutUsageBoostMap(
  cards: GalleryCard[],
  injuriesByName: Record<string, InjuryReportEntry>,
): Record<string, number> {
  const outStarsByTeam = new Map<string, Set<string>>();
  for (const c of cards) {
    if (!c.teamSlug) continue;
    const norm = normalizePlayerName(c.playerName);
    const inj = injuriesByName[norm];
    if (inj?.status !== "OUT" && inj?.status !== "DOUBTFUL") continue;
    const isHighUsage =
      c.starCost >= 3.5 || (c.l10 ?? 0) >= 32 || (c.avgMinutes ?? 0) >= 30;
    if (!isHighUsage || hasNoRecentGames(c)) continue;
    let set = outStarsByTeam.get(c.teamSlug);
    if (!set) {
      set = new Set<string>();
      outStarsByTeam.set(c.teamSlug, set);
    }
    set.add(c.playerSlug);
  }
  const out: Record<string, number> = {};
  for (const [team, players] of outStarsByTeam) {
    out[team] = players.size >= 2 ? MODEL.starOutUsageBoost.twoPlus : MODEL.starOutUsageBoost.one;
  }
  return out;
}

/**
 * Estimates whether the star rating may move soon, from L10 mixed with L5. Stays quiet when L5 is
 * missing or far from L10 (often one single game), and for injured players.
 */
export function evaluateStarTierShift(
  l10: number | null,
  l5: number | null,
  options: { starCost?: number; injured?: boolean } = {},
): StarTierShiftInfo {
  const currentStars = options.starCost ?? computeStarCost(l10);
  const recent = readL5(l5, l10).l5;
  if (l10 === null || recent === null || options.injured || isUnsteadyL5(recent, l10)) {
    return { currentStars, projectedStars: currentStars, direction: "stable", label: null };
  }
  const shift = computeStarCost(l10 * 0.65 + recent * 0.35) - computeStarCost(l10);
  const projectedStars = Math.max(1, Math.min(5, currentStars + shift));
  if (projectedStars > currentStars) {
    return { currentStars, projectedStars, direction: "value_lock", label: `May rise to ${projectedStars}★` };
  }
  if (projectedStars < currentStars) {
    return { currentStars, projectedStars, direction: "cap_drop", label: `May drop to ${projectedStars}★` };
  }
  return { currentStars, projectedStars, direction: "stable", label: null };
}

export function parseCustomProjections(rawText: string): Map<string, number> {
  const map = new Map<string, number>();
  if (!rawText.trim()) return map;

  const lines = rawText.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/[\t,;]+/).map((s) => s.trim());
    if (parts.length < 2) continue;
    const score = Number(parts[parts.length - 1]);
    const name = parts.slice(0, -1).join(" ");
    if (name && Number.isFinite(score) && score >= 0) {
      map.set(normalizePlayerName(name), score);
    }
  }
  return map;
}

export function injuryFactor(status: InjuryStatus): number {
  return MODEL.playChance[status] ?? 1;
}

/** Expected best game of `games` games compared with one game, for a player with this spread. */
export function bestGameMultiplier(games: number, cv: number): number {
  const k = Math.floor(games);
  if (k <= 1) return 1;
  return Math.min(MODEL.peakMultiplierCap, computePeakOrderStatistic(new Array<number>(k).fill(1), cv));
}

/** League-average implied team total (2025-26 NBA scoring environment, ~114-115 ppg). */
export const LEAGUE_AVG_TEAM_TOTAL = MODEL.vegas.leagueAvgTeamTotal;
/** Fantasy points move ~half as much as team points (usage share stays flat). */
const ITT_ELASTICITY = MODEL.vegas.elasticity;
/** Back-to-back: rest/minutes risk on the second night. */
const B2B_MULTIPLIER = MODEL.vegas.backToBack;
/** Heavy favourite / underdog: starters can sit the 4th quarter. */
const BLOWOUT_MULTIPLIER = MODEL.vegas.blowout;
export const BLOWOUT_SPREAD = MODEL.vegas.blowoutSpread;
/** Score of a freely available bench card (about a 1-1.5 star L10). */
export const REPLACEMENT_LEVEL_PTS = 12;
const Z90 = 1.2816;

interface SlateContext {
  vegasMultiplier: number;
  restMultiplier: number;
  backToBack: boolean;
  blowout: boolean;
  impliedTeamTotal: number | null;
}

function slateContextAdjustments(
  sched: Pick<TeamSlateSchedule, "impliedTeamTotal" | "spread" | "blowoutRisk" | "hasBackToBack"> | undefined,
): SlateContext {
  if (!sched) {
    return { vegasMultiplier: 1, restMultiplier: 1, backToBack: false, blowout: false, impliedTeamTotal: null };
  }
  const itt =
    typeof sched.impliedTeamTotal === "number" && Number.isFinite(sched.impliedTeamTotal)
      ? sched.impliedTeamTotal
      : null;
  const vegasRaw =
    itt !== null ? 1 + ((itt - LEAGUE_AVG_TEAM_TOTAL) / LEAGUE_AVG_TEAM_TOTAL) * ITT_ELASTICITY : 1;
  const vegasMultiplier = Math.min(1.1, Math.max(0.9, vegasRaw));
  const blowout =
    sched.blowoutRisk === true ||
    (typeof sched.spread === "number" && Math.abs(sched.spread) >= BLOWOUT_SPREAD);
  const backToBack = sched.hasBackToBack === true;
  const restMultiplier = (backToBack ? B2B_MULTIPLIER : 1) * (blowout ? BLOWOUT_MULTIPLIER : 1);
  return { vegasMultiplier, restMultiplier, backToBack, blowout, impliedTeamTotal: itt };
}

/** Typical L10 for a card at this star cost (mid-point of the extension's star tiers). */
export function expectedScoreForStars(starCost: number): number {
  const table: Array<[number, number]> = [
    [1.0, 8],
    [1.5, 13.5],
    [2.0, 18.5],
    [2.5, 23.5],
    [3.0, 29],
    [3.5, 35],
    [4.0, 41],
    [4.5, 47],
    [5.0, 52],
  ];
  let best = table[0];
  for (const row of table) if (Math.abs(row[0] - starCost) < Math.abs(best[0] - starCost)) best = row;
  return best[1];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Relative spread of a card: by its projection, plus risk extras, before the best-game effect. */
function computeSingleGameCv(args: {
  projected: number;
  staleZeroProjActiveForm?: boolean;
  injuryStatus: InjuryStatus;
  context: SlateContext;
}): number {
  const { projected, staleZeroProjActiveForm, injuryStatus, context } = args;
  const extra = MODEL.spreadExtra;
  let cv = singleGameCv(projected);
  if (staleZeroProjActiveForm) cv += extra.staleProjection;
  if (injuryStatus === "DAY_TO_DAY" || injuryStatus === "QUESTIONABLE") cv += extra.questionable;
  if (context.backToBack) cv += extra.backToBack;
  if (context.blowout) cv += extra.blowout;
  return Math.max(MODEL.spread.minCv, Math.min(MODEL.spread.maxCv, cv));
}

function buildCardAnalytics(args: {
  card: GalleryCard;
  effectiveScore: number;
  injuryStatus: InjuryStatus;
  gamesInSlate: number;
  noGame: boolean;
  staleZeroProjActiveForm?: boolean;
  context: SlateContext;
  sorareProjected: number | null;
  l5: number | null;
  l10: number | null;
  avgMinutes?: number | null;
  usageBoostPct?: number;
  minutesHaircutApplied?: boolean;
  dvpDeltaPct?: number;
  floorEdgeMult?: number;
  oneGameCv: number;
}): Pick<
  EvaluatedLineupCard,
  "p10Floor" | "p50Median" | "p90Ceiling" | "cv" | "singleGameCv" | "vorp" | "starSurplus" | "riskTags" | "upsideTags"
> {
  const {
    card,
    effectiveScore,
    injuryStatus,
    gamesInSlate,
    noGame,
    staleZeroProjActiveForm,
    context,
    sorareProjected,
    l5,
    l10,
    avgMinutes = null,
    usageBoostPct = 0,
    minutesHaircutApplied = false,
    dvpDeltaPct = 0,
    floorEdgeMult = 1,
    oneGameCv,
  } = args;
  const riskTags: string[] = [];
  const upsideTags: string[] = [];
  if (noGame) riskTags.push("0G: no game this slate");
  if (card.sorareClassicProjected === 0 && sorareProjected !== null && !noGame) {
    riskTags.push(
      staleZeroProjActiveForm ? "RW 0 · Active L5 (Verify mins)" : "RW Proj 0 (DNP)",
    );
  }
  if (injuryStatus === "OUT") riskTags.push("OUT (injury)");
  else if (injuryStatus !== "ACTIVE") {
    riskTags.push(`${injuryStatus.replace(/_/g, "-").toLowerCase()} (injury)`);
  }
  if (context.backToBack) riskTags.push("B2B: back-to-back rest risk");
  if (context.blowout) riskTags.push("Blowout risk (big spread)");
  if (context.impliedTeamTotal !== null && context.impliedTeamTotal < LEAGUE_AVG_TEAM_TOTAL - 6) {
    riskTags.push(`Low implied team total (${context.impliedTeamTotal.toFixed(1)})`);
  }
  if (minutesHaircutApplied && avgMinutes !== null) {
    riskTags.push(`Low MPG (${avgMinutes.toFixed(0)}m)`);
  }
  if (dvpDeltaPct <= -0.015 && !noGame) {
    riskTags.push(`Tough opponent ${(dvpDeltaPct * 100).toFixed(1)}%`);
  }
  if (gamesInSlate >= 2) upsideTags.push(`${gamesInSlate}G slate`);
  if (context.impliedTeamTotal !== null && context.impliedTeamTotal > LEAGUE_AVG_TEAM_TOTAL + 6) {
    upsideTags.push(`High implied team total (${context.impliedTeamTotal.toFixed(1)})`);
  }
  if (dvpDeltaPct >= 0.015 && !noGame) {
    upsideTags.push(`Easy opponent +${(dvpDeltaPct * 100).toFixed(1)}%`);
  }
  if (floorEdgeMult >= 1.004 && !noGame) {
    upsideTags.push("Floor Edge");
  }
  if (avgMinutes !== null && avgMinutes >= 32 && !noGame) {
    upsideTags.push(`Starter ${Math.round(avgMinutes)}m`);
  }
  if (usageBoostPct > 0 && !noGame) {
    upsideTags.push(`Usage +${Math.round(usageBoostPct * 100)}% (star OUT)`);
  }
  if (l5 !== null && l10 !== null && l10 > 0 && l5 >= l10 * 1.15) upsideTags.push("Hot form (L5 > L10)");

  const cv =
    Math.round(Math.max(MODEL.spread.minCv, oneGameCv * peakSpreadFactor(gamesInSlate)) * 100) / 100;

  let p10Floor = 0;
  let p50Median = 0;
  let p90Ceiling = 0;
  if (effectiveScore > 0) {
    // Log-normal with mean = effectiveScore: right-skewed like real box-score outcomes.
    const sigma = Math.sqrt(Math.log(1 + cv * cv));
    const median = effectiveScore / Math.sqrt(1 + cv * cv);
    p10Floor = round1(median * Math.exp(-Z90 * sigma));
    p50Median = round1(median);
    p90Ceiling = round1(median * Math.exp(Z90 * sigma));
  }
  return {
    p10Floor,
    p50Median,
    p90Ceiling,
    cv,
    singleGameCv: Math.round(oneGameCv * 100) / 100,
    vorp: round1(effectiveScore - REPLACEMENT_LEVEL_PTS),
    starSurplus: round1(effectiveScore - expectedScoreForStars(card.starCost)),
    riskTags,
    upsideTags,
  };
}


/** Lineup variance is at most this times the sum of card variances (4 same-game partners at most). */
const CEIL_MAX_VAR_FACTOR =
  1 + 4 * Math.max(0, MODEL.correlation.teammates, MODEL.correlation.opponents);
/** ... and at least this times it. Both limits keep the lineup search exact when MODEL changes. */
const FLOOR_MIN_VAR_FACTOR = Math.max(
  0,
  1 + 4 * Math.min(0, MODEL.correlation.teammates, MODEL.correlation.opponents),
);

/** Same-team score correlation (NBA teammates compete for fixed shots, usage, and rebounds). */
const TEAMMATE_RHO = MODEL.correlation.teammates;
/** Opponents in the same game: high-pace / OT shootouts lift both sides slightly. */
const SAME_GAME_RHO = MODEL.correlation.opponents;

function playsAgainst(
  a: TeamSlateSchedule | undefined,
  b: TeamSlateSchedule | undefined,
): boolean {
  if (!a || !b || !a.abbr || !b.abbr) return false;
  const tokens = (m: string) => m.toUpperCase().replace(/[^A-Z ]/g, " ").split(/\s+/);
  return (
    a.matchups.some((m) => tokens(m).includes(b.abbr.toUpperCase())) ||
    b.matchups.some((m) => tokens(m).includes(a.abbr.toUpperCase()))
  );
}

/**
 * Lineup score variance with per-player spread from each card's cv (floor 4 pts) plus
 * pairwise correlation for teammates and for opponents in the same game.
 */
export function computeLineupVariance(
  slots: Array<{ slotScore: number; evaluated: EvaluatedLineupCard }>,
  scheduleByTeam?: Record<string, TeamSlateSchedule>,
): number {
  const sigmas = slots.map((s) => Math.max(4, s.slotScore * (s.evaluated.cv || singleGameCv(s.slotScore))));
  let variance = 0;
  for (let i = 0; i < slots.length; i += 1) {
    variance += sigmas[i] * sigmas[i];
    for (let j = i + 1; j < slots.length; j += 1) {
      const ta = slots[i].evaluated.card.teamSlug;
      const tb = slots[j].evaluated.card.teamSlug;
      let rho = 0;
      if (ta && tb && ta === tb) rho = TEAMMATE_RHO;
      else if (ta && tb && playsAgainst(scheduleByTeam?.[ta], scheduleByTeam?.[tb])) rho = SAME_GAME_RHO;
      variance += 2 * rho * sigmas[i] * sigmas[j];
    }
  }
  return variance;
}

export function evaluateCardForLineup(
  card: GalleryCard,
  projectionSource: ProjectionSource,
  customMap: Map<string, number>,
  injuriesByName: Record<string, InjuryReportEntry>,
  gamesPerTeam: Record<string, number>,
  scheduleByTeam?: Record<string, TeamSlateSchedule>,
  extra?: {
    avgMinutesByName?: Record<string, number>;
    usageBoostPctByTeam?: Record<string, number>;
    singleGameScoring?: boolean;
    /** Single-game scoring: the US game day played (YYYY-MM-DD). Without it no schedule factor is used. */
    gameDay?: GameDayChoice;
    /** First US game day Sorare's Game Week projection is about. */
    projectionFromDay?: string | null;
    absenceNotProjected?: Record<string, true>;
  },
): EvaluatedLineupCard {
  const normName = normalizePlayerName(card.playerName);
  const injury = injuriesByName[normName] ?? null;
  const injuryStatus: InjuryStatus = injury?.status ?? "ACTIVE";
  const hasSchedule = Object.keys(gamesPerTeam).length > 0;
  // With a known schedule, a player without a team (free agent) has no game.
  const gamesInSlate = hasSchedule ? (card.teamSlug ? (gamesPerTeam[card.teamSlug] ?? 0) : 0) : 1;
  const effectiveGamesForPeak = extra?.singleGameScoring
    ? gamesInSlate > 0
      ? 1
      : 0
    : gamesInSlate;

  const rawClassic =
    typeof card.sorareClassicProjected === "number" && Number.isFinite(card.sorareClassicProjected)
      ? card.sorareClassicProjected
      : null;
  const rawDaily =
    typeof card.sorareDailyProjected === "number" && Number.isFinite(card.sorareDailyProjected)
      ? card.sorareDailyProjected
      : null;
  // Sorare's projection is for ONE game, also in 2-game weeks (checked on 226 players 2026-12-23,
  // docs/SORARE_FACTS.md); the best-game effect is added below.
  const sorareProj = (() => {
    if (extra?.singleGameScoring) {
      if (rawDaily !== null && rawDaily > 0) return rawDaily;
      if (rawClassic !== null && rawClassic > 0) return rawClassic;
      // The classic number can belong to another Game Week, so a 0 there says nothing about this day.
      return rawDaily;
    }
    if (rawClassic === 0 && rawDaily !== null && rawDaily > 0) return rawDaily;
    return rawClassic !== null ? rawClassic : rawDaily;
  })();
  const isExplicitZeroProj = sorareProj === 0 && (!hasSchedule || gamesInSlate > 0);
  const l10 = card.l10 ?? null;
  const l5 = readL5(card.l5 ?? null, l10).l5;
  const custom = customMap.get(normName) ?? null;

  const sched = card.teamSlug ? scheduleByTeam?.[card.teamSlug] : undefined;
  const playedDay = extra?.singleGameScoring ? gameDayOf(card.teamSlug, extra.gameDay) : null;
  const dayGame = playedDay ? sched?.gameContexts?.find((g) => g.date === playedDay) : undefined;
  // While one Game Week runs, Sorare already projects the next one: who is out tonight, the
  // opponent and the rest of tonight's game are not in that number (docs/SORARE_FACTS.md).
  const projectionMissesGame = Boolean(
    playedDay && extra?.projectionFromDay && playedDay < extra.projectionFromDay && !(rawDaily !== null && rawDaily > 0),
  );
  const perGameContexts = extra?.singleGameScoring ? (dayGame ? [dayGame] : []) : (sched?.gameContexts ?? []);
  const context = slateContextAdjustments(
    extra?.singleGameScoring ? dayGame && { ...dayGame, hasBackToBack: dayGame.isBackToBack } : sched,
  );
  const usePerGameOrderStats = hasSchedule && perGameContexts.length > 0;
  const oneGameProjection = sorareProj && sorareProj > 0 ? sorareProj : (l10 ?? l5 ?? 0);
  const oneGameCv = computeSingleGameCv({
    projected: oneGameProjection,
    staleZeroProjActiveForm:
      isExplicitZeroProj && injuryStatus !== "OUT" && l5 !== null && l5 > 0 && !(hasSchedule && gamesInSlate === 0),
    injuryStatus,
    context,
  });
  const baseCv = singleGameCv(oneGameProjection);
  const gamesPeakMult = hasSchedule ? bestGameMultiplier(effectiveGamesForPeak, baseCv) : 1;
  const peakMult = usePerGameOrderStats
    ? computePerGamePeakMultiplier(perGameContexts, {
        leagueAvgTotal: LEAGUE_AVG_TEAM_TOTAL,
        ittElasticity: ITT_ELASTICITY,
        b2bMultiplier: B2B_MULTIPLIER,
        blowoutMultiplier: BLOWOUT_MULTIPLIER,
        blowoutSpread: BLOWOUT_SPREAD,
        cv: baseCv,
      })
    : gamesPeakMult;
  // Sorare's projection already knows the matchups, so only the best-game effect is added to it.
  const sorarePeakProj =
    sorareProj !== null ? sorareProj * (projectionMissesGame ? peakMult : gamesPeakMult) : null;
  const avgAdjL10 = l10 !== null ? l10 * peakMult : null;
  const avgAdjL5 = l5 !== null ? l5 * peakMult : null;

  // Smart consensus blends Sorare projected + schedule-adjusted L5 + baseline L10.
  // Weight RotoWire projected minutes highest (0.55) as the strongest DFS signal.
  // When Sorare/RW projects 0: if ESPN shows OUT or L5=0, treat as hard 0.0 DNP. If ACTIVE with L5 > 0
  // (e.g. player just cleared to start while Sorare's cached RW projection is stale), apply a 35%-discounted
  // recent-form blend with an "RW 0 · Active L5" warning so Main lineups can still spot Cap-Saver returns.
  const isStaleZeroWithActiveForm =
    isExplicitZeroProj &&
    injuryStatus !== "OUT" &&
    typeof l5 === "number" &&
    Number.isFinite(l5) &&
    l5 > 0;
  const projWeight = sorareProj !== null ? MODEL.blend.sorare : 0;
  const unsteadyL5 = isUnsteadyL5(l5, l10);
  const l5Weight = avgAdjL5 === null ? 0 : unsteadyL5 ? MODEL.unsteadyL5.weight : MODEL.blend.l5;
  const l10Weight = avgAdjL10 !== null ? MODEL.blend.l10 : 0;

  const fallbackL5W = avgAdjL5 === null ? 0 : unsteadyL5 ? l5Weight : 0.65;
  const fallbackL10W = avgAdjL10 === null ? 0 : unsteadyL5 ? l10Weight : 0.35;
  const activeRecentW = fallbackL5W + fallbackL10W;
  const recentFormFallback =
    activeRecentW > 0
      ? ((avgAdjL5 ?? 0) * fallbackL5W + (avgAdjL10 ?? 0) * fallbackL10W) / activeRecentW
      : 0;

  const totalW = projWeight + l5Weight + l10Weight;
  const blended = isExplicitZeroProj
    ? isStaleZeroWithActiveForm
      ? recentFormFallback * 0.65
      : 0
    : totalW > 0
      ? ((sorarePeakProj ?? 0) * projWeight +
          (avgAdjL5 ?? 0) * l5Weight +
          (avgAdjL10 ?? 0) * l10Weight) /
        totalW
      : 0;

  let baseProjection = blended;
  switch (projectionSource) {
    case "sorare_projected":
      baseProjection = isExplicitZeroProj ? 0 : (sorarePeakProj ?? avgAdjL10 ?? avgAdjL5 ?? 0);
      break;
    case "sorare_l10":
      baseProjection = avgAdjL10 ?? sorarePeakProj ?? avgAdjL5 ?? 0;
      break;
    case "sorare_l5":
      baseProjection = avgAdjL5 ?? sorarePeakProj ?? avgAdjL10 ?? 0;
      break;
    case "custom_csv":
      baseProjection =
        custom !== null ? custom * peakMult : blended;
      break;
    case "pjampjam_ref":
    case "blended_smart":
    default:
      baseProjection = blended;
      break;
  }

  const isSmartModel = projectionSource === "pjampjam_ref" || projectionSource === "blended_smart";
  const mult =
    isSmartModel || projectionSource === "custom_csv"
      ? injuryFactor(injuryStatus)
      : injuryStatus === "OUT"
        ? 0
        : 1;

  // A player whose team has no game in the slate cannot score.
  const noGame = hasSchedule && gamesInSlate === 0;
  // No game this slate, or no NBA game at all this season (L10 is last season's): cannot score.
  const injuryAdjustedBase = noGame || isInactiveThisSeason(card) ? 0 : baseProjection * mult;
  // When per-game stats already folded Vegas/B2B into peakMult (L5 / L10 only), avoid double-counting.
  const appliedVegasMult = usePerGameOrderStats ? 1 : context.vegasMultiplier;
  const appliedRestMult = usePerGameOrderStats ? 1 : context.restMultiplier;

  const avgMinutes =
    typeof card.avgMinutes === "number" && Number.isFinite(card.avgMinutes)
      ? card.avgMinutes
      : (extra?.avgMinutesByName?.[normName] ?? null);
  let minutesMult = 1;
  let minutesHaircutApplied = false;
  let usageBoostPct = 0;
  let dvpDeltaPct = 0;
  let floorEdgeMult = 1;
  let pjampjamEdgeMult = 1;

  if (isSmartModel && injuryAdjustedBase > 0) {
    if (projectionSource === "pjampjam_ref") {
      if (avgMinutes !== null && avgMinutes >= 33) {
        minutesMult = 1.03;
      } else if (avgMinutes !== null && avgMinutes >= 28) {
        minutesMult = 1.015;
      } else if (
        avgMinutes !== null &&
        avgMinutes > 0 &&
        avgMinutes < 18 &&
        !(sorareProj !== null && l10 !== null && l10 > 0 && sorareProj >= l10 * 1.2)
      ) {
        minutesMult = 0.92;
        minutesHaircutApplied = true;
      }
    } else if (avgMinutes !== null && avgMinutes >= 32) {
      minutesMult = 1.02;
    } else if (
      avgMinutes !== null &&
      avgMinutes > 0 &&
      avgMinutes < 18 &&
      !(sorareProj !== null && l10 !== null && l10 > 0 && sorareProj >= l10 * 1.15)
    ) {
      minutesMult = 0.94;
      minutesHaircutApplied = true;
    }

    const teamBoost = card.teamSlug ? (extra?.usageBoostPctByTeam?.[card.teamSlug] ?? 0) : 0;
    const isRotationPlayer =
      (avgMinutes !== null && avgMinutes >= 22) ||
      card.starCost >= 2.0 ||
      (l10 !== null && l10 >= 22);
    if (
      teamBoost > 0 &&
      injuryStatus !== "OUT" &&
      injuryStatus !== "DOUBTFUL" &&
      isRotationPlayer
    ) {
      const absenceUnknown = Boolean(card.teamSlug && extra?.absenceNotProjected?.[card.teamSlug]);
      // Sorare's projection already knows who is out: only the L5 / L10 share gets the boost.
      const sorareShare = blended > 0 && !isExplicitZeroProj && !projectionMissesGame && !absenceUnknown ? ((sorarePeakProj ?? 0) * projWeight) / (blended * totalW) : 0;
      usageBoostPct = teamBoost * (1 - sorareShare);
    }

    if (projectionSource === "pjampjam_ref") {
      // 1. Positional DvP matchup adjustment from schedule.
      // When ESPN supplies a uniform opponent-strength proxy across G/F/C AND Vegas ITT is already active,
      // halve the step (±1.75%) to avoid double-counting opponent defense/pace.
      if (sched?.dvpByPos) {
        const isUniformProxy =
          sched.dvpByPos.G === sched.dvpByPos.F &&
          sched.dvpByPos.F === sched.dvpByPos.C;
        const hasVegasItt =
          context.impliedTeamTotal !== null ||
          Boolean(
            sched.gameContexts?.some(
              (g) => typeof g.impliedTeamTotal === "number" && Number.isFinite(g.impliedTeamTotal),
            ),
          );
        const dvpStep = isUniformProxy && hasVegasItt ? 0.0175 : 0.035;
        const posTags = card.positions
          .map((p) =>
            p === "basketball_guard" ? "G" : p === "basketball_forward" ? "F" : "C",
          ) as Array<"G" | "F" | "C">;
        const relevantTags = posTags.length > 0 ? posTags : (["F"] as const);
        let sumDvp = 0;
        let cntDvp = 0;
        for (const tag of relevantTags) {
          const rating = sched.dvpByPos[tag];
          if (!rating) continue;
          cntDvp += 1;
          if (rating === "EASY") sumDvp += dvpStep;
          else if (rating === "TOUGH") sumDvp -= dvpStep;
        }
        if (cntDvp > 0) dvpDeltaPct = sumDvp / cntDvp;
      }

      // 2. Smooth bounded recent momentum ramp (L5 vs L10, deadband ±5%, saturates at ±2.5%)
      let momentumDelta = 0;
      if (l10 !== null && l10 >= 12 && l5 !== null) {
        const ratio = l5 / l10;
        if (Math.abs(ratio - 1) > 0.05) {
          momentumDelta = Math.max(-0.025, Math.min(0.025, (ratio - 1) * 0.14));
        }
      }

      // 3. Safer-floor certainty-equivalent tilt (rewards steady 3G-4G starters slightly over volatile 1G/GTD,
      // with a gentler floor for non-ACTIVE cards already discounted by injuryFactor).
      // Compared with a normal single game of the same player, so cheap players are not punished twice.
      const extraCv = oneGameCv * peakSpreadFactor(effectiveGamesForPeak) - baseCv;
      const floorMin = injuryStatus === "ACTIVE" ? 0.96 : 0.975;
      floorEdgeMult = Math.max(floorMin, Math.min(1.02, 1 - 0.15 * extraCv));

      const rawCombined = (1 + dvpDeltaPct + momentumDelta) * floorEdgeMult;
      pjampjamEdgeMult = Math.max(0.90, Math.min(1.10, rawCombined));
    }
  }

  const effectiveScore =
    injuryAdjustedBase *
    card.powerMultiplier *
    appliedVegasMult *
    appliedRestMult *
    minutesMult *
    (1 + usageBoostPct) *
    pjampjamEdgeMult;
  const analytics = buildCardAnalytics({
    card,
    effectiveScore,
    injuryStatus,
    gamesInSlate: effectiveGamesForPeak,
    noGame,
    staleZeroProjActiveForm: isStaleZeroWithActiveForm && !noGame,
    context,
    sorareProjected: sorareProj,
    l5,
    l10,
    avgMinutes,
    usageBoostPct,
    minutesHaircutApplied,
    dvpDeltaPct,
    floorEdgeMult,
    oneGameCv,
  });

  return {
    card,
    baseProjection,
    injuryAdjustedBase,
    effectiveScore,
    injury,
    injuryStatus,
    gamesInSlate,
    ...(isExplicitZeroProj ? { explicitZeroProjection: true } : {}),
    ...(isStaleZeroWithActiveForm && !noGame ? { staleZeroProjActiveForm: true } : {}),
    ...analytics,
    boostSummary: {
      powerMultiplier: card.powerMultiplier,
      slateMultiplier: peakMult,
      vegasMultiplier: appliedVegasMult,
      restMultiplier: appliedRestMult,
    },
    allSources: {
      sorareProjected: sorareProj,
      l10,
      l5,
      custom,
      blended,
    },
  };
}

/** Standard normal CDF approximation (Abramowitz & Stegun) */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.39894228 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - p : p;
}

function estimateWinProbability(
  meanScore: number,
  stdDev: number,
  targetScore: number,
): number {
  if (stdDev <= 0) return meanScore >= targetScore ? 100 : 0;
  const z = (meanScore - targetScore) / stdDev;
  return Math.max(0, Math.min(99.9, (1 - normalCdf(-z)) * 100));
}

export function findBenchmarkForFormat(
  benchmarks: LeaderboardBenchmark[] | undefined,
  format: LineupFormat,
  preferredScope?: "in_season" | "classic" | "arena",
  ageFilter: LineupAgeFilter = "all",
): LeaderboardBenchmark | null {
  if (!benchmarks || benchmarks.length === 0) return null;
  const matchingFormat = benchmarks.filter((b) => b.format === format);
  if (matchingFormat.length === 0) return null;

  if (
    format === "arena_contender_12" ||
    format === "arena_champion_15" ||
    format === "uncapped"
  ) {
    const exactAge = matchingFormat.find(
      (b) => (b.ageScope ?? "all") === ageFilter,
    );
    if (exactAge) return exactAge;
    return matchingFormat.find((b) => (b.ageScope ?? "all") === "all") ?? matchingFormat[0];
  }

  if (preferredScope) {
    const scoped = matchingFormat.find((b) => b.seasonScope === preferredScope);
    if (scoped) return scoped;
  }
  return (
    matchingFormat.find((b) => b.seasonScope === "in_season") ??
    matchingFormat[0]
  );
}

function estimateBenchmarkStanding(
  projectedScore: number,
  bm: LeaderboardBenchmark,
): { estRank: number; totalEntries: number; topPercentilePct: number } | null {
  const sampleN = bm.podSize ?? bm.totalEntries;
  if (sampleN < 2 || bm.paidCutoffScore === null) return null;
  const paidScore = bm.paidCutoffScore;
  const paidRank = bm.podSize
    ? Math.max(1, Math.round(sampleN * 0.5))
    : Math.max(1, Math.min(sampleN, bm.paidPlaces));
  const top5Score = bm.top5Score ?? bm.top20Score ?? paidScore * 1.18;
  const top5Rank = Math.max(1, Math.round(sampleN * (bm.top5Score ? 0.05 : 0.2)));
  const top1Score = bm.top1Score ?? Math.max(top5Score * 1.12, paidScore * 1.35);
  const floorScore = Math.max(20, paidScore * 0.45);

  const anchors: Array<{ score: number; rank: number }> = [
    { score: top1Score, rank: 1 },
    { score: top5Score, rank: top5Rank },
    { score: paidScore, rank: paidRank },
    { score: floorScore, rank: sampleN },
  ].sort((a, b) => b.score - a.score);

  let estSampleRank = sampleN;
  if (projectedScore >= anchors[0].score) {
    estSampleRank = 1;
  } else if (projectedScore <= anchors[anchors.length - 1].score) {
    estSampleRank = sampleN;
  } else {
    for (let i = 0; i < anchors.length - 1; i += 1) {
      const hi = anchors[i];
      const lo = anchors[i + 1];
      if (projectedScore <= hi.score && projectedScore >= lo.score) {
        const span = Math.max(0.1, hi.score - lo.score);
        const ratio = (hi.score - projectedScore) / span;
        estSampleRank = Math.round(hi.rank + ratio * (lo.rank - hi.rank));
        break;
      }
    }
  }

  const boundedSampleRank = Math.max(1, Math.min(sampleN, estSampleRank));
  const topPercentilePct = Math.max(
    1,
    Math.min(99, Math.round((boundedSampleRank / sampleN) * 100)),
  );
  return {
    estRank: boundedSampleRank,
    totalEntries: sampleN,
    topPercentilePct,
  };
}

function assignSlotLabels(
  picks: EvaluatedLineupCard[],
  format: LineupFormat,
  captainBonusPct: number,
): { slots: LineupSlotPick[]; totalScore: number; totalStars: number; capUsed: number } {
  const sorted = [...picks].sort((a, b) => b.effectiveScore - a.effectiveScore);
  const mvpOrCaptainIdx = 0;

  let totalScore = 0;
  let totalStars = 0;
  let capUsed = 0;

  const slots: LineupSlotPick[] = sorted.map((ev, idx) => {
    const isCaptainOrMvp =
      (format === "daily_120_mvp" || captainBonusPct > 0) &&
      idx === mvpOrCaptainIdx;
    const boost = isCaptainOrMvp ? 1 + captainBonusPct / 100 : 1;
    const slotScore = ev.effectiveScore * boost;
    totalScore += slotScore;
    totalStars += ev.card.starCost;

    if (format === "daily_120_mvp") {
      if (!isCaptainOrMvp) capUsed += ev.card.l10 ?? 0;
    } else if (getFormatStarCap(format) !== null) {
      capUsed += ev.card.starCost;
    } else {
      capUsed += ev.card.l10 ?? 0;
    }

    let slotLabel: LineupSlotPick["slotLabel"] = "FLEX";
    if (isCaptainOrMvp) {
      slotLabel = "MVP";
    } else if (ev.card.positions.includes("basketball_guard")) {
      slotLabel = "G";
    } else if (ev.card.positions.includes("basketball_forward")) {
      slotLabel = "F";
    } else if (ev.card.positions.includes("basketball_center")) {
      slotLabel = "C";
    }

    return {
      slotLabel,
      evaluated: ev,
      isCaptainOrMvp,
      slotScore,
    };
  });

  return {
    slots,
    totalScore: Math.round(totalScore * 10) / 10,
    totalStars: Math.round(totalStars * 10) / 10,
    capUsed: Math.round(capUsed * 10) / 10,
  };
}

/**
 * Fast branch-and-bound auto-builder generating top N distinct 5-card lineups
 * under Pro (16★/11★), Arena (15★/12★/Uncapped), or Set Squad (120+MVP) formats.
 */
export function generateTopLineups(
  cards: GalleryCard[],
  options: AutoBuildOptions,
): {
  lineups: SuggestedLineup[];
  evaluatedPool: EvaluatedLineupCard[];
} {
  const customMap = parseCustomProjections(options.customProjectionsRaw);
  const captainBonusPct = options.captainBonusPct ?? 0;
  const fallbackTargets = options.targets ?? LINEUP_FORMAT_TARGETS[options.format];
  const preferredScope =
    options.benchmarkSeasonScope ??
    (options.inSeasonOnly || options.minInSeasonCards >= 4
      ? "in_season"
      : "classic");
  const benchmark = findBenchmarkForFormat(
    options.benchmarks,
    options.format,
    preferredScope,
    options.ageFilter ?? "all",
  );
  const targets =
    !options.targets && benchmark && benchmark.paidCutoffScore !== null
      ? {
          essenceTarget: Math.round(benchmark.paidCutoffScore),
          tier1Target: Math.round(
            benchmark.top5Score ??
              benchmark.top20Score ??
              benchmark.paidCutoffScore * 1.18,
          ),
          podiumTarget: Math.round(
            benchmark.podiumScore ??
              benchmark.top1Score ??
              benchmark.paidCutoffScore * 1.35,
          ),
        }
      : fallbackTargets;
  const starCap = getFormatStarCap(options.format, options.ageFilter);
  const capLimit =
    starCap !== null ? starCap : options.format === "daily_120_mvp" ? 120 : null;

  const lockedSet = new Set(options.lockedCardSlugs ?? []);
  const excludedSet = new Set(options.excludedCardSlugs ?? []);
  const effectiveUsageBoostByTeam =
    options.usageBoostPctByTeam ?? computeTeamOutUsageBoostMap(cards, options.injuriesByName);
  const evalExtra = {
    avgMinutesByName: options.avgMinutesByName,
    usageBoostPctByTeam: effectiveUsageBoostByTeam,
    singleGameScoring: options.singleGameScoring,
    gameDay: options.gameDay,
    projectionFromDay: options.projectionFromDay,
    absenceNotProjected: options.absenceNotProjected,
  };
  const evaluatedPool = cards
    .filter((card) => {
      // Sealed (Vault) cards cannot be played on Sorare.
      if (card.sealed) return false;
      if (!isCardRarityEligible(card.rarity, options.rarityFilter, options.allowedRarities)) {
        return false;
      }
      if (options.inSeasonOnly && !card.inSeasonEligible) {
        return false;
      }
      if (!matchesAgeFilter(card.playerAge, options.ageFilter, card.playerSlug)) {
        return false;
      }
      if (options.excludeSubmittedCards && card.openedLineupIds && card.openedLineupIds.length > 0) {
        return false;
      }
      if (excludedSet.has(card.slug) && !lockedSet.has(card.slug)) {
        return false;
      }
      return true;
    })
    .map((card) =>
      evaluateCardForLineup(
        card,
        options.projectionSource,
        customMap,
        options.injuriesByName,
        options.gamesPerTeam,
        options.scheduleByTeam,
        evalExtra,
      ),
    )
    .map((ev) => {
      const w = ev.card.teamSlug ? options.scoreWeightByTeam?.[ev.card.teamSlug] : undefined;
      return w !== undefined && w !== 1 ? { ...ev, effectiveScore: ev.effectiveScore * w } : ev;
    })
    .filter((ev) => {
      // No game in the slate = 0 points: never draft it.
      if (ev.gamesInSlate === 0 && ev.effectiveScore <= 0) return false;
      if (options.excludeOut && ev.injuryStatus === "OUT") return false;
      if (
        options.excludeQuestionable &&
        (ev.injuryStatus === "QUESTIONABLE" ||
          ev.injuryStatus === "DAY_TO_DAY" ||
          ev.injuryStatus === "DOUBTFUL")
      ) {
        return false;
      }
      return ev.effectiveScore > 0;
    })
    .sort((a, b) => b.effectiveScore - a.effectiveScore);

  const strategy: LineupBuildStrategy = options.strategy ?? "proj";
  const maxPerTeam =
    options.maxPerTeam === undefined ? defaultMaxPerTeam() : (options.maxPerTeam ?? 0);
  const cardSigma = (ev: EvaluatedLineupCard): number =>
    Math.max(4, ev.effectiveScore * (ev.cv || singleGameCv(ev.effectiveScore)));
  // Exact per-card linear upper bound for a 5-card floor
  const cardFloorContrib = (ev: EvaluatedLineupCard): number =>
    ev.effectiveScore - Math.sqrt(FLOOR_MIN_VAR_FACTOR / 5) * Z90 * cardSigma(ev);
  // Per-card heuristic ranking for ceiling (sqrt(1.24 / 5) ≈ 0.498)
  const cardCeilRank = (ev: EvaluatedLineupCard): number =>
    ev.effectiveScore + 0.5 * Z90 * cardSigma(ev);

  const maxToFind = Math.max(1, Math.min(10, options.maxLineups));
  const targetPoolSize = Math.min(68, Math.max(44, maxToFind * 6 + 22));

  // Cap copies per player: 1 when reusing players across lineups, or at most `maxToFind` when
  // disjoint across lineups so duplicate Common copies never crowd out star anchors in the DFS pool.
  const copyLimit = options.disjointAcrossLineups ? maxToFind : 1;
  const copyCounts = new Map<string, number>();
  const basePool = evaluatedPool.filter((ev) => {
    if (lockedSet.has(ev.card.slug)) return true;
    const prev = copyCounts.get(ev.card.playerSlug) ?? 0;
    if (prev >= copyLimit) return false;
    copyCounts.set(ev.card.playerSlug, prev + 1);
    return true;
  });

  // Order candidate pool by the active strategy so DFS finds strong solutions first and
  // keeps strategy-relevant players inside targetPoolSize.
  const strategyPool =
    strategy === "floor"
      ? [...basePool].sort((a, b) => cardFloorContrib(b) - cardFloorContrib(a) || b.effectiveScore - a.effectiveScore)
      : strategy === "ceiling"
        ? [...basePool].sort((a, b) => cardCeilRank(b) - cardCeilRank(a) || b.effectiveScore - a.effectiveScore)
        : basePool;

  const head = strategyPool.slice(0, targetPoolSize);
  const headSlugs = new Set(head.map((ev) => ev.card.slug));
  const addPoolExtras = (items: EvaluatedLineupCard[]) => {
    const added: EvaluatedLineupCard[] = [];
    for (const ev of items) {
      if (headSlugs.has(ev.card.slug)) continue;
      headSlugs.add(ev.card.slug);
      added.push(ev);
    }
    return added;
  };
  const lockedExtras = addPoolExtras(strategyPool.filter((ev) => lockedSet.has(ev.card.slug)));
  const budgetEnablers = addPoolExtras(
    strategyPool.filter((ev) => ev.card.starCost <= 2.0).slice(0, 14),
  );
  const starAnchors = addPoolExtras(
    strategyPool.filter((ev) => ev.card.starCost >= 3.5).slice(0, 12),
  );
  const valuePerStar = addPoolExtras(
    [...strategyPool]
      .sort(
        (a, b) =>
          b.effectiveScore / Math.max(1, b.card.starCost) -
          a.effectiveScore / Math.max(1, a.card.starCost),
      )
      .slice(0, 10),
  );
  const pool = [...head, ...lockedExtras, ...budgetEnablers, ...starAnchors, ...valuePerStar];

  const buildSuffixExtremesSum = (vals: number[], takeLargest: boolean): Float64Array => {
    const len = vals.length;
    const out = new Float64Array((len + 1) * 6);
    const best: number[] = [];
    for (let i = len - 1; i >= 0; i -= 1) {
      const v = vals[i];
      let pos = best.length;
      for (let j = 0; j < best.length; j += 1) {
        if (takeLargest ? v > best[j] : v < best[j]) {
          pos = j;
          break;
        }
      }
      best.splice(pos, 0, v);
      if (best.length > 5) best.pop();
      const base = i * 6;
      let acc = 0;
      for (let k = 1; k <= best.length; k += 1) {
        acc += best[k - 1];
        out[base + k] = acc;
      }
    }
    return out;
  };

  const lineups: SuggestedLineup[] = [];
  const usedCardSlugsGlobal = new Set<string>();

  for (let pass = 0; pass < maxToFind; pass += 1) {
    const available = options.disjointAcrossLineups
      ? pool.filter((ev) => !usedCardSlugsGlobal.has(ev.card.slug))
      : pool;

    if (available.length < 5) break;

    // Multi-entry with an In-Season quota: don't let one lineup burn In-Season cards the
    // later lineups need, so the slate fits as many legal entries as the pool allows.
    let inSeasonCapThisPass = 5;
    if (options.disjointAcrossLineups && options.minInSeasonCards > 0) {
      const remainingInSeason = available.filter((ev) => ev.card.inSeasonEligible).length;
      const feasibleLineups = Math.min(
        maxToFind - pass,
        Math.floor(remainingInSeason / options.minInSeasonCards),
        Math.floor(available.length / 5),
      );
      if (feasibleLineups > 1) {
        inSeasonCapThisPass = Math.max(
          options.minInSeasonCards,
          remainingInSeason - options.minInSeasonCards * (feasibleLineups - 1),
        );
      }
    }

    let bestObjective = Number.NEGATIVE_INFINITY;
    let bestStars = -1;
    let bestCombo: EvaluatedLineupCard[] | null = null;
    const seenLineupSignatures = new Set(
      lineups.map((l) =>
        l.slots
          .map((s) => s.evaluated.card.slug)
          .sort()
          .join("|"),
      ),
    );

    const lockedThisPass: EvaluatedLineupCard[] = [];
    const lockedPlayersThisPass = new Set<string>();
    const lockedSlugsThisPass = new Set<string>();
    let lockedValid = true;
    if (lockedSet.size > 0) {
      for (const ev of available) {
        if (!lockedSet.has(ev.card.slug)) continue;
        if (lockedPlayersThisPass.has(ev.card.playerSlug) || lockedThisPass.length >= 5) {
          lockedValid = false;
          break;
        }
        lockedThisPass.push(ev);
        lockedPlayersThisPass.add(ev.card.playerSlug);
        lockedSlugsThisPass.add(ev.card.slug);
      }
    }
    if (!lockedValid) break;
    const hasLocked = lockedThisPass.length > 0;
    const searchPool = hasLocked
      ? available.filter((ev) => !lockedSlugsThisPass.has(ev.card.slug))
      : available;

    const chosen: EvaluatedLineupCard[] = [];
    const chosenPlayers = new Set<string>();
    const teamCounts = new Map<string, number>();
    let initStarSum = 0;
    let initInSeasonSum = 0;
    let initScoreSum = 0;
    let initSigmaSqSum = 0;
    let initFloorContribSum = 0;
    let initMaxEff = 0;
    let initMaxSigma = 0;
    for (const ev of lockedThisPass) {
      const teamSlug = ev.card.teamSlug;
      if (maxPerTeam > 0 && teamSlug && (teamCounts.get(teamSlug) ?? 0) >= maxPerTeam) {
        lockedValid = false;
        break;
      }
      initStarSum += ev.card.starCost;
      if (starCap !== null && initStarSum > starCap) {
        lockedValid = false;
        break;
      }
      initInSeasonSum += ev.card.inSeasonEligible ? 1 : 0;
      if (initInSeasonSum > inSeasonCapThisPass) {
        lockedValid = false;
        break;
      }
      const sig = cardSigma(ev);
      initScoreSum += ev.effectiveScore;
      initSigmaSqSum += sig * sig;
      initFloorContribSum += cardFloorContrib(ev);
      if (ev.effectiveScore > initMaxEff) initMaxEff = ev.effectiveScore;
      if (sig > initMaxSigma) initMaxSigma = sig;
      chosen.push(ev);
      chosenPlayers.add(ev.card.playerSlug);
      if (teamSlug) teamCounts.set(teamSlug, (teamCounts.get(teamSlug) ?? 0) + 1);
    }
    if (!lockedValid) break;

    const n = searchPool.length;
    const effVals = searchPool.map((ev) => ev.effectiveScore);
    const sigmaVals = searchPool.map((ev) => cardSigma(ev));
    const sigmaSqVals = sigmaVals.map((s) => s * s);
    const floorContribVals = searchPool.map((ev) => cardFloorContrib(ev));

    const topEffSum = buildSuffixExtremesSum(effVals, true);
    const topSigmaSqSum = buildSuffixExtremesSum(sigmaSqVals, true);
    const bottomSigmaSqSum = buildSuffixExtremesSum(sigmaSqVals, false);
    const topFloorContribSum = buildSuffixExtremesSum(floorContribVals, true);
    // Per-card upper bound for the ceiling: sqrt(x) <= s/2 + x / (2s) for every s > 0, so
    // score + Z90 * sd splits into one number per card. Tightest when s is close to the real sd.
    const ceilRefSd = Math.sqrt(
      (CEIL_MAX_VAR_FACTOR * 5 * sigmaSqVals.reduce((a, b) => a + b, 0)) / Math.max(1, n),
    );
    const ceilVarWeight = ceilRefSd > 0 ? (Z90 * CEIL_MAX_VAR_FACTOR) / (2 * ceilRefSd) : 0;
    const topCeilContribSum = buildSuffixExtremesSum(
      effVals.map((eff, i) => eff + ceilVarWeight * sigmaSqVals[i]),
      true,
    );

    // Upper bounds that know the star cap: for every price per star p >= 0, a lineup under the cap scores at most
    // sum(value - p * stars) + p * cap. The bounds above ignore the cap and leave far too many lineups to try.
    const linearVals =
      strategy === "floor"
        ? floorContribVals
        : strategy === "ceiling"
          ? effVals.map((eff, i) => eff + ceilVarWeight * sigmaSqVals[i])
          : effVals;
    const starBounds: Array<{ price: number; topSum: Float64Array }> = [];
    if (starCap !== null) {
      const boundAt = (price: number) => ({
        price,
        topSum: buildSuffixExtremesSum(linearVals.map((v, i) => v - price * searchPool[i].card.starCost), true),
      });
      const need = 5 - lockedThisPass.length;
      const starsLeft = starCap - initStarSum;
      // The bound is convex in the price: thirds find the price where it is tightest.
      let low = 0;
      let high = Math.max(0, ...linearVals);
      for (let k = 0; k < 14; k += 1) {
        const a = low + (high - low) / 3;
        const b = high - (high - low) / 3;
        if (boundAt(a).topSum[need] + a * starsLeft <= boundAt(b).topSum[need] + b * starsLeft) high = b;
        else low = a;
      }
      const best = (low + high) / 2;
      // Deeper in the search more or fewer stars are left per card, so other prices are tighter there.
      for (const factor of [1, 0.5, 1.6]) starBounds.push(boundAt(best * factor));
    }

    const dfs = (
      startIdx: number,
      starSum: number,
      nonMvpL10Sum: number,
      inSeasonSum: number,
      currentScoreSum: number,
      currentSigmaSqSum: number,
      currentFloorContribSum: number,
      chosenMaxEff: number,
      chosenMaxSigma: number,
    ) => {
      const remainingNeed = 5 - chosen.length;
      if (remainingNeed === 0) {
        if (inSeasonSum < options.minInSeasonCards) return;

        // Validate cap rules
        if (starCap !== null && starSum > starCap) return;
        if (options.format === "daily_120_mvp") {
          if (strategy === "proj" && !hasLocked && nonMvpL10Sum > 120) return;
          if (strategy !== "proj" || hasLocked) {
            let maxIdx = 0;
            for (let k = 1; k < chosen.length; k += 1) {
              if (chosen[k].effectiveScore > chosen[maxIdx].effectiveScore) maxIdx = k;
            }
            let l10Sum = 0;
            for (let k = 0; k < chosen.length; k += 1) {
              if (k !== maxIdx) l10Sum += chosen[k].card.l10 ?? 0;
            }
            if (l10Sum > 120) return;
          }
        }

        if (strategy === "proj") {
          const approxTotal =
            Math.round(
              (currentScoreSum + chosenMaxEff * (captainBonusPct / 100)) * 10,
            ) / 10;
          if (approxTotal < bestObjective - 0.15) return;
        } else if (captainBonusPct === 0) {
          // Same variance limits as the pruning below: skip lineups that cannot win before the
          // slower labelling step (0.15 tie margin + 0.2 rounding).
          const best =
            strategy === "floor"
              ? currentScoreSum - Z90 * Math.sqrt(FLOOR_MIN_VAR_FACTOR * currentSigmaSqSum)
              : currentScoreSum + Z90 * Math.sqrt(CEIL_MAX_VAR_FACTOR * currentSigmaSqSum);
          if (best < bestObjective - 0.35) return;
        }

        const sig = chosen
          .map((c) => c.card.slug)
          .sort()
          .join("|");
        if (seenLineupSignatures.has(sig)) return;

        const built = assignSlotLabels(chosen, options.format, captainBonusPct);
        let objective = built.totalScore;
        if (strategy === "floor") {
          const sd = Math.sqrt(computeLineupVariance(built.slots, options.scheduleByTeam));
          objective = built.totalScore - Z90 * sd;
        } else if (strategy === "ceiling") {
          const sd = Math.sqrt(computeLineupVariance(built.slots, options.scheduleByTeam));
          objective = built.totalScore + Z90 * sd;
        }
        const betterObj = objective > bestObjective;
        const nearTieHigherStars =
          starCap !== null &&
          objective >= bestObjective - 0.15 &&
          built.totalStars > bestStars;
        if (betterObj || nearTieHigherStars) {
          bestObjective = Math.max(bestObjective, objective);
          bestStars = built.totalStars;
          bestCombo = [...chosen];
        }
        return;
      }

      if (startIdx + remainingNeed > n) return;
      // Mathematically sound, tight upper-bound pruning per strategy
      const suffixBase = startIdx * 6;
      const maxEffPotential = Math.max(chosenMaxEff, topEffSum[suffixBase + 1]);
      const capBonusUpper = maxEffPotential * (captainBonusPct / 100);
      const maxTotalScore =
        currentScoreSum + topEffSum[suffixBase + remainingNeed] + capBonusUpper + 0.2;

      // 0.15 tie margin and rounding, so no lineup that could win a tie is left out.
      let starBoundExtra = capBonusUpper + 0.25;
      if (strategy === "proj") {
        if (maxTotalScore <= bestObjective) return;
      } else if (strategy === "floor") {
        const linearFloorUpper =
          currentFloorContribSum +
          topFloorContribSum[suffixBase + remainingNeed] +
          capBonusUpper +
          0.05;
        const minVar =
          FLOOR_MIN_VAR_FACTOR * (currentSigmaSqSum + bottomSigmaSqSum[suffixBase + remainingNeed]);
        const directFloorUpper = maxTotalScore - Z90 * Math.sqrt(minVar);
        if (Math.min(linearFloorUpper, directFloorUpper) <= bestObjective) return;
      } else {
        // strategy === "ceiling": variance <= CEIL_MAX_VAR_FACTOR * sum(sigma_i^2)
        let capSigmaSqExtra = 0;
        if (capBonusUpper > 0) {
          const maxSigmaPotential = Math.max(
            chosenMaxSigma,
            Math.sqrt(topSigmaSqSum[suffixBase + 1]),
          );
          capSigmaSqExtra =
            2 * maxSigmaPotential * capBonusUpper + capBonusUpper * capBonusUpper;
        }
        const maxVar =
          CEIL_MAX_VAR_FACTOR * (currentSigmaSqSum + topSigmaSqSum[suffixBase + remainingNeed] + capSigmaSqExtra);
        const optimisticCeil = maxTotalScore + Z90 * Math.sqrt(maxVar);
        const linearCeil =
          ceilRefSd > 0
            ? currentScoreSum +
              topCeilContribSum[suffixBase + remainingNeed] +
              ceilVarWeight * (currentSigmaSqSum + capSigmaSqExtra) +
              (Z90 * ceilRefSd) / 2 +
              capBonusUpper +
              0.2
            : optimisticCeil;
        if (Math.min(optimisticCeil, linearCeil) <= bestObjective) return;
        starBoundExtra += ceilVarWeight * (currentSigmaSqSum + capSigmaSqExtra) + (Z90 * ceilRefSd) / 2;
      }
      if (starCap !== null && (strategy !== "ceiling" || ceilRefSd > 0)) {
        const sum = (strategy === "floor" ? currentFloorContribSum : currentScoreSum) + starBoundExtra;
        for (const { price, topSum } of starBounds) {
          if (sum + topSum[suffixBase + remainingNeed] + price * (starCap - starSum) <= bestObjective) return;
        }
      }

      for (let i = startIdx; i <= n - remainingNeed; i += 1) {
        const candidate = searchPool[i];
        if (chosenPlayers.has(candidate.card.playerSlug)) continue;

        const teamSlug = candidate.card.teamSlug;
        if (maxPerTeam > 0 && teamSlug) {
          if ((teamCounts.get(teamSlug) ?? 0) >= maxPerTeam) continue;
        }

        const nextStarSum = starSum + candidate.card.starCost;
        if (starCap !== null && nextStarSum > starCap) {
          continue;
        }

        const nextNonMvpL10 =
          chosen.length === 0
            ? nonMvpL10Sum
            : nonMvpL10Sum + (candidate.card.l10 ?? 0);
        if (strategy === "proj" && !hasLocked && options.format === "daily_120_mvp" && nextNonMvpL10 > 120) {
          continue;
        }

        const nextInSeason = inSeasonSum + (candidate.card.inSeasonEligible ? 1 : 0);
        if (nextInSeason + (remainingNeed - 1) < options.minInSeasonCards) {
          continue;
        }
        if (nextInSeason > inSeasonCapThisPass) continue;

        chosen.push(candidate);
        chosenPlayers.add(candidate.card.playerSlug);
        if (teamSlug) teamCounts.set(teamSlug, (teamCounts.get(teamSlug) ?? 0) + 1);
        dfs(
          i + 1,
          nextStarSum,
          nextNonMvpL10,
          nextInSeason,
          currentScoreSum + effVals[i],
          currentSigmaSqSum + sigmaSqVals[i],
          currentFloorContribSum + floorContribVals[i],
          Math.max(chosenMaxEff, effVals[i]),
          Math.max(chosenMaxSigma, sigmaVals[i]),
        );
        chosen.pop();
        chosenPlayers.delete(candidate.card.playerSlug);
        if (teamSlug) teamCounts.set(teamSlug, (teamCounts.get(teamSlug) ?? 1) - 1);
      }
    };

    dfs(
      0,
      initStarSum,
      0,
      initInSeasonSum,
      initScoreSum,
      initSigmaSqSum,
      initFloorContribSum,
      initMaxEff,
      initMaxSigma,
    );

    if (!bestCombo) break;
    const pickedCombo = bestCombo as EvaluatedLineupCard[];

    const assigned = assignSlotLabels(
      pickedCombo,
      options.format,
      captainBonusPct,
    );

    // Correlation-aware spread: teammates and same-game opponents move together.
    const variance = computeLineupVariance(assigned.slots, options.scheduleByTeam);
    const stdDev = Math.sqrt(variance);

    const oddsSd = withCutoffUncertainty(stdDev, benchmark);

    const hasInjuryRisk = assigned.slots.some(
      (s) => s.evaluated.injuryStatus !== "ACTIVE",
    );

    const standing = benchmark
      ? estimateBenchmarkStanding(assigned.totalScore, benchmark)
      : null;

    const lineup: SuggestedLineup = {
      rank: pass + 1,
      format: options.format,
      slots: assigned.slots,
      totalScore: assigned.totalScore,
      totalStars: assigned.totalStars,
      capUsed: assigned.capUsed,
      capLimit,
      inSeasonCount: assigned.slots.filter(
        (s) => s.evaluated.card.inSeasonEligible,
      ).length,
      hasInjuryRisk,
      stdDev: Math.round(stdDev * 100) / 100,
      variance: Math.round(variance * 100) / 100,
      odds: {
        essenceTarget: targets.essenceTarget,
        essencePct: Math.round(
          estimateWinProbability(
            assigned.totalScore,
            oddsSd,
            targets.essenceTarget,
          ),
        ),
        tier1Target: targets.tier1Target,
        tier1Pct: Math.round(
          estimateWinProbability(
            assigned.totalScore,
            oddsSd,
            targets.tier1Target,
          ),
        ),
        podiumTarget: targets.podiumTarget,
        podiumPct: Math.round(
          estimateWinProbability(
            assigned.totalScore,
            oddsSd,
            targets.podiumTarget,
          ),
        ),
        paidLabel: benchmark
          ? benchmark.podSize
            ? `Pod Cash`
            : `Cash (${benchmark.rewardWinRatePct}%)`
          : undefined,
        tierLabel: benchmark
          ? benchmark.top5Score
            ? "Top 5%"
            : benchmark.podSize
              ? "Pod Top 2"
              : "Top 20%"
          : undefined,
        estRank: standing?.estRank,
        totalEntries: standing?.totalEntries,
        topPercentilePct: standing?.topPercentilePct,
        fieldPaidPct: benchmark?.rewardWinRatePct,
        benchmarkFixture: benchmark?.fixtureName,
      },
    };

    lineups.push(lineup);
    for (const s of assigned.slots) {
      usedCardSlugsGlobal.add(s.evaluated.card.slug);
    }
  }

  return { lineups, evaluatedPool };
}

export type ContestScope = "in_season" | "classic" | "arena";

export interface FormatRecommendationCandidate {
  format: LineupFormat;
  seasonScope: ContestScope;
  /** Short display label, e.g. "In-Season Contender 11★". */
  label: string;
  topScore: number | null;
  /** Probability (%) of clearing the field's reward cutoff (cash or Essence; XP-only ranks excluded). */
  cashProb: number;
  /** Probability (%) of finishing inside the real cash (USD) ranks; null when unknown. */
  moneyProb?: number | null;
  /** Ranks paid in cash and the best prize, live from Sorare. */
  cashPlaces?: number;
  topCashLabel?: string | null;
  rewardTiers?: LeaderboardBenchmark["rewardTiers"];
  /** Live rewardTiers-driven expected cash ($) and Essence EV for this lineup. */
  expectedCashUsd?: number;
  expectedEssence?: number;
  /** Probability (%) of clearing the top-20% line. */
  top20Prob: number;
  /** Probability (%) of clearing the podium line. */
  podiumProb: number;
  /** Payout-curve weighted EV (see entryEvMath.ts); higher is better. */
  expectedValueScore: number;
  /** cashProb >= MIN_VIABLE_CASH_PCT and a legal 5-card lineup exists. */
  viable: boolean;
  /** Legacy aliases kept for existing UI. */
  essencePct: number;
  tier1Pct: number;
  podiumPct: number;
  compositeScore: number;
  fieldPaidPct?: number;
  paidCutoffScore?: number | null;
  estRank?: number;
  totalEntries?: number;
}

export interface FormatRecommendation {
  recommendedFormat: LineupFormat;
  reason: string;
  eliteCardCount: number;
  activePoolCount: number;
  recommendedScope?: ContestScope;
  fieldPaidPct?: number;
  paidCutoffScore?: number | null;
  totalEntries?: number;
  inSeasonVsClassicTip?: string | null;
  cashProb: number;
  top20Prob: number;
  podiumProb: number;
  expectedValueScore: number;
  viable: boolean;
  /** Ranked best-first: viable contests by EV, then the rest. */
  candidates: FormatRecommendationCandidate[];
}

/** Contests evaluated side by side; caps and In-Season minimums come live from Sorare. */
function recommendationContests(): Array<{
  format: LineupFormat;
  scope: ContestScope;
  label: string;
  minInSeasonCards: number;
}> {
  const base: Array<{ format: LineupFormat; scope: ContestScope; name: string }> = [
    { format: "contender_11", scope: "in_season", name: "In-Season Contender" },
    { format: "champion_16", scope: "in_season", name: "In-Season Champion" },
    { format: "contender_11", scope: "classic", name: "Classic Contender" },
    { format: "champion_16", scope: "classic", name: "Classic Champion" },
    { format: "arena_contender_12", scope: "arena", name: "Arena Room Contender" },
    { format: "arena_champion_15", scope: "arena", name: "Arena Room Champion" },
    { format: "uncapped", scope: "arena", name: "Arena Room Uncapped" },
  ];
  return base.map(({ format, scope, name }) => {
    const rule = findCompetitionRule({ format, scope });
    return {
      format,
      scope,
      label: rule?.starCap ? `${name} ${rule.starCap}★` : name,
      minInSeasonCards: rule?.minInSeason ?? 0,
    };
  });
}

/**
 * Recommends the Sorare NBA contest with the best field-calibrated expected value for the
 * user's card pool, using live closed-GW leaderboard benchmarks. Contests whose cash odds
 * are below MIN_VIABLE_CASH_PCT are never recommended over a viable one.
 */
export function recommendBestFormat(
  cards: GalleryCard[],
  options: Omit<AutoBuildOptions, "format" | "maxLineups">,
): FormatRecommendation {
  let eliteCardCount = 0;
  let activePoolCount = 0;

  const candidates: FormatRecommendationCandidate[] = recommendationContests().map((contest) => {
    const res = generateTopLineups(cards, {
      ...options,
      format: contest.format,
      maxLineups: 1,
      inSeasonOnly: contest.scope === "in_season" ? options.inSeasonOnly : false,
      minInSeasonCards: contest.minInSeasonCards,
      benchmarkSeasonScope: contest.scope,
    });
    if (contest.format === "contender_11" && contest.scope === "classic") {
      activePoolCount = res.evaluatedPool.length;
      eliteCardCount = res.evaluatedPool.filter((ev) => ev.card.starCost >= 4).length;
    }
    const top = res.lineups[0] ?? null;
    const bm = findBenchmarkForFormat(
      options.benchmarks,
      contest.format,
      contest.scope,
      options.ageFilter ?? "all",
    );
    const targets = LINEUP_FORMAT_TARGETS[contest.format];
    const thresholds = buildContestThresholds({
      paidCutoffScore: bm?.paidCutoffScore,
      top20Score: bm?.top20Score,
      podiumScore: bm?.podiumScore,
      top1Score: bm?.top1Score,
      fallbackCash: targets.essenceTarget,
      fallbackTop20: targets.tier1Target,
      fallbackPodium: targets.podiumTarget,
    });
    const sd =
      top && typeof top.stdDev === "number" && Number.isFinite(top.stdDev) && top.stdDev > 0
        ? withCutoffUncertainty(top.stdDev, bm)
        : 0;
    const ev = evaluateContestEv(top ? top.totalScore : null, sd, thresholds);
    const tierEv =
      top && bm?.rewardTiers?.length
        ? estimateTierRewardEv({
            mean: top.totalScore,
            sd,
            paidPlaces: bm.paidPlaces,
            paidCutoffScore: thresholds.cashScore,
            podiumScore: thresholds.podiumScore,
            top1Score: bm.top1Score,
            rewardTiers: bm.rewardTiers,
          })
        : null;
    const viable = ev.viable && top !== null && top.slots.length === 5;
    const cashCut = bm?.cashCutoffScore;
    const moneyProb =
      top && typeof cashCut === "number" && Number.isFinite(cashCut) && cashCut > 0
        ? Math.round(Math.min(ev.cashProb, probabilityAtLeast(top.totalScore, sd, cashCut)) * 10) / 10
        : null;
    return {
      format: contest.format,
      seasonScope: contest.scope,
      label: contest.label,
      topScore: top?.totalScore ?? null,
      cashProb: ev.cashProb,
      top20Prob: ev.top20Prob,
      podiumProb: ev.podiumProb,
      moneyProb,
      cashPlaces: bm?.cashPlaces,
      topCashLabel: bm?.topCashLabel ?? null,
      rewardTiers: bm?.rewardTiers,
      ...(tierEv
        ? {
            expectedCashUsd: tierEv.expectedCashUsd,
            expectedEssence: tierEv.expectedEssence,
          }
        : {}),
      expectedValueScore: ev.expectedValueScore,
      viable,
      essencePct: ev.cashProb,
      tier1Pct: ev.top20Prob,
      podiumPct: ev.podiumProb,
      compositeScore: ev.expectedValueScore,
      fieldPaidPct: bm?.rewardWinRatePct ?? top?.odds.fieldPaidPct,
      paidCutoffScore: thresholds.cashScore,
      estRank: top?.odds.estRank,
      totalEntries: bm?.podSize ?? bm?.totalEntries ?? top?.odds.totalEntries,
    };
  });

  const ranked = [...candidates].sort((a, b) => {
    if (a.viable !== b.viable) return a.viable ? -1 : 1;
    if (b.expectedValueScore !== a.expectedValueScore) {
      return b.expectedValueScore - a.expectedValueScore;
    }
    // Tie-break toward the lower cap (cheaper cards, softer field).
    return (getFormatStarCap(a.format) ?? 99) - (getFormatStarCap(b.format) ?? 99);
  });
  const best = ranked[0];

  let inSeasonVsClassicTip: string | null = null;
  const inSeasonContender = candidates.find(
    (c) => c.format === "contender_11" && c.seasonScope === "in_season",
  );
  const classicContender = candidates.find(
    (c) => c.format === "contender_11" && c.seasonScope === "classic",
  );
  if (
    inSeasonContender &&
    classicContender &&
    inSeasonContender.viable &&
    inSeasonContender.cashProb > classicContender.cashProb + 10
  ) {
    inSeasonVsClassicTip = `Field Tip: In-Season Contender pays ${inSeasonContender.fieldPaidPct ?? "?"}% of the field (cut ~${Math.round(inSeasonContender.paidCutoffScore ?? 0)}) vs Classic ${classicContender.fieldPaidPct ?? "?"}% (cut ~${Math.round(classicContender.paidCutoffScore ?? 0)}): ${inSeasonContender.cashProb}% vs ${classicContender.cashProb}% reward odds for your best lineup.`;
  }

  const alternatives = ranked
    .slice(1, 3)
    .map((c) => `${c.label} ${c.cashProb}% reward`)
    .join(" • ");
  const reason = best.viable
    ? `${best.label} projects ${best.topScore?.toFixed(1) ?? "--"} pts: ${best.cashProb}% odds of a reward (Essence or cash, cut ~${Math.round(best.paidCutoffScore ?? 0)})${
        best.moneyProb !== null && best.moneyProb !== undefined
          ? `, ${best.moneyProb}% odds of cash (top ${best.cashPlaces ?? "?"}${best.topCashLabel ? `, up to ${best.topCashLabel}` : ""})`
          : ""
      }, ${best.podiumProb}% podium. Next: ${alternatives}.`
    : `No contest gives at least ${MIN_VIABLE_CASH_PCT}% reward odds with your current cards. Closest: ${best.label} (${best.cashProb}% reward, ${best.topScore?.toFixed(1) ?? "--"} pts).`;

  return {
    recommendedFormat: best.format,
    reason,
    eliteCardCount,
    activePoolCount,
    recommendedScope: best.seasonScope,
    fieldPaidPct: best.fieldPaidPct,
    paidCutoffScore: best.paidCutoffScore,
    totalEntries: best.totalEntries,
    inSeasonVsClassicTip,
    cashProb: best.cashProb,
    top20Prob: best.top20Prob,
    podiumProb: best.podiumProb,
    expectedValueScore: best.expectedValueScore,
    viable: best.viable,
    candidates: ranked,
  };
}

export interface LineupSwapStep {
  outPlayer: string;
  inPlayer: string;
  outStars: number;
  inStars: number;
  deltaPts: number;
  usedInOtherLineup: boolean;
}

export interface LineupSwapSuggestion {
  outPlayer: string;
  inPlayer: string;
  deltaPts: number;
  /** "upgrade" gains points within the cap; "cap_fix" gives up points to get under the star cap; "combo_swap" pairs a cap-freeing move + upgrade cleanly under the cap. */
  kind: "upgrade" | "cap_fix" | "combo_swap";
  /** Plain-language explanation shown in the swap's info tooltip. */
  reason: string;
  /** The incoming player already sits in another synced lineup this Game Week. */
  usedInOtherLineup: boolean;
  /** Ordered sub-steps when a swap requires freeing star cap before upgrading. */
  steps?: LineupSwapStep[];
  /** Resulting total stars after applying the swap (when starCap is known). */
  finalStars?: number;
}

function formatPts(n: number): string {
  return (Math.round(n * 10) / 10).toFixed(1);
}

function formatStars(n: number): string {
  return `${Math.round(n * 10) / 10}★`;
}

/**
 * Turns raw "current vs optimal" card differences into explained suggestions.
 * Standalone swaps that would exceed `starCap` are never emitted; instead they are
 * paired with a cap-freeing swap into an explicit 2-step `combo_swap` so the lineup
 * stays legal (`<= starCap`), or omitted if no legal pairing exists.
 */
export function explainLineupSwaps(
  pairs: Array<{ out: EvaluatedLineupCard; in: EvaluatedLineupCard }>,
  context: {
    currentStars: number;
    starCap: number | null;
    usedElsewhere: Set<string>;
  },
): LineupSwapSuggestion[] {
  const cap = context.starCap;
  const overCap = cap !== null && context.currentStars > cap + 1e-9;
  const result: LineupSwapSuggestion[] = [];
  const consumed = new Set<number>();
  let runningStars = context.currentStars;

  const meta = pairs.map((pair, idx) => ({
    idx,
    pair,
    delta: Math.round((pair.in.effectiveScore - pair.out.effectiveScore) * 10) / 10,
    starChange: Math.round((pair.in.card.starCost - pair.out.card.starCost) * 10) / 10,
    usedElsewhere: context.usedElsewhere.has(normalizePlayerNameKey(pair.in.card.playerName)),
  }));

  for (const item of meta) {
    if (consumed.has(item.idx)) continue;
    const { pair, delta, starChange, usedElsewhere } = item;
    const usedNote = usedElsewhere
      ? ` Note: ${pair.in.card.playerName} is already in another of your lineups this Game Week.`
      : "";
    const projection = `${pair.in.card.playerName} projects ${formatPts(pair.in.effectiveScore)} pts (${formatStars(pair.in.card.starCost)}) vs ${pair.out.card.playerName} ${formatPts(pair.out.effectiveScore)} pts (${formatStars(pair.out.card.starCost)}).`;

    if (delta > 0) {
      const wouldExceedCap = cap !== null && runningStars + starChange > cap + 1e-9;
      if (!wouldExceedCap) {
        consumed.add(item.idx);
        runningStars = Math.round((runningStars + starChange) * 10) / 10;
        const capNote =
          cap !== null
            ? ` Lineup stays at ${formatStars(runningStars)} of the ${cap}★ cap.`
            : "";
        result.push({
          outPlayer: pair.out.card.playerName,
          inPlayer: pair.in.card.playerName,
          deltaPts: delta,
          kind: "upgrade",
          reason: `Upgrade: ${projection}${capNote}${usedNote}`,
          usedInOtherLineup: usedElsewhere,
          ...(cap !== null ? { finalStars: runningStars } : {}),
        });
      } else if (cap !== null) {
        // Pair this over-cap upgrade with the best cap-freeing partner so combined stars stay <= cap.
        const partner = meta
          .filter(
            (cand) =>
              cand.idx !== item.idx &&
              !consumed.has(cand.idx) &&
              cand.starChange < 0 &&
              runningStars + cand.starChange + starChange <= cap + 1e-9 &&
              delta + cand.delta > 0,
          )
          .sort((a, b) => b.delta - a.delta)[0];

        if (partner) {
          consumed.add(item.idx);
          consumed.add(partner.idx);
          const finalStars =
            Math.round((runningStars + partner.starChange + starChange) * 10) / 10;
          runningStars = finalStars;
          const netDelta = Math.round((delta + partner.delta) * 10) / 10;
          const step1: LineupSwapStep = {
            outPlayer: partner.pair.out.card.playerName,
            inPlayer: partner.pair.in.card.playerName,
            outStars: partner.pair.out.card.starCost,
            inStars: partner.pair.in.card.starCost,
            deltaPts: partner.delta,
            usedInOtherLineup: partner.usedElsewhere,
          };
          const step2: LineupSwapStep = {
            outPlayer: pair.out.card.playerName,
            inPlayer: pair.in.card.playerName,
            outStars: pair.out.card.starCost,
            inStars: pair.in.card.starCost,
            deltaPts: delta,
            usedInOtherLineup: usedElsewhere,
          };
          result.push({
            outPlayer: `${step1.outPlayer} + ${step2.outPlayer}`,
            inPlayer: `${step1.inPlayer} + ${step2.inPlayer}`,
            deltaPts: netDelta,
            kind: "combo_swap",
            steps: [step1, step2],
            finalStars,
            usedInOtherLineup: step1.usedInOtherLineup || step2.usedInOtherLineup,
            reason: `2-step cap swap (keeps ${formatStars(finalStars)} / ${cap}★ cap, net +${formatPts(netDelta)} pts): Step 1 frees ${formatStars(-partner.starChange)} (${step1.outPlayer} -> ${step1.inPlayer}, ${partner.delta >= 0 ? "+" : ""}${formatPts(partner.delta)} pts); Step 2 upgrades (${step2.outPlayer} -> ${step2.inPlayer}, +${formatPts(delta)} pts).`,
          });
        }
      }
    } else if (overCap && starChange < 0) {
      consumed.add(item.idx);
      runningStars = Math.round((runningStars + starChange) * 10) / 10;
      result.push({
        outPlayer: pair.out.card.playerName,
        inPlayer: pair.in.card.playerName,
        deltaPts: delta,
        kind: "cap_fix",
        finalStars: runningStars,
        reason: `Cap fix: by this extension's star ratings your lineup is ${formatStars(context.currentStars)}, over the ${cap}★ cap. This swap frees ${formatStars(-starChange)} for ${formatPts(-delta)} fewer projected pts. ${projection} If Sorare accepted your lineup, its live star ratings differ from ours and you can ignore this.${usedNote}`,
        usedInOtherLineup: usedElsewhere,
      });
    }
  }
  return result;
}

function normalizePlayerNameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export interface CurrentLineupComparison {
  entry: CurrentLineupEntry;
  inferredFormat: LineupFormat;
  currentProjected: number;
  currentStars: number;
  optimalProjected: number | null;
  potentialGain: number;
  /** Star cap of the inferred format (null = uncapped). */
  starCap?: number | null;
  /** Current lineup exceeds the cap by this extension's star ratings. */
  currentOverCap?: boolean;
  swaps: LineupSwapSuggestion[];
  betterCaptainName: string | null;
  resolvedCardSlugs?: string[];
  /** Effective evaluated score per resolved card slug under the active projection source. */
  evaluatedEffectiveBySlug?: Record<string, number>;
  paidCutoffScore?: number | null;
  estRank?: number;
  estTotalEntries?: number;
  rewardWinRatePct?: number;
  /** Cards of the synced lineup matched to the gallery (0-5). */
  resolvedCardCount?: number;
  expectedCardCount?: number;
  /** Why fewer than 5 cards resolved; undefined when all 5 matched. */
  unresolvedReason?: string;
  editFocusPoints?: EditFocusPoint[];
  overlaySummary?: LineupOverlaySummary;
}

const SUFFIX_TOKENS = new Set(["jr", "sr", "ii", "iii", "iv"]);

function matchCardByNameHint(
  hint: string,
  evalList: EvaluatedLineupCard[],
  usedSlugs: Set<string>,
): EvaluatedLineupCard | undefined {
  const normHint = normalizePlayerName(hint);
  if (!normHint) return undefined;

  const exact = evalList.find(
    (ev) => !usedSlugs.has(ev.card.slug) && normalizePlayerName(ev.card.playerName) === normHint,
  );
  if (exact) return exact;

  const hintParts = normHint.split(" ").filter(Boolean);
  if (hintParts.length < 2) return undefined;
  const firstToken = hintParts[0];
  const hintCoreSurname =
    SUFFIX_TOKENS.has(hintParts[hintParts.length - 1]) && hintParts.length >= 3
      ? hintParts[hintParts.length - 2]
      : hintParts[hintParts.length - 1];

  return evalList.find((ev) => {
    if (usedSlugs.has(ev.card.slug)) return false;
    const cardNorm = normalizePlayerName(ev.card.playerName);
    const cardParts = cardNorm.split(" ").filter(Boolean);
    if (cardParts.length < 2) return false;
    const firstMatches =
      firstToken.length === 1
        ? cardParts[0].startsWith(firstToken)
        : cardParts[0] === firstToken || cardParts[0].startsWith(firstToken);
    if (!firstMatches) return false;
    return cardParts.some((p) => p === hintCoreSurname);
  });
}

export function inferFormatFromLeaderboard(label: string): LineupFormat {
  const lower = label.toLowerCase();
  if (lower.includes("arena") && lower.includes("uncapped")) return "uncapped";
  if (
    lower.includes("arena") &&
    (lower.includes("contender") || lower.includes("arena_75") || lower.includes("u23"))
  ) {
    return "arena_contender_12";
  }
  if (
    lower.includes("arena") &&
    (lower.includes("champion") || lower.includes("arena_140") || lower.includes("veteran"))
  ) {
    return "arena_champion_15";
  }
  if (lower.includes("contender")) return "contender_11";
  if (lower.includes("daily") || lower.includes("pickup") || lower.includes("120")) {
    return "daily_120_mvp";
  }
  if (lower.includes("uncapped") || lower.includes("no cap")) return "uncapped";
  return "champion_16";
}

interface ResolvedSubmittedEntry {
  entry: CurrentLineupEntry;
  inferredFormat: LineupFormat;
  entryScope: "in_season" | "classic" | "arena";
  ageFilter: LineupAgeFilter;
  entryRarity: CardRarity | null;
  starCap: number | null;
  minInSeasonRequired: number;
  currentEvaluated: EvaluatedLineupCard[];
  matchedSlugs: Set<string>;
}

function inferRarityFromEntry(entry: CurrentLineupEntry): CardRarity | null {
  const fromSlug = rarityFromLeaderboardSlug(entry.leaderboardSlug);
  if (fromSlug) return fromSlug;
  const normalizedName = `_${entry.leaderboardName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
  return rarityFromLeaderboardSlug(normalizedName);
}

function resolveSubmittedLineupEntry(
  entry: CurrentLineupEntry,
  evalBySlug: Map<string, EvaluatedLineupCard>,
  evalList: EvaluatedLineupCard[],
  defaultMinInSeasonCards: number,
): ResolvedSubmittedEntry {
  const inferredFormat = inferFormatFromLeaderboard(
    `${entry.leaderboardName} ${entry.leaderboardSlug} ${entry.name}`,
  );
  const currentEvaluated: EvaluatedLineupCard[] = [];
  const matchedSlugs = new Set<string>();
  for (const s of entry.cardSlugs) {
    const hit = evalBySlug.get(s);
    if (hit && !matchedSlugs.has(hit.card.slug)) {
      matchedSlugs.add(hit.card.slug);
      currentEvaluated.push(hit);
    }
  }
  for (const nameHint of entry.playerNames ?? []) {
    if (currentEvaluated.length >= 5) break;
    const hit = matchCardByNameHint(nameHint, evalList, matchedSlugs);
    if (hit) {
      matchedSlugs.add(hit.card.slug);
      currentEvaluated.push(hit);
    }
  }

  const lowerLb = `${entry.leaderboardName} ${entry.leaderboardSlug}`.toLowerCase();
  const entryScope: "in_season" | "classic" | "arena" = lowerLb.includes("arena")
    ? "arena"
    : lowerLb.includes("classic")
      ? "classic"
      : lowerLb.includes("in-season") || lowerLb.includes("in_season")
        ? "in_season"
        : defaultMinInSeasonCards >= 4
          ? "in_season"
          : "classic";
  const ageFilter: LineupAgeFilter = lowerLb.includes("u23")
    ? "u23"
    : lowerLb.includes("veteran")
      ? "veterans"
      : "all";
  const starCap = getFormatStarCap(inferredFormat, ageFilter);
  const currentInSeasonCount = currentEvaluated.filter((ev) => ev.card.inSeasonEligible).length;
  const minInSeasonRequired =
    entryScope === "in_season"
      ? Math.min(currentInSeasonCount, Math.max(4, defaultMinInSeasonCards))
      : 0;

  return {
    entry,
    inferredFormat,
    entryScope,
    ageFilter,
    entryRarity: inferRarityFromEntry(entry),
    starCap,
    minInSeasonRequired,
    currentEvaluated,
    matchedSlugs,
  };
}

function buildEvaluatedCardMap(
  cards: GalleryCard[],
  options: Pick<
    AutoBuildOptions,
    "projectionSource" | "customProjectionsRaw" | "injuriesByName" | "gamesPerTeam" | "scheduleByTeam"
  >,
): { evalBySlug: Map<string, EvaluatedLineupCard>; evalList: EvaluatedLineupCard[] } {
  const customMap = parseCustomProjections(options.customProjectionsRaw);
  const evalBySlug = new Map<string, EvaluatedLineupCard>();
  const evalList: EvaluatedLineupCard[] = [];
  for (const c of cards) {
    const ev = evaluateCardForLineup(
      c,
      options.projectionSource,
      customMap,
      options.injuriesByName,
      options.gamesPerTeam,
      options.scheduleByTeam,
    );
    evalBySlug.set(c.slug, ev);
    evalList.push(ev);
  }
  return { evalBySlug, evalList };
}

/**
 * Compares the user's open/submitted Sorare NBA lineups against the optimizer's best
 * legal 5-card combination for the same format to surface concrete swap upgrades.
 */
export function compareCurrentVsOptimalLineups(
  currentLineups: CurrentLineupEntry[],
  cards: GalleryCard[],
  options: Omit<AutoBuildOptions, "format" | "maxLineups"> & {
    swapPoolMode?: "bench_only" | "all";
  },
): CurrentLineupComparison[] {
  if (currentLineups.length === 0 || cards.length === 0) return [];
  const captainBonusPct = options.captainBonusPct ?? 0;
  const swapPoolMode = options.swapPoolMode ?? "all";
  const { evalBySlug, evalList } = buildEvaluatedCardMap(cards, options);
  const ownedPlayerSlugs = new Set(cards.map((c) => c.playerSlug));
  const resolvedEntries = currentLineups.map((entry) =>
    resolveSubmittedLineupEntry(entry, evalBySlug, evalList, options.minInSeasonCards),
  );

  return resolvedEntries.map((resolved, entryIdx) => {
    const { entry, inferredFormat, currentEvaluated, matchedSlugs, entryScope, ageFilter, starCap } =
      resolved;
    const entryBm = findBenchmarkForFormat(
      options.benchmarks,
      inferredFormat,
      entryScope,
      ageFilter,
    );

    let currentProjected = 0;
    let currentStars = 0;
    let bestCurrentNonCap: EvaluatedLineupCard | null = null;
    let currentCaptainEv: EvaluatedLineupCard | null = null;
    const evaluatedEffectiveBySlug: Record<string, number> = {};

    for (const ev of currentEvaluated) {
      evaluatedEffectiveBySlug[ev.card.slug] = Math.round(ev.effectiveScore * 10) / 10;
      const isCap = entry.captainCardSlug === ev.card.slug;
      const mult = isCap ? 1 + captainBonusPct / 100 : 1;
      currentProjected += ev.effectiveScore * mult;
      currentStars += ev.card.starCost;
      if (isCap) {
        currentCaptainEv = ev;
      } else if (
        !bestCurrentNonCap ||
        ev.effectiveScore > bestCurrentNonCap.effectiveScore
      ) {
        bestCurrentNonCap = ev;
      }
    }

    const betterCaptainName =
      (inferredFormat === "daily_120_mvp" || captainBonusPct > 0) &&
      currentCaptainEv &&
      bestCurrentNonCap &&
      bestCurrentNonCap.effectiveScore > currentCaptainEv.effectiveScore + 1.5
        ? bestCurrentNonCap.card.playerName
        : null;

    let candidateCards = cards;
    if (swapPoolMode === "bench_only" && resolvedEntries.length > 1) {
      const lockedElsewhereSlugs = new Set<string>();
      for (let i = 0; i < resolvedEntries.length; i += 1) {
        if (i === entryIdx) continue;
        for (const s of resolvedEntries[i].matchedSlugs) {
          if (!matchedSlugs.has(s)) lockedElsewhereSlugs.add(s);
        }
      }
      if (lockedElsewhereSlugs.size > 0) {
        candidateCards = cards.filter(
          (c) => matchedSlugs.has(c.slug) || !lockedElsewhereSlugs.has(c.slug),
        );
      }
    }

    const optimal = generateTopLineups(candidateCards, {
      ...options,
      format: inferredFormat,
      maxLineups: 1,
    }).lineups[0];

    const unresolvedReason = buildUnresolvedReason(entry, currentEvaluated.length);
    const roundedForOverlay = Math.round(currentProjected * 10) / 10;
    const overlaySummary = buildLineupOverlay(currentEvaluated, roundedForOverlay, options.scheduleByTeam);
    const syncFields = {
      resolvedCardCount: currentEvaluated.length,
      expectedCardCount: LINEUP_SIZE,
      unresolvedReason,
      overlaySummary,
      evaluatedEffectiveBySlug,
    };
    const focusFor = (swaps: LineupSwapSuggestion[]): EditFocusPoint[] =>
      buildEditFocusPoints({
        evaluated: currentEvaluated,
        swaps,
        unresolvedReason,
        currentStars,
        starCap,
        scheduleByTeam: options.scheduleByTeam,
        marketListings: options.marketListings,
        ownedPlayerSlugs,
        projectionSource: options.projectionSource,
        customProjectionsRaw: options.customProjectionsRaw,
        injuriesByName: options.injuriesByName,
        gamesPerTeam: options.gamesPerTeam,
        minInSeasonCards: entryScope === "in_season" ? Math.max(4, options.minInSeasonCards) : 0,
        maxPerTeam: options.maxPerTeam,
        excludeOut: options.excludeOut,
        excludeQuestionable: options.excludeQuestionable,
      });

    const roundedCurrent = Math.round(currentProjected * 10) / 10;
    const standing = entryBm
      ? estimateBenchmarkStanding(roundedCurrent, entryBm)
      : null;

    if (!optimal) {
      return {
        entry,
        inferredFormat,
        currentProjected: roundedCurrent,
        currentStars: Math.round(currentStars * 10) / 10,
        optimalProjected: null,
        potentialGain: 0,
        swaps: [],
        betterCaptainName,
        resolvedCardSlugs: Array.from(matchedSlugs),
        paidCutoffScore: entryBm?.paidCutoffScore ?? null,
        estRank: standing?.estRank,
        estTotalEntries: standing?.totalEntries,
        rewardWinRatePct: entryBm?.rewardWinRatePct,
        ...syncFields,
        editFocusPoints: focusFor([]),
      };
    }

    const currentSlugSet = matchedSlugs;
    const optSlugSet = new Set(optimal.slots.map((s) => s.evaluated.card.slug));

    const toRemove = currentEvaluated
      .filter((ev) => !optSlugSet.has(ev.card.slug))
      .sort((a, b) => a.effectiveScore - b.effectiveScore);
    const toAdd = optimal.slots
      .map((s) => s.evaluated)
      .filter((ev) => !currentSlugSet.has(ev.card.slug))
      .sort((a, b) => b.effectiveScore - a.effectiveScore);

    const pairCount = Math.min(toRemove.length, toAdd.length);
    const pairs: Array<{ out: EvaluatedLineupCard; in: EvaluatedLineupCard }> = [];
    for (let i = 0; i < pairCount; i += 1) {
      pairs.push({ out: toRemove[i], in: toAdd[i] });
    }
    const usedElsewhere = new Set<string>();
    for (const other of currentLineups) {
      if (other === entry) continue;
      for (const n of other.playerNames ?? []) usedElsewhere.add(normalizePlayerNameKey(n));
    }
    const swaps = explainLineupSwaps(pairs, {
      currentStars,
      starCap,
      usedElsewhere,
    });

    return {
      entry,
      inferredFormat,
      currentProjected: roundedCurrent,
      currentStars: Math.round(currentStars * 10) / 10,
      optimalProjected: optimal.totalScore,
      potentialGain:
        Math.round(Math.max(0, optimal.totalScore - currentProjected) * 10) / 10,
      swaps,
      starCap,
      currentOverCap: starCap !== null && currentStars > starCap + 1e-9,
      betterCaptainName,
      resolvedCardSlugs: Array.from(matchedSlugs),
      paidCutoffScore: entryBm?.paidCutoffScore ?? null,
      estRank: standing?.estRank,
      estTotalEntries: standing?.totalEntries,
      rewardWinRatePct: entryBm?.rewardWinRatePct,
      ...syncFields,
      editFocusPoints: focusFor(swaps),
    };
  });
}

export interface MutualCrossLineupSwap {
  lineupAIndex: number;
  lineupAName: string;
  cardFromA: EvaluatedLineupCard;
  lineupBIndex: number;
  lineupBName: string;
  cardFromB: EvaluatedLineupCard;
  lineupADelta: number;
  lineupBDelta: number;
  netGain: number;
  reason: string;
}

function scoreEvaluatedFive(
  cards: EvaluatedLineupCard[],
  captainBonusPct: number,
  captainSlug: string | null,
): number {
  let activeCaptainSlug = captainSlug;
  if (
    captainBonusPct > 0 &&
    (!activeCaptainSlug || !cards.some((ev) => ev.card.slug === activeCaptainSlug))
  ) {
    let best = cards[0];
    for (const ev of cards) {
      if (ev.effectiveScore > best.effectiveScore) best = ev;
    }
    activeCaptainSlug = best?.card.slug ?? null;
  }
  let total = 0;
  for (const ev of cards) {
    const mult =
      captainBonusPct > 0 && activeCaptainSlug === ev.card.slug
        ? 1 + captainBonusPct / 100
        : 1;
    total += ev.effectiveScore * mult;
  }
  return total;
}

function isLegalLineupFive(
  five: EvaluatedLineupCard[],
  target: ResolvedSubmittedEntry,
  maxPerTeam: number,
  excludeOut: boolean,
  excludeQuestionable: boolean,
): boolean {
  let totalStars = 0;
  let inSeasonCount = 0;
  const players = new Set<string>();
  for (const ev of five) {
    const c = ev.card;
    if (c.sealed) return false;
    if (target.entryRarity && c.rarity !== target.entryRarity) return false;
    if (!matchesAgeFilter(c.playerAge, target.ageFilter, c.playerSlug)) return false;
    if (excludeOut && ev.injuryStatus === "OUT") return false;
    if (
      excludeQuestionable &&
      (ev.injuryStatus === "QUESTIONABLE" ||
        ev.injuryStatus === "DAY_TO_DAY" ||
        ev.injuryStatus === "DOUBTFUL")
    ) {
      return false;
    }
    if (players.has(c.playerSlug)) return false;
    players.add(c.playerSlug);
    totalStars += c.starCost;
    if (c.inSeasonEligible) inSeasonCount += 1;
  }
  if (target.starCap !== null && totalStars > target.starCap + 1e-9) return false;
  if (inSeasonCount < target.minInSeasonRequired) return false;
  if (exceedsMaxPerTeam(five.map((ev) => ev.card), maxPerTeam)) return false;
  return true;
}

/**
 * Finds legal 2-opt 1-for-1 cross-lineup mutual swaps (Lineup A's X <-> Lineup B's Y)
 * that yield a net portfolio gain >= minNetGain while keeping both lineups legal.
 */
export function findMutualCrossLineupSwaps(
  cards: GalleryCard[],
  currentLineups: CurrentLineupEntry[],
  options: Omit<AutoBuildOptions, "format" | "maxLineups">,
  minNetGain = 2.5,
): MutualCrossLineupSwap[] {
  if (currentLineups.length < 2 || cards.length === 0) return [];
  const captainBonusPct = options.captainBonusPct ?? 0;
  const maxPerTeam =
    options.maxPerTeam === undefined ? defaultMaxPerTeam() : (options.maxPerTeam ?? 0);
  const { evalBySlug, evalList } = buildEvaluatedCardMap(cards, options);
  const resolved = currentLineups.map((entry) =>
    resolveSubmittedLineupEntry(entry, evalBySlug, evalList, options.minInSeasonCards),
  );

  const candidates: MutualCrossLineupSwap[] = [];
  for (let i = 0; i < resolved.length; i += 1) {
    const a = resolved[i];
    if (a.currentEvaluated.length !== 5) continue;
    const baseA = scoreEvaluatedFive(a.currentEvaluated, captainBonusPct, a.entry.captainCardSlug);

    for (let j = i + 1; j < resolved.length; j += 1) {
      const b = resolved[j];
      if (b.currentEvaluated.length !== 5) continue;
      const baseB = scoreEvaluatedFive(b.currentEvaluated, captainBonusPct, b.entry.captainCardSlug);

      for (let idxA = 0; idxA < a.currentEvaluated.length; idxA += 1) {
        const cardA = a.currentEvaluated[idxA];
        for (let idxB = 0; idxB < b.currentEvaluated.length; idxB += 1) {
          const cardB = b.currentEvaluated[idxB];
          if (cardA.card.slug === cardB.card.slug) continue;
          if (cardA.card.playerSlug === cardB.card.playerSlug) continue;

          const nextA = a.currentEvaluated.map((ev, k) => (k === idxA ? cardB : ev));
          const nextB = b.currentEvaluated.map((ev, k) => (k === idxB ? cardA : ev));

          if (
            !isLegalLineupFive(nextA, a, maxPerTeam, options.excludeOut, options.excludeQuestionable) ||
            !isLegalLineupFive(nextB, b, maxPerTeam, options.excludeOut, options.excludeQuestionable)
          ) {
            continue;
          }

          const capA =
            a.entry.captainCardSlug === cardA.card.slug ? cardB.card.slug : a.entry.captainCardSlug;
          const capB =
            b.entry.captainCardSlug === cardB.card.slug ? cardA.card.slug : b.entry.captainCardSlug;
          const nextScoreA = scoreEvaluatedFive(nextA, captainBonusPct, capA);
          const nextScoreB = scoreEvaluatedFive(nextB, captainBonusPct, capB);

          const lineupADelta = Math.round((nextScoreA - baseA) * 10) / 10;
          const lineupBDelta = Math.round((nextScoreB - baseB) * 10) / 10;
          const netGain = Math.round((nextScoreA + nextScoreB - baseA - baseB) * 10) / 10;
          if (netGain < minNetGain) continue;

          const aName = a.entry.leaderboardName || `Lineup #${i + 1}`;
          const bName = b.entry.leaderboardName || `Lineup #${j + 1}`;
          candidates.push({
            lineupAIndex: i,
            lineupAName: aName,
            cardFromA: cardA,
            lineupBIndex: j,
            lineupBName: bName,
            cardFromB: cardB,
            lineupADelta,
            lineupBDelta,
            netGain,
            reason: `Mutual swap unlocks +${netGain.toFixed(1)} net pts (${aName}: ${lineupADelta >= 0 ? "+" : ""}${lineupADelta.toFixed(1)} pts, ${bName}: ${lineupBDelta >= 0 ? "+" : ""}${lineupBDelta.toFixed(1)} pts) while keeping both lineups under cap & rules.`,
          });
        }
      }
    }
  }

  candidates.sort((x, y) => y.netGain - x.netGain);
  const picked: MutualCrossLineupSwap[] = [];
  const usedSlugs = new Set<string>();
  for (const item of candidates) {
    if (usedSlugs.has(item.cardFromA.card.slug) || usedSlugs.has(item.cardFromB.card.slug)) {
      continue;
    }
    usedSlugs.add(item.cardFromA.card.slug);
    usedSlugs.add(item.cardFromB.card.slug);
    picked.push(item);
    if (picked.length >= 3) break;
  }
  return picked;
}

export interface BudgetLineupSlotMeta {
  costCents: number;
  isOwned: boolean;
  isPrimaryOffer: boolean;
  saleType: "owned" | "instant_buy" | "auction";
  marketUrl: string;
}

export interface BudgetLineupPick extends SuggestedLineup {
  totalCostCents: number;
  remainingBudgetCents: number;
  marketBuysCount: number;
  slotCostBySlug: Record<string, BudgetLineupSlotMeta>;
}

export interface BudgetBuildOptions {
  format: LineupFormat;
  rarityFilter: CardRarity | "ALL";
  /** Optional explicit set of eligible rarities (e.g. `["super_rare", "unique"]` for Super Rare lobby). */
  allowedRarities?: CardRarity[] | "ALL";
  projectionSource: ProjectionSource;
  customProjectionsRaw: string;
  injuriesByName: Record<string, InjuryReportEntry>;
  gamesPerTeam: Record<string, number>;
  scheduleByTeam?: Record<string, TeamSlateSchedule>;
  avgMinutesByName?: Record<string, number>;
  usageBoostPctByTeam?: Record<string, number>;
  ageFilter?: LineupAgeFilter;
  excludeOut?: boolean;
  maxPerTeam?: number | null;
  budgetCents: number;
  includeOwned: boolean;
  inSeasonOnly: boolean;
  minInSeasonCards?: number;
  captainBonusPct?: number;
}

/** Games and injuries follow the player's current team, not the one printed on the card for sale. */
function bargainTeams(m: BargainListing): Pick<GalleryCard, "teamName" | "teamSlug" | "cardTeamName" | "cardTeamSlug"> {
  const current = m.playerTeamSlug === undefined ? (m.teamSlug ?? null) : m.playerTeamSlug;
  return {
    teamName: current === (m.teamSlug ?? null) ? m.teamName : nbaTeamName(current),
    teamSlug: current,
    cardTeamName: m.teamName,
    cardTeamSlug: m.teamSlug ?? null,
  };
}

/** Converts a scanned marketplace listing into a synthetic GalleryCard with full health/age fields. */
function bargainToSyntheticCard(m: BargainListing): GalleryCard {
  return {
    slug: m.cardSlug,
    rarity: m.rarity,
    seasonYear: m.seasonYear,
    inSeasonEligible: m.inSeasonEligible,
    grade: 1,
    powerMultiplier: m.inSeasonEligible ? 1.05 : 1.0,
    pictureUrl: m.pictureUrl ?? null,
    isFirstOwner: Boolean(m.isFirstOwnerEligible || m.isPrimaryOffer),
    ...bargainTeams(m),
    playerSlug: m.playerSlug,
    playerName: m.playerName,
    positions: m.positions,
    l10: m.l10,
    l5: m.l5,
    sorareClassicProjected: m.projected,
    sorareDailyProjected: m.dailyProjected ?? null,
    starCost: m.starCost,
    seasonGamesPlayed: m.seasonGamesPlayed,
    avgMinutes: m.avgMinutes,
    playerAge: m.playerAge ?? null,
  };
}

/**
 * Builds up to 2 optimal hybrid lineups (owned cards at €0 + live market deals within budget)
 * respecting both competition star/L10 caps and cash budget.
 */
export function buildBudgetLineups(
  ownedCards: GalleryCard[],
  marketListings: BargainListing[],
  options: BudgetBuildOptions,
): BudgetLineupPick[] {
  const customMap = parseCustomProjections(options.customProjectionsRaw);
  const captainBonusPct = options.captainBonusPct ?? 0;
  const targets = LINEUP_FORMAT_TARGETS[options.format];
  const minInSeason = options.minInSeasonCards ?? (options.inSeasonOnly ? 5 : 0);
  const ageFilter = options.ageFilter ?? "all";
  const evalExtra =
    options.avgMinutesByName || options.usageBoostPctByTeam
      ? {
          avgMinutesByName: options.avgMinutesByName,
          usageBoostPctByTeam: options.usageBoostPctByTeam,
        }
      : undefined;

  const slotCostBySlug: Record<string, BudgetLineupSlotMeta> = {};
  const candidateCards: GalleryCard[] = [];
  const seenPlayerCost = new Map<string, number>();

  if (options.includeOwned) {
    for (const c of ownedCards) {
      if (!isCardRarityEligible(c.rarity, options.rarityFilter, options.allowedRarities)) {
        continue;
      }
      if (minInSeason >= 5 && !c.inSeasonEligible) continue;
      if (!matchesAgeFilter(c.playerAge, ageFilter, c.playerSlug)) continue;
      if (c.sealed) continue;
      if (seenPlayerCost.has(c.playerSlug)) continue;
      seenPlayerCost.set(c.playerSlug, 0);
      slotCostBySlug[c.slug] = {
        costCents: 0,
        isOwned: true,
        isPrimaryOffer: Boolean(c.isFirstOwner),
        saleType: "owned",
        marketUrl: `https://sorare.com/nba/cards/${c.slug}`,
      };
      candidateCards.push(c);
    }
  }

  const affordableMarket = [...marketListings]
    .filter((m) => {
      if (m.priceCents === null || m.priceCents > options.budgetCents) {
        return false;
      }
      if (!isCardRarityEligible(m.rarity, options.rarityFilter, options.allowedRarities)) {
        return false;
      }
      if (minInSeason >= 5 && !m.inSeasonEligible) return false;
      if (m.seasonGamesPlayed === 0) return false;
      if (options.excludeOut !== false && isBargainInactiveOrOut(m)) return false;
      if (!matchesAgeFilter(m.playerAge, ageFilter, m.playerSlug)) return false;
      return true;
    })
    .sort((a, b) => (a.priceCents ?? 0) - (b.priceCents ?? 0));

  for (const m of affordableMarket) {
    if (m.priceCents === null) continue;
    const prevCost = seenPlayerCost.get(m.playerSlug);
    if (prevCost !== undefined && prevCost <= m.priceCents) continue;
    seenPlayerCost.set(m.playerSlug, m.priceCents);

    const syntheticCard = bargainToSyntheticCard(m);

    slotCostBySlug[m.cardSlug] = {
      costCents: m.priceCents,
      isOwned: false,
      isPrimaryOffer: Boolean(m.isPrimaryOffer),
      saleType: m.saleType,
      marketUrl: m.marketUrl,
    };
    candidateCards.push(syntheticCard);
  }

  const evaluated = candidateCards
    .map((card) =>
      evaluateCardForLineup(
        card,
        options.projectionSource,
        customMap,
        options.injuriesByName,
        options.gamesPerTeam,
        options.scheduleByTeam,
        evalExtra,
      ),
    )
    .filter((ev) => ev.injuryStatus !== "OUT" && ev.effectiveScore > 0)
    .sort((a, b) => b.effectiveScore - a.effectiveScore);

  const head = evaluated.slice(0, 32);
  const headSlugs = new Set(head.map((e) => e.card.slug));
  const cheapEnablers = evaluated
    .filter(
      (e) =>
        !headSlugs.has(e.card.slug) &&
        ((minInSeason > 0 && e.card.inSeasonEligible) ||
          e.card.starCost <= 2 ||
          (slotCostBySlug[e.card.slug]?.costCents ?? 999999) <= 250),
    )
    .slice(0, 12);
  const pool = [...head, ...cheapEnablers];

  const starCap = getFormatStarCap(options.format);
  const capLimit =
    starCap !== null ? starCap : options.format === "daily_120_mvp" ? 120 : null;
  const maxPerTeam =
    options.maxPerTeam === undefined ? defaultMaxPerTeam() : (options.maxPerTeam ?? 0);

  const picks: BudgetLineupPick[] = [];
  const usedSignatures = new Set<string>();

  for (let pass = 0; pass < 2; pass += 1) {
    if (pool.length < 5) break;
    let bestScore = -1;
    let bestCombo: EvaluatedLineupCard[] | null = null;
    const chosen: EvaluatedLineupCard[] = [];
    const usedPlayers = new Set<string>();
    const teamCounts = new Map<string, number>();

    const dfs = (
      startIdx: number,
      starSum: number,
      nonMvpL10: number,
      costSum: number,
      inSeasonSum: number,
      rawScoreSum: number,
    ) => {
      if (chosen.length === 5) {
        if (inSeasonSum < minInSeason) return;
        const sig = chosen
          .map((c) => c.card.slug)
          .sort()
          .join("|");
        if (usedSignatures.has(sig)) return;
        const maxEff = Math.max(...chosen.map((c) => c.effectiveScore));
        const total = rawScoreSum + maxEff * (captainBonusPct / 100);
        if (total > bestScore) {
          bestScore = total;
          bestCombo = [...chosen];
        }
        return;
      }

      const rem = 5 - chosen.length;
      if (pool.length - startIdx < rem) return;
      if (inSeasonSum + rem < minInSeason) return;

      let optimistic = rawScoreSum;
      let taken = 0;
      let optMax = 0;
      for (const item of chosen) {
        if (item.effectiveScore > optMax) optMax = item.effectiveScore;
      }
      for (let k = startIdx; k < pool.length && taken < rem; k += 1) {
        const item = pool[k];
        if (usedPlayers.has(item.card.playerSlug)) continue;
        optimistic += item.effectiveScore;
        if (item.effectiveScore > optMax) optMax = item.effectiveScore;
        taken += 1;
      }
      if (taken < rem) return;
      if (optimistic + optMax * (captainBonusPct / 100) <= bestScore) return;

      for (let i = startIdx; i <= pool.length - rem; i += 1) {
        const cand = pool[i];
        if (usedPlayers.has(cand.card.playerSlug)) continue;

        const teamSlug = cand.card.teamSlug;
        if (maxPerTeam > 0 && teamSlug && (teamCounts.get(teamSlug) ?? 0) >= maxPerTeam) {
          continue;
        }

        const candCost = slotCostBySlug[cand.card.slug]?.costCents ?? 0;
        if (costSum + candCost > options.budgetCents) continue;

        const nextStar = starSum + cand.card.starCost;
        if (starCap !== null && nextStar > starCap) {
          continue;
        }

        const nextL10 =
          options.format === "daily_120_mvp" && chosen.length > 0
            ? nonMvpL10 + (cand.card.l10 ?? 0)
            : nonMvpL10;
        if (options.format === "daily_120_mvp" && nextL10 > 120) continue;

        chosen.push(cand);
        usedPlayers.add(cand.card.playerSlug);
        if (teamSlug) teamCounts.set(teamSlug, (teamCounts.get(teamSlug) ?? 0) + 1);
        dfs(
          i + 1,
          nextStar,
          nextL10,
          costSum + candCost,
          inSeasonSum + (cand.card.inSeasonEligible ? 1 : 0),
          rawScoreSum + cand.effectiveScore,
        );
        chosen.pop();
        usedPlayers.delete(cand.card.playerSlug);
        if (teamSlug) teamCounts.set(teamSlug, (teamCounts.get(teamSlug) ?? 1) - 1);
      }
    };

    dfs(0, 0, 0, 0, 0, 0);
    if (!bestCombo) break;
    const picked = bestCombo as EvaluatedLineupCard[];
    const sig = picked
      .map((c) => c.card.slug)
      .sort()
      .join("|");
    usedSignatures.add(sig);

    const assigned = assignSlotLabels(picked, options.format, captainBonusPct);
    let totalCostCents = 0;
    let marketBuysCount = 0;
    const pickedMeta: Record<string, BudgetLineupSlotMeta> = {};

    for (const s of assigned.slots) {
      const meta = slotCostBySlug[s.evaluated.card.slug];
      if (meta) {
        pickedMeta[s.evaluated.card.slug] = meta;
        totalCostCents += meta.costCents;
        if (!meta.isOwned) marketBuysCount += 1;
      }
    }

    const variance = computeLineupVariance(assigned.slots, options.scheduleByTeam);
    const stdDev = Math.sqrt(variance);

    picks.push({
      rank: pass + 1,
      format: options.format,
      slots: assigned.slots,
      totalScore: assigned.totalScore,
      totalStars: assigned.totalStars,
      capUsed: assigned.capUsed,
      capLimit,
      inSeasonCount: assigned.slots.filter(
        (s) => s.evaluated.card.inSeasonEligible,
      ).length,
      hasInjuryRisk: assigned.slots.some(
        (s) => s.evaluated.injuryStatus !== "ACTIVE",
      ),
      stdDev: Math.round(stdDev * 100) / 100,
      variance: Math.round(variance * 100) / 100,
      odds: {
        essenceTarget: targets.essenceTarget,
        essencePct: Math.round(
          estimateWinProbability(
            assigned.totalScore,
            stdDev,
            targets.essenceTarget,
          ),
        ),
        tier1Target: targets.tier1Target,
        tier1Pct: Math.round(
          estimateWinProbability(
            assigned.totalScore,
            stdDev,
            targets.tier1Target,
          ),
        ),
        podiumTarget: targets.podiumTarget,
        podiumPct: Math.round(
          estimateWinProbability(
            assigned.totalScore,
            stdDev,
            targets.podiumTarget,
          ),
        ),
      },
      totalCostCents,
      remainingBudgetCents: Math.max(0, options.budgetCents - totalCostCents),
      marketBuysCount,
      slotCostBySlug: pickedMeta,
    });
  }

  return picks;
}

export interface VaultVsSellAdvice {
  action: "SEAL_VAULT" | "SELL_CASH" | "HOLD_DEPTH";
  vaultPoints: number;
  label: string;
  reason: string;
}

/** Cards below this L10 are bench depth; at or above it they still help Classic lineups. */
export const VAULT_BENCH_L10 = 18;

/** Minimum Instant Buy floor (cents) by rarity where selling beats sealing a bench card. */
export const VAULT_SELL_FLOOR_CENTS_BY_RARITY: Record<CardRarity, number> = {
  common: 250,
  limited: 250,
  rare: 1500,
  super_rare: 6000,
  unique: 25000,
};

export interface VaultAdviceContext {
  /** Card sits in an open / synced lineup (sealing would cancel it). */
  locked?: boolean;
  /** A better copy of the same player in the same scarcity is kept playable. */
  duplicate?: boolean;
}

/**
 * Seal vs sell vs keep for one card. Seals only spare duplicates and bench-level cards;
 * lineup players (in a lineup, In-Season, or L10 >= VAULT_BENCH_L10) are kept.
 */
export function evaluateVaultVsSellRoi(
  card: GalleryCard,
  context: VaultAdviceContext = {},
): VaultVsSellAdvice {
  // Sealing Points tier estimate (1/2/5/20/50/200); Sorare shows the exact value before sealing.
  const vaultPoints = estimateSealingPoints(card).sealingPoints;

  if (card.sealed) {
    return {
      action: "HOLD_DEPTH",
      vaultPoints,
      label: "🔒 Sealed",
      reason: "Already sealed in your Vault: not sellable or playable until unsealed (max 1 unseal per scarcity / 14 days).",
    };
  }

  const locked = context.locked === true || (card.openedLineupIds?.length ?? 0) > 0;
  if (locked || card.inSeasonEligible) {
    return {
      action: "HOLD_DEPTH",
      vaultPoints,
      label: "Active Roster",
      reason: locked
        ? "In one of your open lineups: keep it (sealing would cancel that lineup)."
        : "In-Season card eligible for In-Season competitions.",
    };
  }

  const l10 = card.l10 ?? 0;
  const askCents = card.lowestAskCents ?? 0;
  const sellFloorThresholdCents = VAULT_SELL_FLOOR_CENTS_BY_RARITY[card.rarity] ?? 250;
  if (askCents >= sellFloorThresholdCents && l10 < 28 && !context.duplicate) {
    return {
      action: "SELL_CASH",
      vaultPoints,
      label: "💶 Sell > Seal",
      reason: `Floor ${(askCents / 100).toFixed(2)} is worth more than +${vaultPoints} VP in the Vault.`,
    };
  }

  if (context.duplicate || l10 < VAULT_BENCH_L10) {
    return {
      action: "SEAL_VAULT",
      vaultPoints,
      label: `🔒 Seal (+${vaultPoints} VP)`,
      reason: context.duplicate
        ? "Spare copy: a better copy of this player stays playable."
        : `Bench-level card (L10 ${l10.toFixed(1)}): more useful as Vault points.`,
    };
  }

  return {
    action: "HOLD_DEPTH",
    vaultPoints,
    label: `+${vaultPoints} VP`,
    reason: `Lineup-useful (L10 ${l10.toFixed(1)}): keep for Classic lineups.`,
  };
}

export interface PortfolioSlateResult {
  lineups: SuggestedLineup[];
  totalProjectedPts: number;
  combinedEssenceScore: number;
  atLeastOneEssencePct: number;
  cardsUsedCount: number;
}

function permuteFormats(formats: LineupFormat[]): LineupFormat[][] {
  if (formats.length <= 1) return [formats];
  const out: LineupFormat[][] = [];
  for (let i = 0; i < formats.length; i += 1) {
    const rest = formats.filter((_, idx) => idx !== i);
    for (const sub of permuteFormats(rest)) {
      out.push([formats[i], ...sub]);
    }
  }
  return out;
}

/**
 * Jointly optimizes across multiple Sorare NBA competitions with zero overlapping cards
 * to maximize total combined Essence winning odds across the Gameweek slate.
 */
export function optimizeMultiCompetitionPortfolio(
  cards: GalleryCard[],
  options: Omit<
    AutoBuildOptions,
    "format" | "maxLineups" | "disjointAcrossLineups"
  >,
  formats: LineupFormat[] = [
    "champion_16",
    "contender_11",
    "arena_contender_12",
  ],
): PortfolioSlateResult {
  const uniqueFormats = formats.slice(0, 4);
  const orders = permuteFormats(uniqueFormats);

  let bestCombinedScore = -1;
  let bestMap = new Map<LineupFormat, SuggestedLineup>();

  for (const order of orders) {
    let remaining = [...cards];
    const chosenMap = new Map<LineupFormat, SuggestedLineup>();
    let combinedScore = 0;

    for (const fmt of order) {
      const built = generateTopLineups(remaining, {
        ...options,
        format: fmt,
        maxLineups: 1,
        disjointAcrossLineups: true,
      }).lineups[0];

      if (!built) continue;
      chosenMap.set(fmt, built);
      combinedScore += built.odds.essencePct * 1.5 + built.totalScore * 0.2;

      // Sorare (user-confirmed 2026-11-19): a card can't sit in two lineups of the same GW,
      // but a different card of the same player can go in another lineup.
      const usedCards = new Set(built.slots.map((s) => s.evaluated.card.slug));
      remaining = remaining.filter((c) => !usedCards.has(c.slug));
    }

    if (
      chosenMap.size > bestMap.size ||
      (chosenMap.size === bestMap.size && combinedScore > bestCombinedScore)
    ) {
      bestCombinedScore = combinedScore;
      bestMap = chosenMap;
    }
  }

  const orderedLineups = uniqueFormats
    .map((fmt) => bestMap.get(fmt))
    .filter((l): l is SuggestedLineup => Boolean(l))
    .map((l, idx) => ({ ...l, rank: idx + 1 }));

  const totalProjectedPts =
    Math.round(orderedLineups.reduce((s, l) => s + l.totalScore, 0) * 10) / 10;
  const missAllProb = orderedLineups.reduce(
    (prod, l) => prod * (1 - Math.max(0, Math.min(99, l.odds.essencePct)) / 100),
    1,
  );
  const atLeastOneEssencePct =
    orderedLineups.length > 0 ? Math.round((1 - missAllProb) * 100) : 0;

  return {
    lineups: orderedLineups,
    totalProjectedPts,
    combinedEssenceScore: Math.round(bestCombinedScore * 10) / 10,
    atLeastOneEssencePct,
    cardsUsedCount: orderedLineups.reduce((s, l) => s + l.slots.length, 0),
  };
}

export type LineupSeasonRule = "4_in_1_classic" | "5_in_season" | "any_season";
export type BuyAdvisorRankMode = "best_value" | "max_upgrade" | "quest_synergy";

export interface LineupBuyRecommendation {
  listing: BargainListing;
  slotTarget: "classic_slot" | "in_season_slot";
  replacesCardSlug: string;
  replacesPlayerName: string;
  replacesSlotLabel: LineupSlotPick["slotLabel"];
  replacesIsInSeason: boolean;
  projectedCandidateScore: number;
  deltaLineupPts: number;
  ptsGainPerEuro: number;
  newLineupScore: number;
  newTotalStars: number;
  advancesCollection: boolean;
  questSynergyLabels: string[];
  synergyScore: number;
  baseRewardPct?: number;
  newRewardPct?: number;
  deltaRewardPct?: number;
}

export interface DualLineupBuyRecommendations {
  classicSlotBuys: LineupBuyRecommendation[];
  inSeasonSlotBuys: LineupBuyRecommendation[];
  topOverallBuys: LineupBuyRecommendation[];
}

export interface RecommendLineupBuysOptions {
  format: LineupFormat;
  rarityFilter: CardRarity | "ALL";
  allowedRarities?: CardRarity[] | "ALL";
  seasonRule: LineupSeasonRule;
  rankMode: BuyAdvisorRankMode;
  maxPriceCents?: number | null;
  projectionSource: ProjectionSource;
  customProjectionsRaw: string;
  injuriesByName: Record<string, InjuryReportEntry>;
  gamesPerTeam: Record<string, number>;
  scheduleByTeam?: Record<string, TeamSlateSchedule>;
  avgMinutesByName?: Record<string, number>;
  usageBoostPctByTeam?: Record<string, number>;
  ageFilter?: LineupAgeFilter;
  benchmarks?: LeaderboardBenchmark[];
  benchmarkSeasonScope?: ContestScope;
  maxPerTeam?: number | null;
  excludeOut?: boolean;
  excludeQuestionable?: boolean;
  captainBonusPct?: number;
}

function resolveRewardCutoffForBuyAdvisor(
  format: LineupFormat,
  seasonRule: LineupSeasonRule,
  benchmarks?: LeaderboardBenchmark[],
  benchmarkSeasonScope?: ContestScope,
  ageFilter: LineupAgeFilter = "all",
): number {
  const scope: ContestScope =
    benchmarkSeasonScope ??
    (format === "arena_champion_15" || format === "arena_contender_12" || format === "uncapped"
      ? "arena"
      : seasonRule === "any_season"
        ? "classic"
        : "in_season");
  const bm = findBenchmarkForFormat(benchmarks, format, scope, ageFilter);
  const cut = bm?.paidCutoffScore;
  if (typeof cut === "number" && Number.isFinite(cut) && cut > 0) {
    return cut;
  }
  return LINEUP_FORMAT_TARGETS[format].essenceTarget;
}

/**
 * Recommends targeted market buys for both the 1 allowed Out-of-Season (Classic) slot
 * and In-Season slots on a given base lineup, ranked by value (+Pts/EUR), max upgrade, or quest synergy.
 */
export function recommendLineupMarketBuys(
  baseLineup: SuggestedLineup,
  ownedPlayerSlugs: Set<string>,
  collectionNeedSlugs: Set<string>,
  marketListings: BargainListing[],
  options: RecommendLineupBuysOptions,
): DualLineupBuyRecommendations {
  const customMap = parseCustomProjections(options.customProjectionsRaw);
  const captainBonusPct = options.captainBonusPct ?? 0;
  const ageFilter = options.ageFilter ?? "all";
  const evalExtra =
    options.avgMinutesByName || options.usageBoostPctByTeam
      ? {
          avgMinutesByName: options.avgMinutesByName,
          usageBoostPctByTeam: options.usageBoostPctByTeam,
        }
      : undefined;
  const minInSeason =
    options.seasonRule === "5_in_season"
      ? 5
      : options.seasonRule === "4_in_1_classic"
        ? 4
        : 0;
  const lineupPlayerSlugs = new Set(
    baseLineup.slots.map((s) => s.evaluated.card.playerSlug),
  );
  const rewardCutoff = resolveRewardCutoffForBuyAdvisor(
    options.format,
    options.seasonRule,
    options.benchmarks,
    options.benchmarkSeasonScope,
    ageFilter,
  );
  const baseVariance = computeLineupVariance(baseLineup.slots, options.scheduleByTeam);
  const baseRewardPct = Math.round(
    estimateWinProbability(baseLineup.totalScore, Math.sqrt(baseVariance), rewardCutoff),
  );

  const rawRecs: LineupBuyRecommendation[] = [];

  for (const m of marketListings) {
    if (m.priceCents === null || m.priceCents <= 0) continue;
    if (
      options.maxPriceCents !== undefined &&
      options.maxPriceCents !== null &&
      m.priceCents > options.maxPriceCents
    ) {
      continue;
    }
    if (!isCardRarityEligible(m.rarity, options.rarityFilter, options.allowedRarities)) {
      continue;
    }
    if (options.seasonRule === "5_in_season" && !m.inSeasonEligible) {
      continue;
    }
    if (m.seasonGamesPlayed === 0) continue;
    if (options.excludeOut !== false && isBargainInactiveOrOut(m)) continue;
    if (!matchesAgeFilter(m.playerAge, ageFilter, m.playerSlug)) continue;
    if (lineupPlayerSlugs.has(m.playerSlug) || ownedPlayerSlugs.has(m.playerSlug)) {
      continue;
    }

    const syntheticCard = bargainToSyntheticCard(m);

    const candEv = evaluateCardForLineup(
      syntheticCard,
      options.projectionSource,
      customMap,
      options.injuriesByName,
      options.gamesPerTeam,
      options.scheduleByTeam,
      evalExtra,
    );
    if (options.excludeOut !== false && candEv.injuryStatus === "OUT") continue;
    if (
      options.excludeQuestionable &&
      (candEv.injuryStatus === "QUESTIONABLE" ||
        candEv.injuryStatus === "DAY_TO_DAY" ||
        candEv.injuryStatus === "DOUBTFUL")
    ) {
      continue;
    }
    if (candEv.effectiveScore <= 0) continue;

    const maxPerTeam =
      options.maxPerTeam === undefined ? defaultMaxPerTeam() : (options.maxPerTeam ?? 0);
    let bestSlotRec: Omit<
      LineupBuyRecommendation,
      "ptsGainPerEuro" | "advancesCollection" | "questSynergyLabels" | "synergyScore"
    > | null = null;

    for (let idx = 0; idx < baseLineup.slots.length; idx += 1) {
      const targetSlot = baseLineup.slots[idx];
      const nextEvaluated = baseLineup.slots.map((s, i) =>
        i === idx ? candEv : s.evaluated,
      );

      if (exceedsMaxPerTeam(nextEvaluated.map((ev) => ev.card), maxPerTeam)) continue;

      const inSeasonCount = nextEvaluated.filter(
        (ev) => ev.card.inSeasonEligible,
      ).length;
      if (inSeasonCount < minInSeason) continue;

      const starCap = getFormatStarCap(options.format);
      const starSum = nextEvaluated.reduce(
        (sum, ev) => sum + ev.card.starCost,
        0,
      );
      if (starCap !== null && starSum > starCap) continue;

      const built = assignSlotLabels(
        nextEvaluated,
        options.format,
        captainBonusPct,
      );
      if (options.format === "daily_120_mvp" && built.capUsed > 120) continue;

      const deltaLineupPts =
        Math.round((built.totalScore - baseLineup.totalScore) * 10) / 10;
      if (deltaLineupPts < 0.5) continue;

      if (!bestSlotRec || deltaLineupPts > bestSlotRec.deltaLineupPts) {
        const newVariance = computeLineupVariance(built.slots, options.scheduleByTeam);
        const newRewardPct = Math.round(
          estimateWinProbability(built.totalScore, Math.sqrt(newVariance), rewardCutoff),
        );
        bestSlotRec = {
          listing: m,
          slotTarget: m.inSeasonEligible ? "in_season_slot" : "classic_slot",
          replacesCardSlug: targetSlot.evaluated.card.slug,
          replacesPlayerName: targetSlot.evaluated.card.playerName,
          replacesSlotLabel: targetSlot.slotLabel,
          replacesIsInSeason: targetSlot.evaluated.card.inSeasonEligible,
          projectedCandidateScore:
            Math.round(candEv.effectiveScore * 10) / 10,
          deltaLineupPts,
          newLineupScore: built.totalScore,
          newTotalStars: built.totalStars,
          baseRewardPct,
          newRewardPct,
          deltaRewardPct: newRewardPct - baseRewardPct,
        };
      }
    }

    if (!bestSlotRec) continue;
    const priceEuros = Math.max(0.25, m.priceCents / 100);
    const ptsGainPerEuro =
      Math.round((bestSlotRec.deltaLineupPts / priceEuros) * 10) / 10;
    const advancesCollection = collectionNeedSlugs.has(m.playerSlug);
    const questSynergyLabels = m.questLabels ?? [];
    const synergyScore =
      Math.round(
        (bestSlotRec.deltaLineupPts +
          (advancesCollection ? 8 : 0) +
          questSynergyLabels.length * 4 +
          (m.isFirstOwnerEligible ? 3 : 0)) *
          10,
      ) / 10;

    rawRecs.push({
      ...bestSlotRec,
      ptsGainPerEuro,
      advancesCollection,
      questSynergyLabels,
      synergyScore,
    });
  }

  const compareRecs = (a: LineupBuyRecommendation, b: LineupBuyRecommendation) => {
    if (options.rankMode === "max_upgrade") {
      if (b.deltaLineupPts !== a.deltaLineupPts) {
        return b.deltaLineupPts - a.deltaLineupPts;
      }
      return b.ptsGainPerEuro - a.ptsGainPerEuro;
    }
    if (options.rankMode === "quest_synergy") {
      if (b.synergyScore !== a.synergyScore) {
        return b.synergyScore - a.synergyScore;
      }
      return b.ptsGainPerEuro - a.ptsGainPerEuro;
    }
    if (b.ptsGainPerEuro !== a.ptsGainPerEuro) {
      return b.ptsGainPerEuro - a.ptsGainPerEuro;
    }
    return b.deltaLineupPts - a.deltaLineupPts;
  };

  const sorted = [...rawRecs].sort(compareRecs);
  return {
    classicSlotBuys: sorted
      .filter((r) => r.slotTarget === "classic_slot")
      .slice(0, 6),
    inSeasonSlotBuys: sorted
      .filter((r) => r.slotTarget === "in_season_slot")
      .slice(0, 6),
    topOverallBuys: sorted.slice(0, 8),
  };
}

export interface TwoCardComboSwapRecommendation {
  outPlayers: [string, string];
  outSlotLabels: [LineupSlotPick["slotLabel"], LineupSlotPick["slotLabel"]];
  inCards: [
    {
      playerName: string;
      starCost: number;
      isOwned: boolean;
      priceCents: number;
      marketUrl: string;
      inSeasonEligible: boolean;
      seasonYear: number;
    },
    {
      playerName: string;
      starCost: number;
      isOwned: boolean;
      priceCents: number;
      marketUrl: string;
      inSeasonEligible: boolean;
      seasonYear: number;
    },
  ];
  totalCostCents: number;
  deltaLineupPts: number;
  ptsGainPerEuro: number;
  newLineupScore: number;
  newTotalStars: number;
  baseRewardPct?: number;
  newRewardPct?: number;
  deltaRewardPct?: number;
}

/**
 * Finds 2-for-2 cap-reallocation combos (e.g., downgrading a medium card to a cheap low-★
 * enabler to unlock a high-ceiling superstar buy) when 1-for-1 swaps are star-capped.
 */
export function recommendTwoCardComboSwaps(
  baseLineup: SuggestedLineup,
  ownedCards: GalleryCard[],
  marketListings: BargainListing[],
  options: RecommendLineupBuysOptions,
): TwoCardComboSwapRecommendation[] {
  if (baseLineup.slots.length !== 5 || marketListings.length === 0) return [];

  const customMap = parseCustomProjections(options.customProjectionsRaw);
  const captainBonusPct = options.captainBonusPct ?? 0;
  const ageFilter = options.ageFilter ?? "all";
  const evalExtra =
    options.avgMinutesByName || options.usageBoostPctByTeam
      ? {
          avgMinutesByName: options.avgMinutesByName,
          usageBoostPctByTeam: options.usageBoostPctByTeam,
        }
      : undefined;
  const minInSeason =
    options.seasonRule === "5_in_season"
      ? 5
      : options.seasonRule === "4_in_1_classic"
        ? 4
        : 0;
  const rewardCutoff = resolveRewardCutoffForBuyAdvisor(
    options.format,
    options.seasonRule,
    options.benchmarks,
    options.benchmarkSeasonScope,
    ageFilter,
  );
  const baseVariance = computeLineupVariance(baseLineup.slots, options.scheduleByTeam);
  const baseRewardPct = Math.round(
    estimateWinProbability(baseLineup.totalScore, Math.sqrt(baseVariance), rewardCutoff),
  );

  const baseCardSlugs = new Set(baseLineup.slots.map((s) => s.evaluated.card.slug));
  const basePlayerSlugs = new Set(
    baseLineup.slots.map((s) => s.evaluated.card.playerSlug),
  );

  interface PoolCandidate {
    ev: EvaluatedLineupCard;
    isOwned: boolean;
    priceCents: number;
    marketUrl: string;
  }

  const byPlayerSlug = new Map<string, PoolCandidate>();

  for (const c of ownedCards) {
    if (baseCardSlugs.has(c.slug) || basePlayerSlugs.has(c.playerSlug)) continue;
    if (c.sealed) continue;
    if (!isCardRarityEligible(c.rarity, options.rarityFilter, options.allowedRarities)) continue;
    if (options.seasonRule === "5_in_season" && !c.inSeasonEligible) continue;
    if (!matchesAgeFilter(c.playerAge, ageFilter, c.playerSlug)) continue;
    const ev = evaluateCardForLineup(
      c,
      options.projectionSource,
      customMap,
      options.injuriesByName,
      options.gamesPerTeam,
      options.scheduleByTeam,
      evalExtra,
    );
    if (options.excludeOut !== false && ev.injuryStatus === "OUT") continue;
    if (
      options.excludeQuestionable &&
      (ev.injuryStatus === "QUESTIONABLE" ||
        ev.injuryStatus === "DAY_TO_DAY" ||
        ev.injuryStatus === "DOUBTFUL")
    ) {
      continue;
    }
    if (ev.effectiveScore <= 0) continue;
    if (!byPlayerSlug.has(c.playerSlug)) {
      byPlayerSlug.set(c.playerSlug, {
        ev,
        isOwned: true,
        priceCents: 0,
        marketUrl: `https://sorare.com/nba/cards/${c.slug}`,
      });
    }
  }

  for (const m of marketListings) {
    if (m.priceCents === null || m.priceCents <= 0) continue;
    if (
      options.maxPriceCents !== undefined &&
      options.maxPriceCents !== null &&
      m.priceCents > options.maxPriceCents
    ) {
      continue;
    }
    if (!isCardRarityEligible(m.rarity, options.rarityFilter, options.allowedRarities)) continue;
    if (options.seasonRule === "5_in_season" && !m.inSeasonEligible) continue;
    if (m.seasonGamesPlayed === 0) continue;
    if (options.excludeOut !== false && isBargainInactiveOrOut(m)) continue;
    if (!matchesAgeFilter(m.playerAge, ageFilter, m.playerSlug)) continue;
    if (basePlayerSlugs.has(m.playerSlug)) continue;
    const prev = byPlayerSlug.get(m.playerSlug);
    if (prev && (prev.isOwned || prev.priceCents <= m.priceCents)) continue;

    const synthetic = bargainToSyntheticCard(m);
    const ev = evaluateCardForLineup(
      synthetic,
      options.projectionSource,
      customMap,
      options.injuriesByName,
      options.gamesPerTeam,
      options.scheduleByTeam,
      evalExtra,
    );
    if (options.excludeOut !== false && ev.injuryStatus === "OUT") continue;
    if (
      options.excludeQuestionable &&
      (ev.injuryStatus === "QUESTIONABLE" ||
        ev.injuryStatus === "DAY_TO_DAY" ||
        ev.injuryStatus === "DOUBTFUL")
    ) {
      continue;
    }
    if (ev.effectiveScore <= 0) continue;
    byPlayerSlug.set(m.playerSlug, {
      ev,
      isOwned: false,
      priceCents: m.priceCents,
      marketUrl: m.marketUrl,
    });
  }

  const allCands = [...byPlayerSlug.values()].sort(
    (a, b) => b.ev.effectiveScore - a.ev.effectiveScore,
  );
  const topStars = allCands.slice(0, 12);
  const topSet = new Set(topStars.map((c) => c.ev.card.slug));
  const enablers = allCands
    .filter((c) => !topSet.has(c.ev.card.slug) && c.ev.card.starCost <= 2.0)
    .slice(0, 10);
  const pool = [...topStars, ...enablers];
  if (pool.length < 2) return [];

  const maxPerTeam =
    options.maxPerTeam === undefined ? defaultMaxPerTeam() : (options.maxPerTeam ?? 0);
  const results: TwoCardComboSwapRecommendation[] = [];

  for (let i = 0; i < 4; i += 1) {
    for (let j = i + 1; j < 5; j += 1) {
      const outA = baseLineup.slots[i];
      const outB = baseLineup.slots[j];
      const kept3 = baseLineup.slots
        .filter((_, idx) => idx !== i && idx !== j)
        .map((s) => s.evaluated);

      for (let a = 0; a < pool.length - 1; a += 1) {
        const candA = pool[a];
        for (let b = a + 1; b < pool.length; b += 1) {
          const candB = pool[b];
          if (candA.ev.card.playerSlug === candB.ev.card.playerSlug) continue;
          if (candA.isOwned && candB.isOwned) continue;

          const totalCostCents = candA.priceCents + candB.priceCents;
          if (
            options.maxPriceCents !== undefined &&
            options.maxPriceCents !== null &&
            totalCostCents > options.maxPriceCents
          ) {
            continue;
          }

          const combo5 = [...kept3, candA.ev, candB.ev];
          if (exceedsMaxPerTeam(combo5.map((ev) => ev.card), maxPerTeam)) continue;
          const inSeasonCount = combo5.filter(
            (ev) => ev.card.inSeasonEligible,
          ).length;
          if (inSeasonCount < minInSeason) continue;

          const starCap = getFormatStarCap(options.format);
          const starSum = combo5.reduce((s, ev) => s + ev.card.starCost, 0);
          if (starCap !== null && starSum > starCap) continue;

          const built = assignSlotLabels(
            combo5,
            options.format,
            captainBonusPct,
          );
          if (options.format === "daily_120_mvp" && built.capUsed > 120) {
            continue;
          }

          const deltaLineupPts =
            Math.round((built.totalScore - baseLineup.totalScore) * 10) / 10;
          if (deltaLineupPts < 2.0) continue;

          const ptsGainPerEuro =
            Math.round(
              (deltaLineupPts / Math.max(0.25, totalCostCents / 100)) * 10,
            ) / 10;
          const newVariance = computeLineupVariance(built.slots, options.scheduleByTeam);
          const newRewardPct = Math.round(
            estimateWinProbability(built.totalScore, Math.sqrt(newVariance), rewardCutoff),
          );

          results.push({
            outPlayers: [
              outA.evaluated.card.playerName,
              outB.evaluated.card.playerName,
            ],
            outSlotLabels: [outA.slotLabel, outB.slotLabel],
            inCards: [
              {
                playerName: candA.ev.card.playerName,
                starCost: candA.ev.card.starCost,
                isOwned: candA.isOwned,
                priceCents: candA.priceCents,
                marketUrl: candA.marketUrl,
                inSeasonEligible: candA.ev.card.inSeasonEligible,
                seasonYear: candA.ev.card.seasonYear,
              },
              {
                playerName: candB.ev.card.playerName,
                starCost: candB.ev.card.starCost,
                isOwned: candB.isOwned,
                priceCents: candB.priceCents,
                marketUrl: candB.marketUrl,
                inSeasonEligible: candB.ev.card.inSeasonEligible,
                seasonYear: candB.ev.card.seasonYear,
              },
            ],
            totalCostCents,
            deltaLineupPts,
            ptsGainPerEuro,
            newLineupScore: built.totalScore,
            newTotalStars: built.totalStars,
            baseRewardPct,
            newRewardPct,
            deltaRewardPct: newRewardPct - baseRewardPct,
          });
        }
      }
    }
  }

  results.sort((a, b) =>
    options.rankMode === "best_value"
      ? b.ptsGainPerEuro - a.ptsGainPerEuro ||
        b.deltaLineupPts - a.deltaLineupPts
      : b.deltaLineupPts - a.deltaLineupPts ||
        b.ptsGainPerEuro - a.ptsGainPerEuro,
  );

  const uniqueCombos: TwoCardComboSwapRecommendation[] = [];
  const seenPairs = new Set<string>();
  for (const r of results) {
    const sig = [r.inCards[0].playerName, r.inCards[1].playerName]
      .sort()
      .join("|");
    if (seenPairs.has(sig)) continue;
    seenPairs.add(sig);
    uniqueCombos.push(r);
    if (uniqueCombos.length >= 3) break;
  }

  return uniqueCombos;
}

const LEADERBOARD_RARITY_KEYS: Array<[string, CardRarity]> = [
  ["super_rare", "super_rare"],
  ["limited", "limited"],
  ["unique", "unique"],
  ["common", "common"],
  ["rare", "rare"],
];

export function rarityFromLeaderboardSlug(slug: string): CardRarity | null {
  const s = slug.toLowerCase();
  for (const [key, rarity] of LEADERBOARD_RARITY_KEYS) {
    if (s.includes(`_${key}_`) || s.endsWith(`_${key}`)) return rarity;
  }
  return null;
}

/**
 * Card slugs committed to the manager's synced (DOM or API) lineups this Game Week.
 * DOM-synced lineups often carry player names only, so names are matched to owned cards,
 * preferring the rarity of the lineup's competition (from Sorare's leaderboard slug) and
 * never assigning one card to two lineups.
 */
export function resolveSyncedLineupCardSlugs(
  currentLineups: CurrentLineupEntry[],
  cards: GalleryCard[],
): string[] {
  const owned = new Set(cards.map((c) => c.slug));
  const locked = new Set<string>();
  for (const entry of currentLineups) {
    for (const slug of entry.cardSlugs) {
      if (owned.has(slug)) locked.add(slug);
    }
  }
  for (const entry of currentLineups) {
    const rarity = rarityFromLeaderboardSlug(entry.leaderboardSlug);
    const alreadyBySlug = new Set(
      entry.cardSlugs
        .filter((s) => owned.has(s))
        .map((s) => normalizePlayerNameKey(cards.find((c) => c.slug === s)?.playerName ?? "")),
    );
    for (const name of entry.playerNames ?? []) {
      const key = normalizePlayerNameKey(name);
      if (!key || alreadyBySlug.has(key)) continue;
      const matches = cards
        .filter((c) => normalizePlayerNameKey(c.playerName) === key && !locked.has(c.slug))
        .sort((a, b) => {
          const ra = rarity && a.rarity === rarity ? 0 : 1;
          const rb = rarity && b.rarity === rarity ? 0 : 1;
          if (ra !== rb) return ra - rb;
          return (b.seasonYear ?? 0) - (a.seasonYear ?? 0);
        });
      if (matches[0]) locked.add(matches[0].slug);
    }
  }
  return Array.from(locked);
}

export interface ResolvedCurrentLineupTarget {
  lineup: SuggestedLineup;
  format: LineupFormat;
  seasonRule: LineupSeasonRule;
  seasonScope: ContestScope;
  label: string;
}

/**
 * Resolves a synced/submitted `CurrentLineupEntry` into a `SuggestedLineup` plus inferred
 * competition format/season rules so the Lineup Buy Advisor can recommend direct upgrades for it.
 */
export function buildSuggestedLineupFromCurrentEntry(
  entry: CurrentLineupEntry,
  cards: GalleryCard[],
  options: {
    projectionSource: ProjectionSource;
    customProjectionsRaw: string;
    injuriesByName: Record<string, InjuryReportEntry>;
    gamesPerTeam: Record<string, number>;
    scheduleByTeam?: Record<string, TeamSlateSchedule>;
    avgMinutesByName?: Record<string, number>;
    usageBoostPctByTeam?: Record<string, number>;
    benchmarks?: LeaderboardBenchmark[];
  },
): ResolvedCurrentLineupTarget | null {
  if (!cards.length) return null;
  const rarity = rarityFromLeaderboardSlug(entry.leaderboardSlug);
  const proCards = cards.filter((c) => c.rarity !== "common" && !c.sealed);
  const bySlug = new Map(proCards.map((c) => [c.slug, c]));

  const resolvedCards: GalleryCard[] = [];
  const usedSlugs = new Set<string>();

  for (const slug of entry.cardSlugs ?? []) {
    const matched = bySlug.get(slug);
    if (matched && !usedSlugs.has(matched.slug)) {
      resolvedCards.push(matched);
      usedSlugs.add(matched.slug);
    }
  }

  if (resolvedCards.length < 5 && (entry.playerNames?.length ?? 0) > 0) {
    const alreadyNames = new Set(resolvedCards.map((c) => normalizePlayerName(c.playerName)));
    for (const rawName of entry.playerNames ?? []) {
      if (resolvedCards.length >= 5) break;
      const key = normalizePlayerName(rawName);
      if (!key || alreadyNames.has(key)) continue;
      const matches = proCards
        .filter((c) => !usedSlugs.has(c.slug) && normalizePlayerName(c.playerName) === key)
        .sort((a, b) => {
          const ra = rarity && a.rarity === rarity ? 0 : 1;
          const rb = rarity && b.rarity === rarity ? 0 : 1;
          if (ra !== rb) return ra - rb;
          return (b.seasonYear ?? 0) - (a.seasonYear ?? 0);
        });
      if (matches[0]) {
        resolvedCards.push(matches[0]);
        usedSlugs.add(matches[0].slug);
        alreadyNames.add(key);
      }
    }
  }

  if (resolvedCards.length < 5) return null;

  const sigText = `${entry.leaderboardSlug} ${entry.name}`.toLowerCase();
  const isArena = sigText.includes("arena");
  const isChampion = sigText.includes("champion");
  const isUncapped = sigText.includes("uncapped");
  const isInSeason = /in.?season/.test(sigText);

  let format: LineupFormat = "contender_11";
  let seasonScope: ContestScope = isInSeason ? "in_season" : "classic";
  let seasonRule: LineupSeasonRule = isInSeason ? "4_in_1_classic" : "any_season";
  if (isArena && isChampion) {
    format = "arena_champion_15";
    seasonScope = "arena";
    seasonRule = "any_season";
  } else if (isArena) {
    format = "arena_contender_12";
    seasonScope = "arena";
    seasonRule = "any_season";
  } else if (isUncapped) {
    format = "uncapped";
    seasonScope = "classic";
    seasonRule = "any_season";
  } else if (isChampion) {
    format = "champion_16";
  }

  const customMap = parseCustomProjections(options.customProjectionsRaw);
  const evalExtra =
    options.avgMinutesByName || options.usageBoostPctByTeam
      ? {
          avgMinutesByName: options.avgMinutesByName,
          usageBoostPctByTeam: options.usageBoostPctByTeam,
        }
      : undefined;

  const evaluated = resolvedCards
    .slice(0, 5)
    .map((c) =>
      evaluateCardForLineup(
        c,
        options.projectionSource,
        customMap,
        options.injuriesByName,
        options.gamesPerTeam,
        options.scheduleByTeam,
        evalExtra,
      ),
    );
  const assigned = assignSlotLabels(evaluated, format, 0);
  const variance = computeLineupVariance(assigned.slots, options.scheduleByTeam);
  const stdDev = Math.sqrt(variance);

  const bm = findBenchmarkForFormat(options.benchmarks, format, seasonScope, "all");
  const targets = LINEUP_FORMAT_TARGETS[format];
  const essenceTarget =
    typeof bm?.paidCutoffScore === "number" && Number.isFinite(bm.paidCutoffScore) && bm.paidCutoffScore > 0
      ? bm.paidCutoffScore
      : targets.essenceTarget;
  const tier1Target =
    typeof bm?.top5Score === "number" && Number.isFinite(bm.top5Score) && bm.top5Score > 0
      ? bm.top5Score
      : targets.tier1Target;
  const podiumTarget =
    typeof bm?.top1Score === "number" && Number.isFinite(bm.top1Score) && bm.top1Score > 0
      ? bm.top1Score
      : targets.podiumTarget;

  const starCap = getFormatStarCap(format);
  const capLimit = starCap;

  return {
    lineup: {
      rank: 1,
      format,
      slots: assigned.slots,
      totalScore: assigned.totalScore,
      totalStars: assigned.totalStars,
      capUsed: assigned.capUsed,
      capLimit,
      inSeasonCount: assigned.slots.filter((s) => s.evaluated.card.inSeasonEligible).length,
      hasInjuryRisk: assigned.slots.some((s) => s.evaluated.injuryStatus !== "ACTIVE"),
      stdDev: Math.round(stdDev * 100) / 100,
      variance: Math.round(variance * 100) / 100,
      odds: {
        essenceTarget,
        essencePct: Math.round(estimateWinProbability(assigned.totalScore, stdDev, essenceTarget)),
        tier1Target,
        tier1Pct: Math.round(estimateWinProbability(assigned.totalScore, stdDev, tier1Target)),
        podiumTarget,
        podiumPct: Math.round(estimateWinProbability(assigned.totalScore, stdDev, podiumTarget)),
      },
    },
    format,
    seasonRule,
    seasonScope,
    label: entry.name || `${format} lineup`,
  };
}

// ---------------------------------------------------------------------------
// Focus strength grading (Feature #9)
// ---------------------------------------------------------------------------

export type FocusGrade = "A+" | "A" | "B+" | "B" | "C" | "D" | "F";
export type FocusPositionKey = "G" | "F" | "C";

export interface FocusPositionNote {
  position: FocusPositionKey;
  label: "Guard" | "Forward" | "Center";
  bestOwnedPlayer: string | null;
  bestOwnedScore: number;
  reason: string;
}

export interface FocusBargainTarget {
  playerName: string;
  cardSlug: string;
  position: FocusPositionKey;
  projected: number;
  starCost: number;
  priceCents: number | null;
  ptsPerEuro: number | null;
  marketUrl: string;
}

export interface FocusReplacement {
  outPlayer: string | null;
  inPlayer: string;
  cardSlug: string;
  position: FocusPositionKey;
  gainPts: number;
  starCost: number;
  priceCents: number | null;
  reason: string;
  marketUrl: string;
}

export interface FocusStrengthAnalysis {
  format: LineupFormat;
  grade: FocusGrade;
  /** Tailwind-friendly tone name for the grade badge. */
  colorTone: "emerald" | "green" | "lime" | "amber" | "orange" | "rose" | "red";
  /** Best owned lineup score divided by the field's reward cutoff. */
  scoreRatioToCut: number;
  bestOwnedScore: number;
  cutScore: number;
  missingPositions: FocusPositionNote[];
  weakPositions: FocusPositionNote[];
  bargainTargetsByPosition: Record<FocusPositionKey, FocusBargainTarget[]>;
  topReplacements: FocusReplacement[];
  /** Best legal lineup from owned + all listed cards, ignoring price ("budget is no issue"). */
  uncappedDreamLineup: {
    totalScore: number;
    totalStars: number;
    totalCostCents: number;
    slots: Array<{ playerName: string; cardSlug: string; owned: boolean; projected: number }>;
  } | null;
  summary: string;
}

const FOCUS_POSITIONS: Array<{ key: FocusPositionKey; label: FocusPositionNote["label"]; nba: NbaPosition }> = [
  { key: "G", label: "Guard", nba: "basketball_guard" },
  { key: "F", label: "Forward", nba: "basketball_forward" },
  { key: "C", label: "Center", nba: "basketball_center" },
];

const GRADE_STEPS: Array<{ min: number; grade: FocusGrade; tone: FocusStrengthAnalysis["colorTone"] }> = [
  { min: 1.25, grade: "A+", tone: "emerald" },
  { min: 1.15, grade: "A", tone: "green" },
  { min: 1.05, grade: "B+", tone: "lime" },
  { min: 0.95, grade: "B", tone: "amber" },
  { min: 0.85, grade: "C", tone: "orange" },
  { min: 0.7, grade: "D", tone: "rose" },
  { min: -Infinity, grade: "F", tone: "red" },
];

function gradeForRatio(ratio: number): { grade: FocusGrade; tone: FocusStrengthAnalysis["colorTone"] } {
  const step = GRADE_STEPS.find((s) => ratio >= s.min) ?? GRADE_STEPS[GRADE_STEPS.length - 1];
  return { grade: step.grade, tone: step.tone };
}

function scopeForFormat(
  format: LineupFormat,
  options: { benchmarkSeasonScope?: ContestScope; minInSeasonCards: number; inSeasonOnly: boolean },
): ContestScope {
  if (format === "arena_champion_15" || format === "arena_contender_12" || format === "uncapped") {
    return "arena";
  }
  return (
    options.benchmarkSeasonScope ??
    (options.inSeasonOnly || options.minInSeasonCards >= 4 ? "in_season" : "classic")
  );
}

/**
 * Rates how strong the manager's cards are for one lineup focus (format) against the
 * field's reward cutoff, and lists what would make it stronger. Stays short when the
 * focus is already strong (grade A / A+: no weak spots, at most 3 replacements).
 */
export function analyzeFocusStrength(
  cards: GalleryCard[],
  options: Omit<AutoBuildOptions, "format" | "maxLineups"> & { format?: LineupFormat },
  marketListings: BargainListing[] = [],
  currentLineups: CurrentLineupEntry[] = [],
): FocusStrengthAnalysis {
  const format = options.format ?? "contender_11";
  const starCap = getFormatStarCap(format);
  const lockedSlugs = options.excludeSubmittedCards
    ? resolveSyncedLineupCardSlugs(currentLineups, cards)
    : [];
  const buildOptions: AutoBuildOptions = {
    ...options,
    format,
    maxLineups: 1,
    excludedCardSlugs: [...(options.excludedCardSlugs ?? []), ...lockedSlugs],
  };
  const built = generateTopLineups(cards, buildOptions);
  const best = built.lineups[0] ?? null;
  const pool = built.evaluatedPool;

  // Without an explicit scope, grade against the best contest this lineup can enter:
  // In-Season (softer field) when it holds >= 4 In-Season cards, otherwise Classic.
  const scope: ContestScope = options.benchmarkSeasonScope
    ? options.benchmarkSeasonScope
    : scopeForFormat(format, options) === "arena"
      ? "arena"
      : best && best.inSeasonCount >= 4
        ? "in_season"
        : "classic";

  const bm = findBenchmarkForFormat(options.benchmarks, format, scope, options.ageFilter ?? "all");
  const cutCandidate = bm?.paidCutoffScore;
  const cutScore =
    typeof cutCandidate === "number" && Number.isFinite(cutCandidate) && cutCandidate > 0
      ? cutCandidate
      : LINEUP_FORMAT_TARGETS[format].essenceTarget;
  const bestOwnedScore = best?.totalScore ?? 0;
  const scoreRatioToCut = Math.round((bestOwnedScore / cutScore) * 1000) / 1000;
  const { grade, tone } = gradeForRatio(scoreRatioToCut);
  const strong = grade === "A+" || grade === "A";

  // Positions: missing = no eligible card; weak = best card far below a cut-level slot.
  const slotTarget = cutScore / 5;
  const missingPositions: FocusPositionNote[] = [];
  const weakPositions: FocusPositionNote[] = [];
  for (const pos of FOCUS_POSITIONS) {
    const atPos = pool
      .filter((ev) => ev.card.positions.includes(pos.nba))
      .sort((a, b) => b.effectiveScore - a.effectiveScore);
    const top = atPos[0] ?? null;
    if (!top) {
      missingPositions.push({
        position: pos.key,
        label: pos.label,
        bestOwnedPlayer: null,
        bestOwnedScore: 0,
        reason: `No eligible ${pos.label} card for ${format}.`,
      });
    } else if (!strong && top.effectiveScore < slotTarget * 0.5) {
      weakPositions.push({
        position: pos.key,
        label: pos.label,
        bestOwnedPlayer: top.card.playerName,
        bestOwnedScore: Math.round(top.effectiveScore * 10) / 10,
        reason: `Best ${pos.label} (${top.card.playerName}) projects ${top.effectiveScore.toFixed(1)} pts vs ~${slotTarget.toFixed(0)} needed per slot to reach the cut.`,
      });
    }
  }

  // Market targets the manager does not already own, filtered to the focus rules and health.
  const ageFilter = options.ageFilter ?? "all";
  const ownedPlayers = new Set(cards.map((c) => c.playerSlug));
  const eligibleListings = marketListings.filter((l) => {
    if (ownedPlayers.has(l.playerSlug)) return false;
    if (!isCardRarityEligible(l.rarity, options.rarityFilter, options.allowedRarities)) return false;
    if (options.inSeasonOnly && !l.inSeasonEligible) return false;
    if (starCap !== null && l.starCost > starCap) return false;
    if (l.seasonGamesPlayed === 0) return false;
    if (options.excludeOut !== false) {
      if (isBargainInactiveOrOut(l)) return false;
      const inj = options.injuriesByName[normalizePlayerName(l.playerName)];
      if (inj?.status === "OUT" || inj?.status === "DOUBTFUL") return false;
    }
    if (!matchesAgeFilter(l.playerAge, ageFilter, l.playerSlug)) return false;
    return true;
  });
  const listingProjection = (l: BargainListing) => l.projected ?? l.l5 ?? l.l10;
  const bargainTargetsByPosition: Record<FocusPositionKey, FocusBargainTarget[]> = { G: [], F: [], C: [] };
  for (const pos of FOCUS_POSITIONS) {
    bargainTargetsByPosition[pos.key] = eligibleListings
      .filter((l) => l.positions.includes(pos.nba))
      .map((l) => {
        const projected = listingProjection(l);
        const euros = l.priceCents !== null && l.priceCents > 0 ? l.priceCents / 100 : null;
        return {
          playerName: l.playerName,
          cardSlug: l.cardSlug,
          position: pos.key,
          projected: Math.round(projected * 10) / 10,
          starCost: l.starCost,
          priceCents: l.priceCents,
          ptsPerEuro: euros ? Math.round((projected / euros) * 10) / 10 : null,
          marketUrl: l.marketUrl,
        };
      })
      .sort((a, b) => (b.ptsPerEuro ?? 0) - (a.ptsPerEuro ?? 0) || b.projected - a.projected)
      .slice(0, 3);
  }

  // Replacements: market cards that beat a current slot (or fill a missing position) within the cap.
  const replacements: FocusReplacement[] = [];
  if (best) {
    for (const slot of best.slots) {
      const slotPositions = slot.evaluated.card.positions;
      for (const l of eligibleListings) {
        if (!l.positions.some((p) => slotPositions.includes(p))) continue;
        const newStars = best.totalStars - slot.evaluated.card.starCost + l.starCost;
        if (starCap !== null && newStars > starCap + 1e-9) continue;
        const gain = listingProjection(l) - slot.slotScore;
        if (gain <= 0.5) continue;
        const pos = FOCUS_POSITIONS.find((p) => l.positions.includes(p.nba))?.key ?? "F";
        replacements.push({
          outPlayer: slot.evaluated.card.playerName,
          inPlayer: l.playerName,
          cardSlug: l.cardSlug,
          position: pos,
          gainPts: Math.round(gain * 10) / 10,
          starCost: l.starCost,
          priceCents: l.priceCents,
          reason: `${l.playerName} projects ${listingProjection(l).toFixed(1)} vs ${slot.evaluated.card.playerName} ${slot.slotScore.toFixed(1)} (+${gain.toFixed(1)}), lineup ${newStars}${starCap !== null ? `/${starCap}` : ""}★.`,
          marketUrl: l.marketUrl,
        });
      }
    }
  }
  for (const missing of missingPositions) {
    for (const t of bargainTargetsByPosition[missing.position]) {
      replacements.push({
        outPlayer: null,
        inPlayer: t.playerName,
        cardSlug: t.cardSlug,
        position: missing.position,
        gainPts: t.projected,
        starCost: t.starCost,
        priceCents: t.priceCents,
        reason: `Fills your missing ${missing.label} slot (${t.projected.toFixed(1)} pts projected).`,
        marketUrl: t.marketUrl,
      });
    }
  }
  const seenIn = new Set<string>();
  const topReplacements = replacements
    .sort((a, b) => b.gainPts - a.gainPts)
    .filter((r) => {
      if (seenIn.has(r.cardSlug)) return false;
      seenIn.add(r.cardSlug);
      return true;
    })
    .slice(0, strong ? 3 : 5);

  // Dream lineup: owned + every listing at any price, still within the star cap.
  const dreamCards = cards.filter((c) => matchesAgeFilter(c.playerAge, ageFilter, c.playerSlug));
  const dreamListings = eligibleListings;
  const dream = buildBudgetLineups(dreamCards, dreamListings, {
    format,
    rarityFilter: options.rarityFilter,
    allowedRarities: options.allowedRarities,
    projectionSource: options.projectionSource,
    customProjectionsRaw: options.customProjectionsRaw,
    injuriesByName: options.injuriesByName,
    gamesPerTeam: options.gamesPerTeam,
    scheduleByTeam: options.scheduleByTeam,
    avgMinutesByName: options.avgMinutesByName,
    usageBoostPctByTeam: options.usageBoostPctByTeam,
    ageFilter,
    excludeOut: options.excludeOut,
    maxPerTeam: options.maxPerTeam,
    budgetCents: Number.MAX_SAFE_INTEGER,
    includeOwned: true,
    inSeasonOnly: options.inSeasonOnly,
    minInSeasonCards: options.minInSeasonCards,
  })[0];
  const uncappedDreamLineup = dream
    ? {
        totalScore: dream.totalScore,
        totalStars: dream.totalStars,
        totalCostCents: dream.totalCostCents,
        slots: dream.slots.map((s) => ({
          playerName: s.evaluated.card.playerName,
          cardSlug: s.evaluated.card.slug,
          owned: dream.slotCostBySlug[s.evaluated.card.slug]?.isOwned ?? false,
          projected: Math.round(s.slotScore * 10) / 10,
        })),
      }
    : null;

  const summary = best
    ? `${grade}: best lineup ${bestOwnedScore.toFixed(1)} pts vs ~${Math.round(cutScore)} cut (${Math.round(scoreRatioToCut * 100)}%).`
    : `${grade}: no legal 5-card lineup from your cards yet.`;

  return {
    format,
    grade,
    colorTone: tone,
    scoreRatioToCut,
    bestOwnedScore,
    cutScore,
    missingPositions,
    weakPositions,
    bargainTargetsByPosition,
    topReplacements,
    uncappedDreamLineup,
    summary,
  };
}

// ---------------------------------------------------------------------------
// Synced-lineup edit focus & overlay (Feature #6)
// ---------------------------------------------------------------------------

export type EditFocusKind = "swap" | "buy" | "injury" | "schedule" | "boost" | "note";

export interface EditFocusPoint {
  kind: EditFocusKind;
  playerName: string | null;
  text: string;
}

export interface LineupOverlaySummary {
  /** Average power bonus (%) across the resolved cards. */
  totalBoostPct: number;
  /** 10th-percentile lineup score (normal model, see entryEvMath.ts). */
  p10Floor: number;
  /** 90th-percentile lineup score. */
  p90Ceiling: number;
  riskFlags: string[];
  upsideFlags: string[];
}

const P10_Z = 1.2816;
export const LINEUP_SIZE = 5;

function describeInjury(status: InjuryStatus): string {
  switch (status) {
    case "OUT":
      return "OUT";
    case "DOUBTFUL":
      return "Doubtful";
    case "QUESTIONABLE":
      return "Questionable";
    case "DAY_TO_DAY":
      return "GTD (day-to-day)";
    default:
      return "Active";
  }
}

export function buildUnresolvedReason(
  entry: CurrentLineupEntry,
  resolvedCount: number,
): string | undefined {
  if (resolvedCount >= LINEUP_SIZE) return undefined;
  const listed = new Set(entry.cardSlugs).size;
  const named = (entry.playerNames ?? []).length;
  if (listed === 0 && named === 0) {
    return "Synced lineup has no cards (empty or not yet filled on Sorare).";
  }
  const duplicates = entry.cardSlugs.length - listed;
  const missing = LINEUP_SIZE - resolvedCount;
  const dupNote = duplicates > 0 ? ` ${duplicates} duplicate card id(s) were ignored.` : "";
  return `${missing} of ${LINEUP_SIZE} cards not found in your gallery (sold, not owned, or name mismatch); showing ${resolvedCount}/${LINEUP_SIZE}.${dupNote}`;
}

export function buildLineupOverlay(
  evaluated: EvaluatedLineupCard[],
  projected: number,
  scheduleByTeam: Record<string, TeamSlateSchedule> | undefined,
): LineupOverlaySummary {
  const boosts = evaluated.map((ev) => ((ev.card.powerMultiplier ?? 1) - 1) * 100);
  const totalBoostPct =
    boosts.length > 0 ? Math.round((boosts.reduce((a, b) => a + b, 0) / boosts.length) * 10) / 10 : 0;
  const sd = lineupStdDev(
    evaluated.map((ev) => ({ projectedScore: ev.effectiveScore, teamSlug: ev.card.teamSlug })),
  );
  const riskFlags: string[] = [];
  const upsideFlags: string[] = [];
  for (const ev of evaluated) {
    const name = ev.card.playerName;
    const sched = scheduleByTeam?.[ev.card.teamSlug ?? ""];
    if (ev.injuryStatus !== "ACTIVE") {
      riskFlags.push(`${name}: ${describeInjury(ev.injuryStatus)}`);
    }
    if (isInactiveThisSeason(ev.card)) {
      riskFlags.push(`${name}: no NBA games this season`);
      continue;
    }
    if (ev.gamesInSlate === 0) riskFlags.push(`${name}: 0G (no game this slate)`);
    if (sched?.hasBackToBack) riskFlags.push(`${name}: B2B (rest risk)`);
    if (ev.gamesInSlate >= 2) upsideFlags.push(`${name}: ${ev.gamesInSlate}G slate`);
    const { l5, l10 } = ev.allSources;
    if (l5 !== null && l10 !== null && l10 > 0 && l5 >= l10 * 1.15) {
      upsideFlags.push(`${name}: hot form (L5 ${l5.toFixed(1)} vs L10 ${l10.toFixed(1)})`);
    }
  }
  return {
    totalBoostPct,
    p10Floor: Math.round(Math.max(0, projected - P10_Z * sd) * 10) / 10,
    p90Ceiling: Math.round((projected + P10_Z * sd) * 10) / 10,
    riskFlags,
    upsideFlags,
  };
}

export function buildEditFocusPoints(args: {
  evaluated: EvaluatedLineupCard[];
  swaps: LineupSwapSuggestion[];
  unresolvedReason: string | undefined;
  currentStars: number;
  starCap: number | null;
  scheduleByTeam: Record<string, TeamSlateSchedule> | undefined;
  marketListings: BargainListing[] | undefined;
  ownedPlayerSlugs: Set<string>;
  projectionSource?: ProjectionSource;
  customProjectionsRaw?: string;
  injuriesByName?: Record<string, InjuryReportEntry>;
  gamesPerTeam?: Record<string, number>;
  minInSeasonCards?: number;
  maxPerTeam?: number | null;
  excludeOut?: boolean;
  excludeQuestionable?: boolean;
}): EditFocusPoint[] {
  const points: EditFocusPoint[] = [];
  if (args.unresolvedReason) {
    points.push({ kind: "note", playerName: null, text: args.unresolvedReason });
  }
  for (const s of args.swaps) {
    points.push({
      kind: "swap",
      playerName: s.outPlayer,
      text: `Swap ${s.outPlayer} → ${s.inPlayer} (${s.deltaPts >= 0 ? "+" : ""}${s.deltaPts.toFixed(1)} pts): ${s.reason}`,
    });
  }
  for (const ev of args.evaluated) {
    const name = ev.card.playerName;
    if (ev.injuryStatus !== "ACTIVE") {
      const comment = ev.injury?.comment ? ` ${ev.injury.comment}` : "";
      points.push({
        kind: "injury",
        playerName: name,
        text:
          ev.injuryStatus === "OUT"
            ? `${name} is OUT: replace before lock.${comment}`
            : `${name} is ${describeInjury(ev.injuryStatus)}: check status before lock.${comment}`,
      });
    }
    if (ev.gamesInSlate === 0) {
      points.push({ kind: "schedule", playerName: name, text: `${name} has no game (0G) this slate: replace.` });
    }
    const sched = args.scheduleByTeam?.[ev.card.teamSlug ?? ""];
    if (sched?.hasBackToBack) {
      points.push({
        kind: "schedule",
        playerName: name,
        text: `${name}: ${sched.abbr} on a B2B (${ev.gamesInSlate}G); watch rest notes.`,
      });
    } else if (ev.gamesInSlate >= 2) {
      points.push({ kind: "schedule", playerName: name, text: `${name}: ${ev.gamesInSlate}G slate boost.` });
    }
    if ((ev.card.powerMultiplier ?? 1) > 1.0001) {
      points.push({
        kind: "boost",
        playerName: name,
        text: `${name}: +${(((ev.card.powerMultiplier ?? 1) - 1) * 100).toFixed(0)}% card power bonus.`,
      });
    }
  }
  // One buy idea: the best Instant Buy listing that beats the weakest card under all lineup rules.
  const weakest = [...args.evaluated].sort((a, b) => a.effectiveScore - b.effectiveScore)[0];
  if (weakest && args.marketListings && args.marketListings.length > 0) {
    const customMap = parseCustomProjections(args.customProjectionsRaw ?? "");
    const projectionSource = args.projectionSource ?? "blended_smart";
    const injuriesByName = args.injuriesByName ?? {};
    const gamesPerTeam = args.gamesPerTeam ?? {};
    const minInSeason = args.minInSeasonCards ?? 0;
    const maxPerTeam =
      args.maxPerTeam === undefined ? defaultMaxPerTeam() : (args.maxPerTeam ?? 0);
    const keptCards = args.evaluated.filter((e) => e.card.slug !== weakest.card.slug);

    const pick = args.marketListings
      .filter((l) => {
        if (l.saleType !== "instant_buy") return false;
        if (args.ownedPlayerSlugs.has(l.playerSlug)) return false;
        if (keptCards.some((k) => k.card.playerSlug === l.playerSlug)) return false;
        if (
          args.starCap !== null &&
          args.currentStars - weakest.card.starCost + l.starCost > args.starCap + 1e-9
        ) {
          return false;
        }
        return true;
      })
      .map((l) => {
        const synthetic: GalleryCard = {
          slug: l.cardSlug,
          rarity: l.rarity,
          seasonYear: l.seasonYear,
          inSeasonEligible: l.inSeasonEligible,
          grade: 1,
          powerMultiplier: l.inSeasonEligible ? 1.05 : 1.0,
          pictureUrl: l.pictureUrl ?? null,
          isFirstOwner: Boolean(l.isFirstOwnerEligible || l.isPrimaryOffer),
          ...bargainTeams(l),
          playerSlug: l.playerSlug,
          playerName: l.playerName,
          positions: l.positions,
          l10: l.l10,
          l5: l.l5,
          sorareClassicProjected: l.projected,
          sorareDailyProjected: null,
          starCost: l.starCost,
        };
        const ev = evaluateCardForLineup(
          synthetic,
          projectionSource,
          customMap,
          injuriesByName,
          gamesPerTeam,
          args.scheduleByTeam,
        );
        return { l, ev, gain: ev.effectiveScore - weakest.effectiveScore };
      })
      .filter(({ ev, gain }) => {
        if (args.excludeOut !== false && ev.injuryStatus === "OUT") return false;
        if (
          args.excludeQuestionable &&
          (ev.injuryStatus === "QUESTIONABLE" ||
            ev.injuryStatus === "DAY_TO_DAY" ||
            ev.injuryStatus === "DOUBTFUL")
        ) {
          return false;
        }
        if (ev.gamesInSlate === 0 || ev.effectiveScore <= 0) return false;
        const nextCards = [...keptCards.map((k) => k.card), ev.card];
        if (exceedsMaxPerTeam(nextCards, maxPerTeam)) return false;
        if (minInSeason > 0) {
          const inSeasonCount = nextCards.filter((c) => c.inSeasonEligible).length;
          if (inSeasonCount < minInSeason) return false;
        }
        return gain > 0.5;
      })
      .sort((a, b) => b.gain - a.gain)[0];
    if (pick) {
      const sym = pick.l.currency === "USD" ? "$" : "€";
      const price =
        pick.l.priceCents !== null ? ` for ${sym}${(pick.l.priceCents / 100).toFixed(2)}` : "";
      points.push({
        kind: "buy",
        playerName: pick.l.playerName,
        text: `Buy target: ${pick.l.playerName}${price} (Instant Buy) to replace ${weakest.card.playerName} (+${pick.gain.toFixed(1)} pts, ${pick.l.starCost}★).`,
      });
    }
  }
  if (points.length === 0) {
    points.push({ kind: "note", playerName: null, text: "No edits needed: this lineup is at or near your best." });
  }
  return points;
}

// ---------------------------------------------------------------------------
// Competition entry limits (Feature #5)
// ---------------------------------------------------------------------------

export const ARENA_SUGGESTED_ENTRIES = 5;

export interface CompetitionEntryLimitQuery {
  format: LineupFormat;
  rarity: CardRarity;
  seasonScope: "in_season" | "classic" | "arena";
}

/**
 * Max lineups the manager can enter in one competition, read live from Sorare (shared/gameRules.ts).
 */
export function getCompetitionEntryLimit(query: CompetitionEntryLimitQuery): number {
  if (query.format === "daily_120_mvp" || query.rarity === "common") return 1;
  const rule = findCompetitionRule({ format: query.format, scope: query.seasonScope, rarity: query.rarity });
  if (!rule) return 1;
  // Arena Rooms have no Sorare limit: suggest at most this many so the plan stays readable.
  return rule.entryLimit ?? ARENA_SUGGESTED_ENTRIES;
}

export interface OmittedCardReason {
  playerSlug: string;
  playerName: string;
  rarity: CardRarity;
  starCost: number;
  projectedPts: number;
  l10: number | null;
  reason: string;
}

/**
 * Explains why notable non-selected cards were left out of a generated lineup
 * (helps managers spot 0G DNP/inactive flags, sealed cards, star-cap tightness, or team caps).
 */
export function explainOmittedLineupCards(
  allCards: GalleryCard[],
  chosenCardSlugs: string[],
  options: {
    rarityFilter: CardRarity | "all";
    allowCrossRarityUnique?: boolean;
    format: LineupFormat;
    gamesPerTeam: Record<string, number>;
    injuriesByName: Record<string, InjuryReportEntry>;
    excludeOut: boolean;
    excludeQuestionable?: boolean;
    inSeasonOnly?: boolean;
    excludedCardSlugs?: string[];
    disjointUsedPlayerSlugs?: Set<string>;
    chosenTeamCounts?: Record<string, number>;
    remainingStarHeadroom?: number;
    lowestChosenScore?: number;
    maxItems?: number;
  },
): OmittedCardReason[] {
  const chosenSlugSet = new Set(chosenCardSlugs);
  const chosenPlayerSet = new Set(
    allCards.filter((c) => chosenSlugSet.has(c.slug)).map((c) => c.playerSlug),
  );
  const excludedSet = new Set(options.excludedCardSlugs ?? []);
  const teamCounts = options.chosenTeamCounts ?? {};
  const maxPerTeam = 4;
  const hasSchedule = Object.keys(options.gamesPerTeam).length > 0;
  const customMap = new Map<string, number>();

  const bestByPlayer = new Map<string, GalleryCard>();
  for (const card of allCards) {
    if (chosenSlugSet.has(card.slug)) continue;
    const prev = bestByPlayer.get(card.playerSlug);
    if (!prev || (card.l10 ?? 0) > (prev.l10 ?? 0)) {
      bestByPlayer.set(card.playerSlug, card);
    }
  }

  const out: OmittedCardReason[] = [];
  for (const card of bestByPlayer.values()) {
    const ev = evaluateCardForLineup(
      card,
      "blended_smart",
      customMap,
      options.injuriesByName,
      options.gamesPerTeam,
    );
    const stars = typeof card.starCost === "number" && card.starCost > 0 ? card.starCost : 2;
    const l10 = card.l10 ?? null;
    const refPts = Math.round((ev.effectiveScore > 0 ? ev.effectiveScore : (card.sorareClassicProjected ?? l10 ?? 0)) * 10) / 10;

    let reason = "";
    if (excludedSet.has(card.slug)) {
      reason = "Manually excluded";
    } else if (card.sealed) {
      reason = "Sealed in Vault";
    } else if (chosenPlayerSet.has(card.playerSlug)) {
      reason = "Same player already used in lineup";
    } else if (options.disjointUsedPlayerSlugs?.has(card.playerSlug)) {
      reason = "Used in earlier lineup (No repeats ON)";
    } else if (
      options.rarityFilter !== "all" &&
      card.rarity !== options.rarityFilter &&
      !(options.allowCrossRarityUnique && options.rarityFilter === "super_rare" && card.rarity === "unique")
    ) {
      reason = `Rarity locked (${card.rarity.replace("_", " ")})`;
    } else if (options.inSeasonOnly && !card.inSeasonEligible) {
      reason = "Not In-Season eligible";
    } else if (isInactiveThisSeason(card)) {
      reason = "Inactive this season (0 NBA GP)";
    } else if (options.excludeOut && ev.injuryStatus === "OUT") {
      reason = "Skipped (OUT injury)";
    } else if (
      options.excludeQuestionable &&
      (ev.injuryStatus === "QUESTIONABLE" ||
        ev.injuryStatus === "DAY_TO_DAY" ||
        ev.injuryStatus === "DOUBTFUL")
    ) {
      reason = `Skipped (${ev.injuryStatus})`;
    } else if (hasSchedule && card.teamSlug && (options.gamesPerTeam[card.teamSlug] ?? 0) === 0) {
      reason = "0 games in selected slate";
    } else if (card.teamSlug && (teamCounts[card.teamSlug] ?? 0) >= maxPerTeam) {
      reason = `Max ${maxPerTeam}/team limit reached`;
    } else if (
      typeof options.remainingStarHeadroom === "number" &&
      stars > options.remainingStarHeadroom + 1e-6 &&
      typeof options.lowestChosenScore === "number" &&
      refPts >= options.lowestChosenScore
    ) {
      reason = `Star cap fit (${stars}★ couldn't fit remaining budget)`;
    } else if (typeof options.lowestChosenScore === "number") {
      const diff = Math.round((options.lowestChosenScore - refPts) * 10) / 10;
      reason =
        diff > 0
          ? `Outscored by ${diff.toFixed(1)} pts (lower pts/★ fit)`
          : "Outscored on star-cap efficiency";
    } else {
      reason = "Lower priority under lineup cap";
    }

    out.push({
      playerSlug: card.playerSlug,
      playerName: card.playerName,
      rarity: card.rarity,
      starCost: stars,
      projectedPts: refPts,
      l10,
      reason,
    });
  }

  return out
    .sort((a, b) => (b.l10 ?? b.projectedPts) - (a.l10 ?? a.projectedPts))
    .slice(0, Math.max(1, options.maxItems ?? 12));
}
