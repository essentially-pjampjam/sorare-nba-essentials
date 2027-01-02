import type { SetBoardSnapshot } from "../shared/types";
import { getCached, setCached } from "./cache";

interface RawAppearance {
  anyCard: { slug: string; pictureUrl?: string | null } | null;
  anyPlayer: { slug: string } | null;
  playerGameScore: { anyGame: { id: string } | null } | null;
  game: { id: string } | null;
  upcomingGame: { id: string } | null;
  score: number | null;
  plain: number | null;
  /** Empty once the game has started: Sorare then counts the bonus in points. */
  powerBreakdownOrPowerPointsBreakdown: Partial<Record<string, number | string>> | null;
}

interface RawStep {
  id: string;
  level: number;
  target?: number;
  state?: string;
  maxLineupsCount?: number;
  pendingLineupsCount?: number;
  lockedLineupsCount?: number;
  remainingLineupsCount?: number;
  myLineups?: Array<{ id: string; aasmState?: string; taskAppearances?: RawAppearance[] }>;
}

export interface SoloBoardResponse {
  currentUser: { setBoard: { steps?: RawStep[] } | null } | null;
}

const UUID = /[0-9a-f]{8}-[0-9a-f-]{27}/;

function bonusOf(a: RawAppearance): number | null {
  const plain = a.plain ?? 0;
  if (plain > 0 && (a.score ?? 0) >= plain) return Math.round(((a.score ?? 0) / plain) * 100) / 100;
  const parts = Object.entries(a.powerBreakdownOrPowerPointsBreakdown ?? {}).flatMap(([k, v]) =>
    k.endsWith("BasisPoints") && typeof v === "number" ? [v] : [],
  );
  return parts.length > 0 ? 1 + parts.reduce((t, v) => t + v, 0) / 10_000 : null;
}

/** Sorare's answer in the form of a page reading. Null when it holds no complete NBA Solo board. */
export function parseSoloBoard(data: SoloBoardResponse, nowMs: number): SetBoardSnapshot | null {
  const steps = data.currentUser?.setBoard?.steps ?? [];
  if (steps.length === 0 || steps.some((s) => !((s.target ?? 0) > 0))) return null;
  // Missed, won and cancelled teams are settled: only READY ones still count.
  const open = steps.flatMap((s) => s.myLineups ?? []).filter((l) => l.aasmState === "READY");
  return {
    byLogin: true,
    soloSteps: steps.map((s, i) => ({
      id: UUID.exec(s.id)?.[0] ?? "",
      level: i + 1,
      target: s.target ?? 0,
      state: s.state ?? "",
      maxLineups: s.maxLineupsCount || 4,
      pendingLineups: s.pendingLineupsCount ?? 0,
      lockedLineups: s.lockedLineupsCount ?? 0,
      remainingLineups: s.remainingLineupsCount ?? 0,
    })),
    teamIds: open.map((l) => l.id),
    teams: open.map((l) => ({
      id: l.id,
      cards: (l.taskAppearances ?? []).flatMap((a) => {
        if (!a.anyCard || !a.anyPlayer) return [];
        // The game he is scored in comes first: the next one can already be another game.
        const game = a.playerGameScore?.anyGame?.id ?? a.game?.id ?? a.upcomingGame?.id ?? "";
        const uuid = UUID.exec(game)?.[0];
        return [{ cardSlug: a.anyCard.slug, playerSlug: a.anyPlayer.slug, gameId: uuid ? `Game:${uuid}` : null, bonus: bonusOf(a), ...(a.anyCard.pictureUrl ? { pictureUrl: a.anyCard.pictureUrl } : {}) }];
      }),
    })),
    setEndDate: null,
    scannedAt: nowMs,
  };
}

const keyOf = (who: string) => `solo_board_login_v1:${who}`;
const FRESH_MS = 60_000;
/** On one of Sorare's Set pages a team may just have been entered. */
const FRESH_ON_PAGE_MS = 10_000;
/** After a refusal the page reading is used; asking again each minute would not help. */
const REFUSED_MS = 10 * 60_000;

const running = new Map<string, Promise<SetBoardSnapshot | null>>();

/** The Solo board with the login of `who`, kept for a minute. Null without a login or when Sorare refuses. */
export async function readSoloBoard(who: string, ask: () => Promise<SoloBoardResponse | null>, onSetPage = false): Promise<SetBoardSnapshot | null> {
  const key = keyOf(who);
  const cached = await getCached<SetBoardSnapshot | "refused">(key, REFUSED_MS);
  if (cached?.value === "refused") return null;
  const last = cached ? (cached.value as SetBoardSnapshot) : null;
  if (cached && Date.now() - cached.storedAt < (onSetPage ? FRESH_ON_PAGE_MS : FRESH_MS)) return last;
  const known = running.get(key);
  if (known) return known;
  const read = (async () => {
    try {
      const data = await ask();
      // The login can still be loading right after the start.
      if (!data) return last;
      const board = parseSoloBoard(data, Date.now());
      await setCached(key, board ?? "refused", REFUSED_MS);
      return board;
    } catch {
      // A busy minute or no connection is no refusal: the last answer stays good for a while.
      return last;
    } finally {
      running.delete(key);
    }
  })();
  running.set(key, read);
  return read;
}
