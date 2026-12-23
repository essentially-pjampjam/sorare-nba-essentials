import { describe, expect, it } from "vitest";
import type { CurrentLineupEntry, PageLineup, PageLineupSnapshot, So5FixtureSummary } from "../shared/types";
import { editableLineups } from "./editableLineups";

const GW19 = "nba-21-24-dec-2026";
const GW20 = "nba-25-27-dec-2026";
const NOW = Date.parse("2026-12-23T12:00:00Z");
const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";
const KIND = "nba_limited_in_season_contender";

const FIXTURES: So5FixtureSummary[] = [
  { slug: GW20, displayName: "Game Week 20", aasmState: "opened", cutOffDate: "2026-12-25T17:00:00Z", endDate: "2026-12-28T08:00:00Z" },
];

function players(prefix: string): string[] {
  return [1, 2, 3, 4, 5].map((i) => `${prefix} ${i}`);
}

function entry(over: Partial<CurrentLineupEntry>): CurrentLineupEntry {
  return {
    id: `So5Lineup:${UUID_A}`,
    name: "Contender",
    leaderboardSlug: `${GW20}-${KIND}`,
    leaderboardName: "In-Season Contender",
    draft: false,
    cardSlugs: players("a").map((p) => p.replace(" ", "-")),
    playerNames: players("A"),
    captainCardSlug: null,
    source: "api",
    ...over,
  };
}

function page(over: Partial<PageLineup>): PageLineup {
  return {
    id: `So5Lineup:${UUID_A}`,
    name: "Contender",
    leaderboardSlug: `${GW19}-${KIND}`,
    leaderboardName: "In-Season Contender",
    fixtureSlug: GW19,
    fixtureName: "Game Week 19",
    fixtureState: "started",
    cutOffDate: "2026-12-21T23:00:00Z",
    endDate: "2026-12-25T08:00:00Z",
    cardSlugs: players("a").map((p) => p.replace(" ", "-")),
    playerNames: players("A"),
    rank: 12,
    liveProjectedRank: null,
    score: 140,
    totalEntries: 900,
    canEdit: false,
    ...over,
  };
}

const snap = (...lineups: PageLineup[]): PageLineupSnapshot => ({ userSlug: "me", lineups, scannedAt: NOW });
const openPage = (over: Partial<PageLineup> = {}) =>
  page({
    id: `So5Lineup:${UUID_B}`,
    leaderboardSlug: `${GW20}-${KIND}`,
    fixtureSlug: GW20,
    fixtureState: "opened",
    cutOffDate: "2026-12-25T17:00:00Z",
    canEdit: true,
    ...over,
  });

describe("editableLineups", () => {
  it("drops lineups of the running Game Week, whatever their source", () => {
    const live = [
      entry({ leaderboardSlug: `${GW19}-${KIND}` }),
      entry({ id: `dom-${UUID_B}`, source: "dom", leaderboardSlug: KIND, fixtureSlug: GW19, sorareLineupId: UUID_B }),
      entry({ id: `page:So5Lineup:${UUID_B}`, source: "page", leaderboardSlug: `${GW19}-${KIND}`, fixtureSlug: GW19 }),
    ];
    expect(editableLineups(live, null, FIXTURES, NOW)).toEqual([]);
  });

  it("keeps lineups entered for the open Game Week", () => {
    const open = [entry({}), entry({ id: "dom-x", source: "dom", leaderboardSlug: KIND, fixtureSlug: GW20 })];
    expect(editableLineups(open, null, FIXTURES, NOW)).toEqual(open);
  });

  it("matches Sorare's page data by lineup id across id formats", () => {
    const noWeek = entry({ leaderboardSlug: "" });
    expect(editableLineups([noWeek], snap(page({})), [], NOW)).toEqual([]);
    const dom = entry({ id: `dom-${UUID_A}`, source: "dom", leaderboardSlug: KIND, sorareLineupId: UUID_A });
    expect(editableLineups([dom], snap(page({})), FIXTURES, NOW)).toEqual([]);
  });

  it("recognizes a running lineup by its players when id and Game Week are unknown", () => {
    const dom = entry({ id: "dom-1", source: "dom", leaderboardSlug: KIND, cardSlugs: [] });
    expect(editableLineups([dom], snap(page({})), FIXTURES, NOW)).toEqual([]);
    // The same five entered again for the open week stay editable, and are listed once.
    expect(editableLineups([dom], snap(page({}), openPage()), FIXTURES, NOW)).toEqual([dom]);
  });

  it("handles page readings with a guessed competition name and no id", () => {
    const guessed = entry({
      id: "dom-in_season_contender-1-40",
      source: "dom",
      leaderboardSlug: "in_season_contender",
      cardSlugs: [],
      fixtureSlug: null,
      sorareLineupId: null,
    });
    expect(editableLineups([guessed], snap(page({})), FIXTURES, NOW)).toEqual([]);
    expect(editableLineups([guessed], snap(openPage()), FIXTURES, NOW)).toEqual([guessed]);
    const edited = { ...guessed, playerNames: [...players("A").slice(0, 4), "New Player"] };
    expect(editableLineups([edited], snap(openPage()), FIXTURES, NOW)).toEqual([edited]);
  });

  it("keeps lineups with an unknown Game Week when nothing says they are locked", () => {
    const unknown = entry({ leaderboardSlug: "nba_limited_champion" });
    expect(editableLineups([unknown], null, FIXTURES, NOW)).toEqual([unknown]);
    expect(editableLineups([unknown], null, [], NOW)).toEqual([unknown]);
  });

  it("drops everything once the open Game Week has locked", () => {
    const afterCutoff = Date.parse("2026-12-25T17:00:01Z");
    expect(editableLineups([entry({})], snap(openPage()), FIXTURES, afterCutoff)).toEqual([]);
    expect(editableLineups([], snap(openPage()), [], afterCutoff)).toEqual([]);
  });

  it("adds open lineups only the page data has, once", () => {
    const added = editableLineups([], snap(page({}), openPage()), FIXTURES, NOW);
    expect(added.map((l) => l.id)).toEqual([`page:So5Lineup:${UUID_B}`]);
    expect(editableLineups(added, snap(openPage()), FIXTURES, NOW)).toEqual(added);
  });
});
