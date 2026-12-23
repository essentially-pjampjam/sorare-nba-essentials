import { afterEach, describe, expect, it } from "vitest";
import { getCompetitionEntryLimit, getFormatStarCap } from "../calculators/lineupOptimizerMath";
import { getAllocatorContests } from "../calculators/portfolioAllocatorMath";
import {
  BUILTIN_GAME_RULES,
  boardKindFromSlug,
  diffGameRules,
  findCompetitionRule,
  parseRuleBoard,
  setLiveGameRules,
  type GameRules,
} from "./gameRules";

const GW = "nba-25-28-dec-2026-";
/** Shape and values as returned by Sorare's API on 2026-12-23. */
const champion = {
  slug: `${GW}nba_super_rare_champion`,
  displayName: "Super Rare Champion",
  teamsCap: 3,
  rarityType: "super_rare",
  isArena: false,
  seasonality: "ALL_SEASONS",
  displayedTypedRules: [
    { __typename: "So5ScarcityRule", rarities: ["unique", "super_rare"] },
    { __typename: "So5SameActiveClubRule", boundaries: { max: 4 } },
    { __typename: "So5AverageScoresRule", averageType: "STARS", max: 16 },
    { __typename: "So5AppearancesRule" },
  ],
};
const veterans = {
  slug: `${GW}nba_limited_arena_140_veterans-fba89e7b-ec85-4c9b-b29b-9f1f90641d30`,
  displayName: "Veterans",
  teamsCap: null,
  rarityType: "limited",
  isArena: true,
  seasonality: "ALL_SEASONS",
  displayedTypedRules: [
    { __typename: "So5AgeRule", age: { min: 30, max: null } },
    { __typename: "So5AverageScoresRule", averageType: "STARS", max: 11 },
    { __typename: "So5EntryItemRule", entryItem: { quantity: 150 } },
  ],
};

const withChange = (kind: string, patch: object): GameRules => ({
  ...BUILTIN_GAME_RULES,
  source: "live",
  boards: BUILTIN_GAME_RULES.boards.map((b) => (b.kind === kind ? { ...b, ...patch } : b)),
});

describe("gameRules", () => {
  afterEach(() => setLiveGameRules(null));

  it("reads Sorare's boards and matches the built-in copy", () => {
    for (const raw of [champion, veterans]) {
      const rule = parseRuleBoard(raw);
      const builtin = BUILTIN_GAME_RULES.boards.find((b) => b.kind === rule?.kind);
      expect(rule).toMatchObject({
        format: builtin?.format,
        starCap: builtin?.starCap,
        entryLimit: builtin?.entryLimit,
        entryCost: builtin?.entryCost,
        ageScope: builtin?.ageScope,
      });
    }
    expect(boardKindFromSlug(`${GW}nba_limited_arena_75-df09ea25-2c6c-40ff-9735-32ac92b893ca`)).toBe("limited_arena_75");
  });

  it("applies a live change everywhere and goes back to the fallback", () => {
    expect(getFormatStarCap("champion_16")).toBe(16);
    setLiveGameRules({
      ...withChange("limited_in_season_champion", { starCap: 15, entryLimit: 7 }),
      boards: withChange("limited_in_season_champion", { starCap: 15, entryLimit: 7 }).boards.map((b) =>
        b.kind === "limited_champion" ? { ...b, starCap: 15 } : b,
      ),
    });
    expect(getFormatStarCap("champion_16")).toBe(15);
    expect(getCompetitionEntryLimit({ format: "champion_16", rarity: "limited", seasonScope: "in_season" })).toBe(7);
    expect(getAllocatorContests("limited").find((c) => c.id === "in_season_champion")?.label).toBe("In-Season Champion 15★");
    setLiveGameRules(null);
    expect(getFormatStarCap("champion_16")).toBe(16);
  });

  it("uses the right cap for age rooms and rarity", () => {
    expect(getFormatStarCap("arena_champion_15", "veterans")).toBe(11);
    expect(findCompetitionRule({ format: "champion_16", rarity: "super_rare" })?.allowedRarities).toEqual(["super_rare", "unique"]);
  });

  it("reports changed, new and unknown competitions", () => {
    const next = withChange("rare_champion", { entryLimit: 4 });
    const fresh = parseRuleBoard({
      slug: `${GW}nba_limited_in_season_underdog`,
      displayName: "Limited Underdog",
      rarityType: "limited",
      teamsCap: 2,
      seasonality: "IN_SEASON",
      displayedTypedRules: [{ __typename: "So5AverageScoresRule", averageType: "STARS", max: 8 }],
    });
    expect(fresh).toMatchObject({ format: null, starCap: 8, entryLimit: 2 });
    next.boards.push(fresh!);
    const changes = diffGameRules(BUILTIN_GAME_RULES, next);
    expect(changes).toHaveLength(2);
    expect(changes[0]).toMatchObject({ type: "changed", field: "entryLimit", from: "3", to: "4" });
    expect(changes[1]).toMatchObject({ type: "new", kind: "limited_in_season_underdog" });
  });

  it("keeps the known value when Sorare sends something that makes no sense", () => {
    const bad = parseRuleBoard({ ...champion, teamsCap: 9999, displayedTypedRules: [{ __typename: "So5AverageScoresRule", averageType: "STARS", max: 0 }] });
    expect(bad?.entryLimit).toBe(3);
    expect(bad?.starCap).toBe(16);
  });
});
