import type { PlayCall, PlayCallTone } from "../calculators/playOrSkipMath";
import type { SetPlayCalls } from "../shared/types";

const PILL_LABEL: Record<PlayCallTone, string> = {
  play: "Play",
  split: "Play",
  wait: "Skip",
  set: "Team set",
  ask: "Captain?",
  sit_out: "Skip",
  locked: "Running",
};

/** Green = go, amber = wait or careful, no color = nothing to decide. */
const TONE_CLASS: Record<PlayCallTone, string> = {
  play: "go",
  split: "go",
  set: "go",
  ask: "",
  wait: "hold",
  sit_out: "hold",
  locked: "",
};

export const PLAY_CALL_CSS = `
  .daily-pill.call-pill { color: #e2e8f0; background: rgba(255, 255, 255, 0.09); }
  .daily-pill.call-pill.go { color: #a7f3d0; background: rgba(16, 185, 129, 0.18); }
  .daily-pill.call-pill.hold { color: #fde68a; background: rgba(245, 158, 11, 0.17); }
  .call-box { padding: 8px 9px; border-radius: 10px; background: rgba(17, 23, 38, 0.75); border: 1px solid rgba(255, 255, 255, 0.09); }
  .call-box + .call-box { margin-top: 6px; }
  .call-mode { font-size: 11px; font-weight: 600; color: #94a3b8; }
  .call-title { margin: 1px 0 3px; font-size: 13px; font-weight: 700; color: #f8fafc; }
  .call-box.go .call-title { color: #6ee7b7; }
  .call-box.hold .call-title { color: #fcd34d; }
  .call-line { font-size: 11px; line-height: 1.4; color: #cbd5e1; }
`;

/** The Set page this path belongs to, or null where play-or-skip has no place. */
export function playCallPage(pathname: string): "solo" | "squad" | null {
  if (/\/nba\/series\/squad(?:\/|$)/.test(pathname)) return "squad";
  if (/\/nba\/series\/(?:play|[0-9a-f-]{36})(?:\/|$)/.test(pathname)) return "solo";
  return null;
}

export function playCallPill(call: PlayCall, page: "solo" | "squad"): { text: string; tone: string } {
  // "Play" alone means every life; a number says how many teams.
  const label =
    page === "solo" && call.enterToday && (call.tone === "split" || (call.tone === "play" && call.entered))
      ? `${call.entered ? "Add" : "Play"} ${call.enterToday}`
      : PILL_LABEL[call.tone];
  return { text: `${page === "squad" ? "Squad" : "Solo"}: ${label}`, tone: TONE_CLASS[call.tone] };
}

function box(mode: string, call: PlayCall): HTMLElement {
  const el = document.createElement("div");
  el.className = `call-box ${TONE_CLASS[call.tone]}`.trim();
  const add = (cls: string, text: string) => {
    const d = document.createElement("div");
    d.className = cls;
    d.textContent = text;
    el.appendChild(d);
  };
  add("call-mode", call.level && call.target ? `${mode} · step ${call.level} · ${call.target} points` : mode);
  add("call-title", call.title);
  for (const r of call.reasons) add("call-line", r);
  return el;
}

/** The same words as the panel, so the player sees how old the advice is. */
export function readAtLine(readAt: number): string {
  return `Read from Sorare at ${new Date(readAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`;
}

/** Fills the popover: the page's own mode first. */
export function renderPlayCalls(host: HTMLElement, calls: SetPlayCalls, page: "solo" | "squad"): void {
  const solo = calls.solo ? box("Solo", calls.solo) : null;
  const squad = calls.squad ? box("Squad", calls.squad) : null;
  const note = document.createElement("div");
  note.className = "call-line";
  note.style.marginTop = "6px";
  note.textContent = `Chances use the best teams from your own cards. Advice only: nothing is set or changed for you. ${readAtLine(calls.readAt)}`;
  host.replaceChildren(...(page === "squad" ? [squad, solo] : [solo, squad]).filter((n): n is HTMLElement => n !== null), note);
}
