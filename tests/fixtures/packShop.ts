import type { PackTierOdds, SetShopStatus } from "../../src/shared/types";
import type { SetShopData, ShopPack } from "../../src/calculators/packChoiceMath";

/** Test data only: odds read from Sorare's shop on 2026-12-24. The extension itself always loads the live odds. */
const TIERS = ["GOAT", "STAR_PLUS", "STAR", "IMPACT_PLUS", "IMPACT", "ROSTER_PLUS", "ROSTER", "DNP_PLUS"];
const slot = (...pct: number[]): PackTierOdds[] => [
  ...pct.map((p, i) => ({ tier: TIERS[i], basisPoints: Math.round(p * 100) })),
  { tier: "DNP", basisPoints: Math.round((100 - pct.reduce((a, b) => a + b, 0)) * 100) },
];
const FIRST = slot(1.5, 1.5, 7, 7, 14, 24, 45);
const THIRD = slot(6, 3, 19, 17, 25, 15, 15);
const SILVER = slot(0, 0, 0.5, 1, 7.5, 18, 45, 10);
const BRONZE = slot(0, 0, 0, 0, 0, 4.5, 25.5, 10.5);

export const shopPack = (over: Partial<ShopPack> & Pick<ShopPack, "slug" | "title" | "price">): ShopPack => ({
  currency: "COMMON_GEM",
  category: null,
  endDate: null,
  cardsCount: 4,
  slots: [],
  pageTitle: null,
  buysLeft: null,
  boosted: [],
  oddsAt: null,
  missingBySlot: null,
  ...over,
});

export const GOLD = shopPack({ slug: "divination-nba-gold-pack", title: "Gold", price: 50, slots: [FIRST, FIRST, THIRD, slot(14, 8, 50, 13, 15)] });
export const SILVER_PACK = shopPack({ slug: "divination-nba-silver-pack", title: "Silver", price: 10, slots: [SILVER, SILVER, SILVER, slot(3.5, 1.5, 13, 24, 58)] });
export const SOLSTICE = shopPack({
  slug: "divination-special-offers-f6153d24-december-solstice-b6399b4f",
  title: "December Solstice",
  price: 60,
  special: true,
  buysLeft: 1,
  endDate: "2026-12-25T07:00:00Z",
  boosted: [
    { title: "Slot 5 Christmas Games Solstice (25% Bonus)", pct: 5 },
    { title: "Full Shiny", pct: 1 },
    { title: "Full Holo", pct: 0.5 },
  ],
  slots: [FIRST, FIRST, THIRD, slot(16, 6.4, 49.6, 13, 15)],
});
/** Cards 2 and 3 were not recorded; card 1 stands in for them. */
export const BRONZE_PACK = shopPack({
  slug: "divination-nba-bronze-pack",
  title: "Bronze",
  price: 1000,
  currency: "COMMON_ESSENCE",
  slots: [BRONZE, BRONZE, BRONZE, slot(0.1, 0.4, 1.5, 2.76, 15.64, 11.94, 67.66)],
});

export const NOW = Date.parse("2026-12-24T10:00:00Z");
const status: SetShopStatus = { dailyPackClaimed: true, bronzePlusProgress: 6, bronzePlusTarget: 10, scannedAt: NOW };
export const shopData = (over: Partial<SetShopData> = {}): SetShopData => ({
  packs: [SOLSTICE, GOLD, SILVER_PACK, BRONZE_PACK].map((p) => ({ ...p, oddsAt: NOW })),
  gems: 70,
  essence: 6000,
  missingCount: null,
  signedIn: true,
  shopStatus: status,
  fetchedAt: NOW,
  ...over,
});
