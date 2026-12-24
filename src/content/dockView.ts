import type { SorareRouteKind } from "./sorareDomParser";

export type PanelTab = "craft" | "collections" | "lineups" | "bargains";

/** What the dock button opens on each kind of Sorare page, in the words the player reads. */
export const DOCK_TOOLS: Record<SorareRouteKind, { action: string; tab?: PanelTab }> = {
  craft: { action: "Open craft odds", tab: "craft" },
  lineups: { action: "Open lineups", tab: "lineups" },
  collections: { action: "Open collections", tab: "collections" },
  quests: { action: "Open collections", tab: "collections" },
  market: { action: "Open bargains", tab: "bargains" },
  general: { action: "Open panel" },
};

/** Tooltip and screen reader name. The small dock hides its text, so the count is said here too. */
export function dockLabel(text: string, dailiesLeft: number): string {
  const left = dailiesLeft > 0 ? ` (${dailiesLeft} ${dailiesLeft === 1 ? "daily" : "dailies"} left)` : "";
  return `Essentials: ${text}${left}`;
}

/** Left edge for a box of this width: right of Sorare's menu, but never past the right side of the page. */
export function dockLeftOffset(menuRightEdge: number, viewportWidth: number, boxWidth: number): number {
  return Math.min(menuRightEdge, Math.max(12, viewportWidth - boxWidth - 12));
}

export type DailyFilter = "all" | "set" | "pro";

/** Open tasks per filter button. */
export function dailiesLeftByFilter(items: ReadonlyArray<{ mode: "set" | "pro"; done: boolean }>): Record<DailyFilter, number> {
  const open = items.filter((it) => !it.done);
  const set = open.filter((it) => it.mode === "set").length;
  return { all: open.length, set, pro: open.length - set };
}
