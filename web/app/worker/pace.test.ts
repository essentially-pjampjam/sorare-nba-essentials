import { describe, expect, it } from "vitest";
import { NO_REQUESTS, SHARED_REQUESTS_PER_MINUTE, takeTurn, visitorKey, type PaceState } from "./pace";

/** Asks one after the other; a try is [visitor, time]. */
const run = (tries: Array<[string, number]>, limit: number, start: PaceState = NO_REQUESTS) => {
  let state = start;
  const waits = tries.map(([who, now]) => {
    const next = takeTurn(state, who, now, limit);
    state = next.state;
    return next.waitMs;
  });
  return { state, waits };
};
const alone = (...times: number[]) => times.map((at): [string, number] => ["a", at]);

describe("one shared minute for all visitors", () => {
  it("lets the allowed number through and says how long the next one waits", () => {
    expect(run(alone(0, 1000, 2000, 3000, 59_999, 60_000), 3).waits).toEqual([0, 0, 0, 57_000, 1, 0]);
  });

  it("does not count a refused try", () => {
    expect(run(alone(0, 0, 0, 1, 2, 3), 3).state.sent).toHaveLength(3);
  });

  it("waits out a pause Sorare asked for", () => {
    expect(takeTurn({ ...NO_REQUESTS, pausedUntil: 5000 }, "a", 1000, 3).waitMs).toBe(4000);
    expect(takeTurn({ ...NO_REQUESTS, pausedUntil: 5000 }, "a", 5000, 3).waitMs).toBe(0);
  });

  it("gives a second visitor half, although the first one keeps asking faster", () => {
    let state = NO_REQUESTS;
    const got = { a: 0, b: 0 };
    let most = 0;
    for (let now = 0; now < 240_000; now += 100) {
      // The first asks ten times a second, the second every two seconds from second 30 on.
      const asking: Array<"a" | "b"> = now < 30_000 || now % 2000 !== 0 ? ["a"] : ["a", "b"];
      for (const who of asking) {
        const next = takeTurn(state, who, now);
        state = next.state;
        if (next.waitMs === 0 && now >= 120_000) got[who]++;
      }
      most = Math.max(most, state.sent.length);
    }
    expect(got.a).toBe(SHARED_REQUESTS_PER_MINUTE);
    expect(got.b).toBe(SHARED_REQUESTS_PER_MINUTE);
    expect(most).toBe(SHARED_REQUESTS_PER_MINUTE);
  });
});

describe("who counts as one visitor", () => {
  it("joins the addresses of one IPv6 connection", () => {
    expect(visitorKey("203.0.113.7")).toBe("203.0.113.7");
    expect(visitorKey("2001:db8:0:12::1")).toBe(visitorKey("2001:0DB8:0000:0012:aaaa:bbbb:cccc:dddd"));
    expect(visitorKey("2001:db8::1")).toBe("2001:db8:0:0");
    expect(visitorKey("2001:db8:0:13::1")).not.toBe(visitorKey("2001:db8:0:12::1"));
  });
});
