import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NOW, shopData } from "../../../tests/fixtures/packShop";
import { applyStorageChange, type SetShopData } from "../../calculators/packChoiceMath";
import type { SetCollectionsData, SetTeam } from "../../calculators/setCollectionsMath";
import { PackChoiceCard } from "./PackChoiceCard";
import { SetCollectionsView } from "./SetCollectionsSection";
import { SetEndView } from "./SetEndCard";

// The odds in the test data are from that day; later they would count as old.
beforeAll(() => void vi.useFakeTimers({ now: NOW }));
afterAll(() => void vi.useRealTimers());

const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/&#x27;/g, "'").replace(/\|+/g, "|");
/** Special offers only show while they run, so the test pack must not end. */
const live = (over: Partial<SetShopData> = {}): SetShopData => {
  const d = shopData(over);
  return { ...d, packs: d.packs.map((p) => ({ ...p, endDate: null })) };
};
const pack = (shop: SetShopData, goal?: "collections") => text(renderToStaticMarkup(<PackChoiceCard shop={shop} firstGoal={goal} />));

const team = (name: string, owned: number, missing: string[] | null): SetTeam => ({
  slug: name,
  name,
  ownedPlayers: owned,
  totalPlayers: 16,
  ownedVersions: owned + 3,
  totalVersions: 50,
  missing: missing?.map((n) => ({ slug: n, name: n })) ?? null,
});
const data = (teams: SetTeam[]): SetCollectionsData => ({ setName: "Divination", setEndsAt: null, teams, fetchedAt: NOW });
const view = (d: SetCollectionsData | null, over: { shop?: SetShopData; loading?: boolean; error?: string } = {}) =>
  text(
    renderToStaticMarkup(
      <SetCollectionsView data={d} shop={over.shop ?? null} loading={over.loading ?? false} error={over.error ?? null} onRefresh={() => {}} onLoadAll={() => {}} />,
    ),
  );

describe("Which pack to open", () => {
  it("gives one answer for the gems and one for the Essence", () => {
    const t = pack(live());
    expect(t).toContain("With your 70 gems|1 Gold + 2 Silver|");
    expect(t).toContain("With your 6,000 Essence|6 Bronze|");
    expect(t).toContain("4 more packs from the NBA Packs row unlock Bronze+.");
    expect(t).toContain("About the same cards as Gold, 10 gems more.");
    expect(t).toContain("1 left for you");
    expect(t).not.toContain("free Daily Pack");
  });

  it("puts an unopened Daily Pack first", () => {
    const d = live();
    expect(pack({ ...d, shopStatus: { ...d.shopStatus!, dailyPackClaimed: false } })).toContain("First: open your free Daily Pack");
  });

  it("is honest without odds, without balances and with too few gems", () => {
    const d = live({ signedIn: false });
    const bare = { ...d, packs: d.packs.map((p) => ({ ...p, slots: [] })) };
    expect(pack(bare)).toContain("Sign in with Sorare to compare the odds");
    expect(pack(bare)).toContain("5% Christmas Games Solstice");
    expect(pack(live({ gems: null }))).toContain("Not read yet");
    expect(pack(live({ gems: 5 }))).toContain("5 gems more for the cheapest pack");
    expect(pack(live({ missingCount: 26 }), "collections")).toContain("Your missing players are not loaded yet");
  });

  it("follows a balance that changes while the panel is open", () => {
    const next = applyStorageChange(live(), { jamassist_settings_v2: { newValue: { commonEssence: 900, walletBalance: { gemsAmount: 10 } } } });
    expect(next).toMatchObject({ gems: 10, essence: 900 });
    expect(pack(next)).toContain("With your 10 gems|1 Silver|");
    expect(pack(next)).toContain("If you save up: ");
    expect(pack(next)).toContain("40 gems to go.");
    expect(pack(live())).not.toContain("If you save up");
    expect(applyStorageChange(next, { other: { newValue: 1 } })).toMatchObject({ gems: 10, essence: 900 });
  });
});

describe("old odds", () => {
  it("are shown with their date", () => {
    expect(pack(live())).not.toContain("Odds loaded on");
    const d = live();
    const old = { ...d, packs: d.packs.map((p) => ({ ...p, oddsAt: Date.parse("2026-12-01T10:00:00Z") })) };
    expect(pack(old)).toContain("Odds loaded on 1 Dec.");
  });
});

describe("Set collections tab", () => {
  const teams = [team("Bulls", 16, []), team("Suns", 15, ["Royce O'Neale"]), team("Jazz", 11, null)];

  it("shows the headline, the nearest team first and folds the rest", () => {
    const t = view(data(teams), { shop: live({ missingCount: 6 }) });
    expect(t).toContain("42 of 48 players, 1 of 3 teams complete");
    expect(t).toContain("1 player left: Royce O'Neale");
    expect(t.indexOf("Suns")).toBeLessThan(t.indexOf("Jazz"));
    expect(t).toContain("5 players left|");
    expect(t).toContain("1 complete team|Bulls");
    expect(t).toContain("51 of 150 versions");
  });

  it("reads well with no, some and all teams complete", () => {
    const league = (complete: number) =>
      data(Array.from({ length: 30 }, (_, i) => (i < complete ? team(`Full ${i}`, 16, []) : team(`Open ${i}`, 15, ["A Player"]))));
    const shop = live({ missingCount: 22 });
    const none = view(league(0), { shop });
    expect(none).toContain("0 of 30 teams complete");
    expect(none).not.toMatch(/complete teams?\|/);
    expect(none).toContain("24 more teams");
    const some = view(league(8), { shop });
    expect(some).toContain("8 of 30 teams complete");
    expect(some).toContain("8 complete teams|");
    const all = view(league(30), { shop: live({ missingCount: 0 }) });
    expect(all).toContain("480 of 480 players, 30 of 30 teams complete");
    expect(all).not.toContain("Nearest to complete");
    expect(all).toContain("Most 4★ cards for your gems");
    expect(view(data(league(23).teams), { shop })).toContain("|1 more team|");
  });

  it("offers to load names only for teams that have none yet", () => {
    const many = Array.from({ length: 9 }, (_, i) => team(`Team ${i}`, 15 - i, i < 6 ? ["x"] : null));
    expect(view(data(many))).toContain("Show missing players of 3 teams");
    expect(view(data(many.map((t) => ({ ...t, missing: [] }))))).not.toContain("Show missing players");
  });

  it("has honest loading, failed and empty states", () => {
    expect(view(null, { loading: true })).toContain("Loading your collections...");
    expect(view(null, { error: "Sorare API HTTP 500" })).toContain("Collections not loaded|Update|Sorare API HTTP 500");
    expect(view(data([]))).toContain("No team collections found");
  });
});

describe("Before the Set ends", () => {
  const plan = (over: object = {}) =>
    text(
      renderToStaticMarkup(
        <SetEndView
          data={{ setSlug: "any-set", lastGameMs: NOW + 3 * 86_400_000, closesMs: null, tasks: null, games: [], playerChances: {}, ...over }}
          teams={[team("A", 16, []), team("B", 15, ["x"])]}
          shop={null}
          nowMs={NOW}
        />,
      ),
    );

  it("shows the next Set bonus by Sorare's rules for this Set", () => {
    const t = plan({ setSlug: "divination" });
    expect(t).toContain("Next Set bonus|9,000 Essence and 10 gems|1 more player for 10,000 Essence and 10 gems. Keep one card of every player until the Set closes.");
    expect(t).toContain("gems you bought");
    expect(t).not.toMatch(/if Sorare keeps|fan site|every card version/);
    expect(t).toContain("Open |Collect on Sorare| once");
  });

  it("promises nothing for a later Set", () => {
    const t = plan();
    expect(t).toContain("Next Set bonus, if Sorare keeps the Divination rules|9,000 Essence and 10 gems");
  });

  it("lists rewards in reach", () => {
    const task = { title: "Collect Holo Cards", counts: "cards", progress: 56, target: 60, reward: { kind: "gems", amount: 100 }, sampleTeams: [] };
    const t = plan({ tasks: [task] });
    expect(t).toContain("Collect Holo Cards|100 gems|4 to go, 56 of 60");
    expect(t).not.toContain("On average");
  });
});
