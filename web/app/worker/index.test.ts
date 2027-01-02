import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({ DurableObject: class {} }));
const { default: worker } = await import("./index");
const { SOLO_BOARD_QUERY } = await import("../../../src/shared/soloBoardQuery");

const ORIGIN = "https://site.test";
const ID = "a".repeat(64);
const QUESTION = JSON.stringify({ query: "query ExchangeRates { config { exchangeRate { rates } } }", variables: {} });

const sorare = vi.fn<typeof fetch>();
beforeEach(() => {
  sorare.mockReset().mockImplementation(async () => Response.json({ data: { config: null } }));
  vi.stubGlobal("fetch", sorare);
});

/** `access` is what the session of this browser says; the owner's key is always set. */
function ask(access: unknown, { cookie = `__Host-essentials=${ID}`, body = QUESTION, origin = ORIGIN, renewed = null as unknown } = {}) {
  const env = {
    SORARE_API: "https://api.sorare.test",
    SORARE_API_KEY: "owner-key",
    VISITOR_LIMIT: { limit: async () => ({ success: true }) },
    SESSION: { idFromName: (n: string) => n, get: () => ({ access: async () => access, renew: async () => renewed, pause: async () => {} }) },
  };
  const request = new Request(`${ORIGIN}/api/sorare`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin, Cookie: cookie }, body });
  const fetchHandler = worker.fetch as unknown as (r: Request, e: unknown, c: unknown) => Promise<Response>;
  return fetchHandler(request, env, {});
}

describe("questions to Sorare", () => {
  it("never asks without a login", async () => {
    expect((await ask({ token: "t" }, { cookie: "" })).status).toBe(401);
    expect((await ask(null)).status).toBe(401);
    expect(sorare).not.toHaveBeenCalled();
  });

  it("asks with the visitor's own login, never with the owner's key", async () => {
    expect((await ask({ token: "visitor" })).status).toBe(200);
    const headers = new Headers(sorare.mock.calls[0][1]?.headers);
    expect(headers.get("Authorization")).toBe("Bearer visitor");
    expect(headers.has("APIKEY")).toBe(false);
  });

  it("waits when the visitor's own minute is full", async () => {
    const answer = await ask({ waitMs: 12_000 });
    expect([answer.status, answer.headers.get("Retry-After")]).toEqual([429, "12"]);
    expect(sorare).not.toHaveBeenCalled();
  });

  it("passes on how long Sorare wants a pause", async () => {
    sorare.mockResolvedValue(new Response(null, { status: 429, headers: { "Retry-After": "30" } }));
    const answer = await ask({ token: "visitor" });
    expect([answer.status, answer.headers.get("Retry-After")]).toEqual([429, "30"]);
    expect(sorare).toHaveBeenCalledTimes(1);
  });

  it("keeps the login when Sorare refuses only the own teams", async () => {
    sorare.mockImplementation(async () => Response.json({ errors: [{ message: "Unauthorized" }] }));
    const renewed = { token: "renewed" };
    const answer = await ask({ token: "visitor" }, { body: JSON.stringify({ query: SOLO_BOARD_QUERY }), renewed });
    expect([answer.status, answer.headers.get("Set-Cookie")]).toEqual([403, null]);
    expect(sorare).toHaveBeenCalledTimes(2);
    expect((await ask({ token: "visitor" }, { renewed })).status).toBe(401);
  });

  it("refuses other websites and unknown questions", async () => {
    expect((await ask({ token: "t" }, { origin: "https://other.test" })).status).toBe(403);
    expect((await ask({ token: "t" }, { body: '{"query":"query Other { a }"}' })).status).toBe(400);
    expect(sorare).not.toHaveBeenCalled();
  });
});
