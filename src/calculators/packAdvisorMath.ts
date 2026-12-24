import type { PackTierOdds } from "../shared/types";

/** Stars per Sorare Set gameplay tier (Reserve 1★ ... Icon / GOAT 5★). */
export function tierStars(tier: string): number {
  const t = tier.toUpperCase();
  const plus = t.endsWith("_PLUS") ? 0.5 : 0;
  if (t.startsWith("GOAT") || t.startsWith("ICON")) return 5;
  if (t.startsWith("STAR")) return 4 + plus;
  if (t.startsWith("IMPACT") || t.startsWith("KEY")) return 3 + plus;
  if (t.startsWith("ROSTER")) return 2 + plus;
  if (t.startsWith("RESERVE") || t.startsWith("DNP")) return 1 + plus;
  return 0;
}

/** P(a slot gives a card of at least `minStars`). */
export function slotChanceAtLeast(slot: PackTierOdds[], minStars: number): number {
  return slot.filter((o) => tierStars(o.tier) >= minStars).reduce((s, o) => s + o.basisPoints, 0) / 10_000;
}
