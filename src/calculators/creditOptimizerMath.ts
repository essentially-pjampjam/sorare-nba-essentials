import { netSaleFactor } from "../shared/gameRules";
import type { BargainListing, Currency } from "../shared/types";
import { isBargainInactiveOrOut } from "./bargainHunterMath";
import { convertCardPriceCents, DEFAULT_EUR_TO_USD } from "./portfolioMath";

export type CreditGoalMode = "resale_profit" | "lineup_upgrade" | "quest_value";

export interface CreditDealEvaluation {
  listing: BargainListing;
  /** Maximum portion covered by credit (`min(creditBalance, price * discountPct/100)`). */
  creditUsedCents: number;
  /** Cash/ETH needed from wallet (`price - creditUsedCents`). */
  outOfPocketCents: number;
  /** Estimated secondary resale price reference before Sorare's 5% marketplace fee. */
  estResaleRefCents: number;
  /** Estimated proceeds after Sorare's 5% secondary marketplace fee. */
  estNetResaleCents: number;
  /** Net cash gain vs out-of-pocket spend after the resale lock ends. */
  netProfitCents: number;
  /** % of credit value turned into recoverable net cash (`netProfitCents / creditUsedCents`). */
  creditEfficiencyPct: number;
  /** True when resale reference used a conservative 85% haircut because no floor ref existed. */
  estimatedRef: boolean;
  /** True when the listing's card contributes to Quest targets or missing Collection slots. */
  questMatchCount: number;
  /** Lineup L10 points per $1 / €1 out-of-pocket spent. */
  lineupScorePerDollar: number;
}

export interface CreditDealSummary {
  deals: CreditDealEvaluation[];
  totalListingsChecked: number;
  primaryListingsEligible: number;
  excludedSecondaryCount: number;
  excludedInactiveCount: number;
}

/**
 * Evaluates Sorare Market Credits across scanned marketplace listings.
 * Enforces Sorare's Primary-Market-only rule (Auctions & Primary Instant Buy),
 * applies partial/full % caps (e.g. 50% or 100%), models Sorare's 5% secondary sale fee,
 * and ranks picks by Resale Flip profit, Lineup value, or Collect Quest efficiency.
 */
export function evaluateCreditDeals(
  listings: BargainListing[],
  options: {
    creditAmountCents: number;
    discountPct: number;
    currency: Currency;
    goal: CreditGoalMode;
    collectionNeedSlugs?: Set<string>;
    secondaryFloorByPlayerSlug?: Record<string, number>;
    minL10?: number;
    fxEurToUsd?: number;
    hideInactiveOrOut?: boolean;
  },
): CreditDealSummary {
  const creditPool = Math.max(0, Math.round(options.creditAmountCents));
  const discountRatio = Math.max(0.01, Math.min(1, (options.discountPct || 50) / 100));
  const minL10 = typeof options.minL10 === "number" ? options.minL10 : 0;
  const fx =
    typeof options.fxEurToUsd === "number" && Number.isFinite(options.fxEurToUsd) && options.fxEurToUsd > 0
      ? options.fxEurToUsd
      : DEFAULT_EUR_TO_USD;

  let excludedSecondaryCount = 0;
  let excludedInactiveCount = 0;
  let primaryListingsEligible = 0;
  const out: CreditDealEvaluation[] = [];

  for (const item of listings) {
    const isPrimary = item.isPrimaryOffer === true || item.saleType === "auction";
    if (!isPrimary) {
      excludedSecondaryCount += 1;
      continue;
    }
    if (typeof item.priceCents !== "number" || !Number.isFinite(item.priceCents) || item.priceCents <= 0) {
      continue;
    }
    if ((item.l10 ?? 0) < minL10) continue;
    if (options.hideInactiveOrOut && isBargainInactiveOrOut(item)) {
      excludedInactiveCount += 1;
      continue;
    }

    const itemPriceInTargetCents =
      item.currency === options.currency
        ? item.priceCents
        : convertCardPriceCents(item.priceCents, item.currency, options.currency, fx) ?? item.priceCents;

    primaryListingsEligible += 1;
    const maxCoverForCard = Math.round(itemPriceInTargetCents * discountRatio);
    const creditUsedCents = Math.min(creditPool, maxCoverForCard);
    const outOfPocketCents = Math.max(0, itemPriceInTargetCents - creditUsedCents);

    const floorRef = options.secondaryFloorByPlayerSlug?.[item.playerSlug];
    const resolvedRef =
      typeof floorRef === "number" && floorRef > 0 ? floorRef : null;
    const estimatedRef = resolvedRef === null;
    // Without a live secondary floor or recent sale reference, apply a conservative 15% primary discount haircut.
    const estResaleRefCents = resolvedRef ?? Math.round(itemPriceInTargetCents * 0.85);
    const estNetResaleCents = Math.round(estResaleRefCents * netSaleFactor());
    const netProfitCents = estNetResaleCents - outOfPocketCents;
    const creditEfficiencyPct =
      creditUsedCents > 0 ? Math.round((netProfitCents / creditUsedCents) * 100) : 0;

    const questMatchCount =
      (item.questLabels?.length ?? 0) +
      (item.isFirstOwnerEligible && options.collectionNeedSlugs?.has(item.playerSlug) ? 1 : 0);
    const l10 = item.l10 ?? 0;
    const effectiveCashDollars = Math.max(0.25, outOfPocketCents / 100);
    let healthMult = 1;
    if (item.seasonGamesPlayed === 0) {
      healthMult = 0;
    } else if (item.injuryStatus === "OUT") {
      healthMult = 0.25;
    } else if (item.injuryStatus === "DOUBTFUL") {
      healthMult = 0.5;
    } else if (item.projected === 0 && (item.l5 === null || item.l5 <= 0)) {
      healthMult = 0.4;
    }
    const lineupScorePerDollar = Math.round(((l10 * healthMult) / effectiveCashDollars) * 10) / 10;

    out.push({
      listing: item,
      creditUsedCents,
      outOfPocketCents,
      estResaleRefCents,
      estNetResaleCents,
      netProfitCents,
      creditEfficiencyPct,
      estimatedRef,
      questMatchCount,
      lineupScorePerDollar,
    });
  }

  out.sort((a, b) => {
    if (options.goal === "resale_profit") {
      return (
        b.netProfitCents - a.netProfitCents ||
        b.creditEfficiencyPct - a.creditEfficiencyPct ||
        b.creditUsedCents - a.creditUsedCents
      );
    }
    if (options.goal === "quest_value") {
      return (
        b.questMatchCount - a.questMatchCount ||
        a.outOfPocketCents - b.outOfPocketCents ||
        (b.listing.l10 ?? 0) - (a.listing.l10 ?? 0)
      );
    }
    return (
      b.lineupScorePerDollar - a.lineupScorePerDollar ||
      (b.listing.l10 ?? 0) - (a.listing.l10 ?? 0) ||
      a.outOfPocketCents - b.outOfPocketCents
    );
  });

  return {
    deals: out,
    totalListingsChecked: listings.length,
    primaryListingsEligible,
    excludedSecondaryCount,
    excludedInactiveCount,
  };
}
