import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseSoloBoard, readSoloBoard, type SoloBoardResponse } from "./soloBoard";

const NOW = Date.parse("2027-01-02T12:00:00Z");
const GAME = "8ae005c4-b19d-4222-b193-3ed1d56ae25a";
const NEXT = "9ae005c4-b19d-4222-b193-3ed1d56ae25a";
const appearance = (name: string, over: object = {}) => ({
  anyCard: { slug: `${name}-2026-common-1`, pictureUrl: `https://pics.test/${name}.png` }, anyPlayer: { slug: name }, playerGameScore: null, game: null, upcomingGame: { id: `GameOfBasketball:${GAME}` },
  score: 0, plain: 0, powerBreakdownOrPowerPointsBreakdown: { xpBasisPoints: 0, collectionBasisPoints: 500, specialEditionCardsBasisPoints: 1000 }, ...over,
});
const step = (n: number, target: number, over: object = {}) => ({
  id: `Tasks::Task:14b009d9-be8e-4a00-a860-ddc00c40425${n}`, level: 1, target, state: "LOCKED", maxLineupsCount: 4, pendingLineupsCount: 0, lockedLineupsCount: 0, remainingLineupsCount: 4, myLineups: [], ...over,
});
const answer = (): SoloBoardResponse => ({
  currentUser: {
    setBoard: {
      steps: [
        step(1, 230, { state: "CLAIMED" }),
        step(2, 260, {
          state: "LINEUP_SET", pendingLineupsCount: 1, lockedLineupsCount: 1, remainingLineupsCount: 1,
          myLineups: [
            { id: "missed", aasmState: "FAILED", taskAppearances: [appearance("a")] },
            { id: "gone", aasmState: "CANCELLED", taskAppearances: [appearance("a")] },
            {
              id: "open", aasmState: "READY",
              taskAppearances: [
                // Over: the bonus is in points now, and the next game is already another one.
                appearance("maxey", { playerGameScore: { anyGame: { id: `Game:${GAME}` } }, upcomingGame: { id: `Game:${NEXT}` }, score: 65, plain: 52, powerBreakdownOrPowerPointsBreakdown: {} }),
                appearance("mobley"),
              ],
            },
          ],
        }),
      ],
    },
  },
});

describe("Solo board by login", () => {
  it("keeps only running teams, with the game and bonus of each card", () => {
    const board = parseSoloBoard(answer(), NOW);
    expect(board?.soloSteps[1]).toMatchObject({ id: "14b009d9-be8e-4a00-a860-ddc00c404252", level: 2, target: 260, state: "LINEUP_SET", lockedLineups: 1, remainingLineups: 1 });
    expect(board?.teamIds).toEqual(["open"]);
    expect(board?.teams?.[0].cards).toEqual([
      { cardSlug: "maxey-2026-common-1", playerSlug: "maxey", gameId: `Game:${GAME}`, bonus: 1.25, pictureUrl: "https://pics.test/maxey.png" },
      { cardSlug: "mobley-2026-common-1", playerSlug: "mobley", gameId: `Game:${GAME}`, bonus: 1.15, pictureUrl: "https://pics.test/mobley.png" },
    ]);
  });

  it("is nothing without an account or with a half answer", () => {
    expect(parseSoloBoard({ currentUser: null }, NOW)).toBeNull();
    expect(parseSoloBoard({ currentUser: { setBoard: null } }, NOW)).toBeNull();
    expect(parseSoloBoard({ currentUser: { setBoard: { steps: [step(1, 230), { id: "x", level: 2 }] } } }, NOW)).toBeNull();
  });

  describe("asking", () => {
    beforeEach(() => {
      const store: Record<string, unknown> = {};
      vi.useFakeTimers({ toFake: ["Date"], now: NOW });
      vi.stubGlobal("chrome", { storage: { local: {
        get: async (k: string | null) => (k === null ? { ...store } : k in store ? { [k]: store[k] } : {}),
        set: async (o: object) => void Object.assign(store, o),
        remove: async (k: string) => void delete store[k],
      } } });
    });
    afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

    it("asks once a minute, sooner on Sorare's Set page, and never mixes two managers", async () => {
      const ask = vi.fn(async () => answer());
      await Promise.all([readSoloBoard("me", ask), readSoloBoard("me", ask)]);
      expect(ask).toHaveBeenCalledTimes(1);
      vi.setSystemTime(NOW + 15_000);
      await readSoloBoard("me", ask);
      expect(ask).toHaveBeenCalledTimes(1);
      await readSoloBoard("me", ask, true);
      expect(ask).toHaveBeenCalledTimes(2);
      await readSoloBoard("other", ask);
      expect(ask).toHaveBeenCalledTimes(3);
    });

    it("leaves a refusal alone for ten minutes, but keeps the last teams through a busy minute", async () => {
      const refused = vi.fn(async () => ({ currentUser: null }));
      expect(await readSoloBoard("me", refused)).toBeNull();
      expect(await readSoloBoard("me", refused)).toBeNull();
      expect(refused).toHaveBeenCalledTimes(1);
      await readSoloBoard("you", async () => answer());
      vi.setSystemTime(NOW + 90_000);
      expect((await readSoloBoard("you", async () => Promise.reject(new Error("429"))))?.teamIds).toEqual(["open"]);
    });
  });
});
