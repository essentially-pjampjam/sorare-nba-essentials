import { describe, expect, it } from "vitest";
import type { GalleryCard } from "../shared/types";
import { generateTopLineups } from "./lineupOptimizerMath";

let seed = 7;
const rnd = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
const TEAMS = Array.from({ length: 30 }, (_, i) => `team-${i}`);
const card = (i: number): GalleryCard => {
  const l10 = 8 + 42 * rnd();
  // Stars follow the points closely, so the cap decides everything: the hardest case for the search.
  const starCost = Math.max(1, Math.min(5, Math.round((l10 / 9 + (rnd() - 0.5) * 0.6) * 2) / 2));
  return {
    slug: `c${i}`, rarity: "common", seasonYear: 2026, inSeasonEligible: true, grade: 0, powerMultiplier: 1 + Math.floor(rnd() * 5) * 0.05, teamName: "T", teamSlug: TEAMS[i % 30],
    playerSlug: `p${i}`, playerName: `P ${i}`, positions: ["basketball_guard"], l10, l5: l10, sorareClassicProjected: null, sorareDailyProjected: null, starCost,
  };
};

describe("search for the best team under the star cap", () => {
  // The search leaves out teams that cannot win. Trying every single team shows that it never leaves out the best.
  it("finds the same best score as trying every team", () => {
    for (let round = 0; round < 12; round += 1) {
      const cards = Array.from({ length: 22 }, (_, i) => card(i));
      const { lineups, evaluatedPool: p } = generateTopLineups(cards, {
        format: "champion_16", rarityFilter: "common", projectionSource: "blended_smart", customProjectionsRaw: "", injuriesByName: {},
        gamesPerTeam: Object.fromEntries(TEAMS.map((t) => [t, 1])), singleGameScoring: true, inSeasonOnly: false, minInSeasonCards: 0, excludeOut: true, excludeQuestionable: false, disjointAcrossLineups: false, maxLineups: 1, captainBonusPct: 0,
      });
      let best = 0;
      const walk = (from: number, left: number, stars: number, points: number): void => {
        if (stars > 16) return;
        if (left === 0) return void (best = Math.max(best, points));
        for (let i = from; i <= p.length - left; i += 1) walk(i + 1, left - 1, stars + p[i].card.starCost, points + p[i].effectiveScore);
      };
      walk(0, 5, 0, 0);
      expect(lineups[0].totalStars).toBeLessThanOrEqual(16);
      // Within the margin in which a team with more stars is preferred.
      expect(lineups[0].totalScore).toBeGreaterThan(best - 0.25);
      expect(lineups[0].totalScore).toBeLessThan(best + 0.1);
    }
  });
});
