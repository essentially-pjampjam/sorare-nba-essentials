import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GalleryLiveStatus, GalleryResult } from "../../shared/types";
import { GalleryAge } from "./GalleryAge";

const min = 60_000;
const show = (status: GalleryLiveStatus | null, pool: "pro" | "set" = "set") => {
  const now = Date.now();
  const gallery = { username: "me", fetchedAt: now, poolFetchedAt: { set: now - 2 * min, pro: now - 3 * 60 * min } };
  return renderToStaticMarkup(<GalleryAge gallery={gallery as GalleryResult} pool={pool} status={status} />);
};

describe("GalleryAge", () => {
  it("shows the age of the pool on screen, not of the newest load", () => {
    expect(show(null)).toContain("Updated 2 min ago");
    expect(show(null, "pro")).toContain("Updated 3 h ago");
  });

  it("says when Sorare has newer cards, and whether to wait or press Refresh", () => {
    const changed = { username: "me", changed: { set: 1 }, updating: true };
    expect(show(changed)).toContain("Changed on Sorare, updating");
    expect(show({ ...changed, updating: false })).toContain("Changed on Sorare. Press Refresh");
    expect(show(changed, "pro")).toContain("Updated");
    expect(show({ ...changed, username: "friend" })).toContain("Updated 2 min ago");
  });
});
