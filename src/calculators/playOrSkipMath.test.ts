import { describe, expect, it } from "vitest";
import type { DailySlateGame, SquadSnapshot, SquadStepSnapshot } from "../shared/types";
import { captainCall, evaluateSoloPlay, evaluateSquadPlay, gameDayStarted, readToday, selectPlayDays, squadStageChance } from "./playOrSkipMath";

const NOW = Date.parse("2026-12-23T17:00:00Z");
const game = (tipOffIso: string, state: DailySlateGame["state"] = "pre", home = "miami-heat"): DailySlateGame => ({
  id: tipOffIso + home,
  tipOffIso,
  homeTeamSlug: home,
  awayTeamSlug: "chicago-bulls",
  homeAbbr: "MIA",
  awayAbbr: "CHI",
  state,
});

describe("selectPlayDays", () => {
  it("passes over a day without games (Christmas Eve)", () => {
    const { today, next } = selectPlayDays([game("2026-12-24T00:00:00Z"), game("2026-12-25T17:00:00Z")], NOW);
    expect(today?.games).toBe(1);
    expect(new Date(next!.startMs).toISOString()).toBe("2026-12-25T07:00:00.000Z");
  });

  it("counts only games that have not started", () => {
    const games = [game("2026-12-23T16:00:00Z", "in"), game("2026-12-24T00:00:00Z", "pre", "utah-jazz")];
    expect(selectPlayDays(games, NOW).today?.teamSlugs).toEqual(["utah-jazz", "chicago-bulls"]);
    expect(gameDayStarted(games, NOW)).toBe(true);
    expect(gameDayStarted([game("2026-12-24T00:00:00Z")], NOW)).toBe(false);
  });
});

describe("evaluateSoloPlay", () => {
  const base = { target: 230, level: 4, livesLeft: 4, nextLabel: "Friday" };

  it("keeps lives for a stronger team on the next game day", () => {
    const call = evaluateSoloPlay({ ...base, todayChances: [0.5, 0.3, 0.05, 0.02], nextChances: [0.5, 0.3, 0.05, 0.02] });
    expect(call.tone).toBe("split");
    expect(call.enterToday).toBe(2);
  });

  it("skips a weak day and plays a day that is better throughout", () => {
    expect(evaluateSoloPlay({ ...base, todayChances: [0.05, 0.04, 0.03, 0.02], nextChances: [0.6, 0.5, 0.4, 0.3] }).tone).toBe("wait");
    const strong = evaluateSoloPlay({ ...base, todayChances: [0.6, 0.5, 0.4, 0.3], nextChances: [0.05, 0.04, 0.03, 0.02] });
    expect(strong).toMatchObject({ tone: "play", enterToday: 4, todayPct: 92 });
  });

  it("always plays step 1, where a restart costs nothing", () => {
    expect(evaluateSoloPlay({ ...base, level: 1, todayChances: [0.05], nextChances: [0.9] }).tone).toBe("play");
  });

  it("gives no advice once teams are locked, and handles a day without teams", () => {
    expect(evaluateSoloPlay({ ...base, teamsLocked: 2, todayChances: [0.5], nextChances: [0.5] }).tone).toBe("locked");
    expect(evaluateSoloPlay({ ...base, livesLeft: 0, todayChances: [0.5], nextChances: [] }).tone).toBe("locked");
    expect(evaluateSoloPlay({ ...base, todayChances: [], nextChances: [0.5] }).tone).toBe("wait");
    expect(evaluateSoloPlay({ ...base, todayChances: [], nextChances: [0.5], gamesToday: 0 }).reasons[0]).toBe("No NBA games left today.");
    expect(readToday(NOW - 9 * 3_600_000, NOW)).toBe(true);
    expect(readToday(NOW - 11 * 3_600_000, NOW)).toBe(false);
  });
});

const step = (target: number, state: string, totalScore = 0, totalLineups = 0): SquadStepSnapshot => ({
  target,
  state,
  totalScore,
  totalLineups,
  minimumLineups: 3,
  lineupUsers: [],
});
const squad = (over: Partial<SquadSnapshot> = {}): SquadSnapshot => ({
  squadName: "Lazy Goats",
  membersCount: 10,
  maxMembersCount: 10,
  captainSlug: "lazy-goat",
  members: [],
  steps: [step(450, "CLAIMED", 733.75, 7), step(580, "CLAIMED", 668.63, 9), step(650, "LINEUP_SET", 0, 10), step(730, "LOCKED")],
  playsCurrentMatchday: true,
  nextMatchdayAt: "2026-12-24T07:00:00Z",
  scannedAt: NOW,
  ...over,
});
const day = (projected: number) => ({ projected, stdDev: 26 });

describe("evaluateSquadPlay", () => {
  const base = { nowMs: NOW, dayStarted: false, myToday: day(228), myNext: day(180), nextLabel: "Friday" };

  it("shows the captain's call and a chance from past stages", () => {
    const call = evaluateSquadPlay({ ...base, squad: squad() });
    expect(call).toMatchObject({ tone: "play", target: 650, level: 3 });
    expect(call.reasons[0]).toContain("play today");
    expect(call.todayPct!).toBeGreaterThan(call.nextPct!);
  });

  it("follows a captain who sits the day out, even when the numbers look good", () => {
    const call = evaluateSquadPlay({ ...base, squad: squad({ playsCurrentMatchday: false }) });
    expect(call.tone).toBe("sit_out");
    expect(call.reasons.join(" ")).toContain("asking your captain");
  });

  it("does not use yesterday's call", () => {
    expect(captainCall(squad({ nextMatchdayAt: "2026-12-23T07:00:00Z" }), NOW)).toBeNull();
    expect(captainCall(squad({ nextMatchdayAt: null, scannedAt: NOW - 86_400_000 }), NOW)).toBeNull();
    expect(captainCall(squad(), NOW)).toBe("play");
  });

  it("warns when the next day is clearly better and no call is known", () => {
    const call = evaluateSquadPlay({ ...base, myToday: day(180), myNext: day(228), squad: squad({ playsCurrentMatchday: null }) });
    expect(call.tone).toBe("wait");
  });

  it("stays quiet while the stage is live and gives no green light without a captain's call", () => {
    expect(evaluateSquadPlay({ ...base, squad: squad({ steps: [step(650, "LIVE", 200, 5)] }) }).tone).toBe("locked");
    // No call and no past stages: neutral, never a green light.
    expect(evaluateSquadPlay({ ...base, squad: squad({ playsCurrentMatchday: null, steps: [] }) })).toMatchObject({ tone: "ask", todayPct: null });
  });
});

describe("squadStageChance", () => {
  it("is about even when the target equals the usual total, and rises with a lower target", () => {
    const base = { usualTotal: 700, teamStdDev: 26, teamCount: 9, countingTeams: 3 };
    expect(squadStageChance({ ...base, target: 700 })).toBeGreaterThan(0.4);
    expect(squadStageChance({ ...base, target: 700 })).toBeLessThan(0.6);
    expect(squadStageChance({ ...base, target: 600 })).toBeGreaterThan(0.97);
  });
});
