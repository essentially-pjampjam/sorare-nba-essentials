import { DurableObject } from "cloudflare:workers";
import { KEY_REQUESTS_PER_MINUTE, NO_REQUESTS, SHARED_REQUESTS_PER_MINUTE, takeTurn, visitorKey, type PaceState } from "./pace";
import { authorizeUrl, exchangeCode, pauseOf, refreshWith, revoke, whoIs, type LoginConfig } from "./login";
import { checkSorareRequest, MAX_BODY_BYTES, MAX_SIGNED_IN_BODY_BYTES, type SorareRequest } from "./query";
import { isId, randomId, readCookie, SESSION_DAYS, sessionName, SessionStore, type SessionUser, type Tokens } from "./session";

const SESSION_COOKIE = "__Host-essentials";
const STATE_COOKIE = "__Host-essentials-login";
const MAX_ANSWER_BYTES = 6_000_000;

/** The owner's own Sorare API key. Optional: `wrangler secret put SORARE_API_KEY`. It never leaves the server. */
const apiKeyOf = (env: Env): string | null => (env as Env & { SORARE_API_KEY?: string }).SORARE_API_KEY?.trim() || null;
const sharedLimit = (env: Env): number => (apiKeyOf(env) ? KEY_REQUESTS_PER_MINUTE : SHARED_REQUESTS_PER_MINUTE);

/** One counter for all visitors: Sorare sees the website as one caller. */
export class SorarePace extends DurableObject<Env> {
  // Visitors are told apart by a scrambled address that is forgotten after a minute.
  private readonly salt = crypto.randomUUID();
  private state: PaceState | null = null;

  async take(visitor: string): Promise<number> {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(this.salt + visitor));
    const who = Array.from(new Uint8Array(bytes, 0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
    const { state, waitMs } = takeTurn(await this.read(), who, Date.now(), sharedLimit(this.env));
    this.state = state;
    // A refused try changes nothing that has to survive a restart.
    if (waitMs === 0) await this.ctx.storage.put("turns", state);
    return waitMs;
  }

  async pause(ms: number): Promise<void> {
    const state = await this.read();
    this.state = { ...state, pausedUntil: Math.max(state.pausedUntil, Date.now() + ms) };
    await this.ctx.storage.put("turns", this.state);
  }

  private async read(): Promise<PaceState> {
    return this.state ?? (await this.ctx.storage.get<PaceState>("turns")) ?? NO_REQUESTS;
  }
}

const loginConfig = (env: Env): LoginConfig => ({ site: env.SORARE_SITE, api: env.SORARE_API, clientId: env.SORARE_CLIENT_ID, secret: env.SORARE_CLIENT_SECRET, apiKey: apiKeyOf(env) });

/** One signed-in browser: its login, locked with the id in the visitor's cookie, and its own allowance. */
export class Session extends DurableObject<Env> {
  private readonly store = new SessionStore(this.ctx.storage, refreshWith(loginConfig(this.env)));

  start(id: string, tokens: Tokens, user: SessionUser) { return this.store.start(id, tokens, user); }
  user(id: string) { return this.store.user(id); }
  access(id: string) { return this.store.access(id); }
  renew(id: string, stale: string) { return this.store.renew(id, stale); }
  pause(ms: number) { return this.store.pause(ms); }
  end(id: string) { return this.store.end(id); }
  /** Nobody used it for a month. */
  override async alarm() { await this.ctx.storage.deleteAll(); }
}

const cookie = (name: string, value: string, seconds: number): string => `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
const sessionCookie = (id: string): string => cookie(SESSION_COOKIE, id, SESSION_DAYS * 86_400);
const sessionId = (request: Request): string | null => {
  const id = readCookie(request.headers.get("Cookie"), SESSION_COOKIE);
  return isId(id) ? id : null;
};
const sessionOf = async (env: Env, id: string) => env.SESSION.get(env.SESSION.idFromName(await sessionName(id)));

const problem = (status: number, error: string, headers: Record<string, string> = {}): Response =>
  Response.json({ errors: [{ message: error }] }, { status, headers: { "Cache-Control": "no-store", ...headers } });

const tooMany = (waitMs: number): Response =>
  problem(429, "Many people are loading cards right now. Trying again shortly.", {
    "Retry-After": String(Math.max(1, Math.ceil(waitMs / 1000))),
  });

/** The body as text, or null when it is larger than allowed. */
async function readText(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<string | null> {
  if (!body) return "";
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > maxBytes) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

async function cacheKey(origin: string, query: string, variables: Record<string, unknown>): Promise<Request> {
  const bytes = new TextEncoder().encode(JSON.stringify([query.replace(/\s+/g, " ").trim(), variables]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return new Request(`${origin}/api/sorare/${Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("")}`);
}

const askWith = (env: Env, asked: SorareRequest, login: Record<string, string>): Promise<Response> =>
  fetch(new URL("/graphql", env.SORARE_API), {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...login },
    body: JSON.stringify({ query: asked.query, variables: asked.variables }),
    signal: AbortSignal.timeout(18_000),
  });

/** A public question, with the owner's key when there is one. */
async function askPublic(env: Env, asked: SorareRequest): Promise<Response> {
  const key = apiKeyOf(env);
  if (!key) return askWith(env, asked, {});
  const answer = await askWith(env, asked, { APIKEY: key });
  if (answer.status !== 401 && answer.status !== 403) return answer;
  console.error(JSON.stringify({ event: "api_key_refused", status: answer.status }));
  return askWith(env, asked, {});
}

const signedOut = (): Response => problem(401, "Signed out.", { "Set-Cookie": cookie(SESSION_COOKIE, "", 0) });

/** A question under the visitor's own login. Nothing of it is kept for others. */
async function askSignedIn(env: Env, id: string, asked: SorareRequest): Promise<Response | { waitMs: number }> {
  const session = await sessionOf(env, id);
  let turn = await session.access(id);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!turn) return signedOut();
    if ("waitMs" in turn) return turn;
    const answer = await askWith(env, asked, { Authorization: `Bearer ${turn.token}` });
    if (answer.status === 429) {
      const pauseMs = pauseOf(answer);
      await session.pause(pauseMs);
      return tooMany(pauseMs);
    }
    const text = answer.status === 401 ? "" : await readText(answer.body, MAX_ANSWER_BYTES);
    if (text === null) return problem(502, "Sorare's answer was too large.");
    // Sorare also says "expired" with a normal status and no data.
    const refused = answer.status === 401 || (!/"data"\s*:\s*\{/.test(text) && /unauthorized|(invalid|expired)[^"]*token|not authenticated/i.test(text));
    if (!refused) {
      if (!answer.ok) return problem(502, `Sorare answered with ${answer.status}.`);
      return new Response(text, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    turn = await session.renew(id, turn.token);
  }
  return signedOut();
}

async function askSorare(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const { origin } = new URL(request.url);
  if (request.method !== "POST") return problem(405, "Use POST.", { Allow: "POST" });
  // Only our own page may ask: another website would use up the shared requests.
  if (request.headers.get("Origin") !== origin) return problem(403, "Not allowed from here.");
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) return problem(415, "Send JSON.");

  const visitor = visitorKey(request.headers.get("CF-Connecting-IP") ?? "local");
  if (!(await env.VISITOR_LIMIT.limit({ key: visitor })).success) return tooMany(20_000);

  const id = sessionId(request);
  const body = await readText(request.body, id ? MAX_SIGNED_IN_BODY_BYTES : MAX_BODY_BYTES);
  if (body === null) return problem(413, "Request too large.");
  const asked = checkSorareRequest(body);
  if (!asked) return problem(400, "This question is not supported.");

  if (id) {
    try {
      const own = await askSignedIn(env, id, asked);
      if (own instanceof Response) return own;
      // Their own minute is full: with the owner's key it goes on without a stop.
      if (!apiKeyOf(env)) return tooMany(own.waitMs);
    } catch (error) {
      console.error(JSON.stringify({ event: "signed_in_failed", reason: error instanceof Error ? error.name : "unknown" }));
      return problem(502, "Sorare did not answer.");
    }
  }

  const key = await cacheKey(origin, asked.query, asked.variables);
  const known = await caches.default.match(key);
  if (known) return new Response(known.body, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Reused": "1" } });

  const pace = env.PACE.get(env.PACE.idFromName("sorare"));
  let waitMs: number;
  try {
    waitMs = await pace.take(visitor);
  } catch (error) {
    console.error(JSON.stringify({ event: "pace_failed", reason: error instanceof Error ? error.name : "unknown" }));
    return problem(503, "The website is busy. Try again in a minute.", { "Retry-After": "60" });
  }
  if (waitMs > 0) return tooMany(waitMs);

  let answer: Response;
  try {
    answer = await askPublic(env, asked);
  } catch (error) {
    console.error(JSON.stringify({ event: "sorare_unreachable", reason: error instanceof Error ? error.name : "unknown" }));
    return problem(502, "Sorare did not answer.");
  }
  if (answer.status === 429) {
    const pauseMs = pauseOf(answer);
    await pace.pause(pauseMs);
    console.warn(JSON.stringify({ event: "sorare_limit", pauseMs }));
    return tooMany(pauseMs);
  }
  const text = await readText(answer.body, MAX_ANSWER_BYTES);
  if (text === null) return problem(502, "Sorare's answer was too large.");
  if (!answer.ok) return problem(502, `Sorare answered with ${answer.status}.`);

  // Cookies and other headers from Sorare are not passed on. Answers with errors are not kept.
  if (!/"errors"\s*:/.test(text)) {
    const kept = new Response(text, { headers: { "Cache-Control": `public, max-age=${asked.cacheSeconds}` } });
    ctx.waitUntil(caches.default.put(key, kept));
  }
  return new Response(text, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

const goTo = (path: string, cookies: string[]): Response => {
  const headers = new Headers({ Location: path, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers });
};

/** Sorare is busy: this page finishes the sign-in by itself. The visitor does nothing. */
function waitPage(waitMs: number): Response {
  const seconds = Math.min(150, Math.max(4, Math.ceil(waitMs / 1000) + 1));
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Signing you in</title><style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:.5rem;padding:1.5rem;text-align:center;background:#0b0d10;color:#e8eaee;font:500 1rem/1.5 system-ui,sans-serif}p{margin:0;color:#a3a9b5}a{color:#7cc7ff}</style><strong>Almost signed in</strong><p>Sorare is busy. This page goes on by itself in about ${seconds} seconds.</p><p><a href="/nba/">Use it without signing in</a></p></html>`;
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", Refresh: String(seconds), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" },
  });
}

async function login(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const visitor = visitorKey(request.headers.get("CF-Connecting-IP") ?? "local");
  if (!(await env.LOGIN_LIMIT.limit({ key: visitor })).success) return goTo("/nba/?signin=busy", []);
  const config = loginConfig(env);
  const redirectUri = `${url.origin}/auth/callback`;
  if (url.pathname === "/auth/login") {
    const state = randomId();
    return goTo(authorizeUrl(config, redirectUri, state), [cookie(STATE_COOKIE, state, 600)]);
  }
  const done = cookie(STATE_COOKIE, "", 0);
  const state = readCookie(request.headers.get("Cookie"), STATE_COOKIE);
  const code = url.searchParams.get("code");
  // The answer must belong to a sign-in that this browser started.
  if (!isId(state) || url.searchParams.get("state") !== state || !code) return goTo("/nba/?signin=cancelled", [done]);
  try {
    const tokens = await exchangeCode(config, code, redirectUri);
    if (tokens && "waitMs" in tokens) {
      // Everybody else waits as well, so that the sign-in gets the next free place.
      if (!apiKeyOf(env)) await env.PACE.get(env.PACE.idFromName("sorare")).pause(tokens.waitMs + 8_000);
      return waitPage(tokens.waitMs);
    }
    const user = tokens && ((await whoIs(config, tokens.access)) ?? (await scheduler.wait(1500), await whoIs(config, tokens.access)));
    if (!tokens || !user) return goTo("/nba/?signin=failed", [done]);
    const old = sessionId(request);
    if (old) await (await sessionOf(env, old)).end(old);
    const id = randomId();
    await (await sessionOf(env, id)).start(id, tokens, user);
    return goTo("/nba/?signin=ok", [done, sessionCookie(id)]);
  } catch (error) {
    console.error(JSON.stringify({ event: "login_failed", reason: error instanceof Error ? error.name : "unknown" }));
    return goTo("/nba/?signin=failed", [done]);
  }
}

async function logout(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (request.method !== "POST" || request.headers.get("Origin") !== new URL(request.url).origin) return problem(403, "Not allowed from here.");
  const id = sessionId(request);
  const tokens = id ? await (await sessionOf(env, id)).end(id) : null;
  if (tokens) ctx.waitUntil(revoke(loginConfig(env), tokens));
  return Response.json({ ok: true }, { headers: { "Set-Cookie": cookie(SESSION_COOKIE, "", 0), "Cache-Control": "no-store" } });
}

async function me(request: Request, env: Env): Promise<Response> {
  const id = sessionId(request);
  const user = id ? await (await sessionOf(env, id)).user(id) : null;
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (id) headers.set("Set-Cookie", user ? sessionCookie(id) : cookie(SESSION_COOKIE, "", 0));
  return Response.json({ user, fast: apiKeyOf(env) !== null }, { headers });
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/sorare") return askSorare(request, env, ctx);
    if (url.pathname === "/api/me") return me(request, env);
    if (url.pathname === "/auth/login" || url.pathname === "/auth/callback") return login(request, env);
    if (url.pathname === "/auth/logout") return logout(request, env, ctx);
    if (url.pathname === "/") return Response.redirect(`${url.origin}/nba/`, 302);
    if (url.pathname.startsWith("/api/")) return problem(404, "Not found.");
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
