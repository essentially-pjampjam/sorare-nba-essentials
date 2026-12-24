import type { CurrentLineupEntry, GalleryCard } from "../shared/types";
import { resolveSyncedLineupCardSlugs } from "./lineupOptimizerMath";
import {
  SEALABLE_RARITIES,
  unsealCooldownDays,
  estimateSealingPoints,
} from "./sealingPoints";

export {
  SEALING_POINT_TIERS,
  unsealCooldownDays,
  estimateSealingPoints,
} from "./sealingPoints";
export type { SealingPointsEstimate } from "./sealingPoints";

export interface SealCandidateEvaluation {
  cardSlug: string;
  playerName: string;
  rarity: GalleryCard["rarity"];
  tier: string;
  sealingPoints: number;
  /** A better copy of the same player in the same scarcity is kept playable. */
  isDuplicate: boolean;
  /** In an open/synced lineup or currently listed for sale (sealing would cancel/delist). */
  isLockedOrListed: boolean;
  /** Higher = better seal candidate. */
  score: number;
  reason: string;
  warnings: string[];
}

function keeperRank(c: GalleryCard): number {
  return (c.inSeasonEligible ? 1000 : 0) + c.powerMultiplier * 100 + (c.l10 ?? 0);
}

/**
 * Ranks the manager's unsealed Limited+ cards by how sensible they are to seal: spare
 * duplicates and low-value bench cards first; In-Season starters and cards in open
 * lineups or on the market last. Already-sealed and Common cards are left out.
 */
export function evaluateSealCandidates(
  cards: GalleryCard[],
  options: { currentLineups?: CurrentLineupEntry[]; lockedCardSlugs?: string[] } = {},
): SealCandidateEvaluation[] {
  const sealable = cards.filter((c) => !c.sealed && SEALABLE_RARITIES.has(c.rarity));
  if (sealable.length === 0) return [];

  const syncedLocked = new Set([
    ...resolveSyncedLineupCardSlugs(options.currentLineups ?? [], cards),
    ...(options.lockedCardSlugs ?? []),
  ]);

  const keeperByGroup = new Map<string, GalleryCard>();
  const groupSize = new Map<string, number>();
  for (const c of sealable) {
    const key = `${c.playerSlug}|${c.rarity}`;
    groupSize.set(key, (groupSize.get(key) ?? 0) + 1);
    const keeper = keeperByGroup.get(key);
    if (!keeper || keeperRank(c) > keeperRank(keeper)) keeperByGroup.set(key, c);
  }

  const evaluations = sealable.map((c): SealCandidateEvaluation => {
    const key = `${c.playerSlug}|${c.rarity}`;
    const isDuplicate = (groupSize.get(key) ?? 0) > 1 && keeperByGroup.get(key)?.slug !== c.slug;
    const openLineups = c.openedLineupIds?.length ?? 0;
    const inLineup = openLineups > 0 || syncedLocked.has(c.slug);
    const isListed = Boolean(c.lowestAskCardSlug) && c.lowestAskCardSlug === c.slug;
    const isLockedOrListed = inLineup || isListed;
    const est = estimateSealingPoints(c);
    const l10 = c.l10 ?? 0;

    let score = 50;
    if (isDuplicate) score += 30;
    if (isLockedOrListed) score -= 60;
    if (c.inSeasonEligible) score -= 20;
    score -= Math.min(40, l10);
    score += est.tierIndex * 4;
    score = Math.round(score * 10) / 10;

    const warnings = [
      "Sealing locks the card: it can't be sold, traded or played while sealed.",
      `Max 1 unseal per scarcity every ${unsealCooldownDays()} days (${unsealCooldownDays()}-day cooldown); unsealing removes its Sealing Points.`,
      "Any live market listing of this card is delisted when you seal it.",
      "Sealing a card that sits in an upcoming or live lineup cancels that lineup.",
    ];
    if (inLineup) {
      warnings.push(
        `Sealing cancels the upcoming/live lineup${openLineups > 1 ? `s (${openLineups})` : ""} that use this card.`,
      );
    }
    if (isListed) warnings.push("This card is listed for sale right now: sealing delists it.");

    const reasons: string[] = [];
    if (isDuplicate) reasons.push("spare copy: a better copy of this player stays playable");
    if (c.inSeasonEligible) reasons.push("In-Season eligible, still useful in lineups");
    if (l10 > 0 && l10 < 20) reasons.push(`low current form (L10 ${l10.toFixed(1)})`);
    if (l10 >= 30) reasons.push(`strong starter (L10 ${l10.toFixed(1)})`);
    if (isLockedOrListed) reasons.push(inLineup ? "in an open lineup" : "listed for sale");
    const reason = `${est.sealingPoints} SP ${est.tier.includes("live") || est.tier === "Live" ? "" : "est. "}(${c.rarity.replace("_", " ")} Vault)${reasons.length ? `: ${reasons.join(", ")}` : ""}.`;

    return {
      cardSlug: c.slug,
      playerName: c.playerName,
      rarity: c.rarity,
      tier: est.tier,
      sealingPoints: est.sealingPoints,
      isDuplicate,
      isLockedOrListed,
      score,
      reason,
      warnings,
    };
  });

  return evaluations.sort((a, b) => b.score - a.score || b.sealingPoints - a.sealingPoints);
}

export interface SealedBaselineEntry {
  sp: number;
  recordedAt: number;
  /**
   * "unsealed" = points seen while the card was still playable. "sealed" = that reading was taken
   * just before sealing, so it is what the Vault gave. Entries of older versions have no state:
   * they were read after sealing and say nothing about that.
   */
  state?: "unsealed" | "sealed";
  /** The sealing this entry belongs to (`Card.sealedAt`). */
  sealedAt?: string;
}

export type SealedBaselineMap = Record<string, SealedBaselineEntry>;

export interface UnsealResealOpportunity {
  cardSlug: string;
  playerName: string;
  rarity: GalleryCard["rarity"];
  baselineSp: number;
  liveSp: number;
  netSpGain: number;
  canUnsealNow: boolean;
  cooldownDaysLeft: number;
  unsealableAt: string | null;
  status: "PROFIT_READY" | "PROFIT_COOLDOWN";
}

/** Points can change between games: only a reading this short before sealing counts. */
const MAX_AGE_AT_SEALING_MS = 24 * 3_600_000;

/**
 * Updates the saved Sealing Points per card. Unsealed cards get today's points; when such a card is
 * sealed within a day, those points become its known value at sealing. Cards missing from the list
 * keep their entry: the gallery can be loaded in part.
 */
export function mergeSealedBaselineSnapshots(
  existing: SealedBaselineMap,
  cards: GalleryCard[],
  nowMs: number = Date.now(),
): SealedBaselineMap {
  const next: SealedBaselineMap = {};
  for (const [slug, entry] of Object.entries(existing)) {
    const isOldReading = entry.state === "unsealed" && nowMs - entry.recordedAt > 30 * MAX_AGE_AT_SEALING_MS;
    if (entry.state && !isOldReading) next[slug] = entry;
  }
  for (const c of cards) {
    if (!SEALABLE_RARITIES.has(c.rarity)) continue;
    if (!c.sealed) {
      if (typeof c.sealingPoints === "number" && c.sealingPoints > 0) {
        next[c.slug] = { sp: c.sealingPoints, recordedAt: nowMs, state: "unsealed" };
      } else {
        delete next[c.slug];
      }
      continue;
    }
    const entry = next[c.slug];
    // A seal just seen on the page has no time yet: decide when Sorare gives it.
    if (!entry || !c.sealedAt) continue;
    if (entry.state === "sealed") {
      if (entry.sealedAt !== c.sealedAt) delete next[c.slug];
      continue;
    }
    const ageMs = Date.parse(c.sealedAt) - entry.recordedAt;
    if (ageMs >= 0 && ageMs <= MAX_AGE_AT_SEALING_MS) {
      next[c.slug] = { ...entry, state: "sealed", sealedAt: c.sealedAt };
    } else {
      delete next[c.slug];
    }
  }
  return next;
}

/**
 * Sealed cards that are worth more Sealing Points now than when they were sealed. Cards whose
 * points at sealing are unknown are left out: a gain for them would be a guess.
 */
export function evaluateUnsealResealOpportunities(
  cards: GalleryCard[],
  baselines: SealedBaselineMap,
  nowMs: number = Date.now(),
): UnsealResealOpportunity[] {
  const out: UnsealResealOpportunity[] = [];
  for (const c of cards) {
    if (!c.sealed || !SEALABLE_RARITIES.has(c.rarity)) continue;
    const liveSp = typeof c.sealingPoints === "number" && c.sealingPoints > 0 ? c.sealingPoints : 0;
    const base = baselines[c.slug];
    if (base?.state !== "sealed") continue;

    const netSpGain = liveSp - base.sp;
    if (netSpGain <= 0) continue;
    const unsealMs = c.unsealableAt ? Date.parse(c.unsealableAt) : NaN;
    const canUnsealNow = !Number.isFinite(unsealMs) || unsealMs <= nowMs;
    const cooldownDaysLeft = canUnsealNow
      ? 0
      : Math.max(1, Math.ceil((unsealMs - nowMs) / 86_400_000));

    const status = canUnsealNow ? "PROFIT_READY" : "PROFIT_COOLDOWN";

    out.push({
      cardSlug: c.slug,
      playerName: c.playerName,
      rarity: c.rarity,
      baselineSp: base.sp,
      liveSp,
      netSpGain,
      canUnsealNow,
      cooldownDaysLeft,
      unsealableAt: c.unsealableAt ?? null,
      status,
    });
  }

  return out.sort((a, b) => {
    const rank = (s: UnsealResealOpportunity["status"]) => (s === "PROFIT_READY" ? 0 : 1);
    if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
    return b.netSpGain - a.netSpGain;
  });
}
