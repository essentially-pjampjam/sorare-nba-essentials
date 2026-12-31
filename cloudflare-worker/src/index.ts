/**
 * Cloudflare Workers + D1 backend for pjampjam's Sorare NBA Essentials.
 *
 * Features:
 * - Official Sorare OAuth2 Code Exchange + Profile Verification fallback -> HMAC-SHA256 signed JWT
 * - Cross-device sync (GET/PUT /api/state) for card tags, non-secret UI preferences, saved rosters & Wrapped progress
 * - Strict anti-bloat guardrails: enum tags only, max 500 tags/user, 64 KB state limit, D1 rate limits
 * - DELETE /api/account removes everything stored for the signed-in manager
 * - Card tags are private: only their owner can read them (GET /api/state)
 */

export interface Env {
  DB: D1Database;
  JWT_SECRET: string;
  MAX_TAGS_PER_USER?: string;
  CHALLENGE_TTL_MINUTES?: string;
  JWT_TTL_DAYS?: string;
  SORARE_OAUTH_CLIENT_ID?: string;
  SORARE_CLIENT_SECRET?: string;
  SORARE_OAUTH_REDIRECT_URI?: string;
}

type CardTag = "keep" | "sell" | "core" | "trade";
const ALLOWED_TAGS = new Set<CardTag>(["keep", "sell", "core", "trade"]);
const RESERVED_CARD_SLUGS = new Set([
  "common",
  "limited",
  "rare",
  "super_rare",
  "super-rare",
  "unique",
  "all",
  "pro",
  "custom",
  "sets",
  "boost",
  "new",
  "sealed",
  "vault",
  "gallery",
  "cards",
  "players",
  "market",
  "auctions",
  "offers",
  "collection",
  "collections",
]);
const ALLOWED_PREF_KEYS = new Set([
  "theme",
  "density",
  "currency",
  "starDisplayMode",
  "launcherPosition",
  "showCardOverlays",
  "showEssenceMilestones",
  "trackDailyTasks",
  "autoOpenOnCraft",
  "autoOpenOnSorare",
  "cutoffReminderEnabled",
  "cutoffReminderMinutesBefore",
  "alertsEnabled",
]);
const USERNAME_RE = /^[a-z0-9_-]{2,40}$/;
const CARD_SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,139}$/i;
const SORARE_GRAPHQL_URL = "https://api.sorare.com/graphql";
const SORARE_OAUTH_TOKEN_URL = "https://api.sorare.com/oauth/token";
const SORARE_LOGIN_USER_AGENT = "sorare-nba-essentials-oauth/3.0";
/** Public: it stands in the address of every sign-in. The secret is only in the Worker's settings. */
const SORARE_PUBLIC_APP_ID = "Qn1aUypGLLagS1id6iIgPGqXbUdc1SXgLpGMpzp6Xl8";
const DEFAULT_OAUTH_REDIRECT_URI =
  "https://kpgngipecnhalbfnjaeikloekcmnnlle.chromiumapp.org/sorare-callback";

function parseRetryAfterSeconds(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  const secs = Number(trimmed);
  if (Number.isFinite(secs) && secs >= 0) return Math.min(300, Math.ceil(secs));
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const delta = Math.ceil((dateMs - Date.now()) / 1000);
    return delta > 0 ? Math.min(300, delta) : 1;
  }
  return null;
}

async function fetchSorareWith429Retry(
  url: string,
  init: RequestInit,
  timeoutMs = 12_000,
): Promise<Response> {
  const headers = new Headers(init.headers ?? {});
  if (!headers.has("User-Agent")) {
    headers.set("User-Agent", SORARE_LOGIN_USER_AGENT);
  }
  const first = await fetch(url, {
    ...init,
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (first.status !== 429) return first;

  const retryAfterSec = parseRetryAfterSeconds(first.headers.get("Retry-After"));
  // Only auto-retry once if the requested delay is short (<= 4s); longer windows should fail fast with Retry-After.
  if (retryAfterSec !== null && retryAfterSec > 4) {
    return first;
  }
  const waitMs = retryAfterSec !== null ? Math.max(500, retryAfterSec * 1000) : 1200;
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  return fetch(url, {
    ...init,
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

async function signJwt(
  payload: Record<string, unknown>,
  secret: string,
  ttlSeconds: number,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const body = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds })),
  );
  const signingInput = `${header}.${body}`;
  const key = await importHmacKey(secret);
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signingInput)),
  );
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

async function verifyJwt(
  token: string,
  secret: string,
): Promise<{ sub: string; uid?: string; iat: number } | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [headerB64, bodyB64, sigB64] = parts;
    const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64))) as {
      alg?: string;
    };
    if (header.alg !== "HS256") return null;

    const key = await importHmacKey(secret);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlDecode(sigB64),
      new TextEncoder().encode(`${headerB64}.${bodyB64}`),
    );
    if (!valid) return null;

    const parsed = JSON.parse(new TextDecoder().decode(base64UrlDecode(bodyB64))) as {
      sub?: string;
      uid?: string;
      iat?: number;
      exp?: number;
    };
    const now = Math.floor(Date.now() / 1000);
    if (!parsed.sub || !parsed.exp || parsed.exp < now) return null;
    return {
      sub: parsed.sub,
      iat: parsed.iat ?? 0,
      ...(typeof parsed.uid === "string" && parsed.uid ? { uid: parsed.uid } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Checks the session token and returns the manager's current username. Usernames can change on
 * Sorare, so accounts with a Sorare user id are looked up by that id, never by the name in the token.
 * A deleted account has no row, so its old tokens stop working.
 */
async function authenticate(
  request: Request,
  env: Env,
): Promise<{ sub: string; uid?: string } | null> {
  const authHeader = request.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const claims = token ? await verifyJwt(token, env.JWT_SECRET) : null;
  if (!claims) return null;
  if (!claims.uid) {
    // Signed in by profile code: the token is only good for the account it was issued to, so it
    // stops working when the account is deleted or the name moves to another Sorare account.
    const row = await env.DB.prepare(
      "SELECT verified_at FROM users WHERE username = ? AND sorare_user_id IS NULL",
    )
      .bind(claims.sub)
      .first<{ verified_at: string }>();
    return row && (claims.iat + 1) * 1000 >= Date.parse(row.verified_at) ? { sub: claims.sub } : null;
  }
  const row = await env.DB.prepare("SELECT username FROM users WHERE sorare_user_id = ?")
    .bind(claims.uid)
    .first<{ username: string }>();
  return row ? { sub: row.username, uid: claims.uid } : null;
}

/** Stores a signed-in manager, also after a username change on Sorare. */
async function upsertOAuthUser(
  db: D1Database,
  user: { username: string; sorareUserId: string; nickname: string | null },
): Promise<void> {
  const { username, sorareUserId, nickname } = user;
  const nowIso = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];

  const nameOwner = await db
    .prepare("SELECT sorare_user_id FROM users WHERE username = ?")
    .bind(username)
    .first<{ sorare_user_id: string | null }>();
  if (nameOwner?.sorare_user_id && nameOwner.sorare_user_id !== sorareUserId) {
    // Someone else used this name before: the new owner must not see or inherit their data.
    statements.push(
      db.prepare("DELETE FROM card_tags WHERE username = ?").bind(username),
      db.prepare("DELETE FROM user_state WHERE username = ?").bind(username),
      db.prepare("DELETE FROM users WHERE username = ?").bind(username),
    );
  }

  const previous = await db
    .prepare("SELECT username FROM users WHERE sorare_user_id = ?")
    .bind(sorareUserId)
    .first<{ username: string }>();
  if (previous && previous.username !== username) {
    statements.push(
      db.prepare("DELETE FROM card_tags WHERE username = ?").bind(username),
      db.prepare("DELETE FROM user_state WHERE user_key = ? OR username = ?").bind(username, username),
      db.prepare("UPDATE card_tags SET username = ? WHERE username = ?").bind(username, previous.username),
      db.prepare("UPDATE user_state SET username = ? WHERE username = ?").bind(username, previous.username),
      db.prepare("DELETE FROM users WHERE username = ?").bind(previous.username),
    );
  }

  statements.push(
    db
      .prepare(
        "INSERT INTO users (username, sorare_user_id, nickname, verified_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(username) DO UPDATE SET verified_at = CASE WHEN users.sorare_user_id IS NULL THEN excluded.verified_at ELSE users.verified_at END, sorare_user_id = excluded.sorare_user_id, nickname = excluded.nickname, updated_at = excluded.updated_at",
      )
      .bind(username, sorareUserId, nickname, nowIso, nowIso),
  );
  await db.batch(statements);
}

function sanitizeCardTagsInput(
  rawTags: Record<string, unknown>,
  maxTags: number,
): { ok: true; entries: Array<[string, CardTag]> } | { ok: false; error: string } {
  const entries = Object.entries(rawTags);
  if (entries.length > maxTags) {
    return { ok: false, error: `Max ${maxTags} tags per manager.` };
  }
  const deduped = new Map<string, CardTag>();
  for (const [slug, rawTag] of entries) {
    const cleanSlug = slug.trim().toLowerCase();
    if (!CARD_SLUG_RE.test(cleanSlug) || RESERVED_CARD_SLUGS.has(cleanSlug)) continue;
    if (typeof rawTag !== "string" || !ALLOWED_TAGS.has(rawTag as CardTag)) {
      return {
        ok: false,
        error: "Invalid tag value. Allowed values: keep, sell, core, trade.",
      };
    }
    deduped.set(cleanSlug, rawTag as CardTag);
  }
  return { ok: true, entries: Array.from(deduped.entries()) };
}

function sanitizePreferencesInput(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!ALLOWED_PREF_KEYS.has(k)) continue;
    if (typeof v === "string" || typeof v === "boolean" || typeof v === "number") {
      out[k] = v;
    }
  }
  return out;
}

function sanitizeArrayCapped(raw: unknown, maxItems: number): unknown[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, maxItems);
}

async function checkRateLimit(
  db: D1Database,
  bucketKey: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const now = Date.now();
  // One statement, so parallel requests cannot slip past the limit.
  const row = await db
    .prepare(
      "INSERT INTO rate_limits (bucket_key, count, reset_at) VALUES (?1, 1, ?2) ON CONFLICT(bucket_key) DO UPDATE SET count = CASE WHEN rate_limits.reset_at <= ?3 THEN 1 ELSE rate_limits.count + 1 END, reset_at = CASE WHEN rate_limits.reset_at <= ?3 THEN excluded.reset_at ELSE rate_limits.reset_at END RETURNING count",
    )
    .bind(bucketKey, now + windowMs, now)
    .first<{ count: number }>();
  const count = row?.count ?? 1;
  // Counters hold IP addresses: old ones are deleted, not kept.
  if (count === 1) await db.prepare("DELETE FROM rate_limits WHERE reset_at <= ?").bind(now).run();
  return count <= limit;
}

const MAX_BODY_BYTES = 1_000_000;

/** The JSON object of a request; anything else (null, a list, too large, broken) counts as empty. */
async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY_BYTES) return {};
  const body = (await request.json().catch(() => null)) as unknown;
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

function generateChallengeCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let suffix = "";
  for (const b of bytes) suffix += alphabet[b % alphabet.length];
  return `SORARE-ESSENTIALS-${suffix}`;
}

async function fetchSorarePublicProfileText(username: string): Promise<string | null> {
  const query = `
    query VerifyManagerProfile($slug: String!) {
      user(slug: $slug) {
        slug
        nickname
        profile {
          status
          clubName
        }
      }
    }
  `;
  try {
    const res = await fetch(SORARE_GRAPHQL_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ query, variables: { slug: username } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as {
      data?: {
        user?: {
          slug?: string | null;
          nickname?: string | null;
          profile?: {
            status?: string | null;
            clubName?: string | null;
          } | null;
        } | null;
      };
    };
    const user = payload.data?.user;
    if (!user) return null;
    const status = user.profile?.status ?? "";
    const clubName = user.profile?.clubName ?? "";
    const nick = user.nickname ?? "";
    return `${status}\n${clubName}\n${nick}`;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "");
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";

    if (request.method === "GET" && path === "/api/health") {
      return json({ ok: true, service: "sorare-nba-essentials-tags" });
    }

    // 1. Start 1-time Sorare Profile Verification Challenge
    if (request.method === "POST" && path === "/api/auth/challenge") {
      const allowed = await checkRateLimit(env.DB, `challenge:${ip}`, 10, 10 * 60_000);
      if (!allowed) return json({ error: "Too many challenge requests. Try again later." }, 429);

      const body = (await readBody(request)) as { username?: string };
      const username = (body.username ?? "").trim().toLowerCase().replace(/^@/, "");
      if (!USERNAME_RE.test(username)) {
        return json({ error: "Invalid Sorare username slug." }, 400);
      }

      const ttlMinutes = Math.max(5, Number(env.CHALLENGE_TTL_MINUTES ?? "15") || 15);
      const now = Date.now();
      const expiresAt = now + ttlMinutes * 60_000;
      const challengeCode = generateChallengeCode();

      await env.DB.prepare("DELETE FROM auth_challenges WHERE expires_at < ?").bind(now).run();
      await env.DB.prepare(
        "INSERT INTO auth_challenges (username, challenge_code, expires_at, created_at) VALUES (?, ?, ?, ?)",
      )
        .bind(username, challengeCode, expiresAt, now)
        .run();

      return json({
        username,
        challengeCode,
        expiresAtIso: new Date(expiresAt).toISOString(),
      });
    }

    // 2. Verify Sorare Profile (status / clubName / nickname) and issue signed JWT
    if (request.method === "POST" && path === "/api/auth/verify") {
      if (!env.JWT_SECRET) {
        return json({ error: "Worker JWT_SECRET is not configured." }, 500);
      }
      const allowed = await checkRateLimit(env.DB, `verify:${ip}`, 12, 10 * 60_000);
      if (!allowed) return json({ error: "Too many verification attempts." }, 429);

      const body = (await readBody(request)) as {
        username?: string;
        challengeCode?: string;
      };
      const username = (body.username ?? "").trim().toLowerCase().replace(/^@/, "");
      const challengeCode = (body.challengeCode ?? "").trim();
      if (!USERNAME_RE.test(username) || !challengeCode) {
        return json({ error: "Username and challengeCode are required." }, 400);
      }

      const row = await env.DB.prepare(
        "SELECT expires_at FROM auth_challenges WHERE username = ? AND challenge_code = ?",
      )
        .bind(username, challengeCode)
        .first<{ expires_at: number }>();

      if (!row || row.expires_at < Date.now()) {
        return json({ error: "Challenge code expired or not found. Generate a new code." }, 400);
      }

      const profileText = await fetchSorarePublicProfileText(username);
      if (!profileText || !profileText.toUpperCase().includes(challengeCode.toUpperCase())) {
        return json(
          {
            error:
              "Challenge code not found in your public Sorare profile (status, club name, or nickname) yet. Save and retry.",
          },
          403,
        );
      }

      // A profile code proves the name, not the Sorare account behind it (names can change hands).
      const owner = await env.DB.prepare("SELECT sorare_user_id FROM users WHERE username = ?")
        .bind(username)
        .first<{ sorare_user_id: string | null }>();
      if (owner?.sorare_user_id) {
        return json({ error: "This name uses Sign in with Sorare. Please sign in that way." }, 409);
      }

      const nowIso = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare("DELETE FROM auth_challenges WHERE username = ?").bind(username),
        env.DB.prepare(
          "INSERT INTO users (username, verified_at, updated_at) VALUES (?, ?, ?) ON CONFLICT(username) DO UPDATE SET updated_at = excluded.updated_at",
        ).bind(username, nowIso, nowIso),
      ]);

      const ttlDays = Math.max(1, Number(env.JWT_TTL_DAYS ?? "30") || 30);
      const token = await signJwt({ sub: username }, env.JWT_SECRET, ttlDays * 86_400);
      return json({ username, token });
    }

    // 2b. Official Sorare OAuth2 Code Exchange -> D1 user upsert + signed JWT
    if (request.method === "POST" && path === "/api/auth/oauth/exchange") {
      if (!env.JWT_SECRET || !env.SORARE_CLIENT_SECRET) {
        return json({ error: "Worker OAuth secrets are not configured." }, 500);
      }
      const allowed = await checkRateLimit(env.DB, `oauth:${ip}`, 15, 10 * 60_000);
      if (!allowed) return json({ error: "Too many OAuth sign-in attempts." }, 429);

      const body = (await readBody(request)) as {
        code?: string;
        redirectUri?: string;
      };
      const code = typeof body.code === "string" ? body.code.trim() : "";
      const redirectUri = typeof body.redirectUri === "string" ? body.redirectUri.trim() : "";
      const expectedRedirect = env.SORARE_OAUTH_REDIRECT_URI ?? DEFAULT_OAUTH_REDIRECT_URI;
      if (!code || redirectUri !== expectedRedirect) {
        return json({ error: "Invalid authorization code or redirect URI mismatch." }, 400);
      }

      const clientId = env.SORARE_OAUTH_CLIENT_ID ?? SORARE_PUBLIC_APP_ID;
      const formBody = new URLSearchParams({
        client_id: clientId,
        client_secret: env.SORARE_CLIENT_SECRET,
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      }).toString();

      let accessToken = "";
      let refreshToken: string | null = null;
      let expiresIn: number | null = null;
      try {
        const tokenRes = await fetchSorareWith429Retry(
          SORARE_OAUTH_TOKEN_URL,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              Accept: "application/json",
            },
            body: formBody,
          },
          12_000,
        );
        if (tokenRes.status === 429) {
          const retrySec = parseRetryAfterSeconds(tokenRes.headers.get("Retry-After")) ?? 30;
          return json(
            {
              error: `Sorare OAuth is temporarily rate-limiting sign-in attempts (429). Wait ~${retrySec}s and click Sign in again.`,
              retryAfterSeconds: retrySec,
            },
            429,
            { "Retry-After": String(retrySec) },
          );
        }
        if (!tokenRes.ok) {
          return json({ error: `Sorare token exchange rejected (${tokenRes.status}).` }, 401);
        }
        const tokenData = (await tokenRes.json()) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
        };
        accessToken = typeof tokenData.access_token === "string" ? tokenData.access_token : "";
        refreshToken =
          typeof tokenData.refresh_token === "string" && tokenData.refresh_token.trim()
            ? tokenData.refresh_token.trim()
            : null;
        expiresIn =
          typeof tokenData.expires_in === "number" && Number.isFinite(tokenData.expires_in) && tokenData.expires_in > 0
            ? Math.floor(tokenData.expires_in)
            : null;
      } catch {
        return json({ error: "Failed to contact Sorare OAuth endpoint." }, 502);
      }
      if (!accessToken) {
        return json({ error: "Sorare OAuth response missing access token." }, 401);
      }

      let slug = "";
      let sorareUserId = "";
      let nickname: string | null = null;
      try {
        const meRes = await fetchSorareWith429Retry(
          SORARE_GRAPHQL_URL,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              query: "query CurrentOAuthUser { currentUser { id slug nickname } }",
            }),
          },
          10_000,
        );
        if (meRes.status === 429) {
          const retrySec = parseRetryAfterSeconds(meRes.headers.get("Retry-After")) ?? 30;
          return json(
            {
              error: `Sorare API rate-limited identity verification (429). Wait ~${retrySec}s and try again.`,
              retryAfterSeconds: retrySec,
            },
            429,
            { "Retry-After": String(retrySec) },
          );
        }
        if (!meRes.ok) {
          return json({ error: "Failed to verify Sorare identity after OAuth." }, 502);
        }
        const meJson = (await meRes.json()) as {
          data?: {
            currentUser?: { id?: string; slug?: string; nickname?: string | null } | null;
          };
        };
        const u = meJson.data?.currentUser;
        if (!u?.slug || !u?.id) {
          return json({ error: "Sorare OAuth account lookup returned empty user." }, 401);
        }
        slug = u.slug.trim().toLowerCase();
        sorareUserId = String(u.id).trim();
        nickname = u.nickname ?? u.slug;
      } catch {
        return json({ error: "Error reading Sorare profile after OAuth." }, 502);
      }
      if (!USERNAME_RE.test(slug)) {
        return json({ error: "Invalid Sorare username slug from OAuth." }, 400);
      }

      await upsertOAuthUser(env.DB, { username: slug, sorareUserId, nickname });

      const ttlDays = Math.max(1, Number(env.JWT_TTL_DAYS ?? "30") || 30);
      const token = await signJwt({ sub: slug, uid: sorareUserId }, env.JWT_SECRET, ttlDays * 86_400);
      return json({
        token,
        username: slug,
        userId: sorareUserId,
        nickname,
        // Returned directly over HTTPS so the extension can seal them locally (never stored in D1).
        sorareAccessToken: accessToken,
        ...(refreshToken ? { sorareRefreshToken: refreshToken } : {}),
        ...(expiresIn !== null ? { sorareExpiresIn: expiresIn } : {}),
      });
    }

    // 2c. Authenticated Sorare OAuth2 Refresh Token Proxy (keeps SORARE_CLIENT_SECRET server-side, stores nothing in D1)
    if (request.method === "POST" && path === "/api/auth/oauth/refresh") {
      if (!env.JWT_SECRET || !env.SORARE_CLIENT_SECRET) {
        return json({ error: "Worker OAuth secrets are not configured." }, 500);
      }
      const claims = await authenticate(request, env);
      if (!claims) {
        return json({ error: "Unauthorized. Sign in with Sorare first." }, 401);
      }
      const allowed = await checkRateLimit(env.DB, `oauth_refresh:${claims.sub}`, 12, 10 * 60_000);
      if (!allowed) return json({ error: "Too many OAuth refresh requests." }, 429);

      const body = (await readBody(request)) as { refreshToken?: string };
      const refreshTokenIn = typeof body.refreshToken === "string" ? body.refreshToken.trim() : "";
      if (!refreshTokenIn) {
        return json({ error: "Missing refreshToken." }, 400);
      }

      const clientId = env.SORARE_OAUTH_CLIENT_ID ?? SORARE_PUBLIC_APP_ID;
      const formBody = new URLSearchParams({
        client_id: clientId,
        client_secret: env.SORARE_CLIENT_SECRET,
        refresh_token: refreshTokenIn,
        grant_type: "refresh_token",
      }).toString();

      try {
        const tokenRes = await fetchSorareWith429Retry(
          SORARE_OAUTH_TOKEN_URL,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              Accept: "application/json",
            },
            body: formBody,
          },
          12_000,
        );
        if (tokenRes.status === 429) {
          const retrySec = parseRetryAfterSeconds(tokenRes.headers.get("Retry-After")) ?? 30;
          return json(
            {
              error: `Sorare OAuth refresh rate-limited (429). Wait ~${retrySec}s.`,
              retryAfterSeconds: retrySec,
            },
            429,
            { "Retry-After": String(retrySec) },
          );
        }
        if (!tokenRes.ok) {
          // 401 signs the manager out, so only when Sorare itself refused the login. Anything else is an outage.
          const refused = tokenRes.status === 400 || tokenRes.status === 401;
          return json({ error: `Sorare token refresh rejected (${tokenRes.status}).` }, refused ? 401 : 502);
        }
        const tokenData = (await tokenRes.json()) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
        };
        const nextAccess = typeof tokenData.access_token === "string" ? tokenData.access_token : "";
        if (!nextAccess) {
          return json({ error: "Sorare refresh response missing access token." }, 502);
        }
        const nextRefresh =
          typeof tokenData.refresh_token === "string" && tokenData.refresh_token.trim()
            ? tokenData.refresh_token.trim()
            : refreshTokenIn;
        const nextExpires =
          typeof tokenData.expires_in === "number" && Number.isFinite(tokenData.expires_in) && tokenData.expires_in > 0
            ? Math.floor(tokenData.expires_in)
            : null;
        return json({
          sorareAccessToken: nextAccess,
          sorareRefreshToken: nextRefresh,
          ...(nextExpires !== null ? { sorareExpiresIn: nextExpires } : {}),
        });
      } catch {
        return json({ error: "Failed to contact Sorare OAuth refresh endpoint." }, 502);
      }
    }

    // 3. Authenticated PUT /api/tags (strict enum + max tags anti-bloat guardrail)
    if (request.method === "PUT" && path === "/api/tags") {
      if (!env.JWT_SECRET) {
        return json({ error: "Worker JWT_SECRET is not configured." }, 500);
      }
      const claims = await authenticate(request, env);
      if (!claims) {
        return json({ error: "Unauthorized. Complete Sorare sign-in first." }, 401);
      }

      const allowed = await checkRateLimit(env.DB, `put:${claims.sub}`, 20, 10 * 60_000);
      if (!allowed) return json({ error: "Rate limit exceeded for tag updates." }, 429);

      const body = (await readBody(request)) as {
        tags?: Record<string, unknown>;
      };
      if (!body.tags || typeof body.tags !== "object" || Array.isArray(body.tags)) {
        return json({ error: "Body must include a tags object." }, 400);
      }

      const maxTags = Math.max(10, Number(env.MAX_TAGS_PER_USER ?? "500") || 500);
      const cleanRes = sanitizeCardTagsInput(body.tags, maxTags);
      if (!cleanRes.ok) return json({ error: cleanRes.error }, 400);
      const sanitized = cleanRes.entries;

      const nowIso = new Date().toISOString();
      const statements: D1PreparedStatement[] = [
        env.DB.prepare("DELETE FROM card_tags WHERE username = ?").bind(claims.sub),
      ];
      // Multi-row INSERT OR REPLACE in chunks of 20 rows (80 bound params < D1's 100-param limit)
      const CHUNK_ROWS = 20;
      for (let i = 0; i < sanitized.length; i += CHUNK_ROWS) {
        const chunk = sanitized.slice(i, i + CHUNK_ROWS);
        const placeholders = chunk.map(() => "(?, ?, ?, ?)").join(", ");
        const binds: string[] = [];
        for (const [slug, tag] of chunk) {
          binds.push(claims.sub, slug, tag, nowIso);
        }
        statements.push(
          env.DB.prepare(
            `INSERT OR REPLACE INTO card_tags (username, card_slug, tag, updated_at) VALUES ${placeholders}`,
          ).bind(...binds),
        );
      }
      await env.DB.batch(statements);

      return json({
        username: claims.sub,
        count: sanitized.length,
        updatedAtIso: nowIso,
      });
    }

    // 3b. Cross-Device Cloud Sync GET / PUT /api/state
    if (path === "/api/state" && (request.method === "GET" || request.method === "PUT")) {
      if (!env.JWT_SECRET) {
        return json({ error: "Worker JWT_SECRET is not configured." }, 500);
      }
      const claims = await authenticate(request, env);
      if (!claims) {
        return json({ error: "Unauthorized. Complete Sorare sign-in first." }, 401);
      }
      const userKey = claims.uid || claims.sub;

      if (request.method === "GET") {
        const tagRows = await env.DB.prepare(
          "SELECT card_slug, tag, updated_at FROM card_tags WHERE username = ?",
        )
          .bind(claims.sub)
          .all<{ card_slug: string; tag: CardTag; updated_at: string }>();

        const tags: Record<string, CardTag> = {};
        let latestUpdated: string | null = null;
        for (const r of tagRows.results ?? []) {
          if (ALLOWED_TAGS.has(r.tag) && !RESERVED_CARD_SLUGS.has(r.card_slug)) {
            tags[r.card_slug] = r.tag;
            if (!latestUpdated || r.updated_at > latestUpdated) {
              latestUpdated = r.updated_at;
            }
          }
        }

        const stateRow = await env.DB.prepare(
          "SELECT preferences_json, saved_rosters_json, pro_progress_json, updated_at FROM user_state WHERE user_key = ? OR username = ? ORDER BY updated_at DESC LIMIT 1",
        )
          .bind(userKey, claims.sub)
          .first<{
            preferences_json: string;
            saved_rosters_json: string;
            pro_progress_json: string;
            updated_at: string;
          }>();

        let preferences: Record<string, unknown> = {};
        let savedRosters: unknown[] = [];
        let proProgressHistory: unknown[] = [];
        if (stateRow) {
          try {
            preferences = sanitizePreferencesInput(JSON.parse(stateRow.preferences_json));
          } catch {
            preferences = {};
          }
          try {
            savedRosters = sanitizeArrayCapped(JSON.parse(stateRow.saved_rosters_json), 25);
          } catch {
            savedRosters = [];
          }
          try {
            proProgressHistory = sanitizeArrayCapped(JSON.parse(stateRow.pro_progress_json), 120);
          } catch {
            proProgressHistory = [];
          }
          if (!latestUpdated || stateRow.updated_at > latestUpdated) {
            latestUpdated = stateRow.updated_at;
          }
        }

        return json({
          username: claims.sub,
          userId: claims.uid ?? null,
          tags,
          preferences,
          savedRosters,
          proProgressHistory,
          updatedAtIso: latestUpdated,
        });
      }

      // PUT /api/state
      const allowed = await checkRateLimit(env.DB, `state:${claims.sub}`, 30, 10 * 60_000);
      if (!allowed) return json({ error: "Rate limit exceeded for cloud sync." }, 429);

      const rawText = await request.text();
      if (rawText.length > 65536) {
        return json({ error: "Sync payload exceeds 64 KB limit." }, 413);
      }

      const body = (() => {
        try {
          return JSON.parse(rawText) as {
            tags?: Record<string, unknown>;
            preferences?: unknown;
            savedRosters?: unknown;
            proProgressHistory?: unknown;
          };
        } catch {
          return null;
        }
      })();
      if (!body || typeof body !== "object") {
        return json({ error: "Invalid JSON payload." }, 400);
      }

      const maxTags = Math.max(10, Number(env.MAX_TAGS_PER_USER ?? "500") || 500);
      const cleanTags = sanitizeCardTagsInput(
        body.tags && typeof body.tags === "object" && !Array.isArray(body.tags) ? body.tags : {},
        maxTags,
      );
      if (!cleanTags.ok) return json({ error: cleanTags.error }, 400);

      const sanitized = cleanTags.entries;
      const tagsObj: Record<string, CardTag> = {};
      for (const [s, t] of sanitized) tagsObj[s] = t;

      const preferences = sanitizePreferencesInput(body.preferences);
      const savedRosters = sanitizeArrayCapped(body.savedRosters, 25);
      const proProgressHistory = sanitizeArrayCapped(body.proProgressHistory, 120);
      const nowIso = new Date().toISOString();

      const statements: D1PreparedStatement[] = [
        env.DB.prepare("DELETE FROM card_tags WHERE username = ?").bind(claims.sub),
      ];
      const CHUNK_ROWS = 20;
      for (let i = 0; i < sanitized.length; i += CHUNK_ROWS) {
        const chunk = sanitized.slice(i, i + CHUNK_ROWS);
        const placeholders = chunk.map(() => "(?, ?, ?, ?)").join(", ");
        const binds: string[] = [];
        for (const [slug, tag] of chunk) {
          binds.push(claims.sub, slug, tag, nowIso);
        }
        statements.push(
          env.DB.prepare(
            `INSERT OR REPLACE INTO card_tags (username, card_slug, tag, updated_at) VALUES ${placeholders}`,
          ).bind(...binds),
        );
      }
      statements.push(
        env.DB.prepare(
          "INSERT OR REPLACE INTO user_state (user_key, username, preferences_json, saved_rosters_json, pro_progress_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        ).bind(
          userKey,
          claims.sub,
          JSON.stringify(preferences),
          JSON.stringify(savedRosters),
          JSON.stringify(proProgressHistory),
          nowIso,
        ),
      );
      await env.DB.batch(statements);

      return json({
        username: claims.sub,
        userId: claims.uid ?? null,
        tags: tagsObj,
        preferences,
        savedRosters,
        proProgressHistory,
        updatedAtIso: nowIso,
      });
    }

    // 4. Delete everything stored for the signed-in manager
    if (request.method === "DELETE" && path === "/api/account") {
      if (!env.JWT_SECRET) {
        return json({ error: "Worker JWT_SECRET is not configured." }, 500);
      }
      const claims = await authenticate(request, env);
      if (!claims) {
        return json({ error: "Unauthorized. Complete Sorare sign-in first." }, 401);
      }
      await env.DB.batch([
        env.DB.prepare("DELETE FROM card_tags WHERE username = ?").bind(claims.sub),
        env.DB.prepare("DELETE FROM user_state WHERE user_key = ? OR username = ?").bind(
          claims.uid || claims.sub,
          claims.sub,
        ),
        env.DB.prepare("DELETE FROM auth_challenges WHERE username = ?").bind(claims.sub),
        env.DB.prepare("DELETE FROM rate_limits WHERE bucket_key IN (?, ?, ?)").bind(
          `put:${claims.sub}`,
          `state:${claims.sub}`,
          `oauth_refresh:${claims.sub}`,
        ),
        env.DB.prepare("DELETE FROM users WHERE username = ?").bind(claims.sub),
      ]);
      return json({ deleted: true });
    }

    return json({ error: "Not found" }, 404);
  },
};
