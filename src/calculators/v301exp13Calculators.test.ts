import { describe, expect, it } from "vitest";
import type { GalleryCard, PlayerSeasonStats, ProProgressRecord } from "../shared/types";
import {
  buildSetTeams,
  extractSetEditionTier,
  extractSetSlugFromCard,
  listAvailableSetSlugs,
} from "./commonSetMath";
import {
  buildDailyPickIdeas,
  classifyPickerTaskMode,
  formatPickerRuleBadge,
  parsePickerMission,
} from "./dailyPicksMath";
import { calibrateSingleGameMeanForPeakMc, simulateLineupMonteCarlo } from "./monteCarloMath";
import { splitChartSegmentsByGap } from "./portfolioMath";
import {
  areNbaRivals,
  buildFinalsVerdict,
  buildWrappedSummary,
  detectDefaultWrappedMode,
  getWrappedPaletteForYear,
  getWrappedYearForDate,
  NBA_FINALS_HISTORY,
  parseEspnFinalsScoreboard,
  pluralize,
} from "./wrappedMath";
import {
  isCardDetailLocation,
  isPerCardScrapSelectButtonText,
  isScrapModeEntryButtonText,
  isScrapSelectionBarText,
} from "../content/sorareDomParser";

function makeCard(overrides: Partial<GalleryCard> = {}): GalleryCard {
  return {
    slug: "test-card-1",
    rarity: "limited",
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 1,
    powerMultiplier: 1.05,
    teamName: "Golden State Warriors",
    teamSlug: "golden-state-warriors",
    playerSlug: "stephen-curry",
    playerName: "Stephen Curry",
    positions: ["basketball_guard"],
    l10: 36,
    l5: 38,
    sorareClassicProjected: 37,
    sorareDailyProjected: 37,
    starCost: 3.5,
    starSource: "live",
    ...overrides,
  };
}

describe("v3.0.1-exp13 Multi-Theme Daily Play Pickers (Sharpshooter & all NBA stats)", () => {
  it("parses Sorare Sharpshooter Picker (3+ three-pointers) instead of falling back to L10+7", () => {
    const spec = parsePickerMission(
      {
        title: "Sharpshooter Picker",
        description:
          "Pick a player who makes 3+ three-pointers in today's games and win 1 Highest Rank Clue per successful choice. Win a total of 10 Highest Rank Clues if all your picks are successful.",
        mode: "DECISIVE",
        slug: "nba-sharpshooter-picker",
        picks: 3,
      },
      "limited",
    );

    expect(spec.kind).toBe("stat");
    expect(spec.stat).toBe("three_pointers");
    expect(spec.target).toBe(3);
    expect(spec.unrecognizedTheme).toBeUndefined();
    expect(formatPickerRuleBadge(spec)).toBe("3+ 3PM");
    expect(
      classifyPickerTaskMode({
        title: "Sharpshooter Picker",
        description: "Pick a player who makes 3+ three-pointers",
        mode: "DECISIVE",
        slug: "nba-sharpshooter-picker",
        picks: 1,
      }),
    ).toBe("pro");
  });

  it("ranks high-3PM shooters above low-3PM high-L10 bigs for Sharpshooter Picker", () => {
    const sharpshooter = parsePickerMission(
      {
        title: "Sharpshooter Picker",
        description: "Pick a player who makes 3+ three-pointers in today's games.",
        mode: "DECISIVE",
        slug: "nba-sharpshooter-picker",
        picks: 3,
      },
      "limited",
    );
    const shooter = makeCard({
      slug: "curry-1",
      playerSlug: "stephen-curry",
      playerName: "Stephen Curry",
      l10: 35,
      sorareDailyProjected: 34,
    });
    const bigMan = makeCard({
      slug: "vuc-1",
      playerSlug: "nikola-vucevic",
      playerName: "Nikola Vucevic",
      teamSlug: "chicago-bulls",
      l10: 20,
      sorareDailyProjected: 34, // Great for L10+7 Daily Picker, poor for 3PM
    });
    const statsByName: Record<string, PlayerSeasonStats> = {
      "stephen curry": {
        avgRebounds: 4.5,
        avgMinutes: 33,
        avgPoints: 26,
        gamesPlayed: 20,
        avgThreePointersMade: 4.4,
        avgThreePointersAttempted: 10.8,
        threePointPct: 40.7,
      },
      "nikola vucevic": {
        avgRebounds: 10.5,
        avgMinutes: 31,
        avgPoints: 18,
        gamesPlayed: 20,
        avgThreePointersMade: 1.1,
        avgThreePointersAttempted: 3.2,
        threePointPct: 34.0,
      },
    };

    const ideas = buildDailyPickIdeas({
      mission: sharpshooter,
      strategy: "best",
      ownership: "owned",
      ownedCards: [shooter, bigMan],
      extraPlayers: [],
      injuriesByName: {},
      slateTeamSlugs: ["golden-state-warriors", "chicago-bulls"],
      statsByName,
    });

    expect(ideas).toHaveLength(2);
    expect(ideas[0].card.playerName).toBe("Stephen Curry");
    expect(ideas[0].targetLabel).toBe("3 3PM");
    expect(ideas[0].reason).toContain("4.4 3PM/g");
    expect(ideas[0].hitPct).toBeGreaterThan(ideas[1].hitPct);
  });

  it("parses structured decisiveActions and all additional themes (stocks, PRA, FTM, fantasy threshold)", () => {
    const fromActions = parsePickerMission(
      {
        title: "Downtown Special",
        description: "Hit from deep tonight.",
        mode: "DECISIVE",
        slug: "custom-downtown",
        picks: 3,
        decisiveActions: ["made_3_point_fgs"],
        statTarget: 4,
      },
      "limited",
    );
    expect(fromActions).toMatchObject({ kind: "stat", stat: "three_pointers", target: 4 });

    const stocks = parsePickerMission(
      {
        title: "Lockdown Picker",
        description: "Pick a player with 3+ steals and blocks today.",
        mode: "DECISIVE",
        slug: "nba-lockdown-picker",
        picks: 3,
      },
      "limited",
    );
    expect(stocks).toMatchObject({ kind: "stat", stat: "stocks", target: 3 });

    const pra = parsePickerMission(
      {
        title: "All-Around Picker",
        description: "Pick a player with 35+ points, rebounds, and assists.",
        mode: "DECISIVE",
        slug: "nba-pra-picker",
        picks: 3,
      },
      "limited",
    );
    expect(pra).toMatchObject({ kind: "stat", stat: "pra", target: 35 });

    const ftm = parsePickerMission(
      {
        title: "Charity Stripe Picker",
        description: "Pick a player who makes 6+ free throws today.",
        mode: "DECISIVE",
        slug: "nba-ftm-picker",
        picks: 3,
      },
      "limited",
    );
    expect(ftm).toMatchObject({ kind: "stat", stat: "free_throws", target: 6 });

    const fpts = parsePickerMission(
      {
        title: "Boom Night Picker",
        description: "Pick a player who scores 40+ fantasy points tonight.",
        mode: "DECISIVE",
        slug: "nba-boom-picker",
        picks: 3,
      },
      "limited",
    );
    expect(fpts).toMatchObject({ kind: "fantasy_threshold", target: 40 });
    expect(formatPickerRuleBadge(fpts)).toBe("40+ FPTS");
  });
});

describe("v3.0.1-exp13 Set Scrap DOM Safety Gates", () => {
  it("matches per-card Select to scrap controls and strictly rejects confirmation/navigation labels", () => {
    expect(isPerCardScrapSelectButtonText("Select to scrap", false)).toBe(true);
    expect(isPerCardScrapSelectButtonText("Scrap", false)).toBe(false);
    expect(isPerCardScrapSelectButtonText("Select for scrap", false)).toBe(true);
    expect(isPerCardScrapSelectButtonText("Select", false)).toBe(false);
    expect(isPerCardScrapSelectButtonText("Select", true)).toBe(true);

    // Must NEVER match confirmation / destructive / inverse / marketplace buttons
    expect(isPerCardScrapSelectButtonText("Scrap 5 cards", true)).toBe(false);
    expect(isPerCardScrapSelectButtonText("Confirm Scrap", true)).toBe(false);
    expect(isPerCardScrapSelectButtonText("Scrap for 250 Essence", true)).toBe(false);
    expect(isPerCardScrapSelectButtonText("Deselect", true)).toBe(false);
    expect(isPerCardScrapSelectButtonText("Unselect", true)).toBe(false);
    expect(isPerCardScrapSelectButtonText("List my Card", true)).toBe(false);
  });

  it("detects multi-select scrap bar and card-detail URL locations", () => {
    expect(isScrapSelectionBarText("1 selected")).toBe(true);
    expect(isScrapSelectionBarText("4 cards selected")).toBe(true);
    expect(isScrapSelectionBarText("Scrap (2)")).toBe(true);
    expect(isScrapSelectionBarText("Select to scrap")).toBe(false);

    expect(isCardDetailLocation("/nba/cards/stephen-curry-2026-common-1", "")).toBe(true);
    expect(isCardDetailLocation("/nba/series/my-cards/cards/common", "?card=stephen-curry-2026")).toBe(true);
    expect(isCardDetailLocation("/nba/series/my-cards/cards/common/divination", "?dk=player.slug")).toBe(false);
  });
});

describe("v3.0.1-exp13 Common/Set Builder & Monte Carlo Calibration", () => {
  it("extracts Set slugs, editions, and builds Set Solo/Squad summaries with filters & locks", () => {
    const commonCards: GalleryCard[] = [1, 2, 3, 4, 5, 6].map((i) =>
      makeCard({
        slug: `common-${i}`,
        rarity: "common",
        playerSlug: `player-${i}`,
        playerName: `Player ${i}`,
        teamSlug: i <= 3 ? "boston-celtics" : "miami-heat",
        starCost: i === 1 ? 4 : 2.5,
        l10: 32 - i * 2,
        l5: 33 - i * 2,
        sorareClassicProjected: 34 - i * 2,
        sorareDailyProjected: 34 - i * 2,
        powerMultiplier: i === 1 ? 1.15 : 1.05,
        cardEditionName:
          i === 1 ? "divination_holo_base" : i === 2 ? "divination_shiny_base" : "divination_standard_base",
      }),
    );

    expect(extractSetSlugFromCard(commonCards[0])).toBe("divination");
    expect(extractSetEditionTier(commonCards[0])).toBe("holo");
    expect(extractSetEditionTier(commonCards[1])).toBe("shiny");
    expect(extractSetEditionTier(commonCards[2])).toBe("standard");
    expect(listAvailableSetSlugs(commonCards)).toEqual([{ slug: "divination", label: "Divination", count: 6 }]);

    const squad = buildSetTeams(commonCards, {
      mode: "squad",
      teamCount: 1,
      projectionSource: "blended_smart",
      strategy: "proj",
      customProjectionsRaw: "",
      injuriesByName: {},
      gamesPerTeam: { "boston-celtics": 1, "miami-heat": 1 },
      excludeOut: true,
      disjointAcrossTeams: true,
      lockedCardSlugs: ["common-6"],
      excludedCardSlugs: ["common-2"],
      setSlugFilter: "divination",
    });

    expect(squad.squadTeamSummaries).toHaveLength(1);
    const chosenSlugs = squad.squadTeamSummaries[0].lineup.slots.map((s) => s.evaluated.card.slug);
    expect(chosenSlugs).toContain("common-6");
    expect(chosenSlugs).not.toContain("common-2");
    expect(squad.squadTeamSummaries[0].p90Ceiling).toBeGreaterThan(squad.squadTeamSummaries[0].projectedTotal);
    expect(squad.squadTeamSummaries[0].avgBoostPct).toBeGreaterThan(0);
  });

  it("calibrates singleGameMean so 3-game Monte Carlo mean stays aligned with projected peak", () => {
    expect(calibrateSingleGameMeanForPeakMc(30, 1, 0.35)).toBe(30);
    expect(calibrateSingleGameMeanForPeakMc(0, 3, 0.35)).toBe(0);
    const single = calibrateSingleGameMeanForPeakMc(36, 3, 0.35);
    expect(single).toBeLessThan(36);
    expect(single).toBeGreaterThan(22);

    const mc = simulateLineupMonteCarlo(
      [1, 2, 3, 4, 5].map((i) => ({
        slug: `p-${i}`,
        teamSlug: `team-${i}`,
        singleGameMean: single,
        cv: 0.35,
        gamesInWindow: 3,
        multiplier: 1,
      })),
      { rewardCutoff: 170 },
    );
    // 5 players * 36 projected peak = 180; calibrated MC mean should sit tightly near 180 (not inflated to 210+)
    expect(mc.mean).toBeGreaterThan(165);
    expect(mc.mean).toBeLessThan(195);
  });
});

describe("v3.0.1-exp13 Wrapped Overhaul (Palettes, Jan 1-5 Window, Finals/Rivalry & Personas)", () => {
  it("keeps Year-End active through Jan 5 and maps Jan 1-5 to the preceding wrapped year", () => {
    expect(detectDefaultWrappedMode(new Date(2027, 0, 3))).toEqual({
      mode: "year_end",
      seasonBadge: "Year-End Recap",
    });
    expect(getWrappedYearForDate(new Date(2027, 0, 3))).toBe(2026);
    expect(getWrappedYearForDate(new Date(2027, 0, 10))).toBe(2027);
    expect(detectDefaultWrappedMode(new Date(2027, 0, 10)).mode).toBe("regular_season");
  });

  it("keeps 2026 neon pink palette (without Vice City text) and cycles distinct palettes for future years", () => {
    const p2026 = getWrappedPaletteForYear(2026);
    const p2027 = getWrappedPaletteForYear(2027);
    const p2028 = getWrappedPaletteForYear(2028);
    expect(p2026.id).toBe("neon_magenta_2026");
    expect(p2026.editionLabel).toBe("");
    expect(p2026.name.toLowerCase()).not.toContain("vice city");
    expect(p2026.gradientBar).toContain("pink-500");
    expect(p2027.id).not.toBe(p2026.id);
    expect(p2028.id).not.toBe(p2027.id);
    expect(pluralize(1, "GW")).toBe("1 GW");
    expect(pluralize(2, "GW")).toBe("2 GWs");
  });

  it("detects NBA rivalries and emits distinct Finals verdicts across all 6 emotional outcomes", () => {
    expect(areNbaRivals("boston-celtics", "los-angeles-lakers")).toBe(true);
    expect(areNbaRivals("los-angeles-lakers", "boston-celtics")).toBe(true);
    expect(areNbaRivals("boston-celtics", "boston-celtics")).toBe(false);

    const finals2026 = {
      seasonEndYear: 2026,
      seasonLabel: "2025-26",
      championSlug: "boston-celtics",
      championName: "Boston Celtics",
      runnerUpSlug: "los-angeles-lakers",
      runnerUpName: "Los Angeles Lakers",
      seriesScore: "4-3",
    };

    const won = buildFinalsVerdict({
      favoriteTeamSlug: "boston-celtics",
      favoriteSource: "collection",
      finalsRecord: finals2026,
      seasonLabel: "2025-26",
      seedKey: "u1",
    });
    expect(won.outcome).toBe("fav_won_finals");

    const lostToRival = buildFinalsVerdict({
      favoriteTeamSlug: "los-angeles-lakers",
      favoriteSource: "profile",
      finalsRecord: finals2026,
      seasonLabel: "2025-26",
      seedKey: "u1",
    });
    expect(lostToRival.outcome).toBe("fav_lost_to_rival");
    expect(lostToRival.isRivalInvolved).toBe(true);

    const rivalWon = buildFinalsVerdict({
      favoriteTeamSlug: "miami-heat",
      favoriteSource: "collection",
      finalsRecord: finals2026,
      seasonLabel: "2025-26",
      seedKey: "u1",
    });
    expect(rivalWon.outcome).toBe("rival_won_finals");
    expect(rivalWon.isRivalInvolved).toBe(true);

    const lostNonRival = buildFinalsVerdict({
      favoriteTeamSlug: "indiana-pacers",
      favoriteSource: "collection",
      finalsRecord: {
        seasonEndYear: 2026,
        seasonLabel: "2025-26",
        championSlug: "denver-nuggets",
        championName: "Denver Nuggets",
        runnerUpSlug: "indiana-pacers",
        runnerUpName: "Indiana Pacers",
        seriesScore: "4-2",
      },
      seasonLabel: "2025-26",
      seedKey: "u1",
    });
    expect(lostNonRival.outcome).toBe("fav_lost_finals");

    const neutral = buildFinalsVerdict({
      favoriteTeamSlug: "charlotte-hornets",
      favoriteSource: "collection",
      finalsRecord: {
        seasonEndYear: 2026,
        seasonLabel: "2025-26",
        championSlug: "denver-nuggets",
        championName: "Denver Nuggets",
        runnerUpSlug: "indiana-pacers",
        runnerUpName: "Indiana Pacers",
      },
      seasonLabel: "2025-26",
      seedKey: "u1",
    });
    expect(neutral.outcome).toBe("neutral_champ");
    expect(neutral.quote).toContain("Denver Nuggets");

    const pending = buildFinalsVerdict({
      favoriteTeamSlug: "charlotte-hornets",
      favoriteSource: "collection",
      finalsRecord: null,
      seasonLabel: "2026-27",
      seedKey: "u1",
    });
    expect(pending.outcome).toBe("finals_pending");
  });

  it("includes Year-End sneak peek, YoY comparison, Playoffs Finals slide, and singular '1 GW'", () => {
    const history: ProProgressRecord[] = [
      {
        lineupId: "r1",
        fixtureSlug: "nba-2026-gw-1",
        leaderboardSlug: "contender",
        leaderboardName: "Contender",
        score: 212.5,
        rank: 400,
        totalEntries: 1000,
        paidPlaces: 500,
        cashPlaces: 50,
        updatedAt: Date.UTC(2026, 10, 10),
      },
    ];
    const cards = [makeCard({ teamSlug: "charlotte-hornets", teamName: "Charlotte Hornets", seasonYear: 2026 })];
    const yearEnd = buildWrappedSummary({
      mode: "year_end",
      username: "pjampjam",
      seasonYear: 2026,
      wrappedYear: 2026,
      progressHistory: history,
      galleryCards: cards,
    });
    expect(yearEnd.slides[0].metric).toBe("1 GW");
    expect(yearEnd.yearEndSneakPeek).not.toBeNull();
    expect(yearEnd.yearEndSneakPeek?.prevSeasonLabel).toBe("2025-26");
    expect(yearEnd.yearEndSneakPeek?.currentSeasonLabel).toBe("2026-27");
    expect(yearEnd.persona.archetype.length).toBeGreaterThan(3);

    const playoffs = buildWrappedSummary({
      mode: "playoffs",
      username: "pjampjam",
      seasonYear: 2025,
      wrappedYear: 2026,
      progressHistory: history,
      galleryCards: cards,
    });
    expect(playoffs.slides.some((s) => s.id === "finals")).toBe(true);
    expect(playoffs.finalsVerdict.championSlug).toBe("new-york-knicks");

    // Regular Season Wrapped for a finished season also authoritatively includes the Finals slide
    const regSeasonFinished = buildWrappedSummary({
      mode: "regular_season",
      username: "pjampjam",
      seasonYear: 2025,
      wrappedYear: 2026,
      progressHistory: history,
      galleryCards: cards,
    });
    expect(regSeasonFinished.slides.some((s) => s.id === "finals")).toBe(true);
    expect(NBA_FINALS_HISTORY[2026]?.championName).toBe("New York Knicks");
  });

  it("parses ESPN June scoreboard payloads into NbaFinalsRecord and ignores incomplete series", () => {
    const completedPayload = {
      events: [
        {
          status: { type: { completed: true } },
          competitions: [
            {
              notes: [{ headline: "NBA Finals - Game 4" }],
              series: { completed: false, summary: "NY leads series 3-1" },
              competitors: [
                { winner: false, team: { displayName: "San Antonio Spurs", abbreviation: "SA" } },
                { winner: true, team: { displayName: "New York Knicks", abbreviation: "NY" } },
              ],
            },
          ],
        },
        {
          status: { type: { completed: true } },
          competitions: [
            {
              notes: [{ headline: "NBA Finals - Game 5" }],
              series: { completed: true, summary: "NY wins series 4-1" },
              competitors: [
                { winner: false, team: { displayName: "San Antonio Spurs", abbreviation: "SA" } },
                { winner: true, team: { displayName: "New York Knicks", abbreviation: "NY" } },
              ],
            },
          ],
        },
      ],
    };
    const rec = parseEspnFinalsScoreboard(completedPayload, 2026);
    expect(rec).toEqual({
      seasonEndYear: 2026,
      seasonLabel: "2025-26",
      championSlug: "new-york-knicks",
      championName: "New York Knicks",
      runnerUpSlug: "san-antonio-spurs",
      runnerUpName: "San Antonio Spurs",
      seriesScore: "4-1",
    });

    const inProgress = {
      events: [completedPayload.events[0]],
    };
    expect(parseEspnFinalsScoreboard(inProgress, 2027)).toBeNull();
  });

  it("never lets toolbar Scrap mode matcher click per-card 'Select to scrap' buttons or bare 'Scrap' confirm buttons", () => {
    expect(isScrapModeEntryButtonText("Select to scrap")).toBe(false);
    expect(isScrapModeEntryButtonText("Scrap")).toBe(false);
    expect(isScrapModeEntryButtonText("Scrap duplicates")).toBe(true);
  });

  it("handles Sharpshooter even with mode=SCORE, unknown themes as unsupported, and maxStars/overperformBy on score pickers", () => {
    const statEvenWithScoreMode = parsePickerMission(
      {
        title: "Sharpshooter Picker",
        description: "Pick a player who makes 3+ three-pointers today.",
        mode: "SCORE",
        slug: "sharpshooter-score-mode",
        picks: 3,
      },
      "limited",
    );
    expect(statEvenWithScoreMode).toMatchObject({ kind: "stat", stat: "three_pointers", target: 3 });

    const unknownTheme = parsePickerMission(
      {
        title: "Dunk Contest Picker",
        description: "Pick a player who throws down 2+ dunks today.",
        mode: "DECISIVE",
        slug: "nba-dunk-contest",
        picks: 3,
      },
      "limited",
    );
    expect(unknownTheme.kind).toBe("score");
    expect(unknownTheme.unrecognizedTheme).toBe(true);
    const unknownIdeas = buildDailyPickIdeas({
      mission: unknownTheme,
      strategy: "best",
      ownership: "owned",
      ownedCards: [makeCard({ slug: "c1", l10: 24, sorareDailyProjected: 29 })],
      extraPlayers: [],
      injuriesByName: {},
      slateTeamSlugs: ["golden-state-warriors"],
      statsByName: {},
    });
    expect(unknownIdeas[0]?.targetLabel).toBe("custom rule");
    expect(unknownIdeas[0]?.reason).toContain("Custom picker theme");

    const cappedScore = parsePickerMission(
      {
        title: "Role Player Daily Picker",
        description: "Pick a player rated 1.5 stars or less who outperforms his L10 by 5 points.",
        mode: "SCORE",
        slug: "role-daily-picker",
        picks: 3,
        overperformBy: 5,
      },
      "limited",
    );
    expect(formatPickerRuleBadge(cappedScore)).toBe("L10+5 & 20+");
    const cappedIdeas = buildDailyPickIdeas({
      mission: cappedScore,
      strategy: "best",
      ownership: "owned",
      ownedCards: [
        makeCard({ slug: "star-1", playerSlug: "star", playerName: "Big Star", starCost: 4.5, l10: 30, sorareDailyProjected: 42 }),
        makeCard({ slug: "role-1", playerSlug: "role", playerName: "Bench Spark", starCost: 1.5, l10: 14, sorareDailyProjected: 25 }),
      ],
      extraPlayers: [],
      injuriesByName: {},
      slateTeamSlugs: ["golden-state-warriors"],
      statsByName: {},
    });
    expect(cappedIdeas.map((i) => i.card.playerName)).toEqual(["Bench Spark"]);
  });
});

describe("portfolioMath splitChartSegmentsByGap", () => {
  it("returns empty array for empty input", () => {
    expect(splitChartSegmentsByGap([])).toEqual([]);
  });

  it("keeps contiguous points within 36h in a single solid segment", () => {
    const base = Date.UTC(2026, 10, 1, 0, 0, 0);
    const pts = [
      { timestampMs: base, v: 100 },
      { timestampMs: base + 12 * 3600_000, v: 110 },
      { timestampMs: base + 36 * 3600_000, v: 120 },
    ];
    const segs = splitChartSegmentsByGap(pts);
    expect(segs).toHaveLength(1);
    expect(segs[0]?.points).toHaveLength(3);
    expect(segs[0]?.dashedBridgeFromPrev).toBeUndefined();
  });

  it("splits points separated by >36h and attaches dashedBridgeFromPrev connectors", () => {
    const base = Date.UTC(2026, 10, 1, 0, 0, 0);
    const p1 = { timestampMs: base, v: 100 };
    const p2 = { timestampMs: base + 6 * 3600_000, v: 105 };
    const p3 = { timestampMs: base + 54 * 3600_000, v: 140 };
    const p4 = { timestampMs: base + 60 * 3600_000, v: 150 };
    const segs = splitChartSegmentsByGap([p1, p2, p3, p4]);
    expect(segs).toHaveLength(2);
    expect(segs[0]?.points).toEqual([p1, p2]);
    expect(segs[0]?.dashedBridgeFromPrev).toBeUndefined();
    expect(segs[1]?.points).toEqual([p3, p4]);
    expect(segs[1]?.dashedBridgeFromPrev).toEqual({ from: p2, to: p3 });
  });
});
