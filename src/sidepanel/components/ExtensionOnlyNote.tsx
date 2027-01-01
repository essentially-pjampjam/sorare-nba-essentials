import type { ReactNode } from "react";
import { GITHUB_REPO_SLUG } from "../../shared/constants";
import { IS_WEB } from "../../shared/platform";

/** Website only: one quiet line at the end of a page that says what else the extension shows there. */
export function ExtensionOnlyNote({ children }: { children: ReactNode }) {
  if (!IS_WEB) return null;
  return (
    <p className="border-t border-white/8 px-1 pt-2 text-[11px] text-slate-400">
      Also in the{" "}
      <a
        href={`https://github.com/${GITHUB_REPO_SLUG}/releases/latest`}
        target="_blank"
        rel="noopener noreferrer"
        className="font-semibold text-sky-300 underline underline-offset-2 hover:text-sky-200"
      >
        Chrome extension
      </a>
      : {children}
    </p>
  );
}
