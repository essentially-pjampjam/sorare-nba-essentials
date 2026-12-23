import type {
  BargainListing,
  BargainSortBy,
  InjuryReportEntry,
  InjuryStatus,
} from "../shared/types";

export interface BargainHealthContext {
  seasonGamesPlayed?: number | null;
  injuryStatus?: InjuryStatus;
  projected?: number | null;
  avgMinutes?: number | null;
}

export interface BargainFilterOptions {
  minL10: number;
  inSeasonOnly: boolean;
  firstOwnerEligibleOnly?: boolean;
  hideInactiveOrOut?: boolean;
  searchQuery: string;
  maxPriceCents: number | null;
  sortBy?: BargainSortBy;
  prioritizeEndingSoon?: boolean;
}

/** Local name normalizer (mirrors `normalizePlayerName` without importing `lineupOptimizerMath`). */
function normalizeBargainName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Returns true when a deal listing represents an inactive/hiatus/retired player (0 games played
 * this season with stale last-season L10), an OUT/DOUBTFUL player, or an explicit DNP (proj 0 + no L5).
 */
export function isBargainInactiveOrOut(
  item: Pick<BargainListing, "seasonGamesPlayed" | "injuryStatus" | "projected" | "l5">,
): boolean {
  if (item.seasonGamesPlayed === 0) return true;
  if (item.injuryStatus === "OUT" || item.injuryStatus === "DOUBTFUL") return true;
  if (item.projected === 0 && (item.l5 === null || item.l5 <= 0)) return true;
  return false;
}

/**
 * Computes a 0-100 NBA bargain score combining cost per L10 fantasy point,
 * recent L5 momentum vs L10 baseline, In-Season eligibility, and live season/injury health.
 */
export function scoreBargainListing(
  l10: number,
  priceCents: number | null,
  inSeasonEligible: boolean,
  l5: number | null = null,
  health?: BargainHealthContext,
): { centsPerL10: number | null; valueScore: number } {
  if (priceCents === null || priceCents <= 0 || l10 <= 0) {
    return { centsPerL10: null, valueScore: 0 };
  }
  const centsPerL10 = Math.round((priceCents / l10) * 10) / 10;
  // Inactive / hiatus / retired players carry stale prior-season L10 and must never rank as deals.
  if (health?.seasonGamesPlayed === 0) {
    return { centsPerL10, valueScore: 0 };
  }
  // Smooth curve: 2c/L10 -> ~92, 10c/L10 -> ~69, 22c/L10 -> ~50, 100c/L10 -> ~18
  const baseScore = 100 / (1 + centsPerL10 / 22);
  const inSeasonBoost = inSeasonEligible ? 8 : 0;
  const hotFormBoost = l5 !== null && l5 > l10 + 3 ? 6 : 0;
  let score = Math.min(100, baseScore + inSeasonBoost + hotFormBoost);

  if (health) {
    if (health.injuryStatus === "OUT") {
      score = Math.min(25, score * 0.25);
    } else if (health.injuryStatus === "DOUBTFUL") {
      score = Math.min(45, score * 0.5);
    } else if (
      health.injuryStatus === "QUESTIONABLE" ||
      health.injuryStatus === "DAY_TO_DAY"
    ) {
      score *= 0.88;
    } else if (health.projected === 0) {
      if (l5 === null || l5 <= 0) {
        score = Math.min(40, score * 0.4);
      } else {
        score *= 0.85;
      }
    }
  }

  return {
    centsPerL10,
    valueScore: Math.max(1, Math.round(score)),
  };
}

/**
 * Enriches marketplace listings with live ESPN season activity (only when >= 200 players are
 * returned so outages never mark everyone 0G) and live injury statuses, then re-scores each deal.
 */
export function enrichBargainListingsWithHealth(
  listings: BargainListing[],
  seasonStats: Record<string, { gamesPlayed: number; avgMinutes?: number | null }>,
  injuriesByName: Record<string, InjuryReportEntry>,
): BargainListing[] {
  const hasCompleteSeasonStats = Object.keys(seasonStats).length >= 200;
  const hasInjuries = Object.keys(injuriesByName).length > 0;

  return listings.map((item) => {
    const norm = normalizeBargainName(item.playerName);
    const statEntry = hasCompleteSeasonStats ? seasonStats[norm] : undefined;
    const injuryEntry = hasInjuries ? injuriesByName[norm] : undefined;

    const seasonGamesPlayed = hasCompleteSeasonStats
      ? (statEntry?.gamesPlayed ?? 0)
      : item.seasonGamesPlayed;
    const avgMinutes = hasCompleteSeasonStats
      ? (typeof statEntry?.avgMinutes === "number" && Number.isFinite(statEntry.avgMinutes)
          ? statEntry.avgMinutes
          : null)
      : item.avgMinutes;
    const injuryStatus: InjuryStatus | undefined = injuryEntry
      ? injuryEntry.status
      : hasInjuries
        ? (item.injuryStatus ?? "ACTIVE")
        : item.injuryStatus;
    const injuryDetail = injuryEntry
      ? (injuryEntry.comment || injuryEntry.rawStatus || null)
      : hasInjuries
        ? null
        : item.injuryDetail;

    const { centsPerL10, valueScore } = scoreBargainListing(
      item.l10,
      item.priceCents,
      item.inSeasonEligible,
      item.l5,
      {
        seasonGamesPlayed,
        injuryStatus,
        projected: item.projected,
        avgMinutes,
      },
    );

    return {
      ...item,
      seasonGamesPlayed,
      avgMinutes,
      injuryStatus,
      injuryDetail,
      centsPerL10,
      valueScore,
    };
  });
}

export function filterAndRankBargains(
  listings: BargainListing[],
  options: BargainFilterOptions,
): BargainListing[] {
  const q = options.searchQuery.trim().toLowerCase();
  const sortBy: BargainSortBy =
    options.sortBy ??
    (options.prioritizeEndingSoon ? "ending_soon" : "value_score");

  return listings
    .filter((item) => {
      if (item.l10 < options.minL10) return false;
      if (options.inSeasonOnly && !item.inSeasonEligible) return false;
      if (options.firstOwnerEligibleOnly && !item.isFirstOwnerEligible) return false;
      if (options.hideInactiveOrOut && isBargainInactiveOrOut(item)) return false;
      if (
        options.maxPriceCents !== null &&
        item.priceCents !== null &&
        item.priceCents > options.maxPriceCents
      ) {
        return false;
      }
      if (q) {
        const hay = `${item.playerName} ${item.teamName ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const aTime =
        a.saleType === "auction" && a.endDate
          ? Date.parse(a.endDate)
          : Number.MAX_SAFE_INTEGER;
      const bTime =
        b.saleType === "auction" && b.endDate
          ? Date.parse(b.endDate)
          : Number.MAX_SAFE_INTEGER;
      const safeATime = Number.isFinite(aTime) ? aTime : Number.MAX_SAFE_INTEGER;
      const safeBTime = Number.isFinite(bTime) ? bTime : Number.MAX_SAFE_INTEGER;
      const aPrice = a.priceCents ?? Number.MAX_SAFE_INTEGER;
      const bPrice = b.priceCents ?? Number.MAX_SAFE_INTEGER;

      switch (sortBy) {
        case "ending_soon":
          if (safeATime !== safeBTime) return safeATime - safeBTime;
          if (b.valueScore !== a.valueScore) return b.valueScore - a.valueScore;
          return b.l10 - a.l10;
        case "l10_desc":
          if (b.l10 !== a.l10) return b.l10 - a.l10;
          return aPrice - bPrice;
        case "l5_desc": {
          const al5 = a.l5 ?? -1;
          const bl5 = b.l5 ?? -1;
          if (bl5 !== al5) return bl5 - al5;
          if (b.l10 !== a.l10) return b.l10 - a.l10;
          return aPrice - bPrice;
        }
        case "price_asc":
          if (aPrice !== bPrice) return aPrice - bPrice;
          return b.l10 - a.l10;
        case "value_score":
        default: {
          if (b.valueScore !== a.valueScore) return b.valueScore - a.valueScore;
          const ca = a.centsPerL10 ?? Number.MAX_SAFE_INTEGER;
          const cb = b.centsPerL10 ?? Number.MAX_SAFE_INTEGER;
          if (ca !== cb) return ca - cb;
          return b.l10 - a.l10;
        }
      }
    });
}
