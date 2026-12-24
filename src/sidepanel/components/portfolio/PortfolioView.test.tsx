import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  buildPortfolioDots,
  upsertPortfolioSnapshot,
  type PriceBaselines,
} from "../../../calculators/portfolioMath";
import type {
  CardOwnershipRecord,
  GalleryCard,
  PortfolioPnlResult,
  PortfolioSnapshot,
  Rarity,
} from "../../../shared/types";
import { PortfolioView, type PortfolioViewProps } from "./PortfolioView";

const DAY = 24 * 3600_000;
const NOW = Date.UTC(2026, 11, 24, 12);
const NAMES = ["Nikola Jokic", "Jamal Murray", "Evan Mobley", "Derrick White", "Tyrese Maxey", "Josh Hart"];

/** Six cards; prices wander a little every day, Josh Hart joins on day 30. */
function cardsOnDay(day: number, atMs: number): GalleryCard[] {
  return NAMES.slice(0, day >= 30 ? 6 : 5).map((playerName, i) => ({
    slug: `card-${i}`,
    rarity: (i < 4 ? "limited" : "rare") as Rarity,
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 1,
    powerMultiplier: 1,
    teamName: "Denver Nuggets",
    teamSlug: "denver-nuggets",
    playerSlug: `player-${i}`,
    playerName,
    positions: ["basketball_center"],
    l10: 30,
    l5: 30,
    sorareClassicProjected: null,
    sorareDailyProjected: null,
    starCost: 3,
    sealed: i === 1,
    lowestAskCents: Math.round((i + 1) * 800 + Math.sin(day / 6 + i) * 120 + day * 4),
    lowestAskCurrency: "EUR",
    floorCheckedAtMs: atMs,
    floorSeenAtMs: atMs,
  }));
}

function history(days: number): { snapshots: PortfolioSnapshot[]; cards: GalleryCard[] } {
  let snapshots: PortfolioSnapshot[] = [];
  let baselines: PriceBaselines = {};
  let cards: GalleryCard[] = [];
  for (let day = 0; day < days; day += 1) {
    const nowMs = NOW - (days - 1 - day) * DAY;
    cards = cardsOnDay(day, nowMs);
    const res = buildPortfolioDots({ cards, username: "me", currency: "EUR", eurToUsd: 1.08, nowMs, baselines });
    baselines = res.baselines;
    snapshots = res.dots.reduce((list, d) => upsertPortfolioSnapshot(list, d), snapshots);
  }
  return { snapshots, cards };
}

const record = (i: number, extra: Partial<CardOwnershipRecord>): CardOwnershipRecord => ({
  cardSlug: `card-${i}`,
  playerSlug: `player-${i}`,
  playerName: NAMES[i],
  teamSlug: null,
  rarity: i < 4 ? "limited" : "rare",
  seasonYear: 2026,
  acquiredAtMs: NOW - 60 * DAY,
  acquiredPriceCents: null,
  acquisitionType: "unknown",
  currentFloorCents: null,
  currency: "EUR",
  historyCheckedAtMs: NOW,
  ...extra,
});

const PNL: PortfolioPnlResult = {
  username: "me",
  rarity: "all",
  currency: "EUR",
  records: [
    record(0, { acquiredPriceCents: 500, acquisitionType: "auction" }),
    record(1, { acquiredPriceCents: 9000, acquisitionType: "instant_buy" }),
    record(2, { acquisitionType: "craft" }),
    record(3, { acquisitionType: "trade" }),
    record(4, { acquiredPriceCents: 3000, acquisitionType: "auction" }),
    record(5, { acquiredPriceCents: 4000, acquisitionType: "instant_buy" }),
  ],
  scannedCards: 6,
  deals: [
    {
      id: "d1",
      kind: "sale",
      cardSlug: "x",
      playerName: "Jalen Brunson",
      rarity: "limited",
      cardCount: 1,
      priceCents: 3200,
      currency: "EUR",
      occurredAtMs: NOW - 5 * DAY,
    },
  ],
  tradesTruncated: true,
  cashFlow: null,
  lastSyncedAtMs: NOW,
  fetchedAtMs: NOW,
};

function render(props: Partial<PortfolioViewProps>): string {
  return renderToStaticMarkup(
    <PortfolioView
      cards={[]}
      currency="EUR"
      eurToUsd={1.08}
      snapshots={[]}
      pnl={null}
      nowMs={NOW}
      syncing={false}
      syncMessage={null}
      error={null}
      onSync={() => undefined}
      onExport={() => undefined}
      player={null}
      onPlayer={() => undefined}
      {...props}
    />,
  );
}
const text = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

describe("PortfolioView", () => {
  it("empty: one button, no chart and no invented line", () => {
    const cards = cardsOnDay(0, NOW).map((c) => ({
      ...c,
      lowestAskCents: null,
      floorCheckedAtMs: undefined,
      floorSeenAtMs: undefined,
    }));
    const html = render({ cards });
    expect(text(html)).toContain("What are your cards worth?");
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).not.toContain("<polyline");
  });

  it("one saved dot: total and an honest note, no chart yet", () => {
    const { snapshots, cards } = history(1);
    const html = render({ cards, snapshots });
    expect(text(html)).toContain("The line starts after your next price check.");
    expect(text(html)).toContain("5 of 5 cards priced");
    expect(html).not.toContain("<polyline");
  });

  it("60 days: total, price change apart from the new card, solid line and profit", () => {
    const { snapshots, cards } = history(60);
    const html = render({ cards, snapshots, pnl: PNL });
    const t = text(html);
    const total = cards.reduce((sum, c) => sum + (c.lowestAskCents ?? 0), 0);
    expect(t).toContain(`€${(total / 100).toFixed(2)}`);
    expect(t).toContain("6 of 6 cards priced, just now");
    expect(t).toMatch(/[+-]€\d+\.\d\d \([+-]?\d+(\.\d)?%\) from prices since 24 Nov/);
    expect(html.match(/<polyline/g)).toHaveLength(1);
    expect(t).not.toContain("Dashed line");
    expect(t).toContain("Profit on cards you bought");
    expect(t).toContain("Free cards (rewards and crafted) 1 card");
    expect(t).toContain("Price paid unknown 1 card");
    expect(t).toContain("Up the most Tyrese Maxey");
    expect(t).toContain("Down the most Jamal Murray");
    expect(t).toContain("Only your newest deals are counted here (1 read).");
    expect(html).toMatch(/aria-pressed="true"[^>]*>30D</);
    expect(html).toMatch(/aria-label="Portfolio value from €/);
  });

  it("dots saved before price moves were tracked show a grey change without a percent", () => {
    const { snapshots, cards } = history(20);
    const old = snapshots.map(({ priceChangeCents: _c, username: _u, ...s }) => s);
    const html = render({ cards, snapshots: old });
    expect(text(html)).toMatch(/Value [+-]€\d+\.\d\d since 5 Dec/);
    expect(html).not.toMatch(/text-(emerald|rose)-300/);
  });

  it("nothing priced now: shows the last saved value with its date", () => {
    const { snapshots, cards } = history(10);
    const html = render({
      cards: cards.map((c) => ({ ...c, lowestAskCents: null })),
      snapshots,
      nowMs: NOW + 45 * DAY,
    });
    expect(text(html)).toContain("Last saved 24 Dec 2026. Sync to see today's value.");
  });
});
