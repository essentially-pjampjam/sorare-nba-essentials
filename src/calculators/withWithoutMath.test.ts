import { describe, expect, it } from "vitest";
import type { InjuryReportEntry, PlayerRecentScores } from "../shared/types";
import { bestRecentScores, lineupRole, scoresWithoutMissing, teamsMissingSomeone, withWithout } from "./withWithoutMath";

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

const out = (playerName: string, teamName = "Philadelphia 76ers", status: InjuryReportEntry["status"] = "OUT") => ({
  [playerName.toLowerCase()]: { playerName, normalizedName: playerName.toLowerCase(), teamName, status, rawStatus: status, comment: "" },
});
const player = (playerName: string, scores: (number | null)[], sameTeamThroughout = true): PlayerRecentScores => ({
  playerSlug: playerName.toLowerCase(),
  playerName,
  scores,
  sameTeamThroughout,
});

describe("scoresWithoutMissing", () => {
  const bona = player("Bona", [20, 14, 43, 7, 9, 14, 11, 12]);
  const embiid = player("Joel Embiid", [null, null, null, 40, 41, 42, 39, 38]);

  it("compares with the best missing teammate who has enough games on both sides", () => {
    const james = player("LeBron James", [null, 46, 43, 50, 51, 52, 53, 54]);
    const injuries = { ...out("Joel Embiid"), ...out("LeBron James", undefined, "DOUBTFUL") };
    expect(scoresWithoutMissing("bona", [bona, james, embiid], injuries)).toEqual({
      missingName: "Embiid",
      without: { games: 3, median: 20, best: 43 },
      with: { games: 5, median: 11, best: 14 },
    });
  });

  it("says nothing after a trade, for a bench player or when nobody is missing", () => {
    const injuries = out("Joel Embiid");
    expect(scoresWithoutMissing("bona", [bona, { ...embiid, sameTeamThroughout: false }], injuries)).toBeNull();
    expect(scoresWithoutMissing("bona", [{ ...bona, sameTeamThroughout: false }, embiid], injuries)).toBeNull();
    expect(scoresWithoutMissing("bona", [bona, player("Joel Embiid", [null, null, null, 4, 5, 6, 3, 2])], injuries)).toBeNull();
    expect(scoresWithoutMissing("bona", [bona, embiid], out("Joel Embiid", undefined, "QUESTIONABLE"))).toBeNull();
    expect(scoresWithoutMissing("joel embiid", [bona, embiid], injuries)).toBeNull();
  });

  it("uses the full name when two teammates share a last name", () => {
    const team = [bona, embiid, player("Arthur Embiid", [])];
    expect(scoresWithoutMissing("bona", team, out("Joel Embiid"))?.missingName).toBe("Joel Embiid");
  });
});

describe("teamsMissingSomeone", () => {
  it("lists each team once, not for the injured player himself", () => {
    const injuries = { ...out("Joel Embiid"), ...out("Kawhi Leonard", "LA Clippers") };
    const cards = [
      { playerName: "Adem Bona", teamSlug: "philadelphia-76ers" },
      { playerName: "Tyrese Maxey", teamSlug: "philadelphia-76ers" },
      { playerName: "Kawhi Leonard", teamSlug: "la-clippers" },
      { playerName: "Luka Doncic", teamSlug: "los-angeles-lakers" },
      { playerName: "Free Agent", teamSlug: null },
    ];
    expect(teamsMissingSomeone(cards, injuries)).toEqual(["philadelphia-76ers"]);
  });
});

describe("lineupRole", () => {
  it("goes by stars and never calls a bench player a starter", () => {
    expect([5, 4.5, 4, 2.5, 2, 1].map((s) => lineupRole(s))).toEqual(["Star", "Star", "Starter", "Starter", "Cheap pick", "Cheap pick"]);
    expect(lineupRole(3, 15)).toBeNull();
    expect(lineupRole(3, 30)).toBe("Starter");
  });
});
