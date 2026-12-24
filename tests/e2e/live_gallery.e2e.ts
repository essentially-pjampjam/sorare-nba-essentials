import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { GalleryResult } from "../../src/shared/types.ts";
import { type ChromeMockHandle, createDefaultFetchHandler, installChromeAndFetchMock } from "./helpers/chromeMock.ts";
import { closeContractLoader, requireContractModule } from "./helpers/contractLoader.ts";

const PAGE = "https://sorare.com/nba/series/my-cards/cards/common";
const node = (id: number, rarity: string) => ({
  slug: `player-${id}-2026-${rarity}-${id}`,
  rarityTyped: rarity,
  seasonYear: 2026,
  serialNumber: id,
  anyPlayer: { slug: `player-${id}`, displayName: `Player ${id}` },
  anyTeam: { slug: "team", name: "Team" },
});

type Message = { type: string; status?: { updating: boolean; changed: object }; slugs?: string[]; gallery?: GalleryResult };
let mock: ChromeMockHandle;
let common = [node(1, "common"), node(2, "common"), node(3, "common")];
let galleryRequests: string[] = [];
let got: Message[] = [];
let hold: Promise<void> | null = null;
let pages: Array<Record<string, unknown>> = [{ error: "not ready" }];
const tabListeners: Array<(id: number, info: object, tab: object) => void> = [];
let port: chrome.runtime.Port | null = null;

const page = () =>
  ({ id: mock.chrome.runtime.id, url: PAGE, tab: { id: 1, url: PAGE, index: 0 } }) as unknown as chrome.runtime.MessageSender;
const send = (message: unknown, from?: chrome.runtime.MessageSender) =>
  mock.triggerRuntimeMessage(message, from) as Promise<{ ok: boolean; data?: unknown }>;
const essence = (value: number) => send({ type: "DETECTED_ESSENCE_FROM_CONTENT", balances: { common: value } }, page());
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const manual = async (scope = "all") => {
  const loading = send({ type: "FETCH_GALLERY_FOR_LINEUPS", username: "me", forceRefresh: true, scope });
  await pass(20_000);
  return (await loading).data as GalleryResult;
};
const openPanel = () => {
  port = mock.chrome.runtime.connect({ name: "jamassist-sidepanel" });
  port.onMessage.addListener((m) => void got.push(m as Message));
};
const reloads = () => got.filter((m) => m.type === "GALLERY_REFRESHED");

beforeAll(async () => {
  const fallback = createDefaultFetchHandler();
  mock = installChromeAndFetchMock({
    fetchHandler: async (input, init) => {
      const body = String(init?.body);
      if (!body.includes("GalleryAndFixtures")) return fallback(input, init);
      const isCommon = body.includes("rarities: [common]");
      galleryRequests.push(isCommon ? "common" : "pro");
      await hold;
      const cards = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: isCommon ? common : [node(9, "limited")] };
      return new Response(JSON.stringify({ data: { user: { cards }, so5: { featuredSo5Fixtures: [] } } }));
    },
  });
  Object.assign(mock.chrome, { scripting: {
      executeScript: async ({ target }: { target: { tabId: number } }) => {
        const at = mock.openedTabs.findIndex((t) => t.id === target.tabId);
        return [{ result: pages[at] ?? pages[0] }];
      },
    } });
  Object.assign(mock.chrome.tabs, { onUpdated: { addListener: (fn: (typeof tabListeners)[number]) => tabListeners.push(fn) } });
  await requireContractModule("src/background/index.ts");
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 24, 12) });
  await send({ type: "SAVE_SETTINGS", settings: { username: "me", commonEssence: 6000 } });
}, 60_000);
afterAll(async () => {
  vi.useRealTimers();
  mock.restore();
  await closeContractLoader();
});

describe("cards follow Sorare's page", () => {
  it("removes scrapped cards at once when Sorare pays, then reloads the Set cards once", async () => {
    openPanel();
    expect((await manual()).commonCards).toHaveLength(3);
    got = [];
    galleryRequests = [];

    const slugs = [common[0].slug, common[1].slug];
    expect((await send({ type: "SCRAP_PRESSED_ON_PAGE", cardSlugs: slugs, essence: 630 }, page())).data).toBe(true);
    expect(got.some((m) => m.type === "GALLERY_CARDS_REMOVED")).toBe(false);
    await essence(6630);
    expect(got.find((m) => m.type === "GALLERY_CARDS_REMOVED")?.slugs).toEqual(slugs);
    const saved = await send({ type: "FETCH_GALLERY_FOR_LINEUPS", username: "me", cacheOnly: true });
    expect((saved.data as GalleryResult).commonCards.map((c) => c.slug)).toEqual([common[2].slug]);

    // Sorare's list still holds the old cards for a moment: they must not come back.
    await pass(9000);
    expect(galleryRequests).toEqual([]);
    await pass(30_000);
    expect(reloads()).toHaveLength(1);
    expect(new Set(galleryRequests)).toEqual(new Set(["common"]));
    expect(reloads()[0].gallery?.commonCards.map((c) => c.slug)).toEqual([common[2].slug]);
    expect(got.filter((m) => m.type === "GALLERY_LIVE_STATUS").at(-1)?.status).toMatchObject({ changed: {}, updating: false });
    common = [common[2]];
  });

  it("removes nothing when the scrap was cancelled, and holds the next automatic load for 2 minutes", async () => {
    got = [];
    galleryRequests = [];
    await send({ type: "SCRAP_PRESSED_ON_PAGE", cardSlugs: [common[0].slug], essence: 40 }, page());
    await essence(6700);
    await pass(30_000);
    expect(got.some((m) => m.type === "GALLERY_CARDS_REMOVED")).toBe(false);
    expect(galleryRequests).toEqual([]);

    // The player's own Refresh goes at once and settles it.
    await manual("set");
    expect(galleryRequests).toEqual(["common"]);
    await pass(300_000);
    expect(reloads()).toHaveLength(0);
  });

  it("asks Sorare for nothing while the panel is closed, and catches up when it opens", async () => {
    port?.disconnect();
    got = [];
    galleryRequests = [];
    await essence(700);
    await pass(600_000);
    expect(galleryRequests).toEqual([]);
    openPanel();
    await pass(30_000);
    expect(reloads()).toHaveLength(1);
  });

  it("waits while no Sorare tab is open and goes on when one opens again", async () => {
    await pass(300_000);
    got = [];
    galleryRequests = [];
    const tabs = mock.openedTabs.splice(0);
    await essence(650);
    await pass(600_000);
    expect(galleryRequests).toEqual([]);
    expect(got.filter((m) => m.type === "GALLERY_LIVE_STATUS").at(-1)?.status?.updating).toBe(false);
    mock.openedTabs.push(...tabs);
    for (const fn of tabListeners) fn(1, { status: "complete" }, { id: 1, url: PAGE });
    await pass(30_000);
    expect(reloads()).toHaveLength(1);
  });

  it("never cancels the player's own Refresh", async () => {
    await pass(300_000);
    const mine = send({ type: "FETCH_GALLERY_FOR_LINEUPS", username: "me", forceRefresh: true, scope: "pro" });
    await pass(0);
    const auto = send({ type: "FETCH_GALLERY_FOR_LINEUPS", username: "me", forceRefresh: true, scope: "set", automatic: true });
    await pass(20_000);
    await auto;
    expect(await mine).toMatchObject({ ok: true, data: { username: "me" } });
  });

  it("lets only one of two automatic loads by the panel through", async () => {
    await pass(300_000);
    galleryRequests = [];
    const auto = async () => {
      const res = send({ type: "FETCH_GALLERY_FOR_LINEUPS", username: "me", forceRefresh: true, scope: "pro", automatic: true });
      await pass(20_000);
      await res;
    };
    await auto();
    const after = galleryRequests.length;
    expect(after).toBeGreaterThan(0);
    await auto();
    expect(galleryRequests).toHaveLength(after);
  });

  it("does not use up the automatic turn when saved cards are enough", async () => {
    await pass(300_000);
    await manual();
    got = [];
    await send({ type: "FETCH_GALLERY_FOR_LINEUPS", username: "me", automatic: true });
    await essence(660);
    await pass(20_000);
    expect(reloads()).toHaveLength(1);
  });

  it("loads the Set cards when the page shows fewer gems", async () => {
    await pass(300_000);
    await manual();
    const wallet = (gemsAmount: number) => send({ type: "DETECTED_WALLET_FROM_CONTENT", wallet: { gemsAmount } }, page());
    await wallet(500);
    got = [];
    await pass(30_000);
    expect(reloads()).toHaveLength(0);
    await wallet(400);
    await pass(30_000);
    expect(reloads()).toHaveLength(1);
  });

  it("follows the card count of the page, but not a count the panel already has or an old second tab", async () => {
    const count = (common: number, total = common + 1) => ({ userSlug: "me", essenceByRarity: {}, xpReserveByRarity: {}, cooldowns: [], marketCredits: [], gemsAmount: null, energyAmount: null, advent: {}, ownedCardSlugs: [], ownedCardCount: total, ownedCommonCount: common });
    const sync = () => send({ type: "SYNC_ACCOUNT_STATE_FROM_TABS" });
    await pass(300_000);
    await manual();
    pages = [count(3)];
    await sync();
    got = [];
    // The panel already holds one Set and one Pro card: Sorare's page only catches up.
    pages = [count(1)];
    await sync();
    await pass(30_000);
    expect(reloads()).toHaveLength(0);

    mock.openedTabs.push({ id: 77, url: PAGE });
    pages = [count(1), count(3)];
    await sync();
    await pass(30_000);
    expect(reloads()).toHaveLength(0);
    mock.openedTabs.pop();

    pages = [count(2)];
    await sync();
    await pass(30_000);
    expect(reloads()).toHaveLength(1);
    pages = [{ error: "not ready" }];
  });

  it("prices the new cards when a load is still running", async () => {
    await pass(300_000);
    await manual();
    common = [node(5, "common"), node(6, "common")];
    let release = () => {};
    hold = new Promise((resolve) => (release = resolve));
    const loading = send({ type: "FETCH_GALLERY_FOR_LINEUPS", username: "me", forceRefresh: true, scope: "set" });
    await pass(5000);
    const pricing = send({ type: "PRICE_GALLERY_CARDS", username: "me", rarity: "limited", currency: "EUR" });
    await pass(1000);
    hold = null;
    release();
    await pass(60_000);
    await loading;
    expect(((await pricing).data as GalleryResult).commonCards).toHaveLength(2);
    const saved = await send({ type: "FETCH_GALLERY_FOR_LINEUPS", username: "me", cacheOnly: true });
    expect((saved.data as GalleryResult).commonCards).toHaveLength(2);
  });
});
