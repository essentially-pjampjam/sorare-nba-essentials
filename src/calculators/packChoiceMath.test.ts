import { describe, expect, it } from "vitest";
import { BRONZE_PACK, GOLD, NOW, shopData, shopPack, SILVER_PACK, SOLSTICE } from "../../tests/fixtures/packShop";
import {
  bestPick,
  bestUse,
  savingTarget,
  savingText,
  closestRegularPack,
  gemPriceFromText,
  matchShopPack,
  missingChances,
  packNumbers,
  packPaneView,
  packContentsView,
  pctText,
  planText,
  playerChances,
  type ShopPack,
} from "./packChoiceMath";

const missing = (pack: ShopPack, perSlot: number): ShopPack => ({ ...pack, missingBySlot: pack.slots.map(() => perSlot) });
const slugs = (packs: ShopPack[]) => packs.map((p) => p.slug);

describe("pack numbers", () => {
  it("gives the measured cards per 10 gems", () => {
    const per10 = (p: ShopPack, key: "avg3" | "avg4" | "avg5") => (packNumbers(p)![key] / p.price) * 10;
    expect(per10(GOLD, "avg4")).toBeCloseTo(0.24, 3);
    expect(per10(SOLSTICE, "avg4")).toBeCloseTo(0.2, 3);
    expect(per10(SILVER_PACK, "avg4")).toBeCloseTo(0.195, 3);
    expect(per10(GOLD, "avg5")).toBeCloseTo(0.046, 3);
    expect(per10(SOLSTICE, "avg5")).toBeCloseTo(0.0417, 3);
    expect(per10(SILVER_PACK, "avg3")).toBeCloseTo(1.27, 2);
  });

  it("says nothing when the odds of a card are missing", () => {
    expect(packNumbers({ ...GOLD, slots: [] })).toBeNull();
    expect(packNumbers({ ...GOLD, slots: GOLD.slots.slice(0, 2) })).toBeNull();
  });
});

describe("best use of a balance", () => {
  const gems = [SOLSTICE, GOLD, SILVER_PACK, BRONZE_PACK];

  it("70 gems for lineups: 1 Gold + 2 Silver", () => {
    const plan = bestUse(gems, "COMMON_GEM", 70, "lineups", NOW)!;
    expect(planText(plan)).toBe("1 Gold + 2 Silver");
    expect(plan.spent).toBe(70);
    expect(plan.totals.avg4).toBeCloseTo(1.59, 2);
  });

  it("70 gems for collections: the pack with the most missing players per gem wins", () => {
    const packs = [missing(SOLSTICE, 0.05), missing(GOLD, 0.05), missing(SILVER_PACK, 0.03)];
    const plan = bestUse(packs, "COMMON_GEM", 70, "collections", NOW)!;
    expect(planText(plan)).toBe("7 Silver");
    expect(plan.totals.missing).toBeCloseTo(1 - 0.97 ** 28, 6);
    // Without player chances there is no answer, not a guess.
    expect(bestUse(gems, "COMMON_GEM", 70, "collections", NOW)).toBeNull();
  });

  it("never goes over a manager's limit", () => {
    const strong = { ...SOLSTICE, price: 20 };
    expect(planText(bestUse([strong, SILVER_PACK], "COMMON_GEM", 70, "lineups", NOW)!)).toBe("5 Silver + 1 December Solstice");
    expect(planText(bestUse([{ ...strong, buysLeft: 2 }, SILVER_PACK], "COMMON_GEM", 70, "lineups", NOW)!)).toBe("2 December Solstice + 3 Silver");
    expect(planText(bestUse([{ ...strong, buysLeft: 0 }, SILVER_PACK], "COMMON_GEM", 70, "lineups", NOW)!)).toBe("7 Silver");
  });

  it("matches trying every combination", () => {
    const packs = [{ ...SOLSTICE, buysLeft: 1 }, { ...GOLD, buysLeft: 2 }, SILVER_PACK];
    for (const budget of [5, 10, 60, 110, 170, 235]) {
      let top = 0;
      for (let s = 0; s <= 1; s += 1)
        for (let g = 0; g <= 2; g += 1) {
          const rest = budget - s * 60 - g * 50;
          if (rest >= 0) top = Math.max(top, s * 1.2 + g * 1.2 + Math.floor(rest / 10) * 0.195);
        }
      expect(bestUse(packs, "COMMON_GEM", budget, "lineups", NOW)?.totals.avg4 ?? 0).toBeCloseTo(top, 6);
    }
  });

  it("leaves out ended packs, packs of the other currency and packs you cannot pay", () => {
    expect(bestUse([{ ...GOLD, endDate: "2026-12-24T09:00:00Z" }], "COMMON_GEM", 70, "lineups", NOW)).toBeNull();
    expect(planText(bestUse(gems, "COMMON_ESSENCE", 6500, "lineups", NOW)!)).toBe("6 Bronze");
    expect(bestUse(gems, "COMMON_GEM", 9, "lineups", NOW)).toBeNull();
  });

  it("stays quick with a huge balance and an odd price", () => {
    const start = Date.now();
    expect(bestUse([GOLD, { ...SILVER_PACK, price: 7 }], "COMMON_GEM", 1_000_000, "lineups", NOW)).not.toBeNull();
    expect(Date.now() - start).toBeLessThan(1500);
  });
});

describe("what the pane says", () => {
  const data = shopData();
  const view = (pack: ShopPack, over = {}) => packPaneView(pack, shopData(over), NOW);

  it("names the whole plan on the best pick", () => {
    expect(bestPick(data, NOW)?.slug).toBe(GOLD.slug);
    const v = view(GOLD);
    expect(v.bestPick).toBe(true);
    expect(v.verdict).toBe("Best with the 70 gems you have now: 1 Gold + 2 Silver");
    expect(v.numbers.map((n) => n.value)).toEqual(["84%", "22%", "2.3"]);
  });

  it("says a special pack is nearly the same and what its extra price buys", () => {
    expect(closestRegularPack(SOLSTICE, data.packs)).toMatchObject({ pack: { title: "Gold" }, same: true });
    const v = view(SOLSTICE);
    expect(v.bestPick).toBe(false);
    expect(v.verdict).toBe("About the same cards as Gold, 10 gems more");
    expect(v.special).toBe("5% Christmas Games Solstice (+25% score) · 1% all Shiny · 0.5% all Holo");
    expect(v.specialNote).toBe("Pick this only if you want a shot at the Christmas Games Solstice card.");
    expect(v.together).toContain("1 Gold + 2 Silver");
  });

  it("does not call a clearly stronger special pack the same", () => {
    const strong = { ...SOLSTICE, slots: [SOLSTICE.slots[3], SOLSTICE.slots[3], SOLSTICE.slots[3], SOLSTICE.slots[3]] };
    expect(closestRegularPack(strong, data.packs)?.same).toBe(false);
    expect(view(strong).specialNote).toBeNull();
  });

  it("tells the side pack where it fits", () => {
    expect(view(SILVER_PACK).verdict).toBe("Take it with Gold, not instead of it");
    const packs = [missing(GOLD, 0.05), missing(SILVER_PACK, 0.03)];
    const v = view(packs[1], { packs, missingCount: 26 });
    expect(v.verdict).toBe("Good for missing players, weaker for stars");
    expect(v.collections).toBe("11% for at least one of your 26 missing players.");
  });

  it("without a key it keeps the price and the special versions and asks to sign in", () => {
    const bare = data.packs.map((p) => ({ ...p, slots: [], oddsAt: null }));
    expect(bestPick(shopData({ packs: bare }), NOW)).toBeNull();
    const v = view(bare[0], { packs: bare, signedIn: false });
    expect(v.verdict).toBe("Sign in to see the odds of this pack");
    expect(v.special).toContain("5% Christmas");
    expect(v.numbers).toEqual([]);
    expect(v.slots).toEqual([]);
    expect(view(bare[1], { packs: bare }).verdict).toContain("did not send the odds");
  });

  it("shows the date of saved odds", () => {
    expect(view({ ...GOLD, oddsAt: Date.parse("2026-12-20T10:00:00Z") }).oddsNote).toBe("Odds loaded on 20 Dec.");
    expect(view({ ...GOLD, oddsAt: NOW }).oddsNote).toBeNull();
  });

  it("judges an Essence pack by Essence only", () => {
    const v = view(BRONZE_PACK);
    expect(v.verdict).toBe("Good for missing players and spares to scrap, not for stars");
    // One pack: 1 - 0.92 * 0.796 = 26.8% for 3 stars, 2% for 4. Six packs: 1 - 0.7323^6 and 1 - 0.98^6.
    expect(v.numbers.map((x) => x.value)).toEqual(["2%", "27%", "0.3"]);
    expect(v.together).toBe("You can open 6: 85% for a 3 star or better, 11% for a 4 star or better over all of them.");
    expect(v.bronzePlus).toBe("4 more packs from the NBA Packs row unlock Bronze+.");
    expect(v.slots).toHaveLength(4);
    expect(v.slotsOpen).toBe(true);
    expect(JSON.stringify(v)).not.toMatch(/gem/i);
    const live = shopPack({ ...BRONZE_PACK, slug: "live", title: "Live Today Bronze", category: "LIVE_TODAY", cardsCount: 3, slots: BRONZE_PACK.slots.slice(1) });
    expect(view(live).slots).toHaveLength(3);
    expect(view(live).verdict).toContain("today's games");
  });

  it("handles a used limit, too few gems and unread gems", () => {
    expect(view({ ...SOLSTICE, buysLeft: 0 }).verdict).toBe("You already bought this one");
    expect(view(GOLD, { gems: 5 }).verdict).toBe("Best if you save up: you need 45 gems more");
    expect(view(GOLD, { gems: null }).verdict).toContain("not read yet");
  });
});

describe("saving up for a better pack", () => {
  const day = 24 * 3600_000;
  const at = (ms: number) => new Date(NOW + ms).toISOString();
  const shop = (over = {}) => shopData({ gems: 10, ...over });

  it("names Gold while only Silver is affordable, and stops once Gold is", () => {
    expect(bestPick(shop(), NOW)?.title).toBe("Silver");
    expect(savingTarget(shop(), NOW)).toMatchObject({ pack: { title: "Gold" }, need: 40 });
    expect(savingText(shop(), NOW)).toBe("Gold (50 gems) gives 23% more 4★ cards per gem. 40 gems to go.");
    expect(savingTarget(shop({ gems: 50 }), NOW)).toBeNull();
    expect(savingTarget(shop({ gems: null }), NOW)).toBeNull();
  });

  it("works without any affordable pack", () => {
    expect(savingText(shop({ gems: 5 }), NOW)).toBe("Gold (50 gems) gives the most 4★ cards per gem. 45 gems to go.");
  });

  it("never waits for a pack that is no better, sold out, without odds or gone within a day", () => {
    const strong = { ...GOLD, slug: "strong", title: "Strong", price: 40 };
    const target = (over: Partial<ShopPack>) => savingTarget(shop({ packs: [SILVER_PACK, { ...strong, ...over }] }), NOW)?.pack.title;
    expect(target({})).toBe("Strong");
    expect(target({ price: 62 })).toBeUndefined();
    expect(target({ buysLeft: 0 })).toBeUndefined();
    expect(target({ slots: [] })).toBeUndefined();
    expect(target({ endDate: at(day / 2) })).toBeUndefined();
    expect(target({ endDate: at(3 * day) })).toBe("Strong");
  });

  it("does not ask to save up in the last week of the Set", () => {
    expect(savingTarget(shop({ setEndMs: NOW + 8 * day }), NOW)?.pack.title).toBe("Gold");
    expect(savingTarget(shop({ setEndMs: NOW + 6 * day }), NOW)).toBeNull();
  });

  it("does not count an announced pack as buyable, but can name it to save for", () => {
    const soon = { ...GOLD, slug: "soon", title: "Next Offer", price: 40, special: true, startsAt: at(2 * day) };
    const packs = [soon, GOLD, SILVER_PACK];
    expect(bestPick(shop({ gems: 40, packs: [soon, SILVER_PACK] }), NOW)?.title).toBe("Silver");
    expect(savingText(shop({ packs }), NOW)).toContain("Next Offer (40 gems, opens in 2d)");
    expect(packPaneView(soon, shop({ packs, gems: 100 }), NOW).verdict).toBe("Not for sale yet, opens in 2d");
    expect(bestPick(shop({ gems: 40, packs: [{ ...soon, startsAt: at(-day) }, SILVER_PACK] }), NOW)?.title).toBe("Next Offer");
  });

  it("says when a pack ends that is out of reach", () => {
    const ending = { ...SOLSTICE, price: 80, boosted: [], endDate: at(12 * 3600_000) };
    expect(packPaneView(ending, shop({ packs: [ending, SILVER_PACK] }), NOW).verdict).toBe("You need 70 gems more and it ends in 12h");
  });
});

describe("a pack you already have", () => {
  const owned = (over = {}) => packContentsView({ pack: { ...missing(BRONZE_PACK, 0.05), title: "Daily Pack" }, missingCount: 26, signedIn: true, ...over }, NOW);

  it("says what can be inside and gives no buying advice", () => {
    const v = owned();
    // No card above 3 stars in 73% of the packs; at least one 2 star card is certain (cards 3 and 4).
    expect(v.verdict).toBe("Your best card is usually a 2★");
    expect(v.numbers.map((n) => n.value)).toEqual(["2%", "27%", "0.3"]);
    expect(v.collections).toBe("19% for at least one of your 26 missing players.");
    expect(v.slots).toHaveLength(4);
    expect(JSON.stringify(v)).not.toMatch(/gems|essence|worth|best pick|buy/i);
  });

  it("shows the 5 star chance for strong packs and stays honest without odds", () => {
    expect(owned({ pack: GOLD }).numbers[1]).toEqual({ value: "22%", label: "a 5★ card" });
    expect(owned({ pack: GOLD }).verdict).toBe("Your best card is usually a 4★");
    const bare = owned({ pack: { ...GOLD, slots: [] }, signedIn: false });
    expect(bare).toMatchObject({ verdict: "Sign in to see the odds of this pack", numbers: [], slots: [] });
  });
});

describe("matching a buy button to a pack", () => {
  const packs = shopData().packs;

  it("needs title and price", () => {
    expect(matchShopPack(packs, " gold ", 50)?.slug).toBe(GOLD.slug);
    expect(matchShopPack(packs, "Gold", 60)).toBeNull();
    expect(matchShopPack([{ ...GOLD, pageTitle: "Or" }], "Or", 50)?.slug).toBe(GOLD.slug);
  });

  it("gives nothing when two packs look the same", () => {
    expect(matchShopPack([...packs, { ...SOLSTICE, slug: "other" }], "December Solstice", 60)).toBeNull();
  });

  it("reads only a bare number as a price", () => {
    expect(["60", " 1000 ", "1,000", "1 000"].map(gemPriceFromText)).toEqual([60, 1000, 1000, 1000]);
    expect(["Buy for €24.95", "€4.99", "4.99", "Get for 60 (1 left)", "", "0", "1/10"].map(gemPriceFromText)).toEqual(Array(7).fill(null));
  });
});

describe("chance of a missing player", () => {
  const tier = (gameplayTier: string, bp: number, players: Array<[string, number]>) => ({
    gameplayTier,
    probabilityBasisPoint: bp,
    playerOdds: players.map(([slug, p]) => ({ player: { slug }, probabilityBasisPoint: p })),
  });

  it("adds a player's versions and tiers in one card, then combines the cards", () => {
    const one = playerChances([tier("ROSTER", 6000, [["a", 1500], ["a", 1500], ["b", 3000]]), tier("KEY", 4000, [["c", 4000]])]);
    expect(one.a).toBeCloseTo(0.3);
    expect(one.b).toBeCloseTo(0.3);
    expect(one.c).toBeCloseTo(0.4);
    const bySlot = missingChances([one, one], new Set(["a", "zz"]));
    expect(bySlot[0]).toBeCloseTo(0.3);
    const pack = { ...GOLD, cardsCount: 2, slots: GOLD.slots.slice(0, 2), missingBySlot: bySlot };
    expect(packNumbers(pack)?.missing).toBeCloseTo(1 - 0.7 ** 2);
  });

  it("gives the same answer when Sorare counts players inside their tier", () => {
    expect(playerChances([tier("ROSTER", 6000, [["a", 5000], ["b", 5000]])]).a).toBeCloseTo(0.3);
  });
});

it("never rounds an uncertain chance to 0% or 100%", () => {
  expect([0, 0.0004, 0.004, 0.0204, 0.755, 0.9999, 1].map(pctText)).toEqual(["0%", "under 0.1%", "0.4%", "2%", "76%", "over 99%", "100%"]);
  expect(slugs(shopData().packs)).toHaveLength(4);
});
