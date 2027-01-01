import { UserCheck } from "lucide-react";
import { webUser } from "../../shared/webSession";

/** Website only: who is signed in. Signing out is in the menu. */
export function WebSignIn() {
  return (
    <span
      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2 text-[11px] font-semibold text-emerald-200"
      title={`Signed in with Sorare as ${webUser()?.nickname}`}
    >
      <UserCheck className="h-3 w-3 shrink-0" />
      <span className="hidden min-[400px]:inline">Signed in</span>
    </span>
  );
}
