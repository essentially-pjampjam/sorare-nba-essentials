import { describe, expect, it } from "vitest";
import { type SoloDayChances, soloSwap } from "./playOrSkipMath";

const day = (...each: number[]): SoloDayChances => ({
  each,
  any: each.map((_, i) => 1 - each.slice(0, i + 1).reduce((miss, p) => miss * (1 - p), 1)),
});

describe("giving up a running Solo team for a new one", () => {
  const args = { livesLeft: 2, level: 5, other: day(0.02, 0.01), freed: day(0.04, 0.02), usual: day(0.04, 0.02), laterTries: 3 };

  it("never pays while each life can still get a full team on a later day", () => {
    expect(soloSwap(args).belowPct).toBeCloseTo(0, 5);
    expect(soloSwap(args).freshPct).toBeCloseTo(4);
  });

  it("pays when lives would be left over, as on the last days of a Set", () => {
    const last = soloSwap({ ...args, laterTries: 0 });
    // Both lives go in now: 4% and 2% instead of 2% and 1%.
    expect(last.belowPct).toBeGreaterThan(2.5);
    expect(last.belowPct).toBeLessThan(3.5);
    expect(soloSwap({ ...args, laterTries: 1 }).belowPct).toBeLessThan(last.belowPct);
  });

  it("pays on step 1, where lost lives only start step 1 again, and never without a free life", () => {
    expect(soloSwap({ ...args, level: 1, laterTries: 0 }).belowPct).toBeGreaterThan(2);
    expect(soloSwap({ ...args, livesLeft: 0, laterTries: 0 }).belowPct).toBe(0);
    expect(soloSwap({ ...args, freed: day() }).belowPct).toBe(0);
  });
});
