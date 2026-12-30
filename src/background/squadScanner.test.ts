import { afterEach, describe, expect, it, vi } from "vitest";
import { mergeSetBoards, readSoloBoardFromPage, readSquadFromPage } from "./squadScanner";

/** Shape of Sorare's page data on /nba/series/play and /nba/series/squad, read 2026-12-23. */
const PAGE: Record<string, Record<string, unknown>> = {
  'CareerBoard:{"id":"b"}': { steps: [{ __ref: "CareerStep:1" }, { __ref: "CareerStep:2" }] },
  "CareerStep:1": { state: "LINEUP_SET", target: 150, maxLineupsCount: 4, pendingLineupsCount: 4, lockedLineupsCount: 0, remainingLineupsCount: 0 },
  "CareerStep:2": { state: "LOCKED", target: 180, maxLineupsCount: 4, pendingLineupsCount: 0, lockedLineupsCount: 0, remainingLineupsCount: 4 },
  'CardSet:{"id":"s"}': { 'endDate({"sport":"NBA"})': "2099-01-07T07:00:00Z" },
  "Squad:1": { name: "Lazy Goats", membersCount: 10, maxMembersCount: 10, captain: { __ref: "User:c" }, playsCurrentMatchday: false },
  "User:c": { slug: "lazy-goat", nickname: "Lazy Goat" },
  "SquadBoard:1": { nextMatchdayAt: "2026-12-24T07:00:00Z" },
  "SquadStep:1": { state: "CLAIMED", target: 450, totalLineups: 7, minimumLineupsToStartStep: 3, totalScore: 733.75, squadLeaderboardLineups: [] },
};
const page = (data: Record<string, unknown>) => vi.stubGlobal("window", { __APOLLO_CLIENT__: { cache: { extract: () => data } } });

describe("Set page readers", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads the Solo steps with lives and the end of the Set", () => {
    page(PAGE);
    const board = readSoloBoardFromPage();
    expect(board?.soloSteps.map((s) => s.target)).toEqual([150, 180]);
    expect(board?.soloSteps[0]).toMatchObject({ level: 1, state: "LINEUP_SET", pendingLineups: 4, remainingLineups: 0 });
    expect(board?.setEndDate).toBe("2099-01-07T07:00:00Z");
  });

  it("reads the captain's call and the game day it belongs to", () => {
    page(PAGE);
    expect(readSquadFromPage()).toMatchObject({ captainSlug: "lazy-goat", playsCurrentMatchday: false, nextMatchdayAt: "2026-12-24T07:00:00Z" });
  });

  it("ignores the stages of the Play page, which have no target", () => {
    page({ ...PAGE, "SquadStep:1": { state: "LINEUP_SET" } });
    expect(readSquadFromPage()).toMatchObject({ steps: [] });
  });

  it("reads the cards of an entered Solo team, and keeps them on pages that only name the team", () => {
    const GAME = "Game:8ae005c4-b19d-4222-b193-3ed1d56ae25a";
    const lineup = 'ThresholdPickerTaskLineup:{"id":"L1"}';
    const entered = {
      ...PAGE,
      "CareerStep:2": { ...PAGE["CareerStep:2"], state: "LINEUP_SET", pendingLineupsCount: 1, remainingLineupsCount: 3, myLineups: [{ __ref: 'TaskLineup:{"id":"L1"}' }] },
      'TaskLineup:{"id":"L1"}': { id: "L1", aasmState: "READY" },
      [lineup]: { id: "L1", aasmState: "READY", taskAppearances: [{ __ref: "A:1" }] },
      "A:1": {
        anyCard: { __ref: 'NBACard:{"slug":"tyrese-maxey-20001104-2026-common-30bedc95"}' },
        upcomingGame: { __ref: `GameOfBasketball:{"id":"${GAME}"}` },
        powerBreakdownOrPowerPointsBreakdown: { xpBasisPoints: 0, specialEditionCardsBasisPoints: 2500 },
      },
    };
    page(entered);
    const full = readSoloBoardFromPage()!;
    expect(full.teams).toEqual([
      { id: "L1", cards: [{ cardSlug: "tyrese-maxey-20001104-2026-common-30bedc95", playerSlug: "tyrese-maxey-20001104", gameId: GAME, bonus: 1.25 }] },
    ]);
    const stub: Record<string, unknown> = { ...entered };
    delete stub[lineup];
    page(stub);
    const seenElsewhere = readSoloBoardFromPage()!;
    expect(seenElsewhere.teams).toEqual([]);
    expect(mergeSetBoards(full, seenElsewhere)!.teams).toEqual(full.teams);
    const moved = structuredClone(full);
    moved.teams![0].cards[0].gameId = "Game:25491d47-af06-49a1-96d3-78b736a1de40";
    expect(mergeSetBoards(full, moved)!.teams![0].cards[0].gameId).toBe(GAME);
    page(PAGE); // a page that lists no lineups
    expect(mergeSetBoards(full, readSoloBoardFromPage()!)!.teams).toEqual(full.teams);
    page({ ...stub, 'TaskLineup:{"id":"L1"}': { id: "L1", aasmState: "FAILED" } });
    expect(mergeSetBoards(full, readSoloBoardFromPage()!)!.teams).toEqual([]);

    // The step's own page opened directly: no board, only this step (seen live 2026-12-31).
    const direct: Record<string, unknown> = { ...entered };
    delete direct['CareerBoard:{"id":"b"}'];
    delete direct["CareerStep:1"];
    page(direct);
    const only = readSoloBoardFromPage()!;
    expect(only).toMatchObject({ onlyStep: true, teams: full.teams });
    const before = { ...full, teams: [], teamIds: [] };
    const merged = mergeSetBoards(before, only)!;
    expect(merged.teams).toEqual(full.teams);
    expect(merged.soloSteps.map((s) => [s.level, s.state, s.pendingLineups])).toEqual([[1, "CLAIMED", 4], [2, "LINEUP_SET", 1]]);
    expect(merged).not.toHaveProperty("onlyStep");
    expect(mergeSetBoards(null, only)).toBeNull();
  });

  it("answers null without Set data", () => {
    page({});
    expect(readSoloBoardFromPage()).toBeNull();
  });
});
