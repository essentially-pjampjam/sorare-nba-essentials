import type { PackTierOdds, SetPackAdvisorData, SetPackInfo, SetShopStatus, UserSettings } from "../shared/types";
import { slotChanceAtLeast, tierStars } from "./packAdvisorMath";

/** A shop pack with everything needed to compare it. */
export interface ShopPack extends SetPackInfo {
  /** Title as the open Sorare page shows it (Sorare translates it), when it was read there. */
  pageTitle: string | null;
  /** Sorare already shows this pack but sells it only from this date on. */
  startsAt?: string | null;
  /** How many this manager can still buy; null = no limit. */
  buysLeft: number | null;
  /** Special versions this pack can turn into, most likely first. */
  boosted: Array<{ title: string; pct: number }>;
  /** When these odds were loaded; null when there are none. */
  oddsAt: number | null;
  /** Per card slot: chance (0 to 1) of a player missing in the Set collections. */
  missingBySlot: number[] | null;
}

export interface SetShopData extends SetPackAdvisorData {
  packs: ShopPack[];
  gems: number | null;
  essence: number | null;
  /** Players still missing in the Set collections; null when not known. */
  missingCount: number | null;
  /** Last game of the running Set; its packs are worth little after that. */
  setEndMs?: number | null;
  /** Signed in with Sorare or an API key: only then Sorare gives the odds per card. */
  signedIn: boolean;
}

/** New balances and shop progress from storage, put into shop data that is already on screen. */
export function applyStorageChange(shop: SetShopData, changes: Record<string, { newValue?: unknown }>): SetShopData {
  const settings = changes.jamassist_settings_v2?.newValue as Partial<UserSettings> | undefined;
  const status = changes.set_shop_status_v1?.newValue as SetShopStatus | undefined;
  return {
    ...shop,
    gems: settings?.walletBalance?.gemsAmount ?? shop.gems,
    essence: settings?.commonEssence ?? shop.essence,
    shopStatus: status ?? shop.shopStatus,
  };
}

/** A pack the manager already has and is about to open. */
export interface OwnedPackData {
  pack: ShopPack;
  missingCount: number | null;
  signedIn: boolean;
}

export type PackGoal = "lineups" | "collections";
export type PackCurrency = "COMMON_GEM" | "COMMON_ESSENCE";

/** Chances are 0 to 1. */
export interface PackNumbers {
  chance3: number;
  chance4: number;
  chance5: number;
  /** Average number of cards. */
  avg3: number;
  avg4: number;
  avg5: number;
  missing: number | null;
}

export interface PackPlan {
  items: Array<{ pack: ShopPack; count: number }>;
  spent: number;
  totals: PackNumbers;
}

const atLeastOne = (chances: number[]) => 1 - chances.reduce((miss, p) => miss * (1 - Math.min(1, Math.max(0, p))), 1);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** False when the odds of any card are not known: half the odds would look like a weak pack. */
export const hasAllOdds = (pack: Pick<SetPackInfo, "slots" | "cardsCount">) => pack.slots.length > 0 && pack.slots.length >= pack.cardsCount;

export function packNumbers(pack: ShopPack): PackNumbers | null {
  if (!hasAllOdds(pack)) return null;
  const at = (stars: number) => pack.slots.map((s) => slotChanceAtLeast(s, stars));
  return {
    chance3: atLeastOne(at(3)),
    chance4: atLeastOne(at(4)),
    chance5: atLeastOne(at(5)),
    avg3: sum(at(3)),
    avg4: sum(at(4)),
    avg5: sum(at(5)),
    missing: pack.missingBySlot && pack.missingBySlot.length === pack.slots.length ? atLeastOne(pack.missingBySlot) : null,
  };
}

function planTotals(items: PackPlan["items"]): PackNumbers {
  const parts = items.flatMap(({ pack, count }) => {
    const n = packNumbers(pack);
    return n ? [{ n, count }] : [];
  });
  const chance = (pick: (n: PackNumbers) => number) => 1 - parts.reduce((miss, { n, count }) => miss * (1 - pick(n)) ** count, 1);
  const avg = (pick: (n: PackNumbers) => number) => sum(parts.map(({ n, count }) => pick(n) * count));
  return {
    chance3: chance((n) => n.chance3),
    chance4: chance((n) => n.chance4),
    chance5: chance((n) => n.chance5),
    avg3: avg((n) => n.avg3),
    avg4: avg((n) => n.avg4),
    avg5: avg((n) => n.avg5),
    missing: parts.length > 0 && parts.every(({ n }) => n.missing !== null) ? chance((n) => n.missing ?? 0) : null,
  };
}

/** Announced by Sorare, but not for sale yet. */
export const isComing = (pack: ShopPack, nowMs: number): boolean => Boolean(pack.startsAt) && Date.parse(pack.startsAt ?? "") > nowMs;

const stillOffered = (pack: ShopPack, nowMs: number) =>
  pack.price > 0 && pack.buysLeft !== 0 && !(Date.parse(pack.endDate ?? "") <= nowMs);

export const canBuy = (pack: ShopPack, nowMs: number): boolean => stillOffered(pack, nowMs) && !isComing(pack, nowMs);

/** What one pack adds to a goal. Both parts simply add up over several packs. */
function goalPoints(pack: ShopPack, goal: PackGoal): [number, number] | null {
  const n = packNumbers(pack);
  if (!n) return null;
  if (goal === "lineups") return [n.avg4, n.avg5];
  if (n.missing === null) return null;
  return [-Math.log(1 - Math.min(n.missing, 0.999999)), n.avg4];
}

const EPS = 1e-9;
/** Enough for 50,000 gems or 5 million Essence at today's prices; keeps an odd price from costing seconds. */
const MAX_STEPS = 5000;
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** The best way to spend a balance of one currency on packs, never above a pack's limit. Null when nothing can be compared. */
export function bestUse(packs: ShopPack[], currency: PackCurrency, balance: number, goal: PackGoal, nowMs: number): PackPlan | null {
  const options = packs.flatMap((pack) => {
    const points = pack.currency === currency && pack.price <= balance && canBuy(pack, nowMs) ? goalPoints(pack, goal) : null;
    return points && points[0] > 0 ? [{ pack, points }] : [];
  });
  if (options.length === 0) return null;
  const unit = options.map((o) => o.pack.price).reduce(gcd);
  const steps = Math.min(MAX_STEPS, Math.floor(balance / unit));
  interface Best {
    score: [number, number];
    spent: number;
    counts: number[];
  }
  // Sorare's prices are whole numbers, so the best result per amount can be built up step by step.
  const best: Best[] = Array.from({ length: steps + 1 }, () => ({ score: [0, 0], spent: 0, counts: options.map(() => 0) }));
  const better = (a: Best, b: Best) => {
    if (Math.abs(a.score[0] - b.score[0]) > EPS) return a.score[0] > b.score[0];
    if (Math.abs(a.score[1] - b.score[1]) > EPS) return a.score[1] > b.score[1];
    return a.spent < b.spent;
  };
  options.forEach(({ pack, points }, i) => {
    const cost = pack.price / unit;
    const tryAt = (step: number) => {
      const from = best[step - cost];
      const next: Best = {
        score: [from.score[0] + points[0], from.score[1] + points[1]],
        spent: from.spent + pack.price,
        counts: from.counts.map((c, k) => (k === i ? c + 1 : c)),
      };
      if (better(next, best[step])) best[step] = next;
    };
    if (pack.buysLeft === null) {
      for (let step = cost; step <= steps; step += 1) tryAt(step);
    } else {
      // Going down uses each copy once.
      for (let copy = 0; copy < Math.min(pack.buysLeft, Math.floor(steps / cost)); copy += 1) {
        for (let step = steps; step >= cost; step -= 1) tryAt(step);
      }
    }
  });
  const winner = best[steps];
  const items = options
    .map(({ pack }, i) => ({ pack, count: winner.counts[i] }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.pack.price * b.count - a.pack.price * a.count);
  return items.length > 0 ? { items, spent: winner.spent, totals: planTotals(items) } : null;
}

/** "1 Gold + 2 Silver" */
export const planText = (plan: PackPlan) => plan.items.map((i) => `${i.count} ${i.pack.title}`).join(" + ");

/** The one pack that gets the "Best pick" mark: the main part of the best use of the gems. */
export function bestPick(data: SetShopData, nowMs: number): ShopPack | null {
  return data.gems === null ? null : (bestUse(data.packs, "COMMON_GEM", data.gems, "lineups", nowMs)?.items[0]?.pack ?? null);
}

/** Nobody saves up for a pack that is gone tomorrow. */
const SAVE_MIN_MS = 24 * 3600_000;
/** In the last week of a Set its cards have few games left, so saving up for them makes no sense. */
const SAVE_BEFORE_SET_END_MS = 7 * SAVE_MIN_MS;
/** Waiting has to bring at least this much more per gem (0.05 = 5%). */
const SAVE_MIN_GAIN = 0.05;

export interface SavingTarget {
  pack: ShopPack;
  /** Gems still missing. */
  need: number;
  /** How many more 4 star cards per gem than the best pack affordable now (0.23 = 23%); null when none is affordable. */
  gain: number | null;
}

/** A pack that costs more gems than there are now, but gives more 4 star cards per gem than anything affordable. */
export function savingTarget(data: SetShopData, nowMs: number): SavingTarget | null {
  const { gems } = data;
  if (gems === null) return null;
  if (typeof data.setEndMs === "number" && data.setEndMs - nowMs < SAVE_BEFORE_SET_END_MS) return null;
  const rated = data.packs.flatMap((pack) => {
    const n = pack.currency === "COMMON_GEM" && stillOffered(pack, nowMs) ? packNumbers(pack) : null;
    return n && n.avg4 > 0 ? [{ pack, rate: n.avg4 / pack.price }] : [];
  });
  const now = Math.max(0, ...rated.filter((r) => r.pack.price <= gems && canBuy(r.pack, nowMs)).map((r) => r.rate));
  const top = rated
    .filter((r) => r.pack.price > gems && !(Date.parse(r.pack.endDate ?? "") - nowMs < SAVE_MIN_MS))
    .sort((a, b) => b.rate - a.rate || a.pack.price - b.pack.price)[0];
  if (!top || top.rate < now * (1 + SAVE_MIN_GAIN)) return null;
  return { pack: top.pack, need: top.pack.price - gems, gain: now > 0 ? top.rate / now - 1 : null };
}

/** "3d", "12h" or "under 1h" until a date; null without a date or when it has passed. */
function leftText(iso: string | null | undefined, nowMs: number): string | null {
  const hours = (Date.parse(iso ?? "") - nowMs) / 3600_000;
  if (!(hours > 0)) return null;
  return hours >= 24 ? `${Math.floor(hours / 24)}d` : hours >= 1 ? `${Math.floor(hours)}h` : "under 1h";
}

/** "opens in 2d" or "ends in 12h" */
export function packTiming(pack: ShopPack, nowMs: number): string | null {
  if (isComing(pack, nowMs)) return `opens in ${leftText(pack.startsAt, nowMs)}`;
  const left = leftText(pack.endDate, nowMs);
  return left ? `ends in ${left}` : null;
}

/** "Gold (50 gems) gives 23% more 4 star cards per gem. 40 gems to go." */
export function savingText(data: SetShopData, nowMs: number): string | null {
  const target = savingTarget(data, nowMs);
  if (!target) return null;
  const { pack, need, gain } = target;
  const timing = packTiming(pack, nowMs);
  const what = `${pack.pageTitle ?? pack.title} (${priceText(pack.price, pack.currency)}${timing ? `, ${timing}` : ""})`;
  const why = gain === null ? "gives the most 4★ cards per gem" : `gives ${Math.round(gain * 100)}% more 4★ cards per gem`;
  return `${what} ${why}. ${priceText(need, pack.currency)} to go.`;
}

/** Two packs count as the same when both star chances differ by less than this (0.02 = 2 points). */
const SAME_WITHIN = 0.02;

/** The regular pack that a special pack is really like: same currency, closest chances. */
export function closestRegularPack(pack: ShopPack, packs: ShopPack[]): { pack: ShopPack; same: boolean } | null {
  const own = packNumbers(pack);
  if (!own) return null;
  const ranked = packs
    .flatMap((p) => {
      const n = p.slug !== pack.slug && !p.special && p.category !== "LIVE_TODAY" && p.currency === pack.currency ? packNumbers(p) : null;
      return n ? [{ pack: p, gap: Math.max(Math.abs(n.chance4 - own.chance4), Math.abs(n.chance5 - own.chance5)) }] : [];
    })
    .sort((a, b) => a.gap - b.gap);
  return ranked[0] ? { pack: ranked[0].pack, same: ranked[0].gap < SAME_WITHIN } : null;
}

/** 0.755 -> "76%", 0.004 -> "0.4%". Never "0%" or "100%" for something that is not certain. */
export function pctText(chance: number): string {
  const pct = chance * 100;
  if (pct <= 0) return "0%";
  if (pct < 0.1) return "under 0.1%";
  if (pct < 10) return `${Math.round(pct * 10) / 10}%`;
  if (pct > 99 && pct < 100) return "over 99%";
  return `${Math.round(pct)}%`;
}

const unitName = (currency: string) => (currency === "COMMON_ESSENCE" ? "Essence" : "gems");
export const priceText = (amount: number, currency: string) => `${amount.toLocaleString("en-US")} ${unitName(currency)}`;

/** "Slot 5 Christmas Games Solstice (25% Bonus)" -> "Christmas Games Solstice (+25% score)" */
export function boostedName(title: string): string {
  return title
    .replace(/^slot\s+\d+\s+/i, "")
    .replace(/\(\+?(\d+)%\s*(?:scoring\s+)?bonus\)/i, "(+$1% score)")
    .replace(/^full\s+/i, "all ")
    .trim();
}

export interface PackSlotRow {
  name: string;
  likely: string;
  chance3: string;
  chance4: string;
}

function likelyStars(slot: PackTierOdds[]): string {
  const top = slot.reduce<PackTierOdds | null>((best, o) => (best === null || o.basisPoints > best.basisPoints ? o : best), null);
  return top ? `${tierStars(top.tier)}★` : "";
}

/** Everything the pane next to the buy button says, ready to print. */
export interface PackPaneView {
  title: string;
  price: string;
  verdict: string;
  bestPick: boolean;
  /** The pack's own three numbers; empty without odds. */
  numbers: Array<{ value: string; label: string }>;
  special: string | null;
  specialNote: string | null;
  /** The pack that is better when the manager saves gems first. */
  saving: string | null;
  together: string | null;
  bronzePlus: string | null;
  collections: string | null;
  slots: PackSlotRow[];
  oddsNote: string | null;
  /** Essence packs show the odds per card right away. */
  slotsOpen: boolean;
}

/** "4 more packs from the NBA Packs row unlock Bronze+." */
export function bronzePlusText(status: SetShopStatus | null): string | null {
  if (status?.bronzePlusProgress == null || !status.bronzePlusTarget) return null;
  const left = Math.max(0, status.bronzePlusTarget - status.bronzePlusProgress);
  if (left === 0) return "Bronze+ is unlocked: open it.";
  return `${left} more pack${left === 1 ? "" : "s"} from the NBA Packs row unlock${left === 1 ? "s" : ""} Bronze+.`;
}

function gemVerdict(pack: ShopPack, data: SetShopData, nowMs: number): string {
  const { gems } = data;
  if (isComing(pack, nowMs)) return `Not for sale yet, ${packTiming(pack, nowMs)}`;
  const twin = pack.special ? closestRegularPack(pack, data.packs) : null;
  const plan = gems === null ? null : bestUse(data.packs, "COMMON_GEM", gems, "lineups", nowMs);
  if (gems !== null && plan?.items[0].pack.slug === pack.slug) return `Best with the ${priceText(gems, pack.currency)} you have now: ${planText(plan)}`;
  const saving = savingTarget(data, nowMs);
  if (saving?.pack.slug === pack.slug) return `Best if you save up: you need ${priceText(saving.need, pack.currency)} more`;
  if (twin?.same) {
    const more = pack.price - twin.pack.price;
    const cost = more === 0 ? "same price" : `${priceText(Math.abs(more), pack.currency)} ${more > 0 ? "more" : "less"}`;
    return `About the same cards as ${twin.pack.title}, ${cost}`;
  }
  if (gems !== null && pack.price > gems) {
    const need = `${priceText(pack.price - gems, pack.currency)} more`;
    const timing = packTiming(pack, nowMs);
    return `You need ${need}${timing ? ` and it ${timing}` : ""}`;
  }
  const forMissing = gems === null ? null : bestUse(data.packs, "COMMON_GEM", gems, "collections", nowMs);
  if (forMissing?.items[0].pack.slug === pack.slug) return "Good for missing players, weaker for stars";
  if (plan) {
    return plan.items.some((i) => i.pack.slug === pack.slug)
      ? `Take it with ${plan.items[0].pack.title}, not instead of it`
      : `${plan.items[0].pack.title} gives you more 4 star cards for your gems`;
  }
  return gems === null ? "Your gems are not read yet, so there is no best pick" : "No best pick yet: the odds of some packs are missing";
}

function essenceVerdict(pack: ShopPack, numbers: PackNumbers): string {
  if (numbers.chance4 >= 0.1) return "A fair chance for a 4 star card";
  return pack.category === "LIVE_TODAY"
    ? "Only for players of today's games, not for stars"
    : "Good for missing players and spares to scrap, not for stars";
}

function togetherText(pack: ShopPack, data: SetShopData, nowMs: number): string | null {
  if (pack.currency === "COMMON_ESSENCE") {
    if (data.essence === null || pack.price > data.essence) {
      return data.essence === null ? null : `You need ${priceText(pack.price - data.essence, pack.currency)} more.`;
    }
    const count = Math.min(Math.floor(data.essence / pack.price), pack.buysLeft ?? Number.MAX_SAFE_INTEGER);
    if (count < 2) return "Your Essence is enough for 1 pack.";
    const all = planTotals([{ pack, count }]);
    return `You can open ${count}: ${pctText(all.chance3)} for a 3 star or better, ${pctText(all.chance4)} for a 4 star or better over all of them.`;
  }
  const plan = data.gems === null ? null : bestUse(data.packs, "COMMON_GEM", data.gems, "lineups", nowMs);
  if (!plan || data.gems === null) return null;
  return `Best use of your ${priceText(data.gems, pack.currency)}: ${planText(plan)} (${pctText(plan.totals.chance4)} for a 4 star or better).`;
}

const SIGN_IN_NOTE = "Sorare only gives the odds per card to signed-in managers. Sign in from the panel.";

const specialText = (pack: ShopPack) => pack.boosted.map((b) => `${pctText(b.pct / 100)} ${boostedName(b.title)}`).join(" · ") || null;

function missingText(n: PackNumbers, missingCount: number | null): string | null {
  if (missingCount === 0) return "You already have every player of this Set.";
  if (n.missing === null || !missingCount) return null;
  return `${pctText(n.missing)} for at least one of your ${missingCount} missing player${missingCount === 1 ? "" : "s"}.`;
}

const slotRows = (pack: ShopPack): PackSlotRow[] =>
  pack.slots.map((slot, i) => ({
    name: `Card ${i + 1}`,
    likely: likelyStars(slot),
    chance3: pctText(slotChanceAtLeast(slot, 3)),
    chance4: pctText(slotChanceAtLeast(slot, 4)),
  }));

/** "Odds loaded on 20 Dec." for odds older than a day. */
export function oddsDateNote(oddsAt: number | null, nowMs: number): string | null {
  if (oddsAt === null || nowMs - oddsAt <= 24 * 3600_000) return null;
  return `Odds loaded on ${new Date(oddsAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}.`;
}

/** The number of stars the best card of a pack most often has. */
export function usualBestStars(pack: ShopPack): number {
  const atLeast = [1, 2, 3, 4, 5].map((stars) => atLeastOne(pack.slots.map((s) => slotChanceAtLeast(s, stars))));
  const exactly = atLeast.map((p, i) => p - (atLeast[i + 1] ?? 0));
  return exactly.indexOf(Math.max(...exactly)) + 1;
}

/** For a pack the manager already has: what can be in it, without any buying advice. */
export function packContentsView({ pack, missingCount, signedIn }: OwnedPackData, nowMs: number): PackPaneView {
  const n = packNumbers(pack);
  const view: PackPaneView = {
    title: pack.title,
    price: "",
    verdict: signedIn ? "Sorare did not send the odds of this pack" : "Sign in to see the odds of this pack",
    bestPick: false,
    numbers: [],
    special: specialText(pack),
    specialNote: null,
    saving: null,
    together: null,
    bronzePlus: null,
    collections: null,
    slots: [],
    oddsNote: signedIn ? null : SIGN_IN_NOTE,
    slotsOpen: true,
  };
  if (!n) return view;
  return {
    ...view,
    verdict: `Your best card is usually a ${usualBestStars(pack)}★`,
    numbers: [
      { value: pctText(n.chance4), label: "4★ or better" },
      n.chance4 >= 0.5 ? { value: pctText(n.chance5), label: "a 5★ card" } : { value: pctText(n.chance3), label: "3★ or better" },
      { value: String(Math.round(n.avg3 * 10) / 10), label: "cards of 3★+ on average" },
    ],
    collections: missingText(n, missingCount),
    slots: slotRows(pack),
    oddsNote: oddsDateNote(pack.oddsAt, nowMs),
  };
}

export function packPaneView(pack: ShopPack, data: SetShopData, nowMs: number): PackPaneView {
  const n = packNumbers(pack);
  const twin = pack.special ? closestRegularPack(pack, data.packs) : null;
  const topVersion = pack.boosted[0];
  const view: PackPaneView = {
    title: pack.pageTitle ?? pack.title,
    price: priceText(pack.price, pack.currency),
    verdict: "",
    bestPick: bestPick(data, nowMs)?.slug === pack.slug,
    numbers: [],
    special: specialText(pack),
    specialNote:
      topVersion && twin?.same ? `Pick this only if you want a shot at the ${boostedName(topVersion.title).replace(/\s*\(.*\)$/, "")} card.` : null,
    saving: null,
    together: null,
    bronzePlus: pack.special ? null : bronzePlusText(data.shopStatus),
    collections: null,
    slots: [],
    oddsNote: null,
    slotsOpen: pack.currency === "COMMON_ESSENCE",
  };
  view.saving = view.bestPick ? savingText(data, nowMs) : null;
  if (pack.buysLeft === 0) return { ...view, verdict: "You already bought this one", bronzePlus: null, specialNote: null };
  if (!n) {
    return {
      ...view,
      verdict: data.signedIn ? "Sorare did not send the odds. Try again in a minute" : "Sign in to see the odds of this pack",
      oddsNote: data.signedIn ? null : SIGN_IN_NOTE,
    };
  }
  const essence = pack.currency === "COMMON_ESSENCE";
  const together = togetherText(pack, data, nowMs);
  view.verdict = essence ? essenceVerdict(pack, n) : gemVerdict(pack, data, nowMs);
  view.numbers = [
    { value: pctText(n.chance4), label: "4★ or better" },
    essence ? { value: pctText(n.chance3), label: "3★ or better" } : { value: pctText(n.chance5), label: "a 5★ card" },
    { value: String(Math.round(n.avg3 * 10) / 10), label: "cards of 3★+ on average" },
  ];
  // The best pick already names the plan in its first line.
  view.together = view.bestPick ? null : together;
  view.collections = missingText(n, data.missingCount);
  view.slots = slotRows(pack);
  view.oddsNote = oddsDateNote(pack.oddsAt, nowMs);
  return view;
}

const cleanTitle = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

/** Finds the pack behind a buy button by title and price. Null unless exactly one pack fits. */
export function matchShopPack(packs: ShopPack[], title: string, price: number): ShopPack | null {
  const wanted = cleanTitle(title);
  const hits = packs.filter((p) => p.price === price && [p.pageTitle, p.title].some((t) => t !== null && cleanTitle(t) === wanted));
  return hits.length === 1 ? hits[0] : null;
}

/** Number on a buy button: "60" or "1,000". Null for money, words or anything else. */
export function gemPriceFromText(text: string): number | null {
  const t = text.trim();
  if (!/^(?:\d{1,3}(?:[.,\s\u00a0\u202f]\d{3})+|\d+)$/.test(t)) return null;
  const n = Number(t.replace(/\D/g, ""));
  return n > 0 ? n : null;
}

/** Player chances per tier, as Sorare sends them. */
export interface RawTierOdds {
  gameplayTier: string;
  probabilityBasisPoint: number;
  playerOdds?: Array<{ probabilityBasisPoint: number; player: { slug: string } | null }> | null;
}

/** Chance (0 to 1) per player in one card slot. All versions of a player (Holo, Shiny, ...) count together. */
export function playerChances(slot: RawTierOdds[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const tier of slot) {
    const players = tier.playerOdds ?? [];
    const total = sum(players.map((p) => p.probabilityBasisPoint));
    if (total <= 0) continue;
    for (const p of players) {
      if (!p.player) continue;
      // A player's share of his tier, so it is right whether Sorare counts per slot or per tier.
      const chance = (p.probabilityBasisPoint / total) * (tier.probabilityBasisPoint / 10_000);
      out[p.player.slug] = (out[p.player.slug] ?? 0) + chance;
    }
  }
  return out;
}

export const missingChances = (slots: Array<Record<string, number>>, missing: ReadonlySet<string>): number[] =>
  slots.map((slot) => sum(Object.entries(slot).flatMap(([slug, p]) => (missing.has(slug) ? [p] : []))));
