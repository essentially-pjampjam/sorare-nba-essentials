import { describe, expect, it } from "vitest";
import type { GalleryCard, InjuryReportEntry, InjuryStatus, TeamSlateSchedule } from "../shared/types";
import { rankDailyPickerCandidates } from "./commonSetMath";
import { buildDailyPickIdeas, parsePickerMission } from "./dailyPicksMath";
import { evaluateInjuryBeneficiaries, injuriesForLaterDay } from "./injuryImpactMath";
import { computeTeamOutUsageBoostMap, evaluateCardForLineup, matchesAgeFilter } from "./lineupOptimizerMath";

const card = (over: Partial<GalleryCard> = {}): GalleryCard => ({
  slug: "c",
  rarity: "common",
  seasonYear: 2026,
  inSeasonEligible: true,
  grade: 0,
  powerMultiplier: 1,
  teamName: "Hawks",
  teamSlug: "atlanta-hawks",
  playerSlug: "p",
  playerName: "Test Player",
  positions: ["basketball_guard"],
  l10: 40,
  l5: 40,
  sorareClassicProjected: null,
  sorareDailyProjected: null,
  starCost: 4,
  ...over,
});
const injury = (name: string, status: InjuryStatus, over: Partial<InjuryReportEntry> = {}): Record<string, InjuryReportEntry> => ({
  [name.toLowerCase()]: { playerName: name, normalizedName: name.toLowerCase(), teamName: "Atlanta Hawks", status, rawStatus: status, comment: "", ...over },
});
const GAMES = { "atlanta-hawks": 1 };
const score = (c: GalleryCard, extra?: Parameters<typeof evaluateCardForLineup>[6], sched?: Record<string, TeamSlateSchedule>) =>
  evaluateCardForLineup(c, "blended_smart", new Map(), {}, GAMES, sched, extra).effectiveScore;

describe("L5 that says little", () => {
  it("reads L5 0 as no recent games (Anthony Edwards, 2026-12-23)", () => {
    const back = card({ sorareClassicProjected: 38, l5: 0 });
    expect(score(back)).toBeCloseTo(38.5, 1);
    expect(score(back)).toBe(score({ ...back, l5: null, noRecentGames: true }));
  });

  it("gives an L5 far from L10 a small weight (Jaylen Brown, 2026-12-24)", () => {
    expect(score(card({ sorareClassicProjected: 33, l10: 33, l5: 10.6 }))).toBeGreaterThan(31);
  });
});

describe("star-out boost", () => {
  const star = card({ playerSlug: "star", playerName: "Star Out" });
  it("stops once the star missed 5 team games", () => {
    expect(computeTeamOutUsageBoostMap([star], injury("Star Out", "OUT"))).toEqual({ "atlanta-hawks": 0.05 });
    expect(computeTeamOutUsageBoostMap([{ ...star, l5: 0 }], injury("Star Out", "OUT"))).toEqual({});
    expect(computeTeamOutUsageBoostMap([{ ...star, l5: null, noRecentGames: true }], injury("Star Out", "OUT"))).toEqual({});
  });

  it("does not touch Sorare's own projection", () => {
    const extra = { usageBoostPctByTeam: { "atlanta-hawks": 0.05 } };
    const plain = card({ l10: 40, l5: 40 });
    expect(score(plain, extra) / score(plain)).toBeCloseTo(1.05, 3);
    const projected = card({ sorareClassicProjected: 40 });
    expect(score(projected, extra) / score(projected)).toBeCloseTo(1 + 0.05 * 0.45, 3);
  });
});

describe("one-day (Set) teams", () => {
  const game = (date: string, isBackToBack: boolean) => ({
    date, matchup: "vs CHI", impliedTeamTotal: null, spread: null, blowoutRisk: false, isBackToBack,
  });
  const sched: Record<string, TeamSlateSchedule> = {
    "atlanta-hawks": {
      teamSlug: "atlanta-hawks", teamName: "Hawks", abbr: "ATL", games: 2, matchups: ["vs CHI", "@ MIA"],
      hasBackToBack: true, difficultyTag: "NEUTRAL", gameContexts: [game("2026-12-26", false), game("2026-12-27", true)],
    },
  };
  const day = (gameDay: string | undefined, c = card()) => score(c, { singleGameScoring: true, gameDay }, sched);

  it("uses the rest of the played game, not of the whole Game Week", () => {
    expect(day("2026-12-26")).toBeCloseTo(40, 3);
    expect(day("2026-12-27")).toBeCloseTo(40 * 0.96, 3);
    expect(day(undefined)).toBeCloseTo(40, 3);
    // Only the L5 / L10 part: Sorare's projection knows the schedule.
    expect(day("2026-12-27", card({ sorareClassicProjected: 40 }))).toBeCloseTo(40 * (1 - 0.04 * 0.45), 3);
  });

  it("does not take a 0 meant for another Game Week as a 0 for this day", () => {
    const c = card({ l10: 45, l5: 40, sorareClassicProjected: 0 });
    const one = evaluateCardForLineup(c, "blended_smart", new Map(), {}, GAMES, undefined, { singleGameScoring: true });
    expect(one.effectiveScore).toBeCloseTo(42.2, 1);
    expect(one.riskTags.join(" ")).not.toContain("Proj 0");
    expect(score({ ...c, sorareDailyProjected: 0, l5: 0 }, { singleGameScoring: true })).toBe(0);
  });
});

describe("daily picker", () => {
  const opts = { allowedTeamSlugs: ["atlanta-hawks"] };
  it("uses the margin of the live mission everywhere", () => {
    const at = (overperformBy?: number) => rankDailyPickerCandidates([card({ l10: 22, l5: 22 })], {}, {}, 5, { ...opts, overperformBy })[0];
    expect(at().targetScore).toBe(29);
    expect(at(5).targetScore).toBe(27);
    expect(at(5).hitChancePct).toBeGreaterThan(at().hitChancePct);
    const mission = parsePickerMission(
      { title: "Daily Picker", description: "Pick a player who outperforms his L10 by 5 points", mode: "SCORE", slug: "daily", picks: 1 },
      "common",
    );
    const ideas = buildDailyPickIdeas({
      mission, strategy: "best", ownership: "all", ownedCards: [card({ l10: 22, l5: 22 })], extraPlayers: [],
      injuriesByName: {}, slateTeamSlugs: ["atlanta-hawks"], statsByName: {},
    });
    expect(ideas[0].targetLabel).toBe("27 pts");
  });

  it("multiplies the normal chance with the chance to play", () => {
    const at = (injuries: Record<string, InjuryReportEntry>, daily: number | null = null) =>
      rankDailyPickerCandidates([card({ l10: 22, l5: 22, sorareDailyProjected: daily })], injuries, {}, 5, opts)[0].hitChancePct;
    const q = injury("Test Player", "QUESTIONABLE");
    expect(Math.abs(at(q) - at({}) * 0.8)).toBeLessThanOrEqual(1);
    expect(Math.abs(at(q, 26) - at({}, 26) * 0.8)).toBeLessThanOrEqual(1);
  });
});

describe("injury news", () => {
  it("ignores missing players it knows nothing about", () => {
    const unknown = Object.assign({}, ...["A B", "C D", "E F"].map((n) => injury(n, "OUT")));
    expect(evaluateInjuryBeneficiaries([card()], unknown, { gamesPerTeam: GAMES })).toEqual([]);
  });

  it("gives a player who is only out tonight a chance for the later day", () => {
    const later = (comment: string, returnDate?: string) =>
      injuriesForLaterDay(injury("X Y", "OUT", { comment, returnDate }), "2026-12-25")["x y"].status;
    expect(later("Smith (foot) has been ruled out for Wednesday's game at Miami.", "2026-12-25")).toBe("QUESTIONABLE");
    expect(later("Clarkson is out Wednesday and will be re-evaluated in one week.", "2026-12-25")).toBe("DOUBTFUL");
    expect(later("Out for Wednesday's game.", "2026-12-26")).toBe("OUT");
    expect(later("Out for Wednesday's game.")).toBe("OUT");
  });
});

describe("age rooms", () => {
  it("counts the age on February 1 of the season, from the birth date in the slug", () => {
    const march = new Date("2027-03-15T00:00:00Z");
    expect(matchesAgeFilter(24, "u23", "young-guy-20030301", march)).toBe(true);
    expect(matchesAgeFilter(23, "u23", "older-guy-20030201", new Date("2026-12-24T00:00:00Z"))).toBe(false);
    expect(matchesAgeFilter(29, "veterans", "vet-guy-19970115", new Date("2026-12-24T00:00:00Z"))).toBe(true);
    expect(matchesAgeFilter(23, "u23", "no-date", march)).toBe(true);
    expect(matchesAgeFilter(null, "u23", "no-date", march)).toBe(false);
  });
});
