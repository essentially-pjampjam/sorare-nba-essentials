import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GalleryCard, GalleryLiveStatus } from "../shared/types";
import {
  AUTO_GAP_MS,
  confirmScrap,
  createGalleryLive,
  expectScrap,
  notScrapped,
  planAutoRefresh,
  rememberScrapped,
  SETTLE_MS,
  withoutScrapped,
} from "./galleryLive";

const T0 = Date.UTC(2026, 11, 24, 12);
const store: Record<string, unknown> = {};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  for (const k of Object.keys(store)) delete store[k];
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: async (k: string) => (k in store ? { [k]: structuredClone(store[k]) } : {}),
        set: async (items: Record<string, unknown>) => void Object.assign(store, structuredClone(items)),
      },
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup() {
  const env = { open: true, busy: 0, fail: false, user: "me" };
  const loads: Array<{ scope: string; at: number }> = [];
  const said: GalleryLiveStatus[] = [];
  const make = () => {
    const live: ReturnType<typeof createGalleryLive> = createGalleryLive({
      username: async () => env.user,
      isOpen: async () => env.open,
      busyMs: () => env.busy,
      whenQuiet: async () => {},
      load: async (username, scope) => {
        const startedAt = Date.now();
        loads.push({ scope, at: startedAt - T0 });
        if (env.fail) throw new Error("down");
        await live.noteLoaded(username, scope, startedAt);
      },
      announce: (s) => void said.push(s),
    });
    return live;
  };
  return { env, loads, said, make };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("automatic gallery load", () => {
  it("loads once, 10 s after the last of several changes, and only the changed pool", async () => {
    const { loads, said, make } = setup();
    const live = make();
    await live.noteLoaded("me", "all", T0);
    await live.markChanged("set");
    await pass(6000);
    await live.markChanged("set");
    expect(said.at(-1)).toMatchObject({ changed: { set: T0 + 6000 }, updating: true });
    await pass(9000);
    expect(loads).toEqual([]);
    await pass(60_000);
    expect(loads).toEqual([{ scope: "set", at: 6000 + SETTLE_MS }]);
    expect(said.at(-1)).toMatchObject({ changed: {}, updating: false });
    await pass(3_600_000);
    expect(loads).toHaveLength(1);
  });

  it("keeps 2 minutes between automatic loads", async () => {
    const { loads, make } = setup();
    const live = make();
    await live.noteLoaded("me", "all", T0);
    await live.markChanged("set");
    await pass(15_000);
    await live.markChanged("pro");
    await pass(AUTO_GAP_MS * 3);
    expect(loads).toEqual([
      { scope: "set", at: SETTLE_MS },
      { scope: "pro", at: SETTLE_MS + AUTO_GAP_MS },
    ]);
    expect(await live.takeAutoTurn("me")).toBe(true);
    expect(await live.takeAutoTurn("me")).toBe(false);
  });

  it("does not load on top of a load the panel just started by itself", async () => {
    const { loads, make } = setup();
    const live = make();
    await live.noteLoaded("me", "all", T0);
    await live.markChanged("set");
    await pass(SETTLE_MS - 1000);
    expect(await live.takeAutoTurn("me")).toBe(true);
    await pass(AUTO_GAP_MS - 1);
    expect(loads).toEqual([]);
    await pass(1);
    expect(loads).toEqual([{ scope: "set", at: SETTLE_MS - 1000 + AUTO_GAP_MS }]);
  });

  it("does not let a slow older check overwrite the newest status", async () => {
    const { env, said } = setup();
    let release = () => {};
    const slow = new Promise<void>((resolve) => (release = resolve));
    const live = createGalleryLive({
      username: async () => env.user,
      isOpen: () => slow.then(() => true),
      busyMs: () => 0,
      whenQuiet: async () => {},
      load: async () => {},
      announce: (s) => void said.push(s),
    });
    await live.noteLoaded("me", "all", T0);
    const marked = live.markChanged("set");
    await pass(1);
    await live.noteLoaded("me", "all", T0 + 1);
    release();
    await marked;
    expect(said.at(-1)).toMatchObject({ changed: {}, updating: false });
  });

  it("does nothing while closed and loads on the next open, also after a worker restart", async () => {
    const { env, loads, said, make } = setup();
    const live = make();
    await live.noteLoaded("me", "all", T0);
    env.open = false;
    await live.markChanged("set", "pro");
    await pass(3_600_000);
    expect(loads).toEqual([]);
    expect(said.at(-1)?.updating).toBe(false);
    env.open = true;
    await make().check();
    await pass(0);
    expect(loads.map((l) => l.scope)).toEqual(["all"]);
  });

  it("waits for a cooldown or a running load, and drops out when the player refreshed meanwhile", async () => {
    const { env, loads, make } = setup();
    const live = make();
    await live.noteLoaded("me", "all", T0);
    await live.markChanged("set");
    env.busy = 40_000;
    await pass(30_000);
    expect(loads).toEqual([]);
    env.busy = 0;
    await live.noteLoaded("me", "all", Date.now());
    await pass(3_600_000);
    expect(loads).toEqual([]);
  });

  it("a manual load that started before the change does not hide it", async () => {
    const { loads, make } = setup();
    const live = make();
    await live.noteLoaded("me", "all", T0);
    await pass(5000);
    await live.markChanged("set");
    await live.noteLoaded("me", "all", T0 + 1000);
    await pass(SETTLE_MS + 100);
    expect(loads).toHaveLength(1);
  });

  it("stops after three failures and says so, until something changes again", async () => {
    const { env, loads, said, make } = setup();
    const live = make();
    env.fail = true;
    await live.noteLoaded("me", "all", T0);
    await live.markChanged("set");
    await pass(3_600_000);
    expect(loads).toHaveLength(3);
    expect(said.at(-1)).toMatchObject({ changed: { set: T0 }, updating: false });
    await live.markChanged("set");
    await pass(SETTLE_MS);
    expect(loads).toHaveLength(4);
  });

  it("never starts a first load, nor one for another manager's cards", async () => {
    const { env, loads, make } = setup();
    const live = make();
    await live.markChanged("set");
    await live.noteLoaded("friend", "all", T0);
    await live.noteLoaded("me", "all", T0);
    await live.markChanged("set");
    env.user = "friend";
    await pass(3_600_000);
    expect(loads).toEqual([]);
    expect(planAutoRefresh({ username: "me", changedAt: {}, lastAutoAt: 0, failures: 0 }, T0)).toBeNull();
  });
});

describe("scrapped cards", () => {
  const slug = "derrick-white-2026-common-1";
  const card = (s: string) => ({ slug: s }) as GalleryCard;

  it("counts as scrapped only when Set Essence rose by exactly the promised amount", () => {
    expect(expectScrap([slug], 630, 6000)).toBe(true);
    expect(confirmScrap(6000)).toBeNull();
    expect(confirmScrap(6300)).toBeNull();
    expect(confirmScrap(6630)).toEqual([slug]);
    expect(confirmScrap(6630)).toBeNull();
    expectScrap([slug], 630, 6000);
    expect(confirmScrap(6630, Date.now() + 121_000)).toBeNull();
  });

  it("refuses Pro cards, unknown balances and broken lists", () => {
    expect(expectScrap(["luka-doncic-2026-limited-2"], 630, 6000)).toBe(false);
    expect(expectScrap([slug, "x y"], 630, 6000)).toBe(false);
    expect(expectScrap([slug], 630, undefined)).toBe(false);
    expect(expectScrap([], 630, 6000)).toBe(false);
    expect(confirmScrap(6630)).toBeNull();
  });

  it("does not come back from an older or lagging list, but Sorare has the last word later", async () => {
    await rememberScrapped([slug]);
    expect(await notScrapped([slug, "b-common-2"])).toEqual(["b-common-2"]);
    expect(await withoutScrapped([card(slug), card("b")], T0 - 5000)).toEqual([card("b")]);
    expect(await withoutScrapped([card(slug)], T0 + 30_000)).toEqual([]);
    expect(await withoutScrapped([card(slug)], T0 + 90_000)).toEqual([card(slug)]);
  });
});
