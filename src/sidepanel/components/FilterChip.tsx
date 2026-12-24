import type { ReactNode } from "react";

interface FilterChipProps {
  active: boolean;
  onClick: () => void;
  title?: string;
  children: ReactNode;
}

/** One on/off filter, with the same look and wording in every lineup screen. */
export function FilterChip({ active, onClick, title, children }: FilterChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      className={`cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
        active
          ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
          : "border-white/10 bg-card text-slate-400 hover:text-slate-200"
      }`}
    >
      {children}
    </button>
  );
}

/** Shared explanations, so the same filter is never described in two ways. */
export const FILTER_HINT = {
  out: "Leave out injured players who will not play",
  gtd: "GTD = game-time decision: the player may not play",
  noRepeat: "Use each card in one lineup only",
  used: "Leave out cards you already entered for the open Game Week",
};
