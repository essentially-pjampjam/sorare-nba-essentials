import { hasAllOdds, missingChances, playerChances, type RawTierOdds, type SetShopData, type ShopPack } from "../calculators/packChoiceMath";
import { allMissing, openTeams } from "../calculators/setCollectionsMath";
import type { SetPackInfo, UserSettings } from "../shared/types";
import { getCached, setCached } from "./cache";
import { loadSetCollections } from "./setCollections";
import { type ActiveSetsResponse, fetchActiveSets } from "./setPlayCalls";
import { type DiscoveredPack, getDiscoveredPacks, getSavedShopStatus, isSpecialPackSlug, syncPacksFromOpenTabs } from "./shopScanner";
import type { SorareClient } from "./sorareClient";

export type ShopClient = Pick<SorareClient, "postGraphQL" | "hasElevatedAuth" | "fetchSetPacks">;

const SHOP_TTL_MS = 10 * 60_000;
const INCOMPLETE_TTL_MS = 60_000;
const PLAYER_ODDS_TTL_MS = 12 * 3600_000;
/** Last odds seen per pack, for when they cannot be loaded (signed out). Shown with their date. */
const LAST_ODDS_KEY = "set_pack_last_odds_v1";
const LAST_ODDS_MAX_AGE_MS = 14 * 24 * 3600_000;

interface PackDetails {
  slug: string;
  effectivePrice: number | null;
  maxPurchasePerPack: number | null;
  remainingSupply: number | null;
  competition: { slug: string } | null;
  /** A group with a start date in the future is shown, but not sold yet. */
  cardPackGroup?: { startDate: string | null } | null;
  boostedPackOdds: Array<{ probabilityBasisPoint: number; cardPack: { title: string } | null }> | null;
}

/** Special offers of the NBA shop, straight from Sorare: no open Shop page needed. */
async function fetchSpecialOffers(client: ShopClient, refresh: boolean): Promise<string[]> {
  const key = "set_special_offers_v3";
  const cached = refresh ? null : await getCached<string[]>(key, SHOP_TTL_MS);
  if (cached) return cached.value;
  const data = await client.postGraphQL<{
    market: {
      setSections: Array<{
        cardPacks?: Array<{ slug: string }> | null;
        items?: Array<{ marketItem?: { slug?: string | null } | null }> | null;
      }> | null;
    } | null;
  }>(
    `query SetSpecialOffers { market { setSections(sport: NBA) { __typename ... on SpecialOffers { cardPacks { slug } } ... on WeeklyDeals { cardPacks { slug } } ... on FeaturedMarketSection { items { marketItem { ... on CardPack { slug } } } } } } }`,
    {},
    key,
  );
  const slugs = Array.from(
    new Set(
      (data.market?.setSections ?? [])
        .flatMap((s) => [
          ...(s.cardPacks ?? []).map((p) => p.slug),
          ...(s.items ?? []).map((item) => item.marketItem?.slug ?? null),
        ])
        .filter((slug): slug is string => typeof slug === "string" && isSpecialPackSlug(slug)),
    ),
  );
  await setCached(key, slugs, SHOP_TTL_MS);
  return slugs;
}

/** Limits, special versions and the sport. Four packs a request stay under the limit without a key. */
async function fetchDetails(client: ShopClient, slugs: string[]): Promise<Map<string, PackDetails>> {
  const out = new Map<string, PackDetails>();
  for (let i = 0; i < slugs.length; i += 4) {
    const part = slugs.slice(i, i + 4);
    const data = await client.postGraphQL<{ market: Record<string, PackDetails | null> | null }>(
      `query SetPackDetails { market { ${part
        .map(
          (slug, k) =>
            `p${k}: cardPack(slug: "${slug}") { slug effectivePrice maxPurchasePerPack remainingSupply competition { slug } cardPackGroup { startDate } boostedPackOdds { probabilityBasisPoint cardPack { title } } }`,
        )
        .join(" ")} } }`,
      {},
      `set_pack_details:${part.join(",")}`,
    );
    for (const p of Object.values(data.market ?? {})) if (p) out.set(p.slug, p);
  }
  return out;
}

export const boostedList = (raw: PackDetails["boostedPackOdds"] | undefined): ShopPack["boosted"] =>
  (raw ?? [])
    .flatMap((b) => (b.cardPack ? [{ title: b.cardPack.title, pct: b.probabilityBasisPoint / 100 }] : []))
    .sort((a, b) => b.pct - a.pct);

/**
 * The football shop sells packs with the same name and price. Sorare names the competition of most packs;
 * where it does not, only a slug with "nba" in it counts.
 */
export const isNbaPack = (slug: string, details: Pick<PackDetails, "competition"> | undefined) =>
  details?.competition ? details.competition.slug === "nba" : slug.includes("-nba-");

type LastOdds = Record<string, { slots: SetPackInfo["slots"]; at: number }>;

/** Saves new odds and fills in the last known ones where there are none now. */
export async function withSavedOdds(packs: SetPackInfo[], now: number): Promise<Array<SetPackInfo & { oddsAt: number | null }>> {
  const raw = await chrome.storage.local.get(LAST_ODDS_KEY);
  const last: LastOdds = Object.fromEntries(
    Object.entries((raw[LAST_ODDS_KEY] as LastOdds | undefined) ?? {}).filter(([, v]) => now - v.at < LAST_ODDS_MAX_AGE_MS),
  );
  let changed = false;
  const out = packs.map((p) => {
    if (hasAllOdds(p)) {
      last[p.slug] = { slots: p.slots, at: now };
      changed = true;
      return { ...p, oddsAt: now };
    }
    const old = last[p.slug];
    return old ? { ...p, slots: old.slots, oddsAt: old.at } : { ...p, oddsAt: null };
  });
  if (changed) await chrome.storage.local.set({ [LAST_ODDS_KEY]: last });
  return out;
}

interface StoredPack extends Omit<ShopPack, "pageTitle" | "missingBySlot" | "buysLeft"> {
  /** How many one manager may buy, and how many Sorare still has; null = no limit. */
  perManager: number | null;
  supply: number | null;
}

/** Packs already bought count against the manager's limit, not against Sorare's supply. */
function buysLeft(pack: StoredPack, bought: number): number | null {
  const limits = [pack.perManager === null ? null : pack.perManager - bought, pack.supply].filter((n): n is number => n !== null);
  return limits.length > 0 ? Math.max(0, Math.min(...limits)) : null;
}

async function loadPacks(client: ShopClient, refresh: boolean): Promise<StoredPack[]> {
  const known = await getDiscoveredPacks();
  const offers = await fetchSpecialOffers(client, refresh).catch((): string[] => []);
  const discovered: DiscoveredPack[] = [
    ...offers.map((slug) => known.find((k) => k.slug === slug) ?? { slug, title: "", endDate: null, firstSeen: Date.now() }),
    ...known.filter((k) => !offers.includes(k.slug)),
  ];
  const signedIn = client.hasElevatedAuth();
  const key = `set_shop_v3:${signedIn ? "odds" : "open"}:${discovered.map((d) => d.slug).join(",")}`;
  const cached = refresh ? null : await getCached<StoredPack[]>(key, SHOP_TTL_MS);
  if (cached) return cached.value;

  const base = await client.fetchSetPacks(discovered);
  const details = await fetchDetails(client, base.map((p) => p.slug));
  const packs = (await withSavedOdds(base.filter((p) => isNbaPack(p.slug, details.get(p.slug))), Date.now())).map((p): StoredPack => {
    const d = details.get(p.slug);
    return {
      ...p,
      price: d?.effectivePrice ?? p.price,
      perManager: d?.maxPurchasePerPack ?? null,
      supply: d?.remainingSupply ?? null,
      startsAt: d?.cardPackGroup?.startDate ?? null,
      boosted: boostedList(d?.boostedPackOdds),
    };
  });
  // Odds that failed for a signed-in manager are tried again soon, but not on every look at the shop.
  const whole = !signedIn || base.every(hasAllOdds);
  if (packs.length > 0) await setCached(key, packs, whole ? SHOP_TTL_MS : INCOMPLETE_TTL_MS);
  return packs;
}

interface PagePack {
  slug: string;
  title: string;
  bought: number | null;
}

/** MAIN world: titles in the page's language and how often this manager bought a limited pack. Self-contained. */
export function readPackStateFromPage(): PagePack[] {
  type Entity = Record<string, unknown>;
  const client = (window as unknown as { __APOLLO_CLIENT__?: { cache: { extract: () => Record<string, Entity> } } }).__APOLLO_CLIENT__;
  if (!client) return [];
  return Object.entries(client.cache.extract()).flatMap(([key, v]) =>
    key.startsWith("CardPack:") && typeof v.slug === "string" && typeof v.title === "string"
      ? [{ slug: v.slug, title: v.title, bought: typeof v.userPurchaseCount === "number" ? v.userPurchaseCount : null }]
      : [],
  );
}

async function readPageState(tabId: number | undefined): Promise<Map<string, PagePack>> {
  if (!chrome.scripting?.executeScript) return new Map();
  const tabIds =
    tabId !== undefined
      ? [tabId]
      : ((await chrome.tabs?.query({ url: ["https://sorare.com/nba/series/*", "https://sorare.com/*/nba/series/*"] }).catch(() => [])) ?? []).flatMap((t) =>
          t.id === undefined ? [] : [t.id],
        );
  const found = await Promise.all(
    tabIds.map((id) =>
      chrome.scripting
        .executeScript({ target: { tabId: id }, world: "MAIN", func: readPackStateFromPage })
        .then(([r]) => (Array.isArray(r?.result) ? (r.result as PagePack[]) : []))
        .catch(() => []),
    ),
  );
  return new Map(found.flat().map((p) => [p.slug, p]));
}

const playersKey = (slug: string) => `set_pack_players_v1:${slug}`;

/** Chance of each player in one pack, from what is already saved. */
export async function savedPlayerChances(slug: string): Promise<Record<string, number>> {
  const slots = (await getCached<Array<Record<string, number>>>(playersKey(slug), PLAYER_ODDS_TTL_MS))?.value ?? [];
  const miss: Record<string, number> = {};
  for (const slot of slots) for (const [player, p] of Object.entries(slot)) miss[player] = (miss[player] ?? 1) * (1 - Math.min(1, p));
  return Object.fromEntries(Object.entries(miss).map(([player, m]) => [player, 1 - m]));
}

/** Player chances per card of one pack. Only for signed-in managers (about 1,000 of Sorare's cost points per card). */
async function loadPlayerChances(client: ShopClient, pack: Pick<ShopPack, "slug" | "slots">): Promise<Array<Record<string, number>> | null> {
  const key = playersKey(pack.slug);
  const cached = await getCached<Array<Record<string, number>>>(key, PLAYER_ODDS_TTL_MS);
  if (cached) return cached.value;
  const data = await client
    .postGraphQL<{ market: { cardPack: Record<string, RawTierOdds[] | null> | null } | null }>(
      `query SetPackPlayers { market { cardPack(slug: "${pack.slug}") { ${pack.slots
        .map((_, i) => `s${i}: slotGameplayTierOdds(slotIndex: ${i}) { gameplayTier probabilityBasisPoint playerOdds { probabilityBasisPoint player { slug } } }`)
        .join(" ")} } } }`,
      {},
      key,
    )
    .catch(() => null);
  const raw = data?.market?.cardPack;
  const slots = pack.slots.map((_, i) => playerChances(raw?.[`s${i}`] ?? []));
  if (slots.length === 0 || slots.some((s) => Object.keys(s).length === 0)) return null;
  await setCached(key, slots, PLAYER_ODDS_TTL_MS);
  return slots;
}

/**
 * The players this manager still misses, and what each pack does about them. Sorare is only asked with
 * `full` and a sign-in; otherwise the answer uses what is already saved.
 */
export async function missingFinder(
  client: ShopClient,
  username: string,
  full: boolean,
): Promise<{ count: number | null; bySlot: (pack: Pick<ShopPack, "slug" | "slots">) => Promise<number[] | null> }> {
  const signedIn = client.hasElevatedAuth();
  const ask = full && signedIn;
  const collections = username
    ? await loadSetCollections(client, username, ask ? { missing: "all" } : { savedOnly: true }).catch(() => null)
    : null;
  const missing = collections ? allMissing(collections.teams) : null;
  return {
    count: collections ? openTeams(collections.teams).reduce((s, t) => s + t.totalPlayers - t.ownedPlayers, 0) : null,
    bySlot: async (pack) => {
      if (!missing || missing.size === 0 || !signedIn) return null;
      const players = ask
        ? await loadPlayerChances(client, pack)
        : ((await getCached<Array<Record<string, number>>>(playersKey(pack.slug), PLAYER_ODDS_TTL_MS))?.value ?? null);
      return players ? missingChances(players, missing) : null;
    },
  };
}

/**
 * Everything the pack advice needs. `full` also loads the chances of missing players;
 * without it the answer comes quickly and uses only what is already saved.
 */
export async function loadSetShop(
  client: ShopClient,
  settings: Pick<UserSettings, "username" | "commonEssence" | "walletBalance">,
  options: { full?: boolean; refresh?: boolean; tabId?: number } = {},
): Promise<SetShopData> {
  let packs: StoredPack[] = [];
  let error: string | undefined;
  try {
    await syncPacksFromOpenTabs().catch(() => undefined);
    packs = await loadPacks(client, options.refresh === true);
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  const page = await readPageState(options.tabId);
  const missing = await missingFinder(client, settings.username, options.full === true);
  const sets = await fetchActiveSets((query, key) => client.postGraphQL<ActiveSetsResponse>(query, {}, key));
  const withPage = await Promise.all(
    packs.map(async (p): Promise<ShopPack> => {
      const seen = page.get(p.slug);
      return {
        ...p,
        pageTitle: seen?.title ?? null,
        buysLeft: buysLeft(p, seen?.bought ?? 0),
        missingBySlot: await missing.bySlot(p),
      };
    }),
  );
  return {
    packs: withPage,
    fetchedAt: Date.now(),
    ...(error ? { error } : {}),
    shopStatus: await getSavedShopStatus(),
    gems: settings.walletBalance?.gemsAmount ?? null,
    essence: typeof settings.commonEssence === "number" ? settings.commonEssence : null,
    missingCount: missing.count,
    setEndMs: sets.length === 1 ? sets[0].endMs : null,
    signedIn: client.hasElevatedAuth(),
  };
}
