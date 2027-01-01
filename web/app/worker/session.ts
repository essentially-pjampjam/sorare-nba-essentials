import { NO_REQUESTS, takeTurn, type PaceState } from "./pace";

/** Sorare allows 60 requests a minute per signed-in manager. Each open page keeps to 45 by itself; a second page or a reload shares the rest. */
export const SIGNED_IN_REQUESTS_PER_MINUTE = 58;
export const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 86_400_000;
const REFRESH_EARLY_MS = 60_000;

export interface Tokens {
  access: string;
  refresh: string | null;
  expiresAt: number | null;
}

export interface SessionUser {
  slug: string;
  nickname: string;
}

/** `refused`: Sorare no longer accepts the login. `null`: Sorare cannot be reached right now. */
export type Refresh = (refreshToken: string) => Promise<Tokens | "refused" | null>;

interface Saved {
  box: string;
  user: SessionUser;
}

export interface SessionStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  deleteAll(): Promise<void>;
  setAlarm(at: number): Promise<void>;
}

const base64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const sha256 = async (text: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export const randomId = (): string => hex(crypto.getRandomValues(new Uint8Array(32)));
export const isId = (id: string | null | undefined): id is string => /^[0-9a-f]{64}$/.test(id ?? "");
/** Where a session is kept. The id itself is only in the visitor's cookie. */
export const sessionName = async (id: string): Promise<string> => hex(await sha256(`name:${id}`));

const lockOf = async (id: string) => crypto.subtle.importKey("raw", await sha256(`lock:${id}`), "AES-GCM", false, ["encrypt", "decrypt"]);

/** Locks the login with the cookie's id, so what is stored cannot be read without the visitor's browser. */
export async function seal(id: string, tokens: Tokens): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await lockOf(id), new TextEncoder().encode(JSON.stringify(tokens)));
  return `${base64(iv)}.${base64(new Uint8Array(data))}`;
}

export async function open(id: string, box: string): Promise<Tokens | null> {
  const [iv, data] = box.split(".");
  try {
    const text = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv) }, await lockOf(id), fromBase64(data));
    return JSON.parse(new TextDecoder().decode(text)) as Tokens;
  } catch {
    return null;
  }
}

/** One signed-in browser. Runs inside a Durable Object, so two requests never renew the same login twice. */
export class SessionStore {
  private pace: PaceState = NO_REQUESTS;
  private renewing: Promise<Tokens | "refused" | null> | null = null;
  private aliveSince = 0;

  constructor(
    private readonly storage: SessionStorage,
    private readonly refresh: Refresh,
  ) {}

  async start(id: string, tokens: Tokens, user: SessionUser): Promise<void> {
    await this.storage.put<Saved>("session", { box: await seal(id, tokens), user });
    await this.storage.setAlarm(Date.now() + SESSION_MS);
  }

  async user(id: string): Promise<SessionUser | null> {
    const saved = await this.storage.get<Saved>("session");
    if (!saved || !(await open(id, saved.box))) return null;
    await this.stayAlive();
    return saved.user;
  }

  /** The access token for one request, how long to wait for a turn, or null when signed out. */
  async access(id: string): Promise<{ token: string } | { waitMs: number } | null> {
    const saved = await this.storage.get<Saved>("session");
    const tokens = saved ? await open(id, saved.box) : null;
    if (!tokens) return null;
    const turn = takeTurn(this.pace, Date.now(), SIGNED_IN_REQUESTS_PER_MINUTE);
    this.pace = turn.state;
    if (turn.waitMs > 0) return { waitMs: turn.waitMs };
    if (tokens.expiresAt === null || tokens.expiresAt - REFRESH_EARLY_MS > Date.now()) return { token: tokens.access };
    return this.renew(id, tokens.access);
  }

  /** Renews the login after Sorare refused `stale`, unless another request just did. */
  async renew(id: string, stale: string): Promise<{ token: string } | { waitMs: number } | null> {
    const saved = await this.storage.get<Saved>("session");
    const tokens = saved ? await open(id, saved.box) : null;
    if (!saved || !tokens) return null;
    if (tokens.access !== stale) return { token: tokens.access };
    if (!tokens.refresh) {
      await this.end();
      return null;
    }
    const refreshToken = tokens.refresh;
    this.renewing ??= (async () => {
      const next = await this.refresh(refreshToken);
      if (next === "refused") await this.end();
      // Saved before anybody uses it: Sorare may accept the old one only once.
      else if (next) await this.storage.put<Saved>("session", { ...saved, box: await seal(id, { ...next, refresh: next.refresh ?? refreshToken }) });
      return next;
    })().finally(() => (this.renewing = null));
    const next = await this.renewing;
    if (next === "refused") return null;
    return next ? { token: next.access } : { waitMs: 15_000 };
  }

  async pause(ms: number): Promise<void> {
    this.pace = { ...this.pace, pausedUntil: Math.max(this.pace.pausedUntil, Date.now() + ms) };
  }

  /** Forgets the login. Returns it once, so Sorare can be told as well. */
  async end(id?: string): Promise<Tokens | null> {
    const saved = id ? await this.storage.get<Saved>("session") : undefined;
    const tokens = saved && id ? await open(id, saved.box) : null;
    if (id && !tokens) return null;
    await this.storage.deleteAll();
    return tokens;
  }

  private async stayAlive(): Promise<void> {
    if (Date.now() - this.aliveSince < 86_400_000) return;
    this.aliveSince = Date.now();
    await this.storage.setAlarm(this.aliveSince + SESSION_MS);
  }
}

/** Reads a token answer of Sorare. */
export function readTokens(raw: unknown, now: number): Tokens | null {
  const t = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (typeof t.access_token !== "string" || !t.access_token) return null;
  return {
    access: t.access_token,
    refresh: typeof t.refresh_token === "string" && t.refresh_token ? t.refresh_token : null,
    expiresAt: typeof t.expires_in === "number" && t.expires_in > 0 ? now + t.expires_in * 1000 : null,
  };
}

export function readCookie(header: string | null, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}
