import { describe, expect, it } from "vitest";
import {
  buildSetTeams,
  extractSetEditionTier,
  extractSetSlugFromCard,
  normalizeSetSoloTiming,
  rankDailyPickerCandidates,
} from "./commonSetMath";
import { computeStarCost } from "./lineupOptimizerMath";
import type { GalleryCard, InjuryReportEntry } from "../shared/types";

const COMMON_TEAMS = [
  { slug: "boston-celtics", name: "Boston Celtics" },
  { slug: "denver-nuggets", name: "Denver Nuggets" },
  { slug: "miami-heat", name: "Miami Heat" },
  { slug: "dallas-mavericks", name: "Dallas Mavericks" },
  { slug: "phoenix-suns", name: "Phoenix Suns" },
];

function makeCommon(
  playerSlug: string,
  playerName: string,
  l10: number,
  l5: number,
  proj: number,
): GalleryCard {
  let hash = 0;
  for (let i = 0; i < playerSlug.length; i += 1) {
    hash = (hash * 31 + playerSlug.charCodeAt(i)) >>> 0;
  }
  const team = COMMON_TEAMS[hash % COMMON_TEAMS.length];
  return {
    slug: `${playerSlug}-common`,
    rarity: "common",
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 0,
    powerMultiplier: 1,
    teamName: team.name,
    teamSlug: team.slug,
    playerSlug,
    playerName,
    positions: ["basketball_guard"],
    l10,
    l5,
    sorareClassicProjected: proj,
    sorareDailyProjected: null,
    starCost: computeStarCost(l10),
  };
}

describe("commonSetMath", () => {
  it("ranks Daily Picker candidates against max(20, L10 + 7) and skips OUT players", () => {
    const pool = [
      // Target = max(20, 12+7) = 20. Proj = 29 => +9 edge!
      makeCommon("breakout", "Breakout Kid", 12, 28, 30),
      // Target = max(20, 35+7) = 42. Proj = 38 => -4 edge
      makeCommon("steady", "Steady Vet", 35, 36, 39),
      makeCommon("injured", "Injured Star", 10, 20, 32),
    ];

    const injuries: Record<string, InjuryReportEntry> = {
      "injured star": {
        playerName: "Injured Star",
        normalizedName: "injured star",
        teamName: "Boston Celtics",
        status: "OUT",
        rawStatus: "Out",
        comment: "Knee",
      },
    };

    const ranked = rankDailyPickerCandidates(pool, injuries, {});
    expect(ranked[0].card.playerSlug).toBe("breakout");
    expect(ranked[0].targetScore).toBe(20);
    expect(ranked[0].edgeVsTarget).toBeGreaterThan(4);
    expect(ranked.some((c) => c.card.playerSlug === "injured")).toBe(false);
  });

  it("auto-builds configurable N teams (e.g. 4 teams) in Solo and Squad modes", () => {
    const pool: GalleryCard[] = [];
    for (let i = 1; i <= 20; i += 1) {
      pool.push(makeCommon(`p${i}`, `Player ${i}`, 18 + (i % 8), 22, 35 - i));
    }

    const solo4 = buildSetTeams(pool, {
      mode: "solo",
      teamCount: 4,
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      disjointAcrossTeams: true,
    });
    expect(solo4.soloPicks).toHaveLength(4);
    expect(solo4.soloPicks[0].card.playerSlug).toBe("p1");

    const squad4 = buildSetTeams(pool, {
      mode: "squad",
      teamCount: 4,
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      disjointAcrossTeams: true,
    });
    expect(squad4.squadTeams).toHaveLength(4);
    expect(squad4.squadTeams[0].capUsed).toBeLessThanOrEqual(120);
  });

  it("supports building 8 disjoint Set squads from larger pools without 32-card truncation", () => {
    const largePool: GalleryCard[] = [];
    for (let i = 1; i <= 45; i += 1) {
      largePool.push(makeCommon(`lp${i}`, `Large Player ${i}`, 16 + (i % 6), 20, 46 - i * 0.5));
    }

    const squad8 = buildSetTeams(largePool, {
      mode: "squad",
      teamCount: 8,
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      disjointAcrossTeams: true,
    });
    expect(squad8.squadTeams).toHaveLength(8);
  });

  it("normalizes legacy timing keys, stretches all_days across GW teams, and protects 16-star anchors from duplicate copies", () => {
    expect(normalizeSetSoloTiming("today_first")).toBe("today_tomorrow");
    expect(normalizeSetSoloTiming("any_day")).toBe("all_days");
    expect(normalizeSetSoloTiming("all_days")).toBe("all_days");

    const star45 = makeCommon("anchor-gw", "GW Anchor", 43, 45, 48);
    star45.teamSlug = "denver-nuggets";
    star45.starCost = 4.5;
    const star40 = makeCommon("coanchor-gw", "GW CoAnchor", 38, 40, 42);
    star40.teamSlug = "dallas-mavericks";
    star40.starCost = 4.0;

    // 40 duplicate copies of low-star today players + strong GW players on later teams
    const dups: GalleryCard[] = Array.from({ length: 40 }, (_, idx) => ({
      ...makeCommon("dup-low", "Dup Low", 16, 17, 21),
      slug: `dup-low-${idx}`,
      teamSlug: "boston-celtics",
      starCost: 1.5,
    }));
    const todayStarters: GalleryCard[] = [
      { ...makeCommon("t1", "Today One", 22, 23, 24), teamSlug: "boston-celtics", starCost: 2.5 },
      { ...makeCommon("t2", "Today Two", 22, 23, 24), teamSlug: "miami-heat", starCost: 2.5 },
      { ...makeCommon("t3", "Today Three", 22, 23, 24), teamSlug: "phoenix-suns", starCost: 2.5 },
      { ...makeCommon("t4", "Today Four", 22, 23, 24), teamSlug: "miami-heat", starCost: 2.5 },
    ];

    const gwRes = buildSetTeams([star45, star40, ...dups, ...todayStarters], {
      mode: "solo",
      teamCount: 2,
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: { "boston-celtics": 1, "miami-heat": 1, "phoenix-suns": 1 },
      allGamesPerTeam: {
        "boston-celtics": 1,
        "miami-heat": 1,
        "phoenix-suns": 1,
        "denver-nuggets": 1,
        "dallas-mavericks": 1,
      },
      excludeOut: true,
      disjointAcrossTeams: true,
      soloTiming: "all_days",
      todayTeamSlugs: ["boston-celtics", "miami-heat", "phoenix-suns"],
      laterTeamSlugs: [],
    });

    const topSlugs = gwRes.soloTeams[0]?.lineup.slots.map((s) => s.evaluated.card.playerSlug) ?? [];
    expect(topSlugs).toContain("anchor-gw");
    expect(topSlugs).toContain("coanchor-gw");
    expect(gwRes.soloTeams[0]?.lineup.totalStars).toBeGreaterThanOrEqual(15);
  });

  it("locks Set Squad mode to today's single-day slate even when soloTiming is all_days", () => {
    const teamsToday = ["boston-celtics", "miami-heat"];
    const cards: GalleryCard[] = [
      ...Array.from({ length: 5 }, (_, i) => ({
        ...makeCommon(`today-${i}`, `Today Player ${i}`, 26, 26, 26),
        teamSlug: teamsToday[i % 2],
        starCost: 2.0,
      })),
      ...Array.from({ length: 5 }, (_, i) => ({
        ...makeCommon(`later-${i}`, `Later Player ${i}`, 40, 40, 40),
        teamSlug: i % 2 === 0 ? "phoenix-suns" : "denver-nuggets",
        starCost: 3.0,
      })),
    ];

    const res = buildSetTeams(cards, {
      mode: "squad",
      teamCount: 1,
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: { "boston-celtics": 1, "miami-heat": 1 },
      allGamesPerTeam: { "boston-celtics": 1, "miami-heat": 1, "phoenix-suns": 3, "denver-nuggets": 3 },
      excludeOut: true,
      disjointAcrossTeams: true,
      soloTiming: "all_days",
      todayTeamSlugs: teamsToday,
      laterTeamSlugs: ["phoenix-suns", "denver-nuggets"],
    });

    expect(res.squadTeams.length).toBeGreaterThan(0);
    for (const slot of res.squadTeams[0].slots) {
      expect(teamsToday).toContain(slot.evaluated.card.teamSlug);
    }
  });

  it("clamps multi-game GW teams to single-game scoring in Set Solo all_days mode", () => {
    const oneGame = Array.from({ length: 5 }, (_, i) => ({
      ...makeCommon(`g1-${i}`, `One Game ${i}`, 28, 28, 28),
      teamSlug: `team-1g-${i}`,
      starCost: 2.5,
    }));
    const fourGame = Array.from({ length: 5 }, (_, i) => ({
      ...makeCommon(`g4-${i}`, `Four Game ${i}`, 25, 25, 25),
      teamSlug: `team-4g-${i}`,
      starCost: 2.5,
    }));

    const res = buildSetTeams([...oneGame, ...fourGame], {
      mode: "solo",
      teamCount: 1,
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: Object.fromEntries(
        [...oneGame, ...fourGame].map((c) => [c.teamSlug!, c.slug.startsWith("g4") ? 4 : 1]),
      ),
      allGamesPerTeam: Object.fromEntries(
        [...oneGame, ...fourGame].map((c) => [c.teamSlug!, c.slug.startsWith("g4") ? 4 : 1]),
      ),
      excludeOut: true,
      disjointAcrossTeams: true,
      soloTiming: "all_days",
    });

    // Without single-game clamping, 25 * 1.24 = 31.0 would wrongly beat 28.0!
    // With single-game clamping, true 28.0 single-game players beat 25.0 players cleanly.
    const names = res.soloTeams[0].lineup.slots.map((s) => s.evaluated.card.playerName);
    expect(names.every((n) => n.startsWith("One Game"))).toBe(true);
    expect(res.soloTeams[0].projectedTotal).toBeCloseTo(140, 1);
  });

  it("extracts Set slugs & tiers for live skinEdition, variant_1/2, Full Art, and numeric boosts", () => {
    expect(
      extractSetSlugFromCard({
        cardEditionName: "divination_shiny_variant_1",
        cardSet: { slug: "divination", name: "Divination" },
      }),
    ).toBe("divination");
    expect(extractSetSlugFromCard({ cardEditionName: "divination_shiny_four_suits" })).toBe("divination");
    expect(extractSetSlugFromCard({ cardEditionName: "divination_holo_eclipse" })).toBe("divination");
    expect(extractSetSlugFromCard({ cardEditionName: "divination_full_art" })).toBe("divination");

    expect(extractSetEditionTier({ cardEditionName: "divination_legendary_base" })).toBe("legendary");
    // Franz Wagner Action Shot +20% (divination_holo_variant_2) and Eclipse +20% belong to Holo tier in Sorare UI
    expect(
      extractSetEditionTier({
        cardEditionName: "divination_holo_variant_2",
        skinEdition: { skin: "HOLO", variant: "VARIANT_2", variantName: "Action Shot", bonus: 1.2 },
        powerMultiplier: 1.2,
      }),
    ).toBe("holo");
    expect(
      extractSetEditionTier({
        cardEditionName: "divination_holo_variant_1",
        skinEdition: { skin: "HOLO", variant: "VARIANT_1", variantName: "Eclipse", bonus: 1.2 },
        powerMultiplier: 1.2,
      }),
    ).toBe("holo");
    expect(extractSetEditionTier({ cardEditionName: "divination_holo_eclipse", powerMultiplier: 1.2 })).toBe("holo");
    expect(extractSetEditionTier({ cardEditionName: "divination_holo_base", powerMultiplier: 1.1 })).toBe("holo");
    expect(
      extractSetEditionTier({
        cardEditionName: "divination_shiny_variant_1",
        skinEdition: { skin: "SHINY", variant: "VARIANT_1", variantName: "Four Suits", bonus: 1.15 },
        powerMultiplier: 1.15,
      }),
    ).toBe("shiny");
    expect(extractSetEditionTier({ cardEditionName: "divination_shiny_four_suits", powerMultiplier: 1.15 })).toBe("shiny");
    expect(extractSetEditionTier({ cardEditionName: null, powerMultiplier: 1.2 })).toBe("holo");
    expect(extractSetEditionTier({ cardEditionName: "divination_standard_base", powerMultiplier: 1.0 })).toBe("standard");
  });
});
