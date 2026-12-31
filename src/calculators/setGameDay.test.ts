import { describe, expect, it } from "vitest";
import type { DailySlateGame, GalleryCard, So5FixtureSummary, TeamSlateSchedule } from "../shared/types";
import { buildSetTeams } from "./commonSetMath";
import { projectionFromDay } from "./countdownMath";
import { nextGameDayByTeam } from "./dailySlateMath";
import { scheduleForGameDay } from "./vegasMath";

const TEAMS = ["a", "b", "c", "d", "e"];
const cards: GalleryCard[] = TEAMS.map((team, i) => ({
  slug: `card-${team}`, rarity: "common", seasonYear: 2026, inSeasonEligible: true, grade: 0, xp: null,
  xpNeededForCurrentGrade: null, xpNeededForNextGrade: null, powerMultiplier: 1, pictureUrl: null, isFirstOwner: true,
  playerAge: null, cardEditionName: "divination_standard_base", playerSlug: `player-${team}`, playerName: `Player ${team}`,
  positions: ["basketball_guard"], teamSlug: team, teamName: team, l10: 40, l5: 40, sorareClassicProjected: 40,
  sorareDailyProjected: null, starCost: 1 + i * 0.5, seasonGamesPlayed: 20,
}) as unknown as GalleryCard);

const game = (date: string, matchup: string, oppWinPct: number, isBackToBack = false) => ({
  date, matchup, impliedTeamTotal: null, spread: null, blowoutRisk: false, isBackToBack, oppWinPct,
});
/** Team a: a weak opponent tonight, then only strong ones in the Game Week that opens later. */
const schedule: Record<string, TeamSlateSchedule> = {
  a: {
    teamSlug: "a", teamName: "A", abbr: "A", games: 3, matchups: ["vs BAD", "@TOP", "@BEST"], hasBackToBack: true,
    difficultyTag: "TOUGH", dvpByPos: { G: "TOUGH", F: "TOUGH", C: "TOUGH" },
    gameContexts: [game("2026-12-30", "vs BAD", 0.2), game("2027-01-01", "@TOP", 0.8), game("2027-01-02", "@BEST", 0.8, true)],
  },
};
const build = (extra: Partial<Parameters<typeof buildSetTeams>[1]>) => {
  const res = buildSetTeams(cards, {
    mode: "solo", teamCount: 1, projectionSource: "pjampjam_ref", customProjectionsRaw: "", injuriesByName: {},
    gamesPerTeam: Object.fromEntries(TEAMS.map((t) => [t, 1])), scheduleByTeam: schedule, usageBoostPctByTeam: {},
    excludeOut: true, disjointAcrossTeams: true, soloTiming: "all_days", ...extra,
  });
  return res.soloTeams[0].lineup.slots.find((s) => s.evaluated.card.teamSlug === "a")!.slotScore;
};

describe("Set teams use the game that is played", () => {
  it("takes the opponent of the next game, not of the coming Game Week", () => {
    const neutral = build({ scheduleByTeam: {} });
    expect(build({ gameDay: { a: "2026-12-30" } })).toBeGreaterThan(neutral);
    expect(build({ gameDay: { a: "2027-01-01" } })).toBeLessThan(neutral);
    // No known game that day: no guess from other days.
    expect(build({ gameDay: { a: "2026-12-31" } })).toBeCloseTo(neutral, 5);
  });

  it("counts a missing teammate in full when Sorare's projection is for a later Game Week", () => {
    const tonight = { gameDay: { a: "2026-12-30" }, usageBoostPctByTeam: { a: 0.08 } };
    const plain = build({ gameDay: { a: "2026-12-30" } });
    expect(build({ ...tonight, projectionFromDay: "2027-01-01" }) / plain).toBeCloseTo(1.08, 3);
    expect(build({ ...tonight, projectionFromDay: "2026-12-29" }) / plain).toBeCloseTo(1 + 0.08 * 0.45, 3);
    expect(build(tonight) / plain).toBeCloseTo(1 + 0.08 * 0.45, 3);
  });

  it("keeps one game per team and leaves out teams without one", () => {
    const one = scheduleForGameDay(schedule, "2026-12-30");
    expect(one.a).toMatchObject({ games: 1, matchups: ["vs BAD"], hasBackToBack: false, difficultyTag: "EASY" });
    expect(scheduleForGameDay(schedule, "2026-12-29")).toEqual({});
  });
});

describe("game days", () => {
  const NOW = Date.parse("2026-12-30T20:00:00Z");
  const g = (tipOffIso: string, home: string, away: string, state: DailySlateGame["state"] = "pre"): DailySlateGame => ({
    id: tipOffIso + home, tipOffIso, homeTeamSlug: home, awayTeamSlug: away, homeAbbr: home, awayAbbr: away, state,
  });
  it("finds each team's next game, also on different days", () => {
    const days = nextGameDayByTeam(
      [g("2027-01-01T02:00:00Z", "phx", "nyk"), g("2026-12-31T02:00:00Z", "phx", "phi"), g("2026-12-30T19:00:00Z", "cle", "nyk", "in"), g("2027-01-02T18:00:00Z", "cle", "cha")],
      NOW,
    );
    expect(days).toEqual({ phx: "2026-12-30", phi: "2026-12-30", nyk: "2026-12-31", cle: "2027-01-02", cha: "2027-01-02" });
  });
  it("reads the first day of the open Game Week", () => {
    const gw = (aasmState: string, cutOffDate: string): So5FixtureSummary => ({ slug: cutOffDate, displayName: "", cutOffDate, endDate: "", aasmState });
    expect(projectionFromDay([gw("started", "2026-12-29T00:30:00Z"), gw("opened", "2027-01-01T22:00:00Z")], NOW)).toBe("2027-01-01");
    expect(projectionFromDay([gw("started", "2026-12-29T00:30:00Z")], NOW)).toBeNull();
  });
});
