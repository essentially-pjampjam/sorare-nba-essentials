import { CalendarCheck, Hourglass, Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { IS_WEB } from "../../shared/platform";
import type { SetPlayCalls } from "../../shared/types";
import { getSetPlayCalls, onSetPagesChanged } from "../api";

const REFRESH_MS = 5 * 60_000;
/** The first advice came without Sorare's projections: ask again soon. */
const PENDING_MS = 15_000;

/** Play-or-skip advice, refreshed while the Set builder is open. `refreshKey` reloads it at once. */
export function useSetPlayCalls(active: boolean, refreshKey: unknown, timing: string): SetPlayCalls | null {
  const [calls, setCalls] = useState<SetPlayCalls | null>(null);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      getSetPlayCalls(timing)
        .then((c) => {
          if (!alive) return;
          setCalls(c);
          clearTimeout(again);
          if (c?.projectionsPending) again = setTimeout(load, PENDING_MS);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    const stop = onSetPagesChanged(load);
    return () => {
      alive = false;
      clearInterval(timer);
      clearTimeout(again);
      stop();
    };
  }, [active, refreshKey, timing]);
  return calls;
}

export function PlayCallNote({ calls, mode }: { calls: SetPlayCalls | null; mode: "solo" | "squad" }) {
  if (!calls) return null;
  const call = mode === "squad" ? calls.squad : calls.solo;
  if (!call) {
    // The website cannot read Sorare's own pages.
    if (IS_WEB) return null;
    return (
      <p className="text-[11px] text-slate-400">
        Play or skip: open your {mode === "squad" ? "Squad" : "Arcade"} page on Sorare today, so your {mode === "squad" ? "captain's call" : "step and lives"} can be read.
      </p>
    );
  }
  const go = call.tone === "play" || call.tone === "split" || call.tone === "set";
  const hold = call.tone === "wait" || call.tone === "sit_out";
  const Icon = call.tone === "locked" ? Lock : hold ? Hourglass : CalendarCheck;
  return (
    <div
      role="status"
      aria-label="Play or skip today"
      className={`rounded-xl border p-2.5 text-[11px] ${
        go
          ? "border-emerald-400/30 bg-emerald-500/10"
          : hold
            ? "border-amber-400/30 bg-amber-500/10"
            : "border-white/10 bg-inset"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-bold ${
            go ? "text-emerald-200" : hold ? "text-amber-200" : "text-slate-200"
          }`}
        >
          <Icon className="h-3.5 w-3.5" />
          {call.title}
        </span>
        {call.level !== null && call.target !== null && (
          <span className="text-slate-400 tabular-nums">
            Step {call.level} · {call.target} points
          </span>
        )}
      </div>
      <ul className="mt-1 space-y-0.5 text-slate-300">
        {call.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
        <li className="text-slate-400">
          Read from Sorare at {new Date(calls.readAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.
        </li>
      </ul>
    </div>
  );
}
