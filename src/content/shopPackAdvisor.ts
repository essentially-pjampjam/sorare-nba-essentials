import {
  bestPick,
  gemPriceFromText,
  matchShopPack,
  type PackPaneView,
  packPaneView,
  type SetShopData,
  type ShopPack,
} from "../calculators/packChoiceMath";
import { makeIconButton, OVERLAY_BASE_CSS } from "./overlayStyles";

/**
 * "Worth it?" next to each buy button of Sorare's NBA Set shop, with a small pane of advice.
 * Read only: it never clicks, covers or listens to Sorare's own buttons.
 */

const BUTTON_ATTR = "data-jamassist-pack";
const PANE_ID = "jamassist-pack-pane";
const GAP = 8;
const BUTTON_HEIGHT = 28;
/** Room for logo and words. Sorare's pack cards (282 px) leave 87 px beside their widest buy button. */
const WIDE_LABEL = 84;
const SMALL_LABEL = 40;
const PANE_WIDTH = 320;
/** Old answers are asked again: gems change after every pack. The background answers this from its cache. */
const FRESH_MS = 30_000;
const RETRY_MS = 60_000;

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function isSetShopUrl(href: string): boolean {
  try {
    return /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?nba\/series\/market\/?$/i.test(new URL(href).pathname);
  } catch {
    return false;
  }
}

/** A place beside the buy button that stays on screen and never covers it: right, left, below, then above. */
export function placePane(
  anchor: Box,
  size: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number; maxHeight: number } {
  const edge = 12;
  const clamp = (v: number, max: number) => Math.max(edge, Math.min(v, max));
  const fullHeight = view.height - 2 * edge;
  const right = anchor.right + GAP;
  const left = anchor.left - GAP - size.width;
  if (right + size.width + edge <= view.width || left >= edge) {
    const x = right + size.width + edge <= view.width ? right : left;
    return { left: x, top: clamp(anchor.top - 20, view.height - edge - Math.min(size.height, fullHeight)), maxHeight: fullHeight };
  }
  const x = clamp(anchor.left, view.width - edge - size.width);
  const below = view.height - edge - (anchor.bottom + GAP);
  const above = anchor.top - GAP - edge;
  if (below >= size.height || below >= above) return { left: x, top: anchor.bottom + GAP, maxHeight: Math.max(0, below) };
  return { left: x, top: Math.max(edge, anchor.top - GAP - size.height), maxHeight: Math.max(0, above) };
}

interface BuyButton {
  pill: HTMLElement;
  card: HTMLElement;
  title: string;
  price: number;
}

const priceOf = (el: HTMLElement) => gemPriceFromText(el.textContent ?? "");

/** Buttons whose whole text is a number, in a card with one title. Cash offers and the banner have words or a currency sign. */
export function findBuyButtons(): BuyButton[] {
  const out: BuyButton[] = [];
  for (const pill of document.querySelectorAll<HTMLElement>("button")) {
    const price = priceOf(pill);
    if (price === null || pill.closest('[role="dialog"], dialog')) continue;
    let card = pill.parentElement;
    for (let up = 0; card && up < 5 && !card.querySelector("h3"); up += 1) card = card.parentElement;
    const titles = card?.querySelectorAll<HTMLElement>("h3") ?? [];
    if (!card || titles.length !== 1) continue;
    if (Array.from(card.querySelectorAll<HTMLElement>("button")).filter((b) => priceOf(b) !== null).length !== 1) continue;
    out.push({ pill, card, title: titles[0].textContent ?? "", price });
  }
  return out;
}

const BUTTON_CSS = `${OVERLAY_BASE_CSS}
  .worth {
    display: inline-flex;
    align-items: center;
    position: relative;
    gap: 4px;
    height: ${BUTTON_HEIGHT}px;
    max-width: ${WIDE_LABEL}px;
    padding: 0 7px 0 5px;
    border-radius: 14px;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 2px 8px rgba(0, 0, 0, 0.45);
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
  }
  .worth:hover, .worth[aria-expanded="true"] { border-color: rgba(56, 189, 248, 0.7); color: #ffffff; }
  .worth.best { border-color: rgba(52, 211, 153, 0.6); color: #a7f3d0; }
  .worth.small { width: ${BUTTON_HEIGHT}px; padding: 0; justify-content: center; }
  .worth.small .label { display: none; }
  .logo { width: 14px; height: 14px; object-fit: contain; display: block; flex-shrink: 0; }
  .dot { position: absolute; top: 4px; left: 15px; width: 7px; height: 7px; border-radius: 50%; background: #34d399; }
  .worth.small .dot { top: 2px; left: 19px; }
  @media (prefers-reduced-motion: no-preference) {
    .worth { animation: jam-in 160ms ease-out both; transition: border-color 120ms ease-out, color 120ms ease-out; }
  }
  @keyframes jam-in { from { opacity: 0; } to { opacity: 1; } }
`;

const PANE_CSS = `${OVERLAY_BASE_CSS}
  .pane {
    position: fixed;
    z-index: 2147483646;
    width: ${PANE_WIDTH}px;
    max-width: calc(100vw - 24px);
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 11px 12px;
    font-size: 12px;
    line-height: 1.4;
  }
  .pane:focus { outline: none; }
  .hdr { display: flex; align-items: center; gap: 8px; }
  .title { flex: 1; min-width: 0; font-size: 12px; font-weight: 600; color: #94a3b8; }
  .verdict { margin: 4px 0 0; font-size: 14px; font-weight: 700; color: #f8fafc; }
  .verdict.best { color: #a7f3d0; }
  .nums { display: flex; gap: 6px; margin-top: 10px; }
  .num { flex: 1; min-width: 0; padding: 6px 8px; border-radius: 10px; background: rgba(17, 23, 38, 0.75); border: 1px solid rgba(255, 255, 255, 0.07); }
  .num b { display: block; font-size: 15px; font-variant-numeric: tabular-nums; }
  .num span { display: block; font-size: 11px; line-height: 1.25; color: #94a3b8; }
  .line { margin: 9px 0 0; color: #e2e8f0; }
  .line b { color: #94a3b8; font-weight: 600; }
  .quiet { color: #94a3b8; }
  details { margin-top: 9px; }
  summary { min-height: 24px; line-height: 24px; color: #7dd3fc; font-weight: 600; cursor: pointer; border-radius: 6px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; font-variant-numeric: tabular-nums; }
  th { text-align: left; font-weight: 500; color: #94a3b8; }
  th, td { padding: 3px 0; }
  tr + tr td { border-top: 1px solid rgba(255, 255, 255, 0.07); }
  .foot { display: flex; justify-content: flex-end; margin-top: 10px; }
  @media (prefers-reduced-motion: no-preference) {
    .pane { animation: jam-in 160ms ease-out both; }
  }
  @keyframes jam-in { from { opacity: 0; } to { opacity: 1; } }
`;

function el(tag: string, className = "", text = ""): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function line(label: string, text: string, className = ""): HTMLElement {
  const p = el("p", `line ${className}`.trim());
  if (label) p.appendChild(el("b", "", `${label} `));
  p.appendChild(el("span", "", text));
  return p;
}

function slotTable(view: PackPaneView): HTMLElement {
  const table = el("table");
  const row = (cell: "th" | "td", texts: string[]) => {
    const tr = el("tr");
    for (const t of texts) tr.appendChild(el(cell, "", t));
    table.appendChild(tr);
  };
  row("th", ["", "Usually", "3★ or better", "4★ or better"]);
  for (const s of view.slots) row("td", [s.name, s.likely, s.chance3, s.chance4]);
  return table;
}

function fillPane(body: HTMLElement, view: PackPaneView, slotsOpen: boolean): void {
  body.textContent = "";
  body.appendChild(el("p", `verdict${view.bestPick ? " best" : ""}`, view.verdict));
  if (view.numbers.length > 0) {
    const nums = el("div", "nums");
    for (const n of view.numbers) {
      const box = el("div", "num");
      box.appendChild(el("b", "", n.value));
      box.appendChild(el("span", "", n.label));
      nums.appendChild(box);
    }
    body.appendChild(nums);
  }
  if (view.special) body.appendChild(line("Special:", view.special));
  if (view.specialNote) body.appendChild(line("", view.specialNote));
  if (view.together) body.appendChild(line("", view.together));
  if (view.bronzePlus) body.appendChild(line("", view.bronzePlus));
  if (view.collections) body.appendChild(line("Collections:", view.collections));
  if (view.slots.length > 0) {
    const details = el("details");
    if (slotsOpen) details.setAttribute("open", "");
    details.appendChild(el("summary", "", "Odds per card"));
    details.appendChild(slotTable(view));
    body.appendChild(details);
  }
  if (view.oddsNote) body.appendChild(line("", view.oddsNote, "quiet"));
}

interface Mounted {
  host: HTMLElement;
  button: HTMLButtonElement;
  pill: HTMLElement;
  slug: string;
}

interface OpenPane {
  host: HTMLElement;
  pane: HTMLElement;
  body: HTMLElement;
  slug: string;
}

export interface ShopPackAdvisor {
  /** Call on every page change: puts the buttons where they belong, or removes everything off the shop. */
  sync(): void;
  destroy(): void;
}

export function createShopPackAdvisor(): ShopPackAdvisor {
  let data: SetShopData | null = null;
  let loading = false;
  let askedAt = 0;
  /** Goes up when the shop is left, so a late answer is dropped. */
  let visit = 0;
  let active = false;
  let destroyed = false;
  let mounts: Mounted[] = [];
  let open: OpenPane | null = null;

  const alive = () => {
    try {
      return Boolean(chrome.runtime?.id);
    } catch {
      return false;
    }
  };

  function ask(full: boolean): void {
    const mine = visit;
    if (!full) loading = true;
    askedAt = Date.now();
    try {
      chrome.runtime.sendMessage({ type: "GET_SET_SHOP", full }, (resp: { ok?: boolean; data?: SetShopData } | undefined) => {
        const failed = Boolean(chrome.runtime.lastError) || !resp?.ok || !resp.data || resp.data.packs.length === 0;
        if (mine !== visit || destroyed) return;
        if (!full) loading = false;
        if (failed) return;
        data = resp?.data ?? null;
        placeButtons();
        refreshPane();
      });
    } catch {
      destroy();
    }
  }

  function packBySlug(slug: string): ShopPack | null {
    return data?.packs.find((p) => p.slug === slug) ?? null;
  }

  function closePane(giveFocusBack: boolean): void {
    if (!open) return;
    const { host, slug } = open;
    open = null;
    host.remove();
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("scroll", movePane, true);
    const owner = mounts.find((m) => m.slug === slug);
    owner?.button.setAttribute("aria-expanded", "false");
    if (giveFocusBack) owner?.button.focus();
  }

  function onKey(e: KeyboardEvent): void {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    closePane(true);
  }

  function onPointerDown(e: Event): void {
    // Events from inside a shadow root arrive here with the host as target.
    if (e.target !== open?.host && !mounts.some((m) => m.host === e.target)) closePane(false);
  }

  function movePane(): void {
    if (!open) return;
    const owner = mounts.find((m) => m.slug === open?.slug);
    const pill = owner?.pill.getBoundingClientRect();
    if (!owner || !pill || pill.bottom < 0 || pill.top > window.innerHeight) {
      closePane(false);
      return;
    }
    const own = owner.host.getBoundingClientRect();
    const anchor = {
      left: Math.min(pill.left, own.left),
      right: Math.max(pill.right, own.right),
      top: Math.min(pill.top, own.top),
      bottom: Math.max(pill.bottom, own.bottom),
    };
    open.pane.style.maxHeight = "";
    const size = open.pane.getBoundingClientRect();
    const at = placePane(anchor, { width: size.width || PANE_WIDTH, height: size.height }, { width: window.innerWidth, height: window.innerHeight });
    open.pane.style.left = `${Math.round(at.left)}px`;
    open.pane.style.top = `${Math.round(at.top)}px`;
    open.pane.style.maxHeight = `${Math.round(at.maxHeight)}px`;
  }

  function refreshPane(): void {
    if (!open || !data) return;
    const pack = packBySlug(open.slug);
    if (!pack) {
      closePane(false);
      return;
    }
    const view = packPaneView(pack, data, Date.now());
    const root = open.host.shadowRoot;
    const old = open.body.querySelector("details");
    const inFold = old !== null && root?.activeElement === old.querySelector("summary");
    fillPane(open.body, view, old ? old.hasAttribute("open") : view.slotsOpen);
    open.body.querySelector("details")?.addEventListener("toggle", movePane);
    if (inFold) open.body.querySelector<HTMLElement>("summary")?.focus();
    movePane();
  }

  function openPane(mount: Mounted): void {
    const pack = packBySlug(mount.slug);
    if (!pack || !data) return;
    closePane(false);
    const host = el("div");
    host.id = PANE_ID;
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = PANE_CSS;
    const title = pack.pageTitle ?? pack.title;
    const pane = el("div", "surface pane");
    pane.setAttribute("role", "dialog");
    pane.setAttribute("aria-label", `Pack advice: ${title}`);
    pane.setAttribute("tabindex", "-1");
    const header = el("div", "hdr");
    header.appendChild(el("span", "title", `${title} · ${packPaneView(pack, data, Date.now()).price}`));
    header.appendChild(makeIconButton("×", "Close", () => closePane(true)));
    const body = el("div");
    const foot = el("div", "foot");
    const more = el("button", "act", "Open in panel") as HTMLButtonElement;
    more.type = "button";
    more.addEventListener("click", () => {
      try {
        chrome.runtime.sendMessage({ type: "OPEN_SIDE_PANEL", targetTab: "lineups", targetMode: "set", targetSubTab: "packs" });
      } catch {
        destroy();
        return;
      }
      closePane(false);
    });
    foot.appendChild(more);
    for (const part of [header, body, foot]) pane.appendChild(part);
    shadow.appendChild(style);
    shadow.appendChild(pane);
    document.body.appendChild(host);
    open = { host, pane, body, slug: mount.slug };
    mount.button.setAttribute("aria-expanded", "true");
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", movePane, { capture: true, passive: true });
    refreshPane();
    pane.focus();
    // The chance of a missing player loads only for managers who open a pane.
    ask(true);
  }

  function mountButton(buy: BuyButton, slug: string): Mounted {
    const host = el("div");
    host.setAttribute(BUTTON_ATTR, slug);
    host.style.position = "absolute";
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = BUTTON_CSS;
    const button = el("button", "surface worth") as HTMLButtonElement;
    button.type = "button";
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-expanded", "false");
    shadow.appendChild(style);
    shadow.appendChild(button);
    const mounted: Mounted = { host, button, pill: buy.pill, slug };
    button.addEventListener("click", () => {
      if (!alive()) destroy();
      else if (open?.slug === slug) closePane(true);
      else openPane(mounted);
    });
    // Sorare opens a pack's details when its card is clicked: a click on our button must not reach that card.
    for (const type of ["click", "pointerdown", "pointerup", "mousedown", "mouseup", "keydown", "keyup"]) {
      host.addEventListener(type, (e) => {
        e.stopPropagation();
        if (type === "click") e.preventDefault();
      });
    }
    return mounted;
  }

  function paintButton(m: Mounted, title: string, best: boolean, small: boolean): void {
    const label = best ? "Best pick" : "Worth it?";
    const look = `${label}:${small}:${title}`;
    if (m.button.getAttribute("data-look") === look) return;
    m.button.setAttribute("data-look", look);
    m.button.className = `surface worth${best ? " best" : ""}${small ? " small" : ""}`;
    m.button.title = best ? `Best pick for your gems: ${title}` : `Is ${title} worth it?`;
    m.button.setAttribute("aria-label", m.button.title);
    m.button.textContent = "";
    const img = document.createElement("img");
    img.className = "logo";
    img.alt = "";
    img.src = chrome.runtime.getURL("logo.png");
    m.button.appendChild(img);
    if (best) m.button.appendChild(el("span", "dot"));
    m.button.appendChild(el("span", "label", label));
  }

  function placeButtons(): void {
    if (!data) return;
    const best = bestPick(data, Date.now())?.slug;
    const next: Mounted[] = [];
    for (const buy of findBuyButtons()) {
      const pack = matchShopPack(data.packs, buy.title, buy.price);
      if (!pack || next.some((m) => m.slug === pack.slug)) continue;
      const pill = buy.pill.getBoundingClientRect();
      const free = buy.card.getBoundingClientRect().right - pill.right - GAP;
      if (free < SMALL_LABEL) continue;
      const mounted = mounts.find((m) => m.pill === buy.pill && m.slug === pack.slug) ?? mountButton(buy, pack.slug);
      paintButton(mounted, pack.pageTitle ?? pack.title, pack.slug === best, free < WIDE_LABEL);
      // In the page itself, so it scrolls with the card and stays under Sorare's own dialogs.
      const parent = buy.pill.parentElement;
      if (parent && mounted.host.parentElement !== parent) parent.appendChild(mounted.host);
      const left = `${buy.pill.offsetLeft + buy.pill.offsetWidth + GAP}px`;
      const top = `${Math.round(buy.pill.offsetTop + (buy.pill.offsetHeight - BUTTON_HEIGHT) / 2)}px`;
      if (mounted.host.style.left !== left) mounted.host.style.left = left;
      if (mounted.host.style.top !== top) mounted.host.style.top = top;
      next.push(mounted);
    }
    for (const m of mounts) if (!next.includes(m)) m.host.remove();
    const paneOwner = open?.slug;
    mounts = next;
    if (paneOwner && !next.some((m) => m.slug === paneOwner)) closePane(false);
    else if (paneOwner) {
      next.find((m) => m.slug === paneOwner)?.button.setAttribute("aria-expanded", "true");
      movePane();
    }
  }

  function leave(): void {
    closePane(false);
    for (const m of mounts) m.host.remove();
    mounts = [];
    data = null;
    loading = false;
    askedAt = 0;
    if (active) {
      visit += 1;
      active = false;
      window.removeEventListener("resize", placeButtons);
    }
  }

  function destroy(): void {
    leave();
    destroyed = true;
  }

  function sync(): void {
    if (destroyed) return;
    if (!alive()) {
      destroy();
      return;
    }
    if (!isSetShopUrl(window.location.href)) {
      if (active) leave();
      return;
    }
    if (!active) {
      active = true;
      window.addEventListener("resize", placeButtons);
    }
    placeButtons();
    const age = Date.now() - askedAt;
    if (!loading && age > (data ? FRESH_MS : RETRY_MS) && !document.hidden && findBuyButtons().length > 0) ask(false);
  }

  return { sync, destroy };
}
