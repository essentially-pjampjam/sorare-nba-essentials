import { describe, expect, it } from "vitest";

const files = import.meta.glob<string>("../background/*.ts", { query: "?raw", import: "default", eager: true });
const queries = Object.entries(files).filter(([f]) => !f.endsWith(".test.ts"));

/** These fields have an outdated argument with a default value: Sorare counts it as used even when it is not sent. */
describe("fields that bring Sorare's warning mail", () => {
  it("reads the background files", () => expect(queries.length).toBeGreaterThan(20));

  it("does not select cardPacks of a CardPackGroup", () => {
    const bad = queries.filter(([, text]) => /(?:on CardPackGroup|cardPackGroups?(?:\([^)]*\))?)\s*\{[^}]*\bcardPacks\b/.test(text));
    expect(bad.map(([f]) => f)).toEqual([]);
  });

  it("does not select active, startDate or endDate of a CardSet", () => {
    const bad = queries.filter(([, text]) => /\bcardSets?\([^)]*\)\s*\{\s*(?:nodes\s*\{)?[^}]*\b(?:active|startDate|endDate)\b/.test(text));
    expect(bad.map(([f]) => f)).toEqual([]);
  });
});
