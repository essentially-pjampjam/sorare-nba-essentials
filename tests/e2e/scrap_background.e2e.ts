import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ChromeMockHandle, installChromeAndFetchMock } from "./helpers/chromeMock";
import { closeContractLoader, requireContractModule } from "./helpers/contractLoader";
import { createMiniDocument, MiniHTMLElement } from "./helpers/domHarness";

const GALLERY = "https://sorare.com/nba/series/my-cards/cards/common";
const sender = { id: "", url: GALLERY, tab: { id: 1, url: GALLERY, index: 0 } } as unknown as chrome.runtime.MessageSender;
let mock: ChromeMockHandle;

beforeAll(async () => {
  mock = installChromeAndFetchMock();
  sender.id = mock.chrome.runtime.id;
  await requireContractModule("src/background/index.ts");
}, 60_000);
afterAll(async () => {
  mock.restore();
  await closeContractLoader();
});

type Reply = { ok: boolean; data?: unknown; error?: string };
const send = (message: unknown, from?: chrome.runtime.MessageSender) => mock.triggerRuntimeMessage(message, from) as Promise<Reply>;

describe("scrap helper list", () => {
  const targets = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      playerSlug: `p${i}`, playerName: `Player ${i}`, count: 2, allowExcessShiny: false,
      cardSlugs: [`p${i}-a`, `p${i}-b`], estimatedEssence: 10, hasEstimates: true,
    }));
  const start = (list: unknown[]) =>
    send({ type: "START_SET_SCRAP_HELPER", targets: list, totalCards: 1, totalEssence: 1, hasEstimates: true, targetUrl: GALLERY });

  it("passes every player on, with a total that matches the list", async () => {
    mock.openedTabs.splice(0, mock.openedTabs.length, { id: 1, url: GALLERY, active: true, windowId: 1 });
    mock.sentMessages.length = 0;
    expect((await start([...targets(300), { playerName: "Broken", count: 1 }])).ok).toBe(true);
    const shown = mock.sentMessages.map((m) => m.message as { type?: string; targets?: unknown[]; totalCards?: number }).find((m) => m.type === "SHOW_SCRAP_HELPER");
    expect(shown?.targets).toHaveLength(300);
    expect(shown?.totalCards).toBe(600);
  });

  it("says so when the list is too long, instead of cutting it", async () => {
    expect(await start(targets(5001))).toMatchObject({ ok: false, error: expect.stringContaining("5001") });
  });
});

describe("detected username", () => {
  it("forgets a name the old detection got wrong, also where it was filled in by itself", async () => {
    mock.storageData.jamassist_detected_username = "star";
    expect((await send({ type: "GET_DETECTED_USERNAME" })).data).toBeNull();
    await send({ type: "SAVE_SETTINGS", settings: { username: "star", usernameLockedByUser: false } });
    await send({ type: "DETECTED_USERNAME_FROM_CONTENT", username: "pjampjam", sourceUrl: GALLERY }, sender);
    expect((await send({ type: "GET_DETECTED_USERNAME" })).data).toBe("pjampjam");
    expect((await send({ type: "GET_SETTINGS" })).data).toMatchObject({ username: "pjampjam" });
    expect(mock.storageData.jamassist_detected_username).toBeUndefined();
  });

  it("keeps a name the player typed", async () => {
    mock.storageData.jamassist_detected_username = "star";
    await send({ type: "SAVE_SETTINGS", settings: { username: "star", usernameLockedByUser: true } });
    await send({ type: "DETECTED_USERNAME_FROM_CONTENT", username: "pjampjam", sourceUrl: GALLERY }, sender);
    expect((await send({ type: "GET_SETTINGS" })).data).toMatchObject({ username: "star" });
  });
});

describe("reading card slugs from Sorare's page", () => {
  type Fiber = Record<string, unknown>;

  it("reads the card an element shows now, not the one it showed before, and splits identical copies", async () => {
    const doc = createMiniDocument(
      `<main><div id="wrap"><div id="a"><img src="https://assets.sorare.com/cardsamplepicture/aaaaaaaa/x.png"></div>
       <div id="b"><img src="https://assets.sorare.com/cardsamplepicture/aaaaaaaa/x.png"></div></div></main>`,
      GALLERY,
    );
    const el = (sel: string) => doc.querySelector(sel) as MiniHTMLElement;
    for (const node of doc.querySelectorAll("div")) {
      node.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 200, bottom: 300, width: 200, height: 300 });
    }
    const rootState: { current?: Fiber } = {};
    const tree = (slugA: string, slugB: string) => {
      const host = (type: string, stateNode: unknown): Fiber => ({ type, stateNode, memoizedProps: {}, child: null, sibling: null, return: null });
      const link = (parent: Fiber, ...kids: Fiber[]) => {
        parent.child = kids[0] ?? null;
        kids.forEach((k, i) => Object.assign(k, { return: parent, sibling: kids[i + 1] ?? null }));
        return parent;
      };
      const card = (id: string, slug: string) => {
        const img = host("img", el(`#${id} img`));
        const box = link(host("div", el(`#${id}`)), img);
        return { img, fiber: link({ type: () => null, memoizedProps: { card: { slug } }, child: null, sibling: null, return: null }, box) };
      };
      const a = card("a", slugA);
      const b = card("b", slugB);
      const top: Fiber = { type: null, stateNode: rootState, memoizedProps: null, child: null, sibling: null, return: null };
      link(top, link(host("main", el("main")), link(host("div", el("#wrap")), a.fiber, b.fiber)));
      return { top, a, b };
    };
    const before = tree("old-player-2026-common-1", "old-player-2026-common-2");
    const now = tree("derrick-white-2026-common-1", "derrick-white-2026-common-2");
    rootState.current = now.top;
    // React leaves the elements pointing at the version they were created with.
    Object.assign(el("#a img"), { __reactFiber$x: before.a.img });
    Object.assign(el("#b img"), { __reactFiber$x: before.b.img });

    const globals = globalThis as unknown as Record<string, unknown>;
    const saved = ["document", "window", "Element", "HTMLElement"].map((k) => [k, globals[k]] as const);
    Object.assign(mock.chrome, {
      scripting: {
        executeScript: async ({ func }: { func: () => unknown }) => {
          Object.assign(globals, { document: doc, window: {}, Element: MiniHTMLElement, HTMLElement: MiniHTMLElement });
          try {
            return [{ result: func() }];
          } finally {
            for (const [k, v] of saved) globals[k] = v;
          }
        },
      },
    });
    expect(await send({ type: "STAMP_SCRAP_GALLERY_CELLS" }, sender)).toEqual({ ok: true, data: 2 });
    const slugOf = (id: string) => el(`#${id}`).getAttribute("data-jamassist-card-slug");
    expect([slugOf("a"), slugOf("b"), slugOf("wrap")]).toEqual(["derrick-white-2026-common-1", "derrick-white-2026-common-2", null]);
  });
});
