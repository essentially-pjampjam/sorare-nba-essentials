import { pageLineupAsEntry, sharedPlayerCount } from "../shared/domLineupMerge";
import type { CurrentLineupEntry, PageLineup, PageLineupSnapshot, So5FixtureSummary } from "../shared/types";
import { isGameWeekLocked, selectOpenGameWeek } from "./countdownMath";
import { fixtureFromLeaderboard, leaderboardKind } from "./proProgressMath";

/** "So5Lineup:<uuid>", "page:So5Lineup:<uuid>" and "...~so5-lineup~<uuid>" all end with the same uuid. */
function lineupUuid(id: string): string {
  return id.split(/[:~]/).pop() ?? id;
}

/** The Game Week a lineup belongs to, or null when nothing on it says so. */
function lineupWeek(entry: CurrentLineupEntry): string | null {
  if (entry.fixtureSlug) return entry.fixtureSlug;
  const week = fixtureFromLeaderboard(entry.leaderboardSlug);
  return week && week !== entry.leaderboardSlug ? week : null;
}

function normalizeName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function containsAll(wanted: string[], have: string[]): boolean {
  const set = new Set(have);
  return wanted.length > 0 && wanted.every((w) => set.has(w));
}

/** False only when both name a Sorare competition and they differ (page readings can carry a guessed name). */
function sameCompetition(entry: CurrentLineupEntry, page: PageLineup): boolean {
  const a = leaderboardKind(entry.leaderboardSlug);
  const b = leaderboardKind(page.leaderboardSlug);
  return !a.startsWith("nba_") || !b.startsWith("nba_") || a === b;
}

function sameStarters(entry: CurrentLineupEntry, page: PageLineup): boolean {
  if (!sameCompetition(entry, page)) return false;
  return (
    containsAll(entry.cardSlugs, page.cardSlugs) ||
    containsAll((entry.playerNames ?? []).map(normalizeName), page.playerNames.map(normalizeName))
  );
}

/**
 * Lineups that can still be changed: those entered for the open Game Week, before its cutoff.
 * Lineups of a running or finished Game Week are locked on Sorare, so they must never get swap,
 * replace or buy advice.
 *
 * A lineup whose Game Week is unknown is kept, unless Sorare's own page data shows the same
 * lineup as running, or the listed Game Week has already locked. Editable lineups that only the
 * page data has yet are added.
 */
export function editableLineups(
  lineups: CurrentLineupEntry[],
  pageSnap: PageLineupSnapshot | null | undefined,
  fixtures: So5FixtureSummary[],
  nowMs: number,
): CurrentLineupEntry[] {
  if (isGameWeekLocked(fixtures, nowMs)) return [];
  const pageLineups = pageSnap?.lineups ?? [];
  const openWeek = selectOpenGameWeek(fixtures, nowMs)?.fixture.slug ?? null;

  const pageIsEditable = (page: PageLineup): boolean => {
    if (page.fixtureState !== "opened") return false;
    if (openWeek && page.fixtureSlug) return page.fixtureSlug === openWeek;
    const cutoffMs = page.cutOffDate ? Date.parse(page.cutOffDate) : NaN;
    return !(cutoffMs <= nowMs);
  };
  const pageByUuid = new Map(pageLineups.map((p) => [lineupUuid(p.id), p]));

  const editable = lineups.filter((entry) => {
    const page = pageByUuid.get(entry.sorareLineupId ?? lineupUuid(entry.id));
    if (page) return pageIsEditable(page);
    const week = lineupWeek(entry);
    if (week && openWeek) return week === openWeek;
    const twins = pageLineups.filter((p) => (!week || p.fixtureSlug === week) && sameStarters(entry, p));
    return twins.length === 0 || twins.some(pageIsEditable);
  });
  const uuids = new Set(editable.map((e) => e.sorareLineupId ?? lineupUuid(e.id)));
  const missing = pageLineups.filter(
    (p) =>
      pageIsEditable(p) &&
      !uuids.has(lineupUuid(p.id)) &&
      // A page reading without an id may already show a newer version of this lineup.
      !editable.some(
        (e) =>
          e.source === "dom" &&
          !e.sorareLineupId &&
          sameCompetition(e, p) &&
          sharedPlayerCount(e, pageLineupAsEntry(p, nowMs)) >= 3,
      ),
  );
  return [...editable, ...missing.map((p) => pageLineupAsEntry(p, pageSnap?.scannedAt ?? nowMs))];
}
