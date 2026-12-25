import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SetShopData } from "../../src/calculators/packChoiceMath";
import { placePane } from "../../src/content/packPane";
import { createShopPackAdvisor, isSetShopUrl, type ShopPackAdvisor } from "../../src/content/shopPackAdvisor";
import { shopData, shopPack } from "../fixtures/packShop";
import { installChromeAndFetchMock } from "./helpers/chromeMock";
import { createMiniDocument, type MiniDocument, MiniHTMLElement, runContentScriptInVm } from "./helpers/domHarness";

const SHOP = "https://sorare.com/nba/series/market";
const card = (title: string, price: string, extra = "") =>
  `<div class="card"><div><button><img alt="${title}"></button></div><div>${extra}<h3>${title}</h3><p>4 cards</p></div><div><div></div><button class="pill">${price}</button></div></div>`;
/** Built like the live Shop page of 2026-12-24. */
const PAGE = `<html><body><main>
  <section><h2>December Solstice</h2><button>Get for 60 (1 left)</button></section>
  <section>${card("December Solstice", "60", "<span>1 left</span>")}</section>
  <section>${card("Gold", "50")}${card("Silver", "10")}${card("Bronze", "1000")}
    <div class="card"><div><button><img alt="Bronze+"></button></div><div><h3>Bronze+</h3><p>6/10</p></div></div></section>
  <section>${card("100 gems", "Buy for €24.95")}${card("Gem bundle", "€4.99")}${card("Some football pack", "60")}</section>
</main></body></html>`;

let doc: MiniDocument;
let docListeners: Map<string, Set<(e: unknown) => void>>;
let sent: Array<{ type: string; full?: boolean }>;
let answer: (data: SetShopData | null) => void;
let focused: MiniHTMLElement | null;
let runtime: { id?: string };
let advisor: ShopPackAdvisor;
let location: { href: string };
type StorageListener = (changes: Record<string, { newValue: unknown }>, area: string) => void;
let storageListeners: Set<StorageListener>;
let resized: (() => void) | null;

const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top });
/** Card 282 px wide with an 80 px buy pill in its middle; the pane is 320 x 300. */
function layout(cardWidth = 282, pillWidth = 80): void {
  doc.querySelectorAll(".card").forEach((c, i) => {
    c.getBoundingClientRect = () => box(20 + i * 300, 200, cardWidth, 380);
    const pill = c.querySelector(".pill");
    if (!pill) return;
    pill.getBoundingClientRect = () => box(20 + i * 300 + (cardWidth - pillWidth) / 2, 500, pillWidth, 32);
    Object.assign(pill, { offsetLeft: (cardWidth - pillWidth) / 2, offsetTop: 300, offsetWidth: pillWidth, offsetHeight: 32 });
  });
}

beforeEach(() => {
  doc = createMiniDocument(PAGE, SHOP);
  docListeners = new Map();
  doc.addEventListener = (type, fn) => void docListeners.set(type, (docListeners.get(type) ?? new Set()).add(fn));
  doc.removeEventListener = (type, fn) => void docListeners.get(type)?.delete(fn);
  layout();
  sent = [];
  focused = null;
  runtime = { id: "ext" };
  location = { href: SHOP };
  vi.spyOn(MiniHTMLElement.prototype, "focus").mockImplementation(function (this: MiniHTMLElement) {
    focused = this;
  });
  let waiting: Array<(r: unknown) => void> = [];
  answer = (data) => {
    const now = waiting;
    waiting = [];
    for (const cb of now) cb(data ? { ok: true, data } : { ok: false });
  };
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", {
    location,
    innerWidth: 1316,
    innerHeight: 900,
    addEventListener: (type: string, fn: (e: unknown) => void) => type === "keydown" && doc.addEventListener(type, fn),
    removeEventListener: (type: string, fn: (e: unknown) => void) => doc.removeEventListener(type, fn),
  });
  resized = null;
  vi.stubGlobal("ResizeObserver", class {
    constructor(cb: () => void) {
      resized = cb;
    }
    observe() {}
    unobserve() {}
  });
  storageListeners = new Set();
  vi.stubGlobal("chrome", {
    storage: { onChanged: { addListener: (fn: StorageListener) => storageListeners.add(fn), removeListener: (fn: StorageListener) => storageListeners.delete(fn) } },
    runtime: Object.assign(runtime, {
      getURL: (p: string) => p,
      sendMessage: (msg: { type: string }, cb?: (r: unknown) => void) => {
        sent.push(msg);
        if (cb) waiting.push(cb);
      },
    }),
  });
  advisor = createShopPackAdvisor();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const hosts = () => doc.querySelectorAll("[data-jamassist-pack]");
const buttonOf = (host: MiniHTMLElement) => host.shadowRoot!.querySelector("button")!;
const buttonFor = (title: string) => buttonOf(hosts().find((h) => h.closest(".card")?.querySelector("h3")?.textContent === title)!);
const pane = () => doc.getElementById("jamassist-pack-pane");
const paneText = () => pane()?.shadowRoot?.querySelector(".pane")?.textContent ?? "";
const fire = (type: string, ev: Record<string, unknown>) => {
  for (const fn of [...(docListeners.get(type) ?? [])]) fn({ type, stopPropagation: () => {}, stopImmediatePropagation: () => {}, ...ev });
};
const ready = (data = shopData()) => {
  advisor.sync();
  answer(data);
};

/** Playing Today on 2026-12-25: a 640 px card whose title block is only as wide as its text. */
const live = (title: string, price: string) =>
  `<div class="wide"><div class="tight"><h3>${title}</h3><div><button class="pill">${price}</button></div><button>Details</button></div></div>`;
const LIVE_SILVER = shopPack({ slug: "divination-nba-silver-live-today-2026-12-25", title: "Silver Live Today", price: 10, category: "LIVE_TODAY", cardsCount: 3 });
const LIVE_BRONZE = shopPack({ ...LIVE_SILVER, slug: "divination-nba-bronze-live-today-2026-12-25", title: "Bronze Live Today", price: 1000, currency: "COMMON_ESSENCE" });

describe("Shop page pack buttons", () => {
  it("also shows at the Playing Today packs, whose title block has no room beside the price", () => {
    const section = createMiniDocument(`<html><body><section>${live("Silver Live Today", "10")}${live("Bronze Live Today", "1000")}</section></body></html>`, SHOP).querySelector("section")!;
    doc.querySelector("main")!.appendChild(section);
    const at = (left: number, width: number) => () => box(left, 300, width, 32);
    section.querySelectorAll(".wide").forEach((wide, i) => {
      const [cardLeft, tightLeft, tightWidth, pillLeft, pillWidth] = i === 0 ? [749, 994, 149, 1030, 77] : [1397, 1637, 159, 1671, 91];
      wide.getBoundingClientRect = at(cardLeft, 640);
      wide.querySelector(".tight")!.getBoundingClientRect = at(tightLeft, tightWidth);
      wide.querySelector(".pill")!.getBoundingClientRect = at(pillLeft, pillWidth);
    });
    const data = shopData();
    ready({ ...data, packs: [...data.packs, LIVE_SILVER, LIVE_BRONZE] });
    expect(hosts().map((h) => h.getAttribute("data-jamassist-pack"))).toEqual(expect.arrayContaining([LIVE_SILVER.slug, LIVE_BRONZE.slug]));
  });

  it("asks once and puts one button beside each pack that is certain", () => {
    advisor.sync();
    advisor.sync();
    expect(sent).toEqual([{ type: "GET_SET_SHOP", full: false }]);
    expect(hosts()).toHaveLength(0);
    answer(shopData());
    advisor.sync();
    expect(hosts().map((h) => h.closest(".card")?.querySelector("h3")?.textContent)).toEqual(["December Solstice", "Gold", "Silver", "Bronze"]);
    expect(sent).toHaveLength(1);
  });

  it("shows no button at cash offers, gem bundles, the banner, a locked pack or an unknown pack", () => {
    ready();
    for (const title of ["100 gems", "Gem bundle", "Bronze+", "Some football pack"]) {
      expect(hosts().some((h) => h.closest(".card")?.querySelector("h3")?.textContent === title)).toBe(false);
    }
    expect(doc.querySelector("section")?.querySelector("[data-jamassist-pack]")).toBeNull();
  });

  it("shows a ? at every pack and marks only the best one", () => {
    ready();
    expect(hosts().map((h) => buttonOf(h).textContent)).toEqual(["?", "?", "?", "?"]);
    expect(hosts().every((h) => buttonOf(h).classList.contains("round") && !buttonOf(h).querySelector("img"))).toBe(true);
    expect(hosts().filter((h) => buttonOf(h).querySelector(".dot"))).toHaveLength(1);
    expect(buttonFor("Gold").getAttribute("aria-label")).toBe("Best with the gems you have now: Gold");
    expect(buttonFor("Silver").getAttribute("aria-label")).toBe("Is Silver worth it?");
  });

  it("sits 8 px right of the buy pill at the same height", () => {
    ready();
    // Pill: left 101, width 80, top 300, height 32.
    expect(hosts()[0].style).toMatchObject({ position: "absolute", left: "189px", top: "302px" });
  });

  it("fits beside the widest buy pill and in a narrow card, and is left out where it would not fit", () => {
    layout(282, 91);
    ready();
    expect(hosts()).toHaveLength(4);
    layout(200);
    advisor.sync();
    expect(hosts()).toHaveLength(4);
    layout(140);
    advisor.sync();
    // The special offer stands alone in its row, so it still has room beside its card.
    expect(hosts().map((h) => h.closest(".card")?.querySelector("h3")?.textContent)).toEqual(["December Solstice"]);
  });

  it("comes back after Sorare draws a card again", () => {
    ready();
    const old = hosts()[1];
    old.remove();
    advisor.sync();
    expect(hosts()).toHaveLength(4);
  });

  it("stays beside Sorare's Confirm step and moves away from the wider button at once", () => {
    ready();
    const host = hosts()[1];
    const pill = host.closest(".card")!.querySelector(".pill")!;
    pill.textContent = "Confirm";
    Object.assign(pill, { offsetLeft: 86, offsetWidth: 110 });
    pill.getBoundingClientRect = () => box(320 + 86, 500, 110, 32);
    resized?.();
    expect(hosts()).toHaveLength(4);
    expect(hosts()[1]).toBe(host);
    expect(host.style.left).toBe("204px");
    expect(buttonOf(host).textContent).toBe("?");
  });

  it("leaves a card that now shows another pack", () => {
    ready();
    const gold = hosts()[1].closest(".card")!;
    gold.querySelector("h3")!.textContent = "Platinum";
    gold.querySelector(".pill")!.textContent = "Confirm";
    advisor.sync();
    expect(hosts()).toHaveLength(3);
  });

  it("removes buttons left by the script from before an update", () => {
    const old = doc.createElement("div");
    old.setAttribute("data-jamassist-pack", "x");
    doc.body.appendChild(old);
    ready();
    expect(hosts()).toHaveLength(4);
  });

  it("counts spent gems right away, also in an open pane", () => {
    ready();
    buttonFor("Gold").click();
    const asked = sent.length;
    for (const fn of storageListeners) fn({ jamassist_settings_v2: { newValue: { walletBalance: { gemsAmount: 20 } } } }, "local");
    expect(paneText()).toContain("Best if you save up: you need 30 gems more");
    expect(buttonFor("Silver").classList.contains("now")).toBe(true);
    expect(buttonFor("Gold").classList.contains("save")).toBe(true);
    expect(sent.length).toBe(asked + 1);
    buttonFor("Silver").click();
    expect(paneText()).toContain("Best with the 20 gems you have now: 2 Silver");
    expect(paneText()).toContain("If you save up: Gold (50 gems) gives 23% more 4★ cards per gem. 30 gems to go.");
    advisor.destroy();
    expect(storageListeners.size).toBe(0);
  });

  it("goes away on another page and when the extension was reloaded", () => {
    ready();
    buttonFor("Gold").click();
    location.href = "https://sorare.com/nba/series/play";
    advisor.sync();
    expect(hosts()).toHaveLength(0);
    expect(pane()).toBeNull();
    location.href = SHOP;
    ready();
    expect(hosts()).toHaveLength(4);
    runtime.id = undefined;
    advisor.sync();
    expect(hosts()).toHaveLength(0);
  });

  it("drops an answer that arrives after leaving the shop", () => {
    advisor.sync();
    location.href = "https://sorare.com/nba/market";
    advisor.sync();
    answer(shopData());
    expect(hosts()).toHaveLength(0);
  });

  it("shows nothing when the packs could not be loaded", () => {
    advisor.sync();
    answer(null);
    expect(hosts()).toHaveLength(0);
    advisor.sync();
    expect(sent).toHaveLength(1);
  });

  it("never presses one of Sorare's buttons", () => {
    const pressed: string[] = [];
    for (const b of doc.querySelectorAll("button")) b.addEventListener("click", () => pressed.push(b.textContent));
    ready();
    for (const h of hosts()) buttonOf(h).click();
    fire("keydown", { key: "Escape" });
    expect(pressed).toEqual([]);
  });

  it("knows the NBA Set shop page only", () => {
    expect([SHOP, `${SHOP}?packDetails=x`, "https://sorare.com/fr/nba/series/market/"].every(isSetShopUrl)).toBe(true);
    expect(["https://sorare.com/football/series/market", "https://sorare.com/nba/market", "https://sorare.com/nba/series/play", "x"].some(isSetShopUrl)).toBe(false);
  });
});

describe("Shop page pane", () => {
  it("opens with focus inside, one at a time, and asks for the missing players only then", () => {
    ready();
    buttonFor("Gold").click();
    expect(paneText()).toContain("Best with the 70 gems you have now: 1 Gold + 2 Silver");
    expect(focused?.getAttribute("role")).toBe("dialog");
    expect(buttonFor("Gold").getAttribute("aria-expanded")).toBe("true");
    expect(sent.at(-1)).toEqual({ type: "GET_SET_SHOP", full: true });
    buttonFor("December Solstice").click();
    expect(doc.querySelectorAll("#jamassist-pack-pane")).toHaveLength(1);
    expect(paneText()).toContain("About the same cards as Gold, 10 gems more");
    expect(paneText()).toContain("5% Christmas Games Solstice (+25% score)");
    expect(buttonFor("Gold").getAttribute("aria-expanded")).toBe("false");
  });

  it("adds the missing player chance when it arrives", () => {
    ready();
    buttonFor("Gold").click();
    expect(paneText()).not.toContain("missing");
    const full = shopData({ missingCount: 26 });
    answer({ ...full, packs: full.packs.map((p) => ({ ...p, missingBySlot: p.slots.map(() => 0.05) })) });
    expect(paneText()).toContain("19% for at least one of your 26 missing players.");
  });

  it("closes with Escape, the x and the button itself, and gives focus back", () => {
    ready();
    const gold = buttonFor("Gold");
    const ways = [
      () => fire("keydown", { key: "Escape" }),
      () => pane()?.shadowRoot?.querySelector('[aria-label="Close"]')?.click(),
      () => gold.click(),
    ];
    for (const close of ways) {
      gold.click();
      expect(pane()).not.toBeNull();
      close();
      expect(pane()).toBeNull();
      expect(focused).toBe(gold);
      expect(gold.getAttribute("aria-expanded")).toBe("false");
    }
    expect([...docListeners.values()].every((s) => s.size === 0)).toBe(true);
  });

  it("closes with a click outside, not with a click inside", () => {
    ready();
    buttonFor("Gold").click();
    fire("pointerdown", { target: pane() });
    expect(pane()).not.toBeNull();
    focused = null;
    fire("pointerdown", { target: doc.body });
    expect(pane()).toBeNull();
    expect(focused).toBeNull();
  });

  it("opens the panel on the pack tab", () => {
    ready();
    buttonFor("Silver").click();
    pane()?.shadowRoot?.querySelector(".act")?.click();
    expect(sent.at(-1)).toEqual({ type: "OPEN_SIDE_PANEL", targetTab: "lineups", targetMode: "set", targetSubTab: "packs" });
    expect(pane()).toBeNull();
  });
});

describe("Pane position", () => {
  const size = { width: 320, height: 300 };
  const overlaps = (a: { left: number; top: number }, h: number, b: { left: number; right: number; top: number; bottom: number }) =>
    a.left < b.right && a.left + size.width > b.left && a.top < b.bottom && a.top + h > b.top;

  it("stays on screen and never covers the buy button", () => {
    for (const view of [{ width: 1316, height: 900 }, { width: 800, height: 600 }, { width: 420, height: 800 }]) {
      for (let left = 12; left + 180 <= view.width; left += 40) {
        for (let top = 0; top + 32 <= view.height; top += 40) {
          const anchor = { left, top, right: left + 180, bottom: top + 32 };
          const at = placePane(anchor, size, view);
          const h = Math.min(size.height, at.maxHeight);
          expect(overlaps(at, h, anchor)).toBe(false);
          expect(at.left).toBeGreaterThanOrEqual(12);
          expect(at.left + size.width).toBeLessThanOrEqual(view.width - 12);
          expect(at.top).toBeGreaterThanOrEqual(0);
          expect(at.top + h).toBeLessThanOrEqual(view.height);
        }
      }
    }
  });
});

it("the page script asks for the packs on the shop page only", async () => {
  vi.unstubAllGlobals();
  const mock = installChromeAndFetchMock({});
  const asked = () => mock.sentMessages.filter((m) => (m.message as { type?: string }).type === "GET_SET_SHOP").length;
  try {
    const res = await runContentScriptInVm(PAGE, "https://sorare.com/nba/series/play", mock, async (page) => {
      page.mutate();
      await page.wait(330);
      expect(asked()).toBe(0);
      page.setUrl(SHOP);
      page.mutate();
      await page.wait(330);
      page.mutate();
      await page.wait(330);
      expect(asked()).toBe(1);
      page.disconnectExtension();
      page.mutate();
    });
    expect(res.errors).toEqual([]);
    expect(asked()).toBe(1);
  } finally {
    mock.restore();
  }
});
