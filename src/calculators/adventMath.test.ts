import { describe, expect, it } from "vitest";
import type { AdventTrack } from "../shared/types";
import { adventDoorState, adventStateText, isAdventVisible, newerAdventTrack } from "./adventMath";

const NOW = Date.parse("2026-12-23T07:10:00Z");
const NEXT = Date.parse("2026-12-23T22:00:00Z");
/** As read live on 2026-12-23: 23 doors opened, the last one opens at 22:00 UTC. */
const track: AdventTrack = { id: "t", total: 24, nextDoor: 24, nextOpenAtMs: NEXT, seenAtMs: NOW };

describe("advent calendar", () => {
  it("counts down, then turns ready by itself", () => {
    const waiting = adventDoorState(track, NOW);
    expect(waiting.kind).toBe("waiting");
    expect(adventStateText(waiting, NOW)).toBe("Opened · Door 24 of 24 in 14h 50m");
    const ready = adventDoorState(track, NEXT);
    expect(ready.kind).toBe("ready");
    expect(adventStateText(ready, NEXT)).toBe("Door 24 of 24 is ready to open");
  });

  it("ends after the last door and hides after December 24", () => {
    const done = { ...track, nextDoor: null, nextOpenAtMs: null };
    expect(adventDoorState(done, NOW).kind).toBe("finished");
    const jan = Date.parse("2027-01-10T12:00:00Z");
    expect(isAdventVisible(done, jan)).toBe(false);
    expect(isAdventVisible(track, jan)).toBe(false);
    expect(isAdventVisible(null, NOW)).toBe(true);
    expect(isAdventVisible(done, Date.parse("2026-12-25T08:00:00Z"))).toBe(false);
  });

  it("ignores an old tab that is behind, and last year's calendar", () => {
    const stale = { ...track, nextDoor: 23, nextOpenAtMs: null, seenAtMs: NOW + 60_000 };
    expect(newerAdventTrack(track, stale)?.nextDoor).toBe(24);
    const nextYear = { ...track, id: "n", nextDoor: 1, nextOpenAtMs: null, seenAtMs: NOW + 343 * 86_400_000 };
    expect(newerAdventTrack(track, nextYear)?.nextDoor).toBe(1);
    expect(adventDoorState(track, nextYear.seenAtMs).kind).toBe("unknown");
  });
});
