import { describe, expect, it, vi } from "vitest";
import {
  RateLimitedError,
  RateLimitQueue,
  ScanCancelledError,
} from "./rateLimitQueue";
import { SorareClient } from "./sorareClient";
import type { CraftPoolPlayer } from "../shared/types";

describe("RateLimitQueue", () => {
  it("deduplicates concurrent in-flight requests sharing a dedupeKey", async () => {
    const queue = new RateLimitQueue({ maxPerMinute: 60, concurrency: 2 });
    const spy = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 15));
      return "ok";
    });

    const [a, b, c] = await Promise.all([
      queue.enqueue(spy, "same-key"),
      queue.enqueue(spy, "same-key"),
      queue.enqueue(spy, "same-key"),
    ]);

    expect(a).toBe("ok");
    expect(b).toBe("ok");
    expect(c).toBe("ok");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("retries 429 RateLimitedError with backoff and resolves", async () => {
    const sleep = vi.fn(async () => {});
    const queue = new RateLimitQueue({
      maxPerMinute: 60,
      concurrency: 1,
      baseRetryDelayMs: 50,
      maxRetries: 2,
      sleep,
    });

    let calls = 0;
    const res = await queue.enqueue(async () => {
      calls += 1;
      if (calls < 2) {
        throw new RateLimitedError("slow down", 429, 25);
      }
      return 42;
    });

    expect(res).toBe(42);
    expect(calls).toBe(2);
    expect(sleep).toHaveBeenCalledWith(25);
  });

  it("sends what the player opens before extras, and always leaves room for it", async () => {
    let now = 0;
    const onWait = vi.fn();
    const queue = new RateLimitQueue({ maxPerMinute: 45, now: () => now, onWait, sleep: async (ms) => void (now += ms) });
    const sent: Array<[string, number]> = [];
    const ask = (name: string, background = false) => queue.enqueue(async () => void sent.push([name, now]), undefined, undefined, background);
    const extras = Array.from({ length: 30 }, () => ask("extra", true));
    await Promise.all(extras.slice(0, 20));
    const cards = Array.from({ length: 18 }, () => ask("card"));
    await Promise.all(cards);
    const cardTimes = sent.filter(([name]) => name === "card").map(([, at]) => at);
    expect(Math.max(...cardTimes)).toBeLessThan(5_000);
    expect(onWait).not.toHaveBeenCalled();
    await Promise.all(extras);
    const late = sent.filter(([name, at]) => name === "extra" && at >= 60_000);
    expect(late).toHaveLength(10);
    expect(onWait).not.toHaveBeenCalled();
  });

  it("does not slow down a page-by-page load while extras wait", async () => {
    vi.useFakeTimers();
    try {
      const queue = new RateLimitQueue({ maxPerMinute: 45, concurrency: 2 });
      const answer = () => new Promise<void>((resolve) => setTimeout(resolve, 150));
      for (let i = 0; i < 30; i += 1) void queue.enqueue(answer, undefined, undefined, true);
      await vi.advanceTimersByTimeAsync(5_000);
      const start = Date.now();
      let doneAt = 0;
      // Each page is only asked for when the one before has arrived.
      void (async () => {
        for (let page = 0; page < 18; page += 1) await queue.enqueue(answer);
        doneAt = Date.now();
      })();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(doneAt - start).toBeGreaterThan(0);
      expect(doneAt - start).toBeLessThan(18 * 250);
      await vi.advanceTimersByTimeAsync(60_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a cancelled request does not sit out its wait", async () => {
    const queue = new RateLimitQueue({ maxPerMinute: 18, maxRetries: 10, sleep: () => new Promise(() => {}) });
    const stop = new AbortController();
    const waiting = queue.enqueue(
      async () => {
        setTimeout(() => stop.abort(), 0);
        throw new RateLimitedError("slow down", 429, 600_000);
      },
      undefined,
      stop.signal,
    );
    await expect(waiting).rejects.toBeInstanceOf(ScanCancelledError);
  });

  it("enforces sliding-window request cap", async () => {
    let clock = 1000;
    const sleep = vi.fn(async (ms: number) => {
      clock += ms;
    });
    const queue = new RateLimitQueue({
      maxPerMinute: 2,
      concurrency: 2,
      now: () => clock,
      sleep,
    });

    const results = await Promise.all([
      queue.enqueue(async () => 1),
      queue.enqueue(async () => 2),
      queue.enqueue(async () => 3),
    ]);

    expect(results).toEqual([1, 2, 3]);
    expect(clock).toBeGreaterThanOrEqual(61_000);
  });

  it("cancels queued work when AbortSignal aborts or clearPending is called without unhandled rejections", async () => {
    const queue = new RateLimitQueue({ maxPerMinute: 10, concurrency: 1 });
    const controller = new AbortController();
    controller.abort();

    await expect(
      queue.enqueue(async () => "never", "abort-dedupe-key", controller.signal),
    ).rejects.toBeInstanceOf(ScanCancelledError);

    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => {
      releaseFirst = r;
    });
    const first = queue.enqueue(async () => {
      await firstGate;
      return "done";
    }, "first-key");
    const second = queue.enqueue(async () => "second", "second-key");

    queue.clearPending("Superseded");
    releaseFirst();

    await expect(first).resolves.toBe("done");
    await expect(second).rejects.toBeInstanceOf(ScanCancelledError);
  });

  it("supports dynamically updating concurrency via setLimits for Fast Mode pipelining", async () => {
    const queue = new RateLimitQueue({ maxPerMinute: 45, concurrency: 1, minSpacingMs: 0 });
    queue.setLimits(45, 0, 2);

    let active = 0;
    let maxActive = 0;
    let releaseAll!: () => void;
    const gate = new Promise<void>((r) => {
      releaseAll = r;
    });

    const p1 = queue.enqueue(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await gate;
      active -= 1;
      return 1;
    });
    const p2 = queue.enqueue(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await gate;
      active -= 1;
      return 2;
    });

    await new Promise((r) => setTimeout(r, 20));
    expect(maxActive).toBe(2);
    releaseAll();
    await expect(Promise.all([p1, p2])).resolves.toEqual([1, 2]);
  });

  it("pipelines SorareClient.priceCraftPlayers with concurrency 2 in Fast Mode and 1 in Safe Mode", async () => {
    const samplePlayers: CraftPoolPlayer[] = [
      {
        playerSlug: "player-a",
        playerName: "Player A",
        teamName: "Team A",
        teamSlug: "team-a",
        conference: "EAST",
        positions: ["basketball_guard"],
        age: 24,
        averageL10: 35,
        qualityTier: "TIER_2",
        availableSupply: 10,
        floorCents: null,
        floorCardSlug: null,
        marketUrl: "https://sorare.com/nba/market",
      },
      {
        playerSlug: "player-b",
        playerName: "Player B",
        teamName: "Team B",
        teamSlug: "team-b",
        conference: "WEST",
        positions: ["basketball_forward"],
        age: 25,
        averageL10: 32,
        qualityTier: "TIER_2",
        availableSupply: 8,
        floorCents: null,
        floorCardSlug: null,
        marketUrl: "https://sorare.com/nba/market",
      },
    ];

    const origFetch = globalThis.fetch;
    try {
      const runMode = async (apiKey: string, concurrency: number): Promise<number> => {
        let active = 0;
        let maxActive = 0;
        globalThis.fetch = vi.fn(async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise((r) => setTimeout(r, 35));
          active -= 1;
          return new Response(JSON.stringify({ data: { searchCards: { hits: [] } } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }) as unknown as typeof fetch;

        const queue = new RateLimitQueue({ maxPerMinute: 45, concurrency, minSpacingMs: 0 });
        const client = new SorareClient(queue);
        client.setApiKey(apiKey);
        await client.priceCraftPlayers(samplePlayers, "limited", "USD");
        return maxActive;
      };

      expect(await runMode("", 1)).toBe(1);
      expect(await runMode("test-api-key", 2)).toBe(2);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("moves an extra to the front when somebody waits for the same answer", async () => {
    let now = 100_000;
    const sent: string[] = [];
    const queue = new RateLimitQueue({ maxPerMinute: 45, concurrency: 1, now: () => now, sleep: async (ms) => void (now += ms) });
    const ask = (name: string, background: boolean) => queue.enqueue(async () => void sent.push(`${name}@${now - 100_000 < 30_000 ? "now" : "later"}`), name, undefined, background);
    // 20 requests use up what extras may take of this minute.
    const first = Array.from({ length: 20 }, (_, i) => ask(`card${i}`, false));
    const extras = ["a", "b", "score"].map((n) => ask(n, true));
    await Promise.all([...first, ask("score", false)]);
    expect(sent.at(-1)).toBe("score@now");
    await Promise.all(extras);
    expect(sent.slice(20)).toEqual(["score@now", "a@later", "b@later"]);
  });

  it("lets background work in only between scans and while budget is left", async () => {
    let now = 100_000;
    const queue = new RateLimitQueue({ maxPerMinute: 4, concurrency: 1, minSpacingMs: 0, now: () => now });
    let quiet = false;
    for (let i = 0; i < 3; i += 1) await queue.enqueue(async () => i);
    const waiting = queue.whenQuiet(1).then(() => {
      quiet = true;
    });
    const tick = () => new Promise((r) => setTimeout(r, 15));
    now += 5_000;
    await tick();
    expect(quiet).toBe(false); // quiet moment, but 3 of 4 requests of this minute are used
    now += 60_000;
    await waiting;
    expect(quiet).toBe(true);
  });
});
