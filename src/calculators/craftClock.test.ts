import { describe, expect, it } from "vitest";
import { craftClock } from "./craftClock";

describe("craftClock", () => {
  const now = Date.UTC(2026, 11, 24, 12);
  const at = (seconds: number) => craftClock(now + seconds * 1000, now);

  it("counts down and gets urgent under 3 minutes and under 1 minute", () => {
    expect(at(492)).toEqual({ text: "8:12 left to pick", short: "8:12", level: "calm" });
    expect(at(180).level).toBe("calm");
    expect(at(179)).toMatchObject({ short: "2:59", level: "soon" });
    expect(at(60).level).toBe("soon");
    expect(at(59)).toMatchObject({ short: "0:59", level: "now" });
    expect(at(0).level).toBe("over");
    expect(at(-30).level).toBe("over");
  });

  it("shows no clock without a time, or with one that does not fit Sorare's 10 minutes", () => {
    const plain = { text: "You have 10 minutes to pick", short: null, level: "calm" };
    expect(craftClock(null, now)).toEqual(plain);
    expect(at(3600)).toEqual(plain);
  });
});
