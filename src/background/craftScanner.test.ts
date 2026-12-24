import { afterEach, describe, expect, it, vi } from "vitest";
import { readLiveCraftStateFromPage } from "./craftScanner";

describe("readLiveCraftStateFromPage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("extracts active CardPull, activePulledCards, clue balances, promo event, and essence from Apollo cache", () => {
    vi.useFakeTimers();
    const nowMs = Date.UTC(2026, 11, 13, 18, 0, 0);
    vi.setSystemTime(nowMs);

    const apolloCache = {
      "CurrentUser:me": {
        slug: "pjampjam",
        'cardPull({"sport":"NBA"})': { __ref: "CardPull:pull-123" },
        'inGameCurrencyBalances({"sport":"NBA"})': [
          { __ref: "InGameCurrencyBalance:1" },
          { __ref: "InGameCurrencyBalance:2" },
          { __ref: "InGameCurrencyBalance:3" },
          { __ref: "InGameCurrencyBalance:4" },
          { __ref: "InGameCurrencyBalance:5" },
        ],
      },
      "CardPull:pull-123": {
        __typename: "CardPull",
        id: "pull-123",
        rarity: "limited",
        expiresAt: new Date(nowMs + 3600_000).toISOString(),
        refundAmountInShards: 100,
        bestQuality: "TIER_0",
        bestGameplayTier: "GOAT",
        reshuffled: false,
        pullConfig: { __ref: "CardPullConfig:special-star" },
        activePulledCards: [
          { __ref: "CardPullCard:c0" },
          { __ref: "CardPullCard:c1" },
        ],
      },
      "CardPullConfig:special-star": {
        __typename: "CardPullConfig",
        name: "Special Star",
        description: "1 guaranteed Star+ card",
        revealCosts: [
          { revealType: "DIVISION", shardsCost: 1000, cluesCost: 10 },
          { revealType: "FIFTY_FIFTY", shardsCost: 2000, cluesCost: 5 },
          { revealType: "BEST_STAR_RANK", shardsCost: 300, cluesCost: 10 },
        ],
      },
      "CardPullCard:c0": {
        __typename: "CardPullCard",
        id: "c0",
        picked: false,
        fiftyFiftySelected: true,
        division: { name: "Southwest" },
        position: "basketball_center",
        country: { slug: "fr", name: "France", code: "FR" },
        quality: null,
        gameplayTier: null,
        revealedCard: null,
      },
      "CardPullCard:c1": {
        __typename: "CardPullCard",
        id: "c1",
        picked: true,
        fiftyFiftySelected: true,
        division: { name: "Northwest" },
        position: "Center",
        country: null,
        quality: "TIER_0",
        gameplayTier: "GOAT",
        revealedCard: { __ref: "NBACard:jokic-1" },
      },
      "NBACard:jokic-1": {
        slug: "nikola-jokic-2026-limited-42",
        anyPositions: ["basketball_center"],
        seasonYear: 2026,
        serialNumber: 42,
        supply: 5000,
        anyTeam: { __ref: "NBATeam:den" },
        anyPlayer: { __ref: "NBAPlayer:jokic" },
      },
      "NBATeam:den": { slug: "denver-nuggets", name: "Denver Nuggets" },
      "NBAPlayer:jokic": {
        slug: "nikola-jokic",
        displayName: "Nikola Jokic",
        'averageScore({"type":"LAST_TEN_PLAYED_SO5_AVERAGE_SCORE"})': 63.4,
      },
      "InGameCurrencyBalance:1": {
        __typename: "InGameCurrencyBalance",
        currency: "LIMITED_DIVISION_CRAFT_CLUE",
        amount: 14,
        cap: 50,
      },
      "InGameCurrencyBalance:2": {
        __typename: "InGameCurrencyBalance",
        currency: "LIMITED_POSITION_CRAFT_CLUE",
        amount: 8,
        cap: 50,
      },
      "InGameCurrencyBalance:3": {
        __typename: "InGameCurrencyBalance",
        currency: "LIMITED_FIFTY_FIFTY_CRAFT_CLUE",
        amount: 6,
        cap: 25,
      },
      "InGameCurrencyBalance:4": {
        __typename: "InGameCurrencyBalance",
        currency: "LIMITED_BEST_STAR_RANK_CRAFT_CLUE",
        amount: 10,
        cap: 50,
      },
      "InGameCurrencyBalance:5": {
        __typename: "InGameCurrencyBalance",
        currency: "LIMITED_SPECIAL_EVENT_CRAFT_CLUE",
        amount: 10,
        cap: 50,
      },
      "CardShardThresholdsPromotionalEvent:wntr-shuffle-nba": {
        __typename: "CardShardThresholdsPromotionalEvent",
        slug: "wntr-shuffle-nba",
        name: "Snowglobe Shuffle",
        endDate: "2026-12-31T22:59:00Z",
      },
      "CardShardsChest:nba-limited": {
        __typename: "CardShardsChest",
        sport: "NBA",
        rarity: "limited",
        amount: 2350,
      },
    };

    vi.stubGlobal("window", {
      __APOLLO_CLIENT__: { cache: { extract: () => apolloCache } },
    });
    vi.stubGlobal("location", {
      href: "https://sorare.com/nba/essence/limited",
      pathname: "/nba/essence/limited",
    });

    const snap = readLiveCraftStateFromPage();
    expect("error" in snap).toBe(false);
    if ("error" in snap) return;

    expect(snap.userSlug).toBe("pjampjam");
    expect(snap.rarity).toBe("limited");
    expect(snap.essenceBalance).toBe(2350);
    expect(snap.promoEvent?.slug).toBe("wntr-shuffle-nba");
    expect(snap.clueBalances).toHaveLength(5);
    expect(snap.clueBalances.find((c) => c.clueType === "FIFTY_FIFTY")?.amount).toBe(6);

    expect(snap.activePull).not.toBeNull();
    expect(snap.activePull?.drawType).toBe("special_star");
    expect(snap.activePull?.bestGameplayTier).toBe("GOAT");
    expect(snap.activePull?.revealCosts.FIFTY_FIFTY?.essenceCost).toBe(2000);
    expect(snap.activePull?.cards).toHaveLength(2);
    expect(snap.activePull?.cards[0].division).toBe("SOUTHWEST");
    expect(snap.activePull?.cards[0].position).toBe("basketball_center");
    expect(snap.activePull?.cards[0].fiftyFiftySelected).toBe(true);
    expect(snap.activePull?.cards[1].picked).toBe(true);
    expect(snap.activePull?.cards[1].revealedCard?.playerSlug).toBe("nikola-jokic");
    expect(snap.activePull?.cards[1].revealedCard?.averageScore).toBe(63.4);
  });

  it("respects explicit null CardPull (pre-craft state) and does not resurrect stale pulls", () => {
    const apolloCache = {
      "CurrentUser:me": {
        slug: "pjampjam",
        'cardPull({"sport":"NBA"})': null,
      },
      "CardPull:stale": {
        __typename: "CardPull",
        id: "stale",
        rarity: "rare",
        activePulledCards: [],
      },
    };

    vi.stubGlobal("window", {
      __APOLLO_CLIENT__: { cache: { extract: () => apolloCache } },
    });
    vi.stubGlobal("location", {
      href: "https://sorare.com/nba/essence/rare",
      pathname: "/nba/essence/rare",
    });

    const snap = readLiveCraftStateFromPage();
    expect("error" in snap).toBe(false);
    if ("error" in snap) return;
    expect(snap.rarity).toBe("rare");
    expect(snap.activePull).toBeNull();
  });

  it("reads the odds per star tier when Sorare's Rules window has loaded them, and only a complete table", () => {
    const odds = (rows: Record<string, number>) =>
      Object.entries(rows).map(([quality, basisPoints]) => ({ quality, basisPoints }));
    const standard = { IMPACT: 9000, STAR_PLUS: 1000 };
    const thresholds = [
      { name: "standard", draws: [{ nbCards: 10, drawProbabilities: odds(standard) }] },
      { name: "full_roster", draws: [{ nbCards: 10, drawProbabilities: odds(standard) }] },
      { name: "full_key", draws: [{ nbCards: 10, drawProbabilities: odds(standard) }] },
      {
        name: "special_star",
        draws: [
          { nbCards: 1, drawProbabilities: odds({ GOAT: 10000 }) },
          { nbCards: 9, drawProbabilities: odds(standard) },
        ],
      },
    ];
    const read = (list: unknown[], me: Record<string, unknown> = {}, sport: string | undefined = "NBA") => {
      vi.stubGlobal("window", {
        __APOLLO_CLIENT__: {
          cache: {
            extract: () => ({
              "CurrentUser:me": { slug: "pjampjam", ...me },
              "CardShardsChest:lim": { __typename: "CardShardsChest", ...(sport ? { sport } : {}), rarity: "limited", amount: 1, thresholds: list },
            }),
          },
        },
      });
      vi.stubGlobal("location", { href: "https://sorare.com/nba/essence/limited", pathname: "/nba/essence/limited" });
      const snap = readLiveCraftStateFromPage();
      if ("error" in snap) throw new Error(snap.error);
      return snap.drawOdds;
    };

    const table = read(thresholds);
    expect(Object.values(table?.standard.tierOddsPct ?? {}).sort((a, b) => a - b)).toEqual([10, 90]);
    expect(Object.values(table?.special_star.guaranteedSlotOddsPct ?? {})).toEqual([100]);
    expect(Object.values(table?.special_star.tierOddsPct ?? {}).sort((a, b) => a - b)).toEqual([10, 90]);
    expect(read(thresholds.slice(0, 3))).toBeNull();
    expect(read(thresholds.map((t) => ({ name: t.name })))).toBeNull();
    // Another sport's chest has the same rarity: by its own field, or by where the user's cache lists it.
    expect(read(thresholds, {}, "FOOTBALL")).toBeNull();
    const listedUnder = (s: string) => ({ [`cardShardsChests({"sport":"${s}"})`]: [{ __ref: "CardShardsChest:lim" }] });
    expect(read(thresholds, listedUnder("FOOTBALL"), "")).toBeNull();
    expect(read(thresholds, listedUnder("NBA"), "")).not.toBeNull();
  });

  it("returns error cleanly when Apollo client is absent", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("location", { href: "https://sorare.com/nba/essence/limited", pathname: "/nba/essence/limited" });
    const res = readLiveCraftStateFromPage();
    expect("error" in res).toBe(true);
  });

  it("ignores expired pulls, prefers URL rarity pull, skips COMMON/Football clues, and parses nested revealCosts", () => {
    vi.useFakeTimers();
    const nowMs = Date.UTC(2026, 11, 13, 18, 0, 0);
    vi.setSystemTime(nowMs);

    const apolloCache = {
      "CurrentUser:me": {
        slug: "pjampjam",
        'cardPull({"rarity":"limited","sport":"NBA"})': { __ref: "CardPull:expired-lim" },
        'cardPull({"rarity":"rare","sport":"NBA"})': { __ref: "CardPull:active-rare" },
        'inGameCurrencyBalances({"sport":"NBA"})': [
          { __ref: "InGameCurrencyBalance:nba-div" },
          { __ref: "InGameCurrencyBalance:common-div" },
        ],
        'inGameCurrencyBalances({"sport":"FOOTBALL"})': [
          { __ref: "InGameCurrencyBalance:fb-div" },
        ],
      },
      "CardPull:expired-lim": {
        __typename: "CardPull",
        id: "expired-lim",
        rarity: "limited",
        sport: "NBA",
        expiresAt: new Date(nowMs - 60_000).toISOString(),
        activePulledCards: [],
      },
      "CardPull:active-rare": {
        __typename: "CardPull",
        id: "active-rare",
        rarity: "rare",
        sport: "NBA",
        expiresAt: new Date(nowMs + 3600_000).toISOString(),
        pullConfig: {
          name: "Full Key",
          revealCosts: [
            { revealType: "DIVISION", cost: { shards: 1000, clues: 10 } },
          ],
        },
        activePulledCards: [
          { id: "rc0", picked: false, division: { name: "Atlantic" }, position: "G" },
        ],
      },
      "InGameCurrencyBalance:nba-div": {
        __typename: "InGameCurrencyBalance",
        sport: "NBA",
        currency: "RARE_DIVISION_CRAFT_CLUE",
        amount: 7,
        cap: 50,
      },
      "InGameCurrencyBalance:common-div": {
        __typename: "InGameCurrencyBalance",
        sport: "NBA",
        currency: "COMMON_DIVISION_CRAFT_CLUE",
        amount: 99,
      },
      "InGameCurrencyBalance:fb-div": {
        __typename: "InGameCurrencyBalance",
        sport: "FOOTBALL",
        currency: "RARE_DIVISION_CRAFT_CLUE",
        amount: 42,
      },
      "CardShardThresholdsPromotionalEvent:wntr-shuffle-football": {
        __typename: "CardShardThresholdsPromotionalEvent",
        slug: "wntr-shuffle-football",
        sport: "FOOTBALL",
        name: "Football Shuffle",
        endDate: "2026-12-31T22:59:00Z",
      },
      "CardShardThresholdsPromotionalEvent:old-nba": {
        __typename: "CardShardThresholdsPromotionalEvent",
        slug: "old-shuffle-nba",
        sport: "NBA",
        name: "Old Shuffle",
        endDate: new Date(nowMs - 10_000).toISOString(),
      },
      "CardShardsBalance:nba-rare": {
        __typename: "CardShardsBalance",
        sport: "NBA",
        rarity: "rare",
        amount: 1450,
      },
    };

    vi.stubGlobal("window", {
      __APOLLO_CLIENT__: { cache: { extract: () => apolloCache } },
    });
    vi.stubGlobal("location", {
      href: "https://sorare.com/nba/essence/rare",
      pathname: "/nba/essence/rare",
    });

    const snap = readLiveCraftStateFromPage();
    expect("error" in snap).toBe(false);
    if ("error" in snap) return;

    expect(snap.activePull?.id).toBe("active-rare");
    expect(snap.activePull?.rarity).toBe("rare");
    expect(snap.activePull?.drawType).toBe("full_key");
    expect(snap.activePull?.revealCosts.DIVISION).toEqual({ essenceCost: 1000, clueCost: 10 });
    expect(snap.essenceBalance).toBe(1450);
    expect(snap.promoEvent).toBeNull();
    // Common clue (99) and Football clue (42) must NOT overwrite NBA Rare clue (7)
    expect(snap.clueBalances).toHaveLength(1);
    expect(snap.clueBalances[0].amount).toBe(7);
    expect(snap.clueBalances[0].rarity).toBe("rare");
  });

  it("parses live Apollo propertyName/amountInShards/amountInCurrency revealCosts, cardShardsCount chests across rarities, multi-events, and unknown future clues", () => {
    vi.useFakeTimers();
    const nowMs = Date.UTC(2026, 11, 13, 18, 0, 0);
    vi.setSystemTime(nowMs);

    const apolloCache = {
      "CurrentUser:me": {
        slug: "pjampjam",
        'cardPull({"sport":"NBA"})': { __ref: "CardPull:live-real" },
        'inGameCurrencyBalances({"sport":"NBA"})': [
          { __ref: "InGameCurrencyBalance:div" },
          { __ref: "InGameCurrencyBalance:age" },
          { __ref: "InGameCurrencyBalance:rare-nat" },
        ],
      },
      "CardPull:live-real": {
        __typename: "CardPull",
        id: "live-real",
        rarity: "limited",
        sport: "NBA",
        expiresAt: new Date(nowMs + 3600_000).toISOString(),
        refundAmountInShards: 200,
        bestQuality: null,
        bestGameplayTier: null,
        reshuffled: false,
        pullConfig: { __ref: "CardPullConfig:std-live" },
        activePulledCards: [{ id: "c0", picked: false }],
      },
      "CardPullConfig:std-live": {
        __typename: "CardPullConfig",
        name: "Standard",
        revealCosts: [
          {
            propertyName: "DIVISION",
            currency: "LIMITED_DIVISION_CRAFT_CLUE",
            amountInShards: 500,
            amountInCurrency: 10,
          },
          {
            propertyName: "FIFTY_FIFTY",
            currency: "LIMITED_FIFTY_FIFTY_CRAFT_CLUE",
            amountInShards: 1000,
            amountInCurrency: 5,
          },
          {
            propertyName: "AGE_RANGE",
            currency: "LIMITED_AGE_RANGE_CRAFT_CLUE",
            amountInShards: 400,
            amountInCurrency: 8,
          },
          {
            propertyName: "CONFERENCE",
            currency: "LIMITED_CONFERENCE_CRAFT_CLUE",
            amountInShards: 350,
            amountInCurrency: 6,
          },
        ],
      },
      "InGameCurrencyBalance:div": {
        __typename: "InGameCurrencyBalance",
        sport: "NBA",
        currency: "LIMITED_DIVISION_CRAFT_CLUE",
        amount: 20,
        cap: 50,
      },
      "InGameCurrencyBalance:age": {
        __typename: "InGameCurrencyBalance",
        sport: "NBA",
        currency: "LIMITED_AGE_RANGE_CRAFT_CLUE",
        amount: 15,
        cap: 50,
      },
      "InGameCurrencyBalance:rare-nat": {
        __typename: "InGameCurrencyBalance",
        sport: "NBA",
        currency: "RARE_NATIONALITY_CRAFT_CLUE",
        amount: 4,
        cap: 30,
      },
      "CardShardsChest:limited": {
        __typename: "CardShardsChest",
        sport: "NBA",
        rarity: "limited",
        cardShardsCount: 1211,
        thresholds: [{ name: "Standard" }, { name: "Full Roster" }],
      },
      "CardShardsChest:rare": {
        __typename: "CardShardsChest",
        sport: "NBA",
        rarity: "rare",
        cardShardsCount: 840,
      },
      "CardShardsChest:common-divination": {
        __typename: "CardShardsChest",
        sport: "NBA",
        rarity: "common",
        cardShardsCount: 650,
        cardSet: { __ref: "CardSet:divination" },
      },
      "CardSet:divination": {
        __typename: "CardSet",
        slug: "divination",
        name: "Divination",
        endDate: new Date(nowMs + 5 * 86_400_000).toISOString(),
      },
      "CardShardThresholdsPromotionalEvent:wntr-shuffle-nba": {
        __typename: "CardShardThresholdsPromotionalEvent",
        slug: "wntr-shuffle-nba",
        title: "WNTR SHUFFLE",
        description: "Limited time holiday reshuffle across all pro draws!",
        startDate: new Date(nowMs + 2 * 86_400_000).toISOString(),
        endDate: new Date(nowMs + 18 * 86_400_000).toISOString(),
      },
      "CardShardThresholdsPromotionalEvent:rare-boost-nba": {
        __typename: "CardShardThresholdsPromotionalEvent",
        slug: "rare-boost-nba",
        eligibilityRules: [{ rarity: "rare" }],
        endDate: new Date(nowMs + 3 * 86_400_000).toISOString(),
      },
    };

    vi.stubGlobal("window", {
      __APOLLO_CLIENT__: { cache: { extract: () => apolloCache } },
    });
    vi.stubGlobal("location", {
      href: "https://sorare.com/nba/essence/limited",
      pathname: "/nba/essence/limited",
    });

    const snap = readLiveCraftStateFromPage();
    expect("error" in snap).toBe(false);
    if ("error" in snap) return;

    // 1. Live revealCosts fields (propertyName, amountInShards, amountInCurrency)
    expect(snap.activePull?.revealCosts.DIVISION).toEqual({ essenceCost: 500, clueCost: 10 });
    expect(snap.activePull?.revealCosts.FIFTY_FIFTY).toEqual({ essenceCost: 1000, clueCost: 5 });
    expect(snap.activePull?.refundAmountInShards).toBe(200);

    // 2. Live CardShardsChest.cardShardsCount + per-rarity chestsByRarity (including Common Set)
    expect(snap.essenceBalance).toBe(1211);
    expect(snap.chestsByRarity?.limited?.balance).toBe(1211);
    expect(snap.chestsByRarity?.limited?.thresholdCount).toBe(2);
    expect(snap.chestsByRarity?.limited?.drawNames).toEqual(["Standard", "Full Roster"]);
    expect(snap.chestsByRarity?.rare?.balance).toBe(840);
    expect(snap.chestsByRarity?.common?.balance).toBe(650);
    expect(snap.chestsByRarity?.common?.cardSetName).toBe("Divination");
    expect(snap.chestsByRarity?.common?.cardSetEndDate).toBeTruthy();

    // 3. Multi-event auto-detection (no hardcoded "Snowglobe Shuffle", marketing "Limited time" doesn't falsely restrict rarity)
    expect(snap.promoEvents).toHaveLength(2);
    const wntr = snap.promoEvents?.find((e) => e.slug === "wntr-shuffle-nba");
    expect(wntr?.name).toBe("WNTR SHUFFLE");
    expect(wntr?.rarities).toBe("all");
    expect(wntr?.startDate).toBeTruthy();

    const rareBoost = snap.promoEvents?.find((e) => e.slug === "rare-boost-nba");
    expect(rareBoost?.name).toBe("Rare Boost NBA");
    expect(rareBoost?.rarities).toEqual(["rare"]);
    // Primary promoEvent for limited prefers wntr-shuffle-nba ("all") over rare-only event
    expect(snap.promoEvent?.slug).toBe("wntr-shuffle-nba");

    // 4. Unknown / future clues captured & merged cleanly into extraClues
    expect(snap.extraClues).toHaveLength(3);
    const ageClue = snap.extraClues?.find((c) => c.key === "AGE_RANGE");
    expect(ageClue).toEqual({
      key: "AGE_RANGE",
      label: "Age Range",
      currencyKey: "LIMITED_AGE_RANGE_CRAFT_CLUE",
      rarity: "limited",
      amount: 15,
      cap: 50,
      clueCost: 8,
      essenceCost: 400,
    });
    const confClue = snap.extraClues?.find((c) => c.key === "CONFERENCE");
    expect(confClue?.label).toBe("Conference");
    expect(confClue?.amount).toBeNull();
    expect(confClue?.essenceCost).toBe(350);
    expect(confClue?.clueCost).toBe(6);

    const rareNat = snap.extraClues?.find((c) => c.key === "NATIONALITY");
    expect(rareNat?.rarity).toBe("rare");
    expect(rareNat?.amount).toBe(4);
  });

  it("extracts pulledCards/card aliases, top-level pickedCard refs, and snowglobeUsed/canReshuffle flags", () => {
    const apolloCache = {
      "CurrentUser:me": {
        slug: "pjampjam",
        cardPull: { __ref: "CardPull:sg" },
      },
      "CardPull:sg": {
        __typename: "CardPull",
        id: "pull-sg-alias",
        sport: "NBA",
        rarity: "LIMITED",
        canReshuffle: true,
        pickedCard: { __ref: "CardPullSlot:slot1" },
        pulledCards: [
          { __ref: "CardPullSlot:slot0" },
          { __ref: "CardPullSlot:slot1" },
        ],
      },
      "CardPullSlot:slot0": {
        id: "slot0",
        status: "REVEALED",
        card: { __ref: "NBACard:c0" },
      },
      "CardPullSlot:slot1": {
        id: "slot1",
        status: "PICKED",
        card: { __ref: "NBACard:c1" },
      },
      "NBACard:c0": {
        slug: "mikal-bridges-1",
        anyPlayer: { slug: "mikal-bridges", displayName: "Mikal Bridges" },
      },
      "NBACard:c1": {
        slug: "donovan-mitchell-1",
        anyPlayer: { slug: "donovan-mitchell", displayName: "Donovan Mitchell" },
      },
    };

    vi.stubGlobal("window", {
      __APOLLO_CLIENT__: { cache: { extract: () => apolloCache } },
    });
    vi.stubGlobal("location", {
      href: "https://sorare.com/nba/essence/limited",
      pathname: "/nba/essence/limited",
    });

    const snap = readLiveCraftStateFromPage();
    expect("error" in snap).toBe(false);
    if ("error" in snap) return;

    expect(snap.activePull?.canReshuffle).toBe(true);
    expect(snap.activePull?.reshuffled).toBe(false);
    expect(snap.activePull?.cards).toHaveLength(2);
    expect(snap.activePull?.cards[0].picked).toBe(false);
    expect(snap.activePull?.cards[0].revealedCard?.playerName).toBe("Mikal Bridges");
    expect(snap.activePull?.cards[1].picked).toBe(true);
    expect(snap.activePull?.cards[1].revealedCard?.playerName).toBe("Donovan Mitchell");
  });
});
