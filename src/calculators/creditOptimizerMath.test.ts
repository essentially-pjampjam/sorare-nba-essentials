import { describe, expect, it } from "vitest";
import type { BargainListing } from "../shared/types";
import { evaluateCreditDeals } from "./creditOptimizerMath";

function makeListing(
  slug: string,
  overrides: Partial<BargainListing> = {},
): BargainListing {
  return {
    cardSlug: slug,
    assetId: `asset-${slug}`,
    playerSlug: `player-${slug}`,
    playerName: `Player ${slug}`,
    teamName: "Boston Celtics",
    teamSlug: "boston-celtics",
    positions: ["basketball_guard"],
    rarity: "limited",
    seasonYear: 2026,
    inSeasonEligible: true,
    l10: 25,
    l5: 27,
    projected: 28,
    starCost: 2.5,
    saleType: "instant_buy",
    isPrimaryOffer: true,
    isFirstOwnerEligible: true,
    priceCents: 1000,
    currency: "EUR",
    endDate: null,
    bidsCount: null,
    centsPerL10: 40,
    valueScore: 28,
    marketUrl: `https://sorare.com/nba/cards/${slug}`,
    ...overrides,
  };
}

describe("evaluateCreditDeals", () => {
  it("excludes manager secondary listings and evaluates only Primary Market offers", () => {
    const primaryBuy = makeListing("prim-1", {
      playerSlug: "player-a",
      isPrimaryOffer: true,
      saleType: "instant_buy",
      priceCents: 1000,
    });
    const primaryAuction = makeListing("prim-auc", {
      playerSlug: "player-b",
      isPrimaryOffer: false,
      saleType: "auction",
      priceCents: 800,
    });
    const secondary = makeListing("sec-1", {
      playerSlug: "player-c",
      isPrimaryOffer: false,
      saleType: "instant_buy",
      priceCents: 500,
    });

    const summary = evaluateCreditDeals([primaryBuy, primaryAuction, secondary], {
      creditAmountCents: 1000,
      discountPct: 50,
      currency: "EUR",
      goal: "resale_profit",
    });

    expect(summary.totalListingsChecked).toBe(3);
    expect(summary.primaryListingsEligible).toBe(2);
    expect(summary.excludedSecondaryCount).toBe(1);
    expect(summary.deals.map((d) => d.listing.cardSlug)).not.toContain("sec-1");
  });

  it("applies 50% and 100% credit caps and accounts for Sorare's 5% secondary resale fee", () => {
    const listing = makeListing("flip-target", {
      playerSlug: "flip-star",
      priceCents: 1000, // €10.00 primary
    });

    // 50% credit (€20 balance -> capped at €5.00 on a €10.00 purchase; €5.00 out-of-pocket)
    const halfOff = evaluateCreditDeals([listing], {
      creditAmountCents: 2000,
      discountPct: 50,
      currency: "EUR",
      goal: "resale_profit",
      secondaryFloorByPlayerSlug: { "flip-star": 900 }, // €9.00 secondary floor -> €8.55 net after 5% fee
    });
    expect(halfOff.deals[0].creditUsedCents).toBe(500);
    expect(halfOff.deals[0].outOfPocketCents).toBe(500);
    expect(halfOff.deals[0].estNetResaleCents).toBe(855);
    expect(halfOff.deals[0].netProfitCents).toBe(355);
    expect(halfOff.deals[0].estimatedRef).toBe(false);
    expect(halfOff.deals[0].creditEfficiencyPct).toBe(71);

    // 100% credit (€20 balance -> covers all €10.00; €0 out-of-pocket) with 85% haircut fallback
    const fullOff = evaluateCreditDeals([listing], {
      creditAmountCents: 2000,
      discountPct: 100,
      currency: "EUR",
      goal: "resale_profit",
    });
    expect(fullOff.deals[0].creditUsedCents).toBe(1000);
    expect(fullOff.deals[0].outOfPocketCents).toBe(0);
    expect(fullOff.deals[0].estimatedRef).toBe(true);
    expect(fullOff.deals[0].estResaleRefCents).toBe(850);
    expect(fullOff.deals[0].estNetResaleCents).toBe(808);
    expect(fullOff.deals[0].netProfitCents).toBe(808);
  });

  it("ranks deals differently for resale_profit, lineup_upgrade, and quest_value goals", () => {
    const highResale = makeListing("high-resale", {
      playerSlug: "p-resale",
      priceCents: 1000,
      l10: 20,
      questLabels: [],
    });
    const lineupValue = makeListing("lineup-val", {
      playerSlug: "p-lineup",
      priceCents: 600,
      l10: 42,
      questLabels: [],
    });
    const questCard = makeListing("quest-hit", {
      playerSlug: "p-quest",
      priceCents: 700,
      l10: 18,
      questLabels: ["Draft 26'", "26' Non Playoffs"],
    });

    const commonArgs = {
      creditAmountCents: 2000,
      discountPct: 50,
      currency: "EUR" as const,
      secondaryFloorByPlayerSlug: {
        "p-resale": 1200,
        "p-lineup": 550,
        "p-quest": 600,
      },
      collectionNeedSlugs: new Set(["p-quest"]),
    };

    const byFlip = evaluateCreditDeals([highResale, lineupValue, questCard], {
      ...commonArgs,
      goal: "resale_profit",
    });
    expect(byFlip.deals[0].listing.cardSlug).toBe("high-resale");

    const byLineup = evaluateCreditDeals([highResale, lineupValue, questCard], {
      ...commonArgs,
      goal: "lineup_upgrade",
    });
    expect(byLineup.deals[0].listing.cardSlug).toBe("lineup-val");

    const byQuest = evaluateCreditDeals([highResale, lineupValue, questCard], {
      ...commonArgs,
      goal: "quest_value",
    });
    expect(byQuest.deals[0].listing.cardSlug).toBe("quest-hit");
    expect(byQuest.deals[0].questMatchCount).toBe(3);
  });

  it("filters out inactive/OUT deals when hideInactiveOrOut is true and zeroes lineupScorePerDollar for 0G players", () => {
    const inactiveKp = makeListing("kp-prim", {
      playerSlug: "kristaps-porzingis",
      priceCents: 200,
      l10: 38,
      seasonGamesPlayed: 0,
    });
    const outStar = makeListing("out-prim", {
      playerSlug: "out-player",
      priceCents: 300,
      l10: 40,
      seasonGamesPlayed: 10,
      injuryStatus: "OUT",
    });
    const healthy = makeListing("healthy-prim", {
      playerSlug: "healthy-player",
      priceCents: 500,
      l10: 28,
      seasonGamesPlayed: 20,
      injuryStatus: "ACTIVE",
    });

    const filtered = evaluateCreditDeals([inactiveKp, outStar, healthy], {
      creditAmountCents: 1000,
      discountPct: 50,
      currency: "EUR",
      goal: "lineup_upgrade",
      hideInactiveOrOut: true,
    });
    expect(filtered.excludedInactiveCount).toBe(2);
    expect(filtered.deals.map((d) => d.listing.cardSlug)).toEqual(["healthy-prim"]);

    const unfiltered = evaluateCreditDeals([inactiveKp, healthy], {
      creditAmountCents: 1000,
      discountPct: 50,
      currency: "EUR",
      goal: "lineup_upgrade",
      hideInactiveOrOut: false,
    });
    expect(unfiltered.deals[0].listing.cardSlug).toBe("healthy-prim");
    const kpRow = unfiltered.deals.find((d) => d.listing.cardSlug === "kp-prim");
    expect(kpRow?.lineupScorePerDollar).toBe(0);
  });

  it("converts USD primary listings into EUR credit currency using fxEurToUsd", () => {
    const usdPrimary = makeListing("usd-prim", {
      playerSlug: "usd-star",
      currency: "USD",
      priceCents: 1100, // $11.00 = €10.00 at 1.10 FX
    });

    const summary = evaluateCreditDeals([usdPrimary], {
      creditAmountCents: 2000, // €20 EUR credit
      discountPct: 50,
      currency: "EUR",
      goal: "resale_profit",
      secondaryFloorByPlayerSlug: { "usd-star": 950 }, // €9.50 secondary floor in EUR
      fxEurToUsd: 1.1,
    });

    expect(summary.deals).toHaveLength(1);
    expect(summary.deals[0].creditUsedCents).toBe(500);
    expect(summary.deals[0].outOfPocketCents).toBe(500);
    expect(summary.deals[0].estNetResaleCents).toBe(903);
    expect(summary.deals[0].netProfitCents).toBe(403);
  });
});
