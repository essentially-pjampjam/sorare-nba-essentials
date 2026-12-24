import { describe, expect, it } from "vitest";
import { lineupEndText, pickerMissText } from "./lineupHelperView";

describe("lineup helper texts", () => {
  it("tells a player Sorare does not offer from one with only another copy", () => {
    expect(pickerMissText("Derrick White", "Holo +10%", "not_listed")).toBe("Sorare does not offer Derrick White for this team right now.");
    expect(pickerMissText("Derrick White", "Holo +10%", "other_copy")).toBe("Sorare lists another copy of Derrick White, not the Holo +10% card from your plan.");
    expect(pickerMissText("Derrick White", null, "blocked")).toContain("does not let you pick");
  });

  it("only says all filled when nobody was skipped", () => {
    expect(lineupEndText(5, [], false)).toMatch(/^All slots filled/);
    const text = lineupEndText(5, ["Sorare does not offer A for this team right now."], true);
    expect(text).toMatch(/^4 of 5 placed\. Sorare does not offer A/);
    expect(text).toContain("press Refresh");
    expect(text).toContain("right slot");
  });
});
