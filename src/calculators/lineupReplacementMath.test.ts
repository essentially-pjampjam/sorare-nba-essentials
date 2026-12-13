import { describe, expect, it } from "vitest";
import type { CurrentLineupEntry, GalleryCard } from "../shared/types";
import { evaluateCardForLineup } from "./lineupOptimizerMath";
import type { AllocatedContestLineup } from "./portfolioAllocatorMath";
import { analyzePlanReplacements, getAllocatedEntryKey } from "./lineupReplacementMath";

function makeCard(
  idx: number,
  overrides: Partial<GalleryCard> = {},
): GalleryCard {
  const proj = overrides.sorareClassicProjected ?? 30;
  return {
    slug: `player-${idx}-2026-limited-1`,
    rarity: "limited",
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 8,
    powerMultiplier: 1.0,
    teamName: "Orlando Magic",
    teamSlug: overrides.teamSlug ?? `team-${idx % 5}`,
    playerSlug: `player-${idx}`,
    playerName: overrides.playerName ?? `Player ${idx}`,
    positions: ["basketball_guard"],
    l10: Math.round(proj),
    l5: Math.round(proj),
    sorareClassicProjected: proj,
    sorareDailyProjected: proj,
    starCost: overrides.starCost ?? 2,
    ...overrides,
  };
}

function makeAllocatedEntry(
  cards: GalleryCard[],
  overrides: Partial<AllocatedContestLineup> & {
    injuriesByName?: Record<
      string,
      {
        status: "OUT" | "QUESTIONABLE" | "DOUBTFUL" | "DAY_TO_DAY" | "ACTIVE";
        comment?: string;
      }
    >;
    gamesPerTeam?: Record<string, number>;
  } = {},
): AllocatedContestLineup {
  const customMap = new Map<string, number>();
  const injuries = Object.fromEntries(
    Object.entries(overrides.injuriesByName ?? {}).map(([k, v]) => [
      k,
      {
        playerName: k,
        normalizedName: k,
        teamName: "Orlando Magic",
        status: v.status,
        rawStatus: v.status,
        comment: v.comment ?? "",
      },
    ]),
  );
  const gamesPerTeam = overrides.gamesPerTeam ?? {
    "team-0": 2,
    "team-1": 2,
    "team-2": 2,
    "team-3": 2,
    "team-4": 2,
  };
  const slots = cards.map((card, i) => {
    const evaluated = evaluateCardForLineup(
      card,
      "sorare_projected",
      customMap,
      injuries,
      gamesPerTeam,
    );
    return {
      slotLabel: (i === 0 ? "MVP" : i === 1 ? "G" : i === 2 ? "F" : i === 3 ? "C" : "FLEX") as
        | "MVP"
        | "G"
        | "F"
        | "C"
        | "FLEX",
      evaluated,
      isCaptainOrMvp: i === 0,
      slotScore: evaluated.effectiveScore,
    };
  });
  const totalScore = Math.round(slots.reduce((s, sl) => s + sl.slotScore, 0) * 10) / 10;
  const totalStars = slots.reduce((s, sl) => s + sl.evaluated.card.starCost, 0);
  const format = overrides.format ?? "contender_11";
  const seasonScope = overrides.seasonScope ?? "in_season";
  return {
    contestId: overrides.contestId ?? "in_season_contender",
    format,
    seasonScope,
    label: overrides.label ?? "In-Season Contender 11★",
    entryIndex: overrides.entryIndex ?? 1,
    energyCost: overrides.energyCost ?? 0,
    lineup: {
      rank: 1,
      format,
      slots,
      totalScore,
      totalStars,
      capUsed: totalStars,
      capLimit: 11,
      inSeasonCount: slots.filter((s) => s.evaluated.card.inSeasonEligible).length,
      hasInjuryRisk: false,
      stdDev: 18,
      odds: {
        essenceTarget: 135,
        essencePct: 60,
        tier1Target: 165,
        tier1Pct: 12,
        podiumTarget: 190,
        podiumPct: 2,
      },
    },
    cashProb: overrides.cashProb ?? 60,
    moneyProb: null,
    top20Prob: 12,
    podiumProb: 2,
    grossEvScore: 1,
    netEvScore: 1,
    viable: true,
    tier: overrides.tier ?? "solid",
    expectedCashUsd: 0,
    expectedEssence: 10,
    paidCutoffScore: 135,
    cashCutoffScore: null,
    fieldPaidPct: 50,
    totalEntries: 5000,
    ...overrides,
  };
}

function makeSubmittedLineup(
  cards: GalleryCard[],
  overrides: Partial<CurrentLineupEntry> & { fixtureState?: string } = {},
): CurrentLineupEntry & { fixtureState?: string } {
  return {
    id: overrides.id ?? "sub-1",
    name: overrides.name ?? "In-Season Contender #1",
    leaderboardSlug: overrides.leaderboardSlug ?? "nba_in_season_contender_limited",
    leaderboardName: overrides.leaderboardName ?? "In-Season Contender",
    draft: false,
    cardSlugs: cards.map((c) => c.slug),
    playerNames: cards.map((c) => c.playerName),
    captainCardSlug: cards[0]?.slug ?? null,
    contestKind: overrides.contestKind ?? "pro",
    seasonScope: overrides.seasonScope ?? "in_season",
    starCap: overrides.starCap ?? 11,
    ...overrides,
  };
}

const DEFAULT_GAMES = {
  "team-0": 2,
  "team-1": 2,
  "team-2": 2,
  "team-3": 2,
  "team-4": 2,
};

describe("analyzePlanReplacements", () => {
  it("flags an urgent OUT starter replacement with Out -> In diff and reason", () => {
    const outStarter = makeCard(1, {
      playerName: "Paolo Banchero",
      teamSlug: "team-0",
      sorareClassicProjected: 42,
    });
    const replacement = makeCard(6, {
      playerName: "Desmond Bane",
      teamSlug: "team-0",
      sorareClassicProjected: 36,
    });
    const core = [makeCard(2), makeCard(3), makeCard(4), makeCard(5)];
    const allCards = [outStarter, ...core, replacement];
    const submitted = makeSubmittedLineup([outStarter, ...core]);
    const suggested = makeAllocatedEntry([replacement, ...core], {
      gamesPerTeam: DEFAULT_GAMES,
    });

    const report = analyzePlanReplacements({
      solidEntries: [suggested],
      drawerEntries: [],
      currentLineups: [submitted],
      cards: allCards,
      options: {
        rarityFilter: "limited",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {
          "paolo banchero": {
            playerName: "Paolo Banchero",
            normalizedName: "paolo banchero",
            teamName: "Orlando Magic",
            status: "OUT",
            rawStatus: "OUT",
            comment: "Out indefinitely",
          },
        },
        gamesPerTeam: DEFAULT_GAMES,
        excludeSubmittedCards: false,
      },
    });

    expect(report.hasSubmittedLineups).toBe(true);
    expect(report.replaceUrgentCount).toBe(1);
    const advice = report.adviceByEntryKey[getAllocatedEntryKey(suggested)];
    expect(advice.status).toBe("replace_urgent");
    expect(advice.matchedSubmittedName).toBe("In-Season Contender");
    expect(advice.cardsOut[0]).toMatchObject({ name: "Paolo Banchero", flag: "OUT" });
    expect(advice.cardsIn[0]).toMatchObject({ name: "Desmond Bane" });
    expect(advice.reasons.some((r) => r.includes("Paolo Banchero is OUT"))).toBe(true);
    expect(advice.scoreDelta).toBeGreaterThan(30);
  });

  it("flags 0G, sealed Vault, and sold/missing cards in submitted lineups as urgent", () => {
    const zeroGame = makeCard(1, { playerName: "Zero Games", teamSlug: "team-zero" });
    const sealedCard = makeCard(2, { playerName: "Vaulted Star", sealed: true });
    const soldStarter = makeCard(99, { playerName: "Sold Card" }); // omitted from gallery
    const keep = [makeCard(3), makeCard(4)];
    const replacements = [
      makeCard(5, { playerName: "Active A" }),
      makeCard(6, { playerName: "Active B" }),
      makeCard(7, { playerName: "Active C" }),
    ];
    const gallery = [zeroGame, sealedCard, ...keep, ...replacements];

    const submitted = makeSubmittedLineup([zeroGame, sealedCard, soldStarter, ...keep]);
    const suggested = makeAllocatedEntry([...replacements, ...keep], {
      gamesPerTeam: { ...DEFAULT_GAMES, "team-zero": 0 },
    });

    const report = analyzePlanReplacements({
      solidEntries: [suggested],
      drawerEntries: [],
      currentLineups: [submitted],
      cards: gallery,
      options: {
        rarityFilter: "limited",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: { ...DEFAULT_GAMES, "team-zero": 0 },
        excludeSubmittedCards: false,
      },
    });

    const advice = report.adviceByEntryKey[getAllocatedEntryKey(suggested)];
    expect(advice.status).toBe("replace_urgent");
    expect(advice.cardsOut.map((c) => c.flag)).toEqual(["0G", "SEALED", "SOLD"]);
    expect(advice.reasons).toContain("Zero Games has 0G this GW");
    expect(advice.reasons).toContain("Vaulted Star is sealed in Vault");
    expect(advice.reasons).toContain("Sold Card is no longer in gallery");
  });

  it("recommends a healthy bench/new-card upgrade when it boosts projected points", () => {
    const weakStarter = makeCard(1, {
      playerName: "Old Bench",
      sorareClassicProjected: 18,
      teamSlug: "team-1",
    });
    const betterPlayer = makeCard(6, {
      playerName: "New Signing",
      sorareClassicProjected: 34,
      teamSlug: "team-2",
    });
    const core = [makeCard(2), makeCard(3), makeCard(4), makeCard(5)];
    const submitted = makeSubmittedLineup([weakStarter, ...core]);
    const suggested = makeAllocatedEntry([betterPlayer, ...core], {
      gamesPerTeam: { ...DEFAULT_GAMES, "team-1": 1, "team-2": 3 },
    });

    const report = analyzePlanReplacements({
      solidEntries: [suggested],
      drawerEntries: [],
      currentLineups: [submitted],
      cards: [weakStarter, ...core, betterPlayer],
      options: {
        rarityFilter: "limited",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: { ...DEFAULT_GAMES, "team-1": 1, "team-2": 3 },
        excludeSubmittedCards: false,
      },
    });

    const advice = report.adviceByEntryKey[getAllocatedEntryKey(suggested)];
    expect(report.replaceUpgradeCount).toBe(1);
    expect(advice.status).toBe("replace_upgrade");
    expect(advice.scoreDelta).toBeGreaterThan(10);
    expect(advice.cardsOut[0].name).toBe("Old Bench");
    expect(advice.cardsIn[0].name).toBe("New Signing");
    expect(advice.reasons.some((r) => r.includes("Stronger lineup available"))).toBe(true);
    expect(advice.reasons.some((r) => r.includes("Better game schedule (3G vs 1G)"))).toBe(true);
  });

  it("marks exact matching healthy lineups as in_sync without false warnings", () => {
    const core = [makeCard(1), makeCard(2), makeCard(3), makeCard(4), makeCard(5)];
    const submitted = makeSubmittedLineup(core);
    const suggested = makeAllocatedEntry(core);

    const report = analyzePlanReplacements({
      solidEntries: [suggested],
      drawerEntries: [],
      currentLineups: [submitted],
      cards: core,
      options: {
        rarityFilter: "limited",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: DEFAULT_GAMES,
        excludeSubmittedCards: false,
      },
    });

    const advice = report.adviceByEntryKey[getAllocatedEntryKey(suggested)];
    expect(report.replaceUrgentCount).toBe(0);
    expect(report.replaceUpgradeCount).toBe(0);
    expect(report.inSyncCount).toBe(1);
    expect(advice.status).toBe("in_sync");
  });

  it("treats suggested lineups as new_entry when Skip Locked is ON while keeping urgent alerts", () => {
    const outCard = makeCard(1, { playerName: "Injured Guy" });
    const coreSubmitted = [outCard, makeCard(2), makeCard(3), makeCard(4), makeCard(5)];
    const extraLineup = [makeCard(6), makeCard(7), makeCard(8), makeCard(9), makeCard(10)];
    const submitted = makeSubmittedLineup(coreSubmitted);
    const suggested = makeAllocatedEntry(extraLineup);

    const report = analyzePlanReplacements({
      solidEntries: [suggested],
      drawerEntries: [],
      currentLineups: [submitted],
      cards: [...coreSubmitted, ...extraLineup],
      options: {
        rarityFilter: "limited",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {
          "injured guy": {
            playerName: "Injured Guy",
            normalizedName: "injured guy",
            teamName: "Orlando Magic",
            status: "OUT",
            rawStatus: "OUT",
            comment: "Out",
          },
        },
        gamesPerTeam: DEFAULT_GAMES,
        excludeSubmittedCards: true,
      },
    });

    const advice = report.adviceByEntryKey[getAllocatedEntryKey(suggested)];
    expect(advice.status).toBe("new_entry");
    expect(report.unmatchedSubmittedAlerts).toHaveLength(1);
    expect(report.unmatchedSubmittedAlerts[0].urgent).toBe(true);
    expect(report.unmatchedSubmittedAlerts[0].reasons[0]).toBe("Injured Guy is OUT");
  });

  it("performs 1-to-1 matching across Solid and Free Fills drawer and counts drawer replacements", () => {
    const sub1Cards = [makeCard(1), makeCard(2), makeCard(3), makeCard(4), makeCard(5)];
    const sub2Old = [
      makeCard(6, { sorareClassicProjected: 14 }),
      makeCard(7),
      makeCard(8),
      makeCard(9),
      makeCard(10),
    ];
    const betterFill = makeCard(11, { sorareClassicProjected: 28 });

    const sub1 = makeSubmittedLineup(sub1Cards, {
      id: "s1",
      leaderboardSlug: "nba_in_season_champion_limited",
      leaderboardName: "In-Season Champion",
      starCap: 16,
    });
    const sub2 = makeSubmittedLineup(sub2Old, { id: "s2", leaderboardName: "In-Season Contender" });

    const solid = makeAllocatedEntry(sub1Cards, {
      contestId: "in_season_champion",
      format: "champion_16",
      label: "In-Season Champion 16★",
      entryIndex: 1,
    });
    const drawerFill = makeAllocatedEntry([betterFill, sub2Old[1], sub2Old[2], sub2Old[3], sub2Old[4]], {
      contestId: "in_season_contender",
      format: "contender_11",
      label: "In-Season Contender 11★",
      entryIndex: 1,
      tier: "long_shot",
      isFreeFill: true,
    });

    const report = analyzePlanReplacements({
      solidEntries: [solid],
      drawerEntries: [drawerFill],
      currentLineups: [sub1, sub2],
      cards: [...sub1Cards, ...sub2Old, betterFill],
      options: {
        rarityFilter: "limited",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: DEFAULT_GAMES,
        excludeSubmittedCards: false,
      },
    });

    expect(report.inSyncCount).toBe(1);
    expect(report.replaceUpgradeCount).toBe(1);
    expect(report.drawerReplaceCount).toBe(1);
    expect(report.adviceByEntryKey[getAllocatedEntryKey(solid)].status).toBe("in_sync");
    expect(report.adviceByEntryKey[getAllocatedEntryKey(drawerFill)].status).toBe("replace_upgrade");
  });

  it("ignores started/closed lineups and other-rarity lineups", () => {
    const cards = [makeCard(1), makeCard(2), makeCard(3), makeCard(4), makeCard(5)];
    const started = makeSubmittedLineup(cards, { id: "live-1", fixtureState: "started" });
    const wrongRarity = makeSubmittedLineup(cards, {
      id: "rare-1",
      leaderboardSlug: "nba_in_season_contender_rare",
      leaderboardName: "Rare Contender",
    });
    const suggested = makeAllocatedEntry(cards);

    const report = analyzePlanReplacements({
      solidEntries: [suggested],
      drawerEntries: [],
      currentLineups: [started, wrongRarity],
      cards,
      options: {
        rarityFilter: "limited",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: DEFAULT_GAMES,
        excludeSubmittedCards: false,
      },
    });

    expect(report.hasSubmittedLineups).toBe(false);
    expect(report.adviceByEntryKey[getAllocatedEntryKey(suggested)].status).toBe("new_entry");
  });

  it("never labels 0-overlap Free Fill entries as Matches Submitted just because another lineup shares contest scope/cap", () => {
    const subChampCards = [
      makeCard(1, { sorareClassicProjected: 18 }),
      makeCard(2, { sorareClassicProjected: 18 }),
      makeCard(3, { sorareClassicProjected: 18 }),
      makeCard(4, { sorareClassicProjected: 18 }),
      makeCard(5, { sorareClassicProjected: 18 }),
    ];
    const subContenderCards = [
      makeCard(6, { sorareClassicProjected: 26 }),
      makeCard(7, { sorareClassicProjected: 26 }),
      makeCard(8, { sorareClassicProjected: 26 }),
      makeCard(9, { sorareClassicProjected: 26 }),
      makeCard(10, { sorareClassicProjected: 26 }),
    ];
    const fill1Cards = [makeCard(11), makeCard(12), makeCard(13), makeCard(14), makeCard(15)];
    const fill2Cards = [makeCard(16), makeCard(17), makeCard(18), makeCard(19), makeCard(20)];
    const fill3Cards = [makeCard(21), makeCard(22), makeCard(23), makeCard(24), makeCard(25)];

    const subChamp = makeSubmittedLineup(subChampCards, {
      id: "champ-sub",
      leaderboardSlug: "nba_in_season_champion_limited",
      leaderboardName: "In-Season Champion",
      starCap: 16,
    });
    const subContender = makeSubmittedLineup(subContenderCards, {
      id: "cont-sub",
      leaderboardSlug: "nba_in_season_contender_limited",
      leaderboardName: "In-Season Contender",
      starCap: 11,
    });

    const exactChampEntry = makeAllocatedEntry(subChampCards, {
      contestId: "in_season_champion",
      format: "champion_16",
      label: "In-Season Champion 16★",
      entryIndex: 1,
    });
    const fillEntry2 = makeAllocatedEntry(fill1Cards, {
      contestId: "in_season_champion",
      format: "champion_16",
      label: "In-Season Champion 16★",
      entryIndex: 2,
      tier: "long_shot",
      isFreeFill: true,
    });
    const fillEntry3 = makeAllocatedEntry(fill2Cards, {
      contestId: "in_season_champion",
      format: "champion_16",
      label: "In-Season Champion 16★",
      entryIndex: 3,
      tier: "long_shot",
      isFreeFill: true,
    });
    const fillEntry4 = makeAllocatedEntry(fill3Cards, {
      contestId: "in_season_champion",
      format: "champion_16",
      label: "In-Season Champion 16★",
      entryIndex: 4,
      tier: "long_shot",
      isFreeFill: true,
    });

    const report = analyzePlanReplacements({
      solidEntries: [exactChampEntry],
      drawerEntries: [fillEntry2, fillEntry3, fillEntry4],
      currentLineups: [subChamp, subContender],
      cards: [...subChampCards, ...subContenderCards, ...fill1Cards, ...fill2Cards, ...fill3Cards],
      options: {
        rarityFilter: "limited",
        projectionSource: "sorare_projected",
        customProjectionsRaw: "",
        injuriesByName: {},
        gamesPerTeam: DEFAULT_GAMES,
        excludeSubmittedCards: false,
      },
    });

    expect(report.inSyncCount).toBe(1);
    expect(report.newEntryCount).toBe(3);
    expect(report.adviceByEntryKey[getAllocatedEntryKey(exactChampEntry)].status).toBe("in_sync");
    expect(report.adviceByEntryKey[getAllocatedEntryKey(fillEntry2)].status).toBe("new_entry");
    expect(report.adviceByEntryKey[getAllocatedEntryKey(fillEntry3)].status).toBe("new_entry");
    expect(report.adviceByEntryKey[getAllocatedEntryKey(fillEntry4)].status).toBe("new_entry");
  });
});
