import { afterEach, describe, expect, it, vi } from "vitest";
import { readAccountStateFromPage } from "./accountStateScanner";

describe("readAccountStateFromPage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("extracts Essence, Set Gems, XP Reserve, Market Credits, active Cooldowns, and Advent status from Apollo", () => {
    vi.useFakeTimers();
    const nowMs = Date.UTC(2026, 11, 5, 14, 0, 0); // Dec 5, 2026
    vi.setSystemTime(nowMs);

    const apolloCache = {
      "CurrentUser:me": {
        slug: "pjampjam",
        'inGameCurrencyBalances({"inGameCurrencies":["COMMON_GEM"],"sport":"NBA"})': [{ amount: 640 }],
        'inGameCurrencyBalances({"inGameCurrencies":["SKIN_SHARD"],"sport":"NBA"})': [{ amount: 16 }],
        'inGameCurrencyBalances({"sport":"NBA"})': [
          { amount: 738, currency: "LIMITED_XP" },
          { amount: 0, currency: "UNIQUE_XP" },
          { amount: 387, currency: "COMMON_XP" },
        ],
        'calendarTasksTrack({"sport":"NBA"})': { __ref: "TasksTrack:set" },
        'calendarTasksTrack({"gameMode":"PRO","sport":"NBA"})': { __ref: "TasksTrack:pro" },
        'calendarTasksTrack({"sport":"FOOTBALL"})': { __ref: "TasksTrack:pro" },
        xpReserve: 4500,
        limitedEssenceBalance: 920,
        commonEssenceBalance: 1850,
        marketFeeCredits: [
          {
            id: "credit-50",
            title: "50% NBA Promo Credit",
            amount: { eurCents: 1500 },
            discountPercentage: 50,
            expiresAt: new Date(nowMs + 7 * 86_400_000).toISOString(),
          },
          {
            id: "credit-used",
            title: "Already Used",
            amount: { eurCents: 500 },
            consumed: true,
          },
        ],
      },
      "XpReserveBalance:rare": {
        __typename: "XpReserveBalance",
        sport: "NBA",
        rarity: "rare",
        amount: 2100,
      },
      "NbaCard:active-cd": {
        __typename: "NbaCard",
        slug: "nikola-jokic-2026-limited-1",
        nextXpBoostAt: new Date(nowMs + 5 * 3600_000).toISOString(),
      },
      "NbaCard:expired-cd": {
        __typename: "NbaCard",
        slug: "luka-doncic-2026-limited-2",
        nextXpBoostAt: new Date(nowMs - 3600_000).toISOString(),
      },
      "TasksTrack:set": {
        __typename: "TasksTrack",
        id: "set-track",
        steps: [{ __ref: "Task:s1" }, { __ref: "Task:s2" }, { __ref: "Task:s3" }],
      },
      "Task:s1": { __typename: "Task", aasmState: "CLAIMED", claimableAt: null },
      "Task:s2": { __typename: "Task", aasmState: "CLAIMED", claimableAt: null },
      "Task:s3": { __typename: "Task", aasmState: "ASSIGNED", claimableAt: "2026-12-05T22:00:00Z" },
      "TasksTrack:pro": { __typename: "TasksTrack", id: "pro-track", steps: [{ __ref: "Task:p1" }] },
      "Task:p1": { __typename: "Task", aasmState: "READY", claimableAt: "2026-12-04T22:00:00Z" },
    };

    vi.stubGlobal("window", {
      __APOLLO_CLIENT__: {
        cache: {
          extract: () => apolloCache,
        },
      },
    });
    vi.stubGlobal("location", { pathname: "/nba/series/play" });

    const snap = readAccountStateFromPage();
    expect("error" in snap).toBe(false);
    if ("error" in snap) return;

    expect(snap.userSlug).toBe("pjampjam");
    expect(snap.gemsAmount).toBe(640);
    expect(snap.energyAmount).toBe(4500);
    expect(snap.essenceByRarity.limited).toBe(920);
    expect(snap.essenceByRarity.common).toBe(1850);
    expect(snap.xpReserveByRarity.rare).toBe(2100);
    expect(snap.marketCredits).toHaveLength(1);
    expect(snap.marketCredits[0]).toMatchObject({
      id: "credit-50",
      amountCents: 1500,
      currency: "EUR",
      discountPct: 50,
      eligibleMarket: "primary",
      lockDays: 14,
    });
    expect(snap.cooldowns).toHaveLength(1);
    expect(snap.cooldowns[0].cardSlug).toBe("nikola-jokic-2026-limited-1");
    expect(snap.cooldowns[0].cooldownLabel).toBe("5h");
    expect(snap.xpReserveByRarity).toMatchObject({ limited: 738, unique: 0 });
    expect(snap.advent).toEqual({
      set: {
        id: "set-track",
        total: 3,
        nextDoor: 3,
        nextOpenAtMs: Date.parse("2026-12-05T22:00:00Z"),
        seenAtMs: nowMs,
      },
      pro: { id: "pro-track", total: 1, nextDoor: 1, nextOpenAtMs: null, seenAtMs: nowMs },
    });
  });

  it("returns an explicit error when Apollo client is not initialized yet", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("location", { pathname: "/nba/play" });
    const res = readAccountStateFromPage();
    expect("error" in res).toBe(true);
  });

  it("extracts exact CardShardsChest counts across all 5 rarities and owned card slugs", () => {
    vi.useFakeTimers();
    const nowMs = Date.UTC(2026, 11, 13, 18, 0, 0);
    vi.setSystemTime(nowMs);

    const apolloCache = {
      "CurrentUser:me": {
        slug: "pjampjam",
        nbaCardsCount: 53,
        limitedEssenceBalance: 1100, // stale rounded fallback must yield to exact chest
      },
      "CardShardsChest:lim": { __typename: "CardShardsChest", sport: "NBA", rarity: "LIMITED", cardShardsCount: 1147 },
      "CardShardsChest:rare": { __typename: "CardShardsChest", sport: "NBA", rarity: "RARE", cardShardsCount: 420 },
      "CardShardsChest:sr": { __typename: "CardShardsChest", sport: "NBA", rarity: "SUPER_RARE", cardShardsCount: 85 },
      "CardShardsChest:uniq": { __typename: "CardShardsChest", sport: "NBA", rarity: "UNIQUE", cardShardsCount: 10 },
      "CardShardsChest:set": {
        __typename: "CardShardsChest",
        sport: "NBA",
        cardShardsCount: 350,
        cardSet: { slug: "wntr-set", endDate: new Date(nowMs + 7 * 86_400_000).toISOString() },
      },
      "NBACard:c1": {
        __typename: "NBACard",
        slug: "miles-bridges-2026-limited-42",
        user: { __ref: "CurrentUser:me" },
      },
    };

    vi.stubGlobal("window", {
      __APOLLO_CLIENT__: { cache: { extract: () => apolloCache } },
    });
    vi.stubGlobal("location", { pathname: "/nba/play" });

    const snap = readAccountStateFromPage();
    expect("error" in snap).toBe(false);
    if ("error" in snap) return;

    expect(snap.essenceByRarity).toEqual({
      limited: 1147,
      rare: 420,
      super_rare: 85,
      unique: 10,
      common: 350,
    });
    expect(snap.ownedCardSlugs).toContain("miles-bridges-2026-limited-42");
    expect(snap.ownedCardCount).toBe(53);
  });

  it("extracts NBA Energy/XP from nested CurrentUser refs and ArenaEnergy/XpWallet cache entities while skipping non-NBA sports", () => {
    const apolloCache = {
      "CurrentUser:me": {
        slug: "pjampjam",
        nbaEnergy: { __ref: "EnergyBalance:nba" },
        nbaUser: { __ref: "SportUser:nba" },
      },
      "EnergyBalance:nba": {
        __typename: "EnergyBalance",
        sport: "NBA",
        balance: 125,
      },
      "SportUser:nba": {
        __typename: "SportUser",
        sport: "NBA",
        availableXp: 125,
      },
      "XpWallet:rare": {
        __typename: "XpWallet",
        sport: "NBA",
        rarity: "RARE",
        available: 340,
      },
      "EnergyBalance:football": {
        __typename: "EnergyBalance",
        sport: "FOOTBALL",
        balance: 9999,
      },
    };

    vi.stubGlobal("window", {
      __APOLLO_CLIENT__: { cache: { extract: () => apolloCache } },
    });
    vi.stubGlobal("location", { pathname: "/nba/play" });

    const snap = readAccountStateFromPage();
    expect("error" in snap).toBe(false);
    if ("error" in snap) return;

    expect(snap.energyAmount).toBe(125);
    expect(snap.xpReserveByRarity.rare).toBe(340);
  });

  it("reads the card counts of the signed-in user, NBA only", () => {
    const cache = {
      "CurrentUser:me": {
        slug: "me",
        'cardCounts({"sport":"NBA"})': { total: 1345, common: 1300 },
        'cardCounts({"sport":"FOOTBALL"})': { total: 7, common: 1 },
      },
    };
    vi.stubGlobal("window", { __APOLLO_CLIENT__: { cache: { extract: () => cache } } });
    vi.stubGlobal("location", { pathname: "/nba/play" });
    expect(readAccountStateFromPage()).toMatchObject({ ownedCardCount: 1345, ownedCommonCount: 1300 });
  });
});
