import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import { describe, expect, it } from "vitest";
import { evaluateLiveCraftBoard } from "../../calculators/liveCraftMath";
import type { CraftPoolPlayer, CraftPoolResult, LiveCraftCard, LiveCraftOverlayPayload, LiveCraftSnapshot } from "../../shared/types";
import { CraftTab } from "./CraftTab";

const player = (playerSlug: string, playerName: string, gameplayTier: string, floorCents: number | null): CraftPoolPlayer => ({
  playerSlug,
  playerName,
  age: 25,
  positions: ["basketball_center"],
  teamName: "San Antonio Spurs",
  teamSlug: "san-antonio-spurs",
  conference: "WEST",
  division: "SOUTHWEST",
  gameplayTier,
  averageL10: 30,
  qualityTier: gameplayTier === "GOAT" ? "TIER_0" : "TIER_5",
  availableSupply: 100,
  floorCents,
  floorCardSlug: null,
  marketUrl: "https://sorare.com/nba/market",
});
const PRICED = [player("wemby", "Victor Wembanyama", "GOAT", 18500), player("maliq", "Maliq Brown", "DNP", 20)];
const UNPRICED = PRICED.map((p) => ({ ...p, floorCents: null }));

const poolOf = (players: CraftPoolPlayer[]): CraftPoolResult => ({
  rarity: "limited",
  currency: "USD",
  computedAt: "2026-12-23T18:45:00Z",
  players,
  pricedSlugs: players.filter((p) => p.floorCents !== null).map((p) => p.playerSlug),
  fetchedAt: 0,
  fromCache: false,
});

const shown = (index: number, p: CraftPoolPlayer, picked: boolean): LiveCraftCard => ({
  index,
  id: `c${index}`,
  picked,
  fiftyFiftySelected: null,
  division: null,
  divisionLabel: null,
  position: null,
  countryCode: null,
  countryName: null,
  quality: null,
  gameplayTier: null,
  revealedCard: {
    slug: `${p.playerSlug}-1`,
    playerSlug: p.playerSlug,
    playerName: p.playerName,
    teamSlug: p.teamSlug,
    teamName: p.teamName,
    positions: p.positions,
    seasonYear: 2026,
    serialNumber: 1,
    supply: 1000,
    averageScore: p.averageL10,
  },
});
const hidden = (index: number): LiveCraftCard => ({ ...shown(index, PRICED[0], false), revealedCard: null });

const snapshotOf = (cards: LiveCraftCard[] | null, extra: Partial<LiveCraftSnapshot> = {}): LiveCraftSnapshot => ({
  rarity: "limited",
  pageUrl: "https://sorare.com/nba/essence/limited",
  userSlug: null,
  essenceBalance: 2311,
  activePull: cards && {
    id: "pull",
    rarity: "limited",
    drawType: "full_key",
    drawName: "Full Key",
    drawDescription: null,
    expiresAt: null,
    refundAmountInShards: 200,
    bestQuality: null,
    bestGameplayTier: null,
    reshuffled: false,
    revealCosts: {},
    cards,
  },
  clueBalances: [],
  promoEvent: null,
  scannedAt: 0,
  ...extra,
});

function render(players: CraftPoolPlayer[] | null, snapshot: LiveCraftSnapshot | null, props: Partial<ComponentProps<typeof CraftTab>> = {}): string {
  const liveCraft: LiveCraftOverlayPayload | null = snapshot && {
    snapshot,
    analysis: evaluateLiveCraftBoard(players ?? PRICED, snapshot),
    currency: "USD",
    poolStatus: "ready",
    poolCount: 2,
    pricedCount: 0,
    updatedAt: 0,
  };
  return renderToStaticMarkup(
    <CraftTab
      craftPool={players && poolOf(players)}
      rarity="limited"
      currency="USD"
      isLoading={false}
      isPricing={false}
      collectionNeedSlugs={new Set()}
      liveCraft={liveCraft}
      onSyncLiveCraft={() => {}}
      onLoadPool={() => {}}
      onPriceTopCandidates={() => {}}
      {...props}
    />,
  );
}

describe("CraftTab", () => {
  it("before a craft: one card with crafts, chances, worth, needed cards and the event", () => {
    const html = render(PRICED, snapshotOf(null, { promoEvent: { slug: "wntr-shuffle-nba", name: "WNTR SHUFFLE", endDate: new Date(Date.now() + 4.5 * 86_400_000).toISOString() } }), {
      collectionNeedSlugs: new Set(["maliq"]),
    });
    expect(html).toContain("You can afford 2 crafts (2,311 Essence)");
    expect(html).toContain("4★ or better:");
    expect(html).toContain("One craft is worth");
    expect(html).toContain("2 of 2 players have a price");
    expect(html).toContain("1 player, ");
    expect(html).toMatch(/WNTR SHUFFLE: 4d \d+h left/);
  });

  it("names no worth and asks for prices while there are none", () => {
    const html = render(UNPRICED, snapshotOf(null));
    expect(html).toContain("not known yet");
    expect(html).toContain("Get prices");
    expect(html).not.toContain("about $");
  });

  it("does not show unknown Essence as 0 crafts", () => {
    const html = render(PRICED, null);
    expect(html).toContain("Essence not read yet");
    expect(html).not.toContain("0 crafts");
    expect(render(PRICED, null, { essenceBalance: 1000 })).toContain("You can afford 1 craft (1,000 Essence)");
  });

  it("during a draw: one step, and the pool uses the odds of this draw", () => {
    const html = render(PRICED, snapshotOf(Array.from({ length: 10 }, (_, i) => hidden(i))));
    expect(html).toContain("All cards are equal. Pick any.");
    expect(html).toContain("Chance per card in this Full Key draw.");
    expect(html).not.toContain("One craft is worth");
    // The old extras are gone.
    for (const old of ["Ruled out", "Team Odds", "Expected Value", "T0", "SHUFFLE (+"]) expect(html).not.toContain(old);
  });

  it("shows the time left to pick, and the card to take in the last minute", () => {
    const at = (seconds: number | null) => {
      const snap = snapshotOf(Array.from({ length: 10 }, (_, i) => hidden(i)));
      snap.activePull!.expiresAt = seconds === null ? null : new Date(Date.now() + seconds * 1000).toISOString();
      return render(PRICED, snap);
    };
    expect(at(492)).toMatch(/8:1[12] left to pick/);
    expect(at(40)).toContain("Pick now: any card");
    expect(at(null)).toContain("You have 10 minutes to pick");
  });

  it("shows how many cards are left, and no clues of other sports", () => {
    const clue = (key: string, amount: number) => ({ key, label: key, currencyKey: null, rarity: "limited" as const, amount, cap: null, clueCost: null, essenceCost: null });
    const html = render(PRICED, snapshotOf(null, { extraClues: [clue("Country", 0), clue("Competition", 3), clue("Season", 0), clue("Jersey", 2)] }));
    expect(html).toContain("100 left");
    expect(html).toContain("Jersey");
    for (const gone of ["Country", "Competition", "Season"]) expect(html).not.toContain(gone);
    expect(html).toContain("Reveal Highest rank");
  });

  it("after the pick: real prices of the shown cards and one verdict", () => {
    const cards = [shown(0, PRICED[1], true), shown(1, PRICED[0], false)];
    const priced = render(PRICED, snapshotOf(cards));
    expect(priced).toContain("$185.00");
    expect(priced).toContain("Your card");
    const unpriced = render(UNPRICED, snapshotOf(cards));
    expect(unpriced).toContain("Check the prices first");
    expect(unpriced).toContain("Get prices of these 2 cards");
    expect(unpriced).toContain("no price");
  });

  it("works from the page alone, before the pool is loaded here", () => {
    const html = render(null, snapshotOf([shown(0, PRICED[0], true), shown(1, PRICED[1], false)]));
    expect(html).toContain("Keep Victor Wembanyama");
    expect(html).toContain("Load Live Limited Pool");
  });

  it("says when a rarity cannot be crafted", () => {
    const html = render([], null, { rarity: "unique" });
    expect(html).toContain("Sorare has no Unique crafting right now.");
    expect(html).not.toContain("Load Live");
  });

  it("lists your last crafts of this rarity only", () => {
    const entry = { seenAt: 0, drawType: "standard" as const, gameplayTier: "STAR" as const };
    const html = render(PRICED, snapshotOf(null, { recentCrafts: [{ ...entry, id: "a", rarity: "limited", playerName: "Jamal Murray" }, { ...entry, id: "b", rarity: "rare", playerName: "Other Rarity" }] }));
    expect(html).toContain("1, average 4.0★");
    expect(html).toContain("Jamal Murray");
    expect(html).not.toContain("Other Rarity");
  });
});
