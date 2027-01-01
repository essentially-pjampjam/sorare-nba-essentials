import { describe, expect, it } from "vitest";
import { NO_REQUESTS, takeTurn, visitorKey } from "./pace";

const run = (times: number[], limit: number) => {
  let state = NO_REQUESTS;
  const waits = times.map((now) => {
    const next = takeTurn(state, now, limit);
    state = next.state;
    return next.waitMs;
  });
  return { state, waits };
};

describe("one minute of a signed-in manager", () => {
  it("lets the allowed number through and says how long the next one waits", () => {
    expect(run([0, 1000, 2000, 3000, 59_999, 60_000], 3).waits).toEqual([0, 0, 0, 57_000, 1, 0]);
  });

  it("does not count a refused try", () => {
    expect(run([0, 0, 0, 1, 2, 3], 3).state.sentAt).toHaveLength(3);
  });

  it("waits out a pause Sorare asked for", () => {
    expect(takeTurn({ ...NO_REQUESTS, pausedUntil: 5000 }, 1000, 3).waitMs).toBe(4000);
    expect(takeTurn({ ...NO_REQUESTS, pausedUntil: 5000 }, 5000, 3).waitMs).toBe(0);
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
