import { describe, expect, it, vi } from "vitest";
import { isId, open, randomId, readCookie, readTokens, seal, sessionName, SessionStore, SIGNED_IN_REQUESTS_PER_MINUTE, type SessionStorage, type Tokens } from "./session";

const memory = () => {
  const data = new Map<string, unknown>();
  const storage: SessionStorage = {
    get: async <T>(key: string) => data.get(key) as T | undefined,
    put: async (key, value) => void data.set(key, value),
    deleteAll: async () => data.clear(),
    setAlarm: async () => {},
  };
  return { data, storage };
};
const user = { slug: "pat", nickname: "Pat" };
const login = (over: Partial<Tokens> = {}): Tokens => ({ access: "a1", refresh: "r1", expiresAt: Date.now() + 3_600_000, ...over });
const signedIn = async (tokens: Tokens, refresh = vi.fn<(t: string) => Promise<Tokens | "refused" | null>>(async () => null)) => {
  const { data, storage } = memory();
  const id = randomId();
  const store = new SessionStore(storage, refresh);
  await store.start(id, tokens, user);
  return { id, store, data, refresh };
};

describe("the lock on a login", () => {
  it("opens only with the id in the cookie", async () => {
    const [id, other] = [randomId(), randomId()];
    const box = await seal(id, login());
    expect(atob(box.split(".")[1])).not.toContain("access");
    expect(await open(id, box)).toMatchObject({ access: "a1", refresh: "r1" });
    expect(await open(other, box)).toBeNull();
    expect(await sessionName(id)).not.toContain(id);
  });

  it("knows an id from anything else", () => {
    expect(isId(randomId())).toBe(true);
    for (const bad of [null, undefined, "", "abc", `${"a".repeat(63)}G`]) expect(isId(bad)).toBe(false);
  });
});

describe("a signed-in browser", () => {
  it("answers only the right id, and stores no readable login", async () => {
    const { id, store, data } = await signedIn(login());
    expect(await store.user(id)).toEqual(user);
    expect(await store.user(randomId())).toBeNull();
    expect(await store.access(randomId())).toBeNull();
    expect(await store.access(id)).toEqual({ token: "a1" });
    expect(JSON.stringify([...data.values()])).not.toContain("access");
  });

  it("keeps to Sorare's limit for one manager", async () => {
    const { id, store } = await signedIn(login());
    for (let i = 0; i < SIGNED_IN_REQUESTS_PER_MINUTE; i++) expect(await store.access(id)).toHaveProperty("token");
    expect(await store.access(id)).toHaveProperty("waitMs");
  });

  it("renews an old login once for many requests, and keeps the new one", async () => {
    const refresh = vi.fn(async () => login({ access: "a2", refresh: "r2" }));
    const { id, store } = await signedIn(login({ expiresAt: Date.now() - 1 }), refresh);
    expect(await Promise.all([store.access(id), store.access(id), store.access(id)])).toEqual(Array(3).fill({ token: "a2" }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith("r1");
    // A request that still had the first login gets the new one without asking Sorare again.
    expect(await store.renew(id, "a1")).toEqual({ token: "a2" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("stays signed in when Sorare is down, and signs out when Sorare refuses", async () => {
    const down = await signedIn(login({ expiresAt: 1 }));
    expect(await down.store.access(down.id)).toHaveProperty("waitMs");
    expect(await down.store.user(down.id)).toEqual(user);
    const refused = await signedIn(login({ expiresAt: 1 }), vi.fn(async () => "refused" as const));
    expect(await refused.store.access(refused.id)).toBeNull();
    expect(refused.data.size).toBe(0);
  });

  it("signs out only with the right id", async () => {
    const { id, store, data } = await signedIn(login());
    expect(await store.end(randomId())).toBeNull();
    expect(data.size).toBe(1);
    expect(await store.end(id)).toMatchObject({ refresh: "r1" });
    expect(data.size).toBe(0);
  });
});

it("reads Sorare's token answer and the cookie header", () => {
  expect(readTokens({ access_token: "a", refresh_token: "r", expires_in: 60 }, 1000)).toEqual({ access: "a", refresh: "r", expiresAt: 61_000 });
  for (const bad of [null, "x", {}, { access_token: 1 }]) expect(readTokens(bad, 0)).toBeNull();
  expect(readCookie("a=1; __Host-essentials=xyz; b=2", "__Host-essentials")).toBe("xyz");
  expect(readCookie("x__Host-essentials=no", "__Host-essentials")).toBeNull();
  expect(readCookie(null, "a")).toBeNull();
});
