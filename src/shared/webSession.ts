/** Website only: who is signed in with Sorare. The login itself stays on the server. */
export interface WebUser {
  slug: string;
  nickname: string;
}

let user: WebUser | null = null;

/** Asked once, before the tool starts: signing in or out always loads the page again. */
export async function loadWebSession(): Promise<void> {
  try {
    const answer = await fetch("/api/me", { signal: AbortSignal.timeout(8000) });
    const { user: found } = (await answer.json()) as { user?: WebUser | null };
    user = answer.ok && found?.slug ? found : null;
  } catch {
    user = null;
  }
}

export const webUser = (): WebUser | null => user;

/** The server said the login is over. */
export function forgetWebUser(): void {
  user = null;
}

export async function webSignOut(): Promise<void> {
  await fetch("/auth/logout", { method: "POST" });
  window.location.reload();
}

const SIGN_IN_ERRORS: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  failed: "Sorare did not accept the sign-in. Try again in a minute.",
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
