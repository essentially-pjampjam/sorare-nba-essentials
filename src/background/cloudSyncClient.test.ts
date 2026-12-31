import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EncryptedSecret } from "./secretStore";

vi.mock("./secretStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./secretStore")>();
  return {
    ...actual,
    sealForStorage: vi.fn(async (plain: string): Promise<EncryptedSecret | string> => {
      if (!plain) return "";
      return {
        v: 1,
        iv: "test-iv-b64",
        ct: btoa(plain),
      };
    }),
    decryptSecret: vi.fn(async (secret: EncryptedSecret): Promise<string> => {
      if (secret.iv === "bad-iv") return "";
      return atob(secret.ct);
    }),
  };
});

import {
  clearCloudSession,
  loadCloudJwt,
  loadSorareOAuthAccessToken,
  loginWithSorareOAuth,
  pullCloudSyncState,
  pushCloudSyncState,
  refreshSorareOAuthAccessToken,
  saveCloudJwt,
  saveSorareOAuthTokens,
} from "./cloudSyncClient";
import { RateLimitQueue } from "./rateLimitQueue";
import { SorareClient } from "./sorareClient";

describe("cloudSyncClient encrypted JWT & OAuth flow", () => {
  const store = new Map<string, unknown>();
  const origChrome = (globalThis as { chrome?: unknown }).chrome;
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    store.clear();
    (globalThis as { chrome?: unknown }).chrome = {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: store.get(key) })),
          set: vi.fn(async (obj: Record<string, unknown>) => {
            for (const [k, v] of Object.entries(obj)) store.set(k, v);
          }),
          remove: vi.fn(async (key: string) => {
            store.delete(key);
          }),
        },
      },
      identity: {
        getRedirectURL: vi.fn(
          (path: string) => `https://kpgngipecnhalbfnjaeikloekcmnnlle.chromiumapp.org/${path}`,
        ),
        launchWebAuthFlow: vi.fn(async ({ url }: { url: string }) => {
          const parsed = new URL(url);
          const state = parsed.searchParams.get("state") ?? "";
          return `https://kpgngipecnhalbfnjaeikloekcmnnlle.chromiumapp.org/sorare-callback?code=auth-code-123&state=${state}`;
        }),
      },
    };
  });

  afterEach(() => {
    (globalThis as { chrome?: unknown }).chrome = origChrome;
    globalThis.fetch = origFetch;
    vi.clearAllMocks();
  });

  it("saves and decrypts an EncryptedSecret object JWT in chrome.storage.local", async () => {
    await saveCloudJwt("header.payload.sig");
    const rawStored = store.get("jamassist_cloud_jwt_v1");
    expect(typeof rawStored).toBe("object");
    expect(rawStored).toMatchObject({ v: 1, iv: "test-iv-b64" });

    const loaded = await loadCloudJwt();
    expect(loaded).toBe("header.payload.sig");
  });

  it("returns plain string JWT fallback and null for empty/corrupt values", async () => {
    store.set("jamassist_cloud_jwt_v1", "plain.jwt.token");
    expect(await loadCloudJwt()).toBe("plain.jwt.token");

    store.set("jamassist_cloud_jwt_v1", { v: 1, iv: "bad-iv", ct: "AAAA" });
    expect(await loadCloudJwt()).toBeNull();

    store.set("jamassist_cloud_jwt_v1", 12345);
    expect(await loadCloudJwt()).toBeNull();

    await clearCloudSession();
    expect(await loadCloudJwt()).toBeNull();
  });

  it("never sends a Sorare login to another server", async () => {
    await expect(loginWithSorareOAuth("https://evil.example.workers.dev")).rejects.toThrow(/built-in server/);
    expect(await refreshSorareOAuthAccessToken("https://evil.example.workers.dev")).toEqual({ status: "rejected" });
  });

  it("completes loginWithSorareOAuth then pullCloudSyncState and pushCloudSyncState with encrypted JWT", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/auth/oauth/exchange")) {
        return new Response(
          JSON.stringify({
            token: "oauth.jwt.token",
            username: "pjampjam",
            userId: "user-42",
            nickname: "pjampjam",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/state") && init?.method === "GET") {
        expect((init.headers as Record<string, string>)?.Authorization).toBe(
          "Bearer oauth.jwt.token",
        );
        return new Response(
          JSON.stringify({
            username: "pjampjam",
            userId: "user-42",
            tags: { "nikola-jokic-2025-limited-1": "core" },
            preferences: { theme: "obsidian_gray" },
            savedRosters: [],
            proProgressHistory: [],
            updatedAtIso: "2026-11-24T00:00:00.000Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/state") && init?.method === "PUT") {
        expect((init.headers as Record<string, string>)?.Authorization).toBe(
          "Bearer oauth.jwt.token",
        );
        return new Response(
          JSON.stringify({
            username: "pjampjam",
            userId: "user-42",
            tags: { "nikola-jokic-2025-limited-1": "core" },
            preferences: { theme: "obsidian_gray" },
            savedRosters: [],
            proProgressHistory: [],
            updatedAtIso: "2026-11-24T01:00:00.000Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const workerUrl = "https://sorare-nba-essentials-tags.pps-essentials.workers.dev";
    const loginRes = await loginWithSorareOAuth(workerUrl);
    expect(loginRes).toEqual({
      username: "pjampjam",
      userId: "user-42",
      nickname: "pjampjam",
      verified: true,
    });

    const pulled = await pullCloudSyncState(workerUrl);
    expect(pulled.tags).toEqual({ "nikola-jokic-2025-limited-1": "core" });

    const pushed = await pushCloudSyncState(workerUrl, {
      tags: pulled.tags,
      preferences: pulled.preferences,
      savedRosters: [],
      proProgressHistory: [],
    });
    expect(pushed.updatedAtIso).toBe("2026-11-24T01:00:00.000Z");
  });

  it("clears JWT and throws clear message on 401 session expiry", async () => {
    await saveCloudJwt("expired.jwt.token");
    globalThis.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
    ) as unknown as typeof fetch;

    await expect(
      pullCloudSyncState("https://sorare-nba-essentials-tags.pps-essentials.workers.dev"),
    ).rejects.toThrow(/session expired/i);
    expect(await loadCloudJwt()).toBeNull();
  });

  it("surfaces actionable 429 message on OAuth rate limit and seals Sorare OAuth tokens on success", async () => {
    const workerUrl = "https://sorare-nba-essentials-tags.pps-essentials.workers.dev";
    globalThis.fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: "Sorare OAuth is temporarily rate-limiting sign-in attempts (429). Wait ~25s and click Sign in again.",
            retryAfterSeconds: 25,
          }),
          { status: 429, headers: { "Content-Type": "application/json", "Retry-After": "25" } },
        ),
    ) as unknown as typeof fetch;

    await expect(loginWithSorareOAuth(workerUrl)).rejects.toThrow(/Wait ~25s/i);

    // On 200 with sorareAccessToken, seals it locally and clears it on clearCloudSession()
    globalThis.fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            token: "oauth.jwt.token",
            username: "pjampjam",
            userId: "user-42",
            sorareAccessToken: "sorare-bearer-xyz",
            sorareRefreshToken: "sorare-refresh-abc",
            sorareExpiresIn: 7200,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    ) as unknown as typeof fetch;

    await loginWithSorareOAuth(workerUrl);
    expect(await loadSorareOAuthAccessToken(workerUrl)).toBe("sorare-bearer-xyz");
    expect(typeof store.get("jamassist_sorare_oauth_v1")).toBe("object");

    await clearCloudSession();
    expect(await loadSorareOAuthAccessToken(workerUrl)).toBeNull();
  });

  it("SorareClient sends OAuth Bearer when no API key is set and falls back cleanly on HTTP 401", async () => {
    const queue = new RateLimitQueue({ maxPerMinute: 100, minSpacingMs: 0 });
    const client = new SorareClient(queue);
    const seenHeaders: Array<Record<string, string>> = [];
    let call = 0;
    globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      call += 1;
      seenHeaders.push((init?.headers as Record<string, string>) ?? {});
      if (call === 1) {
        return new Response("Unauthorized", { status: 401 });
      }
      return new Response(JSON.stringify({ data: { ok: true } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    let invalidated = false;
    client.setOAuthToken("stale-bearer", {
      onRefresh: async () => null,
      onInvalidated: () => {
        invalidated = true;
      },
    });
    expect(client.getAuthTier()).toBe("oauth");
    expect(client.hasElevatedAuth()).toBe(true);

    const data = await client.postGraphQL<{ ok: boolean }>("query { ok }", {});
    expect(data.ok).toBe(true);
    expect(seenHeaders[0].Authorization).toBe("Bearer stale-bearer");
    expect(seenHeaders[1].Authorization).toBeUndefined();
    expect(invalidated).toBe(true);
    expect(client.getAuthTier()).toBe("public");
  });

  it("loadSorareOAuthAccessToken keeps a still-valid token when proactive refresh transiently fails", async () => {
    await saveCloudJwt("cloud-jwt");
    await saveSorareOAuthTokens({
      accessToken: "still-valid-token",
      refreshToken: "refresh-abc",
      expiresAtMs: Date.now() + 60_000, // Within 2m proactive window, not yet expired
    });
    globalThis.fetch = vi.fn(async () => new Response("rate limited", { status: 429 })) as unknown as typeof fetch;

    const tok = await loadSorareOAuthAccessToken("https://sorare-nba-essentials-tags.pps-essentials.workers.dev");
    expect(tok).toBe("still-valid-token");
  });

  it("keeps the login on a server fault, pauses new tries, and signs out only on a real refusal", async () => {
    const workerUrl = "https://sorare-nba-essentials-tags.pps-essentials.workers.dev";
    const signIn = async () => {
      await saveCloudJwt("cloud-jwt");
      await saveSorareOAuthTokens({ accessToken: "old", refreshToken: "r", expiresAtMs: Date.now() - 1 });
    };
    const answer = (error: string) =>
      vi.fn(async () => new Response(JSON.stringify({ error }), { status: 401 })) as unknown as typeof fetch;
    const onRejected = vi.fn();

    await signIn();
    globalThis.fetch = answer("Sorare token refresh rejected (503).");
    expect(await loadSorareOAuthAccessToken(workerUrl, onRejected)).toBeNull();
    expect(await refreshSorareOAuthAccessToken(workerUrl)).toEqual({ status: "temporary" });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(store.has("jamassist_sorare_oauth_v1")).toBe(true);
    expect(onRejected).not.toHaveBeenCalled();

    await signIn();
    globalThis.fetch = answer("Sorare token refresh rejected (400).");
    expect(await loadSorareOAuthAccessToken(workerUrl, onRejected)).toBeNull();
    expect(store.has("jamassist_sorare_oauth_v1")).toBe(false);
    expect(onRejected).toHaveBeenCalledTimes(1);
  });

  it("does not let an action wait longer than 5 seconds for a silent server", async () => {
    await saveCloudJwt("cloud-jwt");
    await saveSorareOAuthTokens({ accessToken: "old", refreshToken: "r", expiresAtMs: Date.now() - 1 });
    let finish: (r: Response) => void = () => {};
    globalThis.fetch = vi.fn(() => new Promise<Response>((resolve) => (finish = resolve))) as unknown as typeof fetch;
    vi.useFakeTimers();
    const first = loadSorareOAuthAccessToken("https://sorare-nba-essentials-tags.pps-essentials.workers.dev");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await first).toBeNull();
    expect(await loadSorareOAuthAccessToken("https://sorare-nba-essentials-tags.pps-essentials.workers.dev")).toBeNull();
    vi.useRealTimers();
    // The late answer is still used.
    finish(new Response(JSON.stringify({ sorareAccessToken: "new", sorareExpiresIn: 3600 }), { status: 200 }));
    await vi.waitFor(async () => expect(await loadSorareOAuthAccessToken("https://sorare-nba-essentials-tags.pps-essentials.workers.dev")).toBe("new"));
  });

  it("shortens the lineup history so an upload fits in the server's limit", async () => {
    await saveCloudJwt("cloud-jwt");
    let body = "";
    globalThis.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      body = String(init?.body);
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const tags = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`some-long-player-name-${i}-${"x".repeat(60)}`, "keep" as const]));
    const history = Array.from({ length: 120 }, (_, i) => ({
      lineupId: `So5Lineup:${i}-${"0".repeat(30)}`,
      fixtureSlug: "nba-21-23-nov-2026",
      leaderboardSlug: "nba-21-23-nov-2026-nba_limited_in_season_champion",
      leaderboardName: "Limited In Season Champion",
      rank: i,
      score: 200,
      totalEntries: 1000,
      paidPlaces: 300,
      cashPlaces: 50,
      updatedAt: 1_766_000_000_000 - i,
    }));
    await pushCloudSyncState("https://w.example", { tags, preferences: {}, savedRosters: [], proProgressHistory: history });
    const sent = JSON.parse(body) as { tags: object; proProgressHistory: Array<{ rank: number }> };
    expect(body.length).toBeLessThanOrEqual(65_536);
    expect(Object.keys(sent.tags)).toHaveLength(500);
    expect(sent.proProgressHistory.length).toBeGreaterThan(0);
    expect(sent.proProgressHistory.length).toBeLessThan(120);
    expect(sent.proProgressHistory[0].rank).toBe(0);
  });

  it("SorareClient refreshes OAuth Bearer when GraphQL returns HTTP 200 Unauthorized error", async () => {
    const queue = new RateLimitQueue({ maxPerMinute: 100, minSpacingMs: 0 });
    const client = new SorareClient(queue);
    const seenHeaders: Array<Record<string, string>> = [];
    let call = 0;
    globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      call += 1;
      seenHeaders.push((init?.headers as Record<string, string>) ?? {});
      if (call === 1) {
        return new Response(JSON.stringify({ errors: [{ message: "Unauthorized: invalid token" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ data: { ok: true } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    client.setOAuthToken("expired-bearer", {
      onRefresh: async () => "fresh-bearer",
    });

    const data = await client.postGraphQL<{ ok: boolean }>("query { ok }", {});
    expect(data.ok).toBe(true);
    expect(seenHeaders[0].Authorization).toBe("Bearer expired-bearer");
    expect(seenHeaders[1].Authorization).toBe("Bearer fresh-bearer");
    expect(client.getAuthTier()).toBe("oauth");
  });
});
