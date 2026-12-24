import { describe, expect, it } from "vitest";
import { isPageErrorText, scrapEndText, scrapRowText, scrapTimeLeft } from "./scrapView";

describe("scrap helper texts", () => {
  it("shows what is left of a player that was not finished", () => {
    expect(scrapRowText("missing", 1, 3, "60E")).toBe("1/3 • 2 left");
    expect(scrapRowText("todo", 0, 3, "~60E")).toBe("0/3 • ~60E");
    expect(scrapRowText("done", 3, 3, "60E")).toBe("3/3 • 60E");
  });

  it("only says all when all are selected", () => {
    expect(scrapEndText([{ picked: 3, planned: 3 }])).toMatch(/^All 3 cards selected/);
    const partly = scrapEndText([{ picked: 1, planned: 3 }, { picked: 2, planned: 2 }, { picked: 0, planned: 1 }]);
    expect(partly).toBe("3 of 6 cards selected. 3 cards of 2 players were not found or not selectable on Sorare's page.");
  });

  it("estimates the time from the measured pace, and only once there is one", () => {
    expect(scrapTimeLeft({ ms: 9_000, players: 2, units: 6, unitsLeft: 100 })).toBeNull();
    // 30 seconds for 20 steps, 400 steps to go = 10 minutes.
    expect(scrapTimeLeft({ ms: 30_000, players: 5, units: 20, unitsLeft: 400 })).toBe("about 10 min left");
    expect(scrapTimeLeft({ ms: 30_000, players: 5, units: 20, unitsLeft: 3 })).toBe("about 1 min left");
    expect(scrapTimeLeft({ ms: 30_000, players: 5, units: 20, unitsLeft: 0 })).toBeNull();
  });

  it("knows an error message from normal page text", () => {
    expect(isPageErrorText("Too many requests")).toBe(true);
    expect(isPageErrorText("Something went wrong, please try again later.")).toBe(true);
    expect(isPageErrorText("Derrick White")).toBe(false);
    expect(isPageErrorText("Select Cards to scrap")).toBe(false);
  });
});
