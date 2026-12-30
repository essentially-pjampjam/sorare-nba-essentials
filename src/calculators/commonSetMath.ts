import type {
  GalleryCard,
  GameProjections,
  InjuryReportEntry,
  InjuryStatus,
  ProjectionSource,
  TeamSlateSchedule,
} from "../shared/types";
import {
  computeTeamOutUsageBoostMap,
  evaluateCardForLineup,
  generateTopLineups,
  injuryFactor,
  normalCdf,
  normalizePlayerName,
  parseCustomProjections,
  type EvaluatedLineupCard,
  type LineupBuildStrategy,
  type SuggestedLineup,
} from "./lineupOptimizerMath";
import { lineupStdDev, probabilityAtLeast } from "./entryEvMath";
import { singleGameCv } from "./modelTuning";
import { gameDayOf, scheduleForGameDay, type GameDayChoice } from "./vegasMath";

/** Set Solo step targets, checked 2026-12-23. Fallback only: the live board (`SetBoardSnapshot`) comes first, Sorare changes them. */
export const SET_SOLO_STEP_TARGETS: readonly number[] = [150, 180, 210, 230, 260, 290];
/** Live: a Solo step allows up to 4 lineups (CareerStep.maxLineupsCount), 5 cards each. */
export const SET_SOLO_MAX_TEAMS = 4;

export type SetEditionTier = "standard" | "shiny" | "holo" | "legendary";

/** Extracts the Set slug prefix from live `cardSet.slug` or Common `cardEditionName` (e.g. "divination_shiny_base" -> "divination"). */
export function extractSetSlugFromCard(
  card: Pick<GalleryCard, "cardEditionName" | "cardSet">,
): string | null {
  const liveSlug = card.cardSet?.slug?.trim().toLowerCase() ?? "";
  if (liveSlug && /^[a-z0-9-]+$/.test(liveSlug)) return liveSlug;
  const raw = card.cardEditionName?.trim().toLowerCase() ?? "";
  if (!raw) return null;
  const cleaned = raw.replace(
    /_(?:standard|shiny|holo|holographic|full_art|eclipse|four_suits|prophecy|action_shot|legendary|mythic|variant(?:_\d+)?|base|foil|special).*$/i,
    "",
  );
  return cleaned && /^[a-z0-9-]+$/.test(cleaned) ? cleaned : null;
}

/** Lists distinct Set slugs present in the manager's Common pool, sorted by card count descending. */
export function listAvailableSetSlugs(commonCards: GalleryCard[]): Array<{ slug: string; label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const c of commonCards) {
    if (c.rarity !== "common") continue;
    const slug = extractSetSlugFromCard(c);
    if (!slug) continue;
    counts.set(slug, (counts.get(slug) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([slug, count]) => ({
      slug,
      label: slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()),
      count,
    }));
}

/** Detects the visual edition tier of a Common Set card matching Sorare's live skin palette (Legendary/Holo/Shiny/Standard). */
export function extractSetEditionTier(
  card: Pick<GalleryCard, "cardEditionName" | "skinEdition"> & { powerMultiplier?: number | null },
): SetEditionTier {
  const skin = (card.skinEdition?.skin ?? "").trim().toUpperCase();
  const raw = card.cardEditionName?.trim().toLowerCase() ?? "";
  const bonus =
    typeof card.skinEdition?.bonus === "number" && Number.isFinite(card.skinEdition.bonus)
      ? card.skinEdition.bonus
      : 1;
  const pwr = Math.max(
    typeof card.powerMultiplier === "number" && Number.isFinite(card.powerMultiplier)
      ? card.powerMultiplier
      : 1,
    bonus,
  );

  if (
    skin === "LEGENDARY" ||
    skin === "MYTHIC" ||
    raw.includes("legendary") ||
    raw.includes("mythic")
  ) {
    return "legendary";
  }
  if (
    skin === "HOLO" ||
    raw.includes("holo") ||
    raw.includes("eclipse") ||
    raw.includes("prophecy") ||
    raw.includes("full_art") ||
    raw.includes("full art") ||
    raw.includes("action_shot")
  ) {
    return "holo";
  }
  if (
    skin === "SHINY" ||
    raw.includes("shiny") ||
    raw.includes("four_suits") ||
    raw.includes("four suits")
  ) {
    return "shiny";
  }
  if (skin === "STANDARD" || raw.includes("standard")) {
    return "standard";
  }

  if (pwr >= 1.25) return "legendary";
  if (pwr >= 1.08) return "holo";
  if (pwr >= 1.03) return "shiny";
  return "standard";
}

export interface SetTeamStepOdds {
  target: number;
  /** P(team total >= target), percent. */
  hitPct: number;
}

/** When Set lineups should play: today only, today + tomorrow, or stretched across all GW days (`today_first` / `any_day` kept as legacy aliases). */
export type SetSoloTiming =
  | "today_only"
  | "today_tomorrow"
  | "all_days"
  | "today_first"
  | "any_day";
/** Gentle tie-break weight for tomorrow players in "today_tomorrow" mode without sacrificing strong starters. */
export const SET_SOLO_LATER_WEIGHT = 0.96;

/** Migrates legacy saved timing preferences (`today_first` -> `today_tomorrow`, `any_day` -> `all_days`). */
export function normalizeSetSoloTiming(raw: string | null | undefined): SetSoloTiming {
  if (raw === "today_only") return "today_only";
  if (raw === "today_tomorrow" || raw === "today_first") return "today_tomorrow";
  if (raw === "all_days" || raw === "any_day") return "all_days";
  return "today_only";
}

function buildCapSlackNote(lineup: SuggestedLineup): string | null {
  if (!lineup.capLimit || lineup.capUsed >= lineup.capLimit) return null;
  const left = Math.round((lineup.capLimit - lineup.capUsed) * 10) / 10;
  if (left <= 0) return null;
  return `Optimal under ${lineup.capLimit}★: unused ${left}★ did not beat this lineup projection`;
}

export interface SetSoloTeam {
  lineup: SuggestedLineup;
  /** Real projected total (ranking weights removed). */
  projectedTotal: number;
  /** Lineup standard deviation for floor/ceiling bars. */
  stdDev: number;
  p10Floor: number;
  p90Ceiling: number;
  /** Projected points of the players who play today (finishes the stage today if enough). */
  todayProjected: number;
  todayPlayers: number;
  /** Odds that today's players alone reach each step (instant finish once the target is reached). */
  todayStepOdds: SetTeamStepOdds[];
  /** Average card power bonus across the 5 cards (%). */
  avgBoostPct: number;
  stepOdds: SetTeamStepOdds[];
  capSlackNote?: string | null;
}

export interface SetSquadTeam {
  lineup: SuggestedLineup;
  projectedTotal: number;
  stdDev: number;
  p10Floor: number;
  p90Ceiling: number;
  avgBoostPct: number;
  capSlackNote?: string | null;
}

export interface DailyPickerOptions {
  /** Teams playing in the live Daily Picker window; when set, only their players are ranked. */
  allowedTeamSlugs?: string[];
  /** Players of those teams not in the manager's gallery (any player can be picked). */
  extraPlayers?: GalleryCard[];
  /** Points the pick must score above his L10 (live mission rule). */
  overperformBy?: number;
}

export interface DailyPickerCandidate {
  card: GalleryCard;
  l10: number;
  projectedScore: number;
  targetScore: number;
  edgeVsTarget: number;
  hitChancePct: number;
  injuryStatus: InjuryStatus;
  rationale: string;
  /** False for roster players the manager has no Common card of (shown grayed, "Not owned"). */
  owned: boolean;
}

/**
 * Ranks Common/Set cards for the Sorare NBA Daily Picker quest:
 * "Pick a player who outperforms his L10 by 7 points AND scores >= 20 fantasy points."
 * The margin comes from the live mission when it is known.
 */
export function rankDailyPickerCandidates(
  commonCards: GalleryCard[],
  injuriesByName: Record<string, InjuryReportEntry>,
  gamesPerTeam: Record<string, number>,
  limit = 8,
  options: DailyPickerOptions = {},
): DailyPickerCandidate[] {
  const seenPlayers = new Set<string>();
  const candidates: DailyPickerCandidate[] = [];
  const margin = options.overperformBy ?? 7;

  // Live Daily Picker: only players whose team plays in today's window (before the next
  // 07:00 UTC reset), owned or not. Each such team plays exactly one game in that daily slate.
  const allowed = options.allowedTeamSlugs ? new Set(options.allowedTeamSlugs) : null;
  const pool = allowed
    ? [...commonCards, ...(options.extraPlayers ?? [])].filter(
        (c) => c.teamSlug !== null && allowed.has(c.teamSlug),
      )
    : commonCards;
  const absence = unprojectedAbsence(pool, injuriesByName);
  const games = allowed
    ? Object.fromEntries(Array.from(allowed).map((t) => [t, 1]))
    : gamesPerTeam;

  for (const card of pool) {
    if (seenPlayers.has(card.playerSlug)) continue;
    const ev = evaluateCardForLineup(
      card,
      "blended_smart",
      new Map(),
      injuriesByName,
      games,
      undefined,
      { singleGameScoring: true },
    );
    if (ev.injuryStatus === "OUT" || ev.injuryStatus === "DOUBTFUL" || ev.injuryAdjustedBase <= 0) continue;

    const l10 = card.l10 ?? 0;
    // Points if he plays: Sorare's projection for this game when present, else the blend.
    const daily = allowed ? dailyProjection(card, absence) : null;
    const projectedScore = Math.round((daily ?? ev.baseProjection) * 10) / 10;
    if (projectedScore < 12) continue;

    seenPlayers.add(card.playerSlug);
    const targetScore = Math.round(Math.max(20, l10 + margin) * 10) / 10;
    const edgeVsTarget = Math.round((projectedScore - targetScore) * 10) / 10;

    const sigma = projectedScore * singleGameCv(projectedScore);
    const z = (projectedScore - targetScore) / sigma;
    const hitChancePct = Math.round(
      Math.max(1, Math.min(92, (1 - normalCdf(-z)) * 100 * injuryFactor(ev.injuryStatus))),
    );

    let rationale = `Balanced floor vs L10+${margin} target`;
    if (l10 <= 13 && projectedScore >= 20) {
      rationale = `Depressed L10 (${l10}) keeps target at 20.0 floor while projecting ${projectedScore}`;
    } else if (ev.allSources.l5 !== null && ev.allSources.l5 > l10 + 5) {
      rationale = `Hot L5 form (${ev.allSources.l5.toFixed(1)} vs ${l10} L10)`;
    } else if (edgeVsTarget >= 0) {
      rationale = `Projection clears L10+${margin} bar by +${edgeVsTarget.toFixed(1)} pts`;
    }

    candidates.push({
      card,
      l10,
      projectedScore,
      targetScore,
      edgeVsTarget,
      hitChancePct,
      injuryStatus: ev.injuryStatus,
      rationale,
      owned: !card.slug.startsWith("roster:"),
    });
  }

  return candidates
    .sort((a, b) => {
      if (b.hitChancePct !== a.hitChancePct) {
        return b.hitChancePct - a.hitChancePct;
      }
      return b.edgeVsTarget - a.edgeVsTarget;
    })
    .slice(0, Math.max(1, limit));
}

/**
 * Puts Sorare's projection for the game that is played on each card. The usual number on a card is
 * for a whole other Game Week (docs/SORARE_FACTS.md).
 */
export function withGameProjections(cards: GalleryCard[], projections: GameProjections | null, gameDay: GameDayChoice): GalleryCard[] {
  if (!projections) return cards;
  return cards.map((c) => {
    const p = projections[c.playerSlug];
    if (!p || p.day !== gameDayOf(c.teamSlug, gameDay)) return c;
    return { ...c, sorareDailyProjected: p.points, ...(p.points > 0 ? {} : { sorareClassicProjected: 0 }) };
  });
}

/** Teams with a star who is out but still has a projection for the game: his teammates' numbers are too low. */
export function teamsWithUnknownAbsence(
  cards: GalleryCard[],
  injuriesByName: Record<string, InjuryReportEntry>,
): Record<string, true> {
  const out: Record<string, true> = {};
  for (const c of cards) {
    if (!c.teamSlug || !(Number(c.sorareDailyProjected) > 0) || (c.starCost < 3 && (c.l10 ?? 0) < 30)) continue;
    if (injuriesByName[normalizePlayerName(c.playerName)]?.status === "OUT") out[c.teamSlug] = true;
  }
  return out;
}

/** Boost per team for a missing star whom Sorare's projections still count as playing. */
export function unprojectedAbsence(cards: GalleryCard[], injuriesByName: Record<string, InjuryReportEntry>): Record<string, number> {
  const boost = computeTeamOutUsageBoostMap(cards, injuriesByName);
  return Object.fromEntries(Object.keys(teamsWithUnknownAbsence(cards, injuriesByName)).map((t) => [t, boost[t] ?? 0]));
}

/** Sorare's projection for the game, raised when it does not know yet that a teammate is out. */
export function dailyProjection(card: GalleryCard, absence: Record<string, number>): number | null {
  if (typeof card.sorareDailyProjected !== "number") return null;
  return card.sorareDailyProjected * (1 + (card.teamSlug ? (absence[card.teamSlug] ?? 0) : 0));
}

export type SetBuildMode = "solo" | "squad";

export interface SetAutoBuildResult {
  mode: SetBuildMode;
  soloPicks: EvaluatedLineupCard[];
  squadTeams: SuggestedLineup[];
  /** Enriched Squad team objects with floor/ceiling, boost %, and checkpoint contribution odds. */
  squadTeamSummaries: SetSquadTeam[];
  /** Solo mode: full 5-card teams under the 16-star cap (up to 4), like the Pro builder. */
  soloTeams: SetSoloTeam[];
  activePoolCount: number;
}

function toSoloTeam(
  lineup: SuggestedLineup,
  todayTeams: Set<string> | null,
  weights: Record<string, number> | undefined,
  stepTargets: readonly number[],
): SetSoloTeam {
  const real = lineup.slots.map((s) => {
    const team = s.evaluated.card.teamSlug;
    const w = (team && weights?.[team]) || 1;
    return { projectedScore: s.slotScore / w, teamSlug: team, today: !todayTeams || (team !== null && todayTeams.has(team)) };
  });
  const projectedTotal = Math.round(real.reduce((a, r) => a + r.projectedScore, 0) * 10) / 10;
  const todayCards = real.filter((r) => r.today);
  const todayProjected = Math.round(todayCards.reduce((a, r) => a + r.projectedScore, 0) * 10) / 10;
  const sd = Math.round(lineupStdDev(real) * 10) / 10;
  const todaySd = todayCards.length > 0 ? lineupStdDev(todayCards) : 1;
  const boosts = lineup.slots.map((s) => ((s.evaluated.card.powerMultiplier ?? 1) - 1) * 100);
  return {
    lineup,
    projectedTotal,
    stdDev: sd,
    p10Floor: Math.max(0, Math.round((projectedTotal - 1.2816 * sd) * 10) / 10),
    p90Ceiling: Math.round((projectedTotal + 1.2816 * sd) * 10) / 10,
    todayProjected,
    todayPlayers: todayCards.length,
    todayStepOdds: stepTargets.map((target) => ({
      target,
      hitPct: todayCards.length > 0 ? Math.round(probabilityAtLeast(todayProjected, todaySd, target)) : 0,
    })),
    avgBoostPct: boosts.length ? Math.round((boosts.reduce((a, b) => a + b, 0) / boosts.length) * 10) / 10 : 0,
    stepOdds: stepTargets.map((target) => ({
      target,
      hitPct: Math.round(probabilityAtLeast(projectedTotal, sd, target)),
    })),
    capSlackNote: buildCapSlackNote(lineup),
  };
}

function toSquadTeam(lineup: SuggestedLineup): SetSquadTeam {
  const real = lineup.slots.map((s) => ({
    projectedScore: s.slotScore,
    teamSlug: s.evaluated.card.teamSlug,
  }));
  const projectedTotal = Math.round(lineup.totalScore * 10) / 10;
  const sd = Math.round(lineupStdDev(real) * 10) / 10;
  const boosts = lineup.slots.map((s) => ((s.evaluated.card.powerMultiplier ?? 1) - 1) * 100);
  return {
    lineup,
    projectedTotal,
    stdDev: sd,
    p10Floor: Math.max(0, Math.round((projectedTotal - 1.2816 * sd) * 10) / 10),
    p90Ceiling: Math.round((projectedTotal + 1.2816 * sd) * 10) / 10,
    avgBoostPct: boosts.length ? Math.round((boosts.reduce((a, b) => a + b, 0) / boosts.length) * 10) / 10 : 0,
    capSlackNote: buildCapSlackNote(lineup),
  };
}

/**
 * Builds configurable N teams (e.g., 4 teams or any N in 1..8) for Common / Set Play:
 * - "solo": Top N unique 5-card teams under the live 16-star cap (up to 4 per stage).
 * - "squad": Best 5-card team under the live 16-star cap (1 team per manager; top 3 count).
 */
export function buildSetTeams(
  commonCards: GalleryCard[],
  options: {
    mode: SetBuildMode;
    teamCount: number;
    projectionSource: ProjectionSource;
    strategy?: LineupBuildStrategy;
    customProjectionsRaw: string;
    injuriesByName: Record<string, InjuryReportEntry>;
    gamesPerTeam: Record<string, number>;
    /** Full Game Week schedule counts per team, used when timing is `all_days`. */
    allGamesPerTeam?: Record<string, number>;
    /** Schedule metadata per team (Vegas ITT, B2B, opponents) for Set projections & variance. */
    scheduleByTeam?: Record<string, TeamSlateSchedule>;
    /** Season average minutes per normalized player name. */
    avgMinutesByName?: Record<string, number>;
    /** Teammate-OUT usage boost pct per team slug. */
    usageBoostPctByTeam?: Record<string, number>;
    excludeOut: boolean;
    excludeQuestionable?: boolean;
    disjointAcrossTeams: boolean;
    lockedCardSlugs?: string[];
    excludedCardSlugs?: string[];
    /** Optional Set slug filter (e.g. "divination") to restrict cards to a specific Set. */
    setSlugFilter?: string | null;
    /** Game days timing (default today_only): today_only, today_tomorrow, or all_days (GW stretch). */
    soloTiming?: SetSoloTiming;
    /** Teams with a game today (before the next 07:00 UTC reset). */
    todayTeamSlugs?: string[];
    /** Teams with a game in the next daily window (tomorrow), for today_tomorrow / all_days. */
    laterTeamSlugs?: string[];
    /** US game day played (YYYY-MM-DD), one for all or per team: only that game's opponent, rest and betting line count. */
    gameDay?: GameDayChoice;
    /** First US game day Sorare's Game Week projection is about. */
    projectionFromDay?: string | null;
    /** Live Solo step targets; the built-in list without them. */
    stepTargets?: readonly number[];
  },
): SetAutoBuildResult {
  const count = Math.max(1, Math.min(8, Math.round(options.teamCount)));
  const cleanSetFilter = options.setSlugFilter?.trim().toLowerCase() || null;
  const filteredPool = cleanSetFilter
    ? commonCards.filter((c) => extractSetSlugFromCard(c) === cleanSetFilter)
    : commonCards;

  // Squad mode locks strictly to a single game day; only Solo spans tomorrow / full GW.
  const timing: SetSoloTiming =
    options.mode === "squad" ? "today_only" : normalizeSetSoloTiming(options.soloTiming);
  const today = options.todayTeamSlugs ?? [];
  const later = options.laterTeamSlugs ?? [];
  const todaySet = today.length > 0 ? new Set(today) : null;

  let activeGames: Record<string, number> = options.gamesPerTeam;
  let weights: Record<string, number> | undefined;

  if (timing === "all_days") {
    const mergedAll: Record<string, number> = {
      ...(options.allGamesPerTeam ?? options.gamesPerTeam),
    };
    for (const t of [...today, ...later]) {
      if ((mergedAll[t] ?? 0) < 1) mergedAll[t] = 1;
    }
    // Set Solo/Squad scores from 1 single game per card, never multi-game GW peaks.
    for (const t of Object.keys(mergedAll)) {
      if (mergedAll[t] > 0) mergedAll[t] = 1;
    }
    if (Object.keys(mergedAll).length > 0) {
      activeGames = mergedAll;
    }
  } else if (timing === "today_tomorrow" && (today.length > 0 || later.length > 0)) {
    activeGames = Object.fromEntries([...today, ...later].map((t) => [t, 1]));
    if (options.mode === "solo") {
      weights = Object.fromEntries(
        later.filter((t) => !todaySet?.has(t)).map((t) => [t, SET_SOLO_LATER_WEIGHT]),
      );
    }
  }

  const usageBoostPctByTeam =
    options.usageBoostPctByTeam ??
    computeTeamOutUsageBoostMap(filteredPool, options.injuriesByName);
  const scheduleByTeam =
    options.gameDay && options.scheduleByTeam
      ? scheduleForGameDay(options.scheduleByTeam, options.gameDay)
      : options.scheduleByTeam;
  const absenceNotProjected = teamsWithUnknownAbsence(filteredPool, options.injuriesByName);
  const evalExtra = {
    avgMinutesByName: options.avgMinutesByName,
    usageBoostPctByTeam,
    singleGameScoring: true,
    gameDay: options.gameDay,
    projectionFromDay: options.projectionFromDay,
    absenceNotProjected,
  };

  if (options.mode === "solo") {
    const excludedSet = new Set(options.excludedCardSlugs ?? []);
    const customMap = parseCustomProjections(options.customProjectionsRaw);
    const evaluatedPool = filteredPool
      .filter((c) => c.rarity === "common" && !excludedSet.has(c.slug))
      .map((card) =>
        evaluateCardForLineup(
          card,
          options.projectionSource,
          customMap,
          options.injuriesByName,
          activeGames,
          scheduleByTeam,
          evalExtra,
        ),
      )
      .filter(
        (ev) =>
          (!options.excludeOut || ev.injuryStatus !== "OUT") &&
          (!options.excludeQuestionable ||
            (ev.injuryStatus !== "QUESTIONABLE" &&
              ev.injuryStatus !== "DAY_TO_DAY" &&
              ev.injuryStatus !== "DOUBTFUL")) &&
          ev.effectiveScore > 0,
      )
      .sort((a, b) => b.effectiveScore - a.effectiveScore);

    const seenSolo = new Set<string>();
    const soloPicks: EvaluatedLineupCard[] = [];
    for (const ev of evaluatedPool) {
      if (options.disjointAcrossTeams && seenSolo.has(ev.card.playerSlug)) {
        continue;
      }
      seenSolo.add(ev.card.playerSlug);
      soloPicks.push(ev);
      if (soloPicks.length >= count) break;
    }

    // Live Solo rules: each lineup is 5 Common cards under a 16-star cap, up to 4 per step.
    const teamsRes = generateTopLineups(filteredPool, {
      format: "champion_16",
      strategy: options.strategy ?? "proj",
      rarityFilter: "common",
      projectionSource: options.projectionSource,
      customProjectionsRaw: options.customProjectionsRaw,
      injuriesByName: options.injuriesByName,
      gamesPerTeam: activeGames,
      scheduleByTeam,
      avgMinutesByName: options.avgMinutesByName,
      usageBoostPctByTeam,
      singleGameScoring: true,
      gameDay: options.gameDay,
      projectionFromDay: options.projectionFromDay,
      absenceNotProjected,
      scoreWeightByTeam: weights,
      excludeOut: options.excludeOut,
      excludeQuestionable: Boolean(options.excludeQuestionable),
      inSeasonOnly: false,
      minInSeasonCards: 0,
      disjointAcrossLineups: options.disjointAcrossTeams,
      lockedCardSlugs: options.lockedCardSlugs,
      excludedCardSlugs: options.excludedCardSlugs,
      maxLineups: Math.min(count, SET_SOLO_MAX_TEAMS),
      captainBonusPct: 0,
    });

    return {
      mode: "solo",
      soloPicks,
      squadTeams: [],
      squadTeamSummaries: [],
      soloTeams: teamsRes.lineups
        .map((l) => toSoloTeam(l, todaySet, weights, options.stepTargets ?? SET_SOLO_STEP_TARGETS))
        .sort((x, y) =>
          timing === "today_tomorrow"
            ? y.projectedTotal - x.projectedTotal || y.todayProjected - x.todayProjected
            : y.projectedTotal - x.projectedTotal,
        ),
      activePoolCount: evaluatedPool.length,
    };
  }

  // Live Set rules (2026-11-19, docs/SORARE_FACTS.md): Arcade and Squad teams are 5 cards
  // under a 16-star cap (Sorare gameplay-tier stars); the old 120 L10 + MVP rule is retired.
  const squadRes = generateTopLineups(filteredPool, {
    format: "champion_16",
    strategy: options.strategy ?? "proj",
    rarityFilter: "common",
    projectionSource: options.projectionSource,
    customProjectionsRaw: options.customProjectionsRaw,
    injuriesByName: options.injuriesByName,
    gamesPerTeam: activeGames,
    scheduleByTeam,
    avgMinutesByName: options.avgMinutesByName,
    usageBoostPctByTeam,
    singleGameScoring: true,
    gameDay: options.gameDay,
    projectionFromDay: options.projectionFromDay,
    absenceNotProjected,
    excludeOut: options.excludeOut,
    excludeQuestionable: Boolean(options.excludeQuestionable),
    inSeasonOnly: false,
    minInSeasonCards: 0,
    disjointAcrossLineups: options.disjointAcrossTeams,
    lockedCardSlugs: options.lockedCardSlugs,
    excludedCardSlugs: options.excludedCardSlugs,
    maxLineups: count,
    captainBonusPct: 0,
  });

  return {
    mode: "squad",
    soloPicks: [],
    squadTeams: squadRes.lineups,
    squadTeamSummaries: squadRes.lineups.map(toSquadTeam),
    soloTeams: [],
    activePoolCount: squadRes.evaluatedPool.length,
  };
}
