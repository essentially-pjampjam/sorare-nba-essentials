import { describe, expect, it } from "vitest";
import type { PlayCall } from "../calculators/playOrSkipMath";
import { playCallPage, playCallPill, readAtLine } from "./playCallView";

const call = (over: Partial<PlayCall> = {}): PlayCall => ({
  tone: "play",
  title: "Play: enter 4 teams",
  reasons: ["92% today."],
  target: 180,
  level: 2,
  todayPct: 92,
  nextPct: 40,
  ...over,
});

describe("playCallView", () => {
  it("knows the Set Solo and Squad pages only", () => {
    expect(playCallPage("/nba/series/play")).toBe("solo");
    expect(playCallPage("/nba/series/7f0e2b7e-4f60-4851-ba48-9a3ee38a2aa8/lineups")).toBe("solo");
    expect(playCallPage("/nba/series/squad/members")).toBe("squad");
    expect(playCallPage("/nba/series/shop")).toBeNull();
    expect(playCallPage("/nba/essence/limited")).toBeNull();
  });

  it("says when the Sorare data was read", () => {
    expect(readAtLine(Date.UTC(2026, 11, 24, 9, 5))).toMatch(/^Read from Sorare at .*05.*\.$/);
  });

  it("labels the pill by mode and advice", () => {
    expect(playCallPill(call({ tone: "sit_out" }), "squad")).toEqual({ text: "Squad: Skip", tone: "hold" });
    expect(playCallPill(call({ tone: "split", enterToday: 1 }), "solo")).toEqual({ text: "Solo: Play 1", tone: "go" });
    expect(playCallPill(call({ tone: "play", enterToday: 4 }), "solo").text).toBe("Solo: Play");
    expect(playCallPill(call({ tone: "split", enterToday: 1, entered: 1 }), "solo").text).toBe("Solo: Add 1");
    expect(playCallPill(call({ tone: "wait", enterToday: 0 }), "solo")).toEqual({ text: "Solo: Skip", tone: "hold" });
    expect(playCallPill(call({ tone: "set", enterToday: 0, entered: 1 }), "solo")).toEqual({ text: "Solo: Team set", tone: "go" });
  });
});
