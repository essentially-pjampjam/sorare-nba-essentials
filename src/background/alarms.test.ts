import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAlarm, ensureAlarm } from "./alarms";
import { createSerialQueue } from "./serialQueue";

describe("ensureAlarm", () => {
  const origChrome = (globalThis as { chrome?: unknown }).chrome;
  const alarms = new Map<string, { periodInMinutes?: number }>();
  const create = vi.fn(async (name: string, info: { periodInMinutes: number }) => {
    alarms.set(name, info);
  });

  beforeEach(() => {
    alarms.clear();
    create.mockClear();
    (globalThis as { chrome?: unknown }).chrome = {
      alarms: { get: async (n: string) => alarms.get(n), create, clear: async (n: string) => alarms.delete(n) },
    };
  });
  afterEach(() => {
    (globalThis as { chrome?: unknown }).chrome = origChrome;
  });

  it("does not restart an alarm that already runs, however often the worker starts", async () => {
    await ensureAlarm("update", 1440);
    await ensureAlarm("update", 1440);
    await Promise.all([ensureAlarm("update", 1440), ensureAlarm("update", 1440)]);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("creates it again when the period changed or it was cleared", async () => {
    await ensureAlarm("a", 15);
    await ensureAlarm("a", 30);
    expect(alarms.get("a")?.periodInMinutes).toBe(30);
    // Order is kept: the clear requested last wins.
    await Promise.all([ensureAlarm("a", 30), clearAlarm("a")]);
    expect(alarms.has("a")).toBe(false);
  });
});

describe("createSerialQueue", () => {
  it("runs jobs one after another and goes on after a failure", async () => {
    const enqueue = createSerialQueue();
    let value = 0;
    const add = () =>
      enqueue(async () => {
        const read = value;
        await new Promise((r) => setTimeout(r, 1));
        value = read + 1;
      });
    const failed = enqueue(() => Promise.reject(new Error("x")));
    const all = Promise.all([add(), add(), add()]);
    await expect(failed).rejects.toThrow("x");
    await all;
    expect(value).toBe(3);
  });
});
