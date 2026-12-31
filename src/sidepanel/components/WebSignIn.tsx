import { LogIn, UserCheck } from "lucide-react";
import { webUser } from "../../shared/webSession";

/** Website only: the sign-in button, or who is signed in. Signing out is in the menu. */
export function WebSignIn() {
  const user = webUser();
  if (user) {
    return (
      <span
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2 text-[11px] font-semibold text-emerald-200"
        title={`Signed in with Sorare as ${user.nickname}`}
      >
        <UserCheck className="h-3 w-3 shrink-0" />
        <span className="hidden min-[400px]:inline">Signed in</span>
      </span>
    );
  }
  return (
    <a
      href="/auth/login"
      className="jam-btn-secondary inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold"
      title="Sign in with Sorare: loads faster, and all your cards"
    >
      <LogIn className="h-3 w-3 shrink-0" />
      Sign in
    </a>
  );
}
