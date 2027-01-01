import type {
  CurrentLineupEntry,
  GalleryCard,
  InjuryReportEntry,
  ScrapTargetPlayer,
} from "../shared/types";
import { normalizePlayerName } from "./lineupOptimizerMath";
import { detectDepressedStarTier } from "./starRatings";

/** hold = an extra copy worth keeping for now (injured or young / rookie: value may rise). */
export type DuplicateAction = "keep" | "hold" | "sell" | "scrap";

export type SetKeepStrategy = "smart_default" | "keep_one_best" | "keep_boosted_only";

export interface DuplicateCardAdvice {
  card: GalleryCard;
  action: DuplicateAction;
  reason: string;
  /** Instant Buy floor for this player and season (cents), as a selling reference; never an auction price. */
  floorCents: number | null;
  /** Expected Set Essence returned when scrapping this Common copy (null for Pro cards). */
  scrapEssence: number | null;
  /** Healthy L10-equivalent Set Essence estimate when Sorare temporarily dropped the player to DNP/1★. */
  healthyScrapEssence?: number | null;
  /** True when `scrapEssence` comes from the star-tier fallback instead of a live Sorare DOM/Apollo scan. */
  scrapEssenceEstimated: boolean;
}

export interface DuplicateGroup {
  playerSlug: string;
  playerName: string;
  rarity: GalleryCard["rarity"];
  cards: DuplicateCardAdvice[];
  /** Copies flagged to sell / scrap now. */
  extras: number;
  /** Extra copies to hold for now. */
  held: number;
  /** Sum of floors of the cards flagged to sell (cents). */
  sellValueCents: number;
  /** Total Set Essence earned from cards flagged `scrap` in this group. */
  scrapEssenceTotal: number;
  /** True if any flagged scrap card in this group uses an estimated Essence value. */
  scrapEssenceHasEstimates: boolean;
  /** Derived Set slug (e.g. `divination`) for common cards, if known. */
  setSlug: string | null;
  /** Non-null when Sorare's live gameplayTier temporarily dropped below healthy L10 tier (e.g. injured star at 5E). */
  depressedTier?: {
    liveStars: number;
    healthyStars: number;
    liveEssence: number;
    healthyEssence: number;
    injured: boolean;
  } | null;
}

export interface ScrapHelperPlan {
  targets: ScrapTargetPlayer[];
  totalCards: number;
  totalEssence: number;
  hasEstimates: boolean;
  primarySetSlug: string | null;
}

const GAMEPLAY_TIER_SCRAP_ESSENCE: Readonly<Record<string, number>> = {
  GOAT: 10_000,
  ICON: 10_000,
  STAR_PLUS: 4_500,
  STAR: 2_000,
  IMPACT_PLUS: 630,
  KEY_PLUS: 630,
  IMPACT: 200,
  KEY: 200,
  ROSTER_PLUS: 65,
  ROSTER: 20,
  DNP_PLUS: 10,
  DNP: 5,
  RESERVE: 5,
};

const STAR_TIER_FALLBACK_GAMEPLAY_TIER: ReadonlyArray<[number, string]> = [
  [5, "GOAT"],
  [4.5, "STAR_PLUS"],
  [4, "STAR"],
  [3.5, "IMPACT_PLUS"],
  [3, "IMPACT"],
  [2.5, "ROSTER_PLUS"],
  [2, "ROSTER"],
  [1.5, "DNP_PLUS"],
  [1, "DNP"],
];

function applyScrapEditionMultiplier(base: number, rank: number): number {
  const mult = rank >= 5 ? 2 : rank >= 3 ? 1.5 : rank === 2 ? 1.25 : 1;
  if (mult === 1) return base;
  const raw = base * mult;
  if (base >= 100) return Math.round(raw / 10) * 10;
  if (base >= 10) return Math.round(raw / 5) * 5;
  return Math.round(raw);
}

/** Healthy Set Essence estimate based on L10-derived star rating when live gameplayTier is depressed. */
export function estimateHealthyScrapEssence(card: GalleryCard, healthyStars: number): number {
  const rank = editionRank(card);
  let resolvedTier = "DNP";
  for (const [minStars, tierName] of STAR_TIER_FALLBACK_GAMEPLAY_TIER) {
    if (healthyStars >= minStars - 0.15) {
      resolvedTier = tierName;
      break;
    }
  }
  const base = GAMEPLAY_TIER_SCRAP_ESSENCE[resolvedTier] ?? 5;
  return applyScrapEditionMultiplier(base, rank);
}

/**
 * Builds a live-calibrated map keyed by `GAMEPLAY_TIER:editionRank` from cards whose exact
 * Set scrap Essence was scanned from Sorare's live DOM (`exactScrapBySlug`).
 */
export function buildLiveTierScrapMap(
  cards: GalleryCard[],
  exactScrapBySlug?: Record<string, number>,
): Record<string, number> {
  if (!exactScrapBySlug) return {};
  const buckets = new Map<string, number[]>();
  for (const card of cards) {
    const tier = card.gameplayTier?.trim().toUpperCase();
    if (!tier) continue;
    const exact = exactScrapBySlug[card.slug.toLowerCase()] ?? exactScrapBySlug[card.slug];
    if (typeof exact !== "number" || !Number.isFinite(exact) || exact <= 0) continue;
    const key = `${tier}:${editionRank(card)}`;
    const list = buckets.get(key);
    if (list) list.push(Math.round(exact));
    else buckets.set(key, [Math.round(exact)]);
  }
  const out: Record<string, number> = {};
  for (const [key, vals] of buckets.entries()) {
    // Pick mode first (breaks ties via median) so one anomalous card never skews an entire tier.
    const counts = new Map<number, number>();
    for (const v of vals) counts.set(v, (counts.get(v) ?? 0) + 1);
    const sorted = [...vals].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    let bestVal = median;
    let bestCount = 0;
    for (const [v, cnt] of counts.entries()) {
      if (cnt > bestCount || (cnt === bestCount && Math.abs(v - median) < Math.abs(bestVal - median))) {
        bestVal = v;
        bestCount = cnt;
      }
    }
    out[key] = bestVal;
  }
  return out;
}

/** Legendary 6 > Holo Variant/Special +20% 5 > Shiny Variant/Four Suits +15% 4 > Holo +10% 3 > Shiny +5% 2 > Standard 1. Fails closed on unknown Set skins without blocking Pro duplicates. */
export function editionRank(card: GalleryCard): number {
  const skin = (card.skinEdition?.skin ?? "").trim().toUpperCase();
  const variant = (card.skinEdition?.variant ?? "").trim().toUpperCase();
  const e = (card.cardEditionName ?? "").toLowerCase();
  const skinBonus =
    typeof card.skinEdition?.bonus === "number" && Number.isFinite(card.skinEdition.bonus)
      ? card.skinEdition.bonus
      : 1;
  const pwr = Math.max(
    typeof card.powerMultiplier === "number" && Number.isFinite(card.powerMultiplier)
      ? card.powerMultiplier
      : 1,
    skinBonus,
  );
  const useNumericSetTiers = card.rarity === "common" || Boolean(skin);
  const hasVariant =
    (variant !== "" && variant !== "BASE") ||
    (useNumericSetTiers && (/\bvariant(?:_\d+)?\b/.test(e) || e.includes("_variant")));

  if (
    skin === "LEGENDARY" ||
    skin === "MYTHIC" ||
    e.includes("legendary") ||
    e.includes("mythic") ||
    // Shiny Solstice also gives +25%: a known Shiny or Holo card is never Legendary.
    (useNumericSetTiers && pwr >= 1.25 && !/SHINY|HOLO/.test(skin) && !/shiny|holo/.test(e))
  ) {
    return 6;
  }
  if (
    e.includes("full_art") ||
    e.includes("full art") ||
    e.includes("prophecy") ||
    e.includes("eclipse") ||
    e.includes("action_shot") ||
    ((skin === "HOLO" || e.includes("holo")) && ((useNumericSetTiers && pwr >= 1.18) || hasVariant)) ||
    (useNumericSetTiers && pwr >= 1.18)
  ) {
    return 5;
  }
  if (
    e.includes("four_suits") ||
    e.includes("four suits") ||
    ((skin === "SHINY" || e.includes("shiny")) && ((useNumericSetTiers && pwr >= 1.13) || hasVariant)) ||
    hasVariant ||
    (useNumericSetTiers && pwr >= 1.13)
  ) {
    return 4;
  }
  if (skin === "HOLO" || e.includes("holo") || (useNumericSetTiers && pwr >= 1.08)) return 3;
  if (skin === "SHINY" || e.includes("shiny") || (useNumericSetTiers && pwr >= 1.03)) return 2;
  if (
    !useNumericSetTiers ||
    skin === "STANDARD" ||
    e.includes("standard") ||
    ((!skin || skin === "BASE") && (!e || e === "rookie" || e === "classic") && pwr <= 1.001)
  ) {
    return 1;
  }
  // Fail closed on unrecognized non-standard future Set skins/editions so they are never auto-scrapped.
  return 4;
}

export function editionLabel(card: GalleryCard): string {
  const variantName = card.skinEdition?.variantName?.trim();
  if (variantName) return variantName;
  if (card.rarity !== "common" && !card.skinEdition?.skin) {
    const rawEd = card.cardEditionName?.trim() ?? "";
    if (!rawEd || rawEd.toLowerCase() === "classic" || rawEd.toLowerCase() === "standard") {
      return "Standard";
    }
    return rawEd.replace(/[_-]+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  const r = editionRank(card);
  const skinName = card.skinEdition?.skinName?.trim();
  if (skinName && r <= 3) return skinName;
  const e = (card.cardEditionName ?? "").toLowerCase();
  if (r === 6) return "Legendary";
  if (r === 5) {
    if (e.includes("full_art") || e.includes("full art")) return "Full Art";
    if (e.includes("prophecy")) return "Prophecy";
    if (e.includes("eclipse")) return "Eclipse +20%";
    if (e.includes("action_shot") || e.includes("holo_variant_2")) return "Action Shot";
    if (e.includes("holo_variant_1")) return "Eclipse";
    if (e.includes("shiny_variant_2")) return "Solstice";
    return "Special +20%";
  }
  if (r === 4) {
    if (e.includes("four_suits") || e.includes("four suits") || e.includes("shiny_variant_1")) {
      return "Four Suits";
    }
    return "Special Variant";
  }
  if (r === 3) return "Holo";
  if (r === 2) return "Shiny";
  return "Standard";
}

/** Extracts the Set slug prefix from Sorare Set edition names like `divination_standard_base` -> `divination`. */
export function deriveSetSlugFromEdition(editionName?: string | null): string | null {
  if (!editionName) return null;
  const clean = editionName.trim().toLowerCase();
  const match = clean.match(
    /^([a-z0-9-]+)_(?:standard|shiny|holo|holographic|full_art|eclipse|four_suits|prophecy|action_shot|legendary|mythic|special|variant|base|foil|prism)/,
  );
  if (match && match[1] && match[1] !== "nba" && match[1] !== "common") {
    return match[1];
  }
  return null;
}

/**
 * Returns exact cached scrap Essence when scanned from Sorare's Set scrap page,
 * live tier-calibrated Essence from scanned peer cards of the same `gameplayTier` + edition,
 * or Sorare Set NBA's calibrated `gameplayTier` x edition payout curve (`isEstimated: true`).
 */
export function estimateScrapEssence(
  card: GalleryCard,
  exactScrapBySlug?: Record<string, number>,
  liveTierScrapMap?: Record<string, number>,
): { essence: number; isEstimated: boolean } {
  const exact = exactScrapBySlug?.[card.slug.toLowerCase()] ?? exactScrapBySlug?.[card.slug];
  if (typeof exact === "number" && Number.isFinite(exact) && exact > 0) {
    return { essence: Math.round(exact), isEstimated: false };
  }
  const rank = editionRank(card);
  const rawTier = card.gameplayTier?.trim().toUpperCase() ?? "";
  if (rawTier && liveTierScrapMap) {
    const liveCalibrated = liveTierScrapMap[`${rawTier}:${rank}`];
    if (typeof liveCalibrated === "number" && Number.isFinite(liveCalibrated) && liveCalibrated > 0) {
      return { essence: Math.round(liveCalibrated), isEstimated: false };
    }
  }
  let resolvedTier = rawTier && rawTier in GAMEPLAY_TIER_SCRAP_ESSENCE ? rawTier : "";
  if (!resolvedTier) {
    let stars = typeof card.starCost === "number" && card.starCost > 0 ? card.starCost : null;
    if (stars === null) {
      const ref = card.l10 ?? card.sorareClassicProjected ?? 15;
      stars = ref >= 42 ? 5 : ref >= 36 ? 4 : ref >= 29 ? 3 : ref >= 22 ? 2 : ref >= 16 ? 1.5 : 1;
    }
    resolvedTier = "DNP";
    for (const [minStars, tierName] of STAR_TIER_FALLBACK_GAMEPLAY_TIER) {
      if (stars >= minStars - 0.15) {
        resolvedTier = tierName;
        break;
      }
    }
  }
  const base = GAMEPLAY_TIER_SCRAP_ESSENCE[resolvedTier] ?? 5;
  return { essence: applyScrapEditionMultiplier(base, rank), isEstimated: true };
}

/** Set a Common card belongs to (e.g. "divination"), or null when Sorare does not say. */
function commonSetSlug(card: GalleryCard): string | null {
  if (card.rarity !== "common") return null;
  return card.cardSet?.slug?.trim().toLowerCase() || deriveSetSlugFromEdition(card.cardEditionName);
}

/**
 * Copies of a player from different Sets are not duplicates: cards of an ended Set cannot play in the
 * next one. When a player has several Sets, copies whose Set is unknown get no advice: nobody can
 * tell which Set they would be an extra copy in.
 */
function splitBySet(copies: GalleryCard[]): GalleryCard[][] {
  const bySet = new Map<string, GalleryCard[]>();
  for (const c of copies) {
    const slug = commonSetSlug(c);
    if (slug) bySet.set(slug, [...(bySet.get(slug) ?? []), c]);
  }
  return bySet.size > 1 ? [...bySet.values()] : [copies];
}

/** Set cards: highest numeric boost & edition tier first (Collection bonus). Pro cards: in-season and power first (lineup value). */
const betterCard = (a: GalleryCard, b: GalleryCard) => {
  const boostDiff = (b.powerMultiplier ?? 1) - (a.powerMultiplier ?? 1);
  const edition = editionRank(b) - editionRank(a);
  const play =
    Number(b.inSeasonEligible) - Number(a.inSeasonEligible) ||
    (Math.abs(boostDiff) > 1e-4 ? boostDiff : 0) ||
    (b.grade ?? 0) - (a.grade ?? 0);
  if (a.rarity === "common") {
    return (Math.abs(boostDiff) > 1e-4 ? boostDiff : 0) || edition || play;
  }
  return play || edition;
};

/**
 * Duplicate players per rarity (and per Set for Common cards):
 * - Always keeps Sealed, In-Lineup, Holo, and Legendary copies.
 * - Keeps Shiny copies by default, or up to `scrapExcessShinyCap` when explicitly opted in.
 * - Keeps `keepPerPlayer` Standard copies (only 1 of bench players when `smartStarterKeep` is enabled).
 * - Optionally counts Shiny / Holo / Legendary copies toward the keep cap (`countSpecialEditionsTowardKeep`).
 * - Holds extra copies of injured or young / rookie players (value / scrap value may rise).
 * - Flags remaining extras to sell (Pro, Instant Buy floor) or scrap for Set Essence.
 */
export function buildDuplicateAdvice(
  cards: GalleryCard[],
  options: {
    lineupPlayerSlugs?: Set<string>;
    currentLineups?: CurrentLineupEntry[];
    /** Copies to keep per player (default: Set 2, Pro 1). */
    keepPerPlayer?: number;
    injuriesByName?: Record<string, InjuryReportEntry>;
    /** Players this young or younger are held as upside (default 22). */
    youngMaxAge?: number;
    /** Exact per-card scrap Essence scanned from Sorare's Set scrap page (keyed by card slug). */
    exactScrapBySlug?: Record<string, number>;
    /** When true, Shiny / Holo / Legendary copies count toward the per-player keep quota. */
    countSpecialEditionsTowardKeep?: boolean;
    /** When true (Set mode), keeps `keepPerPlayer` copies of good players and only 1 of bench players. */
    smartStarterKeep?: boolean;
    /** Optional protective cap for Shiny copies (e.g. 2 -> flags 3rd+ Shiny for scrap). Null/undefined = never scrap Shiny. */
    scrapExcessShinyCap?: number | null;
    /** Preset strategy overriding default copy counts in Set mode. */
    keepStrategy?: SetKeepStrategy;
    /** Protect injured and DNP-tier-dropped stars from being scrapped at 5E-20E across all strategies (default true). */
    protectInjuredAndDepressed?: boolean;
    /**
     * Last game of the running Set, given only in its last week: waiting for a better rating makes no sense
     * then, but every version stays once, because the collection may count for the next Set.
     */
    setEndsAtMs?: number | null;
  } = {},
): DuplicateGroup[] {
  const inLineup = new Set((options.currentLineups ?? []).flatMap((l) => l.cardSlugs));
  const liveTierScrapMap = buildLiveTierScrapMap(cards, options.exactScrapBySlug);
  const groups = new Map<string, GalleryCard[]>();
  for (const c of cards) {
    const key = `${c.rarity}:${c.playerSlug}`;
    const list = groups.get(key);
    if (list) list.push(c);
    else groups.set(key, [c]);
  }

  const out: DuplicateGroup[] = [];
  for (const list of [...groups.values()].flatMap(splitBySet)) {
    if (list.length < 2) continue;
    const sorted = [...list].sort(betterCard);
    const first = sorted[0];
    const useful = options.lineupPlayerSlugs?.has(first.playerSlug) ?? false;
    const isStrongStarter =
      useful ||
      (typeof first.starCost === "number" && first.starCost >= 2.5) ||
      (typeof first.l10 === "number" && first.l10 >= 22);
    const defaultKeep = first.rarity === "common" ? 2 : 1;
    const baseKeepN = Math.max(1, options.keepPerPlayer ?? defaultKeep);
    const keepN =
      options.smartStarterKeep && first.rarity === "common"
        ? isStrongStarter
          ? baseKeepN
          : 1
        : baseKeepN;

    const injury = options.injuriesByName?.[normalizePlayerName(first.playerName)];
    const injured = injury !== undefined && injury.status !== "ACTIVE";
    const depressed = detectDepressedStarTier(first, injured);
    const ending = first.rarity === "common" && typeof options.setEndsAtMs === "number";
    // ESPN's day is the earliest one: back after the last game means no game in this Set.
    const backTooLate = ending && Date.parse(injury?.returnDate ?? "") > (options.setEndsAtMs ?? 0);
    const protectFromScrap =
      options.protectInjuredAndDepressed !== false && (injured || depressed !== null) && !backTooLate;
    const age = sorted.map((c) => c.playerAge).find((a): a is number => typeof a === "number") ?? null;
    const young =
      !ending &&
      ((age !== null && age <= (options.youngMaxAge ?? 22)) ||
        sorted.some((c) => c.cardEditionName === "rookie"));
    // Older seasons sell for less, so a price only counts for copies of the same season.
    const floorBySeason = new Map<number, number>();
    for (const c of [...sorted].reverse()) {
      if (typeof c.lowestAskCents === "number" && c.lowestAskCents > 0) floorBySeason.set(c.seasonYear, c.lowestAskCents);
    }
    const shinyCap =
      typeof options.scrapExcessShinyCap === "number" && options.scrapExcessShinyCap >= 1
        ? Math.floor(options.scrapExcessShinyCap)
        : null;

    let keptTowardQuota = 0;
    let shinyKept = 0;
    let usefulExtraKept = false;
    const strategy: SetKeepStrategy = options.keepStrategy ?? "smart_default";
    const totalPlayerCopies = sorted.length;
    let keptTotalCount = 0;
    const versionOf = (c: GalleryCard) => c.cardEditionName?.toLowerCase() || `rank-${editionRank(c)}`;
    const keptVersions = new Set<string>();

    const advice = sorted.map((card, cardIdx): DuplicateCardAdvice => {
      const remainingLater = totalPlayerCopies - 1 - cardIdx;
      const scrapInfo =
        card.rarity === "common"
          ? estimateScrapEssence(card, options.exactScrapBySlug, liveTierScrapMap)
          : null;
      const scrapEssence = scrapInfo ? scrapInfo.essence : null;
      const healthyScrapEssence =
        card.rarity === "common" && depressed !== null
          ? estimateHealthyScrapEssence(card, depressed.healthyStars)
          : null;
      const scrapEssenceEstimated = scrapInfo ? scrapInfo.isEstimated : false;
      const make = (action: DuplicateAction, reason: string): DuplicateCardAdvice => {
        if (ending && action === "scrap" && !keptVersions.has(versionOf(card))) {
          return make("keep", "Only copy of this version: may count for the next Set");
        }
        if (action === "keep" || action === "hold") {
          keptTotalCount += 1;
          keptVersions.add(versionOf(card));
        }
        return {
          card,
          action,
          reason,
          floorCents: action === "scrap" ? null : (floorBySeason.get(card.seasonYear) ?? null),
          scrapEssence,
          healthyScrapEssence,
          scrapEssenceEstimated,
        };
      };

      const makeHoldForInjuryOrDepressed = (): DuplicateCardAdvice => {
        if (depressed !== null && card.rarity === "common") {
          const hE = healthyScrapEssence ?? estimateHealthyScrapEssence(card, depressed.healthyStars);
          return make(
            "hold",
            `Injured / DNP tier drop (${depressed.liveStars}★ ${scrapEssence ?? 5}E now -> ~${hE}E at ~${depressed.healthyStars}★ healthy): hold until restored`,
          );
        }
        const lowTrap = card.rarity === "common" && (scrapEssence ?? 0) <= 20;
        return make(
          "hold",
          lowTrap
            ? `Injured (${injury?.status ?? "OUT"}) & <= 20E scrap trap: hold until healthy`
            : `Injured (${injury?.status ?? "OUT"}): hold until back and worth more`,
        );
      };

      if (card.sealed) return make("keep", "Sealed in your Vault");
      if (inLineup.has(card.slug) || (card.openedLineupIds?.length ?? 0) > 0) {
        if (options.countSpecialEditionsTowardKeep) keptTowardQuota += 1;
        return make("keep", "In a lineup");
      }

      const rank = editionRank(card);
      if (card.rarity === "common" && rank >= 5 && keptTotalCount > 0) {
        if (options.countSpecialEditionsTowardKeep) keptTowardQuota += 1;
        return make("hold", "High-tier special / +20% edition: protected from scrap");
      }
      const isBoostedFivePlus = (card.powerMultiplier ?? 1) >= 1.045 || rank >= 2;

      if (strategy === "keep_boosted_only") {
        if (rank >= 4) return make("keep", `${editionLabel(card)} edition`);
        if (isBoostedFivePlus) {
          const boostPct = Math.max(5, Math.round(((card.powerMultiplier ?? 1) - 1) * 100));
          return make("keep", `Boosted +${boostPct}% (${editionLabel(card)}) kept`);
        }
        // Always retain >= 1 copy per player so collection coverage is never lost.
        if (keptTotalCount === 0 && remainingLater === 0) {
          return make("keep", "Last copy kept for collection (+0% base)");
        }
        if (protectFromScrap) return makeHoldForInjuryOrDepressed();
        return card.rarity === "common"
          ? make("scrap", "Unboosted (+0%) extra: scrap for Set Essence")
          : make("sell", "Unboosted (+0%) extra");
      }

      if (strategy === "keep_one_best") {
        if (rank >= 4) {
          keptTowardQuota += 1;
          return make("keep", `${editionLabel(card)} edition`);
        }
        if (keptTotalCount === 0) {
          keptTowardQuota += 1;
          return make("keep", `Single best copy kept (${editionLabel(card)})`);
        }
        if (rank >= 3) {
          return make("keep", `${editionLabel(card)} edition (protected)`);
        }
        if (protectFromScrap) return makeHoldForInjuryOrDepressed();
        return card.rarity === "common"
          ? make("scrap", "Extra copy (Keep 1 Best mode)")
          : make("sell", "Extra copy (Keep 1 Best mode)");
      }

      if (rank >= 3) {
        // Never scrap Holo or Legendary copies.
        if (options.countSpecialEditionsTowardKeep) keptTowardQuota += 1;
        return make("keep", `${editionLabel(card)} edition`);
      }
      if (rank === 2) {
        // Shiny edition: protected by default; only flag above shinyCap when explicitly opted in.
        if (shinyCap === null || shinyKept < shinyCap) {
          shinyKept += 1;
          if (options.countSpecialEditionsTowardKeep) keptTowardQuota += 1;
          return make("keep", "Shiny edition");
        }
        if (protectFromScrap) return makeHoldForInjuryOrDepressed();
        if (young) {
          return make(
            "hold",
            `Young${age !== null ? ` (${age})` : ""} / rookie Shiny: hold for upside`,
          );
        }
        return card.rarity === "common"
          ? make("scrap", `Excess Shiny (above cap of ${shinyCap}): scrap for Set Essence`)
          : make("sell", `Excess Shiny (above cap of ${shinyCap})`);
      }

      if (keptTowardQuota < keepN) {
        keptTowardQuota += 1;
        return make(
          "keep",
          keptTowardQuota === 1
            ? "Best copy"
            : `Copy ${keptTowardQuota} of ${keepN} kept per player`,
        );
      }
      if (useful && !usefulExtraKept && keepN < 2 && !options.smartStarterKeep) {
        usefulExtraKept = true;
        return make("keep", "2nd copy of a lineup player (play two teams at once)");
      }
      if (protectFromScrap) return makeHoldForInjuryOrDepressed();
      if (young) {
        return make(
          "hold",
          `Young${age !== null ? ` (${age})` : ""} / rookie: value may rise, hold`,
        );
      }
      return card.rarity === "common"
        ? make("scrap", "Extra Standard copy: scrap for Set Essence")
        : make("sell", "Extra copy");
    });

    const flagged = advice.filter((a) => a.action === "sell" || a.action === "scrap");
    const scrapFlagged = advice.filter((a) => a.action === "scrap");
    const setSlug = sorted.map(commonSetSlug).find(Boolean) ?? null;
    const depressedTier =
      first.rarity === "common" && depressed !== null
        ? {
            liveStars: depressed.liveStars,
            healthyStars: depressed.healthyStars,
            liveEssence:
              advice.find((a) => editionRank(a.card) === 1)?.scrapEssence ??
              advice[0]?.scrapEssence ??
              5,
            healthyEssence: estimateHealthyScrapEssence(
              { ...first, cardEditionName: "standard", powerMultiplier: 1 },
              depressed.healthyStars,
            ),
            injured,
          }
        : null;

    out.push({
      playerSlug: first.playerSlug,
      playerName: first.playerName,
      rarity: first.rarity,
      cards: advice,
      extras: flagged.length,
      held: advice.filter((a) => a.action === "hold").length,
      sellValueCents: flagged.reduce((s, a) => s + (a.action === "sell" ? (a.floorCents ?? 0) : 0), 0),
      scrapEssenceTotal: scrapFlagged.reduce((s, a) => s + (a.scrapEssence ?? 0), 0),
      scrapEssenceHasEstimates: scrapFlagged.some((a) => a.scrapEssenceEstimated),
      setSlug,
      depressedTier,
    });
  }
  return out.sort(
    (a, b) =>
      b.scrapEssenceTotal - a.scrapEssenceTotal ||
      b.extras - a.extras ||
      b.held - a.held ||
      b.sellValueCents - a.sellValueCents ||
      a.playerName.localeCompare(b.playerName),
  );
}

/**
 * Copies held because Sorare lowered an injured player's rating for now, and what they scrap for once
 * it is back. Special editions are left out: they are never scrapped.
 */
export function summarizeInjuredHolds(groups: DuplicateGroup[]): { copies: number; healthyEssence: number } {
  const held = groups
    .filter((g) => g.depressedTier)
    .flatMap((g) => g.cards.filter((a) => a.action === "hold" && editionRank(a.card) < 5));
  return { copies: held.length, healthyEssence: held.reduce((s, a) => s + (a.healthyScrapEssence ?? 0), 0) };
}

/**
 * Target plan for the on-page scrap selector. The scrap page opens for one Set, so the
 * plan covers the Set with the most cards to scrap (plus cards whose Set is unknown).
 */
export function buildScrapHelperPlan(allGroups: DuplicateGroup[], activeSetSlug: string | null = null): ScrapHelperPlan {
  // Essence of an ended Set buys nothing, so its cards never lead the plan.
  const groups = allGroups.filter((g) => !activeSetSlug || g.setSlug === null || g.setSlug === activeSetSlug);
  const plans: Array<{ setSlug: string | null; target: ScrapTargetPlayer }> = [];
  const setCounts = new Map<string, number>();

  for (const g of groups) {
    if (g.rarity !== "common") continue;
    const toScrap = g.cards.filter(
      (a) =>
        a.action === "scrap" &&
        !a.card.sealed &&
        (a.card.openedLineupIds?.length ?? 0) === 0 &&
        editionRank(a.card) < 3,
    );
    if (toScrap.length === 0) continue;
    if (g.setSlug) {
      setCounts.set(g.setSlug, (setCounts.get(g.setSlug) ?? 0) + toScrap.length);
    }
    const pictureUuids = Array.from(
      new Set(
        toScrap
          .map((a) => {
            const url = a.card.pictureUrl ?? "";
            const m = url.match(/cardsamplepicture\/([0-9a-f-]{8,})/i);
            return m?.[1] ? m[1].toLowerCase() : null;
          })
          .filter((u): u is string => Boolean(u)),
      ),
    );
    plans.push({
      setSlug: g.setSlug,
      target: {
        playerSlug: g.playerSlug,
        playerName: g.playerName,
        count: toScrap.length,
        allowExcessShiny: toScrap.some((a) => editionRank(a.card) === 2),
        cardSlugs: toScrap.map((a) => a.card.slug),
        ...(pictureUuids.length > 0 ? { pictureUuids } : {}),
        estimatedEssence: toScrap.reduce((s, a) => s + (a.scrapEssence ?? 0), 0),
        hasEstimates: toScrap.some((a) => a.scrapEssenceEstimated),
      },
    });
  }

  let primarySetSlug: string | null = null;
  let bestCount = 0;
  for (const [slug, count] of setCounts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      primarySetSlug = slug;
    }
  }

  const targets = plans
    .filter((p) => p.setSlug === null || p.setSlug === primarySetSlug)
    .map((p) => p.target);

  return {
    targets,
    totalCards: targets.reduce((s, t) => s + t.count, 0),
    totalEssence: targets.reduce((s, t) => s + t.estimatedEssence, 0),
    hasEstimates: targets.some((t) => t.hasEstimates),
    primarySetSlug,
  };
}
