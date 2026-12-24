import { afterEach, describe, expect, it, vi } from "vitest";
import { readSoloBoardFromPage, readSquadFromPage } from "./squadScanner";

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

  it("answers null without Set data", () => {
    page({});
    expect(readSoloBoardFromPage()).toBeNull();
  });
});
