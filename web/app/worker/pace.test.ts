import { describe, expect, it } from "vitest";
import { takeTurn, type PaceState } from "./pace";

const run = (state: PaceState, times: number[]) =>
  times.reduce<{ state: PaceState; waits: number[] }>(
    (acc, now) => {
      const next = takeTurn(acc.state, now, 3);
      return { state: next.state, waits: [...acc.waits, next.waitMs] };
    },
    { state, waits: [] },
  );
const EMPTY: PaceState = { sent: [], pausedUntil: 0 };

describe("one shared minute for all visitors", () => {
  it("lets the allowed number through and says how long the next one waits", () => {
    expect(run(EMPTY, [0, 1000, 2000, 3000, 59_999, 60_000]).waits).toEqual([0, 0, 0, 57_000, 1, 0]);
  });

  it("does not count a refused try", () => {
    const { state } = run(EMPTY, [0, 0, 0, 1, 2, 3]);
    expect(state.sent).toEqual([0, 0, 0]);
  });

  it("waits out a pause Sorare asked for", () => {
    expect(takeTurn({ sent: [], pausedUntil: 5000 }, 1000, 3).waitMs).toBe(4000);
    expect(takeTurn({ sent: [], pausedUntil: 5000 }, 5000, 3).waitMs).toBe(0);
  });
});
