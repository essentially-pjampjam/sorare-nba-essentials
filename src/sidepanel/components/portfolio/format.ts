import type { CardAcquisitionType, Currency, Rarity } from "../../../shared/types";
import { formatMoney } from "../../utils/format";

export const RARITY_LOOK: Record<Rarity, { label: string; dot: string }> = {
  limited: { label: "Limited", dot: "bg-amber-400" },
  rare: { label: "Rare", dot: "bg-rose-400" },
  super_rare: { label: "Super Rare", dot: "bg-sky-400" },
  unique: { label: "Unique", dot: "bg-violet-400" },
};

export const GOT_LABELS: Record<CardAcquisitionType, string> = {
  auction: "Auction",
  instant_buy: "Bought",
  trade: "Trade",
  reward: "Reward",
  craft: "Crafted",
  unknown: "Unknown",
};

/** "24 Nov", with the year when it is not the current one. */
export function formatDay(ms: number, nowMs: number): string {
  const d = new Date(ms);
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() !== new Date(nowMs).getFullYear() ? { year: "numeric" } : {}),
  });
}

/** "24 Nov, 14:05" */
export function formatDayTime(ms: number, nowMs: number): string {
  const time = new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${formatDay(ms, nowMs)}, ${time}`;
}

export function formatAge(ms: number, nowMs: number): string {
  const minutes = Math.max(0, Math.floor((nowMs - ms) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

/** Money with the sign in front: "+€5.00", "-€5.00". */
export function formatSignedMoney(cents: number, currency: Currency): string {
  const sign = cents > 0 ? "+" : cents < 0 ? "-" : "";
  return `${sign}${formatMoney(Math.abs(cents), currency)}`;
}

export function formatSignedPct(pct: number): string {
  return `${pct > 0 ? "+" : ""}${pct}%`;
}

/** Green for a gain, red for a loss, grey for zero or unknown. The sign always says it too. */
export function gainClass(cents: number | null): string {
  if (cents === null || cents === 0) return "text-slate-300";
  return cents > 0 ? "text-emerald-300" : "text-rose-300";
}

export function countCards(n: number): string {
  return `${n} card${n === 1 ? "" : "s"}`;
}
