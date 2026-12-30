import type { EnteredSoloTeam, GalleryCard, SetGameScores } from "../shared/types";
import { probabilityAtLeast } from "./entryEvMath";
import { MODEL, singleGameCv } from "./modelTuning";
import { usGameDay } from "./vegasMath";

export interface TrackedPlayer {
  playerSlug: string;
  name: string;
  /** Expected points for the whole game, card bonus included. */
  expected: number;
  /** Points so far, card bonus included. */
  score: number;
  state: "pre" | "live" | "done";
  tipOffMs: number | null;
  /** Ruled out before the game: he will not score. */
  out?: boolean;
}

export type SoloAdvice = "reached" | "missed" | "cancel" | "long_shot" | "keep" | "not_started";

export interface SoloTeamTrack {
  score: number;
  /** Most likely final total. */
  expectedTotal: number;
  /** Points still missing for the target. */
  needed: number;
  /** Chance to reach the target, percent. */
  chancePct: number;
  /** Players whose game is not over. */
  playersLeft: number;
  advice: SoloAdvice;
  players: Array<TrackedPlayer & { /** Total to hope for from this player; null when his game is over. */ hope: number | null }>;
}

/** Share of a running game that is still to come, from the clock on the wall (estimate). */
export function shareLeft(tipOffMs: number | null, nowMs: number): number {
  if (tipOffMs === null) return 0.5;
  const played = (nowMs - tipOffMs) / (MODEL.soloTracker.gameMinutes * 60_000);
  return Math.max(MODEL.soloTracker.minShareLeft, Math.min(1, 1 - played));
}

/** Where an entered Solo team stands and whether its cards are better used elsewhere. */
export function trackSoloTeam(players: TrackedPlayer[], target: number, nowMs: number): SoloTeamTrack {
  const rows = players.map((p) => {
    const share = p.state === "done" || (p.out && p.state === "pre") ? 0 : p.state === "live" ? shareLeft(p.tipOffMs, nowMs) : 1;
    const fullSd = p.expected * singleGameCv(p.expected);
    return { p, toCome: p.expected * share, variance: fullSd * fullSd * share };
  });
  const score = players.reduce((t, p) => t + p.score, 0);
  const toCome = rows.reduce((t, r) => t + r.toCome, 0);
  const sd = Math.sqrt(rows.reduce((t, r) => t + r.variance, 0));
  const needed = Math.max(0, target - score);
  const over = players.every((p) => p.state === "done");
  const chancePct = needed <= 0 ? 100 : toCome <= 0 ? 0 : probabilityAtLeast(score + toCome, sd, target);
  const started = players.some((p) => p.state !== "pre");
  const advice: SoloAdvice =
    needed <= 0
      ? "reached"
      : over
        ? "missed"
        : !started
          ? "not_started"
          : chancePct < MODEL.soloTracker.cancelBelowPct
            ? "cancel"
            : chancePct < MODEL.soloTracker.longShotBelowPct
              ? "long_shot"
              : "keep";
  return {
    score: Math.round(score * 10) / 10,
    expectedTotal: Math.round((score + toCome) * 10) / 10,
    needed: Math.round(needed * 10) / 10,
    chancePct: Math.round(chancePct * 10) / 10,
    playersLeft: rows.filter((r) => r.toCome > 0).length,
    advice,
    players: rows.map(({ p, toCome: t }) => ({
      ...p,
      hope: t > 0 ? Math.round(p.score + (toCome > 0 ? (needed * t) / toCome : 0)) : null,
    })),
  };
}

/** One plain sentence for the advice. `livesFree` = lives without a team. */
export function soloAdviceText(track: SoloTeamTrack, livesFree: number): string {
  switch (track.advice) {
    case "reached":
      return "Target reached. Claim it on Sorare.";
    case "missed":
      return `Missed by ${track.needed}. Sorare can still correct scores.`;
    case "cancel":
      return livesFree > 0
        ? "Almost no chance left. Cancel it on Sorare to use the cards again now. The life is lost either way."
        : "Almost no chance left, but this is your last life. Cancelling sends you back to step 1 now.";
    case "long_shot":
      return "Long shot. Cancel only if you need these cards now: it costs the life for sure.";
    case "keep":
      return "Keep it.";
    case "not_started":
      return "Not started: you can still change it for free.";
  }
}

/** "tyrese-maxey-20001104" -> "Tyrese Maxey", for a card that is not in the loaded gallery. */
const nameFromSlug = (slug: string): string =>
  slug.replace(/-\d{6,8}(?:-\d+)?$/, "").replace(/(^|-)([a-z])/g, (_, dash: string, ch: string) => (dash ? " " : "") + ch.toUpperCase());

/** The players of an entered team, rated the same way as the suggested teams. */
export function trackedPlayers(
  team: EnteredSoloTeam,
  games: Record<string, SetGameScores>,
  cards: GalleryCard[],
  rate: (card: GalleryCard, day: string) => { points: number; out: boolean },
): TrackedPlayer[] {
  return team.cards.map((entry) => {
    const game = entry.gameId ? games[entry.gameId] : undefined;
    const line = game?.players[entry.playerSlug];
    const card = cards.find((c) => c.slug === entry.cardSlug) ?? null;
    const state = line?.didNotPlay ? "done" : (game?.state ?? "pre");
    const day = game ? usGameDay(game.tipOffIso) : "";
    const rated = card
      ? rate({ ...card, ...(line ? { sorareDailyProjected: line.projected, sorareClassicProjected: line.projected } : {}) }, day)
      : { points: (line?.projected ?? 0) * entry.bonus, out: false };
    return {
      playerSlug: entry.playerSlug,
      name: card?.playerName ?? nameFromSlug(entry.playerSlug),
      expected: rated.points,
      score: state === "pre" ? 0 : Math.round((line?.score ?? 0) * entry.bonus * 10) / 10,
      state,
      tipOffMs: game ? Date.parse(game.tipOffIso) : null,
      ...(rated.out ? { out: true } : {}),
    };
  });
}
