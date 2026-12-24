import { describe, expect, it } from "vitest";
import { dailiesLeftByFilter, DOCK_TOOLS, dockLabel, dockLeftOffset } from "./dockView";

describe("dockView", () => {
  it("only claims a tool where the panel has a tab for the page", () => {
    expect(DOCK_TOOLS.craft).toEqual({ action: "Open craft odds", tab: "craft" });
    expect(DOCK_TOOLS.quests.tab).toBe("collections");
    expect(DOCK_TOOLS.general.tab).toBeUndefined();
  });

  it("says the dailies count only while something is left", () => {
    expect(dockLabel("Open panel", 0)).toBe("Essentials: Open panel");
    expect(dockLabel("Open panel", 3)).toBe("Essentials: Open panel (3 dailies left)");
    expect(dockLabel("Open panel", 1)).toBe("Essentials: Open panel (1 daily left)");
  });

  it("keeps the whole dock on a narrow page", () => {
    expect(dockLeftOffset(254, 1300, 478)).toBe(254);
    expect(dockLeftOffset(254, 700, 478)).toBe(210);
    expect(dockLeftOffset(254, 400, 478)).toBe(12);
  });

  it("counts open tasks for each filter button", () => {
    expect(
      dailiesLeftByFilter([
        { mode: "set", done: false },
        { mode: "set", done: true },
        { mode: "pro", done: false },
        { mode: "pro", done: false },
      ]),
    ).toEqual({ all: 3, set: 1, pro: 2 });
  });
});
