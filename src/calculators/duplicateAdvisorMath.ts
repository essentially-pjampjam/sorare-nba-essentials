import type {
  CurrentLineupEntry,
  GalleryCard,
  InjuryReportEntry,
  ScrapTargetPlayer,
} from "../shared/types";
import { normalizePlayerName } from "./lineupOptimizerMath";

/** hold = an extra copy worth keeping for now (injured or young / rookie: value may rise). */
export type DuplicateAction = "keep" | "hold" | "sell" | "scrap";

export interface DuplicateCardAdvice {
  card: GalleryCard;
  action: DuplicateAction;
  reason: string;
  /** Instant Buy floor for the player (cents), as a selling reference; never an auction price. */
  floorCents: number | null;
  /** Expected Set Essence returned when scrapping this Common copy (null for Pro cards). */
  scrapEssence: number | null;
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
}

export interface ScrapHelperPlan {
  targets: ScrapTargetPlayer[];
  totalCards: number;
  totalEssence: number;
  hasEstimates: boolean;
  primarySetSlug: string | null;
}

const STAR_TIER_ESTIMATED_SCRAP_ESSENCE: ReadonlyArray<[number, number]> = [
  [5, 500],
  [4.5, 340],
  [4, 240],
  [3.5, 160],
  [3, 110],
  [2.5, 70],
  [2, 45],
  [1.5, 30],
  [1, 20],
];

/** Legendary 4 > Holo 3 > Shiny 2 > Standard 1 (Set editions like `divination_shiny_base`). */
export function editionRank(card: GalleryCard): number {
  const e = (card.cardEditionName ?? "").toLowerCase();
  if (e.includes("legendary") || e.includes("mythic")) return 4;
  if (e.includes("holo")) return 3;
  if (e.includes("shiny")) return 2;
  return 1;
}

export function editionLabel(card: GalleryCard): string {
  const r = editionRank(card);
  if (r === 4) return "Legendary";
  if (r === 3) return "Holo";
  if (r === 2) return "Shiny";
  return "Standard";
}

/** Extracts the Set slug prefix from Sorare Set edition names like `divination_standard_base` -> `divination`. */
export function deriveSetSlugFromEdition(editionName?: string | null): string | null {
  if (!editionName) return null;
  const clean = editionName.trim().toLowerCase();
  const match = clean.match(/^([a-z0-9-]+)_(?:standard|shiny|holo|legendary|base|foil|prism)/);
  if (match && match[1] && match[1] !== "nba" && match[1] !== "common") {
    return match[1];
  }
  return null;
}

/**
 * Returns exact cached scrap Essence when scanned from Sorare's Set scrap page,
 * or a star-tier fallback estimate clearly flagged with `isEstimated: true`.
 */
export function estimateScrapEssence(
  card: GalleryCard,
  exactScrapBySlug?: Record<string, number>,
): { essence: number; isEstimated: boolean } {
  const exact = exactScrapBySlug?.[card.slug.toLowerCase()] ?? exactScrapBySlug?.[card.slug];
  if (typeof exact === "number" && Number.isFinite(exact) && exact > 0) {
    return { essence: Math.round(exact), isEstimated: false };
  }
  let stars = typeof card.starCost === "number" && card.starCost > 0 ? card.starCost : null;
  if (stars === null) {
    const ref = card.l10 ?? card.sorareClassicProjected ?? 15;
    stars = ref >= 42 ? 5 : ref >= 36 ? 4 : ref >= 29 ? 3 : ref >= 22 ? 2 : ref >= 16 ? 1.5 : 1;
  }
  let base = 20;
  for (const [tier, ess] of STAR_TIER_ESTIMATED_SCRAP_ESSENCE) {
    if (stars >= tier - 0.15) {
      base = ess;
      break;
    }
  }
  const rank = editionRank(card);
  const mult = rank >= 3 ? 2 : rank === 2 ? 1.5 : 1;
  return { essence: Math.round(base * mult), isEstimated: true };
}

/** Set cards: best edition first (Collection bonus). Pro cards: in-season and power first (lineup value). */
const betterCard = (a: GalleryCard, b: GalleryCard) => {
  const edition = editionRank(b) - editionRank(a);
  const play =
    Number(b.inSeasonEligible) - Number(a.inSeasonEligible) ||
    (b.powerMultiplier ?? 1) - (a.powerMultiplier ?? 1) ||
    (b.grade ?? 0) - (a.grade ?? 0);
  return a.rarity === "common" ? edition || play : play || edition;
};

/**
 * Duplicate players per rarity:
 * - Always keeps Sealed, In-Lineup, Holo, and Legendary copies.
 * - Keeps Shiny copies by default, or up to `scrapExcessShinyCap` when explicitly opted in.
 * - Keeps `keepPerPlayer` Standard copies (or smart starter-aware 2 for starters / 1 for bench when `smartStarterKeep` is enabled).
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
    /** When true (Set mode), keeps 2 copies for strong/starter players and 1 copy for ordinary/bench players. */
    smartStarterKeep?: boolean;
    /** Optional protective cap for Shiny copies (e.g. 2 -> flags 3rd+ Shiny for scrap). Null/undefined = never scrap Shiny. */
    scrapExcessShinyCap?: number | null;
    /** When true, skips holding/scrapping low-value (<=20E) injured cards separately with a clear trap warning. */
    skipLowValueInjured?: boolean;
  } = {},
): DuplicateGroup[] {
  const inLineup = new Set((options.currentLineups ?? []).flatMap((l) => l.cardSlugs));
  const groups = new Map<string, GalleryCard[]>();
  for (const c of cards) {
    const key = `${c.rarity}:${c.playerSlug}`;
    const list = groups.get(key);
    if (list) list.push(c);
    else groups.set(key, [c]);
  }

  const out: DuplicateGroup[] = [];
  for (const list of groups.values()) {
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
        ? Math.min(baseKeepN, isStrongStarter ? 2 : 1)
        : baseKeepN;

    const injury = options.injuriesByName?.[normalizePlayerName(first.playerName)];
    const injured = injury !== undefined && injury.status !== "ACTIVE";
    const age = sorted.map((c) => c.playerAge).find((a): a is number => typeof a === "number") ?? null;
    const young =
      (age !== null && age <= (options.youngMaxAge ?? 22)) ||
      sorted.some((c) => c.cardEditionName === "rookie");
    const floor =
      sorted.map((c) => c.lowestAskCents).find((v): v is number => typeof v === "number" && v > 0) ??
      null;
    const shinyCap =
      typeof options.scrapExcessShinyCap === "number" && options.scrapExcessShinyCap >= 1
        ? Math.floor(options.scrapExcessShinyCap)
        : null;

    let keptTowardQuota = 0;
    let shinyKept = 0;
    let usefulExtraKept = false;

    const advice = sorted.map((card): DuplicateCardAdvice => {
      const scrapInfo =
        card.rarity === "common" ? estimateScrapEssence(card, options.exactScrapBySlug) : null;
      const scrapEssence = scrapInfo ? scrapInfo.essence : null;
      const scrapEssenceEstimated = scrapInfo ? scrapInfo.isEstimated : false;
      const make = (action: DuplicateAction, reason: string): DuplicateCardAdvice => ({
        card,
        action,
        reason,
        floorCents: action === "scrap" ? null : floor,
        scrapEssence,
        scrapEssenceEstimated,
      });

      if (card.sealed) return make("keep", "Sealed in your Vault");
      if (inLineup.has(card.slug) || (card.openedLineupIds?.length ?? 0) > 0) {
        if (options.countSpecialEditionsTowardKeep) keptTowardQuota += 1;
        return make("keep", "In a lineup");
      }

      const rank = editionRank(card);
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
        if (injured) {
          return make("hold", `Injured (${injury?.status ?? "OUT"}): hold Shiny until value recovers`);
        }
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
      if (injured) {
        const lowTrap = card.rarity === "common" && (scrapEssence ?? 0) <= 20;
        return make(
          "hold",
          lowTrap
            ? `Injured (${injury?.status ?? "OUT"}) & <= 20E scrap trap: hold until healthy`
            : `Injured (${injury?.status ?? "OUT"}): hold until back and worth more`,
        );
      }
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
    const setSlug =
      first.rarity === "common"
        ? sorted.map((c) => deriveSetSlugFromEdition(c.cardEditionName)).find(Boolean) ?? null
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

/** Builds the verified safe target plan for the on-page Set Semi-Auto Scrap Selector. */
export function buildScrapHelperPlan(groups: DuplicateGroup[]): ScrapHelperPlan {
  const targets: ScrapTargetPlayer[] = [];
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
    targets.push({
      playerSlug: g.playerSlug,
      playerName: g.playerName,
      count: toScrap.length,
      allowExcessShiny: toScrap.some((a) => editionRank(a.card) === 2),
      cardSlugs: toScrap.map((a) => a.card.slug),
      estimatedEssence: toScrap.reduce((s, a) => s + (a.scrapEssence ?? 0), 0),
      hasEstimates: toScrap.some((a) => a.scrapEssenceEstimated),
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

  return {
    targets,
    totalCards: targets.reduce((s, t) => s + t.count, 0),
    totalEssence: targets.reduce((s, t) => s + t.estimatedEssence, 0),
    hasEstimates: targets.some((t) => t.hasEstimates),
    primarySetSlug,
  };
}
