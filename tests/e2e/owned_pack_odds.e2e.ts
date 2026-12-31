import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OwnedPackData } from "../../src/calculators/packChoiceMath";
import { createOwnedPackOdds, newPackSlug, type OwnedPackOdds, placeOwnedButton, placeOwnedPane } from "../../src/content/ownedPackOdds";
import { BRONZE_PACK } from "../fixtures/packShop";
import { createMiniDocument, type MiniDocument, MiniHTMLElement } from "./helpers/domHarness";

/** Built like Sorare's pack window of 2026-12-24: the later screens are in the page but hidden. */
const DIALOG = `<div class="layer"><div role="dialog"><h2>Your pack is ready!</h2><img alt=""><p class="count">Your cards: 1 / 4</p><button class="open">Open</button></div></div>`;
const BRONZE = "divination-nba-bronze-pack";
const OLD = { id: "old", slug: "divination-nba-silver-pack" };
const FRESH = { id: "new", slug: BRONZE };

type Listener = (e: unknown) => void;
let doc: MiniDocument;
let dock: MiniHTMLElement;
let win: { innerWidth: number; innerHeight: number; location: { href: string } };
let winListeners: Map<string, Set<Listener>>;
let packsOnPage: Array<{ id: string; slug: string }>;
let sent: Array<{ type: string; slug?: string; full?: boolean }>;
let runtime: { id?: string };
let odds: OwnedPackOdds;
let onNba: boolean;
let opensData: OwnedPackData | null;

const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top });
const hidden = () => box(0, 0, 0, 0);

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-12-24T10:00:00Z") });
  doc = createMiniDocument(`<html><body><main></main><div class="dock"><span class="sep"></span></div></body></html>`, "https://sorare.com/nba/series/market");
  dock = doc.querySelector(".dock")!;
  // The small test page has no insertBefore; the order does not matter here.
  Object.assign(dock, { insertBefore: (node: MiniHTMLElement) => dock.appendChild(node) });
  winListeners = new Map();
  win = { innerWidth: 1855, innerHeight: 1253, location: { href: "https://sorare.com/nba/series/market" } };
  packsOnPage = [OLD];
  sent = [];
  runtime = { id: "ext" };
  onNba = true;
  opensData = { pack: { ...BRONZE_PACK, title: "Bronze Pack" }, missingCount: 26, signedIn: true };
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", {
    ...win,
    setInterval: (fn: () => void, ms: number) => setInterval(fn, ms),
    clearInterval: (id: number) => clearInterval(id),
    addEventListener: (type: string, fn: Listener) => void winListeners.set(type, (winListeners.get(type) ?? new Set()).add(fn)),
    removeEventListener: (type: string, fn: Listener) => void winListeners.get(type)?.delete(fn),
  });
  vi.stubGlobal("chrome", {
    runtime: Object.assign(runtime, {
      getURL: (p: string) => p,
      sendMessage: (msg: { type: string }, cb?: (r: unknown) => void) => {
        sent.push(msg);
        if (msg.type === "GET_PAGE_PACKS") cb?.({ ok: true, data: [...packsOnPage] });
        if (msg.type === "GET_OWNED_PACK") cb?.(opensData ? { ok: true, data: opensData } : { ok: false });
      },
    }),
  });
  odds = createOwnedPackOdds({ isNbaPage: () => onNba, raise: () => {}, dock: () => dock as unknown as HTMLElement });
});
afterEach(() => {
  odds.destroy();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const host = () => doc.getElementById("jamassist-owned-pack");
const button = () => host()?.shadowRoot?.querySelector("button") ?? null;
const pane = () => doc.getElementById("jamassist-pack-pane");
const paneText = () => pane()?.shadowRoot?.querySelector(".pane")?.textContent ?? "";
const dockPill = () => dock.querySelector(".daily-pill");
const dialog = () => doc.querySelector('[role="dialog"]')!;

function showDialog(rect = box(705, 182, 444, 888)): void {
  const holder = createMiniDocument(`<html><body>${DIALOG}</body></html>`, "x").querySelector(".layer")!;
  doc.body.appendChild(holder);
  dialog().getBoundingClientRect = () => rect;
  dialog().querySelector(".count")!.getBoundingClientRect = hidden;
  dialog().querySelector(".open")!.getBoundingClientRect = () => box(rect.left + 100, rect.bottom - 80, 244, 48);
}
/** A quiet page, then a bought pack whose window opens. */
function buyPack(rect?: ReturnType<typeof box>): void {
  odds.sync();
  vi.advanceTimersByTime(20_000);
  packsOnPage = [OLD, FRESH];
  showDialog(rect);
  odds.sync();
  vi.advanceTimersByTime(1000);
}
/** An event as the browser sends it: the window hears it first. Returns true when Sorare would get it too. */
function press(target: MiniHTMLElement, path: MiniHTMLElement[] = [target], type = "click"): boolean {
  let reaches = true;
  const ev = { type, target, composedPath: () => path, stopImmediatePropagation: () => (reaches = false) };
  for (const fn of [...(winListeners.get(type) ?? [])]) fn(ev);
  return reaches;
}
const pressOurs = () => press(host()!, [button()!, host()!]);

describe("a pack that is ready to open", () => {
  it("shows one button outside Sorare's window, only when the pack is certain", () => {
    odds.sync();
    vi.advanceTimersByTime(20_000);
    packsOnPage = [OLD, FRESH];
    showDialog();
    odds.sync();
    expect(button()).toBeNull();
    vi.advanceTimersByTime(1000);
    expect(button()?.textContent).toBe("?");
    expect(button()?.getAttribute("aria-label")).toMatch(/^What can be in .+\?$/);
    expect(parseFloat(button()!.style.left)).toBeGreaterThanOrEqual(1149);
    expect(dockPill()).toBeNull();
    odds.sync();
    vi.advanceTimersByTime(20_000);
    expect(doc.querySelectorAll("#jamassist-owned-pack")).toHaveLength(1);
  });

  it("opens the odds without letting Sorare see the click", () => {
    buyPack();
    for (const type of ["pointerdown", "mousedown", "mouseup", "focusin"]) expect(press(host()!, [button()!, host()!], type)).toBe(false);
    expect(pressOurs()).toBe(false);
    expect(paneText()).toContain("Your best card is usually a 2★");
    expect(paneText()).toContain("27%3★ or better");
    expect(paneText()).not.toMatch(/worth|best pick|gems/i);
    expect(sent.at(-1)).toEqual({ type: "GET_OWNED_PACK", slug: BRONZE, full: true });
    // The x of the pane, also without Sorare seeing it.
    const x = pane()!.shadowRoot!.querySelector('[aria-label="Close"]')!;
    expect(press(pane()!, [x, pane()!])).toBe(false);
    expect(pane()).toBeNull();
    expect(button()).not.toBeNull();
  });

  it("Escape closes the pane first and does not reach Sorare", () => {
    buyPack();
    pressOurs();
    let reached = true;
    for (const fn of [...winListeners.get("keydown")!]) {
      fn({ type: "keydown", key: "Escape", target: pane(), composedPath: () => [pane()], stopImmediatePropagation: () => (reached = false) });
    }
    expect(reached).toBe(false);
    expect(pane()).toBeNull();
  });

  it("is gone the moment Open is pressed and stays away until the window closes", () => {
    buyPack();
    pressOurs();
    const open = dialog().querySelector(".open")!;
    expect(press(open, [open, dialog()])).toBe(true);
    expect(button()).toBeNull();
    expect(pane()).toBeNull();
    odds.sync();
    vi.advanceTimersByTime(5000);
    expect(button()).toBeNull();
    // The next pack, some seconds later, is told apart from the one just opened.
    doc.querySelector(".layer")!.remove();
    odds.sync();
    packsOnPage = [OLD, FRESH, { id: "next", slug: "nba-divination-daily-free-pack" }];
    showDialog();
    odds.sync();
    vi.advanceTimersByTime(1000);
    expect(sent.at(-1)).toMatchObject({ type: "GET_OWNED_PACK", slug: "nba-divination-daily-free-pack" });
    expect(button()).not.toBeNull();
  });

  it("waits for the title and the Open button to be visible", () => {
    odds.sync();
    vi.advanceTimersByTime(20_000);
    packsOnPage = [OLD, FRESH];
    showDialog();
    const title = dialog().querySelector("h2")!;
    title.getBoundingClientRect = hidden;
    odds.sync();
    vi.advanceTimersByTime(3000);
    expect(button()).toBeNull();
    title.getBoundingClientRect = () => box(800, 200, 200, 30);
    dialog().querySelector(".open")!.getBoundingClientRect = hidden;
    odds.sync();
    vi.advanceTimersByTime(3000);
    expect(button()).toBeNull();
  });

  it("names no pack when two kinds are new, and offers the pack list in the dock", () => {
    odds.sync();
    vi.advanceTimersByTime(20_000);
    packsOnPage = [OLD, FRESH, { id: "reward", slug: "divination-nba-gold-pack" }];
    showDialog();
    odds.sync();
    expect(dockPill()).toBeNull();
    vi.advanceTimersByTime(9000);
    expect(button()).toBeNull();
    expect(sent.some((m) => m.type === "GET_OWNED_PACK")).toBe(false);
    expect(press(dock, [dockPill()!, dock])).toBe(false);
    expect(sent.at(-1)).toMatchObject({ type: "OPEN_SIDE_PANEL", targetSubTab: "packs" });
    doc.querySelector(".layer")!.remove();
    odds.sync();
    expect(dockPill()).toBeNull();
  });

  it("uses the dock where there is no room beside the window", () => {
    (window as unknown as { innerWidth: number }).innerWidth = 460;
    buyPack(box(8, 0, 444, 800));
    expect(button()).toBeNull();
    press(dock, [dockPill()!, dock]);
    expect(paneText()).toContain("Bronze Pack");
  });

  it("cleans up on another site part and when the extension was reloaded", () => {
    buyPack();
    onNba = false;
    odds.sync();
    expect(button()).toBeNull();
    onNba = true;
    vi.advanceTimersByTime(20_000);
    runtime.id = undefined;
    odds.sync();
    expect([...winListeners.values()].every((s) => s.size === 0)).toBe(true);
  });
});

describe("places", () => {
  it("never covers the pack window's Open button, nor our own button when there is room", () => {
    const size = { width: 320, height: 420 };
    for (const width of [400, 460, 540, 700, 900, 1120, 1316, 1855]) {
      for (const height of [600, 900, 1253]) {
        const w = Math.min(444, width);
        const h = Math.min(888, height);
        const win = box((width - w) / 2, (height - h) / 2, w, h);
        const open = box(win.left + 100, win.bottom - 80, 244, 48);
        const view = { width, height };
        const at = placeOwnedButton(win, view);
        if (at) {
          expect(at.left).toBeGreaterThanOrEqual(win.right);
          expect(at.left + 28).toBeLessThanOrEqual(width - 12);
        }
        const own = at ? box(at.left, at.top, 28, 28) : null;
        const p = placeOwnedPane(win, own, open.top, size, view);
        const bottom = p.top + Math.min(size.height, p.maxHeight);
        expect(p.left).toBeGreaterThanOrEqual(12);
        expect(p.left + size.width).toBeLessThanOrEqual(width - 12);
        expect(bottom).toBeLessThanOrEqual(height - 12);
        expect(p.left >= win.right || bottom <= open.top).toBe(true);
        expect(p.maxHeight).toBeGreaterThan(200);
      }
    }
  });

  it("needs exactly one new kind of pack", () => {
    const before = new Set(["old"]);
    expect(newPackSlug(null, [FRESH])).toBeNull();
    expect(newPackSlug(before, [OLD])).toBeNull();
    expect(newPackSlug(before, [OLD, FRESH, { id: "n2", slug: BRONZE }])).toBe(BRONZE);
    expect(newPackSlug(before, [FRESH, { id: "n2", slug: "x" }])).toBeNull();
  });
});
