import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CardTag, GalleryCard, GalleryResult } from "../../shared/types";
import { GalleryTab } from "./GalleryTab";

const card = (slug: string, extra: Partial<GalleryCard> = {}): GalleryCard => ({
  slug,
  playerSlug: `player-${slug}`,
  playerName: `Player ${slug}`,
  teamSlug: "boston-celtics",
  teamName: "Boston Celtics",
  rarity: "limited",
  seasonYear: 2026,
  grade: 0,
  l10: 25,
  l5: 25,
  sorareClassicProjected: 25,
  sorareDailyProjected: null,
  starCost: 2.5,
  powerMultiplier: 1,
  inSeasonEligible: true,
  sealed: false,
  openedLineupIds: [],
  lowestAskCents: null,
  cardEditionName: null,
  positions: ["basketball_guard"],
  ...extra,
});
const render = (
  cards: GalleryCard[],
  { pool = "pro", cardTags = {}, common = [] }: { pool?: "pro" | "common"; cardTags?: Record<string, CardTag>; common?: GalleryCard[] } = {},
) =>
  renderToStaticMarkup(
    React.createElement(GalleryTab, {
      gallery: { username: "someone", cards, commonCards: common, fetchedAt: 1 } as unknown as GalleryResult,
      pool,
      rarity: "limited",
      currency: "EUR",
      hasUsername: true,
      isLoading: false,
      isPricingGallery: false,
      onRefreshGallery: () => {},
      onPriceGallery: () => {},
      cardTags,
    }),
  );

describe("GalleryTab", () => {
  it("shows value first, then cards, then duplicates and the Vault", () => {
    const html = render([card("a")]);
    const at = ["portfolio", "cards", "duplicates", "vault"].map((id) => html.indexOf(`id="sec-g-${id}"`));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
    expect(html).toContain(">Portfolio</button>");
    expect(html).not.toContain("Floor Value");
  });

  it("does not count sealed or lineup cards as free to sell", () => {
    const html = render([card("a"), card("b", { sealed: true }), card("c", { openedLineupIds: ["x"] })]);
    expect(html).toContain("1 free to sell");
    expect(html).toMatch(/1 in lineups, 1 sealed/);
  });

  it("counts tags of the chosen rarity only", () => {
    const html = render([card("a"), card("r", { rarity: "rare" })], { cardTags: { a: "keep", r: "keep", gone: "keep" } });
    expect(html).toContain("Tag: Keep (1)");
  });

  it("leaves hidden sealed cards out of the filter counts", () => {
    const html = render([card("a"), card("s", { sealed: true, l5: 40 })], { cardTags: { a: "keep", s: "keep" } });
    expect(html).toContain("Tag: Keep (1)");
    expect(html).toContain("In form (0)");
  });

  it("explains an empty list and offers the way out", () => {
    expect(render([])).toContain("You have no Limited cards yet.");
    const sealed = render([card("a", { sealed: true })]);
    expect(sealed).toContain("Show sealed cards");
    expect(sealed).not.toContain("Clear filters");
  });

  it("leaves selling out of the Set gallery", () => {
    const html = render([], { pool: "common", common: [card("s", { rarity: "common" })] });
    expect(html).not.toMatch(/free to sell|Best to sell first|Highest price|Load prices/);
    expect(html).toContain("Player s");
  });

  it("puts the scrap helper first in Set and builds a long list in steps", () => {
    const common = Array.from({ length: 200 }, (_, i) => card(`s${i}`, { rarity: "common" }));
    const html = render([], { pool: "common", common });
    expect(html.indexOf('id="sec-g-duplicates"')).toBeLessThan(html.indexOf('id="sec-g-cards"'));
    expect(html.match(/title="Open this card on sorare.com"/g)).toHaveLength(60);
    expect(html).toContain("Show 60 more (60 of 200)");
  });
});
