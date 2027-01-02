import { describe, expect, it } from "vitest";
import type { GalleryCard } from "../shared/types";
import { teamsWithUnknownAbsence, withGameProjections } from "./commonSetMath";
import { shareLeft, soloAdviceText, soloPlayerText, trackedPlayers, trackSoloTeam, type TrackedPlayer } from "./soloTrackMath";

const NOW = Date.parse("2026-12-31T20:00:00Z");
const player = (over: Partial<TrackedPlayer>): TrackedPlayer => ({
  playerSlug: "p", cardSlug: "c", bonus: 1, name: "Some Player", expected: 40, score: 0, state: "pre", tipOffMs: NOW + 3_600_000, ...over,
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

  // The owner's team of 2026-12-31: about 2% before the first game, one player on 0 after half an hour.
  const running = (score: number, swap?: { belowPct: number; freshPct: number }) =>
    trackSoloTeam([player({ expected: 26, state: "live", score, tipOffMs: NOW - 32 * 60_000 }), ...[55, 46, 39, 36].map((expected) => player({ expected }))], 260, NOW, swap);

  it("lets a long shot run when a new team is not worth more", () => {
    for (const score of [0, 3, 8]) {
      const text = soloAdviceText(running(score, { belowPct: 0, freshPct: 3 }));
      expect(text).toMatch(/let it run/i);
      expect(text).toContain("A new team now would not be worth more.");
    }
    // Nothing known about a new team: no claim about it.
    expect(soloAdviceText(running(0))).not.toContain("new team");
  });

  it("offers a new team early, with the time of the next game, when it is worth more", () => {
    const t = running(0, { belowPct: 3, freshPct: 4 });
    expect(t).toMatchObject({ advice: "swap", nextTipMs: NOW + 3_600_000 });
    expect(soloAdviceText(t)).toMatch(/better try now \(4%, this one (under 1|1|2)%\).*before .*costs its life, like a missed one/);
    // Not for a hair, and not when all its players have started.
    expect(running(0, { belowPct: t.chancePct + 0.3, freshPct: 4 }).advice).not.toBe("swap");
    const late = trackSoloTeam([done(12), done(20), player({ state: "live", tipOffMs: NOW - 3_600_000 })], 260, NOW, { belowPct: 5, freshPct: 6 });
    expect(late.advice).toBe("unlikely");
  });

  it("never suggests to cancel before the first game", () => {
    expect(trackSoloTeam([1, 2, 3, 4, 5].map(() => player({ expected: 20 })), 260, NOW).advice).toBe("not_started");
  });

  // 2026-12-31: Suns game due at 02:00, Sorare's data still "scheduled" at 02:09, the team locked on Sorare.
  it("counts a team as started from the scheduled time on", () => {
    const team = (minutesAgo: number) =>
      trackSoloTeam([player({ tipOffMs: NOW - minutesAgo * 60_000 }), ...[1, 2, 3, 4].map(() => player({}))], 260, NOW);
    expect(team(0).advice).not.toBe("not_started");
    expect(soloAdviceText(team(5))).not.toMatch(/change it/);
    expect(team(5).players[0]).toMatchObject({ state: "pre", score: 0 });
    expect(team(-1).advice).toBe("not_started");
    expect(soloAdviceText(team(-1))).toMatch(/change it for free until .*\d/);
    // Due 5 minutes ago and ruled out: still nothing to come from him.
    expect(trackSoloTeam([done(100), player({ out: true, tipOffMs: NOW - 5 * 60_000 })], 260, NOW).chancePct).toBe(0);
  });

  it("names the first game of the whole team as the deadline, also when that player is out", () => {
    const t = trackSoloTeam([player({ out: true, tipOffMs: NOW + 30 * 60_000 }), player({}), player({})], 260, NOW);
    expect(t).toMatchObject({ advice: "not_started", lockMs: NOW + 30 * 60_000, nextTipMs: NOW + 3_600_000 });
    const time = new Date(NOW + 30 * 60_000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    expect(soloAdviceText(t)).toContain(`until ${time}`);
  });

  it("does not use up a delayed game before it starts", () => {
    const at = (tipOffMs: number) => trackSoloTeam([player({ tipOffMs }), player({})], 100, NOW, { belowPct: 5, freshPct: 6 });
    expect(at(NOW - 70 * 60_000).chancePct).toBe(at(NOW + 60_000).chancePct);
    expect(at(NOW - 70 * 60_000).lockMs).toBeNull();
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
    // The page did not say the bonus: the card in the gallery does. Real numbers of 2026-12-31: 56 +25% = 70.
    const live = { ...game, players: { "tyrese-maxey-20001104": { score: 56, projected: 35 } } };
    const card = { slug: "c", playerName: "Tyrese Maxey", powerMultiplier: 1.25 } as unknown as GalleryCard;
    for (const bonus of [null, 1]) {
      const unknown = { id: "t", cards: [{ ...team.cards[0], bonus }] };
      expect(trackedPlayers(unknown, { g: live }, [card], () => ({ points: 44, out: false }))[0]).toMatchObject({ score: 70, bonus: 1.25 });
    }
  });
});

describe("expected against real points", () => {
  const maxey = player({ name: "Tyrese Maxey", bonus: 1.25, expected: 49.3, score: 65.3, plain: 52.2, state: "done" });
  const team = (over: Partial<TrackedPlayer> = {}) => trackSoloTeam([{ ...maxey, ...over }, ...[50, 45, 42].map((expected) => player({ expected }))], 210, NOW);

  it("says how far he is from the expectation and what that did to the chance", () => {
    const t = team();
    expect(t.players.map((p) => p.against)).toEqual([16, null, null, null]);
    expect(t.players[0].usualChancePct).toBeLessThan(t.chancePct - 10);
    expect(soloPlayerText(t.players[0], t)).toMatch(/^Tyrese Maxey: 65 \(52 \+25% card bonus\), expected 49\. With 49 the team's chance would be \d+%, not \d+%\.$/);
    expect(soloPlayerText(t.players[1], t)).toMatch(/^Some Player needs \d+ in total\. Expected: 50\.$/);
  });

  it("does not claim a change where there is none, and names a player who did not play", () => {
    const same = team({ score: 49.3, plain: 39.4 });
    expect(soloPlayerText(same.players[0], same)).not.toContain("chance");
    const absent = team({ score: 0, plain: 0, didNotPlay: true });
    expect(soloPlayerText(absent.players[0], absent)).toMatch(/^Tyrese Maxey did not play\. Expected: 49\. With 49/);
  });

  it("keeps Sorare's number for the finished game, also when he is out for the next one", () => {
    const game = { gameId: "g", tipOffIso: "2026-12-31T02:00:00Z", state: "done" as const, players: { m: { score: 56, projected: 39.47 } } };
    const entered = { id: "t", cards: [{ cardSlug: "c", playerSlug: "m", gameId: "g", bonus: 1.25 }] };
    const card = { slug: "c", playerName: "M", powerMultiplier: 1.25 } as unknown as GalleryCard;
    const [p] = trackedPlayers(entered, { g: game }, [card], () => ({ points: 0, out: true }));
    expect(p).toMatchObject({ score: 70, plain: 56 });
    expect(p.expected).toBeCloseTo(49.3, 1);
    expect(p.out).toBeUndefined();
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
