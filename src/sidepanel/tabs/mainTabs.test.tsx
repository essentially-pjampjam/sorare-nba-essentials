import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AllocatedContestLineup, GameweekPortfolioPlan } from "../../calculators/portfolioAllocatorMath";
import type { GameWeekRecapCardData } from "../../calculators/recapShareMath";
import type { SealDeal } from "../../calculators/sealDealsMath";
import type { BargainListing, BargainMode, BargainsResult } from "../../shared/types";
import { GameweekSuggestorPanel } from "../components/GameweekSuggestorPanel";
import { otherSealDeals } from "../components/SealDealsSection";
import { recapWording } from "../utils/recapShareCard";
import { BargainsTab } from "./BargainsTab";

const noop = () => undefined;

const LISTING: BargainListing = {
  cardSlug: "c1",
  playerSlug: "p1",
  playerName: "Hot Rookie",
  teamSlug: "dallas-mavericks",
  teamName: "Dallas Mavericks",
  positions: [],
  rarity: "limited",
  seasonYear: 2026,
  inSeasonEligible: true,
  l10: 20,
  l5: 30,
  starCost: 3,
  priceCents: 100,
  currency: "USD",
  saleType: "instant_buy",
  endDate: null,
  marketUrl: "https://sorare.com/nba/cards/c1",
  centsPerL10: 5,
} as unknown as BargainListing;

function deals(mode: BargainMode, extra: Partial<ComponentProps<typeof BargainsTab>> = {}, listing = LISTING) {
  const bargains = { rarity: "limited", mode, currency: "USD", listings: [listing] } as unknown as BargainsResult;
  return renderToStaticMarkup(
    <BargainsTab bargains={bargains} rarity="limited" currency="USD" isLoading={false} onScanBargains={noop} {...extra} />,
  );
}

/** Label of the pressed list button. */
const pressedList = (html: string) =>
  html
    .split("<button")
    .filter((b) => b.includes('aria-pressed="true"'))
    .flatMap((b) => b.match(/<span>(1ST Instant|1ST Auctions|Best value)<\/span>/)?.[1] ?? []);

describe("Deals tab", () => {
  it("opens on the list that is loaded, with that list's own sort", () => {
    const html = deals("ending_auctions", {}, { ...LISTING, saleType: "auction" });
    expect(pressedList(html)).toEqual(["1ST Auctions"]);
    expect(html).toContain('<option value="ending_soon" selected="">');
    expect(html).toContain("auctions ending within 1 hour");
  });

  it("never shows the old rows under the list that is still loading", () => {
    const html = deals("instant_value", { isLoading: true, loadingMode: "ending_auctions" });
    expect(pressedList(html)).toEqual(["1ST Auctions"]);
    expect(html).toContain("Loading 1ST auctions");
    expect(html).not.toContain("Hot Rookie");
    // Cancelled or failed: back to the rows and the button of the loaded list.
    const after = deals("instant_value", { isLoading: false, loadingMode: null });
    expect(pressedList(after)).toEqual(["Best value"]);
    expect(after).toContain("Hot Rookie");
  });

  it("shows HOT and the season together, and a cold L5 is not green", () => {
    expect(deals("instant_value")).toMatch(/HOT.*20\d\d-\d\d/s);
    const cold = deals("instant_value", {}, { ...LISTING, l5: 5 });
    expect(cold).toMatch(/text-rose-300">\s*• L5 5\.0/);
  });

  it("puts the deals before the watchlist and the credits, with no made-up credit", () => {
    const html = deals("instant_value");
    expect(html.indexOf("Hot Rookie")).toBeLessThan(html.indexOf('id="sec-watchlist"'));
    expect(html.indexOf('id="sec-watchlist"')).toBeLessThan(html.indexOf('id="sec-credits"'));
    expect(html).not.toContain('value="25"');
  });
});

describe("Suggested plan", () => {
  const entry = {
    label: "Arena Champion",
    format: "arena_champion_15",
    seasonScope: "arena",
    entryIndex: 1,
    energyCost: 150,
    cashProb: 40,
    moneyProb: null,
    tier: "solid",
    isFreeFill: false,
    paidCutoffScore: 200,
    cashCutoffScore: null,
    lineup: { rank: 1, slots: [], totalScore: 210, totalStars: 15, capUsed: 15, stdDev: 20, inSeasonCount: 5 },
  } as unknown as AllocatedContestLineup;
  const plan = {
    planId: "a",
    label: "Arena",
    solidEntries: [entry],
    longShotEntries: [],
    promotedFallback: false,
    fullRosterCardsUsedCount: 5,
    unusedActiveCards: [],
    unusedBenchReason: "all_placed",
    whyBetterThanSingle: "Splitting raises EV from 1.0 to 2.0",
    atLeastOneRewardPct: 40,
    expectedRewardsCount: 0.4,
    totalExpectedCashUsd: 0,
    totalExpectedEssence: 120,
    totalArenaEnergyCost: 150,
  } as unknown as GameweekPortfolioPlan;

  it("gives one recommendation, lineups first, and writes Energy and Essence as words", () => {
    const html = renderToStaticMarkup(
      <GameweekSuggestorPanel
        portfolioPlan={{ activeCardCount: 10, summary: "" } as never}
        activePlan={plan}
        planChoices={[plan]}
        selectedPlanId="a"
        onSelectPlanId={noop}
        includeArenaInPlan
        onToggleIncludeArena={noop}
        excludeOut
        onToggleExcludeOut={noop}
        excludeQuestionable={false}
        onToggleExcludeQuestionable={noop}
        excludeSubmittedCards={false}
        onToggleExcludeSubmittedCards={noop}
        submittedCardsCount={3}
        excludedCount={0}
        onClearExcluded={noop}
        onApplyEntry={noop}
        onExcludeCard={noop}
      />,
    );
    expect(html.match(/Recommended Entry/g)).toHaveLength(1);
    expect(html.indexOf("Arena Champion")).toBeLessThan(html.indexOf("active cards placed"));
    expect(html).toContain("150 Energy");
    expect(html).not.toMatch(/\bEV\b/);
    expect(html).toContain("+120 Essence");
    expect(html).not.toMatch(/\d+E\b/);
    expect(html).toContain("Skip used cards (3)");
    expect(html).not.toMatch(/Skip Locked|up to 5 Arena/);
  });
});

describe("Seal finder", () => {
  it("lists cards outside the budget plan apart from the ones to buy", () => {
    const deal = (cardSlug: string) => ({ listing: { cardSlug } }) as unknown as SealDeal;
    const all = ["a", "b", "c"].map(deal);
    expect(otherSealDeals(all, [all[1]]).map((d) => d.listing.cardSlug)).toEqual(["a", "c"]);
  });
});

describe("Recap picture", () => {
  const row = { leaderboardName: "x", totalEntries: 1000, statusLabel: "", isRewarded: false, isCash: false };
  const topScore = { ...row, score: 300, rank: 400, topPct: 40 };
  const data = {
    lineupCount: 2,
    bestTopPct: 5,
    bestLineup: topScore,
    lineups: [topScore, { ...row, score: 250, rank: 50, topPct: 5 }],
  } as unknown as GameWeekRecapCardData;

  it("does not say won while games run, and takes the rank from the best placed lineup", () => {
    expect(recapWording(data, true)).toMatchObject({ badge: "LIVE", rewards: "IN REWARDS NOW", bestRank: "#50 right now" });
    expect(recapWording(data, false)).toMatchObject({ rewards: "REWARDS WON", bestRank: "#50 finish" });
  });
});
