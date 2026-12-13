import { describe, expect, it } from "vitest";
import type { GalleryCard, LeaderboardBenchmark } from "../shared/types";
import {
  classifyAllocatedLineupTier,
  planOptimalGameweekPortfolio,
} from "./portfolioAllocatorMath";

function makeCard(
  idx: number,
  overrides: Partial<GalleryCard> = {},
): GalleryCard {
  const starCost = overrides.starCost ?? 2.5;
  const proj = overrides.sorareClassicProjected ?? 25;
  return {
    slug: `card-${idx}`,
    rarity: "limited",
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 8,
    powerMultiplier: 1.0,
    teamName: "Boston Celtics",
    teamSlug: `team-${idx % 5}`,
    playerSlug: `player-${idx}`,
    playerName: `Player ${idx}`,
    positions: ["basketball_guard"],
    l10: Math.round(proj),
    l5: Math.round(proj),
    sorareClassicProjected: proj,
    sorareDailyProjected: proj,
    starCost,
    ...overrides,
  };
}

const SAMPLE_BENCHMARKS: LeaderboardBenchmark[] = [
  {
    fixtureSlug: "gw-test",
    fixtureName: "Test GW",
    leaderboardSlug: "in-season-champion",
    displayName: "In-Season Champion 16★",
    format: "champion_16",
    seasonScope: "in_season",
    ageScope: "all",
    rarity: "limited",
    totalEntries: 4000,
    paidPlaces: 2200,
    rewardWinRatePct: 55,
    paidCutoffScore: 175,
    top20Score: 220,
    top5Score: null,
    podiumScore: 265,
    top1Score: 285,
  },
  {
    fixtureSlug: "gw-test",
    fixtureName: "Test GW",
    leaderboardSlug: "in-season-contender",
    displayName: "In-Season Contender 11★",
    format: "contender_11",
    seasonScope: "in_season",
    ageScope: "all",
    rarity: "limited",
    totalEntries: 5000,
    paidPlaces: 2700,
    rewardWinRatePct: 54,
    paidCutoffScore: 112,
    top20Score: 138,
    top5Score: null,
    podiumScore: 165,
    top1Score: 185,
  },
  {
    fixtureSlug: "gw-test",
    fixtureName: "Test GW",
    leaderboardSlug: "classic-champion",
    displayName: "Classic Champion 16★",
    format: "champion_16",
    seasonScope: "classic",
    ageScope: "all",
    rarity: "limited",
    totalEntries: 8000,
    paidPlaces: 900,
    rewardWinRatePct: 11.2,
    paidCutoffScore: 245,
    top20Score: 268,
    top5Score: null,
    podiumScore: 295,
    top1Score: 315,
  },
  {
    fixtureSlug: "gw-test",
    fixtureName: "Test GW",
    leaderboardSlug: "classic-contender",
    displayName: "Classic Contender 11★",
    format: "contender_11",
    seasonScope: "classic",
    ageScope: "all",
    rarity: "limited",
    totalEntries: 9000,
    paidPlaces: 1000,
    rewardWinRatePct: 11.1,
    paidCutoffScore: 175,
    top20Score: 192,
    top5Score: null,
    podiumScore: 215,
    top1Score: 230,
  },
  {
    fixtureSlug: "gw-test",
    fixtureName: "Test GW",
    leaderboardSlug: "arena-contender",
    displayName: "Arena Room Contender 11★",
    format: "arena_contender_12",
    seasonScope: "arena",
    ageScope: "all",
    rarity: "limited",
    totalEntries: 10,
    paidPlaces: 5,
    rewardWinRatePct: 50,
    paidCutoffScore: 145,
    top20Score: 162,
    top5Score: null,
    podiumScore: 175,
    top1Score: 190,
  },
  {
    fixtureSlug: "gw-test",
    fixtureName: "Test GW",
    leaderboardSlug: "arena-champion",
    displayName: "Arena Room Champion 16★",
    format: "arena_champion_15",
    seasonScope: "arena",
    ageScope: "all",
    rarity: "limited",
    totalEntries: 10,
    paidPlaces: 5,
    rewardWinRatePct: 50,
    paidCutoffScore: 195,
    top20Score: 225,
    top5Score: null,
    podiumScore: 255,
    top1Score: 275,
  },
];

describe("portfolioAllocatorMath (Optimal Multi-Lineup Gameweek Allocator)", () => {
  it("builds 1 optimal lineup for a 5-card pool", () => {
    const cards: GalleryCard[] = [
      makeCard(1, { starCost: 2.5, sorareClassicProjected: 29 }),
      makeCard(2, { starCost: 2.5, sorareClassicProjected: 28 }),
      makeCard(3, { starCost: 2.0, sorareClassicProjected: 24 }),
      makeCard(4, { starCost: 2.0, sorareClassicProjected: 23 }),
      makeCard(5, { starCost: 2.0, sorareClassicProjected: 22 }),
    ];

    const report = planOptimalGameweekPortfolio(cards, {
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      benchmarks: SAMPLE_BENCHMARKS,
    });

    expect(report.maxFeasibleLineups).toBe(1);
    expect(report.recommendedPlan).not.toBeNull();
    expect(report.recommendedPlan!.lineupCount).toBe(1);
    expect(report.recommendedPlan!.cardsUsedCount).toBe(5);
    expect(report.recommendedPlan!.entries[0].contestId).toBe("in_season_contender");
  });

  it("splits a 10-card mixed star + value pool into Champion (16★) + Contender (11★) with zero card overlap and higher combined EV than single entry", () => {
    // 5 Championship stars (~16★, 220+ pts) + 5 Contender gems (11★, 130+ pts)
    const cards: GalleryCard[] = [
      makeCard(1, { starCost: 4.5, sorareClassicProjected: 55 }),
      makeCard(2, { starCost: 4.0, sorareClassicProjected: 49 }),
      makeCard(3, { starCost: 3.5, sorareClassicProjected: 44 }),
      makeCard(4, { starCost: 2.0, sorareClassicProjected: 34 }),
      makeCard(5, { starCost: 2.0, sorareClassicProjected: 33 }),
      makeCard(6, { starCost: 2.5, sorareClassicProjected: 30 }),
      makeCard(7, { starCost: 2.5, sorareClassicProjected: 29 }),
      makeCard(8, { starCost: 2.0, sorareClassicProjected: 27 }),
      makeCard(9, { starCost: 2.0, sorareClassicProjected: 26 }),
      makeCard(10, { starCost: 2.0, sorareClassicProjected: 25 }),
    ];

    const report = planOptimalGameweekPortfolio(cards, {
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      benchmarks: SAMPLE_BENCHMARKS,
      includeArena: false,
    });

    const rec = report.recommendedPlan!;
    expect(rec.lineupCount).toBe(2);
    expect(rec.cardsUsedCount).toBe(10);
    expect(rec.totalNetEvScore).toBeGreaterThan(report.bestSinglePlan!.totalNetEvScore);
    expect(rec.atLeastOneRewardPct).toBeGreaterThan(report.bestSinglePlan!.atLeastOneRewardPct);

    const contestIds = new Set(rec.entries.map((e) => e.contestId));
    expect(contestIds.has("in_season_champion")).toBe(true);
    expect(contestIds.has("in_season_contender")).toBe(true);

    // Zero card slug overlap between the 2 lineups
    const slugs = rec.entries.flatMap((e) => e.lineup.slots.map((s) => s.evaluated.card.slug));
    expect(new Set(slugs).size).toBe(10);
  });

  it("refuses to force a dead 2nd lineup when 5 of 10 cards are near-0 benchers", () => {
    const cards: GalleryCard[] = [
      makeCard(1, { starCost: 2.5, sorareClassicProjected: 30 }),
      makeCard(2, { starCost: 2.5, sorareClassicProjected: 29 }),
      makeCard(3, { starCost: 2.0, sorareClassicProjected: 26 }),
      makeCard(4, { starCost: 2.0, sorareClassicProjected: 25 }),
      makeCard(5, { starCost: 2.0, sorareClassicProjected: 24 }),
      makeCard(6, { starCost: 1.5, sorareClassicProjected: 4 }),
      makeCard(7, { starCost: 1.5, sorareClassicProjected: 4 }),
      makeCard(8, { starCost: 1.5, sorareClassicProjected: 3 }),
      makeCard(9, { starCost: 1.5, sorareClassicProjected: 3 }),
      makeCard(10, { starCost: 1.5, sorareClassicProjected: 2 }),
    ];

    const report = planOptimalGameweekPortfolio(cards, {
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      benchmarks: SAMPLE_BENCHMARKS,
      includeArena: false,
    });

    expect(report.recommendedPlan!.lineupCount).toBe(1);
    expect(report.recommendedPlan!.cardsUsedCount).toBe(5);
  });

  it("assigns mixed-season cards accurately: 5 In-Season to In-Season + 5 Out-of-Season to Classic", () => {
    const cards: GalleryCard[] = [
      // 5 strong In-Season cards
      makeCard(1, { inSeasonEligible: true, starCost: 2.5, sorareClassicProjected: 30 }),
      makeCard(2, { inSeasonEligible: true, starCost: 2.5, sorareClassicProjected: 29 }),
      makeCard(3, { inSeasonEligible: true, starCost: 2.0, sorareClassicProjected: 26 }),
      makeCard(4, { inSeasonEligible: true, starCost: 2.0, sorareClassicProjected: 25 }),
      makeCard(5, { inSeasonEligible: true, starCost: 2.0, sorareClassicProjected: 24 }),
      // 5 super strong Classic out-of-season cards (capable of beating Classic 175-pt cut!)
      makeCard(6, { inSeasonEligible: false, seasonYear: 2024, starCost: 3.0, sorareClassicProjected: 45 }),
      makeCard(7, { inSeasonEligible: false, seasonYear: 2024, starCost: 3.5, sorareClassicProjected: 46 }),
      makeCard(8, { inSeasonEligible: false, seasonYear: 2024, starCost: 3.0, sorareClassicProjected: 42 }),
      makeCard(9, { inSeasonEligible: false, seasonYear: 2024, starCost: 3.0, sorareClassicProjected: 41 }),
      makeCard(10, { inSeasonEligible: false, seasonYear: 2024, starCost: 3.5, sorareClassicProjected: 44 }),
    ];

    const report = planOptimalGameweekPortfolio(cards, {
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      benchmarks: SAMPLE_BENCHMARKS,
      includeArena: false,
    });

    expect(report.recommendedPlan!.lineupCount).toBe(2);
    const ids = report.recommendedPlan!.entries.map((e) => e.contestId);
    expect(ids).toContain("in_season_contender");
    expect(ids).toContain("classic_champion");
    const inSeasonEntry = report.recommendedPlan!.entries.find((e) => e.contestId === "in_season_contender")!;
    expect(inSeasonEntry.lineup.inSeasonCount).toBeGreaterThanOrEqual(4);
  });

  it("scales to 3 disjoint lineups on a 15-card pool and respects includeArena & arenaEnergyBudget", () => {
    const cards: GalleryCard[] = Array.from({ length: 15 }, (_, idx) =>
      makeCard(idx + 1, {
        starCost: idx < 3 ? 4.0 : 2.0,
        sorareClassicProjected: idx < 3 ? 48 : 28 - (idx % 4),
      }),
    );

    const noArena = planOptimalGameweekPortfolio(cards, {
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      benchmarks: SAMPLE_BENCHMARKS,
      includeArena: false,
      maxLineups: 3,
    });

    expect(noArena.recommendedPlan!.lineupCount).toBe(3);
    expect(noArena.recommendedPlan!.entries.every((e) => e.seasonScope !== "arena")).toBe(true);
    expect(noArena.recommendedPlan!.totalArenaEnergyCost).toBe(0);

    const lowEnergy = planOptimalGameweekPortfolio(cards, {
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      benchmarks: SAMPLE_BENCHMARKS,
      includeArena: true,
      arenaEnergyBudget: 50,
    });

    // Arena Contender costs 75E, Champion 150E, Uncapped 200E -> 50E cap excludes Arena
    expect(lowEnergy.recommendedPlan!.totalArenaEnergyCost).toBe(0);
    expect(lowEnergy.recommendedPlan!.entries.every((e) => e.energyCost === 0)).toBe(true);
  });

  it("classifies contest-calibrated Solid vs Long-Shot confidence tiers accurately", () => {
    expect(
      classifyAllocatedLineupTier({ seasonScope: "arena", cashProb: 46, energyCost: 75, viable: true }),
    ).toBe("strong");
    expect(
      classifyAllocatedLineupTier({ seasonScope: "in_season", cashProb: 46, energyCost: 0, viable: true }),
    ).toBe("strong");
    expect(
      classifyAllocatedLineupTier({ seasonScope: "in_season", cashProb: 25, energyCost: 0, viable: true }),
    ).toBe("solid");
    expect(
      classifyAllocatedLineupTier({ seasonScope: "in_season", cashProb: 20, energyCost: 0, viable: true }),
    ).toBe("long_shot");
    expect(
      classifyAllocatedLineupTier({ seasonScope: "classic", cashProb: 15, energyCost: 0, viable: true }),
    ).toBe("solid");
    expect(
      classifyAllocatedLineupTier({ seasonScope: "classic", cashProb: 12, energyCost: 0, viable: true }),
    ).toBe("long_shot");
  });

  it("Phase-2 fills leftover active cards into 0-Energy free contests without touching core lineups or burning Arena Energy", () => {
    // 5 stars (In-Season Contender core) + 5 medium + 5 low cards -> core takes best 5, Phase-2 packs remaining 10 into free rooms
    const cards: GalleryCard[] = [
      ...Array.from({ length: 5 }, (_, i) =>
        makeCard(i + 1, { starCost: 2.0, sorareClassicProjected: 29 - i }),
      ),
      ...Array.from({ length: 5 }, (_, i) =>
        makeCard(i + 6, { starCost: 2.0, sorareClassicProjected: 12 - i * 0.5 }),
      ),
      ...Array.from({ length: 5 }, (_, i) =>
        makeCard(i + 11, { starCost: 1.5, sorareClassicProjected: 6 - i * 0.3 }),
      ),
    ];

    const report = planOptimalGameweekPortfolio(cards, {
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      benchmarks: SAMPLE_BENCHMARKS,
      includeArena: true,
    });

    const plan = report.recommendedPlan!;
    expect(plan.entries.length).toBeGreaterThanOrEqual(1);
    expect(plan.fillEntries.every((f) => f.energyCost === 0 && f.isFreeFill === true)).toBe(true);
    expect(plan.fullRosterCardsUsedCount).toBe(15);
    expect(plan.unusedActiveCards).toHaveLength(0);
    expect(plan.unusedBenchReason).toBe("all_placed");
    // No duplicate card slug across entries + fillEntries
    const used = [...plan.entries, ...plan.fillEntries].flatMap((e) =>
      e.lineup.slots.map((s) => s.evaluated.card.slug),
    );
    expect(new Set(used).size).toBe(15);
  });

  it("handles weak rosters (< 5% hurdle) via promotedFallback and reports honest unusedBenchReason", () => {
    const weakCards: GalleryCard[] = Array.from({ length: 12 }, (_, idx) =>
      makeCard(idx + 1, { starCost: 1.5, sorareClassicProjected: 4 + (idx % 3) }),
    );
    const weakReport = planOptimalGameweekPortfolio(weakCards, {
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      benchmarks: SAMPLE_BENCHMARKS,
      includeArena: true,
    });

    const rec = weakReport.recommendedPlan!;
    expect(rec.promotedFallback).toBe(true);
    expect(rec.solidEntries).toHaveLength(0);
    expect(rec.longShotEntries.length).toBe(2);
    expect(rec.longShotEntries.every((e) => e.energyCost === 0)).toBe(true);
    expect(rec.unusedActiveCards).toHaveLength(2);
    expect(rec.unusedBenchReason).toBe("fewer_than_5_left");

    // 5 stars + 5 same-player duplicate leftovers -> duplicate_players_only reason
    const dupPool: GalleryCard[] = [
      ...Array.from({ length: 5 }, (_, i) =>
        makeCard(i + 1, { starCost: 2.0, sorareClassicProjected: 29 }),
      ),
      ...Array.from({ length: 5 }, (_, i) =>
        makeCard(i + 100, {
          playerSlug: "duplicate-only-player",
          playerName: "Dup Player",
          starCost: 1.5,
          sorareClassicProjected: 10,
        }),
      ),
    ];
    const dupReport = planOptimalGameweekPortfolio(dupPool, {
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: {},
      excludeOut: true,
      excludeQuestionable: false,
      benchmarks: SAMPLE_BENCHMARKS,
      includeArena: false,
    });
    expect(dupReport.recommendedPlan!.unusedActiveCards).toHaveLength(5);
    expect(dupReport.recommendedPlan!.unusedBenchReason).toBe("duplicate_players_only");
  });
});
