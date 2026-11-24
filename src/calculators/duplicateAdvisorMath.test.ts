import { describe, expect, it } from "vitest";
import type { GalleryCard } from "../shared/types";
import {
  buildDuplicateAdvice,
  buildScrapHelperPlan,
  deriveSetSlugFromEdition,
  editionLabel,
  editionRank,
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
  it("ranks Legendary > Holo > Shiny > Standard and derives Set slug", () => {
    expect(editionRank(makeCommonCard("a", { cardEditionName: "divination_legendary_base" }))).toBe(4);
    expect(editionLabel(makeCommonCard("a", { cardEditionName: "divination_legendary_base" }))).toBe("Legendary");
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

  it("prefers exact cached scrap Essence and falls back to star-tier estimates cleanly", () => {
    const c = makeCommonCard("card-exact", { starCost: 2 });
    const est = estimateScrapEssence(c);
    expect(est).toEqual({ essence: 45, isEstimated: true });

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
});
