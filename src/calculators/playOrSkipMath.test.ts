import { describe, expect, it } from "vitest";
import type { DailySlateGame, SquadSnapshot, SquadStepSnapshot } from "../shared/types";
import {
  captainCall,
  dayBeforeSetEnd,
  evaluateSoloPlay,
  evaluateSquadPlay,
  gameDayStarted,
  laterPlayDays,
  readToday,
  selectPlayDays,
  simulateSoloDay,
  squadStageChance,
  type SoloDayChances,
  type SoloTeam,
} from "./playOrSkipMath";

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

describe("Set end", () => {
  const end = Date.parse("2027-01-07T15:00:00Z");
  const dayWith = (tip: string, now: string) => selectPlayDays([game(tip)], Date.parse(now));

  it("drops a game day that tips off after the last day of the Set, for today and for the next day", () => {
    const { next } = dayWith("2027-01-08T00:00:00Z", "2027-01-06T17:00:00Z");
    expect(next).not.toBeNull();
    expect(dayBeforeSetEnd(next, end)).toBeNull();
    expect(dayBeforeSetEnd(next, null)).toBe(next);
    expect(dayBeforeSetEnd(dayWith("2027-01-08T00:00:00Z", "2027-01-07T17:00:00Z").today, end)).toBeNull();
    // Sorare's last game date is the tip-off of a game that still counts.
    const last = dayWith("2027-01-07T03:00:00Z", "2027-01-06T17:00:00Z").today;
    expect(dayBeforeSetEnd(last, Date.parse("2027-01-07T03:00:00Z"))).toBe(last);
  });

  it("counts the later days, minus one for each step still to come", () => {
    const { next } = dayWith("2027-01-03T00:00:00Z", "2027-01-01T17:00:00Z"); // Jan 2; Jan 3, 4, 5, 6 follow
    expect(laterPlayDays(next, end, 0)).toBe(4);
    expect(laterPlayDays(next, Date.parse("2027-01-07T03:00:00Z"), 0)).toBe(4);
    expect(laterPlayDays(next, end, 3)).toBe(1);
    expect(laterPlayDays(next, end, 9)).toBe(0);
    expect(laterPlayDays(next, null, 0)).toBe(0);
  });
});

/** Teams without a shared player. */
const apart = (each: number[]): SoloDayChances => ({
  each,
  any: each.map((_, i) => 1 - each.slice(0, i + 1).reduce((miss, p) => miss * (1 - p), 1)),
});
const team = (names: string, points = 36, playChance = 1): SoloTeam => ({
  players: names.split("").map((n) => ({ playerSlug: n, points, playChance })),
});

describe("simulateSoloDay", () => {
  it("counts four teams with the same players as one try", () => {
    const same = simulateSoloDay([team("abcde"), team("abcde"), team("abcde"), team("abcde")], 180);
    expect(same.each[0]).toBeCloseTo(0.5, 1);
    expect(same.any[3]).toBe(same.any[0]);
    const different = simulateSoloDay([team("abcde"), team("fghij"), team("klmno"), team("pqrst")], 180);
    expect(different.any[3]).toBeCloseTo(0.94, 1);
    // A copy never takes the place of a different team.
    const mixed = simulateSoloDay([team("abcde"), team("abcde"), team("klmno", 33)], 180);
    expect(mixed.any[1]).toBeGreaterThan(mixed.any[0] + 0.05);
    expect(mixed.any[2]).toBe(mixed.any[1]);
    const some = simulateSoloDay([team("abcde"), team("abfgh"), team("abklm"), team("abpqr")], 180);
    expect(some.any[3]).toBeGreaterThan(same.any[3]);
    expect(some.any[3]).toBeLessThan(different.any[3]);
  });

  it("treats a questionable player as in or out, not as 80% of a player", () => {
    const sure = simulateSoloDay([team("abcde", 44)], 180).each[0];
    const risky = simulateSoloDay([{ players: [...team("abcd", 44).players, ...team("e", 44, 0.8).players] }], 180).each[0];
    expect(risky).toBeGreaterThan(sure * 0.8);
    expect(risky).toBeLessThan(sure - 0.05);
    expect(simulateSoloDay([], 180)).toEqual({ each: [], any: [] });
  });
});

describe("evaluateSoloPlay", () => {
  const base = { target: 230, level: 4, livesLeft: 4, nextLabel: "Friday" };

  it("keeps lives for a stronger team on the next game day", () => {
    const call = evaluateSoloPlay({ ...base, today: apart([0.5, 0.3, 0.05, 0.02]), next: apart([0.5, 0.3, 0.05, 0.02]) });
    expect(call.tone).toBe("split");
    expect(call.enterToday).toBe(2);
  });

  it("skips a weak day and plays a day that is better throughout", () => {
    expect(evaluateSoloPlay({ ...base, today: apart([0.05, 0.04, 0.03, 0.02]), next: apart([0.6, 0.5, 0.4, 0.3]) }).tone).toBe("wait");
    const strong = evaluateSoloPlay({ ...base, today: apart([0.6, 0.5, 0.4, 0.3]), next: apart([0.05, 0.04, 0.03, 0.02]) });
    expect(strong).toMatchObject({ tone: "play", enterToday: 4, todayPct: 92 });
  });

  it("does not enter four copies of one team at once", () => {
    const copies = { each: [0.5, 0.5, 0.5, 0.5], any: [0.5, 0.5, 0.5, 0.5] };
    const call = evaluateSoloPlay({ ...base, today: copies, next: { each: [0.45], any: [0.45] } });
    expect(call).toMatchObject({ tone: "split", enterToday: 1, todayPct: 50 });
  });

  it("spreads lives over all game days that are left, because they do not expire", () => {
    const two = { today: apart([0.5, 0.3]), next: apart([0.5, 0.3]) };
    expect(evaluateSoloPlay({ ...base, ...two }).enterToday).toBe(2);
    const long = evaluateSoloPlay({ ...base, ...two, laterDays: 5 });
    expect(long.enterToday).toBe(1);
    expect(long.reasons.join(" ")).toContain("94%");
  });

  it("always plays step 1, where a restart costs nothing", () => {
    expect(evaluateSoloPlay({ ...base, level: 1, today: apart([0.05]), next: apart([0.9]) }).tone).toBe("play");
  });

  it("knows about teams that are already in", () => {
    const strong = [0.5, 0.3, 0.05];
    const more = evaluateSoloPlay({ ...base, livesLeft: 3, entered: 1, today: apart(strong), next: apart(strong) });
    expect(more).toMatchObject({ tone: "split", entered: 1 });
    expect(more.title).toMatch(/^Add \d more team/);
    const enough = evaluateSoloPlay({ ...base, livesLeft: 3, entered: 1, today: apart([0.005]), next: apart([0.3]) });
    expect(enough).toMatchObject({ tone: "set", enterToday: 0, title: "1 team is in, keep 3 lives" });
    expect(evaluateSoloPlay({ ...base, livesLeft: 3, entered: 1, today: apart([]), next: apart([0.3]) }).tone).toBe("set");
  });

  it("rates teams that mix game days without talking about today", () => {
    const same = apart([0.05, 0.03, 0.02]);
    const call = evaluateSoloPlay({ ...base, mixedDays: true, nextLabel: "Thursday", today: same, next: same, laterDays: 4 });
    expect(call).toMatchObject({ tone: "split", enterToday: 1, title: "Enter 1 team, keep 3 lives" });
    expect(call.reasons.join(" ")).not.toMatch(/today|Thursday/);
    expect(call.reasons[0]).toBe("Your best team has 5%, the next one 3%.");
    expect(evaluateSoloPlay({ ...base, mixedDays: true, today: apart([0.004]), next: apart([0.004]) })).toMatchObject({ tone: "wait", title: "Skip these games" });
  });

  it("gives no advice without a free life, and handles a day without teams", () => {
    expect(evaluateSoloPlay({ ...base, livesLeft: 0, today: apart([0.5]), next: apart([]) }).tone).toBe("locked");
    expect(evaluateSoloPlay({ ...base, today: apart([]), next: apart([0.5]) }).tone).toBe("wait");
    expect(evaluateSoloPlay({ ...base, today: apart([]), next: apart([0.5]), gamesToday: 0 }).reasons[0]).toBe("No NBA games left today.");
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
    // Usual total 701: a stage of 730 is hard today, a clearly better day changes that.
    const steps = [step(450, "CLAIMED", 733.75, 7), step(580, "CLAIMED", 668.63, 9), step(730, "LINEUP_SET", 0, 10)];
    const call = evaluateSquadPlay({ ...base, myToday: day(180), myNext: day(228), squad: squad({ playsCurrentMatchday: null, steps }) });
    expect(call.tone).toBe("wait");
  });

  it("does not change today's chance when only the next day changes", () => {
    const today = (next: number | null) =>
      evaluateSquadPlay({ ...base, myNext: next === null ? null : day(next), squad: squad() }).todayPct;
    expect(new Set([today(null), today(228), today(170), today(300)]).size).toBe(1);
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
