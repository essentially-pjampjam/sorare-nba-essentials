import { describe, expect, it } from "vitest";
import { createSettleGate } from "./settleGate";

describe("createSettleGate", () => {
  it("reports a counting-up balance once, at its final value", () => {
    const gate = createSettleGate(500);
    const settled: string[] = [];
    const seen: string[] = [];
    const frames: Array<[string, number]> = [
      ["110", 0], ["110", 600], ["180", 1000], ["340", 1100], ["520", 1200], ["610", 1300], ["610", 1700], ["610", 1850], ["610", 5000],
    ];
    for (const [value, at] of frames) {
      const r = gate.check(value, at);
      seen.push(r);
      if (r === "settled") settled.push(value);
    }
    expect(settled).toEqual(["110", "610"]);
    expect(seen.filter((s) => s === "changed")).toHaveLength(2);
    expect(seen.at(-1)).toBe("same");
  });

  it("does not report a value that returns to where it was", () => {
    const gate = createSettleGate(500);
    gate.check("5", 0);
    gate.check("5", 500);
    expect(gate.check("6", 600)).toBe("changed");
    expect(gate.check("5", 700)).toBe("same");
    expect(gate.check("6", 2000)).toBe("changed");
  });
});
