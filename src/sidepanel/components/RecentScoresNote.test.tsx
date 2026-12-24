import { describe, expect, it } from "vitest";
import type { InjuryReportEntry, RecentScoresByTeam } from "../../shared/types";
import { answered, askedFor, bestScoresText, loadStatus, teamsToAsk, withoutText, type ScoreLoad } from "./RecentScoresNote";

const TEAM = "philadelphia-76ers";
const byTeam: RecentScoresByTeam = {
  [TEAM]: [
    { playerSlug: "embiid", playerName: "Joel Embiid", scores: [null, null, null, 40, 41, 42], sameTeamThroughout: true },
    { playerSlug: "bona", playerName: "Adem Bona", scores: [20, 13.6, 43.5, 7.1, 9.2, 6], sameTeamThroughout: true },
  ],
};
const injuries: Record<string, InjuryReportEntry> = {
  "joel embiid": {
    playerName: "Joel Embiid",
    normalizedName: "joel embiid",
    teamName: "Philadelphia 76ers",
    status: "OUT",
    rawStatus: "Out",
    comment: "",
  },
};
const bona = { playerSlug: "bona", teamSlug: TEAM };

describe("recent score texts", () => {
  it("writes one short line per fact", () => {
    expect(withoutText(bona, byTeam, injuries)).toBe("Without Embiid: median 20 in 3 games (with: 7 in 3)");
    expect(bestScoresText(bona, byTeam)).toBe("Best of last 6 team games: 43.5, then 20 (played 6)");
  });

  it("shows nothing while a team is not loaded", () => {
    expect(withoutText(bona, {}, injuries)).toBeNull();
    expect(bestScoresText({ playerSlug: "bona", teamSlug: null }, byTeam)).toBeNull();
  });
});

describe("loading recent scores", () => {
  const start: ScoreLoad = { byTeam: {}, pending: [], failed: [] };

  it("keeps an answer that arrives after the lineups changed, and asks no team twice", () => {
    const first = askedFor(start, [TEAM]);
    expect(teamsToAsk(first, [TEAM, "miami-heat"])).toEqual(["miami-heat"]);
    const second = answered(askedFor(first, ["miami-heat"]), [TEAM], byTeam);
    expect(second.byTeam).toEqual(byTeam);
    expect(second.pending).toEqual(["miami-heat"]);
    expect(teamsToAsk(second, [TEAM])).toEqual([]);
  });

  it("reports a failed team only while it is shown and asks for it again", () => {
    expect(loadStatus(start, [TEAM])).toEqual({ loading: false, incomplete: false });
    expect(loadStatus(askedFor(start, [TEAM]), [TEAM])).toEqual({ loading: true, incomplete: false });
    const failed = answered(askedFor(start, [TEAM]), [TEAM], {});
    expect(loadStatus(failed, [TEAM])).toEqual({ loading: false, incomplete: true });
    expect(loadStatus(failed, ["miami-heat"])).toEqual({ loading: false, incomplete: false });
    expect(teamsToAsk(failed, [TEAM])).toEqual([TEAM]);
    expect(loadStatus(askedFor(failed, [TEAM]), [TEAM])).toEqual({ loading: true, incomplete: false });
  });
});
