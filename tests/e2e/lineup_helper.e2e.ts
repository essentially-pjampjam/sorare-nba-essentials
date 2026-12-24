import { describe, expect, it } from "vitest";
import { installChromeAndFetchMock } from "./helpers/chromeMock";
import { type MiniHTMLElement, runContentScriptInVm } from "./helpers/domHarness";

interface Card { player: string; slug: string }
const card = (player: string, id: string): Card => ({ player, slug: `${player.toLowerCase().replace(" ", "-")}-2026-limited-${id}` });

/** Chrome always answers after the call; the mock alone answers during it. */
function answerLater(mock: ReturnType<typeof installChromeAndFetchMock>): void {
  mock.chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if ((msg as { type?: string }).type !== "STAMP_DRAWER_CARD_CELLS") return;
    globalThis.setTimeout(() => reply({ ok: true, data: 0 }), 5);
    return true;
  });
}

/** A stand-in for Sorare's team page: slots on the field, a picker with a search, and the next empty slot opens by itself. */
async function buildTeam(offered: Card[], plan: Card[]): Promise<{ field: Array<string | null>; status: string; skipped: string[]; search: string; button: string }> {
  const mock = installChromeAndFetchMock({});
  const out = { field: plan.map((): string | null => null), status: "", skipped: [] as string[], search: "?", button: "" };
  try {
    const html = `<html><body><main>${plan.map(() => '<div data-field-card="true"><button aria-label="Select "></button></div>').join("")}</main>
      <div role="dialog"><input type="search" placeholder="Search player"><div id="grid"></div></div></body></html>`;
    const res = await runContentScriptInVm(html, "https://sorare.com/nba/play", mock, async (page) => {
      const { doc } = page;
      const dialog = doc.querySelector('[role="dialog"]') as MiniHTMLElement;
      dialog.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 600, width: 800, height: 600 });
      const grid = doc.getElementById("grid") as MiniHTMLElement;
      grid.getBoundingClientRect = dialog.getBoundingClientRect;
      const search = doc.querySelector("input") as MiniHTMLElement & { value: string };
      let active = 0;
      const render = () => {
        grid.replaceChildren(
          ...offered
            .filter((c) => c.player.toLowerCase().includes(search.value.toLowerCase()) && !out.field.includes(c.slug))
            .map((c) => {
              const tile = doc.createElement("button");
              const img = doc.createElement("img");
              img.setAttribute("alt", c.player);
              tile.setAttribute("data-card-slug", c.slug);
              tile.appendChild(img);
              tile.addEventListener("click", () => {
                if (out.field.includes(c.slug)) return;
                out.field[active] = c.slug;
                fields[active].setAttribute("aria-label", `Select ${c.player}`);
                active = out.field.indexOf(null);
                render();
              });
              return tile;
            }),
        );
      };
      const fields = doc.querySelectorAll("[data-field-card] button");
      fields.forEach((btn, i) => btn.addEventListener("click", () => { active = i; }));
      search.addEventListener("input", () => { globalThis.setTimeout(render, 150); });
      render();
      answerLater(mock);
      await mock.triggerRuntimeMessage({
        type: "SHOW_LINEUP_CHECKLIST",
        playerNames: plan.map((c) => c.player),
        slots: plan.map((c, i) => ({ slotLabel: `S${i + 1}`, cardSlug: c.slug, playerName: c.player, rarity: "limited", seasonYear: 2026, isCaptain: i === 0 })),
        formatLabel: "Arena",
        projectedTotal: 100,
      });
      const root = doc.getElementById("jamassist-lineup-hud")?.shadowRoot;
      const auto = root?.querySelectorAll("button").find((b) => b.textContent === "Auto-Fill All");
      auto?.click();
      const status = () => root?.querySelector(".status")?.textContent ?? "";
      for (let i = 0; i < 250 && !/placed\. |All slots filled|Paused/.test(status()); i += 1) await page.wait(100);
      await page.wait(400);
      out.status = status();
      out.skipped = (root?.querySelectorAll(".row.skipped .name") ?? []).map((n) => n.textContent);
      out.search = search.value;
      out.button = auto?.textContent ?? "";
    });
    expect(res.errors).toEqual([]);
    return out;
  } finally {
    mock.restore();
  }
}

describe("Lineup helper", () => {
  it("pauses, and claims nothing about the player, while no picker is open", async () => {
    const mock = installChromeAndFetchMock({});
    try {
      const html = '<html><body><main><input type="search" placeholder="Search player"></main></body></html>';
      const res = await runContentScriptInVm(html, "https://sorare.com/nba/play", mock, async (page) => {
        answerLater(mock);
        await mock.triggerRuntimeMessage({ type: "SHOW_LINEUP_CHECKLIST", playerNames: ["Derrick White"], formatLabel: "Arena", projectedTotal: 30 });
        const root = page.doc.getElementById("jamassist-lineup-hud")?.shadowRoot;
        root?.querySelectorAll("button").find((b) => b.textContent === "Auto-Fill All")?.click();
        const status = () => root?.querySelector(".status")?.textContent ?? "";
        for (let i = 0; i < 100 && !/Paused|placed\./.test(status()); i += 1) await page.wait(100);
        expect(status()).toBe("Paused at Derrick White: Open a Sorare slot drawer for Derrick White first.");
        expect(root?.querySelectorAll(".row.skipped")).toEqual([]);
      });
      expect(res.errors).toEqual([]);
    } finally {
      mock.restore();
    }
  }, 60_000);

  const plan = [card("Jalen Johnson", "1"), card("Derrick White", "1"), card("Franz Wagner", "1"), card("Alex Sarr", "1")];

  it("goes on without a player Sorare does not offer, and leaves that slot open", async () => {
    const team = await buildTeam([plan[0], card("Franz Wagner", "9"), plan[3]], plan);
    expect(team.field).toEqual([plan[0].slug, null, null, plan[3].slug]);
    expect(team.skipped).toEqual(["Derrick White", "Franz Wagner"]);
    expect(team.status).toContain("2 of 4 placed.");
    expect(team.status).toContain("Sorare does not offer Derrick White for this team right now.");
    expect(team.status).toContain("Sorare lists another copy of Franz Wagner");
    expect(team.status).not.toContain("right slot");
    expect(team.search).toBe("");
    expect(team.button).toBe("Try skipped again");
  }, 60_000);

  it("fills a team that Sorare offers completely", async () => {
    const team = await buildTeam(plan, plan);
    expect(team.field).toEqual(plan.map((c) => c.slug));
    expect(team.status).toContain("All slots filled");
    expect(team.skipped).toEqual([]);
  }, 60_000);
});
