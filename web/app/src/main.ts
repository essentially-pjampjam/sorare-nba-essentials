import "./chromeStandIn";
import { startWebSession, type WebUser } from "../../../src/shared/webSession";

async function whoIsSignedIn(): Promise<WebUser | null> {
  try {
    const answer = await fetch("/api/me", { signal: AbortSignal.timeout(8000) });
    const { user } = (await answer.json()) as { user?: WebUser | null };
    return answer.ok && user?.slug ? user : null;
  } catch {
    return null;
  }
}

async function signOut(): Promise<void> {
  await fetch("/auth/logout", { method: "POST" });
  window.location.reload();
}

// The first question to Sorare already has to know whether somebody is signed in.
startWebSession(await whoIsSignedIn(), signOut);

// The background code first: the panel talks to it as soon as it starts.
await import("../../../src/background/index");
await import("../../../src/sidepanel/main");
await import("./web.css");
