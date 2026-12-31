import { describe, expect, it } from "vitest";
import type { GalleryCard } from "../shared/types";
import { teamsWithUnknownAbsence, withGameProjections } from "./commonSetMath";
import { shareLeft, soloAdviceText, trackedPlayers, trackSoloTeam, type TrackedPlayer } from "./soloTrackMath";

const NOW = Date.parse("2026-12-31T20:00:00Z");
const player = (over: Partial<TrackedPlayer>): TrackedPlayer => ({
  playerSlug: "p", name: "Some Player", expected: 40, score: 0, state: "pre", tipOffMs: NOW + 3_600_000, ...over,
});
const done = (score: number) => player({ state: "done", score });

describe("entered Solo teams", () => {
  it("says what each open player has to score", () => {
    const t = trackSoloTeam([done(60), done(50), done(50), player({ expected: 30 }), player({ expected: 60 })], 260, NOW);
    expect(t).toMatchObject({ score: 160, needed: 100, expectedTotal: 250, playersLeft: 2, advice: "keep" });
    expect(t.players.map((p) => p.hope)).toEqual([null, null, null, 33, 67]);
    expect(t.chancePct).toBeGreaterThan(20);
    expect(t.chancePct).toBeLessThan(50);
  });

  it("offers to cancel once there is almost no chance, but never on the last life", () => {
    const t = trackSoloTeam([done(12), player({}), player({}), player({}), player({})], 260, NOW);
    expect(t.advice).toBe("cancel");
    expect(soloAdviceText(t, 3)).toContain("cancel it on Sorare if you want");
    expect(soloAdviceText(t, 0)).toContain("last life: let it run");
    // No game to come: cancelling frees nothing earlier.
    const last = trackSoloTeam([done(12), done(20), player({ state: "live", tipOffMs: NOW - 3_600_000 })], 260, NOW);
    expect(last.advice).toBe("unlikely");
  });

  it("does not judge a team by the first minutes of one game", () => {
    // The owner's team of 2026-12-31: 2% before the first game, one player on 0 after half an hour.
    const team = (score: number) =>
      trackSoloTeam([player({ expected: 26, state: "live", score, tipOffMs: NOW - 32 * 60_000 }), ...[55, 46, 39, 36].map((expected) => player({ expected }))], 260, NOW);
    expect(team(0).startPct).toBeLessThan(5);
    for (const score of [0, 3, 8]) expect(soloAdviceText(team(score), 2)).toBe("Too early to say. Let it run.");
  });

  it("knows that a long shot stays one while it does what was expected", () => {
    const t = trackSoloTeam([done(26), ...[55, 46, 39, 36].map((expected) => player({ expected }))], 260, NOW);
    expect(t.advice).toBe("long_shot");
  });

  it("never suggests to cancel before the first game", () => {
    expect(trackSoloTeam([1, 2, 3, 4, 5].map(() => player({ expected: 20 })), 260, NOW).advice).toBe("not_started");
  });

  it("knows a reached and a missed target", () => {
    expect(trackSoloTeam([done(150), done(120), player({})], 260, NOW)).toMatchObject({ advice: "reached", chancePct: 100, needed: 0 });
    expect(trackSoloTeam([done(150), done(100)], 260, NOW)).toMatchObject({ advice: "missed", chancePct: 0, needed: 10 });
  });

  it("counts nothing from a player who is out, and less from a running game", () => {
    expect(trackSoloTeam([done(100), player({ out: true })], 260, NOW)).toMatchObject({ chancePct: 0, playersLeft: 0 });
    expect(shareLeft(NOW - 75 * 60_000, NOW)).toBeCloseTo(0.5, 2);
    expect(shareLeft(NOW - 5 * 60_000, NOW)).toBe(1);
    expect(shareLeft(NOW - 5 * 3_600_000, NOW)).toBeGreaterThan(0);
  });

  it("adds the card bonus to Sorare's score, also without the card in the gallery", () => {
    const game = { gameId: "g", tipOffIso: "2026-12-31T02:00:00Z", state: "done" as const, players: { "tyrese-maxey-20001104": { score: 40, projected: 35 } } };
    const team = { id: "t", cards: [{ cardSlug: "c", playerSlug: "tyrese-maxey-20001104", gameId: "g", bonus: 1.25 }] };
    expect(trackedPlayers(team, { g: game }, [], () => ({ points: 0, out: false }))[0]).toMatchObject({ name: "Tyrese Maxey", score: 50, expected: 43.75, state: "done" });
  });
});

describe("Sorare's projection for the game that is played", () => {
  const card = { playerSlug: "a", playerName: "Star A", teamSlug: "phi", starCost: 4, l10: 40, sorareClassicProjected: 39, sorareDailyProjected: null } as unknown as GalleryCard;
  it("replaces the other Game Week's number only for the same day", () => {
    const at = (day: string, points = 35) => withGameProjections([card], { a: { points, day } }, { phi: "2026-12-30" })[0];
    expect(at("2026-12-30").sorareDailyProjected).toBe(35);
    expect(at("2027-01-01")).toBe(card);
    expect(at("2026-12-30", 0)).toMatchObject({ sorareDailyProjected: 0, sorareClassicProjected: 0 });
  });
  it("finds teams whose missing star is still projected", () => {
    const out = { "star a": { status: "OUT" } } as unknown as Parameters<typeof teamsWithUnknownAbsence>[1];
    expect(teamsWithUnknownAbsence([{ ...card, sorareDailyProjected: 33 }], out)).toEqual({ phi: true });
    expect(teamsWithUnknownAbsence([{ ...card, sorareDailyProjected: 0 }], out)).toEqual({});
  });
});
