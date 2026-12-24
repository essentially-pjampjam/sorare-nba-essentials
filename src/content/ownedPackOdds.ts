import { type OwnedPackData, packContentsView } from "../calculators/packChoiceMath";
import {
  BUTTON_CSS,
  BUTTON_HEIGHT,
  type Box,
  createPackPane,
  el,
  extensionAlive,
  GAP,
  makePackButton,
  openPacksInPanel,
  type PanePlace,
  paintPackButton,
  type Size,
} from "./packPane";

/**
 * "What's inside?" beside a pack that is ready to open (Daily Pack, Bronze+, rewards, a pack just bought).
 * Read only: it sits outside Sorare's pack window, never clicks there, and is gone as soon as opening starts.
 */

const HOST_ID = "jamassist-owned-pack";
const EDGE = 12;
/** Space between Sorare's pack window and our button. */
const SIDE = 16;
/** Widths of the button with words and with the logo only. */
const WORDS = 124;
/** While a pack waits, the page is looked at once a second: fading in changes no element. */
const TICK_MS = 1000;
/** Sorare can load the pack some seconds after the window opens. */
const MAX_LOOKS = 8;
/** The list of known packs is read again at most this often, and an entry must be older than the pack window. */
const BASE_GAP_MS = 10_000;
const BASE_MIN_AGE_MS = 5_000;

export interface PagePack {
  id: string;
  slug: string;
}

/** The kind of pack that was not on the page before. Null unless exactly one kind is new. */
export function newPackSlug(before: ReadonlySet<string> | null, now: PagePack[]): string | null {
  if (!before) return null;
  const slugs = new Set(now.filter((p) => !before.has(p.id)).map((p) => p.slug));
  return slugs.size === 1 ? [...slugs][0] : null;
}

function isShown(node: HTMLElement): boolean {
  const box = node.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return false;
  const check = (node as { checkVisibility?: (o: object) => boolean }).checkVisibility;
  return typeof check !== "function" || check.call(node, { opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true });
}

const textIs = (node: HTMLElement, wanted: RegExp) => wanted.test((node.textContent ?? "").replace(/\s+/g, " ").trim());

export interface ReadyPack {
  dialog: HTMLElement;
  openButton: HTMLElement;
}

/**
 * Sorare's pack window before opening. Its later screens are already in the page but hidden,
 * so the title and the Open button must both be visible.
 */
export function findReadyPack(): ReadyPack | null {
  for (const dialog of document.querySelectorAll<HTMLElement>('[role="dialog"]')) {
    const title = Array.from(dialog.querySelectorAll<HTMLElement>("*")).find((n) => n.children.length === 0 && textIs(n, /^your pack is ready!?$/i));
    if (!title || !isShown(title)) continue;
    const buttons = Array.from(dialog.querySelectorAll<HTMLElement>("button")).filter((b) => textIs(b, /^open$/i) && isShown(b));
    if (buttons.length === 1) return { dialog, openButton: buttons[0] };
  }
  return null;
}

/** Where the button goes: right of the pack window, or null when only the dock has room. */
export function placeOwnedButton(dialog: Box, view: Size): { left: number; top: number; small: boolean } | null {
  const room = view.width - dialog.right - SIDE - EDGE;
  if (room < BUTTON_HEIGHT) return null;
  const top = Math.max(EDGE, Math.min(dialog.top + (dialog.bottom - dialog.top) * 0.3, view.height - EDGE - BUTTON_HEIGHT));
  return { left: dialog.right + SIDE, top, small: room < WORDS };
}

/** Beside the pack window when it fits; else over its top part, never over Sorare's Open button. */
export function placeOwnedPane(dialog: Box, button: Box | null, openTop: number, size: Size, view: Size): PanePlace {
  const left = Math.max(EDGE, view.width - EDGE - size.width);
  if (view.width - dialog.right >= SIDE + size.width + EDGE) {
    const top = button ? button.bottom + GAP : Math.max(EDGE, dialog.top);
    return { left: dialog.right + SIDE, top, maxHeight: Math.max(0, view.height - EDGE - top) };
  }
  return { left, top: EDGE, maxHeight: Math.max(0, Math.min(openTop - GAP, view.height - EDGE) - EDGE) };
}

export interface OwnedPackOdds {
  sync(): void;
  destroy(): void;
}

interface Hooks {
  isNbaPage: () => boolean;
  raise: (host: HTMLElement) => void;
  /** The dock's bar, for windows without room beside the pack. */
  dock: () => HTMLElement | null;
}

interface Session extends ReadyPack {
  before: ReadonlySet<string> | null;
  looks: number;
  lastSlug: string | null;
  /** Every pack on the page at the last look. */
  seen: Set<string> | null;
  slug: string | null;
  data: OwnedPackData | null;
  asking: boolean;
}

/** Mouse, touch and focus events that Sorare could read as "outside the pack window". */
const SHIELDED = ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "click", "focusin", "keydown", "keyup"];

export function createOwnedPackOdds(hooks: Hooks): OwnedPackOdds {
  /** Packs known at earlier moments, oldest first. */
  let known: Array<{ at: number; ids: Set<string> }> = [];
  let readingKnown = false;
  let session: Session | null = null;
  /** The pack window where Open was pressed: nothing of ours until it is gone. */
  let opened: HTMLElement | null = null;
  let mounted: { host: HTMLElement; button: HTMLButtonElement } | null = null;
  let dockButton: HTMLButtonElement | null = null;
  let timer: number | null = null;
  let destroyed = false;
  let listening = false;
  const pane = createPackPane();

  function send<T>(message: object, done: (data: T | null) => void): void {
    try {
      chrome.runtime.sendMessage(message, (resp: { ok?: boolean; data?: T } | undefined) => {
        const failed = Boolean(chrome.runtime.lastError) || !resp?.ok;
        if (!destroyed) done(failed ? null : (resp?.data ?? null));
      });
    } catch {
      destroy();
    }
  }

  function readKnown(): void {
    const at = Date.now();
    if (readingKnown || document.hidden || at - (known[known.length - 1]?.at ?? 0) < BASE_GAP_MS) return;
    readingKnown = true;
    send<PagePack[]>({ type: "GET_PAGE_PACKS" }, (packs) => {
      readingKnown = false;
      if (packs && !session) known = [...known.slice(-3), { at, ids: new Set(packs.map((p) => p.id)) }];
    });
  }

  const ours = (target: EventTarget | null) => target !== null && (target === mounted?.host || target === pane.host());

  /** Runs before Sorare sees the event: a click on our button must not close or open its pack window. */
  function shield(e: Event): void {
    const path = e.composedPath?.() ?? [];
    const button = path.find((n): n is HTMLElement => (n as HTMLElement).tagName === "BUTTON");
    if (!ours(e.target) && (!dockButton || button !== dockButton)) {
      if (e.type === "click" && session && path.includes(session.openButton)) startOpening();
      return;
    }
    if (e.type === "keydown" && (e as KeyboardEvent).key === "Escape") return;
    e.stopImmediatePropagation();
    // The click never reaches our button this way, so it gets a private one that stays inside our own box.
    if (e.type === "click") button?.dispatchEvent(new Event("click"));
  }

  function listen(on: boolean): void {
    if (on === listening) return;
    listening = on;
    for (const type of SHIELDED) {
      if (on) window.addEventListener(type, shield, { capture: true, passive: true });
      else window.removeEventListener(type, shield, true);
    }
    if (on) window.addEventListener("resize", place);
    else window.removeEventListener("resize", place);
  }

  function hideButtons(): void {
    pane.close(false);
    mounted?.host.remove();
    mounted = null;
    dockButton?.remove();
    dockButton = null;
  }

  function endSession(): void {
    session = null;
    hideButtons();
    listen(false);
    if (timer !== null) window.clearInterval(timer);
    timer = null;
  }

  function startOpening(): void {
    opened = session?.dialog ?? null;
    // The next pack must be compared with a list that has this one.
    known = session?.seen ? [{ at: Date.now(), ids: session.seen }] : [];
    endSession();
  }

  function look(s: Session): void {
    if (s.looks >= MAX_LOOKS || s.asking || !s.before) return;
    s.looks += 1;
    s.asking = true;
    send<PagePack[]>({ type: "GET_PAGE_PACKS" }, (packs) => {
      s.asking = false;
      if (s !== session || !packs) return;
      s.seen = new Set(packs.map((p) => p.id));
      const slug = newPackSlug(s.before, packs);
      // Two equal answers in a row: the first can come before the right pack is loaded.
      const sure = slug !== null && slug === s.lastSlug ? slug : null;
      s.lastSlug = slug;
      if (sure !== s.slug) {
        s.slug = sure;
        s.data = null;
        hideButtons();
        if (sure) load(s, sure, false);
      }
      place();
    });
  }

  function load(s: Session, slug: string, full: boolean): void {
    send<OwnedPackData>({ type: "GET_OWNED_PACK", slug, full }, (data) => {
      if (s !== session || s.slug !== slug || !data) return;
      s.data = data;
      if (pane.openKey() === slug) pane.update(packContentsView(data, Date.now()));
      place();
    });
  }

  function toggle(owner: () => HTMLElement | null): void {
    const s = session;
    if (!extensionAlive()) {
      destroy();
      return;
    }
    if (!s?.data || !s.slug) {
      openPacksInPanel();
      return;
    }
    if (pane.openKey() === s.slug) {
      pane.close(true);
      return;
    }
    const view = packContentsView(s.data, Date.now());
    pane.open({
      key: s.slug,
      heading: view.title,
      view,
      owner,
      isOwnHost: ours,
      raise: raiseHost,
      place: (size, screen) =>
        s === session
          ? placeOwnedPane(s.dialog.getBoundingClientRect(), mounted?.button.getBoundingClientRect() ?? null, s.openButton.getBoundingClientRect().top, size, screen)
          : null,
      onDead: destroy,
    });
    load(s, s.slug, true);
  }

  function raiseHost(host: HTMLElement): void {
    hooks.raise(host);
    // Sorare can switch off clicks on everything outside its window.
    host.style.pointerEvents = "auto";
  }

  function place(): void {
    if (!session) return;
    const at = session.data ? placeOwnedButton(session.dialog.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }) : null;
    if (at) {
      dockButton?.remove();
      dockButton = null;
      if (!mounted) {
        // A leftover of the script from before an extension update.
        document.getElementById(HOST_ID)?.remove();
        const host = el("div");
        host.id = HOST_ID;
        const shadow = host.attachShadow({ mode: "open" });
        const style = document.createElement("style");
        style.textContent = `${BUTTON_CSS} .worth { position: fixed; max-width: ${WORDS}px; }`;
        const button = makePackButton();
        button.addEventListener("click", () => toggle(() => mounted?.button ?? null));
        shadow.appendChild(style);
        shadow.appendChild(button);
        document.body.appendChild(host);
        raiseHost(host);
        mounted = { host, button };
      }
      paintPackButton(mounted.button, { label: "What's inside?", name: `What can be in ${session.data?.pack.title ?? "this pack"}?`, small: at.small });
      mounted.button.style.left = `${Math.round(at.left)}px`;
      mounted.button.style.top = `${Math.round(at.top)}px`;
    } else {
      mounted?.host.remove();
      mounted = null;
      // Not certain which pack it is, or no room beside it.
      if (session.data || !session.before || session.looks >= MAX_LOOKS) showInDock();
    }
    pane.move();
  }

  function showInDock(): void {
    const dock = hooks.dock();
    if (!dock || dockButton?.parentElement === dock) return;
    dockButton?.remove();
    const button = document.createElement("button");
    button.type = "button";
    button.className = "daily-pill";
    button.textContent = "Pack odds";
    button.title = "Odds of the packs, before you open one";
    button.addEventListener("click", () => toggle(() => dockButton));
    dock.insertBefore(button, dock.querySelector(".sep"));
    dockButton = button;
  }

  function sync(): void {
    if (destroyed) return;
    if (!extensionAlive()) {
      destroy();
      return;
    }
    if (!hooks.isNbaPage()) {
      endSession();
      opened = null;
      known = [];
      return;
    }
    const ready = findReadyPack();
    if (!ready) {
      if (session) endSession();
      if (opened?.isConnected && isShown(opened)) return;
      opened = null;
      readKnown();
      return;
    }
    if (ready.dialog === opened) return;
    if (session?.dialog !== ready.dialog) {
      endSession();
      const now = Date.now();
      session = {
        ...ready,
        before: known.filter((k) => now - k.at >= BASE_MIN_AGE_MS).pop()?.ids ?? null,
        looks: 0,
        lastSlug: null,
        seen: null,
        slug: null,
        data: null,
        asking: false,
      };
      listen(true);
      timer = window.setInterval(tick, TICK_MS);
      look(session);
    }
    session.openButton = ready.openButton;
    place();
  }

  function tick(): void {
    sync();
    if (session) look(session);
  }

  function destroy(): void {
    endSession();
    destroyed = true;
  }

  return { sync, destroy };
}
