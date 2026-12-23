import { CalendarOff, Loader2 } from "lucide-react";
import { nextTipOffIso, type DailySlateState } from "../../calculators/dailySlateMath";
import type { DailyPickerPool } from "../../shared/types";

const fmt = (iso: string) =>
  new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Why there are no picks or teams for today: still loading, could not be read, or no games left. */
export function DailySlateNotice({
  state,
  pool,
  busy,
  onRetry,
}: {
  state: DailySlateState;
  pool: DailyPickerPool | null;
  busy: boolean;
  onRetry?: () => void;
}) {
  if (state === "today" || state === "next_day") return null;
  if (state === "loading") {
    return (
      <div role="status" className="flex items-center gap-1.5 text-[11px] text-sky-200">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Loading today&apos;s games...
      </div>
    );
  }
  const next = nextTipOffIso(pool, Date.now());
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-inset px-2.5 py-2 text-[11px] text-slate-200">
      <CalendarOff className="h-3.5 w-3.5 shrink-0 text-amber-300" />
      <span className="min-w-0 flex-1">
        {state === "failed"
          ? "Today's games could not be loaded, so nothing is suggested: some players may already be playing."
          : (pool?.window.lockedGames?.length ?? 0) > 0
            ? "All of today's games have started and there are none in the next daily window."
            : "No NBA games before the next daily reset."}
        {state === "no_games" && next ? ` Next game: ${fmt(next)}.` : ""}
      </span>
      {state === "failed" && onRetry && (
        <button
          type="button"
          disabled={busy}
          onClick={onRetry}
          className="jam-btn-secondary rounded-lg px-2 py-0.5 text-[11px] font-semibold disabled:opacity-50"
        >
          Try again
        </button>
      )}
    </div>
  );
}
