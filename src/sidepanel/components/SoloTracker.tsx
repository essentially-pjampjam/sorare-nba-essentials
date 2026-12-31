import { Activity } from "lucide-react";
import { useEffect, useState } from "react";
import { soloAdviceText, trackSoloTeam, trackedPlayers, type SoloAdvice } from "../../calculators/soloTrackMath";
import type { GalleryCard, SetPlayCalls, SoloLive } from "../../shared/types";
import { getSoloLive, onSetPagesChanged } from "../api";

const ADVICE_COLOR: Record<SoloAdvice, string> = {
  reached: "text-emerald-300",
  keep: "text-emerald-300",
  not_started: "text-slate-300",
  long_shot: "text-slate-300",
  unlikely: "text-slate-300",
  swap: "text-sky-300",
  missed: "text-slate-400",
};

/** Entered Solo teams: score, chance and whether the cards are better used elsewhere. */
export function SoloTracker({
  cards,
  rate,
  refreshKey,
  swaps,
}: {
  cards: GalleryCard[];
  rate: (card: GalleryCard, day: string) => { points: number; out: boolean };
  refreshKey: unknown;
  /** Per team id: what a new team would be worth. */
  swaps?: SetPlayCalls["soloSwaps"];
}) {
  const [live, setLive] = useState<SoloLive | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const running = Object.values(live?.games ?? {}).some((g) => g.state === "live" || (g.state === "pre" && Date.parse(g.tipOffIso) <= nowMs));
  useEffect(() => {
    let alive = true;
    const load = () => {
      getSoloLive()
        .then((l) => {
          if (!alive) return;
          setLive(l);
          setNowMs(Date.now());
        })
        .catch(() => {});
    };
    load();
    // Nobody looks at a hidden panel: it loads again when it is shown.
    const loadIfSeen = () => {
      if (document.visibilityState === "visible") load();
    };
    const timer = setInterval(loadIfSeen, running ? 60_000 : 5 * 60_000);
    document.addEventListener("visibilitychange", loadIfSeen);
    const stop = onSetPagesChanged(load);
    return () => {
      alive = false;
      stop();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", loadIfSeen);
    };
  }, [refreshKey, running]);

  // The clock moves between two loads too, so a team never reads "not started" after its first game is due.
  useEffect(() => {
    const clock = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(clock);
  }, []);

  if (!live) return null;
  return (
    <section aria-label="Your Solo teams" className="space-y-2 rounded-2xl border border-white/10 bg-card p-3 text-[11px]">
      <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
        <Activity className="h-3.5 w-3.5 text-sky-300" />
        Your Solo teams
        <span className="ml-auto font-normal text-slate-400 tabular-nums">
          Step {live.level} · {live.target} points
        </span>
      </h3>
      {live.teams.length === 0 && (
        <p className="text-slate-400">Open your team&apos;s page on Sorare once (tap the step), so its players can be read.</p>
      )}
      {live.teams.map((team, i) => {
        const track = trackSoloTeam(trackedPlayers(team, live.games, cards, rate), live.target, nowMs, swaps?.[team.id]);
        return (
          <div key={team.id} className="space-y-1.5 rounded-xl border border-white/8 bg-inset p-2.5">
            <div className="flex items-baseline justify-between gap-2 tabular-nums">
              <span className="font-semibold text-slate-200">
                Team {i + 1}: {Math.round(track.score)} / {live.target}
              </span>
              <span className={`text-sm font-bold ${ADVICE_COLOR[track.advice]}`} title={`Chance to reach the target (${track.startPct < 1 ? "<1" : Math.round(track.startPct)}% before the first game)`}>
                {track.chancePct > 0 && track.chancePct < 1 ? "<1" : Math.round(track.chancePct)}%
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded bg-white/10" title={`Likely final score: ${Math.round(track.expectedTotal)}`}>
              <div className="h-full bg-sky-400/70" style={{ width: `${Math.min(100, (track.score / live.target) * 100)}%` }} />
            </div>
            <ul className="grid grid-cols-5 gap-1 text-center">
              {track.players.map((p) => (
                <li key={p.playerSlug} className="min-w-0" title={p.hope === null ? p.name : `${p.name}: usually ${Math.round(p.expected)}, hope for ${p.hope}`}>
                  <div className="truncate text-slate-300">{p.name.split(" ").slice(1).join(" ") || p.name}</div>
                  <div className={`font-semibold tabular-nums ${p.state === "live" ? "text-sky-200" : p.state === "done" ? "text-slate-100" : "text-slate-400"}`}>
                    {p.out && p.state !== "done" && p.score === 0 ? "OUT" : p.state === "pre" ? "-" : Math.round(p.score)}
                    {p.state === "live" && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-rose-400" title="Playing now" />}
                  </div>
                  <div className="text-slate-400 tabular-nums">{p.hope === null ? "final" : `need ${p.hope}`}</div>
                </li>
              ))}
            </ul>
            <p className={ADVICE_COLOR[track.advice]}>{soloAdviceText(track)}</p>
          </div>
        );
      })}
    </section>
  );
}
