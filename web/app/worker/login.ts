import type { Tokens } from "./session";
import { readTokens, type Refresh, type SessionUser } from "./session";

/** "Sign in with Sorare", the part that talks to Sorare. The secret never leaves the server. */
export interface LoginConfig {
  site: string;
  api: string;
  clientId: string;
  secret: string;
  /** The owner's API key, when there is one: a busy website then never blocks a sign-in. */
  apiKey: string | null;
}

/** Sorare takes no more requests for now. The sign-in code stays good for a few minutes. */
export interface Busy {
  waitMs: number;
}

export const pauseOf = (answer: Response): number => {
  const seconds = Number(answer.headers.get("Retry-After"));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 600) * 1000 : 65_000;
};

export function authorizeUrl(config: LoginConfig, redirectUri: string, state: string): string {
  const url = new URL("/oauth/authorize", config.site);
  url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: redirectUri, response_type: "code", scope: "", state }).toString();
  return url.toString();
}

const post = (config: LoginConfig, path: string, fields: Record<string, string>) =>
  fetch(new URL(path, config.api), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json", ...(config.apiKey ? { APIKEY: config.apiKey } : {}) },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.secret, ...fields }).toString(),
    signal: AbortSignal.timeout(12_000),
  });

export async function exchangeCode(config: LoginConfig, code: string, redirectUri: string): Promise<Tokens | Busy | null> {
  const answer = await post(config, "/oauth/token", { grant_type: "authorization_code", code, redirect_uri: redirectUri });
  if (!answer.ok) {
    console.error(JSON.stringify({ event: "login_refused", status: answer.status }));
    return answer.status === 429 || answer.status >= 500 ? { waitMs: answer.status === 429 ? pauseOf(answer) : 5_000 } : null;
  }
  return readTokens(await answer.json(), Date.now());
}

export const refreshWith =
  (config: LoginConfig): Refresh =>
  async (refreshToken) => {
    try {
      const answer = await post(config, "/oauth/token", { grant_type: "refresh_token", refresh_token: refreshToken });
      // Only Sorare's own refusal ends the login. Anything else is an outage.
      if (answer.status === 400 || answer.status === 401) return "refused";
      return answer.ok ? readTokens(await answer.json(), Date.now()) : null;
    } catch {
      return null;
    }
  };

/** Best effort: the session is already gone on our side. */
export async function revoke(config: LoginConfig, tokens: Tokens): Promise<void> {
  await post(config, "/oauth/revoke", { token: tokens.refresh ?? tokens.access }).catch(() => {});
}

export async function whoIs(config: LoginConfig, accessToken: string): Promise<SessionUser | null> {
  const answer = await fetch(new URL("/graphql", config.api), {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ query: "query CurrentOAuthUser { currentUser { slug nickname } }" }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!answer.ok) return null;
  const { data } = (await answer.json()) as { data?: { currentUser?: { slug?: unknown; nickname?: unknown } | null } };
  const slug = data?.currentUser?.slug;
  if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9_-]{0,80}$/i.test(slug)) return null;
  const nickname = data?.currentUser?.nickname;
  return { slug: slug.toLowerCase(), nickname: typeof nickname === "string" && nickname ? nickname.slice(0, 80) : slug };
}
