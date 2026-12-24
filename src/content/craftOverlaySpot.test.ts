import { describe, expect, it } from "vitest";
import { isCraftControlText, pickFreeSpot } from "./craftOverlaySpot";

describe("place of the craft helper", () => {
  const box = (left: number, top: number) => ({ left, top, width: 264, height: 200 });
  const spots = [box(20, 72), box(20, 500), box(900, 300)];

  it("takes the first spot that covers none of Sorare's controls", () => {
    expect(pickFreeSpot(spots, [])).toBe(0);
    expect(pickFreeSpot(spots, [{ left: 100, top: 100, width: 80, height: 30 }])).toBe(1);
    expect(pickFreeSpot(spots, [{ left: 100, top: 0, width: 80, height: 800 }])).toBe(2);
  });

  it("covers as little as possible when no spot is free", () => {
    expect(pickFreeSpot(spots, [{ left: 0, top: 0, width: 1300, height: 510 }])).toBe(1);
  });

  it("knows Sorare's own buttons by their words", () => {
    for (const text of ["Rules & Eligibility", "Reveal Highest rank", "Reveal division 10", "Keep best five", "Snowglobe Shuffle", "My Essence"]) {
      expect(isCraftControlText(text)).toBe(true);
    }
    expect(isCraftControlText("Market")).toBe(false);
  });
});
