import { ChevronRight, ImageDown, RefreshCw, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { selectOpenGameWeek } from "../../calculators/countdownMath";
import {
  summarizePageLineups,
  summarizeProHistory,
  summarizeProProgress,
  summarizeProSeasonPulse,
  type PageGameWeekGroup,
  type ProLineupStatus,
} from "../../calculators/proProgressMath";
import { buildGameWeekRecapData } from "../../calculators/recapShareMath";
import { buildArenaLineupsUrl, buildArenaOngoingUrl } from "../../shared/routes";
import type { GalleryResult, PageLineupSnapshot, ProProgressRecord } from "../../shared/types";
import { getProProgressHistory, openInActiveTab, syncPageLineups } from "../api";
import { formatRelativeAge } from "../utils/format";
import { shareGameWeekRecapCard } from "../utils/recapShareCard";

const STATUS: Record<ProLineupStatus, { label: string; cls: string }> = {
  // Green = rewards; a solid fill marks the cash places so they stand out from Essence / XP rewards.
  cash: { label: "In the cash", cls: "border-emerald-300 bg-emerald-400 text-slate-950" },
  rewarded: { label: "In rewards", cls: "border-emerald-400/50 bg-emerald-400/10 text-emerald-300" },
  outside: { label: "Outside rewards", cls: "border-amber-400/40 bg-amber-400/10 text-amber-300" },
  unranked: { label: "Submitted", cls: "border-white/10 bg-white/5 text-slate-300" },
  ranked: { label: "Live rank", cls: "border-white/10 bg-white/5 text-slate-300" },
};

const PHASE: Record<PageGameWeekGroup["phase"], { label: string; cls: string }> = {
  live: { label: "LIVE", cls: "bg-rose-500/20 text-rose-300 border-rose-400/40" },
  upcoming: { label: "Before cutoff", cls: "bg-sky-500/15 text-sky-300 border-sky-400/30" },
  finished: { label: "Finished", cls: "bg-white/5 text-slate-400 border-white/10" },
};

/** Current Pro Progress: the manager's live and upcoming Pro lineups with rank, plus local history. */
export function ProProgressCard({
  gallery,
}: {
  gallery: GalleryResult | null;
}) {
  const [history, setHistory] = useState<ProProgressRecord[]>([]);
  const [snap, setSnap] = useState<PageLineupSnapshot | null>(gallery?.pageLineups ?? null);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [recapStatus, setRecapStatus] = useState<string | null>(null);

  useEffect(() => {
    setSnap(gallery?.pageLineups ?? null);
    getProProgressHistory()
      .then(setHistory)
      .catch(() => {});
  }, [gallery]);

  const benchmarks = useMemo(() => gallery?.leaderboardBenchmarks ?? [], [gallery]);
  const groups = useMemo(() => (snap ? summarizePageLineups(snap.lineups, benchmarks) : []), [snap, benchmarks]);
  // Fallback when no Sorare tab was read yet: lineups the public API returned (rare).
  const apiRows = useMemo(
    () =>
      gallery && groups.length === 0
        ? summarizeProProgress(gallery.currentLineups.filter((l) => l.source === "api"), benchmarks)
        : [],
    [gallery, groups.length, benchmarks],
  );
  const weeks = useMemo(() => summarizeProHistory(history).slice(0, 6), [history]);
  const pulse = useMemo(() => summarizeProSeasonPulse(history), [history]);
  const openGw = gallery ? selectOpenGameWeek(gallery.fixtures, Date.now()) : null;

  const sync = async () => {
    setSyncing(true);
    setSyncNote(null);
    try {
      const next = await syncPageLineups(gallery?.username);
      if (next) {
        setSnap(next);
        setHistory(await getProProgressHistory().catch(() => history));
        setSyncNote(Date.now() - next.scannedAt < 15_000 ? null : "No open Sorare Lineups tab: showing the last sync.");
      } else {
        setSyncNote("Open one of the Sorare Lineups pages below, then Sync.");
      }
    } catch (e) {
      setSyncNote(e instanceof Error ? e.message : "Sync failed.");
    } finally {
      setSyncing(false);
    }
  };

  const recapGroup = useMemo(
    () => groups.find((g) => g.phase !== "upcoming") ?? (weeks[0] ? null : (groups[0] ?? null)),
    [groups, weeks],
  );
  const recapData = useMemo(() => {
    return buildGameWeekRecapData({
      username: gallery?.username ?? null,
      group: recapGroup,
      weekSummary: weeks[0] ?? null,
      historyRecords: history,
      pulse,
    });
  }, [gallery?.username, recapGroup, weeks, history, pulse]);

  const exportRecap = async () => {
    if (!recapData) return;
    try {
      const outcome = await shareGameWeekRecapCard(recapData, recapGroup?.phase === "live");
      setRecapStatus(outcome === "copied" ? "Picture copied" : "Picture saved");
      window.setTimeout(() => setRecapStatus(null), 2500);
    } catch {
      setRecapStatus("Did not work");
    }
  };

  return (
    <div className={`rounded-2xl border border-white/8 bg-card p-3 ${groups.some((g) => g.phase === "live") ? "jam-attn-live" : ""}`}>
      <div className="mb-1.5 flex items-center gap-1.5">
        <TrendingUp className="h-3.5 w-3.5 text-sky-300" />
        <span className="text-xs font-semibold text-slate-100">Current Pro Progress</span>
        {snap && <span className="text-[11px] text-slate-400">synced {formatRelativeAge(snap.scannedAt)}</span>}
        <div className="ml-auto flex items-center gap-1">
          {recapData && (
            <button
              type="button"
              onClick={() => void exportRecap()}
              title="Copy a picture of this Game Week's results to share"
              className="jam-btn-secondary inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-semibold"
            >
              <ImageDown className="h-3 w-3" />
              {recapStatus ?? "Share"}
            </button>
          )}
          <button
            type="button"
            onClick={() => void sync()}
            disabled={syncing}
            title="Re-read your lineups from open sorare.com tabs"
            className="inline-flex items-center gap-1 rounded-lg border border-sky-400/40 px-2 py-1 text-[11px] font-semibold text-sky-200 hover:border-sky-300 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
            Sync
          </button>
        </div>
      </div>

      {groups.length === 0 && apiRows.length === 0 ? (
        <div className="space-y-1.5 text-[11px] text-slate-400">
          <p>
            Your lineups are private on Sorare, so they are read from your logged-in Sorare tab. Open the Lineups page
            once (live or upcoming Game Week) and they sync automatically.
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void openInActiveTab(buildArenaOngoingUrl())}
              className="rounded-lg border border-rose-400/40 px-2 py-1 font-semibold text-rose-200 hover:border-rose-300"
            >
              Live Game Week
            </button>
            <button
              type="button"
              onClick={() => void openInActiveTab(buildArenaLineupsUrl(openGw?.fixture.slug ?? null))}
              className="rounded-lg border border-sky-400/40 px-2 py-1 font-semibold text-sky-200 hover:border-sky-300"
            >
              Upcoming Game Week
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {(() => {
            const liveRows = groups
              .filter((g) => g.phase === "live")
              .flatMap((g) => g.rows);
            if (liveRows.length === 0) return null;
            const rankedLive = liveRows.filter((r) => r.rank && r.rank > 0);
            const bestRank = rankedLive.length > 0 ? Math.min(...rankedLive.map((r) => r.rank!)) : null;
            const scoredLive = liveRows.filter((r) => r.score !== null);
            const bestScore = scoredLive.length > 0 ? Math.max(...scoredLive.map((r) => r.score!)) : null;
            const rewardedCount = liveRows.filter((r) => r.status === "cash" || r.status === "rewarded").length;
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-rose-200">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
                  Live Standings ({liveRows.length})
                </span>
                <div className="flex flex-wrap items-center gap-1.5 font-bold tabular-nums">
                  {bestRank !== null && (
                    <span className="rounded-md border border-sky-400/35 bg-sky-500/15 px-1.5 py-px text-sky-200">
                      Best #{bestRank.toLocaleString()}
                    </span>
                  )}
                  {bestScore !== null && (
                    <span className="rounded-md border border-emerald-400/35 bg-emerald-500/15 px-1.5 py-px text-emerald-200">
                      Top {bestScore.toFixed(1)} pts
                    </span>
                  )}
                  <span className="text-[11px] font-semibold text-slate-300">
                    {rewardedCount}/{liveRows.length} in rewards
                  </span>
                </div>
              </div>
            );
          })()}
          {groups.map((g) => (
            <div key={g.fixtureSlug}>
              <div className="mb-1 flex items-center gap-1.5 text-[11px]">
                <span className={`rounded border px-1.5 py-px font-bold ${PHASE[g.phase].cls}`}>{PHASE[g.phase].label}</span>
                <span className="font-semibold text-slate-200">{g.fixtureName}</span>
                <span className="text-slate-400">
                  {g.rows.length} lineup{g.rows.length === 1 ? "" : "s"}
                </span>
              </div>
              <ul className="space-y-1 text-[11px]">
                {g.rows.map((p) => (
                  <li key={p.lineupId} className="flex items-center justify-between gap-2 rounded-lg border border-white/6 bg-inset px-2 py-1.5">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-100">{p.leaderboardName}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums text-slate-400">
                        {p.rank ? (
                          <span className="rounded border border-sky-400/35 bg-sky-500/15 px-1.5 py-px font-bold text-sky-200">
                            #{p.rank.toLocaleString()}
                            {p.totalEntries ? ` / ${p.totalEntries.toLocaleString()}` : ""}
                          </span>
                        ) : g.phase === "upcoming" ? (
                          <span>Ranks start at cutoff</span>
                        ) : (
                          <span>#--</span>
                        )}
                        {p.score !== null && g.phase !== "upcoming" && (
                          <span className="rounded border border-emerald-400/35 bg-emerald-500/15 px-1.5 py-px font-bold text-emerald-200">
                            {p.score.toFixed(1)} pts
                          </span>
                        )}
                        {p.topPct !== null && (
                          <span className="font-medium text-slate-300">top {p.topPct}%</span>
                        )}
                        {p.liveProjectedRank ? (
                          <span className="text-slate-400">proj. #{p.liveProjectedRank.toLocaleString()}</span>
                        ) : null}
                      </div>
                      {p.status === "outside" && p.ranksToReward ? (
                        <div className="mt-0.5 text-[11px] text-amber-300/80">{p.ranksToReward.toLocaleString()} ranks to rewards (est.)</div>
                      ) : null}
                      {g.phase === "upcoming" && p.playerNames.length > 0 && (
                        <div className="truncate text-[11px] text-slate-400">{p.playerNames.join(", ")}</div>
                      )}
                    </div>
                    <span className={`shrink-0 rounded border px-1.5 py-px text-[11px] font-semibold ${STATUS[p.status].cls}`}>
                      {STATUS[p.status].label}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {apiRows.map((p) => (
            <div key={p.lineupId} className="flex items-center justify-between gap-2 rounded-lg border border-white/6 bg-inset px-2 py-1 text-[11px] text-slate-200">
              <span className="truncate font-semibold">{p.leaderboardName}</span>
              <span className="flex shrink-0 items-center gap-1.5 tabular-nums text-[11px]">
                {p.rank ? <span className="font-bold text-sky-200">#{p.rank.toLocaleString()}</span> : null}
                {p.score !== null ? <span className="font-bold text-emerald-200">{p.score.toFixed(1)} pts</span> : null}
              </span>
            </div>
          ))}
          {groups.some((g) => g.phase === "live") && (
            <div className="text-[11px] text-slate-400">Reward places are estimated from last week&apos;s field of the same competition.</div>
          )}
        </div>
      )}
      {syncNote && <div className="mt-1 text-[11px] text-amber-300/90">{syncNote}</div>}

      {weeks.length > 0 && (
        <details className="cascade-section mt-2">
          <summary className="mb-1 flex cursor-pointer list-none items-center justify-between gap-2 py-1 text-[11px]">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-300">
              <ChevronRight className="cascade-chevron h-3.5 w-3.5 text-slate-400" />
              Past Game Weeks
            </span>
            {pulse && pulse.currentRewardStreak >= 2 && (
              <span className="rounded-full border border-emerald-400/35 bg-emerald-500/15 px-1.5 py-px text-[11px] font-semibold text-emerald-300">
                {pulse.currentRewardStreak} Game Weeks in a row
              </span>
            )}
          </summary>
          {pulse && (
            <div className="mb-1.5 grid grid-cols-4 gap-1 text-center">
              <div className="rounded-lg border border-white/6 bg-inset px-1 py-1">
                <div className="text-[11px] uppercase tracking-wide text-slate-400">Tracked</div>
                <div className="text-[11px] font-bold tabular-nums text-slate-100">{pulse.gameWeeks} GW</div>
              </div>
              <div className="rounded-lg border border-white/6 bg-inset px-1 py-1">
                <div className="text-[11px] uppercase tracking-wide text-slate-400">Reward %</div>
                <div className="text-[11px] font-bold tabular-nums text-emerald-300">{pulse.rewardHitRatePct}%</div>
              </div>
              <div className="rounded-lg border border-white/6 bg-inset px-1 py-1">
                <div className="text-[11px] uppercase tracking-wide text-slate-400">Cash %</div>
                <div className="text-[11px] font-bold tabular-nums text-emerald-200">{pulse.cashHitRatePct}%</div>
              </div>
              <div className="rounded-lg border border-white/6 bg-inset px-1 py-1">
                <div className="text-[11px] uppercase tracking-wide text-slate-400">Best</div>
                <div className="text-[11px] font-bold tabular-nums text-sky-300">
                  {pulse.bestTopPct !== null ? `Top ${pulse.bestTopPct}%` : "--"}
                </div>
              </div>
            </div>
          )}
          <table className="w-full text-[11px]">
            <thead>
              <tr className="text-left text-slate-400">
                <th className="font-medium">Game Week</th>
                <th className="font-medium">Lineups</th>
                <th className="font-medium">Rewards</th>
                <th className="font-medium">Cash</th>
                <th className="font-medium">Best</th>
              </tr>
            </thead>
            <tbody>
              {weeks.map((w) => (
                <tr key={w.fixtureSlug} className="border-t border-white/5 text-slate-200">
                  <td className="py-0.5">
                    {w.fixtureSlug.replace(/^nba-/, "")}
                    {!w.isFinal && <span className="text-amber-300"> (not final)</span>}
                  </td>
                  <td>{w.lineups}</td>
                  <td className="text-emerald-300">{w.rewarded}</td>
                  <td className="font-semibold text-emerald-200">{w.cash}</td>
                  <td>{w.bestTopPct !== null ? `top ${w.bestTopPct}%` : "--"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {weeks.some((w) => !w.isFinal) && (
            <p className="mt-1 text-[11px] text-slate-400">
              Not final: open that Game Week&apos;s lineups on Sorare after it ends to save your final ranks.
            </p>
          )}
        </details>
      )}
    </div>
  );
}
