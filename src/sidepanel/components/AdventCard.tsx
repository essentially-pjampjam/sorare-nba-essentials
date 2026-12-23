import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { type AdventMode, adventDoorState, adventStateText, isAdventVisible } from "../../calculators/adventMath";
import { buildProPlayUrl, buildSetPlayUrl } from "../../shared/routes";
import type { AdventCalendarStatus } from "../../shared/types";
import { GoButton } from "./GoButton";

/** December calendar: whether today's door is open, and when the next one opens. */
export function AdventCard({ mode, status }: { mode: AdventMode; status: AdventCalendarStatus | null }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const track = status?.[mode] ?? null;
  // A status read after the last tick must not look like it comes from the future.
  const now = Math.max(nowMs, track?.seenAtMs ?? 0);
  if (!isAdventVisible(track, now)) return null;
  const state = adventDoorState(track, now);
  const label = mode === "set" ? "Set" : "Pro";
  return (
    <div
      className={`flex items-center justify-between gap-2 rounded-2xl border bg-[#111726] px-3 py-2 ${
        state.kind === "ready" ? "border-emerald-400/45" : "border-white/10"
      }`}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-100">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-300" />
          {label} Advent Calendar
        </div>
        <div
          className={`mt-0.5 text-[10.5px] tabular-nums ${state.kind === "ready" ? "font-semibold text-emerald-300" : "text-slate-400"}`}
          title={state.nextOpenAtMs ? `Next door: ${new Date(state.nextOpenAtMs).toLocaleString()}` : undefined}
        >
          {adventStateText(state, now)}
        </div>
      </div>
      <GoButton
        url={mode === "set" ? buildSetPlayUrl("arcade") : buildProPlayUrl()}
        title={`Open the ${label} calendar on Sorare`}
      />
    </div>
  );
}
