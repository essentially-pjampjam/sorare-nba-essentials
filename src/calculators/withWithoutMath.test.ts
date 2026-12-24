import { describe, expect, it } from "vitest";
import { bestRecentScores, withWithout } from "./withWithoutMath";

const star = [null, null, null, 40, 41, 42, null, 38];

describe("withWithout", () => {
  it("splits a teammate's games by whether the injured player played", () => {
    const mate = [20, 43.5, 13.6, 8, null, 7, 12, 10];
    expect(withWithout(star, mate)).toEqual({
      without: { games: 4, median: 16.8, best: 43.5 },
      with: { games: 3, median: 8, best: 10 },
    });
  });

  it("needs three games on each side and lists that line up", () => {
    expect(withWithout(star, [20, 21, null, 8, 9, 7, null, 10])).toBeNull();
    expect(withWithout(star, [20, 21, 22])).toBeNull();
  });

  it("counts a 0 or a minus score as a played game", () => {
    expect(withWithout([null, null, null, 40, 0, 42], [20, 21, 0, 8, -2, 7])).toEqual({
      without: { games: 3, median: 20, best: 21 },
      with: { games: 3, median: 7, best: 8 },
    });
  });
});

describe("bestRecentScores", () => {
  it("gives the two best scores and the games played", () => {
    expect(bestRecentScores([15.4, null, 43.5, 0, 9])).toEqual({ best: 43.5, secondBest: 15.4, played: 4 });
    expect(bestRecentScores([12, null])).toEqual({ best: 12, secondBest: null, played: 1 });
    expect(bestRecentScores([null, null])).toBeNull();
  });
});
