import { describe, expect, it } from "vitest";
import { expectedMinutes, latestMinutesByName, type GameMinutes } from "./recentMinutesMath";

describe("recent minutes", () => {
  it("takes the latest games a player was in, newest first", () => {
    const games: GameMinutes[] = [
      { dateIso: "2026-12-17T00:00Z", minutes: { "nikola vucevic": 12, "goga bitadze": 28 } },
      { dateIso: "2026-12-22T00:00Z", minutes: { "nikola vucevic": 26 } },
      { dateIso: "2026-12-19T00:00Z", minutes: { "nikola vucevic": 33 } },
      { dateIso: "2026-12-20T00:00Z", minutes: { "nikola vucevic": 31, "jett howard": 0 } },
    ];
    expect(latestMinutesByName(games)).toEqual({ "nikola vucevic": [26, 31, 33], "goga bitadze": [28] });
  });

  it("moves a bench player who became the starter out of the bench range", () => {
    expect(expectedMinutes(16, [26, 31, 33])).toBe(23);
  });

  it("works the other way for a starter who lost the job", () => {
    expect(expectedMinutes(30, [12, 10, 14])).toBe(21);
  });

  it("keeps the season average with fewer than two recent games", () => {
    expect(expectedMinutes(30, [8])).toBe(30);
    expect(expectedMinutes(30, undefined)).toBe(30);
  });
});
