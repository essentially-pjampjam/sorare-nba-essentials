import { LogIn } from "lucide-react";
import { createRoot } from "react-dom/client";
import { takeSignInResult } from "../shared/webSession";
import "./index.css";

/** Website only: what a visitor sees before signing in. */
export function SignInPage({ error }: { error: string | null }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col items-center justify-center gap-4 px-4 py-8 text-center">
      <img src="/logo.png" alt="" className="h-12 w-12 object-contain" />
      <h1 className="text-lg font-semibold text-slate-100">pjampjam's NBA Essentials</h1>
      <p className="text-xs text-slate-300">Your best Sorare NBA lineups, from the cards you own.</p>
      {error && (
        <p role="alert" className="rounded-xl border border-rose-400/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}
      <a href="/auth/login" className="jam-btn-primary inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-xs font-semibold">
        <LogIn className="h-4 w-4 shrink-0" />
        Sign in with Sorare
      </a>
      <p className="text-[11px] text-slate-400">You sign in on Sorare's own page. This website never sees your password or wallet.</p>
      <figure className="w-full">
        <img src="/preview.jpg" width={1200} height={630} alt="A Set Solo team of five cards with the points expected from each player" className="aspect-[2/1] h-auto w-full object-cover mix-blend-lighten" />
        <figcaption className="mt-1 text-[11px] text-slate-400">Example: a suggested Set Solo team</figcaption>
      </figure>
      <footer className="text-[11px] text-slate-400">
        Unofficial fan project by pjampjam, not affiliated with Sorare or NBA •{" "}
        <a href="/privacy" className="underline underline-offset-2 hover:text-slate-200">
          Privacy
        </a>
      </footer>
    </main>
  );
}

/** `unreachable`: the website's server did not say whether somebody is signed in. */
export function showSignInPage(unreachable: boolean): void {
  const result = takeSignInResult();
  const error = result && !result.ok ? result.error : unreachable ? "The website did not answer. Load the page again in a minute." : null;
  const root = document.getElementById("root");
  if (root) createRoot(root).render(<SignInPage error={error} />);
}
