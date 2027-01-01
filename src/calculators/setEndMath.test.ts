import { describe, expect, it } from "vitest";
import type { SetTeam } from "./setCollectionsMath";
import { giftFor, isSetEnding, playersToNextGift, packDays, packsToFind, planMissions, type SetCollectTask, type SetEndData, taskTeams, wantedPlayers } from "./setEndMath";

const NOW = Date.parse("2027-01-01T08:00:00Z");
const END = Date.parse("2027-01-07T03:00:00Z");
const team = (slug: string, owned: number, total: number, missing: string[] | null): SetTeam => ({
  slug: `${slug}-common-2026-27-next-set`,
  name: slug,
  ownedPlayers: owned,
  totalPlayers: total,
  ownedVersions: owned,
  totalVersions: total * 3,
  missing: missing?.map((m) => ({ slug: m, name: m.toUpperCase() })) ?? null,
});
const TEAMS = [
  team("spurs", 15, 17, ["wemby", "gillespie"]),
  team("lakers", 15, 16, ["carr"]),
  team("nuggets", 14, 16, ["jokic", "hopkins"]),
  team("thunder", 14, 15, ["sga"]),
  team("hawks", 17, 17, []),
];
const WEST: SetCollectTask = {
  title: "Collect Top 4 West Conf",
  counts: "cards",
  progress: 58,
  target: 60,
  reward: { kind: "gems", amount: 25 },
  sampleTeams: ["spurs", "thunder", "nuggets", "lakers"],
};
const game = (iso: string, ...teamSlugs: string[]) => ({ tipMs: Date.parse(iso), teamSlugs });
const data = (over: Partial<SetEndData> = {}): SetEndData => ({
  setSlug: "next-set",
  lastGameMs: END,
  closesMs: null,
  tasks: [WEST],
  games: [
    game("2027-01-02T00:00:00Z", "spurs", "wizards"),
    game("2027-01-02T01:00:00Z", "magic", "celtics"),
    game("2027-01-03T20:30:00Z", "lakers", "raptors"),
    // After midnight UTC, but still January 3 for Sorare.
    game("2027-01-04T01:00:00Z", "spurs", "thunder"),
    game("2027-01-04T01:00:00Z", "nuggets", "pistons"),
  ],
  playerChances: {},
  ...over,
});

describe("End of a Set", () => {
  it("runs from the last week until the Set is closed", () => {
    expect(isSetEnding(END, NOW)).toBe(true);
    expect(isSetEnding(END, END - 9 * 86_400_000)).toBe(false);
    expect(isSetEnding(END, END + 11 * 3_600_000)).toBe(true);
    expect(isSetEnding(END, END + 12 * 3_600_000)).toBe(false);
    // The closing time from Sorare's page counts more than the usual 12 hours.
    expect(isSetEnding(END, END + 13 * 3_600_000, END + 14 * 3_600_000)).toBe(true);
    expect(isSetEnding(END, END + 11 * 3_600_000, END + 10 * 3_600_000)).toBe(false);
  });

  it("finds a mission's teams by their numbers, never by its title", () => {
    expect(taskTeams(WEST, TEAMS)?.map((t) => t.name)).toEqual(["spurs", "thunder", "nuggets", "lakers"]);
    // A Holo mission lists cards of any team: the players do not add up.
    expect(taskTeams({ ...WEST, progress: 5, target: 6 }, TEAMS)).toBeNull();
    expect(taskTeams({ ...WEST, sampleTeams: ["spurs", "unknown"] }, TEAMS)).toBeNull();
  });

  it("says nothing while a team's missing players are not loaded", () => {
    const some = TEAMS.map((t) => (t.name === "lakers" ? { ...t, missing: null } : t));
    expect(wantedPlayers(WEST, some)).toBeNull();
    expect(planMissions(data(), some, [], NOW)[0].namesMissing).toBe(true);
    expect(planMissions(data(), TEAMS, [], NOW)[0].namesMissing).toBe(false);
  });

  it("counts teams that miss one player for the mission about complete teams", () => {
    const task: SetCollectTask = { ...WEST, counts: "teams", progress: 1, target: 2, sampleTeams: [] };
    expect(wantedPlayers(task, TEAMS)?.map((w) => w.slug)).toEqual(["carr", "sga"]);
    expect(wantedPlayers({ ...task, target: 4 }, TEAMS)).toBeNull();
  });

  it("picks the day on which most missing players are in the Live Today packs", () => {
    const days = packDays(data().games, wantedPlayers(WEST, TEAMS)!, NOW);
    expect(days[0]).toEqual({ day: "2027-01-03", players: 6, teams: 6 });
    expect(days[1]).toEqual({ day: "2027-01-01", players: 2, teams: 4 });
  });

  it("estimates packs only when enough of the players are in them", () => {
    expect(packsToFind({ a: 0.5, b: 0.5 }, ["a", "b"], 1)).toBe(1);
    expect(packsToFind({ a: 0.1 }, ["a", "b"], 1)).toBe(7);
    expect(packsToFind({ a: 0.5 }, ["a", "b"], 2)).toBeNull();
    expect(packsToFind({ a: 0.00001 }, ["a"], 1)).toBeNull();
  });

  it("compares the gems won with the gems the packs cost", () => {
    const packs = [
      { slug: "silver", title: "Silver", price: 10, currency: "COMMON_GEM" },
      { slug: "gold", title: "Gold", price: 50, currency: "COMMON_GEM" },
      { slug: "bronze", title: "Bronze", price: 1000, currency: "COMMON_ESSENCE" },
    ];
    const chances = { carr: 0.1, gillespie: 0.1, hopkins: 0.1 };
    const [plan] = planMissions(data({ playerChances: { silver: chances, gold: chances, bronze: chances } }), TEAMS, packs, NOW);
    expect(plan.gems).toMatchObject({ pack: { slug: "silver" }, count: 7, cost: 70 });
    expect(plan.essence).toMatchObject({ count: 7, cost: 7000 });
    expect(plan.gemProfit).toBe(-45);
    expect(plan.reward).toBe("25 gems");
  });

  it("puts the nearest mission first and leaves out the hopeless one", () => {
    const tasks: SetCollectTask[] = [
      { ...WEST, title: "Legendary", progress: 0, target: 1, sampleTeams: [] },
      { ...WEST, title: "Eclipse", progress: 5, target: 6, sampleTeams: [] },
      { ...WEST, title: "Done", progress: 10, target: 10, sampleTeams: [] },
      WEST,
    ];
    const plan = planMissions(data({ tasks }), TEAMS, [], NOW);
    expect(plan.map((p) => p.title)).toEqual(["Done", WEST.title, "Eclipse"]);
    expect(plan[0].claim).toBe(true);
    expect(plan[2].day).toBeNull();
  });

  it("knows the bonus for the next Set from the share of players", () => {
    expect(giftFor(478, 498)).toEqual({ essence: 9000, gems: 10 });
    expect(giftFor(579, 1588)).toEqual({ essence: 3000, gems: 0 });
    expect(giftFor(7, 10)).toEqual({ essence: 7000, gems: 10 });
    expect(giftFor(498, 498)).toEqual({ essence: 10000, gems: 10 });
    expect(giftFor(0, 0)).toBeNull();
  });

  it("counts the players to the next step of that bonus", () => {
    expect(playersToNextGift(478, 498)).toEqual({ players: 20, essence: 10000, gems: 10 });
    // 6 of 10 is 60%: one more brings the gems too.
    expect(playersToNextGift(6, 10)).toEqual({ players: 1, essence: 7000, gems: 10 });
    // 10% of 498 is 49.8: the 50th player reaches it.
    expect(playersToNextGift(49, 498)).toEqual({ players: 1, essence: 1000, gems: 0 });
    expect(playersToNextGift(498, 498)).toBeNull();
    expect(playersToNextGift(0, 0)).toBeNull();
  });
});
