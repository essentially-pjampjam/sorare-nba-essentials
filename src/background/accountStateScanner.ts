import { mergeAdventStatus } from "../calculators/adventMath";
import type {
  AdventCalendarStatus,
  CardRarity,
  Currency,
  EssenceBalances,
  MarketCreditEntry,
  Rarity,
} from "../shared/types";
import { saveBoostCooldownOverridesBatch } from "./cardStateScanner";

const ADVENT_STATUS_KEY = "jamassist_advent_status_v1";

export interface PageAccountStateSnapshot {
  userSlug: string;
  essenceByRarity: Partial<Record<CardRarity, number>>;
  gemsAmount: number | null;
  energyAmount: number | null;
  xpReserveByRarity: Partial<Record<Rarity, number>>;
  marketCredits: MarketCreditEntry[];
  cooldowns: Array<{ cardSlug: string; cooldownLabel: string; expiresAtMs: number }>;
  advent: AdventCalendarStatus;
  ownedCardSlugs?: string[];
  ownedCardCount?: number | null;
  /** Common cards only (Set). */
  ownedCommonCount?: number | null;
}

/**
 * Runs inside an open sorare.com tab (MAIN world) and extracts live logged-in account state
 * directly from Apollo's in-memory cache with zero extra network calls.
 * Must remain 100% self-contained because chrome.scripting.executeScript serializes it.
 */
export function readAccountStateFromPage(): PageAccountStateSnapshot | { error: string } {
  type Entity = Record<string, unknown>;
  const client = (
    window as unknown as {
      __APOLLO_CLIENT__?: { cache: { extract: () => Record<string, Entity> } };
    }
  ).__APOLLO_CLIENT__;
  if (!client) return { error: "Sorare page data not ready yet." };

  const ex = client.cache.extract();
  const now = Date.now();
  const deref = (r: unknown): Entity | null => {
    if (!r || typeof r !== "object") return null;
    const ref = (r as { __ref?: unknown }).__ref;
    if (typeof ref === "string") return ex[ref] ?? null;
    return r as Entity;
  };
  const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
  const num = (v: unknown): number | null => {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && /^-?\d+(?:\.\d+)?$/.test(v.trim())) {
      const parsed = Number(v.trim());
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  };
  const parseTs = (v: unknown): number | null => {
    if (typeof v === "number" && Number.isFinite(v) && v > 1_000_000_000_000) return v;
    if (typeof v === "string" && v.trim()) {
      const parsed = Date.parse(v.trim());
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  };
  const formatRemaining = (expiresAtMs: number): string => {
    const diffMs = Math.max(60_000, expiresAtMs - now);
    const totalMins = Math.ceil(diffMs / 60_000);
    const days = Math.floor(totalMins / (60 * 24));
    const hours = Math.floor((totalMins % (60 * 24)) / 60);
    const mins = totalMins % 60;
    if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
    if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
    return `${mins}m`;
  };
  const normRarity = (raw: string): CardRarity | null => {
    const clean = raw.trim().toLowerCase();
    if (/(?:^|[\s:_-])super[\s_-]?rare(?:$|[\s:_-])/.test(clean)) return "super_rare";
    if (/(?:^|[\s:_-])unique(?:$|[\s:_-])/.test(clean)) return "unique";
    if (/(?:^|[\s:_-])limited(?:$|[\s:_-])/.test(clean)) return "limited";
    if (/(?:^|[\s:_-])rare(?:$|[\s:_-])/.test(clean)) return "rare";
    if (/(?:^|[\s:_-])(common|set|arcade|series)(?:$|[\s:_-])/.test(clean)) return "common";
    return null;
  };

  const meEntry = Object.entries(ex).find(([k]) => k.startsWith("CurrentUser"));
  const me = meEntry?.[1] ?? null;
  const userSlug = str(me?.slug).toLowerCase();
  if (!me || !userSlug) return { error: "Not logged in on this Sorare tab." };

  const essenceByRarity: Partial<Record<CardRarity, number>> = {};
  const chestEssenceByRarity: Partial<Record<CardRarity, number>> = {};
  const chestCommonHasActiveRef = { value: false };
  const xpReserveByRarity: Partial<Record<Rarity, number>> = {};
  let gemsAmount: number | null = null;
  let energyAmount: number | null = null;
  let ownedCardCount: number | null = null;
  let ownedCommonCount: number | null = null;
  const ownedCardSlugSet = new Set<string>();
  const creditsById = new Map<string, MarketCreditEntry>();
  const cooldownsBySlug = new Map<
    string,
    { cardSlug: string; cooldownLabel: string; expiresAtMs: number }
  >();

  const recordEssence = (rarityRaw: string, rawVal: unknown): void => {
    const rarity = normRarity(rarityRaw);
    const val = num(rawVal);
    if (rarity && val !== null && val >= 0 && val <= 1_000_000) {
      essenceByRarity[rarity] = Math.round(val);
    }
  };

  const extractEnergyVal = (raw: unknown): number | null => {
    const direct = num(raw);
    if (direct !== null && direct >= 0 && direct <= 250_000) {
      return Math.round(direct);
    }
    const obj = deref(raw);
    if (!obj || typeof obj !== "object") return null;
    const candidates = [
      obj.amount,
      obj.balance,
      obj.count,
      obj.points,
      obj.value,
      obj.remaining,
      obj.available,
      obj.xp,
      obj.energy,
      obj.xpAmount,
      obj.energyAmount,
      obj.total,
    ];
    for (const c of candidates) {
      const n = num(c);
      if (n !== null && n >= 0 && n <= 250_000) {
        return Math.round(n);
      }
    }
    return null;
  };

  const isEnergyOrXpKey = (kl: string): boolean => {
    if (/(?:xpneeded|nextgrade|level|rank|neededfor|cooldown|multiplier|pct)/i.test(kl)) {
      return false;
    }
    return (
      kl === "energy" ||
      kl === "nbaenergy" ||
      kl === "arenaenergy" ||
      kl === "energybalance" ||
      kl === "energycount" ||
      kl === "energypoints" ||
      kl === "xpreserve" ||
      kl === "xpbalance" ||
      kl === "xpamount" ||
      kl === "xppoints" ||
      kl === "availablexp" ||
      kl === "freexp" ||
      kl === "nbaxp" ||
      kl === "cardxp" ||
      kl === "xpwallet" ||
      kl.startsWith("energy(") ||
      kl.startsWith("xpreserve(") ||
      kl.startsWith("xpbalance(") ||
      kl.startsWith("nbaenergy(")
    );
  };

  const recordChestNode = (node: Entity | null, keyHint: string): void => {
    if (!node) return;
    const sport = str(node.sport).toUpperCase();
    if (sport && sport !== "NBA") return;
    if (/(?:football|baseball|mlb|soccer)/i.test(keyHint) && !/nba/i.test(keyHint)) return;

    const amt =
      num(node.cardShardsCount) ??
      num(node.shardsCount) ??
      num(node.amount) ??
      num(node.balance) ??
      num(node.shards) ??
      num(node.value);
    if (amt === null || amt < 0 || amt > 1_000_000) return;

    const cardSetNode = deref(node.cardSet) ?? (node.cardSet && typeof node.cardSet === "object" ? (node.cardSet as Entity) : null);
    const cardSetSlug = str(cardSetNode?.slug || cardSetNode?.name);
    const cardSetEndMs = parseTs(cardSetNode?.endDate ?? cardSetNode?.endsAt ?? node.endDate);
    const rarityStr = `${str(node.rarity)} ${str(node.scarcity)} ${str(node.type)} ${str(node.currency)} ${cardSetSlug} ${keyHint}`;
    const detected = normRarity(rarityStr) ?? (cardSetNode ? "common" : null);
    if (!detected) return;

    if (detected === "common") {
      const isExpired = cardSetEndMs !== null && cardSetEndMs < now - 60_000;
      if (isExpired && chestCommonHasActiveRef.value) return;
      if (!isExpired) chestCommonHasActiveRef.value = true;
    }
    chestEssenceByRarity[detected] = Math.round(amt);
  };

  const recordCredit = (node: Entity | null, fallbackKey: string): void => {
    if (!node) return;
    if (node.consumed === true || node.used === true || node.expired === true) return;
    const id = str(node.id) || str(node.slug) || fallbackKey;
    const rawAmount =
      num(node.remainingAmountInCents) ??
      num(node.amountInCents) ??
      num(node.valueInCents) ??
      num((deref(node.amount) ?? (node.amount as Entity | null))?.eurCents) ??
      num((deref(node.remainingAmount) ?? (node.remainingAmount as Entity | null))?.eurCents) ??
      num((deref(node.amount) ?? (node.amount as Entity | null))?.usdCents) ??
      null;
    const eurFloat = num((deref(node.amount) ?? (node.amount as Entity | null))?.eur);
    const usdFloat = num((deref(node.amount) ?? (node.amount as Entity | null))?.usd);
    const usdCents = num((deref(node.amount) ?? (node.amount as Entity | null))?.usdCents);
    const eurCents = num((deref(node.amount) ?? (node.amount as Entity | null))?.eurCents);
    let amountCents = rawAmount;
    let currency: Currency = "EUR";
    if (amountCents === null) {
      if (eurFloat !== null) {
        amountCents = Math.round(eurFloat * 100);
        currency = "EUR";
      } else if (usdFloat !== null) {
        amountCents = Math.round(usdFloat * 100);
        currency = "USD";
      }
    } else if (usdCents !== null && eurCents === null) {
      currency = "USD";
    }
    const rawCurrency = str(node.currency).toUpperCase();
    if (rawCurrency === "USD" || rawCurrency === "EUR") currency = rawCurrency;
    if (amountCents === null || amountCents <= 0) return;

    const rawDiscount =
      num(node.discountPercentage) ??
      num(node.discountRate) ??
      num(node.maxDiscountPercentage) ??
      num(node.percentage);
    let discountPct = 50;
    if (rawDiscount !== null && rawDiscount > 0) {
      discountPct = rawDiscount <= 1 ? Math.round(rawDiscount * 100) : Math.min(100, Math.round(rawDiscount));
    } else {
      const labelLower = `${str(node.name)} ${str(node.title)} ${str(node.description)}`.toLowerCase();
      if (labelLower.includes("100%")) discountPct = 100;
      else if (labelLower.includes("50%")) discountPct = 50;
    }

    const label = str(node.title) || str(node.name) || `${discountPct}% Market Credit`;
    const expiresAtMs =
      parseTs(node.expiresAt) ?? parseTs(node.expirationDate) ?? parseTs(node.validUntil);
    if (expiresAtMs !== null && expiresAtMs <= now) return;
    const lockDays = /welcome|onboarding/i.test(label) ? 45 : 14;
    creditsById.set(id, {
      id,
      label,
      amountCents,
      currency,
      discountPct,
      expiresAtMs,
      eligibleMarket: "primary",
      lockDays,
    });
  };

  // 1. Inspect CurrentUser fields directly
  for (const [k, val] of Object.entries(me)) {
    const kl = k.toLowerCase();
    if (/^inGameCurrencyBalances\b/.test(k) && Array.isArray(val)) {
      // Exact gems and XP per rarity. A query for one currency leaves its name only in the key.
      if (/"sport":"(?!NBA)/.test(k)) continue;
      const asked = k.match(/"inGameCurrencies":\["([A-Z_]+)"\]/)?.[1] ?? "";
      for (const item of val) {
        const node = deref(item) ?? (item as Entity | null);
        const currency = str(node?.currency) || asked;
        const amount = num(node?.amount);
        if (amount === null || amount < 0 || amount > 1_000_000) continue;
        if (currency === "COMMON_GEM") gemsAmount = Math.round(amount);
        const xpRarity = currency.match(/^(LIMITED|RARE|SUPER_RARE|UNIQUE)_XP$/)?.[1];
        if (xpRarity) xpReserveByRarity[xpRarity.toLowerCase() as Rarity] = Math.round(amount);
      }
    } else if (/cardshardschest/i.test(k)) {
      if (Array.isArray(val)) {
        val.forEach((item, idx) => {
          const resolved = deref(item) ?? (item && typeof item === "object" ? (item as Entity) : null);
          recordChestNode(resolved, `${k}:${idx}`);
        });
      } else {
        const resolved = deref(val) ?? (val && typeof val === "object" ? (val as Entity) : null);
        recordChestNode(resolved, k);
      }
    } else if (kl === "nbacardscount" || kl === "cardscount") {
      const c = num(val);
      if (c !== null && c >= 0 && c <= 100_000) ownedCardCount = Math.round(c);
    } else if (/^cardCounts\(.*"sport":"NBA"/.test(k)) {
      const counts = deref(val);
      ownedCardCount = num(counts?.total) ?? ownedCardCount;
      ownedCommonCount = num(counts?.common);
    } else if (kl === "gems" || kl === "gemscount" || kl === "gembalance" || kl.startsWith("gems(")) {
      const g = num(val);
      if (g !== null && g >= 0 && g <= 1_000_000) gemsAmount = Math.round(g);
    } else if (isEnergyOrXpKey(kl)) {
      const e = extractEnergyVal(val);
      if (e !== null) energyAmount = e;
    } else if (
      (kl === "nbauser" ||
        kl === "sportuser" ||
        kl === "nbaprofile" ||
        kl === "wallet" ||
        kl === "account" ||
        kl.startsWith("sportuser(") ||
        kl.startsWith("nbauser(")) &&
      val &&
      typeof val === "object"
    ) {
      const subObj = deref(val);
      if (subObj) {
        const subSport = str(subObj.sport).toUpperCase();
        if (!subSport || subSport === "NBA") {
          for (const [sk, sv] of Object.entries(subObj)) {
            if (isEnergyOrXpKey(sk.toLowerCase())) {
              const e = extractEnergyVal(sv);
              if (e !== null) energyAmount = e;
            }
          }
        }
      }
    } else if (kl.includes("essence") && typeof val !== "object") {
      if (kl.includes("common") || kl.includes("set") || kl.includes("arcade")) {
        recordEssence("common", val);
      } else if (kl.includes("unique")) {
        recordEssence("unique", val);
      } else if (kl.includes("super")) {
        recordEssence("super_rare", val);
      } else if (kl.includes("rare")) {
        recordEssence("rare", val);
      } else if (kl.includes("limited")) {
        recordEssence("limited", val);
      }
    } else if (
      (kl.includes("credit") || kl.includes("discount")) &&
      (Array.isArray(val) || (val && typeof val === "object"))
    ) {
      const rawList = Array.isArray(val)
        ? val
        : Array.isArray((val as Entity).nodes)
          ? ((val as Entity).nodes as unknown[])
          : [val];
      rawList.forEach((item, idx) => {
        const resolved = deref(item) ?? (item && typeof item === "object" ? (item as Entity) : null);
        recordCredit(resolved, `${k}:${idx}`);
      });
    }
  }

  // 2. Inspect specialized cache entities (Essence, Gems, XP Reserve, Credits, Cards, Advent)
  const onSetRoute = /\/series(\/|$)/i.test(location.pathname);
  for (const [key, entity] of Object.entries(ex)) {
    if (!entity || typeof entity !== "object") continue;
    const tn = str(entity.__typename).toLowerCase();
    const kl = key.toLowerCase();

    // NBA cards -> XP boost cooldowns + owned NBA card tracking for instant purchase detection
    if ((tn.endsWith("card") || /^nbacard:|^card:/i.test(key)) && typeof entity.slug === "string") {
      const slug = entity.slug.trim().toLowerCase();
      const cooldownTs =
        parseTs(entity.nextXpBoostAt) ??
        parseTs(entity.xpBoostAvailableAt) ??
        parseTs(entity.boostAvailableAt) ??
        parseTs(entity.xpCooldownEndsAt) ??
        parseTs(entity.levelUpCooldownUntil) ??
        parseTs(entity.boostCooldownEndAt) ??
        parseTs(entity.xpBoostCooldownUntil);
      if (slug && cooldownTs !== null && cooldownTs > now && cooldownTs <= now + 35 * 86_400_000) {
        cooldownsBySlug.set(slug, {
          cardSlug: slug,
          expiresAtMs: cooldownTs,
          cooldownLabel: formatRemaining(cooldownTs),
        });
      }
      if (slug && ownedCardSlugSet.size < 500) {
        const ownerWithRates = deref(entity.ownerWithRates) ?? (entity.ownerWithRates as Entity | null);
        const directUser =
          deref(entity.user) ??
          deref(entity.owner) ??
          deref(ownerWithRates?.user);
        const ownerRef =
          (entity.user as { __ref?: string } | null)?.__ref ??
          (entity.owner as { __ref?: string } | null)?.__ref ??
          (ownerWithRates?.user as { __ref?: string } | null)?.__ref ??
          "";
        const ownerSlug = str(directUser?.slug).toLowerCase();
        const isOwnedByMe =
          entity.ownedByCurrentUser === true ||
          ownerSlug === userSlug ||
          (Boolean(meEntry?.[0]) && ownerRef === meEntry?.[0]);
        if (isOwnedByMe) {
          ownedCardSlugSet.add(slug);
        }
      }
      continue;
    }

    // Exact Sorare CardShardsChest balances across all rarities
    if (
      tn.includes("cardshardschest") ||
      kl.includes("cardshardschest") ||
      tn.includes("cardshards") ||
      kl.includes("cardshards")
    ) {
      recordChestNode(entity, key);
      continue;
    }

    // Essence / Gem / XP reserve / Energy currency buckets
    if (
      tn.includes("essence") ||
      tn.includes("currencybalance") ||
      tn.includes("xpreserve") ||
      tn.includes("xpbalance") ||
      tn.includes("xpwallet") ||
      tn.includes("xpchest") ||
      tn.includes("userxp") ||
      tn.includes("energy") ||
      kl.includes("essence") ||
      kl.includes("xpreserve") ||
      kl.includes("xpbalance") ||
      kl.includes("xpwallet") ||
      kl.includes("arenaenergy") ||
      kl.includes("energy")
    ) {
      const sport = str(entity.sport).toUpperCase();
      if (sport && sport !== "NBA") continue;
      if (/(?:football|baseball|mlb|soccer)/i.test(`${tn} ${kl}`) && !/nba/i.test(`${tn} ${kl}`)) {
        continue;
      }
      const labelStr = `${str(entity.rarity)} ${str(entity.type)} ${str(entity.currency)} ${str(entity.name)} ${tn} ${key}`;
      const amt = num(entity.amount) ?? num(entity.balance) ?? num(entity.value);
      if (/gem/i.test(labelStr)) {
        if (amt !== null && amt >= 0) gemsAmount = Math.round(amt);
      } else if (/xp|energy/i.test(labelStr) && !/essence/i.test(labelStr)) {
        const xpVal = extractEnergyVal(entity);
        if (xpVal !== null) {
          const r = normRarity(labelStr);
          if (r && r !== "common") xpReserveByRarity[r] = xpVal;
          if (!r || energyAmount === null) energyAmount = xpVal;
        }
      } else if (amt !== null && amt >= 0) {
        const r = normRarity(labelStr) ?? (onSetRoute ? "common" : null);
        if (r) recordEssence(r, amt);
      }
      continue;
    }

    // Market credits / fee credits
    if (tn.includes("credit") || kl.includes("marketfeecredit") || kl.includes("promocredit")) {
      recordCredit(entity, key);
      continue;
    }

  }

  for (const [rKey, rVal] of Object.entries(chestEssenceByRarity)) {
    if (typeof rVal === "number" && Number.isFinite(rVal)) {
      essenceByRarity[rKey as CardRarity] = rVal;
    }
  }

  // December calendars: CurrentUser.calendarTasksTrack({"sport":"NBA"}) is Set, with
  // "gameMode":"PRO" it is Pro. The first step that is not finished is the next door.
  const advent: AdventCalendarStatus = {};
  for (const [k, val] of Object.entries(me)) {
    if (!/^calendarTasksTrack\b/.test(k) || !/NBA/.test(k)) continue;
    const track = deref(val);
    const steps = Array.isArray(track?.steps) ? (track.steps as unknown[]).map((s) => deref(s)) : [];
    if (!track || steps.length === 0) continue;
    const nextIdx = steps.findIndex((s) => !/^(CLAIMED|ARCHIVED|CANCELED|FAILED)$/.test(str(s?.aasmState)));
    const next = nextIdx >= 0 ? steps[nextIdx] : null;
    advent[/PRO/.test(k) ? "pro" : "set"] = {
      id: str(track.id),
      total: steps.length,
      nextDoor: next ? nextIdx + 1 : null,
      nextOpenAtMs: next && !/^(READY|COMPLETED)$/.test(str(next.aasmState)) ? parseTs(next.claimableAt) : null,
      seenAtMs: now,
    };
  }

  return {
    userSlug,
    essenceByRarity,
    gemsAmount,
    energyAmount,
    xpReserveByRarity,
    marketCredits: Array.from(creditsById.values()),
    cooldowns: Array.from(cooldownsBySlug.values()),
    advent,
    ownedCardSlugs: Array.from(ownedCardSlugSet),
    ownedCardCount,
    ownedCommonCount,
  };
}

export async function getSavedAdventStatus(): Promise<AdventCalendarStatus | null> {
  const stored = await chrome.storage.local.get(ADVENT_STATUS_KEY);
  return (stored[ADVENT_STATUS_KEY] as AdventCalendarStatus | undefined) ?? null;
}

export async function syncAccountStateFromOpenTabs(onApply?: {
  onEssence?: (byRarity: Partial<Record<CardRarity, number>>) => Promise<void>;
  onWallet?: (patch: {
    energyAmount?: number | null;
    gemsAmount?: number | null;
    marketCredits?: MarketCreditEntry[];
    xpReserveByRarity?: Partial<Record<Rarity, number>>;
  }) => Promise<void>;
  onOwnedCards?: (info: {
    userSlug: string;
    ownedCardSlugs: string[];
    ownedCardCount: number | null;
    ownedCommonCount: number | null;
  }) => Promise<void>;
}): Promise<{ synced: boolean; cooldownsUpdated: number }> {
  if (!chrome.scripting || !chrome.tabs?.query) {
    return { synced: false, cooldownsUpdated: 0 };
  }
  const tabs = await chrome.tabs
    .query({ url: ["https://sorare.com/nba/*", "https://sorare.com/*/nba/*"] })
    .catch(() => []);
  if (tabs.length === 0) return { synced: false, cooldownsUpdated: 0 };
  // Later reads win below, so the tab used last goes last: an old tab may hold old balances.
  tabs.sort((x, y) => (x.lastAccessed ?? 0) - (y.lastAccessed ?? 0));

  const mergedEssence: Partial<Record<CardRarity, number>> = {};
  const mergedXpByRarity: Partial<Record<Rarity, number>> = {};
  const allCooldowns: Array<{ cardSlug: string; cooldownLabel: string; expiresAtMs: number }> = [];
  const allCredits = new Map<string, MarketCreditEntry>();
  const ownedSlugsMerged = new Set<string>();
  let detectedUserSlug = "";
  let ownedCardCount: number | null = null;
  let ownedCommonCount: number | null = null;
  const countsSeen = new Set<string>();
  let gemsAmount: number | null = null;
  let energyAmount: number | null = null;
  let nextAdvent: AdventCalendarStatus = {};
  let anySuccess = false;

  for (const tab of tabs) {
    if (!tab.id) continue;
    try {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: "MAIN",
        func: readAccountStateFromPage,
      });
      const data = res?.result as PageAccountStateSnapshot | { error: string } | undefined;
      if (!data || "error" in data) continue;
      anySuccess = true;
      if (!detectedUserSlug && data.userSlug) detectedUserSlug = data.userSlug;
      Object.assign(mergedEssence, data.essenceByRarity);
      Object.assign(mergedXpByRarity, data.xpReserveByRarity);
      if (typeof data.gemsAmount === "number") gemsAmount = data.gemsAmount;
      if (typeof data.energyAmount === "number") energyAmount = data.energyAmount;
      if (typeof data.ownedCardCount === "number") {
        ownedCardCount = data.ownedCardCount;
        ownedCommonCount = data.ownedCommonCount ?? null;
        countsSeen.add(`${ownedCardCount}:${ownedCommonCount}`);
      }
      if (Array.isArray(data.ownedCardSlugs)) {
        for (const s of data.ownedCardSlugs) ownedSlugsMerged.add(s);
      }
      for (const c of data.marketCredits) allCredits.set(c.id, c);
      allCooldowns.push(...data.cooldowns);
      nextAdvent = mergeAdventStatus(nextAdvent, data.advent);
    } catch {
      // Tab navigated or not ready
    }
  }

  let cooldownsUpdated = 0;
  if (allCooldowns.length > 0) {
    cooldownsUpdated = await saveBoostCooldownOverridesBatch(allCooldowns);
  }
  if (nextAdvent.set || nextAdvent.pro) {
    const saved = await getSavedAdventStatus();
    await chrome.storage.local.set({ [ADVENT_STATUS_KEY]: mergeAdventStatus(saved, nextAdvent) });
  }
  if (anySuccess && Object.keys(mergedEssence).length > 0 && onApply?.onEssence) {
    await onApply.onEssence(mergedEssence);
  }
  if (
    anySuccess &&
    detectedUserSlug &&
    (ownedSlugsMerged.size > 0 || ownedCardCount !== null) &&
    onApply?.onOwnedCards
  ) {
    await onApply.onOwnedCards({
      userSlug: detectedUserSlug,
      ownedCardSlugs: Array.from(ownedSlugsMerged),
      // Tabs that disagree: one of them is old, and switching tabs is not a change of cards.
      ownedCardCount: countsSeen.size === 1 ? ownedCardCount : null,
      ownedCommonCount: countsSeen.size === 1 ? ownedCommonCount : null,
    });
  }
  if (
    anySuccess &&
    (gemsAmount !== null ||
      energyAmount !== null ||
      allCredits.size > 0 ||
      Object.keys(mergedXpByRarity).length > 0) &&
    onApply?.onWallet
  ) {
    await onApply.onWallet({
      ...(energyAmount !== null ? { energyAmount } : {}),
      ...(gemsAmount !== null ? { gemsAmount } : {}),
      ...(allCredits.size > 0 ? { marketCredits: Array.from(allCredits.values()) } : {}),
      ...(Object.keys(mergedXpByRarity).length > 0 ? { xpReserveByRarity: mergedXpByRarity } : {}),
    });
  }

  return { synced: anySuccess, cooldownsUpdated };
}

export function watchAccountStatePages(
  syncFn: () => Promise<unknown>,
): void {
  if (!chrome.tabs?.onUpdated || !chrome.scripting) return;
  const timers = new Map<number, number>();
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    const url = tab.url ?? "";
    if (!/^https:\/\/sorare\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?nba\b/i.test(url)) return;
    if (info.status !== "complete" && !info.url) return;
    const prev = timers.get(tabId);
    if (prev !== undefined) clearTimeout(prev);
    const id = setTimeout(() => {
      timers.delete(tabId);
      void syncFn().catch(() => undefined);
    }, 1200) as unknown as number;
    timers.set(tabId, id);
  });
}

export type { EssenceBalances };
