import { describe, expect, it } from "vitest";
import type { ProProgressRecord } from "../shared/types";
import { detectDefaultWrappedMode, inferRecordSeasonStartYear } from "./wrappedMath";

describe("detectDefaultWrappedMode", () => {
  it("selects Regular Season in April", () => {
    expect(detectDefaultWrappedMode(new Date(2026, 3, 15))).toEqual({
      mode: "regular_season",
      seasonBadge: "Regular Season",
    });
  });

  it("selects NBA Playoffs in May and June", () => {
    expect(detectDefaultWrappedMode(new Date(2026, 4, 10))).toEqual({
      mode: "playoffs",
      seasonBadge: "NBA Playoffs",
    });
    expect(detectDefaultWrappedMode(new Date(2026, 5, 20))).toEqual({
      mode: "playoffs",
      seasonBadge: "NBA Playoffs",
    });
  });

  it("selects Year-End Recap from Nov 15 through Dec 31", () => {
    expect(detectDefaultWrappedMode(new Date(2026, 10, 24))).toEqual({
      mode: "year_end",
      seasonBadge: "Year-End Recap",
    });
    expect(detectDefaultWrappedMode(new Date(2026, 11, 20))).toEqual({
      mode: "year_end",
      seasonBadge: "Year-End Recap",
    });
  });

  it("shows Season-to-Date Recap outside peak windows", () => {
    expect(detectDefaultWrappedMode(new Date(2026, 10, 5))).toEqual({
      mode: "regular_season",
      seasonBadge: "Season-to-Date Recap",
    });
    expect(detectDefaultWrappedMode(new Date(2026, 1, 14))).toEqual({
      mode: "regular_season",
      seasonBadge: "Season-to-Date Recap",
    });
  });
});

describe("inferRecordSeasonStartYear", () => {
  it("puts January to September Game Weeks in the season that started the year before", () => {
    const season = (fixtureSlug: string) =>
      inferRecordSeasonStartYear({ fixtureSlug } as ProProgressRecord, 2000);
    expect(season("nba-1-3-jan-2027")).toBe(2026);
    expect(season("nba-30-dec-2-jan-2027")).toBe(2026);
    expect(season("nba-5-8-jun-2027")).toBe(2026);
    expect(season("nba-23-26-oct-2026")).toBe(2026);
    expect(season("nba-25-28-dec-2026")).toBe(2026);
  });
});
