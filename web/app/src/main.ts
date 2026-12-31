import "./chromeStandIn";
import { startWebSession, type WebUser } from "../../../src/shared/webSession";

async function whoIsSignedIn(): Promise<{ user: WebUser | null; fast: boolean }> {
  try {
    const answer = await fetch("/api/me", { signal: AbortSignal.timeout(8000) });
    const { user, fast } = (await answer.json()) as { user?: WebUser | null; fast?: boolean };
    return { user: answer.ok && user?.slug ? user : null, fast: fast === true };
  } catch {
    return { user: null, fast: false };
  }
}

async function signOut(): Promise<void> {
  await fetch("/auth/logout", { method: "POST" });
  window.location.reload();
}

// The first question to Sorare already has to know whether somebody is signed in.
const { user, fast } = await whoIsSignedIn();
startWebSession(user, signOut, fast);

// The background code first: the panel talks to it as soon as it starts.
await import("../../../src/background/index");
await import("../../../src/sidepanel/main");
await import("./web.css");
