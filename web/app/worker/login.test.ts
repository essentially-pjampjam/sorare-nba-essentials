import { afterEach, describe, expect, it, vi } from "vitest";
import { exchangeCode, type LoginConfig } from "./login";

const config: LoginConfig = { site: "https://site.test", api: "https://api.test", clientId: "id", secret: "secret", apiKey: null };
const answers = (response: Response) => {
  const send = vi.fn<typeof fetch>(async () => response);
  vi.stubGlobal("fetch", send);
  return send;
};

describe("the end of a sign-in", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("waits when Sorare is busy, instead of failing", async () => {
    answers(new Response("", { status: 429, headers: { "Retry-After": "12" } }));
    expect(await exchangeCode(config, "code", "https://here.test/auth/callback")).toEqual({ waitMs: 12_000 });
    answers(new Response("", { status: 503 }));
    expect(await exchangeCode(config, "code", "https://here.test/auth/callback")).toEqual({ waitMs: 5_000 });
  });

  it("ends when Sorare refuses the code", async () => {
    answers(new Response("", { status: 400 }));
    expect(await exchangeCode(config, "code", "https://here.test/auth/callback")).toBeNull();
  });

  it("sends the API key only when there is one", async () => {
    const without = answers(Response.json({ access_token: "a" }));
    await exchangeCode(config, "code", "x");
    expect(new Headers(without.mock.calls[0][1]?.headers).has("APIKEY")).toBe(false);
    const withKey = answers(Response.json({ access_token: "a" }));
    await exchangeCode({ ...config, apiKey: "k" }, "code", "x");
    expect(new Headers(withKey.mock.calls[0][1]?.headers).get("APIKEY")).toBe("k");
  });
});
