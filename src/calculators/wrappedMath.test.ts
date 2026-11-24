import { describe, expect, it } from "vitest";
import { detectDefaultWrappedMode } from "./wrappedMath";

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
