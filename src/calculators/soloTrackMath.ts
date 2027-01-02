import type { EnteredSoloTeam, GalleryCard, SetGameScores } from "../shared/types";
import { probabilityAtLeast } from "./entryEvMath";
import type { SoloSwap } from "./playOrSkipMath";
import { MODEL, singleGameCv } from "./modelTuning";
import { usGameDay } from "./vegasMath";

export interface TrackedPlayer {
  playerSlug: string;
  cardSlug: string;
  /** 1.25 = +25%, already in `expected` and `score`. */
  bonus: number;
  name: string;
  /** Expected points for the whole game, card bonus included. */
  expected: number;
  /** Points so far, card bonus included. */
  score: number;
  state: "pre" | "live" | "done";
  tipOffMs: number | null;
  /** Ruled out before the game: he will not score. */
  out?: boolean;
  /** Points without the card bonus, as Sorare shows them. */
  plain?: number;
  /** Of the card in the team, also when it is not among the loaded ones. */
  pictureUrl?: string;
  /** His game is over and he was not in it. */
  didNotPlay?: boolean;
}

export interface SoloPlayerTrack extends TrackedPlayer {
  /** Total to hope for from this player; null when his game is over. */
  hope: number | null;
  /** Points above (+) or below (-) the expectation; null until his game is over. */
  against: number | null;
  /** The team's chance now if he had scored just as expected, percent; null until his game is over. */
  usualChancePct: number | null;
}

export type SoloAdvice = "reached" | "missed" | "swap" | "unlikely" | "long_shot" | "keep" | "not_started";

export interface SoloTeamTrack {
  score: number;
  /** Most likely final total. */
  expectedTotal: number;
  /** Points still missing for the target. */
  needed: number;
  /** Chance to reach the target, percent. */
  chancePct: number;
  /** The same before the first game, percent. */
  startPct: number;
  /** What a new team would be worth; null when not known. */
  swap: SoloSwap | null;
  /** The next game of a player who has not started. */
  nextTipMs: number | null;
  /** When the team locks: the first game of any of its players, also one who is out. Null once it has. */
  lockMs: number | null;
  /** Players whose game is not over. */
  playersLeft: number;
  advice: SoloAdvice;
  players: SoloPlayerTrack[];
}

/** Share of a running game that is still to come, from the clock on the wall (estimate). */
export function shareLeft(tipOffMs: number | null, nowMs: number): number {
  if (tipOffMs === null) return 0.5;
  const { tipDelayMinutes, gameMinutes } = MODEL.soloTracker;
  const played = ((nowMs - tipOffMs) / 60_000 - tipDelayMinutes) / gameMinutes;
  return Math.max(MODEL.soloTracker.minShareLeft, Math.min(1, 1 - played));
}

/**
 * Sorare locks a team at the scheduled time, but its game data says "scheduled" until the real tip-off
 * about 10 minutes later (seen live 2026-12-31). So the clock decides whether the team can change. How much
 * of the game is still to come waits for Sorare's own status: a delayed game has used up nothing.
 */
const hasLocked = (p: TrackedPlayer, nowMs: number): boolean => p.state !== "pre" || (p.tipOffMs !== null && p.tipOffMs <= nowMs);

/** Where an entered Solo team stands and whether its cards are better used elsewhere. */
export function trackSoloTeam(players: TrackedPlayer[], target: number, nowMs: number, swap?: SoloSwap): SoloTeamTrack {
  const sdOf = (p: TrackedPlayer) => p.expected * singleGameCv(p.expected);
  const rows = players.map((p) => {
    const share = p.state === "done" || (p.out && p.score === 0) ? 0 : p.state === "live" ? shareLeft(p.tipOffMs, nowMs) : 1;
    return { p, toCome: p.expected * share, variance: sdOf(p) ** 2 * share };
  });
  const score = players.reduce((t, p) => t + p.score, 0);
  const toCome = rows.reduce((t, r) => t + r.toCome, 0);
  const sd = Math.sqrt(rows.reduce((t, r) => t + r.variance, 0));
  const needed = Math.max(0, target - score);
  const over = players.every((p) => p.state === "done");
  const chanceWith = (points: number) => (points >= target ? 100 : toCome <= 0 ? 0 : probabilityAtLeast(points + toCome, sd, target));
  const chancePct = chanceWith(score);
  const startPct = probabilityAtLeast(
    players.reduce((t, p) => t + p.expected, 0),
    Math.sqrt(players.reduce((t, p) => t + sdOf(p) ** 2, 0)),
    target,
  );
  const started = players.some((p) => hasLocked(p, nowMs));
  // A swap only helps while some of its players have not started: the others are free after tonight anyway.
  const waiting = players.filter((p) => p.tipOffMs !== null && !hasLocked(p, nowMs));
  const firstTip = (of: TrackedPlayer[]) => (of.length > 0 ? Math.min(...of.map((p) => p.tipOffMs!)) : null);
  const nextTipMs = firstTip(waiting.filter((p) => !p.out));
  const better = Boolean(swap) && nextTipMs !== null && swap!.belowPct - chancePct >= MODEL.soloTracker.swapMarginPct;
  const advice: SoloAdvice =
    needed <= 0
      ? "reached"
      : over
        ? "missed"
        : !started
          ? "not_started"
          : better
            ? "swap"
            : chancePct >= MODEL.soloTracker.longShotBelowPct
              ? "keep"
              : chancePct >= MODEL.soloTracker.unlikelyBelowPct
                ? "long_shot"
                : "unlikely";
  return {
    score: Math.round(score * 10) / 10,
    expectedTotal: Math.round((score + toCome) * 10) / 10,
    needed: Math.round(needed * 10) / 10,
    chancePct: Math.round(chancePct * 10) / 10,
    startPct: Math.round(startPct * 10) / 10,
    swap: swap ?? null,
    nextTipMs,
    lockMs: started ? null : firstTip(waiting),
    playersLeft: rows.filter((r) => r.toCome > 0).length,
    advice,
    players: rows.map(({ p, toCome: t }) => ({
      ...p,
      hope: t > 0 ? Math.round(p.score + (toCome > 0 ? (needed * t) / toCome : 0)) : null,
      // Both as they are shown, so the sum on the screen is right.
      against: p.state === "done" ? Math.floor(p.score) - Math.round(p.expected) : null,
      usualChancePct: p.state === "done" ? chanceWith(score - p.score + p.expected) : null,
    })),
  };
}

const pctText = (p: number): string => (p > 0 && p < 1 ? "under 1%" : `${Math.round(p)}%`);

const clockText = (ms: number): string => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** One or two plain sentences for the advice. */
export function soloAdviceText(track: SoloTeamTrack): string {
  const why = track.swap ? " A new team now would not be worth more." : "";
  switch (track.advice) {
    case "reached":
      return "Target reached. Claim it on Sorare.";
    case "missed":
      return `Missed by ${track.needed}. Sorare can still correct scores.`;
    case "swap": {
      const at = track.nextTipMs === null ? "" : ` before ${clockText(track.nextTipMs)}`;
      return `A new team is the better try now (${pctText(track.swap?.freshPct ?? 0)}, this one ${pctText(track.chancePct)}). If you want it: cancel this team on Sorare${at}, then enter a new one. A cancelled team costs its life, like a missed one.`;
    }
    case "unlikely":
      return `Very unlikely now, but let it run.${why}`;
    case "long_shot":
      return `A long shot. Let it run.${why}`;
    case "keep":
      return "Keep it.";
    case "not_started":
      return `Not started: you can still change it for free${track.lockMs === null ? "" : ` until ${clockText(track.lockMs)}`}.`;
  }
}

/** One player in words: what he scored with and without the bonus, what was expected, and what that did to the chance. */
export function soloPlayerText(p: SoloPlayerTrack, track: Pick<SoloTeamTrack, "chancePct">): string {
  const usual = Math.round(p.expected);
  if (p.state !== "done") {
    if (p.out && p.score === 0) return `${p.name}: out.`;
    if (p.hope === null) return `${p.name}: ${Math.floor(p.score)} points.`;
    const now = p.state === "live" ? `${Math.floor(p.score)} now, needs` : "needs";
    return `${p.name} ${now} ${p.hope} in total. Expected: ${usual}.`;
  }
  const score = Math.floor(p.score);
  const pct = Math.round((p.bonus - 1) * 100);
  const sum = pct > 0 && score > 0 ? `${score} (${Math.floor(p.plain ?? p.score / p.bonus)} +${pct}% card bonus)` : String(score);
  const first = p.didNotPlay ? `${p.name} did not play. Expected: ${usual}.` : `${p.name}: ${sum}, expected ${usual}.`;
  const moved = p.usualChancePct === null ? 0 : Math.round(track.chancePct) - Math.round(p.usualChancePct);
  return moved === 0 ? first : `${first} With ${usual} the team's chance would be ${pctText(p.usualChancePct ?? 0)}, not ${pctText(track.chancePct)}.`;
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
    const state = game?.state ?? "pre";
    // Readings before 3.1.5-exp14 say "no bonus" for a card whose game had started, so the card's own bonus counts too.
    const bonus = Math.max(entry.bonus ?? 1, card?.powerMultiplier ?? 1);
    const day = game ? usGameDay(game.tipOffIso) : "";
    const rated = card
      ? rate({ ...card, ...(line ? { sorareDailyProjected: line.projected, sorareClassicProjected: line.projected } : {}) }, day)
      : { points: (line?.projected ?? 0) * bonus, out: false };
    return {
      playerSlug: entry.playerSlug,
      cardSlug: entry.cardSlug,
      bonus,
      name: card?.playerName ?? nameFromSlug(entry.playerSlug),
      // After the game the tool's own number is about the next one. Sorare keeps what it expected from this game.
      expected: state === "done" && line && line.projected > 0 ? line.projected * bonus : rated.points,
      score: state === "pre" ? 0 : Math.round((line?.score ?? 0) * bonus * 10) / 10,
      state,
      tipOffMs: game ? Date.parse(game.tipOffIso) : null,
      ...((card?.pictureUrl ?? entry.pictureUrl) ? { pictureUrl: card?.pictureUrl ?? entry.pictureUrl } : {}),
      ...(state !== "pre" && line ? { plain: line.score } : {}),
      ...(state === "done" && line?.didNotPlay ? { didNotPlay: true } : {}),
      ...(rated.out && state !== "done" ? { out: true } : {}),
    };
  });
}
