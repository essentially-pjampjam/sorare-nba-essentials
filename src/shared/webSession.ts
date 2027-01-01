/** Website only: who is signed in with Sorare. The login itself stays on the server. */
export interface WebUser {
  slug: string;
  nickname: string;
}

let user: WebUser | null = null;

let signOut: () => Promise<void> = async () => {};

/** Called once by the website's start file, before the tool starts. Signing in or out loads the page again. */
export function startWebSession(found: WebUser | null, onSignOut: () => Promise<void>): void {
  user = found;
  signOut = onSignOut;
}

export const webUser = (): WebUser | null => user;

/** The server said the login is over: back to the sign-in page. */
export function webLoginEnded(): void {
  user = null;
  window.location.assign("/nba/?signin=ended");
}

export const webSignOut = (): Promise<void> => signOut();

const SIGN_IN_ERRORS: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  failed: "Sorare did not accept the sign-in. Try again in a minute.",
  ended: "Your sign-in has ended. Sign in again.",
  busy: "Too many sign-in tries. Wait a minute.",
};

/** What the sign-in that just brought us here ended with, once: "ok", an error text, or null. */
export function takeSignInResult(): { ok: true } | { ok: false; error: string } | null {
  const url = new URL(window.location.href);
  const result = url.searchParams.get("signin");
  if (!result) return null;
  url.searchParams.delete("signin");
  window.history.replaceState(null, "", url);
  if (result === "ok") return user ? { ok: true } : { ok: false, error: SIGN_IN_ERRORS.failed };
  return { ok: false, error: SIGN_IN_ERRORS[result] ?? SIGN_IN_ERRORS.failed };
}
