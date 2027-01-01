import { describe, expect, it } from "vitest";
import type { GalleryCard } from "../shared/types";
import {
  buildDuplicateAdvice,
  buildLiveTierScrapMap,
  buildScrapHelperPlan,
  deriveSetSlugFromEdition,
  editionLabel,
  editionRank,
  summarizeInjuredHolds,
  estimateScrapEssence,
} from "./duplicateAdvisorMath";

function makeCommonCard(slug: string, extra: Partial<GalleryCard> = {}): GalleryCard {
  return {
    slug,
    playerSlug: "test-player",
    playerName: "Test Player",
    teamSlug: "boston-celtics",
    teamName: "Boston Celtics",
    rarity: "common",
    seasonYear: 2026,
    grade: 0,
    l10: 25,
    l5: 25,
    sorareClassicProjected: 25,
    sorareDailyProjected: null,
    starCost: 2.5,
    powerMultiplier: 1,
    inSeasonEligible: true,
    sealed: false,
    openedLineupIds: [],
    lowestAskCents: null,
    cardEditionName: "divination_standard_base",
    positions: ["basketball_guard"],
    ...extra,
  };
}

describe("M4 duplicateAdvisorMath (edition-aware caps, essence preview & scrap plan)", () => {
  it("ranks Legendary > Full Art / +20% Special > Four Suits > Holo > Shiny > Standard and derives Set slug", () => {
    expect(editionRank(makeCommonCard("a", { cardEditionName: "divination_legendary_base" }))).toBe(6);
    expect(editionLabel(makeCommonCard("a", { cardEditionName: "divination_legendary_base" }))).toBe("Legendary");
    expect(editionRank(makeCommonCard("f", { cardEditionName: "FULL_ART", powerMultiplier: 1.2 }))).toBe(5);
    expect(editionLabel(makeCommonCard("f", { cardEditionName: "FULL_ART", powerMultiplier: 1.2 }))).toBe("Full Art");
    expect(editionRank(makeCommonCard("w", { cardEditionName: null, powerMultiplier: 1.2 }))).toBe(5);
    expect(editionRank(makeCommonCard("s", { cardEditionName: "divination_shiny_four_suits", powerMultiplier: 1.15 }))).toBe(4);
    expect(editionRank(makeCommonCard("b", { cardEditionName: "divination_holo_base" }))).toBe(3);
    expect(editionRank(makeCommonCard("c", { cardEditionName: "divination_shiny_base" }))).toBe(2);
    expect(editionRank(makeCommonCard("d", { cardEditionName: "divination_standard_base" }))).toBe(1);
    expect(deriveSetSlugFromEdition("divination_standard_base")).toBe("divination");
    expect(deriveSetSlugFromEdition("ignition_shiny_base")).toBe("ignition");
    expect(deriveSetSlugFromEdition("rookie")).toBeNull();
  });

  it("never scraps Holo or Legendary copies even when scrapExcessShinyCap is enabled", () => {
    const cards = [
      makeCommonCard("leg-1", { cardEditionName: "divination_legendary_base" }),
      makeCommonCard("holo-1", { cardEditionName: "divination_holo_base" }),
      makeCommonCard("holo-2", { cardEditionName: "divination_holo_base" }),
      makeCommonCard("shiny-1", { cardEditionName: "divination_shiny_base" }),
      makeCommonCard("shiny-2", { cardEditionName: "divination_shiny_base" }),
      makeCommonCard("shiny-3", { cardEditionName: "divination_shiny_base" }),
      makeCommonCard("std-1"),
      makeCommonCard("std-2"),
      makeCommonCard("std-3"),
    ];
    const groups = buildDuplicateAdvice(cards, {
      keepPerPlayer: 2,
      scrapExcessShinyCap: 2,
    });
    const bySlug = new Map(groups[0].cards.map((a) => [a.card.slug, a.action]));
    expect(bySlug.get("leg-1")).toBe("keep");
    expect(bySlug.get("holo-1")).toBe("keep");
    expect(bySlug.get("holo-2")).toBe("keep");
    expect(bySlug.get("shiny-1")).toBe("keep");
    expect(bySlug.get("shiny-2")).toBe("keep");
    expect(bySlug.get("shiny-3")).toBe("scrap");
    expect(bySlug.get("std-1")).toBe("keep");
    expect(bySlug.get("std-2")).toBe("keep");
    expect(bySlug.get("std-3")).toBe("scrap");
  });

  it("applies smartStarterKeep (2 for strong starters, 1 for bench) and countSpecialEditionsTowardKeep", () => {
    const bench = [
      makeCommonCard("b1", { playerSlug: "bench-guy", playerName: "Bench Guy", starCost: 1.5, l10: 14 }),
      makeCommonCard("b2", { playerSlug: "bench-guy", playerName: "Bench Guy", starCost: 1.5, l10: 14 }),
    ];
    const starter = [
      makeCommonCard("s1", { playerSlug: "star-guy", playerName: "Star Guy", starCost: 3.5, l10: 34 }),
      makeCommonCard("s2", { playerSlug: "star-guy", playerName: "Star Guy", starCost: 3.5, l10: 34 }),
      makeCommonCard("s3", { playerSlug: "star-guy", playerName: "Star Guy", starCost: 3.5, l10: 34 }),
    ];
    const groups = buildDuplicateAdvice([...bench, ...starter], {
      keepPerPlayer: 2,
      smartStarterKeep: true,
    });
    const benchGroup = groups.find((g) => g.playerSlug === "bench-guy")!;
    const starGroup = groups.find((g) => g.playerSlug === "star-guy")!;
    expect(benchGroup.cards.map((c) => c.action)).toEqual(["keep", "scrap"]);
    expect(starGroup.cards.map((c) => c.action)).toEqual(["keep", "keep", "scrap"]);

    const withSpecialCount = buildDuplicateAdvice(
      [
        makeCommonCard("sh1", { cardEditionName: "divination_shiny_base" }),
        makeCommonCard("st1"),
        makeCommonCard("st2"),
      ],
      { keepPerPlayer: 2, countSpecialEditionsTowardKeep: true },
    );
    expect(withSpecialCount[0].cards.map((c) => c.action)).toEqual(["keep", "keep", "scrap"]);
  });

  it("prefers exact cached scrap Essence and falls back to calibrated Sorare Set tier estimates cleanly", () => {
    const c = makeCommonCard("card-exact", { starCost: 2 });
    const est = estimateScrapEssence(c);
    expect(est).toEqual({ essence: 20, isEstimated: true });

    const exact = estimateScrapEssence(c, { "card-exact": 62 });
    expect(exact).toEqual({ essence: 62, isEstimated: false });

    const groups = buildDuplicateAdvice(
      [
        makeCommonCard("c1", { starCost: 2 }),
        makeCommonCard("c2", { starCost: 2 }),
        makeCommonCard("card-exact", { starCost: 2 }),
      ],
      { keepPerPlayer: 2, exactScrapBySlug: { "card-exact": 62 } },
    );
    expect(groups[0].scrapEssenceTotal).toBe(62);
    expect(groups[0].scrapEssenceHasEstimates).toBe(false);

    const plan = buildScrapHelperPlan(groups);
    expect(plan.totalCards).toBe(1);
    expect(plan.totalEssence).toBe(62);
    expect(plan.hasEstimates).toBe(false);
    expect(plan.primarySetSlug).toBe("divination");
    expect(plan.targets[0].allowExcessShiny).toBe(false);
  });

  it("matches live Sorare Set NBA gameplayTier x edition scrap values and self-calibrates peer tiers", () => {
    // Verified live against pjampjam's Sorare NBA Divination Set Common gallery:
    expect(estimateScrapEssence(makeCommonCard("dnp", { gameplayTier: "DNP" })).essence).toBe(5);
    expect(estimateScrapEssence(makeCommonCard("roster", { gameplayTier: "ROSTER" })).essence).toBe(20);
    expect(estimateScrapEssence(makeCommonCard("rp", { gameplayTier: "ROSTER_PLUS" })).essence).toBe(65);
    expect(estimateScrapEssence(makeCommonCard("imp", { gameplayTier: "IMPACT" })).essence).toBe(200);
    expect(
      estimateScrapEssence(
        makeCommonCard("imp-s", { gameplayTier: "IMPACT", cardEditionName: "divination_shiny_base" }),
      ).essence,
    ).toBe(250);
    expect(
      estimateScrapEssence(
        makeCommonCard("imp-h", { gameplayTier: "IMPACT", cardEditionName: "divination_holo_base" }),
      ).essence,
    ).toBe(300);
    expect(estimateScrapEssence(makeCommonCard("imp-p", { gameplayTier: "IMPACT_PLUS" })).essence).toBe(630);
    expect(
      estimateScrapEssence(
        makeCommonCard("imp-p-s", { gameplayTier: "IMPACT_PLUS", cardEditionName: "divination_shiny_base" }),
      ).essence,
    ).toBe(790);
    expect(estimateScrapEssence(makeCommonCard("star", { gameplayTier: "STAR" })).essence).toBe(2000);
    expect(estimateScrapEssence(makeCommonCard("starp", { gameplayTier: "STAR_PLUS" })).essence).toBe(4500);
    expect(estimateScrapEssence(makeCommonCard("goat", { gameplayTier: "GOAT" })).essence).toBe(10000);

    // Live self-calibration: scanning 1 ROSTER_PLUS card (60E) updates peer un-scanned ROSTER_PLUS cards to exact 60E
    const p1 = makeCommonCard("rp-1", { gameplayTier: "ROSTER_PLUS" });
    const p2 = makeCommonCard("rp-2", { gameplayTier: "ROSTER_PLUS" });
    const p3 = makeCommonCard("rp-3", { gameplayTier: "ROSTER_PLUS" });
    const liveMap = buildLiveTierScrapMap([p1, p2, p3], { "rp-1": 60 });
    expect(estimateScrapEssence(p3, { "rp-1": 60 }, liveMap)).toEqual({
      essence: 60,
      isEstimated: false,
    });
  });

  it("uses DNP 5E (not 4500E) for injured DNP stars and flags <= 20E scrap trap hold warnings", () => {
    const groups = buildDuplicateAdvice(
      [
        makeCommonCard("p1", { gameplayTier: "DNP", starCost: 4.5, l10: 47 }),
        makeCommonCard("p2", { gameplayTier: "DNP", starCost: 4.5, l10: 47 }),
        makeCommonCard("p3", { gameplayTier: "DNP", starCost: 4.5, l10: 47 }),
      ],
      {
        keepPerPlayer: 2,
        injuriesByName: {
          "test player": {
            playerName: "Test Player",
            normalizedName: "test player",
            status: "OUT",
            rawStatus: "Out",
            comment: "Groin",
            teamName: "Orlando Magic",
          },
        },
      },
    );
    expect(groups[0].cards[2].scrapEssence).toBe(5);
    expect(groups[0].cards[2].action).toBe("hold");
    expect(groups[0].cards[2].reason).toMatch(/<= 20E scrap trap/i);
  });

  it("holds injured low-value (<= 20E) cards with explicit trap note and never includes them in scrap plan", () => {
    const groups = buildDuplicateAdvice(
      [
        makeCommonCard("i1", { starCost: 1, l10: 10 }),
        makeCommonCard("i2", { starCost: 1, l10: 10 }),
        makeCommonCard("i3", { starCost: 1, l10: 10 }),
      ],
      {
        keepPerPlayer: 2,
        injuriesByName: {
          "test player": {
            playerName: "Test Player",
            normalizedName: "test player",
            status: "OUT",
            rawStatus: "Out",
            comment: "Knee",
            teamName: "Boston Celtics",
          },
        },
      },
    );
    expect(groups[0].cards[2].action).toBe("hold");
    expect(groups[0].cards[2].reason).toMatch(/<= 20E scrap trap/i);
    expect(buildScrapHelperPlan(groups).totalCards).toBe(0);
  });

  it("supports keep_one_best and keep_boosted_only Set keep strategies while preserving at least 1 copy per player", () => {
    const threeMixed: GalleryCard[] = [
      makeCommonCard("p1-shiny", {
        playerSlug: "player-one",
        playerName: "Player One",
        rarity: "common",
        powerMultiplier: 1.05,
        starCost: 2.0,
        l10: 18,
      }),
      makeCommonCard("p1-std-a", {
        playerSlug: "player-one",
        playerName: "Player One",
        rarity: "common",
        powerMultiplier: 1.0,
        starCost: 2.0,
        l10: 18,
      }),
      makeCommonCard("p1-std-b", {
        playerSlug: "player-one",
        playerName: "Player One",
        rarity: "common",
        powerMultiplier: 1.0,
        starCost: 2.0,
        l10: 18,
      }),
      // Second player ONLY owns Standard unboosted copies: must STILL keep 1 copy to avoid losing the player
      makeCommonCard("p2-std-a", {
        playerSlug: "player-two",
        playerName: "Player Two",
        rarity: "common",
        powerMultiplier: 1.0,
        starCost: 2.0,
        l10: 18,
      }),
      makeCommonCard("p2-std-b", {
        playerSlug: "player-two",
        playerName: "Player Two",
        rarity: "common",
        powerMultiplier: 1.0,
        starCost: 2.0,
        l10: 18,
      }),
    ];

    const keepOne = buildDuplicateAdvice(threeMixed, {
      keepStrategy: "keep_one_best",
    });
    const p1KeepOne = keepOne.find((g) => g.playerSlug === "player-one")!;
    expect(p1KeepOne.cards.filter((c) => c.action === "keep").map((c) => c.card.slug)).toEqual([
      "p1-shiny",
    ]);
    expect(p1KeepOne.cards.filter((c) => c.action === "scrap")).toHaveLength(2);

    const boostedOnly = buildDuplicateAdvice(threeMixed, {
      keepStrategy: "keep_boosted_only",
    });
    const p1Boosted = boostedOnly.find((g) => g.playerSlug === "player-one")!;
    expect(p1Boosted.cards.filter((c) => c.action === "keep").map((c) => c.card.slug)).toEqual([
      "p1-shiny",
    ]);
    expect(p1Boosted.cards.filter((c) => c.action === "scrap")).toHaveLength(2);

    const p2Boosted = boostedOnly.find((g) => g.playerSlug === "player-two")!;
    expect(p2Boosted.cards.filter((c) => c.action === "keep")).toHaveLength(1);
    expect(p2Boosted.cards.filter((c) => c.action === "scrap")).toHaveLength(1);
  });

  it("protects injured DNP-tier superstars (e.g. Paolo Banchero at 1★ / 5E) from scrapping across ALL keep strategies unless explicitly opted out", () => {
    const bancheroCards: GalleryCard[] = [
      makeCommonCard("paolo-shiny", {
        playerSlug: "paolo-banchero",
        playerName: "Paolo Banchero",
        gameplayTier: "DNP",
        starCost: 1,
        starSource: "live",
        l10: 44.5,
        l5: 44.5,
        cardEditionName: "divination_shiny_base",
        powerMultiplier: 1.05,
      }),
      makeCommonCard("paolo-std-1", {
        playerSlug: "paolo-banchero",
        playerName: "Paolo Banchero",
        gameplayTier: "DNP",
        starCost: 1,
        starSource: "live",
        l10: 44.5,
        l5: 44.5,
        cardEditionName: "divination_standard_base",
        powerMultiplier: 1.0,
      }),
      makeCommonCard("paolo-std-2", {
        playerSlug: "paolo-banchero",
        playerName: "Paolo Banchero",
        gameplayTier: "DNP",
        starCost: 1,
        starSource: "live",
        l10: 44.5,
        l5: 44.5,
        cardEditionName: "divination_standard_base",
        powerMultiplier: 1.0,
      }),
      makeCommonCard("paolo-std-3", {
        playerSlug: "paolo-banchero",
        playerName: "Paolo Banchero",
        gameplayTier: "DNP",
        starCost: 1,
        starSource: "live",
        l10: 44.5,
        l5: 44.5,
        cardEditionName: "divination_standard_base",
        powerMultiplier: 1.0,
      }),
    ];

    for (const keepStrategy of ["smart_default", "keep_one_best", "keep_boosted_only"] as const) {
      // Even with empty injuriesByName, live DNP + L10=44.5 detects the temporary tier drop
      const groups = buildDuplicateAdvice(bancheroCards, { keepStrategy });
      expect(groups).toHaveLength(1);
      expect(groups[0].depressedTier).toMatchObject({
        liveStars: 1,
        healthyStars: 4,
        liveEssence: 5,
        healthyEssence: 2000,
      });
      expect(groups[0].extras).toBe(0);
      expect(groups[0].held).toBeGreaterThanOrEqual(1);
      expect(groups[0].cards.every((c) => c.action === "keep" || c.action === "hold")).toBe(true);
      expect(buildScrapHelperPlan(groups).totalCards).toBe(0);
    }

    const optedOut = buildDuplicateAdvice(bancheroCards, {
      keepStrategy: "keep_one_best",
      protectInjuredAndDepressed: false,
    });
    expect(optedOut[0].extras).toBe(3);
    expect(buildScrapHelperPlan(optedOut).totalCards).toBe(3);
  });

  it("prioritizes +20% Prophecy / Holo Eclipse over +10% Holo and holds high-tier specials against scrap", () => {
    const cards = [
      makeCommonCard("franz-holo-10", {
        playerSlug: "franz-wagner",
        playerName: "Franz Wagner",
        cardEditionName: "divination_holo_base",
        powerMultiplier: 1.1,
      }),
      makeCommonCard("franz-prophecy-20", {
        playerSlug: "franz-wagner",
        playerName: "Franz Wagner",
        cardEditionName: null,
        powerMultiplier: 1.2,
      }),
      makeCommonCard("franz-std", {
        playerSlug: "franz-wagner",
        playerName: "Franz Wagner",
        cardEditionName: "divination_standard_base",
        powerMultiplier: 1.0,
      }),
    ];

    for (const keepStrategy of ["smart_default", "keep_one_best", "keep_boosted_only"] as const) {
      const groups = buildDuplicateAdvice(cards, {
        keepStrategy,
        exactScrapBySlug: { "franz-prophecy-20": 8900, "franz-holo-10": 630, "franz-std": 420 },
      });
      expect(groups).toHaveLength(1);
      // Sorted highest boost first: +20% Prophecy -> +10% Holo -> +0% Standard
      expect(groups[0].cards[0].card.slug).toBe("franz-prophecy-20");
      expect(groups[0].cards[0].action).not.toBe("scrap");
      const plan = buildScrapHelperPlan(groups);
      expect(plan.targets.some((t) => t.cardSlugs.includes("franz-prophecy-20"))).toBe(false);
    }
  });

  it("protects live divination_shiny_variant_1 (Four Suits +15%) and divination_holo_variant_2 (Action Shot +20%) while allowing 2000E Standard 4★ extras to scrap", () => {
    const diabateCards = [
      makeCommonCard("diabate-holo-base", {
        playerSlug: "moussa-diabate",
        playerName: "Moussa Diabate",
        cardEditionName: "divination_holo_base",
        skinEdition: { skin: "HOLO", skinName: "Holo", variant: "BASE", variantName: null, bonus: 1.1 },
        powerMultiplier: 1.1,
        pictureUrl: "https://assets.sorare.com/cardsamplepicture/aaaa1111-1111-4111-8111-111111111111/picture/tinified.png",
      }),
      makeCommonCard("diabate-four-suits-15", {
        playerSlug: "moussa-diabate",
        playerName: "Moussa Diabate",
        cardEditionName: "divination_shiny_variant_1",
        skinEdition: { skin: "SHINY", skinName: "Shiny", variant: "VARIANT_1", variantName: "Four Suits", bonus: 1.15 },
        powerMultiplier: 1.15,
        pictureUrl: "https://assets.sorare.com/cardsamplepicture/bbbb2222-2222-4222-8222-222222222222/picture/tinified.png",
      }),
      makeCommonCard("diabate-std-1", {
        playerSlug: "moussa-diabate",
        playerName: "Moussa Diabate",
        cardEditionName: "divination_standard_base",
        skinEdition: { skin: "STANDARD", skinName: "Standard", variant: "BASE", variantName: null, bonus: 1 },
        powerMultiplier: 1,
        pictureUrl: "https://assets.sorare.com/cardsamplepicture/cccc3333-3333-4333-8333-333333333333/picture/tinified.png",
      }),
    ];
    expect(editionRank(diabateCards[1])).toBe(4);
    expect(editionLabel(diabateCards[1])).toBe("Four Suits");

    // Even under keep_one_best, keep_boosted_only, or tight scrapExcessShinyCap, +15% Four Suits (rank 4) MUST be kept!
    for (const opts of [
      { keepStrategy: "keep_one_best" as const },
      { keepStrategy: "keep_boosted_only" as const },
      {
        keepStrategy: "smart_default" as const,
        keepPerPlayer: 1,
        countSpecialEditionsTowardKeep: true,
        scrapExcessShinyCap: 1,
      },
    ]) {
      const groups = buildDuplicateAdvice(diabateCards, opts);
      const bySlug = new Map(groups[0].cards.map((a) => [a.card.slug, a.action]));
      expect(bySlug.get("diabate-four-suits-15")).toBe("keep");
      expect(bySlug.get("diabate-holo-base")).toBe("keep");
      expect(bySlug.get("diabate-std-1")).toBe("scrap");
      const plan = buildScrapHelperPlan(groups);
      expect(plan.targets[0]?.cardSlugs).toEqual(["diabate-std-1"]);
      expect(plan.targets[0]?.pictureUuids).toEqual(["cccc3333-3333-4333-8333-333333333333"]);
    }

    // Franz Wagner live divination_holo_variant_2 -> rank 5, "Action Shot"
    const wagnerVar2 = makeCommonCard("wagner-action-20", {
      cardEditionName: "divination_holo_variant_2",
      skinEdition: { skin: "HOLO", skinName: "Holo", variant: "VARIANT_2", variantName: "Action Shot", bonus: 1.2 },
      powerMultiplier: 1.2,
    });
    expect(editionRank(wagnerVar2)).toBe(5);
    expect(editionLabel(wagnerVar2)).toBe("Action Shot");

    // Plain Standard 4★ duplicates with exactScrap >= 2000E remain scrappable (never misheld as "+20% special").
    const stdStars = [
      makeCommonCard("star-std-1", { starCost: 4, l10: 37, playerAge: 28 }),
      makeCommonCard("star-std-2", { starCost: 4, l10: 37, playerAge: 28 }),
    ];
    const starGroups = buildDuplicateAdvice(stdStars, {
      keepPerPlayer: 1,
      exactScrapBySlug: { "star-std-1": 2000, "star-std-2": 2000 },
    });
    expect(starGroups[0].cards.map((a) => a.action)).toEqual(["keep", "scrap"]);

    // In-Season Pro Limited duplicates carrying XP/In-Season power bonuses (1.09 / 1.12)
    // must keep editionRank 1 and remain eligible to Sell (never blocked as Shiny/Holo).
    const proLimitedDupes: GalleryCard[] = [
      makeCommonCard("pro-lim-1", {
        rarity: "limited",
        cardEditionName: "classic",
        powerMultiplier: 1.12,
        playerSlug: "pro-star",
        playerName: "Pro Star",
        lowestAskCents: 1800,
      }),
      makeCommonCard("pro-lim-2", {
        rarity: "limited",
        cardEditionName: "classic",
        powerMultiplier: 1.09,
        playerSlug: "pro-star",
        playerName: "Pro Star",
        lowestAskCents: 1800,
      }),
    ];
    expect(editionRank(proLimitedDupes[0])).toBe(1);
    expect(editionRank(proLimitedDupes[1])).toBe(1);
    expect(editionLabel(proLimitedDupes[0])).toBe("Standard");
    const proGroups = buildDuplicateAdvice(proLimitedDupes, { keepPerPlayer: 1 });
    expect(proGroups[0].cards.map((a) => a.action)).toEqual(["keep", "sell"]);
  });

  it("prices each extra Pro copy with its own season", () => {
    const pro = (slug: string, seasonYear: number, inSeasonEligible: boolean, lowestAskCents: number | null) =>
      makeCommonCard(slug, { rarity: "limited", cardEditionName: "classic", seasonYear, inSeasonEligible, lowestAskCents });
    const [g] = buildDuplicateAdvice(
      [pro("new", 2026, true, 2000), pro("old-1", 2024, false, 300), pro("old-2", 2024, false, null), pro("older", 2023, false, null)],
      { keepPerPlayer: 1 },
    );
    expect(g.cards.map((a) => [a.card.slug, a.floorCents])).toEqual([["new", 2000], ["old-1", 300], ["old-2", 300], ["older", null]]);
    expect(g.sellValueCents).toBe(600);
  });

  it("counts only normal held copies of an injured star, not special editions", () => {
    const star = (slug: string, extra: Partial<GalleryCard> = {}) =>
      makeCommonCard(slug, { gameplayTier: "DNP", starCost: 1, starSource: "live", l10: 52, ...extra });
    const groups = buildDuplicateAdvice(
      [
        star("eclipse-1", { cardEditionName: "divination_holo_eclipse", powerMultiplier: 1.2 }),
        star("eclipse-2", { cardEditionName: "divination_holo_eclipse", powerMultiplier: 1.2 }),
        star("std-1"),
        star("std-2"),
      ],
      { keepPerPlayer: 1 },
    );
    expect(groups[0].held).toBe(2);
    expect(summarizeInjuredHolds(groups)).toEqual({ copies: 1, healthyEssence: 10_000 });
  });

  it("does not treat copies from two Sets as duplicates, and scraps one Set at a time", () => {
    const old = (slug: string) => makeCommonCard(slug, { cardEditionName: "ignition_standard_base" });
    expect(buildDuplicateAdvice([old("old-1"), makeCommonCard("new-1")], { keepPerPlayer: 1 })).toEqual([]);

    const groups = buildDuplicateAdvice(
      [old("old-1"), old("old-2"), makeCommonCard("new-1"), makeCommonCard("new-2"), makeCommonCard("new-3")],
      { keepPerPlayer: 1 },
    );
    expect(groups.map((g) => [g.setSlug, g.extras]).sort()).toEqual([["divination", 2], ["ignition", 1]]);
    const plan = buildScrapHelperPlan(groups);
    expect(plan.primarySetSlug).toBe("divination");
    expect(plan.totalCards).toBe(2);
    expect(plan.targets.flatMap((t) => t.cardSlugs ?? [])).toEqual(["new-2", "new-3"]);
  });

  it("gives no scrap advice for copies of an unknown Set when the player has several Sets", () => {
    const edition = (slug: string, cardEditionName: string | null) => makeCommonCard(slug, { cardEditionName });
    const groups = buildDuplicateAdvice(
      [
        edition("old-1", "ignition_standard_base"),
        makeCommonCard("new-1"),
        makeCommonCard("new-2"),
        edition("unknown-1", null),
        edition("unknown-2", null),
      ],
      { keepPerPlayer: 1 },
    );
    expect(buildScrapHelperPlan(groups).targets.map((t) => t.cardSlugs)).toEqual([["new-2"]]);
  });

  it("keeps 3 copies of good players and 1 of bench players when 3 is chosen", () => {
    const copies = (id: string, stars: number, l10: number) =>
      [1, 2, 3, 4].map((n) => makeCommonCard(`${id}-${n}`, { playerSlug: id, playerName: id, starCost: stars, l10 }));
    const groups = buildDuplicateAdvice([...copies("star", 3.5, 34), ...copies("bench", 1.5, 14)], {
      keepPerPlayer: 3,
      smartStarterKeep: true,
    });
    expect(groups.find((g) => g.playerSlug === "star")?.extras).toBe(1);
    expect(groups.find((g) => g.playerSlug === "bench")?.extras).toBe(3);
  });

  it("in the last week of a Set scraps young and too-late players, but keeps one of every version", () => {
    const setEndsAtMs = Date.parse("2027-01-07T03:00:00Z");
    const young = [1, 2, 3].map((n) => makeCommonCard(`y-${n}`, { playerAge: 20 }));
    expect(buildDuplicateAdvice(young)[0].extras).toBe(0);
    expect(buildDuplicateAdvice(young, { setEndsAtMs })[0].extras).toBe(1);

    const hurt = (returnDate: string) => ({
      "test player": { playerName: "Test Player", normalizedName: "test player", teamName: "", status: "OUT" as const, rawStatus: "Out", comment: "", returnDate },
    });
    const three = [1, 2, 3].map((n) => makeCommonCard(`h-${n}`));
    expect(buildDuplicateAdvice(three, { setEndsAtMs, injuriesByName: hurt("2027-01-05") })[0].extras).toBe(0);
    expect(buildDuplicateAdvice(three, { setEndsAtMs, injuriesByName: hurt("2027-01-20") })[0].extras).toBe(1);

    const versions = [
      makeCommonCard("shiny", { cardEditionName: "divination_shiny_base", powerMultiplier: 1.05 }),
      makeCommonCard("plain-1"),
      makeCommonCard("plain-2"),
    ];
    const scrapped = (ms: number | null) =>
      buildDuplicateAdvice(versions, { keepStrategy: "keep_one_best", setEndsAtMs: ms })[0]
        .cards.filter((c) => c.action === "scrap")
        .map((c) => c.card.slug);
    expect(scrapped(null)).toEqual(["plain-1", "plain-2"]);
    expect(scrapped(setEndsAtMs)).toEqual(["plain-2"]);
  });

  it("plans the running Set even when the old one has more extra cards", () => {
    const old = [1, 2, 3, 4].map((n) => makeCommonCard(`old-${n}`, { cardEditionName: "ignition_standard_base" }));
    const groups = buildDuplicateAdvice([...old, makeCommonCard("new-1"), makeCommonCard("new-2")], { keepPerPlayer: 1 });
    expect(buildScrapHelperPlan(groups).primarySetSlug).toBe("ignition");
    expect(buildScrapHelperPlan(groups, "divination")).toMatchObject({ primarySetSlug: "divination", totalCards: 1 });
    expect(buildScrapHelperPlan(groups, "third-set").totalCards).toBe(0);
  });
});
