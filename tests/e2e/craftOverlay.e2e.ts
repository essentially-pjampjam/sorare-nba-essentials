import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { evaluateLiveCraftBoard } from "../../src/calculators/liveCraftMath.ts";
import type { CraftPoolPlayer, LiveCraftOverlayPayload, LiveCraftSnapshot } from "../../src/shared/types.ts";
import { installChromeAndFetchMock } from "./helpers/chromeMock.ts";
import { MiniHTMLElement, runContentScriptInVm, type MiniShadowRoot } from "./helpers/domHarness.ts";

const URL_LIMITED = "https://sorare.com/nba/essence/limited";
const pool = ["GOAT", "STAR", "IMPACT", "ROSTER", "DNP"].flatMap((gameplayTier) =>
  Array.from({ length: 6 }, (_, i): CraftPoolPlayer => ({
    playerSlug: `${gameplayTier}-${i}`,
    playerName: `${gameplayTier} ${i}`,
    age: 25,
    positions: ["basketball_guard"],
    teamName: null,
    teamSlug: null,
    conference: null,
    division: i < 2 ? "PACIFIC" : "ATLANTIC",
    gameplayTier,
    averageL10: 20,
    qualityTier: "TIER_4",
    availableSupply: 100,
    floorCents: null,
    floorCardSlug: null,
    marketUrl: "",
  })),
);
const payload = (players: CraftPoolPlayer[], extra: Partial<LiveCraftOverlayPayload> = {}): LiveCraftOverlayPayload => {
  const snapshot: LiveCraftSnapshot = {
    rarity: "limited",
    pageUrl: URL_LIMITED,
    userSlug: null,
    essenceBalance: 1311,
    activePull: null,
    clueBalances: [{ clueType: "FIFTY_FIFTY", currencyKey: "x", rarity: "limited", amount: 5, cap: 50 }],
    promoEvent: null,
    scannedAt: 0,
  };
  return {
    snapshot,
    analysis: evaluateLiveCraftBoard(players, snapshot),
    currency: "USD",
    poolStatus: "ready",
    poolCount: players.length,
    pricedCount: 0,
    updatedAt: 0,
    ...extra,
  };
};

describe("craft helper on the craft page", () => {
  // The small test page has no replaceChildren and does not hand out its shadow roots.
  const proto = MiniHTMLElement.prototype as MiniHTMLElement & { replaceChildren?: () => void };
  const original = { attachShadow: proto.attachShadow, replaceChildren: proto.replaceChildren };
  const roots = new Map<string, MiniShadowRoot>();

  beforeEach(() => {
    roots.clear();
    proto.replaceChildren = function (this: MiniHTMLElement) {
      this.childNodes = [];
    };
    proto.attachShadow = function (this: MiniHTMLElement, init: { mode: "open" | "closed" }) {
      const root = original.attachShadow.call(this, init);
      roots.set(this.getAttribute("id") ?? this.id, root);
      return root;
    };
  });
  afterEach(() => {
    proto.attachShadow = original.attachShadow;
    proto.replaceChildren = original.replaceChildren;
  });

  const open = async (storage: Record<string, unknown>, data: LiveCraftOverlayPayload) => {
    const mock = installChromeAndFetchMock({ initialStorage: storage });
    try {
      const res = await runContentScriptInVm("<!DOCTYPE html><html><body><main></main></body></html>", URL_LIMITED, mock);
      await mock.triggerRuntimeMessage({ type: "LIVE_CRAFT_ANALYSIS_UPDATED", payload: data });
      expect(res.errors).toEqual([]);
      return roots.get("jamassist-craft-hud")!.querySelector(".craft-hud")!;
    } finally {
      mock.restore();
    }
  };

  it("shows one step: headline, reason, one number and a link to the panel", async () => {
    const panel = await open({}, payload(pool));
    expect(panel.querySelector(".title")?.textContent).toBe("Craft helper - Limited");
    expect(panel.querySelector(".headline")?.textContent).toBe("You can afford 1 craft (1,311 Essence)");
    expect(panel.querySelectorAll(".fact")).toHaveLength(1);
    expect(panel.querySelectorAll(".stages li")).toHaveLength(4);
    expect(panel.querySelector(".more")?.textContent).toBe("More in the panel");
    expect(panel.textContent).not.toMatch(/Ruled out|Team Odds|GOAT/i);
  });

  it("stays hidden when you hid it before", async () => {
    const panel = await open({ jamassist_craft_overlay_v1: { collapsed: true, pos: null } }, payload(pool));
    expect(panel.querySelector(".headline")).toBeNull();
    expect(panel.querySelector(".toggle")?.textContent).toBe("Show");
    expect(panel.querySelector(".title")?.textContent).toBe("Craft helper: 1 craft ready");
  });

  const draw = (secondsLeft: number | null): LiveCraftSnapshot => ({
    ...payload(pool).snapshot!,
    clueBalances: [],
    activePull: {
      id: "pull",
      rarity: "limited",
      drawType: "standard",
      drawName: "Standard",
      drawDescription: null,
      expiresAt: secondsLeft === null ? null : new Date(Date.now() + secondsLeft * 1000).toISOString(),
      refundAmountInShards: 200,
      bestQuality: null,
      bestGameplayTier: null,
      reshuffled: false,
      revealCosts: {},
      cards: Array.from({ length: 10 }, (_, index) => ({
        index, id: `c${index}`, picked: false, fiftyFiftySelected: null, division: index === 3 ? "PACIFIC" as const : "ATLANTIC" as const, divisionLabel: null,
        position: null, countryCode: null, countryName: null, quality: null, gameplayTier: null, revealedCard: null,
      })),
    },
  });
  const drawPayload = (snapshot: LiveCraftSnapshot, players = pool) => payload(players, { snapshot, analysis: evaluateLiveCraftBoard(players, snapshot) });

  it("counts down during a draw and names the card in the last minute", async () => {
    const calm = await open({}, drawPayload(draw(492)));
    expect(calm.querySelector(".clock")?.textContent).toMatch(/^8:(?:0[5-9]|1[0-2]) left to pick$/);
    expect(calm.querySelectorAll(".fact").length).toBeLessThanOrEqual(1);
    const late = await open({}, drawPayload(draw(40)));
    expect(late.querySelector(".headline")?.textContent).toMatch(/^Pick now: (card \d+|any card)$/);
    expect(late.querySelector(".clock.now")).not.toBeNull();
    expect((await open({}, drawPayload(draw(null)))).querySelector(".clock")?.textContent).toBe("You have 10 minutes to pick");
  });

  it("names a step while the card list still loads", async () => {
    const snapshot = draw(300);
    const panel = await open({}, payload([], { snapshot, analysis: evaluateLiveCraftBoard([], snapshot), poolStatus: "loading" }));
    expect(panel.querySelector(".headline")?.textContent).toBe("Pick any card, or wait for a tip");
    expect(panel.querySelector(".clock")).not.toBeNull();
  });

  it("shows step and time while folded", async () => {
    const panel = await open({ jamassist_craft_overlay_v1: { collapsed: true, pos: null } }, drawPayload(draw(492)));
    expect(panel.querySelector(".title")?.textContent).toMatch(/^Craft helper: Pick (card \d+|any card)$/);
    expect(panel.querySelector(".clock")?.textContent).toMatch(/^8:(?:0[5-9]|1[0-2])$/);
  });

  it("is honest without a pool: loading, failed, or no crafting", async () => {
    expect((await open({}, payload([], { poolStatus: "loading" }))).textContent).toContain("Loading the card pool...");
    expect((await open({}, payload([], { poolStatus: "error", error: "Sorare is busy" }))).textContent).toContain("Sorare is busy");
    expect((await open({}, payload([]))).textContent).toContain("Sorare has no Limited crafting right now");
  });
});
