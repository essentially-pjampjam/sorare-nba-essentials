import { describe, expect, it } from "vitest";
import { type ChromeMockOptions, installChromeAndFetchMock } from "./helpers/chromeMock";
import { type ContentPageHandle, type MiniHTMLElement, runContentScriptInVm } from "./helpers/domHarness";

const PAGE = "<!DOCTYPE html><html><body><main><p>Sorare</p></main></body></html>";
const NBA = "https://sorare.com/nba/series/play";
const FOOTBALL = "https://sorare.com/football/play";
const CRAFT = "https://sorare.com/nba/essence/limited";
const DOCK = "jamassist-sorare-root";
const FLAGS = "jamassist_content_flags_v1";

const picker = (mode: "set" | "pro", state: string) => ({
  mode,
  scannedAt: Date.now(),
  tasks: [{ title: `${mode} picker`, description: "", mode: mode === "set" ? "COMMON" : "PRO", slug: `${mode}-daily`, picks: 1, state }],
});
/** Some Set dailies left, all Pro picks done. */
const SOME_LEFT = {
  set_shop_status_v1: { dailyPackClaimed: true, bronzePlusProgress: 1, bronzePlusTarget: 3, scannedAt: Date.now() },
  picker_missions_v1: { set: picker("set", "OPEN"), pro: picker("pro", "CLAIMED") },
};

type Mock = ReturnType<typeof installChromeAndFetchMock>;

async function onPage(
  url: string,
  options: ChromeMockOptions,
  drive: (page: ContentPageHandle, mock: Mock) => Promise<void>,
  html = PAGE,
): Promise<void> {
  const mock = installChromeAndFetchMock(options);
  try {
    let done = false;
    const res = await runContentScriptInVm(html, url, mock, async (page) => {
      await drive(page, mock);
      done = true;
    });
    expect(res.errors).toEqual([]);
    expect(done).toBe(true);
  } finally {
    mock.restore();
  }
}

function inDock(page: ContentPageHandle, selector: string): MiniHTMLElement {
  const el = page.doc.getElementById(DOCK)?.shadowRoot?.querySelector(selector);
  if (!el) throw new Error(`${selector} is not in the dock`);
  return el;
}
/** The dailies pill; the play-or-skip pill shares its class. */
const dailyPill = (page: ContentPageHandle) => {
  const el = page.doc.getElementById(DOCK)?.shadowRoot?.querySelectorAll(".daily-pill").find((e) => !e.classList.contains("call-pill"));
  if (!el) throw new Error("no dailies pill");
  return el;
};
const openTicks = (page: ContentPageHandle) =>
  (page.doc.getElementById(DOCK)?.shadowRoot?.querySelectorAll(".daily-check-btn") ?? []).filter((b) => !b.classList.contains("checked"));
const isHidden = (el: MiniHTMLElement) => el.classList.contains("hidden");
const types = (mock: Mock) => mock.sentMessages.map((m) => (m.message as { type?: string }).type);
const dailyReads = (mock: Mock) =>
  mock.sentMessages.filter((m) => (m.message as { syncDailies?: boolean }).syncDailies === true).length;
const scrapHelper = (count: number) => ({
  type: "SHOW_SCRAP_HELPER",
  totalCards: count,
  totalEssence: 20,
  targets: [{ playerName: "Test Player", count, cardSlugs: ["a"], estimatedEssence: 20, hasEstimates: true }],
});

describe("Page overlays", () => {
  it("starts without errors on another sport and shows nothing there", async () => {
    await onPage(FOOTBALL, {}, async (page) => {
      page.mutate();
      expect(page.doc.getElementById(DOCK)).toBeNull();
    });
  });

  it("reads the dailies once for a page, not on every page change", async () => {
    await onPage(NBA, {}, async (page, mock) => {
      // Before the fix every change restarted these timers, so a busy page was never read.
      for (let i = 0; i < 4; i += 1) {
        page.mutate();
        await page.wait(330);
      }
      expect(dailyReads(mock)).toBe(1);
    });
  });

  it("does not rebuild an open dailies list when nothing in it changed", async () => {
    await onPage(NBA, { initialStorage: SOME_LEFT }, async (page) => {
      dailyPill(page).click();
      const row = inDock(page, ".daily-row");
      page.mutate();
      await page.wait(330);
      expect(inDock(page, ".daily-row")).toBe(row);
    });
  });

  it("keeps the list open after the last tick, so a wrong tick can be undone", async () => {
    await onPage(NBA, { initialStorage: SOME_LEFT }, async (page) => {
      const pill = dailyPill(page);
      pill.click();
      inDock(page, ".daily-filter-btn").click();
      const total = openTicks(page).length;
      expect(total).toBeGreaterThan(0);
      expect(pill.textContent).toContain(`${total} left`);
      expect(inDock(page, ".daily-filter-btn").textContent).toBe(`All ${total}`);
      for (let i = 0; i < total; i += 1) openTicks(page)[0].click();
      expect(inDock(page, ".daily-title").textContent).toBe("All dailies done");
      expect(isHidden(inDock(page, ".daily-popover"))).toBe(false);
      const undo = page.doc.getElementById(DOCK)?.shadowRoot?.querySelectorAll(".daily-check-btn").find((b) => !b.disabled);
      undo?.click();
      expect(pill.textContent).toContain("1 left");
      openTicks(page)[0].click();
      page.doc.dispatchEvent({ type: "click", target: page.doc.body });
      expect(isHidden(inDock(page, ".daily-popover"))).toBe(true);
      expect(isHidden(pill)).toBe(true);
    });
  });

  it("shows the dailies left on the small logo", async () => {
    await onPage(NBA, { initialStorage: { ...SOME_LEFT, jamassist_dock_minimized_v1: true } }, async (page) => {
      const count = inDock(page, ".count");
      expect(isHidden(count)).toBe(false);
      expect(Number(count.textContent)).toBeGreaterThan(0);
      expect(inDock(page, ".pill").getAttribute("aria-label")).toContain(`(${count.textContent} dail`);
      expect(isHidden(dailyPill(page))).toBe(true);
    });
  });

  it("says so when Chrome does not open the side panel, and keeps the message", async () => {
    await onPage(NBA, {}, async (page, mock) => {
      mock.chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
        if ((msg as { type?: string }).type === "OPEN_SIDE_PANEL") reply({ ok: false, error: "no" });
      });
      inDock(page, ".pill").click();
      expect(inDock(page, ".sub").textContent).toBe("Use the toolbar icon");
      expect(inDock(page, ".wrap").classList.contains("say")).toBe(true);
      page.mutate();
      await page.wait(330);
      expect(inDock(page, ".sub").textContent).toBe("Use the toolbar icon");
    });
  });

  it("does not auto-open the panel for clicks on its own dock", async () => {
    await onPage(NBA, { initialStorage: { [FLAGS]: { autoOpenOnSorare: true } } }, async (page, mock) => {
      page.doc.dispatchEvent({ type: "click", target: page.doc.getElementById(DOCK) });
      expect(types(mock)).not.toContain("OPEN_SIDE_PANEL");
      page.doc.dispatchEvent({ type: "click", target: page.doc.body });
      expect(types(mock)).toContain("OPEN_SIDE_PANEL");
    });
  });

  it("stops the first scrap helper when a second one opens, and only listens to a real Escape", async () => {
    await onPage(NBA, {}, async (page, mock) => {
      await mock.triggerRuntimeMessage(scrapHelper(1));
      const first = page.doc.getElementById("jamassist-scrap-hud");
      const button = (host: MiniHTMLElement | null, text: string) =>
        host?.shadowRoot?.querySelectorAll("button").find((b) => b.textContent === text);
      button(first, "Auto-Select All")?.click();
      const status = () => first?.shadowRoot?.querySelector(".status")?.textContent ?? "";
      page.fireWindow("keydown", { key: "Escape", isTrusted: false });
      expect(status()).not.toContain("Stopped");

      await mock.triggerRuntimeMessage(scrapHelper(2));
      const before = status();
      page.fireWindow("keydown", { key: "Escape", isTrusted: true });
      await page.wait(200);
      expect(status()).toBe(before);
      expect(page.doc.getElementById("jamassist-scrap-hud")).not.toBe(first);
    });
  });

  it("removes both helpers for good when the player leaves NBA", async () => {
    await onPage(NBA, {}, async (page, mock) => {
      await mock.triggerRuntimeMessage({ type: "SHOW_LINEUP_CHECKLIST", playerNames: ["Test Player"], formatLabel: "Solo", projectedTotal: 30 });
      await mock.triggerRuntimeMessage(scrapHelper(1));
      expect(page.doc.getElementById("jamassist-lineup-hud")).not.toBeNull();
      page.setUrl(FOOTBALL);
      page.mutate();
      await page.wait(200);
      page.mutate();
      await page.wait(200);
      for (const id of [DOCK, "jamassist-lineup-hud", "jamassist-scrap-hud"]) expect(page.doc.getElementById(id)).toBeNull();
    });
  });

  it("turns into one reload button after an extension update", async () => {
    await onPage(NBA, { initialStorage: SOME_LEFT }, async (page) => {
      dailyPill(page).click();
      expect(page.intervals.size).toBe(2);
      page.disconnectExtension();
      page.mutate();
      expect(inDock(page, ".sub").textContent).toBe("Updated. Click to reload");
      expect(inDock(page, ".wrap").classList.contains("reload")).toBe(true);
      expect(isHidden(inDock(page, ".daily-popover"))).toBe(true);
      expect(isHidden(dailyPill(page))).toBe(true);
      expect(page.intervals.size).toBe(0);
      // A fresh script may take the old dock away: it must stay away.
      page.doc.getElementById(DOCK)?.remove();
      page.mutate();
      page.fireWindow("popstate");
      expect(page.doc.getElementById(DOCK)).toBeNull();
    });
  });

  it("does not bring the dailies pill back when Escape is the first thing to notice the update", async () => {
    await onPage(NBA, { initialStorage: SOME_LEFT }, async (page) => {
      dailyPill(page).click();
      page.disconnectExtension();
      page.fireWindow("keydown", { key: "Escape", isTrusted: true });
      expect(inDock(page, ".wrap").classList.contains("say")).toBe(true);
      expect(isHidden(dailyPill(page))).toBe(true);
      expect(isHidden(inDock(page, ".daily-popover"))).toBe(true);
    });
  });

  it("follows the switch for live craft odds on Sorare's craft page", async () => {
    const hud = (page: ContentPageHandle) => page.doc.getElementById("jamassist-craft-hud");
    await onPage(CRAFT, {}, async (page, mock) => {
      expect(hud(page)).not.toBeNull();
      await mock.chrome.storage.local.set({ [FLAGS]: { autoShowInPageWizards: false } });
      expect(hud(page)).toBeNull();
      const asked = types(mock).filter((t) => t === "GET_LIVE_CRAFT_ANALYSIS").length;
      page.mutate();
      await page.wait(330);
      for (const tick of page.intervals.values()) tick();
      expect(hud(page)).toBeNull();
      expect(types(mock).filter((t) => t === "GET_LIVE_CRAFT_ANALYSIS").length).toBe(asked);
      await mock.chrome.storage.local.set({ [FLAGS]: { autoShowInPageWizards: true } });
      expect(hud(page)).not.toBeNull();
    });
  });

  it("takes the username only from the account button or the own club link in the menu", async () => {
    const star = '<svg role="img" aria-label="Star"></svg>';
    const account = '<button aria-haspopup="dialog"><img alt="PjamPjam"><span>pjampjam</span></button>';
    const other = '<main><button aria-haspopup="dialog"><img alt="rival">rival</button><a href="/nba/club/rival">rival</a><a href="/nba/series/my-club/rival">rival</a></main>';
    const cases: Array<[string, string[]]> = [
      [`<header><button aria-haspopup="dialog">${star}</button>${star}</header>${other}`, []],
      [`<header><button aria-haspopup="dialog"><img alt="Star">4</button>${account}</header>${other}`, ["pjampjam"]],
      [`<nav><a href="/nba/series/my-club/pjampjam/cards">My club</a></nav>${other}`, ["pjampjam"]],
    ];
    for (const [html, names] of cases) {
      await onPage("https://sorare.com/nba/club/rival", {}, async (_page, mock) => {
        const sent = mock.sentMessages.map((m) => m.message as { type?: string; username?: string });
        expect(sent.filter((m) => m.type === "DETECTED_USERNAME_FROM_CONTENT").map((m) => m.username)).toEqual(names);
      }, html);
    }
  });
});
