import { describe, expect, it } from "vitest";
import { isProOrArenaLineupUrl } from "../content/sorareDomParser";
import { keepRealDomLineups } from "./domLineupMerge";
import type { CurrentLineupEntry } from "./types";

const NOW = Date.parse("2026-12-25T20:00:00Z");
const entry = (over: Partial<CurrentLineupEntry>): CurrentLineupEntry => ({
  id: "dom-x", name: "x", leaderboardSlug: "nba_limited_contender", leaderboardName: "Contender", draft: false, cardSlugs: [], captainCardSlug: null,
  playerNames: ["Tyrese Maxey", "Aaron Nesmith"], source: "dom", detectedAt: NOW - 3600_000, ...over,
});

describe("saved page readings", () => {
  it("drop the old guesses that had no competition", () => {
    expect(keepRealDomLineups([entry({ leaderboardSlug: "sorare_pro_lineup", leaderboardName: "Sorare Pro Lineup" })], NOW)).toEqual([]);
  });

  it("keep a lineup with a Game Week, and one without only for a few days", () => {
    const old = NOW - 10 * 24 * 3600_000;
    const kept = keepRealDomLineups([entry({ id: "a", fixtureSlug: "nba-29-dec", detectedAt: old }), entry({ id: "b" }), entry({ id: "c", detectedAt: old }), entry({ id: "d", detectedAt: undefined })], NOW);
    expect(kept.map((l) => l.id)).toEqual(["a", "b"]);
  });

  it("are never made from the daily missions page", () => {
    expect(isProOrArenaLineupUrl("https://sorare.com/nba/play/missions/play/limited")).toBe(false);
    expect(isProOrArenaLineupUrl("https://sorare.com/nba/lineups/pro")).toBe(true);
  });
});
