import type { PackPaneView } from "../calculators/packChoiceMath";
import { makeIconButton, OVERLAY_BASE_CSS } from "./overlayStyles";

/** The small button with our logo and the advice pane next to it, for the shop page and for packs before they are opened. */

export const PANE_ID = "jamassist-pack-pane";
export const GAP = 8;
export const BUTTON_HEIGHT = 28;
/** Room for logo and words in a pack card. Sorare's pack cards (282 px) leave 87 px beside their widest buy button. */
export const WIDE_LABEL = 84;
export const PANE_WIDTH = 320;

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Size {
  width: number;
  height: number;
}
export type PanePlace = { left: number; top: number; maxHeight: number };

/** A place beside the buy button that stays on screen and never covers it: right, left, below, then above. */
export function placePane(
  anchor: Box,
  size: Size,
  view: Size,
): PanePlace {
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

export const BUTTON_CSS = `${OVERLAY_BASE_CSS}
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
  .worth.round { width: ${BUTTON_HEIGHT}px; padding: 0; justify-content: center; border-radius: 50%; font-size: 15px; font-weight: 700; line-height: 1; }
  .worth.now { border-color: rgba(52, 211, 153, 0.75); color: #a7f3d0; }
  .worth.save { border-color: rgba(251, 191, 36, 0.75); color: #fde68a; }
  .worth.small { width: ${BUTTON_HEIGHT}px; padding: 0; justify-content: center; }
  .worth.small .label { display: none; }
  .logo { width: 14px; height: 14px; object-fit: contain; display: block; flex-shrink: 0; }
  .dot { position: absolute; top: -1px; right: -1px; width: 8px; height: 8px; border-radius: 50%; background: #34d399; }
  .worth.save .dot { background: #fbbf24; }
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

export function el(tag: string, className = "", text = ""): HTMLElement {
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
  if (view.saving) body.appendChild(line("If you save up:", view.saving));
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


export interface PackButtonLook {
  label: string;
  name: string;
  /** A circle with only the label in it, no logo. */
  round?: boolean;
  /** "now" = best with the gems you have, "save" = best when you save up. */
  mark?: "now" | "save";
  small?: boolean;
}

/** Draws a button only when it changed, so page updates cost nothing. */
export function paintPackButton(button: HTMLButtonElement, look: PackButtonLook): void {
  const sig = JSON.stringify(look);
  if (button.getAttribute("data-look") === sig) return;
  button.setAttribute("data-look", sig);
  button.className = ["surface worth", look.round && "round", look.mark, look.small && "small"].filter(Boolean).join(" ");
  button.title = look.name;
  button.setAttribute("aria-label", look.name);
  button.textContent = "";
  if (!look.round) {
    const img = document.createElement("img");
    img.className = "logo";
    img.alt = "";
    img.src = chrome.runtime.getURL("logo.png");
    button.appendChild(img);
  }
  if (look.mark) button.appendChild(el("span", "dot"));
  button.appendChild(el("span", "label", look.label));
}

export function makePackButton(): HTMLButtonElement {
  const button = el("button", "surface worth") as HTMLButtonElement;
  button.type = "button";
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  return button;
}

/** False once the extension was updated and this page still runs the old script. */
export function extensionAlive(): boolean {
  try {
    return Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

export interface PaneRequest {
  key: string;
  heading: string;
  view: PackPaneView;
  /** Null closes the pane: its button is gone or off screen. */
  place: (size: Size, view: Size) => PanePlace | null;
  /** The button that opened it; it can be drawn again while the pane is open. */
  owner: () => HTMLElement | null;
  /** Hosts whose clicks do not close the pane. */
  isOwnHost: (target: EventTarget | null) => boolean;
  /** Puts the pane above Sorare's own dialog. */
  raise?: (host: HTMLElement) => void;
  onDead: () => void;
}

export interface PackPane {
  openKey: () => string | null;
  host: () => HTMLElement | null;
  open: (req: PaneRequest) => void;
  update: (view: PackPaneView) => void;
  move: () => void;
  close: (giveFocusBack: boolean) => void;
}

/** One pane at a time. It closes with the x, Escape or a click outside. */
export function createPackPane(): PackPane {
  let open: { req: PaneRequest; host: HTMLElement; pane: HTMLElement; body: HTMLElement } | null = null;

  function close(giveFocusBack: boolean): void {
    if (!open) return;
    const { host, req } = open;
    open = null;
    host.remove();
    window.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("scroll", move, true);
    const owner = req.owner();
    owner?.setAttribute("aria-expanded", "false");
    if (giveFocusBack) owner?.focus();
  }

  // On the window, so Escape closes this pane and not also the Sorare dialog under it.
  function onKey(e: KeyboardEvent): void {
    if (e.key !== "Escape") return;
    e.stopImmediatePropagation();
    close(true);
  }

  function onPointerDown(e: Event): void {
    // Events from inside a shadow root arrive here with the host as target.
    if (e.target !== open?.host && !open?.req.isOwnHost(e.target)) close(false);
  }

  function move(): void {
    if (!open) return;
    open.req.owner()?.setAttribute("aria-expanded", "true");
    open.pane.style.maxHeight = "";
    const size = open.pane.getBoundingClientRect();
    const at = open.req.place({ width: size.width || PANE_WIDTH, height: size.height }, { width: window.innerWidth, height: window.innerHeight });
    if (!at) {
      close(false);
      return;
    }
    open.pane.style.left = `${Math.round(at.left)}px`;
    open.pane.style.top = `${Math.round(at.top)}px`;
    open.pane.style.maxHeight = `${Math.round(at.maxHeight)}px`;
  }

  function update(view: PackPaneView): void {
    if (!open) return;
    const old = open.body.querySelector("details");
    const inFold = old !== null && open.host.shadowRoot?.activeElement === old.querySelector("summary");
    fillPane(open.body, view, old ? old.hasAttribute("open") : view.slotsOpen);
    open.body.querySelector("details")?.addEventListener("toggle", move);
    if (inFold) open.body.querySelector<HTMLElement>("summary")?.focus();
    move();
  }

  function openPane(req: PaneRequest): void {
    close(false);
    // A leftover of the script from before an extension update.
    document.getElementById(PANE_ID)?.remove();
    const host = el("div");
    host.id = PANE_ID;
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = PANE_CSS;
    const pane = el("div", "surface pane");
    pane.setAttribute("role", "dialog");
    pane.setAttribute("aria-label", `Pack advice: ${req.view.title}`);
    pane.setAttribute("tabindex", "-1");
    const header = el("div", "hdr");
    header.appendChild(el("span", "title", req.heading));
    header.appendChild(makeIconButton("×", "Close", () => close(true)));
    const body = el("div");
    const foot = el("div", "foot");
    const more = el("button", "act", "Open in panel") as HTMLButtonElement;
    more.type = "button";
    more.addEventListener("click", () => {
      if (openPacksInPanel()) close(false);
      else req.onDead();
    });
    foot.appendChild(more);
    for (const part of [header, body, foot]) pane.appendChild(part);
    shadow.appendChild(style);
    shadow.appendChild(pane);
    document.body.appendChild(host);
    req.raise?.(host);
    open = { req, host, pane, body };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", move, { capture: true, passive: true });
    update(req.view);
    pane.focus();
  }

  return { openKey: () => open?.req.key ?? null, host: () => open?.host ?? null, open: openPane, update, move, close };
}

/** False when the extension was reloaded and can no longer be asked. */
export function openPacksInPanel(): boolean {
  try {
    chrome.runtime.sendMessage({ type: "OPEN_SIDE_PANEL", targetTab: "lineups", targetMode: "set", targetSubTab: "packs" });
    return true;
  } catch {
    return false;
  }
}
