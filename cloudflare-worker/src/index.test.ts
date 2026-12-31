import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "./index";

/** Real in-memory SQLite with the shipped schema.sql, behind the part of the D1 API the Worker uses. */
function createTestD1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  type Param = string | number | null;
  const makeStatement = (sql: string, params: Param[] = []) => ({
    bind: (...next: Param[]) => makeStatement(sql, next),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => {
      db.prepare(sql).run(...params);
      return { success: true };
    },
  });
  return {
    prepare: (sql: string) => makeStatement(sql),
    batch: async (stmts: Array<{ run: () => Promise<unknown> }>) => {
      db.exec("BEGIN");
      try {
        for (const s of stmts) await s.run();
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    count: (table: string) => Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n),
  };
}

function makeEnv(): Env {
  return {
    DB: createTestD1() as unknown as Env["DB"],
    JWT_SECRET: "test-secret-key-for-hmac-sha256-signing",
    SORARE_CLIENT_SECRET: "test-sorare-oauth-secret",
  };
}

describe("Cloudflare Worker profile verification & tag sync", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("verifies challenge code in profile.status, clubName, or nickname using live Sorare schema (no bio)", async () => {
    const fields: Array<"status" | "clubName" | "nickname"> = ["status", "clubName", "nickname"];

    for (const field of fields) {
      const env = makeEnv();
      const chRes = await worker.fetch(
        new Request("https://worker.example/api/auth/challenge", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.2.3.4" },
          body: JSON.stringify({ username: "pjampjam" }),
        }),
        env,
      );
      expect(chRes.status).toBe(200);
      const chBody = (await chRes.json()) as { username: string; challengeCode: string };
      expect(chBody.challengeCode).toMatch(/^SORARE-ESSENTIALS-[A-Z2-9]{6}$/);

      let sentQuery = "";
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as { query: string };
          sentQuery = parsed.query;
          return new Response(
            JSON.stringify({
              data: {
                user: {
                  slug: "pjampjam",
                  nickname: field === "nickname" ? chBody.challengeCode.toLowerCase() : "pjampjam",
                  profile: {
                    status: field === "status" ? `Verifying ${chBody.challengeCode}` : null,
                    clubName: field === "clubName" ? chBody.challengeCode : "2K FC",
                  },
                },
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }),
      );

      const verifyRes = await worker.fetch(
        new Request("https://worker.example/api/auth/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.2.3.4" },
          body: JSON.stringify({ username: "pjampjam", challengeCode: chBody.challengeCode }),
        }),
        env,
      );
      expect(verifyRes.status).toBe(200);
      expect(sentQuery).toContain("status");
      expect(sentQuery).toContain("clubName");
      expect(sentQuery).not.toContain("bio");

      const verifyBody = (await verifyRes.json()) as { username: string; token: string };
      expect(verifyBody.username).toBe("pjampjam");
      expect(verifyBody.token.split(".")).toHaveLength(3);

      // Use issued JWT to PUT tags and read them back; nobody else can
      const putRes = await worker.fetch(
        new Request("https://worker.example/api/tags", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${verifyBody.token}`,
          },
          body: JSON.stringify({
            tags: {
              "lebron-james-2026-limited-1": "core",
              "jayson-tatum-2026-limited-2": "sell",
            },
          }),
        }),
        env,
      );
      expect(putRes.status).toBe(200);

      const getRes = await worker.fetch(
        new Request("https://worker.example/api/state", {
          headers: { Authorization: `Bearer ${verifyBody.token}` },
        }),
        env,
      );
      expect(getRes.status).toBe(200);
      const publicRes = await worker.fetch(
        new Request("https://worker.example/api/tags/pjampjam"),
        env,
      );
      expect(publicRes.status).toBe(404);
      const getBody = (await getRes.json()) as { tags: Record<string, string> };
      expect(getBody.tags).toEqual({
        "lebron-james-2026-limited-1": "core",
        "jayson-tatum-2026-limited-2": "sell",
      });
    }
  });

  it("returns 403 with CORS headers when Sorare returns User not found or fetch throws", async () => {
    const env = makeEnv();
    const chRes = await worker.fetch(
      new Request("https://worker.example/api/auth/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "5.6.7.8" },
        body: JSON.stringify({ username: "ghost-user" }),
      }),
      env,
    );
    const { challengeCode } = (await chRes.json()) as { challengeCode: string };

    // Case 1: Sorare returns GraphQL NOT_FOUND error (data.user absent)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ errors: [{ message: "User(slug=ghost-user) not found" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const notFoundRes = await worker.fetch(
      new Request("https://worker.example/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "5.6.7.8" },
        body: JSON.stringify({ username: "ghost-user", challengeCode }),
      }),
      env,
    );
    expect(notFoundRes.status).toBe(403);
    expect(notFoundRes.headers.get("Access-Control-Allow-Origin")).toBe("*");

    // Case 2: Sorare fetch rejects with network/timeout error
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("Network timeout");
      }),
    );
    const netErrRes = await worker.fetch(
      new Request("https://worker.example/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "5.6.7.8" },
        body: JSON.stringify({ username: "ghost-user", challengeCode }),
      }),
      env,
    );
    expect(netErrRes.status).toBe(403);
    expect(netErrRes.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("exchanges Sorare OAuth code, verifies currentUser, and round-trips cross-device GET/PUT /api/state", async () => {
    const env = makeEnv();

    // Reject redirect URI mismatch before touching Sorare
    const badRedirectRes = await worker.fetch(
      new Request("https://worker.example/api/auth/oauth/exchange", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "9.9.9.9" },
        body: JSON.stringify({
          code: "auth-code-123",
          redirectUri: "https://evil.example/callback",
        }),
      }),
      env,
    );
    expect(badRedirectRes.status).toBe(400);

    // Valid OAuth exchange -> Sorare token + GraphQL currentUser
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: RequestInfo | URL) => {
        const u = String(url);
        if (u.includes("/oauth/token")) {
          return new Response(
            JSON.stringify({ access_token: "sorare_access_tok_abc" }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              currentUser: {
                id: "User:sorare-uid-777",
                slug: "pjampjam",
                nickname: "pjampjam",
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    const exchangeRes = await worker.fetch(
      new Request("https://worker.example/api/auth/oauth/exchange", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "9.9.9.9" },
        body: JSON.stringify({
          code: "auth-code-123",
          redirectUri: "https://kpgngipecnhalbfnjaeikloekcmnnlle.chromiumapp.org/sorare-callback",
        }),
      }),
      env,
    );
    expect(exchangeRes.status).toBe(200);
    const exBody = (await exchangeRes.json()) as {
      token: string;
      username: string;
      userId: string;
    };
    expect(exBody.username).toBe("pjampjam");
    expect(exBody.userId).toBe("User:sorare-uid-777");

    // Push full state via PUT /api/state (including disallowed secret key + reserved slug that must be stripped)
    const putStateRes = await worker.fetch(
      new Request("https://worker.example/api/state", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${exBody.token}`,
        },
        body: JSON.stringify({
          tags: {
            "brook-lopez-2025-limited-109": "keep",
            limited: "sell",
          },
          preferences: {
            theme: "midnight_slate",
            starDisplayMode: "constellation",
            launcherPosition: "header",
            sorareApiKey: "SHOULD_BE_STRIPPED",
          },
          savedRosters: [
            {
              id: "r1",
              name: "Main Contender",
              formatLabel: "Contender 11",
              cardSlugs: ["a", "b", "c", "d", "e"],
              playerNames: ["A", "B", "C", "D", "E"],
              projectedTotal: 150,
              createdAtMs: 123456,
            },
          ],
          proProgressHistory: [
            {
              fixtureSlug: "nba-gw-12",
              fixtureName: "GW 12",
              lineupId: "l1",
              lineupName: "Contender",
              leaderboardSlug: "nba_limited_in_season_contender",
              rank: 25,
              score: 162,
              totalEntries: 1000,
              recordedAtMs: 999999,
            },
          ],
        }),
      }),
      env,
    );
    expect(putStateRes.status).toBe(200);

    // Pull full state back from another device via GET /api/state
    const getStateRes = await worker.fetch(
      new Request("https://worker.example/api/state", {
        method: "GET",
        headers: { Authorization: `Bearer ${exBody.token}` },
      }),
      env,
    );
    expect(getStateRes.status).toBe(200);
    const pulled = (await getStateRes.json()) as {
      username: string;
      userId: string;
      tags: Record<string, string>;
      preferences: Record<string, unknown>;
      savedRosters: Array<{ name: string }>;
      proProgressHistory: Array<{ fixtureSlug: string }>;
    };
    expect(pulled.username).toBe("pjampjam");
    expect(pulled.userId).toBe("User:sorare-uid-777");
    expect(pulled.tags).toEqual({ "brook-lopez-2025-limited-109": "keep" });
    expect(pulled.preferences).toEqual({
      theme: "midnight_slate",
      starDisplayMode: "constellation",
      launcherPosition: "header",
    });
    expect(pulled.savedRosters).toHaveLength(1);
    expect(pulled.proProgressHistory).toHaveLength(1);
  });

  it("answers 401 to a token refresh only when Sorare refused the login, not when Sorare is down", async () => {
    const env = makeEnv();
    let refreshStatus = 200;
    const reply = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(init?.body).includes("grant_type=refresh_token")) return reply({}, refreshStatus);
        if (String(url).includes("/oauth/token")) return reply({ access_token: "access", refresh_token: "refresh" });
        return reply({ data: { currentUser: { id: "User:1", slug: "pjampjam", nickname: "pjampjam" } } });
      }),
    );
    const post = (path: string, body: unknown, token?: string) =>
      worker.fetch(
        new Request(`https://worker.example${path}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "CF-Connecting-IP": "9.9.9.9",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(body),
        }),
        env,
      );
    const signIn = await post("/api/auth/oauth/exchange", {
      code: "auth-code-123",
      redirectUri: "https://kpgngipecnhalbfnjaeikloekcmnnlle.chromiumapp.org/sorare-callback",
    });
    const { token } = (await signIn.json()) as { token: string };
    const answers: Record<number, number> = {};
    for (const status of [400, 401, 403, 500, 503, 200]) {
      refreshStatus = status; // 200 here comes without an access token
      answers[status] = (await post("/api/auth/oauth/refresh", { refreshToken: "refresh" }, token)).status;
    }
    expect(answers).toEqual({ 400: 401, 401: 401, 403: 502, 500: 502, 503: 502, 200: 502 });
  });

  describe("limits and bodies", () => {
    const challenge = (env: Env, ip: string, body: string) =>
      worker.fetch(
        new Request("https://worker.example/api/auth/challenge", { method: "POST", headers: { "CF-Connecting-IP": ip }, body }),
        env,
      );

    it("limits by address and deletes old counters", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        const env = makeEnv();
        const body = JSON.stringify({ username: "someone" });
        const codes = [];
        for (let i = 0; i < 11; i += 1) codes.push((await challenge(env, "1.1.1.1", body)).status);
        expect(codes).toEqual([...Array(10).fill(200), 429]);
        vi.setSystemTime(Date.now() + 11 * 60_000);
        expect((await challenge(env, "2.2.2.2", body)).status).toBe(200);
        expect((env.DB as unknown as { count: (t: string) => number }).count("rate_limits")).toBe(1);
        expect((await challenge(env, "1.1.1.1", body)).status).toBe(200);
      } finally {
        vi.useRealTimers();
      }
    });

    it("answers a clean 400 for a body that is no object", async () => {
      for (const body of ["null", "[]", "3", "{"]) expect((await challenge(makeEnv(), "1.1.1.1", body)).status).toBe(400);
    });
  });

  describe("username changes and account deletion", () => {
    async function signIn(env: Env, id: string, slug: string) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: RequestInfo | URL) =>
          Response.json(
            String(url).includes("/oauth/token")
              ? { access_token: "tok" }
              : { data: { currentUser: { id, slug, nickname: slug } } },
          ),
        ),
      );
      const res = await worker.fetch(
        new Request("https://worker.example/api/auth/oauth/exchange", {
          method: "POST",
          body: JSON.stringify({
            code: "c",
            redirectUri: "https://kpgngipecnhalbfnjaeikloekcmnnlle.chromiumapp.org/sorare-callback",
          }),
        }),
        env,
      );
      expect(res.status).toBe(200);
      return ((await res.json()) as { token: string }).token;
    }
    const call = (env: Env, token: string, method: string, path: string, body?: unknown) =>
      worker.fetch(
        new Request(`https://worker.example${path}`, {
          method,
          headers: { Authorization: `Bearer ${token}` },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
        env,
      );
    const readTags = async (env: Env, token: string) =>
      ((await (await call(env, token, "GET", "/api/state")).json()) as { tags: unknown }).tags;
    const tags = { "brook-lopez-2025-limited-109": "keep" };

    it("keeps the data of a manager who changed their Sorare username", async () => {
      const env = makeEnv();
      const oldToken = await signIn(env, "User:1", "old-name");
      await call(env, oldToken, "PUT", "/api/state", { tags });
      const newToken = await signIn(env, "User:1", "new-name");
      expect(await readTags(env, newToken)).toEqual(tags);
      // The other device still has the old token: same account, same data.
      expect(await readTags(env, oldToken)).toEqual(tags);
    });

    it("never shows old data to a new owner of the same username", async () => {
      const env = makeEnv();
      const first = await signIn(env, "User:1", "shared-name");
      await call(env, first, "PUT", "/api/state", { tags, savedRosters: [{ id: "r1" }] });
      const second = await signIn(env, "User:2", "shared-name");
      const body = (await (await call(env, second, "GET", "/api/state")).json()) as {
        tags: unknown;
        savedRosters: unknown[];
      };
      expect(body.tags).toEqual({});
      expect(body.savedRosters).toEqual([]);
      expect((await call(env, first, "GET", "/api/state")).status).toBe(401);
    });

    it("does not open an account made with Sorare sign-in to a profile-code sign-in", async () => {
      const env = makeEnv();
      const verify = async () => {
        const post = (path: string, body: unknown) =>
          worker.fetch(
            new Request(`https://worker.example${path}`, { method: "POST", body: JSON.stringify(body) }),
            env,
          );
        const { challengeCode } = (await (
          await post("/api/auth/challenge", { username: "shared-name" })
        ).json()) as { challengeCode: string };
        vi.stubGlobal(
          "fetch",
          vi.fn(async () =>
            Response.json({ data: { user: { slug: "shared-name", profile: { status: challengeCode } } } }),
          ),
        );
        return post("/api/auth/verify", { username: "shared-name", challengeCode });
      };
      const early = (await (await verify()).json()) as { token: string };
      const first = await signIn(env, "User:1", "shared-name");
      await call(env, first, "PUT", "/api/state", { tags });
      expect((await verify()).status).toBe(409);
      expect((await call(env, early.token, "GET", "/api/state")).status).toBe(401);
      expect(await readTags(env, first)).toEqual(tags);
    });

    it("deletes everything stored for the account and nothing of others", async () => {
      const env = makeEnv();
      const a = await signIn(env, "User:1", "aaa");
      const b = await signIn(env, "User:2", "bbb");
      await call(env, a, "PUT", "/api/state", { tags });
      await call(env, b, "PUT", "/api/state", { tags });
      expect((await call(env, "bad-token", "DELETE", "/api/account")).status).toBe(401);
      expect((await call(env, a, "DELETE", "/api/account")).status).toBe(200);
      expect((await call(env, a, "GET", "/api/state")).status).toBe(401);
      expect(await readTags(env, b)).toEqual(tags);
      const db = env.DB as unknown as { count: (t: string) => number };
      expect([db.count("users"), db.count("card_tags"), db.count("user_state")]).toEqual([1, 1, 1]);
    });
  });
});
