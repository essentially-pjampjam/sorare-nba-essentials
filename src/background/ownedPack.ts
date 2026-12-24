import type { OwnedPackData, ShopPack } from "../calculators/packChoiceMath";
import type { PackTierOdds, SetPackInfo } from "../shared/types";
import { getCached, setCached } from "./cache";
import { boostedList, missingFinder, type ShopClient, withSavedOdds } from "./setShop";

/** Packs the manager already has (Daily Pack, Bronze+, rewards, a pack just bought): which one, and its odds. */

const PACK_TTL_MS = 10 * 60_000;
const NO_ODDS_TTL_MS = 60_000;
/** Each card costs Sorare about 1,000 points, so one request holds five at most (as for the shop packs). */
const MAX_CARDS = 5;

export interface PagePack {
  id: string;
  slug: string;
}

/** MAIN world: the manager's packs in Sorare's page data, with the kind of each. Self-contained. */
export function readPacksOnPage(): PagePack[] {
  type Entity = Record<string, unknown>;
  const client = (window as unknown as { __APOLLO_CLIENT__?: { cache: { extract: () => Record<string, Entity> } } }).__APOLLO_CLIENT__;
  if (!client) return [];
  const all = client.cache.extract();
  return Object.entries(all).flatMap(([id, v]) => {
    if (!id.startsWith("Pack:")) return [];
    const ref = (v.cardPack as { __ref?: string } | null | undefined)?.__ref;
    const slug = ref ? (all[ref]?.slug ?? /"slug":"([^"]+)"/.exec(ref)?.[1]) : undefined;
    return typeof slug === "string" ? [{ id, slug }] : [];
  });
}

export async function readPagePacks(tabId: number): Promise<PagePack[]> {
  const [result] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: readPacksOnPage });
  return Array.isArray(result?.result) ? (result.result as PagePack[]) : [];
}

type RawOdds = Array<{ gameplayTier: string; probabilityBasisPoint: number }> | null;
interface RawPack {
  title: string | null;
  cardsCount: number | null;
  category: string | null;
  boostedPackOdds: Array<{ probabilityBasisPoint: number; cardPack: { title: string } | null }> | null;
}
type StoredPack = Omit<ShopPack, "missingBySlot">;

async function fetchPack(client: ShopClient, slug: string): Promise<StoredPack | null> {
  const key = `owned_pack_v1:${client.hasElevatedAuth() ? "odds" : "open"}:${slug}`;
  const cached = await getCached<StoredPack>(key, PACK_TTL_MS);
  if (cached) return cached.value;
  const data = await client.postGraphQL<{ market: { cardPack: RawPack | null } | null }>(
    `query OwnedPack { market { cardPack(slug: "${slug}") { title cardsCount category boostedPackOdds { probabilityBasisPoint cardPack { title } } } } }`,
    {},
    key,
  );
  const raw = data.market?.cardPack;
  if (!raw?.title || !raw.cardsCount) return null;
  let slots: PackTierOdds[][] = [];
  if (client.hasElevatedAuth() && raw.cardsCount <= MAX_CARDS) {
    const wanted = Array.from({ length: raw.cardsCount }, (_, i) => `s${i}: slotGameplayTierOdds(slotIndex: ${i}) { gameplayTier probabilityBasisPoint }`);
    const odds = await client
      .postGraphQL<{ market: { cardPack: Record<string, RawOdds> | null } | null }>(
        `query OwnedPackOdds { market { cardPack(slug: "${slug}") { ${wanted.join(" ")} } } }`,
        {},
        `${key}:odds`,
      )
      .catch(() => null);
    const bySlot = wanted.map((_, i) => odds?.market?.cardPack?.[`s${i}`] ?? []);
    if (bySlot.every((s) => s.length > 0)) slots = bySlot.map((s) => s.map((o) => ({ tier: o.gameplayTier, basisPoints: o.probabilityBasisPoint })));
  }
  const info: SetPackInfo = { slug, title: raw.title, price: 0, currency: "", category: raw.category, endDate: null, cardsCount: raw.cardsCount, slots };
  const [withOdds] = await withSavedOdds([info], Date.now());
  const pack: StoredPack = { ...withOdds, pageTitle: null, buysLeft: null, boosted: boostedList(raw.boostedPackOdds) };
  await setCached(key, pack, slots.length > 0 || !client.hasElevatedAuth() ? PACK_TTL_MS : NO_ODDS_TTL_MS);
  return pack;
}

/** `full` also loads the chance of a missing player. Null when Sorare does not know the pack. */
export async function loadOwnedPack(client: ShopClient, username: string, slug: string, full: boolean): Promise<OwnedPackData | null> {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const pack = await fetchPack(client, slug);
  if (!pack) return null;
  const missing = await missingFinder(client, username, full);
  return { pack: { ...pack, missingBySlot: await missing.bySlot(pack) }, missingCount: missing.count, signedIn: client.hasElevatedAuth() };
}
