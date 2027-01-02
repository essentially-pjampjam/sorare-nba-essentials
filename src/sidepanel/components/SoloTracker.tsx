import { Activity } from "lucide-react";
import { useEffect, useState } from "react";
import { soloAdviceText, soloPlayerText, trackSoloTeam, trackedPlayers, type SoloAdvice, type SoloPlayerTrack, type SoloTeamTrack } from "../../calculators/soloTrackMath";
import { IS_WEB } from "../../shared/platform";
import type { GalleryCard, SetPlayCalls, SoloLive } from "../../shared/types";
import { getSoloLive, onSetPagesChanged } from "../api";
import { deltaColor, LineupCardStrip, signed, type LineupCardPreviewItem } from "./LineupCardStrip";

const ADVICE_COLOR: Record<SoloAdvice, string> = {
  reached: "text-emerald-300",
  keep: "text-emerald-300",
  not_started: "text-slate-300",
  long_shot: "text-slate-300",
  unlikely: "text-slate-300",
  swap: "text-sky-300",
  missed: "text-slate-400",
};

/** Test build only: three looks to choose from. The two not chosen are deleted before the release. */
export type SoloDesign = "A" | "B" | "C";

const hasDelta = (p: SoloPlayerTrack): p is SoloPlayerTrack & { against: number } => p.against !== null && p.expected > 0;

/** Points now, or the points to hope for. Whole numbers are cut, not rounded, like on Sorare. */
function cardStatus(p: SoloPlayerTrack, track: SoloTeamTrack, design: SoloDesign): NonNullable<LineupCardPreviewItem["status"]> {
  const score = Math.floor(p.score);
  const title = soloPlayerText(p, track);
  if (p.out && p.score === 0) return { text: "OUT", tone: "wait", title };
  if (p.state === "done") return { text: p.didNotPlay ? "DNP" : String(score), tone: "score", title, delta: design === "A" && hasDelta(p) ? p.against : null };
  if (p.hope === null) return { text: String(score), tone: "score", title };
  return p.state === "live" ? { text: `${score} / ${p.hope}`, tone: "live", title } : { text: `need ${p.hope}`, tone: "wait", title };
}

/** Design B: points as a bar, with a mark where the expectation is. */
function ExpectedBar({ p }: { p: SoloPlayerTrack }) {
  const end = Math.max(p.score, p.expected, p.hope ?? 0, 1) * 1.05;
  const at = (points: number) => `${Math.min(100, (points / end) * 100)}%`;
  const fill = p.state !== "done" ? "bg-sky-400/70" : (p.against ?? 0) >= 0 ? "bg-emerald-400/80" : "bg-rose-400/80";
  return (
    <div aria-hidden className="space-y-0.5 bg-slate-950/80 px-1 pb-1 pt-1.5">
      <div className="relative h-1 rounded bg-white/15">
        <div className={`h-full rounded ${fill}`} style={{ width: at(p.score) }} />
        <div className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded bg-white" style={{ left: at(p.expected) }} />
      </div>
      <div className={`text-center text-[11px] font-semibold leading-tight tabular-nums ${hasDelta(p) ? deltaColor(p.against) : "text-slate-400"}`}>
        {hasDelta(p) ? signed(p.against) : `exp. ${Math.round(p.expected)}`}
      </div>
    </div>
  );
}

const lastName = (name: string): string => name.split(" ").slice(1).join(" ") || name;

/** Design C: who is over, in one line. */
function AgainstLine({ players }: { players: SoloPlayerTrack[] }) {
  const over = players.filter(hasDelta);
  if (over.length === 0) return null;
  return (
    <p className="text-slate-400">
      Against expected:{" "}
      {over.map((p, i) => (
        <span key={p.cardSlug} className="whitespace-nowrap">
          {i > 0 && ", "}
          <span className="text-slate-200">{lastName(p.name)}</span> <span className={`font-semibold tabular-nums ${deltaColor(p.against)}`}>{signed(p.against)}</span>
        </span>
      ))}
    </p>
  );
}

const pct = (n: number): string => `${n > 0 && n < 1 ? "<1" : Math.round(n)}%`;

/** One entered team. The line under the cards gives the advice, or the details of the card pointed at. */
export function SoloTeamView({ track, target, label, cards, design }: { track: SoloTeamTrack; target: number; label: string; cards: GalleryCard[]; design: SoloDesign }) {
  const [pointed, setPointed] = useState<string | null>(null);
  const shown = track.players.find((p) => p.cardSlug === pointed);
  const begun = track.advice !== "not_started" && Math.round(track.startPct) !== Math.round(track.chancePct);
  return (
    <div className="space-y-1.5 rounded-xl border border-white/8 bg-inset p-2.5">
      <div className="flex items-baseline gap-2 tabular-nums">
        <span className="mr-auto font-semibold text-slate-200">
          {label}: {Math.floor(track.score)} / {target}
        </span>
        {begun && <span className="text-slate-400">from {pct(track.startPct)}</span>}
        <span className={`text-sm font-bold ${ADVICE_COLOR[track.advice]}`} title="Chance to reach the target">
          {pct(track.chancePct)}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded bg-white/10" title={`Likely final score: ${Math.round(track.expectedTotal)}`}>
        <div className="h-full bg-sky-400/70" style={{ width: `${Math.min(100, (track.score / target) * 100)}%` }} />
      </div>
      <LineupCardStrip
        onPoint={setPointed}
        cards={track.players.map((p) => {
          const card = cards.find((c) => c.slug === p.cardSlug);
          return {
            key: p.cardSlug,
            playerName: p.name,
            teamSlug: card?.teamSlug,
            rarity: "common" as const,
            pictureUrl: card?.pictureUrl,
            badge: p.bonus > 1.005 ? `+${Math.round((p.bonus - 1) * 100)}%` : null,
            status: cardStatus(p, track, design),
            below: design !== "B" ? undefined : p.out ? <div aria-hidden className="py-1.5 text-center text-[11px] text-slate-400">&ndash;</div> : <ExpectedBar p={p} />,
          };
        })}
      />
      {design === "C" && <AgainstLine players={track.players} />}
      {/* Room for two lines, so nothing below moves when a card is pointed at. */}
      <p className={`min-h-8 leading-4 ${shown ? "text-slate-200" : ADVICE_COLOR[track.advice]}`}>{shown ? soloPlayerText(shown, track) : soloAdviceText(track)}</p>
    </div>
  );
}

const DESIGN_KEY = "solo_design_test";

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
  const [design, setDesign] = useState<SoloDesign>(() => (localStorage.getItem(DESIGN_KEY) as SoloDesign | null) ?? "A");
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
      <div role="group" aria-label="Design" className="flex items-center gap-1 text-slate-400">
        <span className="mr-1">Test: design</span>
        {(["A", "B", "C"] as const).map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={design === d}
            onClick={() => {
              setDesign(d);
              localStorage.setItem(DESIGN_KEY, d);
            }}
            className={`min-h-6 min-w-7 cursor-pointer rounded-md border px-2 font-semibold transition ${design === d ? "border-sky-400/50 bg-sky-500/20 text-sky-100" : "border-white/10 bg-inset hover:text-slate-200"}`}
          >
            {d}
          </button>
        ))}
        <span className="ml-auto">
          {live.byLogin ? "Read with your login" : "Read from the Sorare page"}, {new Date(live.readAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </span>
      </div>
      {live.teams.length === 0 && !IS_WEB && (
        <p className="text-slate-400">Open your team&apos;s page on Sorare once (tap the step), so its players can be read.</p>
      )}
      {live.teams.map((team, i) => {
        const track = trackSoloTeam(trackedPlayers(team, live.games, cards, rate), live.target, nowMs, swaps?.[team.id]);
        return <SoloTeamView key={team.id} track={track} target={live.target} label={`Team ${i + 1}`} cards={cards} design={design} />;
      })}
    </section>
  );
}
