import { describe, expect, it } from "vitest";
import { installChromeAndFetchMock } from "./helpers/chromeMock";
import { type ContentPageHandle, type MiniHTMLElement, runContentScriptInVm } from "./helpers/domHarness";

/**
 * A stand-in for Sorare's Set Common gallery: the search redraws the same page elements with other cards,
 * copies of a player share one picture, and a click is only shown as "Undo" after a while.
 */
interface Copy { slug: string; player: string; selected?: boolean }
const copies = (player: string, ...ids: string[]): Copy[] =>
  ids.map((id) => ({ player, slug: `${player.toLowerCase().replace(" ", "-")}-2026-common-${id}` }));
const target = (player: string, ...ids: string[]) => ({
  playerSlug: player.toLowerCase().replace(" ", "-"),
  playerName: player,
  count: ids.length,
  allowExcessShiny: false,
  cardSlugs: copies(player, ...ids).map((c) => c.slug),
  estimatedEssence: 10,
  hasEstimates: true,
});

interface Gallery {
  cards: Copy[];
  clicked: string[];
  searches: string[];
  finalScrapClicks: number;
  /** Pictures drawn per card. */
  layers: number;
  /** False: the exact slugs cannot be read from the page. */
  readable: boolean;
  render(): void;
}

async function inGallery(
  cards: Copy[],
  targets: Array<ReturnType<typeof target>>,
  drive: (tools: {
    page: ContentPageHandle;
    gallery: Gallery;
    press(text: string): void;
    status(): string;
    rows(): string[];
    until(test: () => boolean, ms?: number): Promise<void>;
    sent(): Array<{ type?: string; cardSlugs?: string[]; essence?: number }>;
  }) => Promise<void>,
  scrapMode = true,
): Promise<void> {
  const html = `<html><body><main><input type="search" placeholder="Search player"><div id="grid"></div></main>
    <div id="bar" style="position:fixed"><button>Scrap</button><button><svg data-icon="iconX"></svg></button></div></body></html>`;
  const mock = installChromeAndFetchMock({});
  try {
    let done = false;
    const url = `https://sorare.com/nba/series/my-cards/cards/common${scrapMode ? "?selectionMode=scrap" : ""}`;
    const res = await runContentScriptInVm(html, url, mock, async (page) => {
      const { doc } = page;
      const grid = doc.getElementById("grid") as MiniHTMLElement;
      const shown = new Map<MiniHTMLElement, Copy>();
      const tiles: MiniHTMLElement[] = [];
      let inMode = scrapMode;
      if (!scrapMode) doc.getElementById("bar")?.remove();
      const search = doc.querySelector("input") as MiniHTMLElement & { value: string };
      const gallery: Gallery = {
        cards, clicked: [], searches: [], finalScrapClicks: 0, layers: 1, readable: true,
        render() {
          const list = gallery.cards.filter((c) => c.player.toLowerCase().includes(search.value.toLowerCase()));
          while (tiles.length < list.length) {
            const tile = doc.createElement("div");
            const button = doc.createElement("button");
            tile.append(doc.createElement("img"), button);
            button.addEventListener("click", () => {
              const card = shown.get(tile);
              if (!card) return;
              gallery.clicked.push(card.slug);
              globalThis.setTimeout(() => {
                card.selected = !card.selected;
                inMode = true;
                gallery.render();
              }, 450);
            });
            tiles.push(tile);
          }
          shown.clear();
          tiles.forEach((tile, i) => {
            const card = list[i];
            if (!card) return tile.remove();
            if (tile.parentElement !== grid) grid.appendChild(tile);
            shown.set(tile, card);
            const button = tile.children[tile.children.length - 1];
            while (tile.children.length <= gallery.layers) {
              tile.replaceChildren(doc.createElement("img"), ...tile.children);
            }
            for (const img of tile.children.slice(0, -1)) {
              img.setAttribute("src", `https://assets.sorare.com/cardsamplepicture/${card.player === "Derrick White" ? "aaaaaaaa" : "bbbbbbbb"}/x.png`);
              img.setAttribute("alt", card.player);
            }
            button.className = inMode ? "fullWidth" : "";
            const icon = doc.createElement("svg");
            if (!inMode) icon.setAttribute("viewBox", "0 0 17 16");
            button.replaceChildren(inMode ? (card.selected ? "Undo (10)" : "10") : icon);
          });
        },
      };
      search.addEventListener("input", () => {
        gallery.searches.push(search.value);
        globalThis.setTimeout(() => gallery.render(), 500);
      });
      doc.querySelectorAll("#bar button")[0]?.addEventListener("click", () => { gallery.finalScrapClicks += 1; });
      gallery.render();
      mock.chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
        if ((msg as { type?: string }).type !== "STAMP_SCRAP_GALLERY_CELLS") return;
        if (gallery.readable) for (const [tile, card] of shown) tile.setAttribute("data-jamassist-card-slug", card.slug);
        reply({ ok: true });
      });
      await mock.triggerRuntimeMessage({ type: "SHOW_SCRAP_HELPER", targets, totalCards: 999 });
      const hud = () => {
        const root = doc.getElementById("jamassist-scrap-hud")?.shadowRoot;
        if (!root) throw new Error("no scrap helper");
        return root;
      };
      await drive({
        page,
        gallery,
        sent: () => mock.sentMessages.map((m) => m.message as { type?: string }),
        press: (text) => {
          const btn = hud().querySelectorAll("button").find((b) => b.textContent === text);
          if (!btn) throw new Error(`no button "${text}": ${hud().querySelectorAll("button").map((b) => b.textContent).join(", ")}`);
          btn.click();
        },
        status: () => hud().querySelector(".status")?.textContent ?? "",
        rows: () => hud().querySelectorAll(".row").map((r) => `${r.className.replace("row ", "")}: ${r.textContent}`),
        until: async (test, ms = 30_000) => {
          for (const end = Date.now() + ms; !test(); await page.wait(50)) {
            if (Date.now() > end) throw new Error(`timed out: ${hud().querySelector(".hud")?.textContent}`);
          }
        },
      });
      expect(gallery.finalScrapClicks).toBe(0);
      done = true;
    });
    expect(res.errors).toEqual([]);
    expect(done).toBe(true);
  } finally {
    mock.restore();
  }
}

describe("Scrap helper", () => {
  it("selects every planned copy of each player and never the copy to keep", async () => {
    const cards = [...copies("Derrick White", "1", "keep", "2", "3"), ...copies("Jalen Johnson", "keep", "1", "2", "3")];
    await inGallery(cards, [target("Derrick White", "1", "2", "3"), target("Jalen Johnson", "1", "2", "3")], async (t) => {
      t.press("Auto-Select All");
      await t.until(() => t.status().startsWith("All "));
      expect(cards.filter((c) => c.selected).map((c) => c.slug)).toEqual(cards.filter((c) => !c.slug.endsWith("keep")).map((c) => c.slug));
      expect(new Set(t.gallery.clicked).size).toBe(6);
      expect(t.gallery.clicked).toHaveLength(6);
      expect(t.gallery.searches.filter(Boolean)).toEqual(["Derrick White", "Jalen Johnson"]);
      expect(t.rows()).toEqual(["done: Derrick White3/3 • 30E", "done: Jalen Johnson3/3 • 30E"]);
      expect(t.status()).toContain("All 6 cards selected");
    });
  }, 60_000);

  it("also selects cards that draw their picture twice", async () => {
    await inGallery(copies("Derrick White", "keep", "1", "2"), [target("Derrick White", "1", "2")], async (t) => {
      t.gallery.layers = 2;
      t.gallery.render();
      t.press("Auto-Select All");
      await t.until(() => t.status().startsWith("All 2"));
      expect(t.gallery.clicked.map((s) => s.slice(-1))).toEqual(["1", "2"]);
    });
  }, 60_000);

  it("names the scrapped cards only when their Essence adds up to Sorare's own total", async () => {
    const cards = [...copies("Derrick White", "1", "2", "3"), ...copies("Nic Claxton", "4", "5")];
    const list = [target("Derrick White", "2", "3"), target("Nic Claxton", "5")];
    await inGallery(cards, list, async ({ page, press, status, until, sent: all }) => {
      press("Auto-Select All");
      await until(() => status().startsWith("All "));
      const bar = page.doc.querySelector("#bar") as MiniHTMLElement;
      const total = page.doc.createElement("span");
      bar.replaceChildren(total, ...bar.children);
      const sent = () =>
        all().filter((m) => m.type === "SCRAP_PRESSED_ON_PAGE");
      const pressScrap = (isTrusted: boolean) =>
        page.doc.dispatchEvent({ type: "click", isTrusted, target: bar.querySelectorAll("button")[0] } as { type: string });
      total.textContent = "6 000 (+40)";
      pressScrap(true);
      expect(sent()).toEqual([]);
      total.textContent = "6 000 (+30)";
      pressScrap(false);
      expect(sent()).toEqual([]);
      pressScrap(true);
      expect(sent()).toHaveLength(1);
      expect(sent()[0].essence).toBe(30);
      expect(sent()[0].cardSlugs?.sort()).toEqual([cards[1].slug, cards[2].slug, cards[4].slug]);
    });
  }, 60_000);

  it("says what is missing instead of 'completed', and tries it again", async () => {
    const cards = copies("Derrick White", "1", "2", "keep");
    await inGallery(cards, [target("Derrick White", "1", "2", "3")], async (t) => {
      t.press("Auto-Select All");
      await t.until(() => t.status().startsWith("2 of 3"));
      expect(t.rows()).toEqual(["missing: Derrick White2/3 • 1 left"]);
      expect(t.status()).toContain("1 card of 1 player was not found");
      t.gallery.cards.push(...copies("Derrick White", "3"));
      t.press("Try the missing ones again");
      await t.until(() => t.status().startsWith("All 3"));
      expect(t.gallery.clicked).toHaveLength(3);
      expect(cards.find((c) => c.slug.endsWith("keep"))?.selected).toBeUndefined();
    });
  }, 60_000);

  it("selects nothing when it cannot tell the copies apart", async () => {
    await inGallery(copies("Derrick White", "1", "keep"), [target("Derrick White", "1")], async (t) => {
      t.gallery.readable = false;
      t.press("Auto-Select All");
      await t.until(() => t.status().includes("cannot tell your copies apart"));
      expect(t.gallery.clicked).toEqual([]);
    });
  }, 60_000);

  it("starts scrap mode with the right copy of two that look the same", async () => {
    await inGallery(copies("Derrick White", "keep", "1", "2"), [target("Derrick White", "1", "2")], async (t) => {
      t.press("Auto-Select All");
      await t.until(() => t.status().startsWith("All 2"));
      expect(t.gallery.clicked.map((s) => s.slice(-1))).toEqual(["1", "2"]);
    }, false);
  }, 60_000);

  it("stands still in the background and when Sorare shows an error, and stops on Escape", async () => {
    await inGallery(copies("Derrick White", "1", "2"), [target("Derrick White", "1", "2")], async (t) => {
      t.page.doc.hidden = true;
      t.press("Auto-Select All");
      await t.page.wait(1500);
      expect(t.status()).toContain("in the background");
      expect(t.gallery.clicked).toEqual([]);
      t.page.doc.hidden = false;
      const alert = t.page.doc.createElement("div");
      alert.setAttribute("role", "alert");
      alert.textContent = "Too many requests";
      t.page.doc.body.appendChild(alert);
      await t.until(() => t.status().startsWith("Paused: Sorare shows"));
      expect(t.gallery.clicked).toEqual([]);
      alert.remove();
      t.press("Resume Auto-Select");
      await t.until(() => t.gallery.clicked.length === 1);
      t.page.fireWindow("keydown", { key: "Escape", isTrusted: true });
      expect(t.status()).toContain("Stopped.");
      await t.page.wait(1200);
      expect(t.gallery.clicked).toHaveLength(1);
    });
  }, 60_000);
});
