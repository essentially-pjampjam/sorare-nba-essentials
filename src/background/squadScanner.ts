import { IS_WEB } from "../shared/platform";
import { SET_BOARD_KEY, SQUAD_SNAPSHOT_KEY } from "../shared/setBoard";
import type { SetBoardSnapshot, SquadSnapshot } from "../shared/types";


/**
 * Runs inside the sorare.com page (MAIN world) and reads the Set Squad data Sorare already loaded
 * into its Apollo cache. No network request: the Squad is private, logged-in data that the public
 * API key cannot read. Must be self-contained (it is serialized by chrome.scripting).
 */
export function readSquadFromPage(): SquadSnapshot | { error: string } {
  type Ref = { __ref?: string } | null | undefined;
  type Entity = Record<string, unknown>;
  const client = (window as unknown as { __APOLLO_CLIENT__?: { cache: { extract: () => Record<string, Entity> } } })
    .__APOLLO_CLIENT__;
  if (!client) return { error: "Sorare page data not ready. Reload the Sorare tab and try again." };
  const ex = client.cache.extract();
  const deref = (r: unknown): Entity | null => {
    const ref = (r as Ref)?.__ref;
    return ref ? (ex[ref] ?? null) : null;
  };
  const user = (r: unknown) => {
    const u = deref(r);
    if (!u) return null;
    const slug = String(u.slug ?? "");
    return slug ? { slug, nickname: String(u.nickname ?? slug) } : null;
  };
  // Someone who also plays Football has both squads and both boards in the page: Sorare names the sport.
  const own = Object.entries(ex).filter(([k]) => k.startsWith("CurrentUser:")).flatMap(([, u]) => Object.entries(u));
  const mine = (field: RegExp) => deref(own.find(([f]) => field.test(f) && /"NBA"/.test(f))?.[1]);
  const squad = mine(/^squad\(/);
  if (!squad) return { error: "No Squad found. Open sorare.com/nba/series/squad in this tab first." };
  const squadBoard = mine(/^setBoard\(.*"SQUAD"/);
  const members = Array.isArray(squad.members)
    ? (squad.members as unknown[]).map(user).filter((u): u is { slug: string; nickname: string } => u !== null)
    : [];
  const steps = (Array.isArray(squadBoard?.steps) ? (squadBoard.steps as unknown[]) : [])
    .map(deref)
    // The Play page only holds each stage's state: without a target it is no reading.
    .filter((s): s is Entity => s !== null && Number(s.target) > 0)
    .map((s) => {
      const lineups = Array.isArray(s.squadLeaderboardLineups) ? (s.squadLeaderboardLineups as unknown[]) : [];
      const lineupUsers = lineups
        .map((r) => {
          const lineup = deref(deref(r)?.lineup);
          return lineup ? user(lineup.user) : null;
        })
        .filter((u): u is { slug: string; nickname: string } => u !== null);
      return {
        state: String(s.state ?? ""),
        target: Number(s.target ?? 0) || 0,
        totalLineups: Number(s.totalLineups ?? lineupUsers.length) || 0,
        minimumLineups: Number(s.minimumLineupsToStartStep ?? 3) || 3,
        totalScore: Number(s.totalScore ?? 0) || 0,
        lineupUsers,
      };
    })
    .sort((a, b) => a.target - b.target);
  return {
    squadName: String(squad.name ?? "Squad"),
    membersCount: Number(squad.membersCount ?? members.length) || members.length,
    maxMembersCount: Number(squad.maxMembersCount ?? 10) || 10,
    captainSlug: user(squad.captain)?.slug ?? null,
    members,
    steps,
    playsCurrentMatchday: typeof squad.playsCurrentMatchday === "boolean" ? squad.playsCurrentMatchday : null,
    nextMatchdayAt: typeof squadBoard?.nextMatchdayAt === "string" ? squadBoard.nextMatchdayAt : null,
    scannedAt: Date.now(),
  };
}

/** Runs inside the sorare.com page (MAIN world): the Set Solo board Sorare already loaded. No request, no click. */
export function readSoloBoardFromPage(): SetBoardSnapshot | null {
  type Entity = Record<string, unknown>;
  const client = (window as unknown as { __APOLLO_CLIENT__?: { cache: { extract: () => Record<string, Entity> } } })
    .__APOLLO_CLIENT__;
  if (!client) return null;
  const ex = client.cache.extract();
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  // Sorare keeps one board per sport in the page (Football has other targets): only the NBA one counts.
  const boardRef = Object.entries(ex)
    .filter(([k]) => k.startsWith("CurrentUser:"))
    .flatMap(([, u]) => Object.entries(u))
    .find(([f]) => /^setBoard\(.*"CAREER"/.test(f) && /"NBA"/.test(f))?.[1] as { __ref?: string } | null | undefined;
  const found = boardRef?.__ref ? ex[boardRef.__ref] : undefined;
  const board = Array.isArray(found?.steps) ? found : undefined;
  const pageStep = /\/nba\/series\/([0-9a-f-]{36})/.exec(window.location.pathname)?.[1];
  // A step's own page, opened directly, has no board: only that step and its teams.
  const stepRefs = board
    ? (board.steps as Array<{ __ref?: string }>)
    : Object.entries(ex)
        .filter(([k, v]) => k.startsWith("CareerStep:") && pageStep && k.includes(pageStep) && num(v.target) > 0 && Array.isArray(v.myLineups))
        .map(([k]) => ({ __ref: k }));
  if (!board && stepRefs.length !== 1) return null;
  const soloSteps = stepRefs
    .map((r, i) => ({ ref: r?.__ref ?? "", level: i + 1, s: r?.__ref ? ex[r.__ref] : undefined }))
    .filter((x): x is { ref: string; level: number; s: Entity } => num(x.s?.target) > 0)
    .map(({ ref, level, s }) => ({
      id: /Task:([0-9a-f-]{36})/.exec(ref)?.[1] ?? "",
      level,
      target: num(s.target),
      state: String(s.state ?? ""),
      maxLineups: num(s.maxLineupsCount) || 4,
      pendingLineups: num(s.pendingLineupsCount),
      lockedLineups: num(s.lockedLineupsCount),
      remainingLineups: num(s.remainingLineupsCount),
    }));
  // A half loaded board would look like another step.
  if (soloSteps.length === 0 || soloSteps.length !== stepRefs.length) return null;
  // Entered teams: ids stand on every Set page, the cards only on the page of the step.
  const refsIn = (v: unknown, out: string[] = []): string[] => {
    if (v && typeof v === "object") {
      const ref = (v as { __ref?: unknown }).__ref;
      if (typeof ref === "string") out.push(ref);
      else Object.values(v).forEach((x) => refsIn(x, out));
    }
    return out;
  };
  const idOf = (e: Entity | undefined): string => String(e?.id ?? "");
  const lineups = Object.entries(ex).filter(([k]) => /TaskLineup:/.test(k)).map(([, v]) => v);
  const open = new Set(lineups.filter((l) => l.aasmState === "READY").map(idOf));
  const lists = stepRefs.map((r) => (r?.__ref ? ex[r.__ref] : undefined)?.myLineups);
  const listed = lists.some((l) => Array.isArray(l));
  const teamIds = lists
    .flatMap((l) => refsIn(l))
    .map((ref) => idOf(ex[ref]))
    .filter((id) => open.has(id));
  const teams = lineups
    .filter((l) => Array.isArray(l.taskAppearances) && teamIds.includes(idOf(l)))
    .map((l) => ({
      id: idOf(l),
      cards: refsIn(l.taskAppearances).flatMap((ref) => {
        const a = ex[ref];
        const cardRef = refsIn(a?.anyCard)[0] ?? "";
        const cardSlug = /"slug":"([^"]+)"/.exec(cardRef)?.[1];
        const picture = Object.entries(ex[cardRef] ?? {}).find(([f, v]) => f.startsWith("pictureUrl") && typeof v === "string" && v.startsWith("https://"))?.[1] as string | undefined;
        const playerSlug = /^(.+)-\d{4}-common-/.exec(cardSlug ?? "")?.[1];
        if (!cardSlug || !playerSlug) return [];
        const game = refsIn(a).find((r) => /^GameOf/.test(r));
        const breakdown = (a.powerBreakdownOrPowerPointsBreakdown ?? {}) as Entity;
        const total = (suffix: string) => Object.entries(breakdown).reduce((t, [k, v]) => (k.endsWith(suffix) ? t + num(v) : t), 0);
        // Sorare switches the bonus from a percentage to points when the game starts (seen live 2026-12-31).
        const plain = num(a['score({"withBonus":false})']);
        const bonus =
          breakdown.__typename === "PowerPointsBreakdown"
            ? plain > 0
              ? Math.round((1 + total("Points") / plain) * 100) / 100
              : null
            : 1 + total("BasisPoints") / 10_000;
        return [{ cardSlug, playerSlug, gameId: /Game:[0-9a-f-]{36}/.exec(game ?? "")?.[0] ?? null, bonus, ...(picture ? { pictureUrl: picture } : {}) }];
      }),
    }))
    .filter((t, i, all) => t.cards.length > 0 && all.findIndex((x) => x.id === t.id) === i);
  const setEnd = Object.entries(ex)
    .filter(([k]) => /^CardSet:.*:nba"/.test(k))
    .map(([, v]) => Object.entries(v).find(([f, d]) => f.startsWith("endDate") && typeof d === "string")?.[1] as string | undefined)
    .filter((d): d is string => Boolean(d) && Date.parse(d as string) > Date.now())
    .sort()[0];
  return { ...(board ? {} : { onlyStep: true as const }), soloSteps, ...(listed ? { teamIds } : {}), teams, setEndDate: setEnd ?? null, scannedAt: Date.now() };
}

/** The saved board with the one step that was read; steps before it are done, later ones still locked. */
function withStep(previous: SetBoardSnapshot | null, read: SetBoardSnapshot): SetBoardSnapshot | null {
  const { onlyStep: _, ...rest } = read;
  const step = read.soloSteps[0];
  const at = previous?.soloSteps.findIndex((s) => Boolean(s.id) && s.id === step.id) ?? -1;
  // Its number is only known from the board, which the Play page has.
  if (!previous || at < 0) return null;
  const soloSteps = previous.soloSteps.map((s, i) =>
    i === at ? { ...step, level: s.level } : { ...s, state: i < at ? "CLAIMED" : "LOCKED" },
  );
  return { ...rest, soloSteps, setEndDate: read.setEndDate ?? previous.setEndDate };
}

/** Pages without a team's cards keep what the step's page said; settled teams drop out. */
export function mergeSetBoards(previous: SetBoardSnapshot | null, read: SetBoardSnapshot): SetBoardSnapshot | null {
  const next = read.onlyStep ? withStep(previous, read) : read;
  if (!next) return previous;
  const old = previous?.teams ?? [];
  // This page does not list the lineups at all: nothing is known to have changed.
  if (!next.teamIds) return { ...next, teamIds: previous?.teamIds, teams: old };
  const teams = (next.teamIds ?? []).flatMap((id) => {
    const now = next.teams?.find((t) => t.id === id);
    const before = old.find((t) => t.id === id);
    if (!now) return before ? [before] : [];
    // The first game read stays: after it Sorare may name the player's following game.
    const cards = now.cards.map((c) => {
      const known = before?.cards.find((b) => b.cardSlug === c.cardSlug);
      return { ...c, gameId: known?.gameId ?? c.gameId, bonus: c.bonus ?? known?.bonus ?? null, ...(c.pictureUrl ?? known?.pictureUrl ? { pictureUrl: c.pictureUrl ?? known?.pictureUrl } : {}) };
    });
    return [{ ...now, cards }];
  });
  return { ...next, teams };
}

export async function getSavedSetBoard(): Promise<SetBoardSnapshot | null> {
  const stored = await chrome.storage.local.get(SET_BOARD_KEY);
  return (stored[SET_BOARD_KEY] as SetBoardSnapshot | undefined) ?? null;
}

/**
 * Reads the Solo board and the Squad from open Set pages, else returns what was read last.
 * `byLogin` = the Solo board from Sorare itself. It is used instead of the pages when it answers: an old tab
 * that says something else would look like a change each time.
 */
export async function readSetBoards(
  tabId?: number,
  byLogin?: (onSetPage: boolean) => Promise<SetBoardSnapshot | null>,
): Promise<{ board: SetBoardSnapshot | null; squad: SquadSnapshot | null }> {
  const own = (await byLogin?.(tabId !== undefined).catch(() => null)) ?? null;
  if (own) {
    const before = await getSavedSetBoard();
    const merged = mergeSetBoards(before, { ...own, setEndDate: own.setEndDate ?? before?.setEndDate ?? null });
    if (merged) await chrome.storage.local.set({ [SET_BOARD_KEY]: merged });
  }
  // The website has no Sorare pages: without an answer a saved board could be another manager's.
  if (IS_WEB) return { board: own && (await getSavedSetBoard()), squad: null };
  if (chrome.scripting) {
    // The tab used last has the newest data, so it is read last. Saved once: two tabs that differ must
    // not look like a change each time.
    const ids =
      tabId !== undefined
        ? [tabId]
        : (await chrome.tabs.query({ url: ["https://sorare.com/nba/series*"] }))
            .sort((a, b) => (a.lastAccessed ?? 0) - (b.lastAccessed ?? 0))
            .map((t) => t.id);
    const saved = await getSavedSetBoard();
    let latest = saved;
    let squadRead: SquadSnapshot | null = null;
    for (const id of ids) {
      if (id === undefined) continue;
      try {
        if (!own) {
          const [solo] = await chrome.scripting.executeScript({ target: { tabId: id }, world: "MAIN", func: readSoloBoardFromPage });
          if (solo?.result) latest = mergeSetBoards(latest, solo.result);
        }
        const [squad] = await chrome.scripting.executeScript({ target: { tabId: id }, world: "MAIN", func: readSquadFromPage });
        const data = squad?.result as SquadSnapshot | { error: string } | undefined;
        // Other Set pages only hold a stub of the Squad: keep the last full reading then.
        if (data && !("error" in data) && data.steps.length > 0) squadRead = data;
      } catch {
        // The tab was closed or is still loading: use the last reading.
      }
    }
    if (latest && latest !== saved) await chrome.storage.local.set({ [SET_BOARD_KEY]: latest });
    if (squadRead) await saveSquadSnapshot(squadRead);
  }
  const [board, squad] = await Promise.all([getSavedSetBoard(), getSavedSquadSnapshot()]);
  return { board, squad };
}

export async function getSavedSquadSnapshot(): Promise<SquadSnapshot | null> {
  const stored = await chrome.storage.local.get(SQUAD_SNAPSHOT_KEY);
  const saved = stored[SQUAD_SNAPSHOT_KEY] as SquadSnapshot | undefined;
  // Readings before 3.1.5-exp6 could hold stages without a target ("0 / 0 pts").
  return saved ? { ...saved, steps: saved.steps.filter((s) => s.target > 0) } : null;
}

/** Reads the Squad from the user's open sorare.com Squad tab and saves it (keeps known members). */
export async function scanSquadFromOpenTab(): Promise<SquadSnapshot> {
  if (!chrome.scripting) throw new Error("Reload the extension to grant the page-reading permission.");
  const tabs = await chrome.tabs.query({ url: ["https://sorare.com/nba/series/squad*"] });
  const tab = tabs.find((t) => t.active) ?? tabs[0];
  if (!tab?.id) throw new Error("Open sorare.com/nba/series/squad (Set > Squad) in a tab, then Scan again.");
  const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: readSquadFromPage });
  const data = result?.result as SquadSnapshot | { error: string } | undefined;
  if (!data) throw new Error("Could not read the Squad page.");
  if ("error" in data) throw new Error(data.error);
  return saveSquadSnapshot(data);
}

async function saveSquadSnapshot(data: SquadSnapshot): Promise<SquadSnapshot> {
  const previous = await getSavedSquadSnapshot();
  // The member list loads only on the Members page: keep the last one when this scan lacks it.
  if (data.members.length === 0 && previous?.squadName === data.squadName) data.members = previous.members;
  if (data.steps.length === 0 && previous?.squadName === data.squadName) data.steps = previous.steps;
  await chrome.storage.local.set({ [SQUAD_SNAPSHOT_KEY]: data });
  return data;
}
