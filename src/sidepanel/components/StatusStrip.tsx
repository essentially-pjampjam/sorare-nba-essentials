import { BellOff, BellRing, HeartPulse } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { computeCountdownSnapshot, formatCountdown, selectOpenGameWeek } from "../../calculators/countdownMath";
import { summarizePageLineups } from "../../calculators/proProgressMath";
import type { GalleryResult } from "../../shared/types";

interface StatusStripProps {
  gallery: GalleryResult | null;
  mode?: "pro" | "set_common";
  dailyGamesCount?: number;
  commonPoolCount?: number;
  reminderEnabled?: boolean;
  onToggleReminder?: (enabled: boolean) => void;
  /** Jumps to Current Pro Progress (switches to Pro first). */
  onShowProgress?: () => void;
}

const chip = "inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 tabular-nums";

/** Injury count, or an honest warning when ESPN could not be read. */
function InjuryChip({ gallery }: { gallery: GalleryResult | null }) {
  if (!gallery) return null;
  const feed = gallery.nbaFeed;
  const hoursOld = feed?.injuriesAt ? Math.floor((gallery.fetchedAt - feed.injuriesAt) / 3_600_000) : 0;
  if (feed && (feed.injuriesAt === null || feed.scheduleAt === null || hoursOld >= 1)) {
    const text =
      feed.injuriesAt === null
        ? "Injuries not loaded"
        : feed.scheduleAt === null
          ? "NBA schedule not loaded"
          : `Injuries ${hoursOld}h old`;
    return (
      <span
        className={`${chip} border-amber-400/50 bg-amber-400/12 text-amber-200`}
        title="ESPN did not answer. Press Refresh to try again, and check injuries before you submit."
      >
        <HeartPulse className="h-3 w-3" />
        {text}
      </span>
    );
  }
  return (
    <span className={`${chip} border-white/10 bg-card text-slate-300`} title="Players on the ESPN injury report">
      <HeartPulse className="h-3 w-3 text-rose-300" />
      {Object.keys(gallery.injuriesByName).length}
    </span>
  );
}

/** One line of what matters now: Pro GW cutoff/live status OR Set daily reset/slate status. */
export function StatusStrip({
  gallery,
  mode = "pro",
  dailyGamesCount,
  commonPoolCount,
  reminderEnabled = false,
  onToggleReminder,
  onShowProgress,
}: StatusStripProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const fixtures = gallery?.fixtures ?? [];
  const snap = computeCountdownSnapshot(fixtures, nowMs);
  const openGw = selectOpenGameWeek(fixtures, nowMs);
  const live = useMemo(() => {
    const groups = gallery?.pageLineups ? summarizePageLineups(gallery.pageLineups.lineups, []) : [];
    return groups.find((g) => g.phase === "live") ?? null;
  }, [gallery]);
  const best = live?.rows.find((r) => r.rank)?.rank ?? null;
  const cutoffMs = snap.gwRemainingMs !== null && snap.gwRemainingMs > 0 ? snap.gwRemainingMs : null;
  const urgent = cutoffMs !== null && cutoffMs < 3 * 3_600_000;
  const dailyUrgent = snap.dailyRemainingMs > 0 && snap.dailyRemainingMs < 2 * 3_600_000;
  const gwLabel = openGw?.fixture.displayName.replace(/^Game Week /, "GW") ?? "GW";

  if (mode === "set_common") {
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span
          className={`${chip} ${
            dailyUrgent
              ? "border-amber-400/50 bg-amber-400/12 text-amber-200"
              : "border-set-400/40 bg-set-500/12 text-set-200"
          }`}
          title="Sorare Set daily reset & Daily Picker cutoff (07:00 UTC)"
        >
          Daily reset <strong className="font-semibold text-white">{formatCountdown(snap.dailyRemainingMs)}</strong>
        </span>
        {typeof dailyGamesCount === "number" && (
          <span
            className={`${chip} border-white/10 bg-card text-slate-200`}
            title="NBA games scheduled before the next 07:00 UTC daily reset"
          >
            Slate <strong className="font-semibold text-emerald-300">{dailyGamesCount}G</strong>
          </span>
        )}
        {typeof commonPoolCount === "number" && (
          <span
            className={`${chip} border-white/10 bg-card text-slate-300`}
            title="Common / Set cards loaded in your gallery"
          >
            {commonPoolCount} Common
          </span>
        )}
        <InjuryChip gallery={gallery} />
      </div>
    );
  }

  return (
    <div className="flex items-start gap-1.5 text-[11px]">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      {live && (
        <button type="button" onClick={onShowProgress} className={`${chip} border-rose-400/40 bg-rose-500/10 text-rose-200 hover:border-rose-300`}>
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
          LIVE {live.fixtureName.replace(/^Game Week /, "GW")} • {live.rows.length} lineup{live.rows.length === 1 ? "" : "s"}
          {best ? ` • best #${best.toLocaleString()}` : ""}
        </button>
      )}
      <span
        className={`${chip} ${urgent ? "border-amber-400/50 bg-amber-400/10 text-amber-200" : "border-white/10 bg-card text-slate-200"}`}
        title={snap.gwCutoffIso ? `Locks ${new Date(snap.gwCutoffIso).toLocaleString()}` : undefined}
      >
        {cutoffMs !== null ? (
          <>
            {gwLabel} cutoff <strong className="font-semibold">{formatCountdown(cutoffMs)}</strong>
          </>
        ) : (
          "No open Game Week"
        )}
      </span>
      <span className={`${chip} border-white/10 bg-card text-slate-300`} title="Sorare's daily reset is 07:00 UTC">
        Daily reset <strong className="font-semibold text-slate-100">{formatCountdown(snap.dailyRemainingMs)}</strong>
      </span>
      <InjuryChip gallery={gallery} />
      </div>
      <button
        type="button"
        disabled={!onToggleReminder}
        aria-label="Cutoff reminder"
        onClick={() => onToggleReminder?.(!reminderEnabled)}
        aria-pressed={reminderEnabled}
        title={reminderEnabled ? "Cutoff reminder on (click to turn off)" : "Cutoff reminder off (click to turn on)"}
        className={`${chip} h-6 shrink-0 ${reminderEnabled ? "border-sky-400/50 bg-sky-500/20 text-sky-100" : "border-white/10 bg-card text-slate-400"}`}
      >
        {reminderEnabled ? <BellRing className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}
