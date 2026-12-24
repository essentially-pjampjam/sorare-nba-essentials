import { describe, expect, it } from "vitest";
import type {
  CurrentLineupEntry,
  GalleryCard,
  LeaderboardBenchmark,
} from "../shared/types";
import {
  LEVEL_UP_ENERGY_COST_BY_GRADE,
  MAX_CARD_LEVEL,
  XP_BONUS_PER_LEVEL,
  allocateEnergyBudgetPlan,
  clampCardLevel,
  computeSlotLevelBoostGain,
  energyCostBetweenLevels,
  energyCostForNextLevel,
  evaluateLineupEnergyBoosts,
  evaluateSlotEnergyBoost,
  formatBoostCooldownRemaining,
  isValidBoostCooldownExpiry,
  lineupContextFromSuggestedLineup,
  lineupContextsFromCurrentLineups,
  liveXpNeededForNextLevel,
  maxReachableLevelForBudget,
  nextMilestoneLevel,
  resolveTargetLevelForStep,
  type EnergyBoostLineupContext,
} from "./energyBoostMath";
import { generateTopLineups } from "./lineupOptimizerMath";

function makeCard(overrides: Partial<GalleryCard> = {}): GalleryCard {
  return {
    slug: "jalen-williams-2026-limited-1",
    rarity: "limited",
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 1,
    powerMultiplier: 1.055,
    teamName: "Oklahoma City Thunder",
    teamSlug: "oklahoma-city-thunder",
    playerSlug: "jalen-williams",
    playerName: "Jalen Williams",
    positions: ["basketball_forward"],
    l10: 38,
    l5: 40,
    sorareClassicProjected: 39,
    sorareDailyProjected: 39,
    starCost: 3.5,
    ...overrides,
  };
}

function makeBenchmark(overrides: Partial<LeaderboardBenchmark> = {}): LeaderboardBenchmark {
  return {
    fixtureSlug: "nba-gw-12",
    fixtureName: "Game Week 12",
    leaderboardSlug: "nba_limited_in_season_contender",
    displayName: "Limited In-Season Contender",
    format: "contender_11",
    seasonScope: "in_season",
    rarity: "limited",
    totalEntries: 1000,
    paidPlaces: 500,
    rewardWinRatePct: 50,
    paidCutoffScore: 140,
    top20Score: 160,
    top5Score: 175,
    podiumScore: 192,
    top1Score: 205,
    cashPlaces: 150,
    cashCutoffScore: 162,
    topCashLabel: "$500",
    rewardTiers: [
      { fromRank: 1, toRank: 1, kind: "cash", label: "$500", cashUsd: 500 },
      { fromRank: 2, toRank: 3, kind: "cash", label: "$150", cashUsd: 150 },
      { fromRank: 4, toRank: 50, kind: "cash", label: "$25", cashUsd: 25 },
      { fromRank: 51, toRank: 150, kind: "cash", label: "$10", cashUsd: 10 },
      { fromRank: 151, toRank: 500, kind: "essence", label: "250 Essence", essenceQty: 250 },
    ],
    ...overrides,
  };
}

describe("energyBoostMath", () => {
  it("models a strictly increasing Energy cost curve across levels 0..10", () => {
    expect(MAX_CARD_LEVEL).toBe(10);
    expect(XP_BONUS_PER_LEVEL).toBe(0.01);
    expect(LEVEL_UP_ENERGY_COST_BY_GRADE).toHaveLength(MAX_CARD_LEVEL);
    for (let i = 1; i < LEVEL_UP_ENERGY_COST_BY_GRADE.length; i += 1) {
      expect(LEVEL_UP_ENERGY_COST_BY_GRADE[i]).toBeGreaterThan(
        LEVEL_UP_ENERGY_COST_BY_GRADE[i - 1],
      );
    }
    expect(clampCardLevel(-3)).toBe(0);
    expect(clampCardLevel(Number.NaN)).toBe(0);
    expect(clampCardLevel(25)).toBe(10);
    expect(energyCostForNextLevel(0)).toBe(200);
    expect(energyCostForNextLevel(3)).toBe(1000);
    expect(energyCostForNextLevel(10)).toBe(0);
    expect(energyCostBetweenLevels(0, 3)).toBe(200 + 400 + 600);
    // Totals of real cards: level 5 at 3,700, level 9 at 21,200, level 10 at 31,200.
    expect([5, 8, 9, 10].map((l) => energyCostBetweenLevels(0, l))).toEqual([3700, 13_700, 21_200, 31_200]);
    expect(energyCostBetweenLevels(5, 2)).toBe(0);
    expect(nextMilestoneLevel(0)).toBe(3);
    expect(nextMilestoneLevel(3)).toBe(5);
    expect(nextMilestoneLevel(5)).toBe(10);
    expect(nextMilestoneLevel(9)).toBe(10);

    // Real Sorare GraphQL partial XP progress (Dillon Brooks: 1304 / 2200 => 896 XP)
    const live = liveXpNeededForNextLevel({
      grade: 3,
      xp: 1304,
      xpNeededForNextGrade: 2200,
    });
    expect(live.isLive).toBe(true);
    expect(live.cost).toBe(896);
  });

  it("resolves target levels across step modes and budget constraints", () => {
    const reach = maxReachableLevelForBudget(0, 1250);
    expect(reach.targetGrade).toBe(3); // 200 + 400 + 600 = 1200 <= 1250
    expect(reach.levelsGained).toBe(3);
    expect(reach.energyCost).toBe(1200);
    expect(reach.remainingEnergy).toBe(50);

    const plus3 = resolveTargetLevelForStep(2, "plus_3", 800);
    expect(plus3.targetGrade).toBe(5);
    expect(plus3.energyCost).toBe(600 + 1000 + 1500);
    expect(plus3.affordable).toBe(false); // 3100 > 800
    expect(plus3.maxAffordableLevels).toBe(1); // 600 <= 800

    const withinBudget = resolveTargetLevelForStep(0, "within_budget", 650);
    expect(withinBudget.targetGrade).toBe(2); // 200 + 400 = 600 <= 650
    expect(withinBudget.affordable).toBe(true);

    const liveOverride = resolveTargetLevelForStep(3, "plus_1", 1000, 896);
    expect(liveOverride.targetGrade).toBe(4);
    expect(liveOverride.energyCost).toBe(896);
    expect(liveOverride.affordable).toBe(true);

    const maxed = resolveTargetLevelForStep(10, "plus_1", 500);
    expect(maxed.levelsGained).toBe(0);
    expect(maxed.energyCost).toBe(0);
  });

  it("computes +1% per level slot score gain from pre-power base score", () => {
    // raw pre-power score = 40, current power = 1.05 (Lv 0 in-season), current slot score = 42.0
    const res = computeSlotLevelBoostGain({
      currentSlotScore: 42.0,
      currentPowerMultiplier: 1.05,
      currentGrade: 0,
      targetGrade: 4, // +4 levels = +4.0% (+0.04)
    });
    expect(res.rawPrePowerSlotScore).toBeCloseTo(40, 2);
    expect(res.targetPowerMultiplier).toBeCloseTo(1.05 + 4 * XP_BONUS_PER_LEVEL, 3);
    expect(res.deltaPts).toBeCloseTo(40 * 0.04, 2);
    expect(res.targetSlotScore).toBeCloseTo(43.6, 2);
  });

  it("validates cooldown expiries against the 35-day ceiling and formats live remaining time", () => {
    const now = 1_790_000_000_000;
    expect(isValidBoostCooldownExpiry(now + 24 * 3_600_000, now)).toBe(true);
    expect(isValidBoostCooldownExpiry(now - 1000, now)).toBe(false);
    // Corrupted balance+timer concatenations like 09723h 59m (~405 days) are rejected
    expect(isValidBoostCooldownExpiry(now + 405 * 86_400_000, now)).toBe(false);
    expect(formatBoostCooldownRemaining(now + 405 * 86_400_000, now)).toBeNull();
    expect(formatBoostCooldownRemaining(now + (23 * 60 + 59) * 60_000, now)).toBe("23h 59m");
    expect(formatBoostCooldownRemaining(now + 6 * 86_400_000 + 5 * 3_600_000, now)).toBe("6d 5h");
  });

  it("identifies a High Impact boost when a low-level star sits in a lineup near a cutoff", () => {
    const starCard = makeCard({
      slug: "star-lv0",
      playerName: "Shai Gilgeous-Alexander",
      grade: 0,
      powerMultiplier: 1.05,
    });
    const highLevelCard = makeCard({
      slug: "vet-lv9",
      playerSlug: "vet-player",
      playerName: "High Level Vet",
      grade: 9,
      powerMultiplier: 1.14,
    });
    const benchOutCard = makeCard({
      slug: "injured-out",
      playerSlug: "injured-player",
      playerName: "Injured Starter",
      grade: 1,
      powerMultiplier: 1.055,
    });

    const context: EnergyBoostLineupContext = {
      lineupId: "open-1",
      lineupName: "In-Season Contender #1",
      sourceKind: "open",
      format: "contender_11",
      seasonScope: "in_season",
      totalScore: 139.2, // right below the 140 reward cutoff
      stdDev: 18,
      benchmark: makeBenchmark(),
      slots: [
        { slotLabel: "G", card: starCard, slotScore: 48.0, gamesInSlate: 2, injuryStatus: "ACTIVE" },
        { slotLabel: "F", card: highLevelCard, slotScore: 30.0, gamesInSlate: 2, injuryStatus: "ACTIVE" },
        { slotLabel: "C", card: benchOutCard, slotScore: 0, gamesInSlate: 2, injuryStatus: "OUT" },
      ],
    };

    const starBoost = evaluateSlotEnergyBoost(context, context.slots[0], {
      stepMode: "plus_1",
      availableEnergy: 500,
    });
    // Below one percentage point is a small gain, even right next to the line.
    expect(starBoost.verdict).toBe("good_value");
    expect(starBoost.badgeLabel).toBe("Small gain");
    const threeLevels = evaluateSlotEnergyBoost(context, context.slots[0], { stepMode: "plus_3", availableEnergy: 5000 });
    expect(threeLevels.deltaRewardPct).toBeGreaterThan(1);
    expect(threeLevels.badgeLabel).toBe("High Impact");
    expect(starBoost.energyCost).toBe(200); // 0 -> 1
    expect(starBoost.deltaPts).toBeGreaterThan(0.2);
    expect(starBoost.deltaRewardPct).toBeGreaterThan(0.2);
    expect(starBoost.deltaCashEvUsd).toBeGreaterThan(0);
    expect(starBoost.deltaEssenceEv).toBeGreaterThan(0);
    expect(starBoost.evSource).toBe("live_tiers");

    const highLevelBoost = evaluateSlotEnergyBoost(context, context.slots[1], {
      stepMode: "plus_1",
      availableEnergy: 500,
    });
    expect(highLevelBoost.energyCost).toBe(10_000); // 9 -> 10
    expect(highLevelBoost.affordable).toBe(false);
    expect(highLevelBoost.verdict).toBe("save_energy");

    const outBoost = evaluateSlotEnergyBoost(context, context.slots[2], {
      stepMode: "plus_1",
      availableEnergy: 500,
    });
    expect(outBoost.deltaPts).toBe(0);
    expect(outBoost.verdict).toBe("save_energy");
  });

  it("recommends Save XP when a lineup is far below the competition cutoff", () => {
    const card = makeCard({ grade: 1, powerMultiplier: 1.055 });
    const hopelessContext: EnergyBoostLineupContext = {
      lineupId: "hopeless-1",
      lineupName: "Underpowered Lineup",
      sourceKind: "generated",
      format: "champion_16",
      seasonScope: "in_season",
      totalScore: 85, // 90 pts below the 175 Champion cutoff
      stdDev: 18,
      slots: [{ slotLabel: "F", card, slotScore: 22, gamesInSlate: 1, injuryStatus: "ACTIVE" }],
    };

    const rec = evaluateSlotEnergyBoost(hopelessContext, hopelessContext.slots[0], {
      stepMode: "plus_1",
    });
    expect(rec.verdict).toBe("save_energy");
    expect(rec.badgeLabel).toBe("Save XP");
  });

  it("ranks recommendations and allocates an Energy budget across starters without double-charging", () => {
    const cardA = makeCard({
      slug: "card-a",
      playerSlug: "player-a",
      playerName: "Alpha Star",
      grade: 0,
      powerMultiplier: 1.05,
    });
    const cardB = makeCard({
      slug: "card-b",
      playerSlug: "player-b",
      playerName: "Beta Starter",
      grade: 1,
      powerMultiplier: 1.055,
    });
    const cardMax = makeCard({
      slug: "card-max",
      playerSlug: "player-max",
      playerName: "Maxed Legend",
      grade: 10,
      powerMultiplier: 1.15,
    });

    const openLineup: EnergyBoostLineupContext = {
      lineupId: "open-contender",
      lineupName: "Open Contender",
      sourceKind: "open",
      format: "contender_11",
      seasonScope: "in_season",
      totalScore: 141,
      stdDev: 17,
      benchmark: makeBenchmark(),
      slots: [
        { slotLabel: "G", card: cardA, slotScore: 46, gamesInSlate: 2, injuryStatus: "ACTIVE" },
        { slotLabel: "F", card: cardB, slotScore: 34, gamesInSlate: 2, injuryStatus: "ACTIVE" },
        { slotLabel: "C", card: cardMax, slotScore: 35, gamesInSlate: 2, injuryStatus: "ACTIVE" },
      ],
    };

    // Duplicate cardA in a generated lineup to verify deduplication prefers "open"
    const generatedLineup: EnergyBoostLineupContext = {
      ...openLineup,
      lineupId: "gen-contender",
      lineupName: "Auto-Built #1",
      sourceKind: "generated",
    };

    const analysis = evaluateLineupEnergyBoosts([generatedLineup, openLineup], {
      stepMode: "plus_1",
      availableEnergy: 280,
    });

    expect(analysis.recommendations).toHaveLength(3);
    expect(analysis.recommendations[0].cardSlug).toBe("card-a");
    expect(analysis.recommendations[0].lineupSource).toBe("open");
    expect(analysis.recommendations[2].verdict).toBe("max_level");

    const plan = analysis.budgetPlan ?? allocateEnergyBudgetPlan([openLineup], 280);
    expect(plan).not.toBeNull();
    expect(plan.energySpent).toBeGreaterThan(0);
    expect(plan.energySpent).toBeLessThanOrEqual(280);
    expect(plan.energyRemaining).toBe(280 - plan.energySpent);
    expect(plan.allocations.length).toBeGreaterThanOrEqual(1);
    expect(plan.totalDeltaPts).toBeGreaterThan(0);
    expect(plan.totalDeltaRewardPct).toBeGreaterThan(0);
  });

  it("converts SuggestedLineup and CurrentLineupEntry objects into EnergyBoostLineupContexts", () => {
    const cards: GalleryCard[] = [
      makeCard({ slug: "c1", playerSlug: "p1", playerName: "Player One", starCost: 2, l10: 25, sorareClassicProjected: 28, grade: 1 }),
      makeCard({ slug: "c2", playerSlug: "p2", playerName: "Player Two", starCost: 2, l10: 24, sorareClassicProjected: 27, grade: 2 }),
      makeCard({ slug: "c3", playerSlug: "p3", playerName: "Player Three", starCost: 2, l10: 23, sorareClassicProjected: 26, grade: 0 }),
      makeCard({ slug: "c4", playerSlug: "p4", playerName: "Player Four", starCost: 2.5, l10: 28, sorareClassicProjected: 30, grade: 3 }),
      makeCard({ slug: "c5", playerSlug: "p5", playerName: "Player Five", teamSlug: "boston-celtics", teamName: "Boston Celtics", starCost: 2.5, l10: 29, sorareClassicProjected: 31, grade: 0 }),
    ];

    const built = generateTopLineups(cards, {
      format: "contender_11",
      rarityFilter: "limited",
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: { "oklahoma-city-thunder": 2, "boston-celtics": 2 },
      excludeOut: true,
      excludeQuestionable: false,
      inSeasonOnly: true,
      minInSeasonCards: 4,
      disjointAcrossLineups: true,
      maxLineups: 1,
    });
    expect(built.lineups).toHaveLength(1);

    const suggestedCtx = lineupContextFromSuggestedLineup(built.lineups[0]);
    expect(suggestedCtx.sourceKind).toBe("generated");
    expect(suggestedCtx.slots).toHaveLength(5);

    const openEntries: CurrentLineupEntry[] = [
      {
        id: "open-entry-1",
        name: "My Contender",
        leaderboardSlug: "nba_limited_in_season_contender",
        leaderboardName: "Limited In-Season Contender",
        draft: false,
        cardSlugs: [],
        playerNames: ["Player One", "Player Two", "Player Three", "Player Four", "Player Five"],
        captainCardSlug: null,
      },
    ];
    const currentCtxs = lineupContextsFromCurrentLineups(openEntries, cards, {
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: { "oklahoma-city-thunder": 2 },
    });
    expect(currentCtxs).toHaveLength(1);
    expect(currentCtxs[0].sourceKind).toBe("open");
    expect(currentCtxs[0].slots).toHaveLength(5);

    // Regression: synced Pro In-Season / Classic lineups whose name includes "Arena"
    // (from /nba/lineups/arena/<gw>) must keep their Pro seasonScope and format, not "arena".
    const proWithArenaName: CurrentLineupEntry[] = [
      {
        id: "open-pro-in-season",
        name: "Arena In-Season Champion",
        leaderboardSlug: "nba_limited_in_season_champion",
        leaderboardName: "Limited In-Season Champion",
        contestKind: "pro",
        seasonScope: "in_season",
        draft: false,
        cardSlugs: [],
        playerNames: ["Player One", "Player Two", "Player Three", "Player Four", "Player Five"],
        captainCardSlug: null,
      },
      {
        id: "open-pro-classic",
        name: "Arena Classic Contender",
        leaderboardSlug: "nba_limited_classic_contender",
        leaderboardName: "Limited Classic Contender",
        contestKind: "pro",
        seasonScope: "classic",
        starCap: 11,
        draft: false,
        cardSlugs: [],
        playerNames: ["Player One", "Player Two", "Player Three", "Player Four", "Player Five"],
        captainCardSlug: null,
      },
    ];
    const proCtxs = lineupContextsFromCurrentLineups(proWithArenaName, cards, {
      projectionSource: "sorare_projected",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: { "oklahoma-city-thunder": 2 },
    });
    expect(proCtxs[0].seasonScope).toBe("in_season");
    expect(proCtxs[0].format).toBe("champion_16");
    expect(proCtxs[1].seasonScope).toBe("classic");
    expect(proCtxs[1].format).toBe("contender_11");
  });

  it("uses live API XP progress and skips cards on active boost cooldown", () => {
    const partialCard = makeCard({
      slug: "dillon-brooks-2026-limited-107",
      playerName: "Dillon Brooks",
      grade: 3,
      xp: 1304,
      xpNeededForCurrentGrade: 1200,
      xpNeededForNextGrade: 2200,
    });
    const cooldownCard = makeCard({
      slug: "brook-lopez-2025-limited-109",
      playerName: "Brook Lopez",
      grade: 2,
      xp: 600,
      xpNeededForNextGrade: 1200,
      boostCooldownUntilMs: Date.now() + 6 * 86_400_000,
      boostCooldownLabel: "6d 21h",
    });
    const ctx: EnergyBoostLineupContext = {
      lineupId: "live-ctx",
      lineupName: "Limited In-Season Contender",
      sourceKind: "open",
      format: "contender_11",
      seasonScope: "in_season",
      totalScore: 139.5,
      stdDev: 18,
      benchmark: makeBenchmark(),
      slots: [
        { slotLabel: "G", card: cooldownCard, slotScore: 36, gamesInSlate: 2, injuryStatus: "ACTIVE" },
        { slotLabel: "F", card: partialCard, slotScore: 34, gamesInSlate: 2, injuryStatus: "ACTIVE" },
      ],
    };

    const recBrooks = evaluateSlotEnergyBoost(ctx, ctx.slots[1], {
      stepMode: "plus_1",
      availableEnergy: 1000,
    });
    expect(recBrooks.xpSource).toBe("live_api");
    expect(recBrooks.energyCost).toBe(896);
    expect(recBrooks.affordable).toBe(true);

    const recLopez = evaluateSlotEnergyBoost(ctx, ctx.slots[0], {
      stepMode: "plus_1",
      availableEnergy: 1000,
    });
    expect(recLopez.onCooldown).toBe(true);
    expect(recLopez.badgeLabel).toContain("Cooldown");
    expect(recLopez.verdict).toBe("save_energy");

    // Corrupted >35d cooldown expiry must be ignored rather than blocking a card for years
    const corruptedCard = makeCard({
      slug: "demar-corrupted",
      playerName: "DeMar DeRozan",
      grade: 1,
      boostCooldownUntilMs: Date.now() + 405 * 86_400_000,
      boostCooldownLabel: "09723h 59m",
    });
    const recCorrupted = evaluateSlotEnergyBoost(
      ctx,
      { slotLabel: "G", card: corruptedCard, slotScore: 30, gamesInSlate: 2, injuryStatus: "ACTIVE" },
      { stepMode: "plus_1", availableEnergy: 1000 },
    );
    expect(recCorrupted.onCooldown).toBe(false);
    expect(recCorrupted.cooldownLabel).toBeNull();

    const plan = allocateEnergyBudgetPlan([ctx], 1000);
    expect(plan.allocations.every((a) => a.cardSlug !== cooldownCard.slug)).toBe(true);
    expect(plan.allocations.some((a) => a.cardSlug === partialCard.slug && a.energyCost === 896)).toBe(true);
  });
});
