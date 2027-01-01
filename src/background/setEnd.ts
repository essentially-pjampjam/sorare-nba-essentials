import { type CollectReward, isSetEnding, type SetCollectTask, type SetEndData } from "../calculators/setEndMath";
import { fetchGamesUntil } from "./externalDataClient";
import { type ActiveSetsResponse, fetchActiveSets } from "./setPlayCalls";
import { savedPlayerChances, type ShopClient } from "./setShop";

export const SET_COLLECT_KEY = "set_collect_v1";

interface PageCollect {
  user: string | null;
  setSlug: string;
  closesAt: string | null;
  tasks: SetCollectTask[];
}

interface SavedCollect extends PageCollect {
  readAt: number;
}

/** MAIN world: the open steps of the NBA Collect missions of a Set. Self-contained; null when the page has none. */
export function readSetCollectFromPage(): PageCollect | null {
  type Entity = Record<string, unknown>;
  const client = (window as unknown as { __APOLLO_CLIENT__?: { cache: { extract: () => Record<string, Entity> } } }).__APOLLO_CLIENT__;
  if (!client) return null;
  const ex = client.cache.extract();
  const deref = (v: unknown): Entity | null => {
    if (!v || typeof v !== "object") return null;
    const ref = (v as { __ref?: unknown }).__ref;
    return typeof ref === "string" ? (ex[ref] ?? null) : (v as Entity);
  };
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const reward = (t: Entity): CollectReward => {
    const field = Object.keys(t).find((k) => k.startsWith("rewardConfigs"));
    const list = field && Array.isArray(t[field]) ? (t[field] as unknown[]).map(deref).filter((r): r is Entity => r !== null) : [];
    const gems = list.find((r) => r.currency === "COMMON_GEM");
    if (gems) return { kind: "gems", amount: num(gems.amount) };
    const shards = list.find((r) => r.__typename === "CardShardRewardConfig");
    if (shards) return { kind: shards.cardSet ? "essence" : "limited_essence", amount: num(shards.quantity) };
    const packs = list.filter((r) => r.__typename === "CardPacksRewardConfig").length;
    return packs > 0 ? { kind: "pack", amount: packs } : { kind: "other", amount: 0 };
  };
  let setSlug = "";
  let closesAt: string | null = null;
  const tasks: SetCollectTask[] = [];
  for (const t of Object.values(ex)) {
    const teams = t?.__typename === "CompleteCollectionsCountTargetTask";
    if (!teams && t?.__typename !== "CardsCountTargetTask") continue;
    // Only missions with a title are the current step; the others are finished steps of a mission.
    if (typeof t.title !== "string" || !t.title || t.aasmState === "CLAIMED" || t.expired === true) continue;
    // One page can hold NBA and Football: only the NBA ones say "nba-" in their name.
    if (typeof t.taskConfigSlug !== "string" || !t.taskConfigSlug.startsWith("nba-")) continue;
    const set = deref(t.cardSet);
    if (typeof set?.slug === "string") {
      setSlug = set.slug;
      if (typeof set.endDate === "string") closesAt = set.endDate;
    }
    const cardsKey = Object.keys(t).find((k) => k.startsWith("myRelatedCards"));
    const nodes = cardsKey ? (deref(t[cardsKey])?.nodes as unknown[] | undefined) : undefined;
    const sampleTeams = (nodes ?? []).flatMap((n) => {
      const slug = deref(deref(n)?.anyTeam)?.slug;
      return typeof slug === "string" ? [slug] : [];
    });
    tasks.push({
      title: t.title,
      counts: teams ? "teams" : "cards",
      progress: num(t.progress),
      target: num(t.target),
      reward: reward(t),
      sampleTeams: [...new Set(sampleTeams)],
    });
  }
  const me = Object.values(ex).find((e) => e?.__typename === "CurrentUser");
  return tasks.length > 0 && setSlug ? { user: typeof me?.slug === "string" ? me.slug.toLowerCase() : null, setSlug, closesAt, tasks } : null;
}

async function saved(): Promise<SavedCollect | null> {
  const raw = await chrome.storage.local.get(SET_COLLECT_KEY);
  return (raw[SET_COLLECT_KEY] as SavedCollect | undefined) ?? null;
}

async function readTab(tabId: number): Promise<void> {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: readSetCollectFromPage });
  const page = res?.result as PageCollect | null | undefined;
  if (!page) return;
  const before = await saved();
  // Sorare only loads the cards of the mission that is open, so teams seen before are kept.
  const old = before && before.setSlug === page.setSlug && before.user === page.user ? before.tasks : [];
  const tasks = page.tasks.map((t) =>
    t.sampleTeams.length > 0 ? t : { ...t, sampleTeams: old.find((o) => o.title === t.title)?.sampleTeams ?? [] },
  );
  // The time alone is no news: the panel loads again whenever this entry changes.
  if (before && JSON.stringify({ ...page, tasks }) === JSON.stringify({ user: before.user, setSlug: before.setSlug, closesAt: before.closesAt, tasks: before.tasks })) return;
  await chrome.storage.local.set({ [SET_COLLECT_KEY]: { ...page, tasks, readAt: Date.now() } satisfies SavedCollect });
}

const SET_PAGES = ["https://sorare.com/nba/series/*", "https://sorare.com/*/nba/series/*"];

async function readOpenTabs(): Promise<void> {
  if (!chrome.scripting?.executeScript || !chrome.tabs?.query) return;
  const tabs = await chrome.tabs.query({ url: SET_PAGES }).catch(() => []);
  for (const t of tabs) if (t.id !== undefined) await readTab(t.id).catch(() => undefined);
}

/** Reads the Collect missions whenever Sorare's Collect page is opened. */
export function watchCollectPage(): void {
  if (!chrome.tabs?.onUpdated || !chrome.scripting) return;
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    if ((info.status !== "complete" && !info.url) || !/\/nba\/series\/.*[?&]missions=collect/.test(tab.url ?? "")) return;
    for (const wait of [2_500, 7_000]) setTimeout(() => void readTab(tabId).catch(() => undefined), wait);
  });
}

const ask = (client: Pick<ShopClient, "postGraphQL">) => (query: string, key: string) => client.postGraphQL<ActiveSetsResponse>(query, {}, key);

/** The one running Set; null between two Sets or when Sorare names two. */
export async function loadActiveSet(client: Pick<ShopClient, "postGraphQL">): Promise<{ slug: string; endMs: number | null } | null> {
  const sets = await fetchActiveSets(ask(client));
  return sets.length === 1 ? sets[0] : null;
}

/** What the end-of-Set plan needs; null outside the last week of a Set. */
export async function loadSetEnd(client: Pick<ShopClient, "postGraphQL">, username: string, packSlugs: string[] = []): Promise<SetEndData | null> {
  const set = await loadActiveSet(client);
  // The closing time is only known further down, so this first look allows a day after the last game.
  if (!set || set.endMs === null || !isSetEnding(set.endMs, Date.now(), set.endMs + 24 * 3_600_000)) return null;
  await readOpenTabs();
  const user = username.trim().toLowerCase();
  const collect = await saved();
  const mine = collect && collect.setSlug === set.slug && (collect.user === null || collect.user === user) ? collect : null;
  const closes = Date.parse(mine?.closesAt ?? "");
  const closesMs = Number.isFinite(closes) ? closes : null;
  if (!isSetEnding(set.endMs, Date.now(), closesMs)) return null;
  const games = (await fetchGamesUntil(set.endMs).catch(() => null)) ?? [];
  return {
    setSlug: set.slug,
    lastGameMs: set.endMs,
    closesMs,
    tasks: mine?.tasks ?? null,
    games: games.map((g) => ({ tipMs: Date.parse(g.tipOffIso), teamSlugs: [g.homeTeamSlug, g.awayTeamSlug] })),
    playerChances: Object.fromEntries(
      await Promise.all(packSlugs.slice(0, 12).map(async (slug) => [slug, await savedPlayerChances(slug)] as const)),
    ),
  };
}
