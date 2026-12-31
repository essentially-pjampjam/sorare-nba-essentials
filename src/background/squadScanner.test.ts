import { afterEach, describe, expect, it, vi } from "vitest";
import { SET_BOARD_KEY, setPagesChanged } from "../shared/setBoard";
import { mergeSetBoards, readSoloBoardFromPage, readSquadFromPage } from "./squadScanner";

/** Shape of Sorare's page data on /nba/series/play and /nba/series/squad, read 2026-12-23. */
const ONE = 'CareerStep:{"id":"Tasks::Task:7f0e2b7e-4f60-4851-ba48-9a3ee38a2aa8"}';
const TWO = 'CareerStep:{"id":"Tasks::Task:14b009d9-be8e-4a00-a860-ddc00c404253"}';
const ME = 'CurrentUser:{"slug":"me"}';
const PAGE: Record<string, Record<string, unknown>> = {
  [ME]: {
    'setBoard({"mode":"CAREER","sport":"NBA"})': { __ref: 'CareerBoard:{"id":"b"}' },
    'setBoard({"mode":"SQUAD","sport":"NBA"})': { __ref: "SquadBoard:1" },
    'squad({"sport":"NBA"})': { __ref: "Squad:1" },
  },
  'CareerBoard:{"id":"b"}': { steps: [{ __ref: ONE }, { __ref: TWO }] },
  [ONE]: { state: "LINEUP_SET", target: 150, maxLineupsCount: 4, pendingLineupsCount: 4, lockedLineupsCount: 0, remainingLineupsCount: 0 },
  [TWO]: { state: "LOCKED", target: 180, maxLineupsCount: 4, pendingLineupsCount: 0, lockedLineupsCount: 0, remainingLineupsCount: 4 },
  'CardSet:{"id":"s:nba"}': { 'endDate({"sport":"NBA"})': "2099-01-07T07:00:00Z" },
  "Squad:1": { name: "Lazy Goats", membersCount: 10, maxMembersCount: 10, captain: { __ref: "User:c" }, playsCurrentMatchday: false },
  "User:c": { slug: "lazy-goat", nickname: "Lazy Goat" },
  "SquadBoard:1": { steps: [{ __ref: "SquadStep:1" }], nextMatchdayAt: "2026-12-24T07:00:00Z" },
  "SquadStep:1": { state: "CLAIMED", target: 450, totalLineups: 7, minimumLineupsToStartStep: 3, totalScore: 733.75, squadLeaderboardLineups: [] },
};
const page = (data: Record<string, unknown>) => vi.stubGlobal("window", { location: { pathname: `/nba/series/${TWO.slice(-38, -2)}/lineups` }, __APOLLO_CLIENT__: { cache: { extract: () => data } } });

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
      [TWO]: { ...PAGE[TWO], state: "LINEUP_SET", pendingLineupsCount: 1, remainingLineupsCount: 3, myLineups: [{ __ref: 'TaskLineup:{"id":"L1"}' }] },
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
    // Once the game runs, Sorare gives points instead of a percentage (Maxey 56 +25% = 70, 2026-12-31).
    const bonusWith = (withBonus: object) => {
      page({ ...entered, "A:1": { ...entered["A:1"], ...withBonus } });
      return readSoloBoardFromPage()!;
    };
    const running = { powerBreakdownOrPowerPointsBreakdown: { __typename: "PowerPointsBreakdown", xpPoints: 0, specialEditionCardsPoints: 14 } };
    expect(bonusWith({ ...running, 'score({"withBonus":false})': 56 }).teams![0].cards[0].bonus).toBe(1.25);
    const noScoreYet = bonusWith(running);
    expect(noScoreYet.teams![0].cards[0].bonus).toBeNull();
    expect(mergeSetBoards(full, noScoreYet)!.teams![0].cards[0].bonus).toBe(1.25);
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
    delete direct[ME];
    delete direct[ONE];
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

  it("never mixes in another sport of the same account", () => {
    // Seen live 2026-12-31: Football first, then NBA in the same tab. Football's step 1 has the target of NBA's step 5.
    const football = {
      [ME]: {
        'setBoard({"mode":"CAREER","sport":"FOOTBALL"})': { __ref: "CareerBoard:f" },
        'setBoard({"mode":"SQUAD","sport":"FOOTBALL"})': { __ref: "SquadBoard:f" },
        'squad({"sport":"FOOTBALL"})': { __ref: "Squad:f" },
      },
      "CareerBoard:f": { steps: [{ __ref: "CareerStep:f1" }] },
      "CareerStep:f1": { state: "LINEUP_SET", target: 180, maxLineupsCount: 4, pendingLineupsCount: 2, remainingLineupsCount: 2, myLineups: [] },
      'CardSet:{"id":"s:football"}': { endDate: "2098-01-01T00:00:00Z" },
      "Squad:f": { name: "Football squad" },
      "SquadBoard:f": { steps: [{ __ref: "SquadStep:f1" }], nextMatchdayAt: "2026-01-01T00:00:00Z" },
      "SquadStep:f1": { state: "LIVE", target: 999 },
    };
    page({ ...football, ...PAGE, [ME]: { ...football[ME], ...PAGE[ME] } });
    const board = readSoloBoardFromPage()!;
    expect(board.soloSteps.map((s) => s.target)).toEqual([150, 180]);
    expect(board.setEndDate).toBe("2099-01-07T07:00:00Z");
    expect(readSquadFromPage()).toMatchObject({ squadName: "Lazy Goats", steps: [{ target: 450 }], nextMatchdayAt: "2026-12-24T07:00:00Z" });
    // Only Football is loaded yet: no reading is better than the wrong one.
    page(football);
    expect(readSoloBoardFromPage()).toBeNull();
    expect(readSquadFromPage()).toHaveProperty("error");
    // A saved board with the same target but another step does not give its number away.
    page({ [TWO]: { ...PAGE[TWO], myLineups: [] } });
    const only = readSoloBoardFromPage()!;
    const other = { ...board, soloSteps: [{ ...board.soloSteps[1], id: "other", level: 1 }] };
    expect(mergeSetBoards(other, only)).toBe(other);
  });

  it("takes no half loaded board for another step", () => {
    page({ ...PAGE, [ONE]: { state: "CLAIMED" } });
    expect(readSoloBoardFromPage()).toBeNull();
  });

  it("tells a new reading from the same one read again", () => {
    page(PAGE);
    const oldValue = readSoloBoardFromPage()!;
    const again = { ...oldValue, scannedAt: oldValue.scannedAt + 5000 };
    expect(setPagesChanged({ [SET_BOARD_KEY]: { oldValue, newValue: again } })).toBe(false);
    expect(setPagesChanged({ [SET_BOARD_KEY]: { oldValue, newValue: { ...again, teamIds: ["L9"] } } })).toBe(true);
    expect(setPagesChanged({ other: { newValue: 1 } })).toBe(false);
  });

  it("answers null without Set data", () => {
    page({});
    expect(readSoloBoardFromPage()).toBeNull();
  });
});
