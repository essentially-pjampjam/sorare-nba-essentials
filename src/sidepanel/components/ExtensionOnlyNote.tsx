import type { ReactNode } from "react";
import { GITHUB_REPO_SLUG } from "../../shared/constants";

/** Website only: says once per page what needs the extension, instead of buttons that cannot work. */
export function ExtensionOnlyNote({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-white/8 bg-card px-3 py-2.5 text-[11px] leading-relaxed text-slate-300">
      {children} Only the{" "}
      <a
        href={`https://github.com/${GITHUB_REPO_SLUG}/releases/latest`}
        target="_blank"
        rel="noopener noreferrer"
        className="font-semibold text-sky-300 underline underline-offset-2 hover:text-sky-200"
      >
        Chrome extension
      </a>{" "}
      can show them here.
    </p>
  );
}
