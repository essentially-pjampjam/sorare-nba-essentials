import { DurableObject } from "cloudflare:workers";
import { NO_REQUESTS, takeTurn, visitorKey, type PaceState } from "./pace";
import { checkSorareRequest, MAX_BODY_BYTES } from "./query";

const SORARE_URL = "https://api.sorare.com/graphql";
const MAX_ANSWER_BYTES = 6_000_000;

/** One counter for all visitors: Sorare sees the website as one caller. */
export class SorarePace extends DurableObject<Env> {
  // Visitors are told apart by a scrambled address that is forgotten after a minute.
  private readonly salt = crypto.randomUUID();
  private state: PaceState | null = null;

  async take(visitor: string): Promise<number> {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(this.salt + visitor));
    const who = Array.from(new Uint8Array(bytes, 0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
    const { state, waitMs } = takeTurn(await this.read(), who, Date.now());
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

async function askSorare(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const { origin } = new URL(request.url);
  if (request.method !== "POST") return problem(405, "Use POST.", { Allow: "POST" });
  // Only our own page may ask: another website would use up the shared requests.
  if (request.headers.get("Origin") !== origin) return problem(403, "Not allowed from here.");
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) return problem(415, "Send JSON.");

  const visitor = visitorKey(request.headers.get("CF-Connecting-IP") ?? "local");
  if (!(await env.VISITOR_LIMIT.limit({ key: visitor })).success) return tooMany(20_000);

  const body = await readText(request.body, MAX_BODY_BYTES);
  if (body === null) return problem(413, "Request too large.");
  const asked = checkSorareRequest(body);
  if (!asked) return problem(400, "This question is not supported.");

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
    answer = await fetch(SORARE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: asked.query, variables: asked.variables }),
      signal: AbortSignal.timeout(18_000),
    });
  } catch (error) {
    console.error(JSON.stringify({ event: "sorare_unreachable", reason: error instanceof Error ? error.name : "unknown" }));
    return problem(502, "Sorare did not answer.");
  }
  if (answer.status === 429) {
    const seconds = Number(answer.headers.get("Retry-After"));
    const pauseMs = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 600) * 1000 : 65_000;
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

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/sorare") return askSorare(request, env, ctx);
    if (url.pathname === "/") return Response.redirect(`${url.origin}/nba/`, 302);
    if (url.pathname.startsWith("/api/")) return problem(404, "Not found.");
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
