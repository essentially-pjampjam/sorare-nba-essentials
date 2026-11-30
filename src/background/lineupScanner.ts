import type { CurrentLineupEntry, PageLineup, PageLineupSnapshot } from "../shared/types";

const PAGE_LINEUPS_KEY = "page_lineups_v1";

type PageReadResult = { userSlug: string; lineups: PageLineup[] } | { error: string };

/**
 * Runs inside a sorare.com tab (MAIN world) and reads the manager's own lineups from the data
 * Sorare already loaded into its Apollo cache. Lineups (live and before cutoff) are private,
 * logged-in data: the public API (even with a key) returns none of them. No network request.
 * Must be self-contained (chrome.scripting serializes it).
 */
export function readLineupsFromPage(): PageReadResult {
  type Entity = Record<string, unknown>;
  const client = (window as unknown as { __APOLLO_CLIENT__?: { cache: { extract: () => Record<string, Entity> } } })
    .__APOLLO_CLIENT__;
  if (!client) return { error: "Sorare page data not ready." };
  const ex = client.cache.extract();
  const deref = (r: unknown): Entity | null => {
    const ref = (r as { __ref?: string } | null | undefined)?.__ref;
    return ref ? (ex[ref] ?? null) : null;
  };
  const str = (v: unknown): string => (typeof v === "string" ? v : "");
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const me = Object.entries(ex).find(([k]) => k.startsWith("CurrentUser"))?.[1];
  const userSlug = str(me?.slug);
  if (!userSlug) return { error: "Not logged in on this Sorare tab." };

  // Rankings carry rank / score and point at the lineup and its leaderboard.
  const rankingByLineup = new Map<string, Entity>();
  for (const [k, v] of Object.entries(ex)) {
    if (!k.startsWith("So5Ranking:")) continue;
    const ref = (v.so5Lineup as { __ref?: string } | undefined)?.__ref;
    if (ref) rankingByLineup.set(ref, v);
  }

  const lineups: PageLineup[] = [];
  for (const [key, l] of Object.entries(ex)) {
    if (!key.startsWith("So5Lineup:")) continue;
    if (str(deref(l.user)?.slug) !== userSlug) continue;
    if (l.cancelledAt || l.draft === true || l.hidden === true) continue;
    const ranking = rankingByLineup.get(key) ?? null;
    const lb = deref(ranking?.so5Leaderboard) ?? deref(l.so5Leaderboard);
    const fixture = deref(lb?.so5Fixture);
    const apKey = Object.keys(l).find((k) => k.startsWith("so5Appearances"));
    const appearances = (Array.isArray(apKey ? l[apKey] : null) ? (l[apKey as string] as unknown[]) : [])
      .map(deref)
      .filter((a): a is Entity => a !== null);
    const cardSlugs: string[] = [];
    const playerNames: string[] = [];
    const teamSlugs: Array<string | null> = [];
    for (const a of appearances) {
      const card = deref(a.anyCard);
      const player = deref(a.anyPlayer);
      const cSlug = str(card?.slug);
      const pName = str(player?.displayName) || str(card?.name);
      if (!cSlug && !pName) continue;
      const team =
        deref(card?.anyTeam) ??
        deref(card?.team) ??
        deref(player?.activeClub) ??
        deref(player?.anyTeam) ??
        deref(a.anyTeam);
      const tSlug = str(team?.slug);
      if (cSlug) cardSlugs.push(cSlug);
      if (pName) {
        playerNames.push(pName);
        teamSlugs.push(tSlug || null);
      }
    }
    const leaderboardSlug = str(lb?.slug);
    if (!leaderboardSlug && cardSlugs.length === 0) continue;
    lineups.push({
      id: str(l.id) || key,
      name: str(l.name) || str(lb?.displayName) || "Lineup",
      leaderboardSlug,
      leaderboardName: str(lb?.displayName) || str(l.name) || "Sorare Pro",
      fixtureSlug: str(fixture?.slug) || (leaderboardSlug.includes("-nba_") ? leaderboardSlug.split("-nba_")[0] : ""),
      fixtureName: str(fixture?.displayName),
      fixtureState: str(fixture?.aasmState),
      cutOffDate: str(fixture?.cutOffDate) || str(lb?.cutOffDate) || null,
      endDate: str(fixture?.endDate) || null,
      cardSlugs: cardSlugs.slice(0, 5),
      playerNames: playerNames.slice(0, 5),
      teamSlugs: teamSlugs.some(Boolean) ? teamSlugs.slice(0, 5) : undefined,
      rank: num(ranking?.ranking) ?? num(ranking?.rank) ?? num(l.ranking),
      liveProjectedRank:
        num(ranking?.liveProjectedRanking) ?? num(ranking?.projectedRanking),
      score: num(ranking?.score) ?? num(ranking?.totalScore) ?? num(l.score),
      totalEntries:
        num(lb?.so5LineupsCount) ?? num(lb?.entriesCount) ?? num(ranking?.totalEntries),
      canEdit: l.canEdit === true || l.updatable === true,
    });
  }
  return { userSlug, lineups };
}

export async function getSavedPageLineups(username?: string): Promise<PageLineupSnapshot | null> {
  const stored = await chrome.storage.local.get(PAGE_LINEUPS_KEY);
  const snap = (stored[PAGE_LINEUPS_KEY] as PageLineupSnapshot | undefined) ?? null;
  if (!snap) return null;
  if (username && snap.userSlug !== username.trim().toLowerCase()) return null;
  return snap;
}

/** Drops lineups of Game Weeks that ended more than a day ago. */
function pruneFinished(lineups: PageLineup[], nowMs: number): PageLineup[] {
  return lineups.filter((l) => {
    if (l.fixtureState === "closed") return false;
    const end = l.endDate ? Date.parse(l.endDate) : NaN;
    return !Number.isFinite(end) || end + 24 * 3600_000 > nowMs;
  });
}

/** True only on full /nba/lineups overview pages where all lineups of a Game Week are shown. */
export function isFullLineupsOverviewUrl(url: string | undefined): boolean {
  return Boolean(
    url &&
      /^https:\/\/sorare\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?nba\/lineups(\/|$)/i.test(url),
  );
}

/**
 * Merges a fresh page read into the saved snapshot.
 * On full /nba/lineups overview pages (replaceWholeWeek = true), a Game Week the tab showed
 * replaces the saved lineups of that Game Week (so deleted lineups disappear); other weeks are kept.
 * On partial board / single-lineup pages (replaceWholeWeek = false), lineups are upserted by id
 * so sibling lineups in the same Game Week are never wiped.
 */
export function mergePageLineups(
  previous: PageLineupSnapshot | null,
  read: { userSlug: string; lineups: PageLineup[] },
  nowMs: number,
  replaceWholeWeek = true,
): PageLineupSnapshot {
  const base = previous && previous.userSlug === read.userSlug ? previous.lineups : [];
  let kept: PageLineup[];
  if (replaceWholeWeek) {
    const freshWeeks = new Set(read.lineups.map((l) => l.fixtureSlug));
    kept = base.filter((l) => !freshWeeks.has(l.fixtureSlug));
  } else {
    const freshIds = new Set(read.lineups.map((l) => l.id));
    kept = base.filter((l) => !freshIds.has(l.id));
  }
  return { userSlug: read.userSlug, lineups: pruneFinished([...kept, ...read.lineups], nowMs), scannedAt: nowMs };
}

async function readTab(tabId: number, tabUrl?: string): Promise<PageLineupSnapshot | null> {
  const [result] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: readLineupsFromPage });
  const data = result?.result as PageReadResult | undefined;
  if (!data || "error" in data) return null;
  // An empty read on a non-lineup page says nothing about the manager's lineups.
  if (data.lineups.length === 0) return null;
  const next = mergePageLineups(await getSavedPageLineups(), data, Date.now(), isFullLineupsOverviewUrl(tabUrl));
  await chrome.storage.local.set({ [PAGE_LINEUPS_KEY]: next });
  return next;
}

/** Reads lineups from every open sorare.com NBA tab. Returns the saved snapshot (fresh or not). */
export async function syncLineupsFromOpenTabs(username?: string): Promise<PageLineupSnapshot | null> {
  if (chrome.scripting && chrome.tabs?.query) {
    const tabs = await chrome.tabs
      .query({ url: ["https://sorare.com/nba/*", "https://sorare.com/*/nba/*"] })
      .catch(() => []);
    for (const t of tabs) {
      if (t.id) await readTab(t.id, t.url).catch(() => null);
    }
  }
  return getSavedPageLineups(username);
}

/** Re-reads lineups whenever a Sorare NBA page loads or navigates (the Lineups page fills its data late). */
export function watchLineupPages(onUpdate: (snap: PageLineupSnapshot) => void): void {
  if (!chrome.tabs?.onUpdated || !chrome.scripting) return;
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (!tab.url || !/^https:\/\/sorare\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?nba\b/i.test(tab.url)) return;
    if (info.status !== "complete" && !info.url) return;
    const currentUrl = tab.url;
    for (const delay of [3000, 8000]) {
      setTimeout(() => {
        void readTab(tabId, currentUrl)
          .then((snap) => {
            if (snap) onUpdate(snap);
          })
          .catch(() => undefined);
      }, delay);
    }
  });
}

/** Lineups of the open (before cutoff) Game Week, in the shape the swap / compare tools use. */
export function openPageLineupsAsEntries(snap: PageLineupSnapshot | null): CurrentLineupEntry[] {
  if (!snap) return [];
  return snap.lineups
    .filter((l) => l.fixtureState === "opened")
    .map((l) => ({
      id: `page:${l.id}`,
      name: l.name,
      leaderboardSlug: l.leaderboardSlug,
      leaderboardName: l.leaderboardName,
      draft: false,
      cardSlugs: l.cardSlugs,
      playerNames: l.playerNames,
      ...(l.teamSlugs ? { teamSlugs: l.teamSlugs } : {}),
      captainCardSlug: null,
      source: "page" as const,
      fixtureSlug: l.fixtureSlug,
      sorareLineupId: l.id.replace(/^So5Lineup:/, ""),
      detectedAt: snap.scannedAt,
      rank: l.rank,
      score: l.score,
    }));
}
