import { startWebSession, type WebUser } from "../../../src/shared/webSession";

/** Who is signed in, null for nobody, or "unknown" when the server did not answer. */
async function whoIsSignedIn(): Promise<WebUser | null | "unknown"> {
  try {
    const answer = await fetch("/api/me", { signal: AbortSignal.timeout(8000) });
    if (!answer.ok) return "unknown";
    const { user } = (await answer.json()) as { user?: WebUser | null };
    return user?.slug ? user : null;
  } catch {
    return "unknown";
  }
}

async function signOut(): Promise<void> {
  await fetch("/auth/logout", { method: "POST" });
  window.location.reload();
}

const user = await whoIsSignedIn();

if (user === null || user === "unknown") {
  // Without a login nothing is asked from Sorare, so the tool itself does not start.
  const { showSignInPage } = await import("../../../src/sidepanel/SignInPage");
  showSignInPage(user === "unknown");
} else {
  // The first question to Sorare already has to know who is signed in.
  startWebSession(user, signOut);
  await import("./chromeStandIn");
  // The background code first: the panel talks to it as soon as it starts.
  await import("../../../src/background/index");
  await import("../../../src/sidepanel/main");
}
await import("./web.css");
