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
  advent: AdventCalendarStatus | null;
  ownedCardSlugs?: string[];
  ownedCardCount?: number | null;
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
    if (/cardshardschest/i.test(k)) {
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
  const nowDate = new Date(now);
  const inDecWindow = nowDate.getUTCMonth() === 11 && nowDate.getUTCDate() <= 24;
  let setClaimedToday: boolean | null = null;
  let proClaimedToday: boolean | null = null;
  let setDayLabel: string | null = null;
  let proDayLabel: string | null = null;
  let setCooldownLabel: string | null = null;
  let proCooldownLabel: string | null = null;
  let sawAdventEntity = false;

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

    // Advent calendar daily door entities (Sorare hides future doors server-side; cooldown means claimed today)
    if (
      kl.includes("advent") ||
      tn.includes("advent") ||
      /december.*calendar|calendar.*door/i.test(`${str(entity.slug)} ${str(entity.title)} ${key}`)
    ) {
      sawAdventEntity = true;
      const scopeText = `${str(entity.slug)} ${str(entity.title)} ${str(entity.mode)} ${str(entity.sport)} ${key}`.toLowerCase();
      const stateText = `${str(entity.aasmState)} ${str(entity.state)} ${str(entity.status)}`.toUpperCase();
      const cooldownTsRaw =
        parseTs(entity.nextClaimAt) ??
        parseTs(entity.nextOpenAt) ??
        parseTs(entity.nextDoorAt) ??
        parseTs(entity.nextAvailableAt) ??
        parseTs(entity.unlocksAt) ??
        parseTs(entity.availableAt) ??
        parseTs(entity.cooldownEndsAt) ??
        parseTs(entity.cooldownUntil) ??
        parseTs(entity.nextRewardAt) ??
        parseTs(entity.resetsAt);
      const validCooldownTs =
        cooldownTsRaw !== null && cooldownTsRaw > now && cooldownTsRaw <= now + 36 * 3600_000
          ? cooldownTsRaw
          : null;
      const cooldownSecs =
        num(entity.remainingSeconds) ??
        num(entity.cooldownSeconds) ??
        num(entity.secondsUntilNextClaim) ??
        num(entity.timeRemaining);
      const validCooldownSecs =
        cooldownSecs !== null && cooldownSecs > 0 && cooldownSecs <= 36 * 3600
          ? cooldownSecs
          : null;
      const cooldownLabel =
        validCooldownTs !== null
          ? formatRemaining(validCooldownTs)
          : validCooldownSecs !== null
            ? formatRemaining(now + validCooldownSecs * 1000)
            : null;
      const explicitUnavailable =
        entity.canClaim === false ||
        entity.claimable === false ||
        entity.isOpenable === false ||
        entity.openable === false ||
        entity.hasUnclaimedDoor === false ||
        entity.hasClaimableDoor === false;
      const isDone =
        entity.claimed === true ||
        entity.opened === true ||
        entity.completed === true ||
        /CLAIMED|OPENED|COMPLETED|FULFILLED|COOLDOWN/.test(stateText) ||
        validCooldownTs !== null ||
        validCooldownSecs !== null ||
        explicitUnavailable;
      const dayTitle = str(entity.title) || str(entity.dayLabel) || null;
      if (/set|arcade|common|series/.test(scopeText)) {
        setClaimedToday = Boolean(isDone);
        if (dayTitle) setDayLabel = dayTitle;
        if (cooldownLabel) setCooldownLabel = cooldownLabel;
      } else {
        proClaimedToday = Boolean(isDone);
        if (dayTitle) proDayLabel = dayTitle;
        if (cooldownLabel) proCooldownLabel = cooldownLabel;
      }
    }
  }

  for (const [rKey, rVal] of Object.entries(chestEssenceByRarity)) {
    if (typeof rVal === "number" && Number.isFinite(rVal)) {
      essenceByRarity[rKey as CardRarity] = rVal;
    }
  }

  const advent: AdventCalendarStatus | null =
    inDecWindow || sawAdventEntity
      ? {
          setClaimedToday,
          proClaimedToday,
          setDayLabel,
          proDayLabel,
          setCooldownLabel,
          proCooldownLabel,
          activeInDecember: inDecWindow || sawAdventEntity,
          scannedAt: now,
        }
      : null;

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
  };
}

/**
 * Merges an incoming Advent snapshot with today's saved status so navigating
 * to pages without Advent data never wipes an already-opened door.
 */
function dailyResetMsFor(nowMs: number = Date.now()): number {
  const d = new Date(nowMs);
  d.setUTCHours(7, 0, 0, 0);
  if (d.getTime() > nowMs) {
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return d.getTime();
}

export function mergeAdventStatusForToday(
  prev: AdventCalendarStatus | null,
  incoming: AdventCalendarStatus,
  nowMs: number = Date.now(),
): AdventCalendarStatus {
  const resetMs = dailyResetMsFor(nowMs);
  if (!prev || prev.scannedAt < resetMs) {
    return incoming;
  }
  const setClaimedToday =
    incoming.setClaimedToday === true || prev.setClaimedToday === true
      ? true
      : (incoming.setClaimedToday ?? prev.setClaimedToday);
  const proClaimedToday =
    incoming.proClaimedToday === true || prev.proClaimedToday === true
      ? true
      : (incoming.proClaimedToday ?? prev.proClaimedToday);
  return {
    setClaimedToday,
    proClaimedToday,
    setDayLabel: incoming.setDayLabel ?? prev.setDayLabel ?? null,
    proDayLabel: incoming.proDayLabel ?? prev.proDayLabel ?? null,
    setCooldownLabel: incoming.setCooldownLabel ?? prev.setCooldownLabel ?? null,
    proCooldownLabel: incoming.proCooldownLabel ?? prev.proCooldownLabel ?? null,
    activeInDecember: prev.activeInDecember || incoming.activeInDecember,
    scannedAt: Math.max(prev.scannedAt, incoming.scannedAt),
  };
}

export async function saveAdventStatusPatch(patch: {
  mode: "set" | "pro";
  claimedToday: boolean;
  cooldownLabel?: string | null;
  nowMs?: number;
}): Promise<AdventCalendarStatus> {
  const nowMs = patch.nowMs ?? Date.now();
  const prev = await getSavedAdventStatus();
  const incoming: AdventCalendarStatus = {
    setClaimedToday: patch.mode === "set" ? patch.claimedToday : null,
    proClaimedToday: patch.mode === "pro" ? patch.claimedToday : null,
    setCooldownLabel: patch.mode === "set" ? (patch.cooldownLabel ?? null) : null,
    proCooldownLabel: patch.mode === "pro" ? (patch.cooldownLabel ?? null) : null,
    activeInDecember: true,
    scannedAt: nowMs,
  };
  const merged = mergeAdventStatusForToday(prev, incoming, nowMs);
  await chrome.storage.local.set({ [ADVENT_STATUS_KEY]: merged });
  return merged;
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
  }) => Promise<void>;
}): Promise<{ synced: boolean; cooldownsUpdated: number }> {
  if (!chrome.scripting || !chrome.tabs?.query) {
    return { synced: false, cooldownsUpdated: 0 };
  }
  const tabs = await chrome.tabs
    .query({ url: ["https://sorare.com/nba/*", "https://sorare.com/*/nba/*"] })
    .catch(() => []);
  if (tabs.length === 0) return { synced: false, cooldownsUpdated: 0 };

  const mergedEssence: Partial<Record<CardRarity, number>> = {};
  const mergedXpByRarity: Partial<Record<Rarity, number>> = {};
  const allCooldowns: Array<{ cardSlug: string; cooldownLabel: string; expiresAtMs: number }> = [];
  const allCredits = new Map<string, MarketCreditEntry>();
  const ownedSlugsMerged = new Set<string>();
  let detectedUserSlug = "";
  let ownedCardCount: number | null = null;
  let gemsAmount: number | null = null;
  let energyAmount: number | null = null;
  const nextAdvent: AdventCalendarStatus = {
    setClaimedToday: null,
    proClaimedToday: null,
    setDayLabel: null,
    proDayLabel: null,
    setCooldownLabel: null,
    proCooldownLabel: null,
    activeInDecember: false,
    scannedAt: 0,
  };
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
        ownedCardCount = ownedCardCount === null ? data.ownedCardCount : Math.max(ownedCardCount, data.ownedCardCount);
      }
      if (Array.isArray(data.ownedCardSlugs)) {
        for (const s of data.ownedCardSlugs) ownedSlugsMerged.add(s);
      }
      for (const c of data.marketCredits) allCredits.set(c.id, c);
      allCooldowns.push(...data.cooldowns);
      if (data.advent) {
        if (data.advent.setClaimedToday === true) {
          nextAdvent.setClaimedToday = true;
        } else if (nextAdvent.setClaimedToday === null && data.advent.setClaimedToday !== null) {
          nextAdvent.setClaimedToday = data.advent.setClaimedToday;
        }
        if (data.advent.proClaimedToday === true) {
          nextAdvent.proClaimedToday = true;
        } else if (nextAdvent.proClaimedToday === null && data.advent.proClaimedToday !== null) {
          nextAdvent.proClaimedToday = data.advent.proClaimedToday;
        }
        if (data.advent.setDayLabel) nextAdvent.setDayLabel = data.advent.setDayLabel;
        if (data.advent.proDayLabel) nextAdvent.proDayLabel = data.advent.proDayLabel;
        if (data.advent.setCooldownLabel) nextAdvent.setCooldownLabel = data.advent.setCooldownLabel;
        if (data.advent.proCooldownLabel) nextAdvent.proCooldownLabel = data.advent.proCooldownLabel;
        nextAdvent.activeInDecember = nextAdvent.activeInDecember || data.advent.activeInDecember;
        nextAdvent.scannedAt = Math.max(nextAdvent.scannedAt, data.advent.scannedAt);
      }
    } catch {
      // Tab navigated or not ready
    }
  }

  let cooldownsUpdated = 0;
  if (allCooldowns.length > 0) {
    cooldownsUpdated = await saveBoostCooldownOverridesBatch(allCooldowns);
  }
  if (nextAdvent.activeInDecember) {
    const prevAdvent = await getSavedAdventStatus();
    const mergedAdvent = mergeAdventStatusForToday(prevAdvent, nextAdvent);
    await chrome.storage.local.set({ [ADVENT_STATUS_KEY]: mergedAdvent });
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
      ownedCardCount,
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
