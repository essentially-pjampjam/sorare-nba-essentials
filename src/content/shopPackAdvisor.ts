import {
  applyStorageChange,
  bestPick,
  gemPriceFromText,
  matchShopPack,
  packPaneView,
  savingTarget,
  type SetShopData,
  type ShopPack,
} from "../calculators/packChoiceMath";
import { BUTTON_CSS, BUTTON_HEIGHT, createPackPane, el, extensionAlive, GAP, makePackButton, paintPackButton, placePane } from "./packPane";

/**
 * A round "?" next to each buy button of Sorare's NBA Set shop, with a small pane of advice.
 * Read only: it never clicks, covers or listens to Sorare's own buttons.
 */

const BUTTON_ATTR = "data-jamassist-pack";
/** Space kept between our button and the edge of the card. */
const EDGE = 4;
/** Old answers are asked again: gems change after every pack. The background answers this from its cache. */
const FRESH_MS = 30_000;
const RETRY_MS = 60_000;

export function isSetShopUrl(href: string): boolean {
  try {
    return /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?nba\/series\/market\/?$/i.test(new URL(href).pathname);
  } catch {
    return false;
  }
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

const titleOf = (card: HTMLElement) => {
  const titles = card.querySelectorAll<HTMLElement>("h3");
  return titles.length === 1 ? (titles[0].textContent ?? "") : null;
};

/**
 * Right edge of the whole card. At Playing Today the block around title and price is only as wide as its text
 * (seen live 2026-12-25), so go up as long as there is no second pack.
 */
function cardRight(card: HTMLElement): number {
  let right = card.getBoundingClientRect().right;
  let node = card.parentElement;
  for (let up = 0; node && up < 4 && titleOf(node) !== null; up += 1, node = node.parentElement) {
    right = Math.max(right, node.getBoundingClientRect().right);
  }
  return right;
}

interface Mounted {
  host: HTMLElement;
  button: HTMLButtonElement;
  pill: HTMLElement;
  card: HTMLElement;
  title: string;
  slug: string;
}

/**
 * The first click on a buy button turns its price into "Confirm", without a number. Our button stays,
 * but moves aside from the wider button. Null when the card is gone or shows another pack.
 */
function pillWithoutPrice(m: Mounted): HTMLElement | null {
  if (!m.card.isConnected || titleOf(m.card) !== m.title) return null;
  const buttons = Array.from(m.card.querySelectorAll<HTMLElement>("button"));
  if (buttons.some((b) => priceOf(b) !== null)) return null;
  if (buttons.includes(m.pill)) return m.pill;
  // Drawn as a new button: the last one, after the picture.
  const last = buttons[buttons.length - 1];
  return last && !last.querySelector("img") && last.textContent?.trim() ? last : null;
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
  const pane = createPackPane();
  /** A buy button that grows must never reach ours, not even until the next look at the page. */
  const sizes = typeof ResizeObserver === "function" ? new ResizeObserver(() => placeButtons()) : null;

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

  /** Gems and Essence follow the page, so an answer never counts gems that are already spent. */
  function onStorage(changes: Record<string, chrome.storage.StorageChange>, area: string): void {
    if (area !== "local" || !data) return;
    const next = applyStorageChange(data, changes);
    if (next.gems === data.gems && next.essence === data.essence && next.shopStatus === data.shopStatus) return;
    // A pack was bought: its limit can be used up.
    if (next.gems !== data.gems) askedAt = 0;
    data = next;
    refreshPane();
    sync();
  }

  function packBySlug(slug: string): ShopPack | null {
    return data?.packs.find((p) => p.slug === slug) ?? null;
  }

  function refreshPane(): void {
    const slug = pane.openKey();
    if (!slug || !data) return;
    const pack = packBySlug(slug);
    if (pack) pane.update(packPaneView(pack, data, Date.now()));
    else pane.close(false);
  }

  function openPane(slug: string): void {
    const pack = packBySlug(slug);
    if (!pack || !data) return;
    const owner = () => mounts.find((m) => m.slug === slug);
    const view = packPaneView(pack, data, Date.now());
    pane.open({
      key: slug,
      heading: `${view.title} · ${view.price}`,
      view,
      owner: () => owner()?.button ?? null,
      isOwnHost: (target) => mounts.some((m) => m.host === target),
      place: (size, screen) => {
        const m = owner();
        if (!m) return null;
        const pill = m.pill.getBoundingClientRect();
        if (pill.bottom < 0 || pill.top > screen.height) return null;
        const own = m.host.getBoundingClientRect();
        const anchor = {
          left: Math.min(pill.left, own.left),
          right: Math.max(pill.right, own.right),
          top: Math.min(pill.top, own.top),
          bottom: Math.max(pill.bottom, own.bottom),
        };
        return placePane(anchor, size, screen);
      },
      onDead: destroy,
    });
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
    const button = makePackButton();
    shadow.appendChild(style);
    shadow.appendChild(button);
    button.addEventListener("click", () => {
      if (!extensionAlive()) destroy();
      else if (pane.openKey() === slug) pane.close(true);
      else openPane(slug);
    });
    // Sorare opens a pack's details when its card is clicked: a click on our button must not reach that card.
    for (const type of ["click", "pointerdown", "pointerup", "mousedown", "mouseup", "keydown", "keyup"]) {
      host.addEventListener(type, (e) => {
        e.stopPropagation();
        if (type === "click") e.preventDefault();
      });
    }
    sizes?.observe(buy.pill);
    return { host, button, pill: buy.pill, card: buy.card, title: buy.title, slug };
  }

  function placeButtons(): void {
    if (!data || !active || destroyed) return;
    const now = Date.now();
    const best = bestPick(data, now)?.slug;
    const saveFor = savingTarget(data, now)?.pack.slug;
    const wanted: Array<{ buy: BuyButton; pack: ShopPack }> = findBuyButtons().flatMap((buy) => {
      const pack = matchShopPack(data?.packs ?? [], buy.title, buy.price);
      return pack ? [{ buy, pack }] : [];
    });
    for (const m of mounts) {
      const pack = packBySlug(m.slug);
      const pill = wanted.some((w) => w.pack.slug === m.slug) ? null : pillWithoutPrice(m);
      if (pack && pill) wanted.push({ buy: { pill, card: m.card, title: m.title, price: pack.price }, pack });
    }
    const next: Mounted[] = [];
    for (const { buy, pack } of wanted) {
      if (next.some((m) => m.slug === pack.slug)) continue;
      const pill = buy.pill.getBoundingClientRect();
      if (cardRight(buy.card) - pill.right < GAP + BUTTON_HEIGHT + EDGE) continue;
      const mounted = mounts.find((m) => m.card === buy.card && m.slug === pack.slug) ?? mountButton(buy, pack.slug);
      if (mounted.pill !== buy.pill) {
        sizes?.unobserve(mounted.pill);
        sizes?.observe(buy.pill);
        mounted.pill = buy.pill;
      }
      const name = pack.pageTitle ?? pack.title;
      const mark = pack.slug === best ? "now" : pack.slug === saveFor ? "save" : undefined;
      paintPackButton(mounted.button, {
        label: "?",
        name: mark === "now" ? `Best with the gems you have now: ${name}` : mark === "save" ? `Best if you save up: ${name}` : `Is ${name} worth it?`,
        round: true,
        mark,
      });
      // In the page itself, so it scrolls with the card and stays under Sorare's own dialogs.
      const parent = buy.pill.parentElement;
      if (parent && mounted.host.parentElement !== parent) parent.appendChild(mounted.host);
      const left = `${buy.pill.offsetLeft + buy.pill.offsetWidth + GAP}px`;
      const top = `${Math.round(buy.pill.offsetTop + (buy.pill.offsetHeight - BUTTON_HEIGHT) / 2)}px`;
      if (mounted.host.style.left !== left) mounted.host.style.left = left;
      if (mounted.host.style.top !== top) mounted.host.style.top = top;
      next.push(mounted);
    }
    for (const m of mounts) if (!next.includes(m)) unmount(m);
    mounts = next;
    // Leftovers of the script from before an extension update.
    for (const host of document.querySelectorAll(`[${BUTTON_ATTR}]`)) if (!next.some((m) => m.host === host)) host.remove();
    const openSlug = pane.openKey();
    if (openSlug && !next.some((m) => m.slug === openSlug)) pane.close(false);
    else if (openSlug) pane.move();
  }

  function unmount(m: Mounted): void {
    sizes?.unobserve(m.pill);
    m.host.remove();
  }

  function leave(): void {
    pane.close(false);
    for (const m of mounts) unmount(m);
    mounts = [];
    data = null;
    loading = false;
    askedAt = 0;
    if (active) {
      visit += 1;
      active = false;
      window.removeEventListener("resize", placeButtons);
      try {
        chrome.storage?.onChanged?.removeListener(onStorage);
      } catch {
        // The extension was reloaded: its listeners are gone already.
      }
    }
  }

  function destroy(): void {
    leave();
    destroyed = true;
  }

  function sync(): void {
    if (destroyed) return;
    if (!extensionAlive()) {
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
      chrome.storage?.onChanged?.addListener(onStorage);
    }
    placeButtons();
    const age = Date.now() - askedAt;
    if (!loading && age > (data ? FRESH_MS : RETRY_MS) && !document.hidden && findBuyButtons().length > 0) ask(false);
  }

  return { sync, destroy };
}
