import { describe, expect, it } from "vitest";
import { setEndNotice } from "./countdownMath";

const END = Date.parse("2027-01-07T03:00:00Z");
const HOUR = 3_600_000;

describe("setEndNotice", () => {
  it("speaks only in the last days of a Set, with the name Sorare gives", () => {
    expect(setEndNotice("divination", END, END - 20 * 24 * HOUR)).toBeNull();
    expect(setEndNotice("divination", END, END - 7 * 24 * HOUR)).toContain("The Divination Set ends soon: last games in 7 days.");
    expect(setEndNotice("next-set", END, END - 25 * HOUR)).toContain("The Next set Set ends soon: last games in 1 day.");
    expect(setEndNotice("divination", END, END - 5 * HOUR)).toContain("last games in 5 h.");
  });
  it("is silent without a date, without a Set and after the end", () => {
    expect(setEndNotice("divination", null, END)).toBeNull();
    expect(setEndNotice(null, END, END - HOUR)).toBeNull();
    expect(setEndNotice("divination", END, END)).toBeNull();
  });
});
