/**
 * Every tunable number of the projection and odds model, in one place.
 *
 * `measured` = checked against real Sorare results, `estimate` = a reasoned guess with no data
 * behind it yet. Change values here only; no other file should repeat them.
 * Data: docs/SORARE_FACTS.md "Model calibration".
 */
export const MODEL = {
  /** Blend of Sorare's projection, L5 and L10. */
  blend: { sorare: 0.55, l5: 0.25, l10: 0.2 },
  /** L5 more than `gap` (share) away from L10, often one or two games, gets this smaller weight. */
  unsteadyL5: { gap: 0.4, weight: 0.05 },
  /** Single-game spread: sd = base + slope x projected points. */
  spread: { base: 7.5, slope: 0.115, minCv: 0.16, maxCv: 0.75 },
  /** Extra relative spread for special situations. */
  spreadExtra: { staleProjection: 0.15, questionable: 0.1, backToBack: 0.05, blowout: 0.05 },
  /** Spread of the best game compared with one game, by games in the Game Week. */
  peakSpreadFactor: { 1: 1, 2: 0.78, 3: 0.68, 4: 0.62 } as Record<number, number>,
  /** Upper limit for the best-game multiplier. */
  peakMultiplierCap: 1.5,
  correlation: { teammates: -0.05, opponents: 0.06 },
  /** Share of the normal projection kept per injury tag. */
  playChance: { OUT: 0, DOUBTFUL: 0.25, QUESTIONABLE: 0.8, DAY_TO_DAY: 0.8, ACTIVE: 1 },
  vegas: { leagueAvgTeamTotal: 114.5, elasticity: 0.5, backToBack: 0.96, blowout: 0.97, blowoutSpread: 10 },
  /** Next-game minutes: `recentWeight` x last `recentGames` games + the rest x season average. */
  minutes: { recentGames: 3, minRecentGames: 2, recentWeight: 0.5 },
  /** Boost for rotation teammates when 1 or 2+ stars are out. */
  starOutUsageBoost: { one: 0.05, twoPlus: 0.08 },
  /** Role word next to a lineup player (estimate, words only: no effect on projections). */
  lineupRole: { starFrom: 4.5, cheapTo: 2, benchBelowMinutes: 20 },
  /** An injured player below this average score is no real loss for the team (estimate). */
  missedPlayerMinScore: 14,
  /** Reward line forecast from past closed Game Weeks. */
  cutoff: {
    /** Past Game Weeks averaged. */
    gameWeeks: 8,
    /** Line change per extra NBA game in the Game Week. */
    changePerGame: 0.01,
    /** Typical forecast miss (share of the line). */
    typicalError: 0.052,
    /** Miss when fewer than `minGameWeeks` past weeks are known. */
    unadjustedError: 0.09,
    minGameWeeks: 3,
    maxAdjustment: 0.3,
  },
  craft: {
    /**
     * Use a clue when it adds at least this share of what it adds on an average new board; else save it.
     * Checked on the real Limited pool (2026-12-24): a 3.5★ board gives 1.0 to 1.1 for 50/50 and 0.8 to 0.9 for
     * Division + Position, a 3★ board 0.65 to 0.8 and 0.3 to 0.5.
     */
    useClueShare: { fiftyFifty: 0.95, divisionPosition: 0.75 },
    /** A clue that raises the average card by less than this share does nothing here. */
    minClueGain: 0.03,
    /** Price factor per extra star, used while real prices are not loaded. */
    worthPerStar: 2,
  },
  /** Set play-or-skip advice (shares, 0..1). */
  playOrSkip: {
    /** The two-day plan must be this much better before a life is kept for later. */
    tieMargin: 0.01,
    /** Squad chance gap between two days that counts as clearly better. */
    clearGap: 0.1,
    goodSquadChance: 0.5,
    /** Most the next day's squad total may differ from the usual one. */
    maxDayEffect: 0.05,
  },
  /** Live tracker of entered Solo teams (estimates). */
  soloTracker: {
    /** Minutes from the listed time to the real tip-off (two live games against ESPN's clock, 2026-12-31). */
    tipDelayMinutes: 10,
    /** Usual length of an NBA game on the wall clock, from the real tip-off. */
    gameMinutes: 130,
    minShareLeft: 0.04,
    /** Below this chance (%) the cards are worth more in another team. */
    cancelBelowPct: 1,
    /** And it must have fallen below this share of its chance at the start: a 2% team is not worse at 1.5%. */
    cancelBelowStartShare: 1 / 3,
    longShotBelowPct: 5,
  },
  /** Reward odds (%) from which a suggested lineup is called strong / solid. */
  confidence: { strong: 45, solidInSeason: 25, solidClassic: 15 },
} as const;

export type ModelSourceStatus = "measured" | "estimate";

export const MODEL_SOURCES: ReadonlyArray<{ part: string; status: ModelSourceStatus; note: string }> = [
  { part: "Projection blend", status: "measured", note: "Average miss 8.3 points over 890 games, same as Sorare's own projection." },
  { part: "Player spread", status: "measured", note: "Fitted on 890 games. Cheap players swing more than stars." },
  { part: "Best game of 2", status: "measured", note: "Real best game was 1.17x to 1.42x one game, depending on the player." },
  { part: "Best game of 3 or 4", status: "estimate", note: "From the same formula; too few real cases yet." },
  { part: "Reward lines", status: "measured", note: "8 past Game Weeks, +1% per NBA game. Typical miss 5% (last week alone: 9%)." },
  { part: "Expected minutes", status: "measured", note: "Half last 3 games, half season. When a role changed: typical miss 4.9 minutes instead of 6.3 (268 games)." },
  { part: "Teammate effect", status: "measured", note: "Teammates' scores are almost unrelated." },
  { part: "Injury, back-to-back and blowout effects", status: "estimate", note: "Not tested against results yet." },
  { part: "Boost when a star is out", status: "estimate", note: "Not tested against results yet." },
  { part: "Craft odds", status: "measured", note: "Sorare's published odds per star tier, checked 2026-12-23. Players inside a tier are weighted by supply, which is an assumption." },
  { part: "Card worth without prices", status: "measured", note: "Lowest prices of 54 Limited players: about 2x per extra star." },
  { part: "Squad stage chance", status: "estimate", note: "From your squad's past stage totals. Only a few stages are known, so it is rough." },
  { part: "Strong / Solid labels", status: "estimate", note: "Chosen limits, not a guarantee." },
];

/** Relative spread (sd / mean) of one NBA game for a player projected at `projected` points. */
export function singleGameCv(projected: number): number {
  const { base, slope, minCv, maxCv } = MODEL.spread;
  if (!(projected > 0)) return maxCv;
  return Math.max(minCv, Math.min(maxCv, base / projected + slope));
}

/** Spread factor for the best of `games` games. */
export function peakSpreadFactor(games: number): number {
  const k = Math.max(1, Math.min(4, Math.floor(games) || 1));
  return MODEL.peakSpreadFactor[k];
}
