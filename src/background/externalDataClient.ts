import { expectedMinutes, latestMinutesByName, type GameMinutes } from "../calculators/recentMinutesMath";
import { normalizePlayerName } from "../calculators/lineupOptimizerMath";
import {
  deriveGameOdds,
  classifyDifficulty,
  isInGameWeekRange,
  playedDayBefore,
  usGameDay,
  type TeamGameOdds,
} from "../calculators/vegasMath";
import {
  NBA_FINALS_HISTORY,
  parseEspnFinalsScoreboard,
  type NbaFinalsRecord,
} from "../calculators/wrappedMath";
import type {
  DailySlateGame,
  PlayerSeasonStats,
  InjuryReportEntry,
  NbaFeedStatus,
  InjuryStatus,
  TeamSlateSchedule,
} from "../shared/types";
import { getCached, setCached } from "./cache";

const ESPN_INJURIES_URL =
  "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries";
const ESPN_SCOREBOARD_URL =
  "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard";

interface EspnInjuriesPayload {
  injuries?: Array<{
    displayName?: string;
    injuries?: Array<{
      status?: string;
      shortComment?: string;
      details?: { returnDate?: string };
      athlete?: { displayName?: string };
    }>;
  }>;
}

interface EspnScoreboardPayload {
  events?: Array<{
    id?: string;
    date?: string;
    competitions?: Array<{
      date?: string;
      status?: {
        type?: {
          state?: "pre" | "in" | "post" | string;
          shortDetail?: string;
        };
      };
      competitors?: Array<{
        homeAway?: string;
        score?: string;
        team?: { displayName?: string; abbreviation?: string };
        records?: Array<{ summary?: string }>;
      }>;
      odds?: Array<{
        details?: string;
        overUnder?: number;
        spread?: number;
        homeTeamOdds?: { favorite?: boolean };
        awayTeamOdds?: { favorite?: boolean };
      }>;
    }>;
  }>;
}

function parseWinPct(summary: string | undefined): number | null {
  if (!summary) return null;
  const m = summary.match(/^(\d+)-(\d+)$/);
  if (!m) return null;
  const w = Number(m[1]);
  const l = Number(m[2]);
  if (w + l <= 0) return null;
  return w / (w + l);
}

function mapInjuryStatus(raw: string): InjuryStatus {
  const upper = raw.toUpperCase();
  if (upper.includes("OUT")) return "OUT";
  if (upper.includes("DOUBT")) return "DOUBTFUL";
  if (upper.includes("QUESTION")) return "QUESTIONABLE";
  if (upper.includes("DAY")) return "DAY_TO_DAY";
  return "ACTIVE";
}

function teamDisplayToSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function formatEspnDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

export interface GameWeekWindow {
  /** GW cutoff (first tip-off), ISO. */
  startIso: string;
  /** GW end, ISO. */
  endIso: string;
}

/**
 * ESPN scoreboard for each calendar day in [startMs, endMs] (max 7 days), merged and de-duplicated.
 * A failed day is asked once more; `complete` is false when one is still missing.
 * ESPN stopped answering `dates=A-B` ranges (checked 2026-11-20: 0 events), single days still work.
 */
async function fetchScoreboardDays(
  startMs: number,
  endMs: number,
): Promise<{ events: NonNullable<EspnScoreboardPayload["events"]>; complete: boolean } | null> {
  const days: string[] = [];
  for (let t = startMs; t <= endMs && days.length < 7; t += 86_400_000) {
    const d = formatEspnDate(new Date(t));
    if (!days.includes(d)) days.push(d);
  }
  const endDay = formatEspnDate(new Date(endMs));
  if (!days.includes(endDay) && days.length < 7) days.push(endDay);

  const fetchDay = (d: string): Promise<EspnScoreboardPayload | null> =>
    fetch(`${ESPN_SCOREBOARD_URL}?dates=${d}&limit=100`, {
      credentials: "omit",
      signal: AbortSignal.timeout(12_000),
    })
      .then((r) => (r.ok ? (r.json() as Promise<EspnScoreboardPayload>) : null))
      .catch(() => null);
  const results = await Promise.all(days.map(async (d) => (await fetchDay(d)) ?? fetchDay(d)));
  const seen = new Set<string>();
  const events: NonNullable<EspnScoreboardPayload["events"]> = [];
  for (const day of results) {
    for (const ev of day?.events ?? []) {
      const comp = ev.competitions?.[0];
      const key = `${comp?.date ?? ev.date}|${(comp?.competitors ?? []).map((c) => c.team?.displayName ?? "").join("|")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      events.push(ev);
    }
  }
  if (results.every((day) => day === null)) return null;
  return { events, complete: results.every((day) => day !== null) };
}

const LAST_GOOD_KEY = "jamassist_espn_last_good_v1";
const LAST_GOOD_MAX_AGE_MS = 24 * 3_600_000;

interface LastGoodContext extends NbaFeedStatus {
  windowKey: string;
  injuriesByName: Record<string, InjuryReportEntry>;
  gamesPerTeam: Record<string, number>;
  scheduleByTeam: Record<string, TeamSlateSchedule>;
}

function slateRangeMs(window?: GameWeekWindow | null): [number, number] {
  const startMs = window ? Date.parse(window.startIso) : Number.NaN;
  const endMs = window ? Date.parse(window.endIso) : Number.NaN;
  // ESPN dates are US calendar days, so pad the UTC window by 12h on the left, plus the day before
  // the first day: a team that played then starts on a back-to-back.
  const first = Number.isFinite(startMs) ? startMs : Date.now();
  const start = first - 36 * 3_600_000;
  const end = Number.isFinite(endMs) ? endMs : first + 3 * 86_400_000;
  return [start, end];
}

function readEspnInjuries(payload: EspnInjuriesPayload): Record<string, InjuryReportEntry> {
  const out: Record<string, InjuryReportEntry> = {};
  for (const team of payload.injuries ?? []) {
    const teamName = team.displayName ?? "NBA";
    for (const item of team.injuries ?? []) {
      const name = item.athlete?.displayName?.trim();
      if (!name) continue;
      const normalizedName = normalizePlayerName(name);
      const rawStatus = typeof item.status === "string" ? item.status : "Active";
      out[normalizedName] = {
        playerName: name,
        normalizedName,
        teamName,
        status: mapInjuryStatus(rawStatus),
        rawStatus,
        comment: item.shortComment ?? "",
        ...(item.details?.returnDate ? { returnDate: item.details.returnDate } : {}),
      };
    }
  }
  return out;
}

/** The current injury list (one ESPN request), or null when ESPN gave no usable answer. */
export async function fetchInjuriesOnly(): Promise<Record<string, InjuryReportEntry> | null> {
  try {
    const res = await fetch(ESPN_INJURIES_URL, { credentials: "omit", signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return null;
    const injuries = readEspnInjuries((await res.json()) as EspnInjuriesPayload);
    return Object.keys(injuries).length > 0 ? injuries : null;
  } catch {
    return null;
  }
}

/**
 * Fetches live NBA injuries & 4-day Gameweek scoreboard matchups from ESPN's unauthenticated JSON endpoints
 * (cached 10 minutes in chrome.storage.local, zero Sorare API impact).
 */
export async function fetchExternalNbaContext(gwWindow?: GameWeekWindow | null): Promise<{
  injuriesByName: Record<string, InjuryReportEntry>;
  gamesPerTeam: Record<string, number>;
  scheduleByTeam: Record<string, TeamSlateSchedule>;
  nbaFeed: NbaFeedStatus;
}> {
  const cacheKey = `espn_nba_context_v10:${gwWindow ? `${gwWindow.startIso}_${gwWindow.endIso}` : "next4d"}`;
  const cached = await getCached<{
    injuriesByName: Record<string, InjuryReportEntry>;
    gamesPerTeam: Record<string, number>;
    scheduleByTeam: Record<string, TeamSlateSchedule>;
    nbaFeed: NbaFeedStatus;
  }>(cacheKey);
  if (cached) {
    return cached.value;
  }

  const injuriesByName: Record<string, InjuryReportEntry> = {};
  const gamesPerTeam: Record<string, number> = {};
  const accByTeam: Record<
    string,
    {
      teamName: string;
      abbr: string;
      matchups: string[];
      oppWinPcts: number[];
      oppAbbrs: string[];
      liveGames: number;
      completedGames: number;
      upcomingGames: number;
      liveClockLabel: string | null;
      odds: TeamGameOdds[];
      rawGames: Array<{
        date: string;
        matchup: string;
        odds: TeamGameOdds | null;
        oppWinPct: number | null;
      }>;
    }
  > = {};

  const [injRes, sbRes] = await Promise.allSettled([
    fetch(ESPN_INJURIES_URL, {
      credentials: "omit",
      signal: AbortSignal.timeout(12_000),
    }).then((r) => (r.ok ? (r.json() as Promise<EspnInjuriesPayload>) : null)),
    fetchScoreboardDays(...slateRangeMs(gwWindow)),
  ]);

  const nowMs = Date.now();
  let injuriesAt: number | null = null;
  let scheduleAt: number | null = null;
  let scheduleComplete = false;
  const playedDaysByTeam: Record<string, Set<string>> = {};

  if (injRes.status === "fulfilled" && injRes.value?.injuries) {
    injuriesAt = nowMs;
    Object.assign(injuriesByName, readEspnInjuries(injRes.value));
  }

  if (sbRes.status === "fulfilled" && sbRes.value) {
    scheduleAt = nowMs;
    scheduleComplete = sbRes.value.complete;
    for (const ev of sbRes.value.events) {
      for (const comp of ev.competitions ?? []) {
        const gameDay = usGameDay(comp.date ?? ev.date ?? "");
        for (const c of comp.competitors ?? []) {
          if (c.team?.displayName) (playedDaysByTeam[teamDisplayToSlug(c.team.displayName)] ??= new Set()).add(gameDay);
        }
        // Only games inside the Game Week count (a player may play 2+ in one GW).
        if (!isInGameWeekRange(comp.date ?? ev.date, gwWindow)) continue;
        // Without a Game Week the list starts with the running game day.
        if (!gwWindow && gameDay < usGameDay(nowMs)) continue;
        const o = comp.odds?.[0];
        const gameOdds = deriveGameOdds(
          o
            ? {
                overUnder: o.overUnder,
                spread: o.spread,
                homeFavorite: o.homeTeamOdds?.favorite,
                awayFavorite: o.awayTeamOdds?.favorite,
              }
            : null,
        );
        const state = comp.status?.type?.state ?? "pre";
        const shortDetail = comp.status?.type?.shortDetail?.trim() ?? null;
        const competitors = comp.competitors ?? [];
        for (let i = 0; i < competitors.length; i += 1) {
          const c = competitors[i];
          const teamName = c.team?.displayName;
          if (!teamName) continue;
          const slug = teamDisplayToSlug(teamName);
          const abbr =
            c.team?.abbreviation ?? teamName.slice(0, 3).toUpperCase();
          gamesPerTeam[slug] = (gamesPerTeam[slug] ?? 0) + 1;

          const opp = competitors.find((_, idx) => idx !== i);
          const oppAbbr =
            opp?.team?.abbreviation ??
            opp?.team?.displayName?.slice(0, 3).toUpperCase() ??
            "OPP";
          const oppWin = parseWinPct(opp?.records?.[0]?.summary);
          const prefix = c.homeAway === "away" ? "@" : "vs ";

          if (!accByTeam[slug]) {
            accByTeam[slug] = {
              teamName,
              abbr,
              matchups: [],
              oppWinPcts: [],
              oppAbbrs: [],
              liveGames: 0,
              completedGames: 0,
              upcomingGames: 0,
              liveClockLabel: null,
              odds: [],
              rawGames: [],
            };
          }
          const sideOdds = gameOdds ? (c.homeAway === "away" ? gameOdds.away : gameOdds.home) : null;
          if (sideOdds) {
            accByTeam[slug].odds.push(sideOdds);
          }
          const matchupLabel = `${prefix}${oppAbbr}`;
          accByTeam[slug].matchups.push(matchupLabel);
          accByTeam[slug].rawGames.push({
            date: gameDay,
            matchup: matchupLabel,
            odds: sideOdds,
            oppWinPct: oppWin,
          });
          accByTeam[slug].oppAbbrs.push(oppAbbr);
          if (oppWin !== null) accByTeam[slug].oppWinPcts.push(oppWin);
          if (state === "in") {
            accByTeam[slug].liveGames += 1;
            if (shortDetail && !accByTeam[slug].liveClockLabel) {
              accByTeam[slug].liveClockLabel = `${prefix}${oppAbbr} ${shortDetail}`;
            }
          } else if (state === "post") {
            accByTeam[slug].completedGames += 1;
          } else {
            accByTeam[slug].upcomingGames += 1;
          }
        }
      }
    }
  }

  const scheduleByTeam: Record<string, TeamSlateSchedule> = {};
  for (const [slug, acc] of Object.entries(accByTeam)) {
    const firstOdds = acc.odds[0] ?? null;
    // overUnder / spread / ITT all describe the team's first game with a posted line.
    const firstItt = firstOdds?.impliedTeamTotal ?? null;
    const avgOppWin =
      acc.oppWinPcts.length > 0
        ? acc.oppWinPcts.reduce((s, v) => s + v, 0) / acc.oppWinPcts.length
        : 0.5;
    const difficultyTag: TeamSlateSchedule["difficultyTag"] =
      avgOppWin <= 0.45 ? "EASY" : avgOppWin >= 0.56 ? "TOUGH" : "NEUTRAL";

    const sortedGames = [...acc.rawGames].sort((a, b) => a.date.localeCompare(b.date));
    const gameContexts = sortedGames.map((g) => ({
      date: g.date,
      matchup: g.matchup,
      impliedTeamTotal: g.odds?.impliedTeamTotal ?? null,
      spread: g.odds?.spread ?? null,
      blowoutRisk: g.odds?.blowoutRisk ?? false,
      isBackToBack: playedDayBefore(g.date, playedDaysByTeam[slug] ?? []),
      oppWinPct: g.oppWinPct,
    }));

    scheduleByTeam[slug] = {
      teamSlug: slug,
      teamName: acc.teamName,
      abbr: acc.abbr,
      games: gamesPerTeam[slug] ?? acc.matchups.length,
      matchups: acc.matchups,
      hasBackToBack: gameContexts.some((g) => g.isBackToBack),
      difficultyTag,
      // No real defence-vs-position feed yet: every position gets the opponent-strength tag.
      dvpByPos: {
        G: classifyDifficulty(avgOppWin),
        F: classifyDifficulty(avgOppWin),
        C: classifyDifficulty(avgOppWin),
      },
      overUnder: firstOdds?.overUnder ?? null,
      spread: firstOdds?.spread ?? null,
      impliedTeamTotal: firstItt,
      blowoutRisk: acc.odds.some((g) => g.blowoutRisk),
      gameContexts,
      liveGames: acc.liveGames,
      completedGames: acc.completedGames,
      upcomingGames: acc.upcomingGames,
      liveClockLabel: acc.liveClockLabel,
    };
  }

  // ESPN down: use the last good answer (up to a day old) rather than "nobody is injured".
  const stored = (await chrome.storage.local.get(LAST_GOOD_KEY))[LAST_GOOD_KEY] as LastGoodContext | undefined;
  const usable = (at: number | null | undefined) => typeof at === "number" && nowMs - at < LAST_GOOD_MAX_AGE_MS;
  const useOldInjuries = injuriesAt === null && usable(stored?.injuriesAt);
  const useOldSchedule = !scheduleComplete && stored?.windowKey === cacheKey && usable(stored.scheduleAt);
  const result = {
    injuriesByName: useOldInjuries ? stored!.injuriesByName : injuriesByName,
    gamesPerTeam: useOldSchedule ? stored!.gamesPerTeam : gamesPerTeam,
    scheduleByTeam: useOldSchedule ? stored!.scheduleByTeam : scheduleByTeam,
    nbaFeed: {
      injuriesAt: useOldInjuries ? stored!.injuriesAt : injuriesAt,
      scheduleAt: useOldSchedule ? stored!.scheduleAt : scheduleAt,
      ...(scheduleAt !== null && !scheduleComplete && !useOldSchedule ? { scheduleIncomplete: true } : {}),
    },
  };
  // Only a complete answer is cached, so a failed part is asked again next time.
  if (injuriesAt !== null && scheduleComplete) await setCached(cacheKey, result);
  if (injuriesAt !== null || scheduleComplete) {
    // A schedule with a missing day never replaces the last good one.
    const keepOld = !scheduleComplete && !useOldSchedule;
    await chrome.storage.local.set({
      [LAST_GOOD_KEY]: {
        windowKey: keepOld ? (stored?.windowKey ?? cacheKey) : cacheKey,
        injuriesByName: result.injuriesByName,
        injuriesAt: result.nbaFeed.injuriesAt,
        gamesPerTeam: keepOld ? (stored?.gamesPerTeam ?? {}) : result.gamesPerTeam,
        scheduleByTeam: keepOld ? (stored?.scheduleByTeam ?? {}) : result.scheduleByTeam,
        scheduleAt: keepOld ? (stored?.scheduleAt ?? null) : result.nbaFeed.scheduleAt,
      } satisfies LastGoodContext,
    });
  }
  return result;
}

/**
 * Today's and tomorrow's NBA games (ESPN scoreboard, cached 10 min) for the Daily Picker window.
 * null = ESPN did not answer (not the same as "no games").
 * Independent of the Game Week window: the daily slate can fall between Game Weeks.
 */
export async function fetchDailySlateGames(nowMs: number = Date.now(), refresh = false): Promise<DailySlateGame[] | null> {
  const start = new Date(nowMs - 12 * 3_600_000);
  // Hourly key so tip-off states (pre / in / post) never lag behind by more than the 10 min TTL.
  const cacheKey = `espn_daily_slate_v4:${formatEspnDate(start)}:${new Date(nowMs).getUTCHours()}`;
  const cached = refresh ? null : await getCached<DailySlateGame[]>(cacheKey);
  if (cached) return cached.value;

  const payload = await fetchScoreboardDays(nowMs - 12 * 3_600_000, nowMs + 72 * 3_600_000);
  if (!payload) return null;
  const games = toSlateGames(payload.events);
  if (payload.complete) await setCached(cacheKey, games);
  return games;
}

/** All NBA games from now until `endMs` (at most a week), for the last days of a Set. Kept 10 minutes. */
export async function fetchGamesUntil(endMs: number, nowMs: number = Date.now()): Promise<DailySlateGame[] | null> {
  if (endMs <= nowMs) return [];
  const cacheKey = `espn_until_v1:${formatEspnDate(new Date(nowMs))}:${endMs}`;
  const cached = await getCached<DailySlateGame[]>(cacheKey);
  if (cached) return cached.value;
  const payload = await fetchScoreboardDays(nowMs - 12 * 3_600_000, endMs);
  if (!payload) return null;
  const games = toSlateGames(payload.events).filter((g) => Date.parse(g.tipOffIso) <= endMs);
  if (payload.complete) await setCached(cacheKey, games);
  return games;
}

function toSlateGames(events: NonNullable<EspnScoreboardPayload["events"]>): DailySlateGame[] {
  const games: DailySlateGame[] = [];
  for (const ev of events) {
    for (const comp of ev.competitions ?? []) {
      const tip = comp.date ?? ev.date;
      const home = comp.competitors?.find((c) => c.homeAway === "home");
      const away = comp.competitors?.find((c) => c.homeAway === "away");
      if (!tip || !home?.team?.displayName || !away?.team?.displayName) continue;
      const rawState = comp.status?.type?.state;
      games.push({
        id: `${tip}:${home.team.displayName}`,
        tipOffIso: tip,
        homeTeamSlug: teamDisplayToSlug(home.team.displayName),
        awayTeamSlug: teamDisplayToSlug(away.team.displayName),
        homeAbbr: home.team.abbreviation ?? home.team.displayName.slice(0, 3).toUpperCase(),
        awayAbbr: away.team.abbreviation ?? away.team.displayName.slice(0, 3).toUpperCase(),
        state: rawState === "in" ? "in" : rawState === "post" ? "post" : "pre",
      });
    }
  }
  return games;
}

interface EspnByAthletePayload {
  categories?: Array<{ name?: string; names?: string[] }>;
  athletes?: Array<{
    athlete?: { displayName?: string };
    categories?: Array<{ name?: string; values?: number[] }>;
  }>;
}

interface EspnBoxScorePayload {
  boxscore?: {
    players?: Array<{
      statistics?: Array<{
        names?: string[];
        labels?: string[];
        athletes?: Array<{ athlete?: { displayName?: string }; stats?: string[] }>;
      }>;
    }>;
  };
}

const RECENT_MINUTES_KEY = "jamassist_recent_minutes_v1";
const RECENT_MINUTES_DAYS = 9;
/** Longest wait for new box scores; the download goes on and the next load uses it. */
const RECENT_MINUTES_MAX_WAIT_MS = 4_000;

/** Minutes per player from one ESPN box score. */
export function parseBoxScoreMinutes(payload: EspnBoxScorePayload): Record<string, number> {
  const out: Record<string, number> = {};
  for (const team of payload.boxscore?.players ?? []) {
    const table = team.statistics?.[0];
    const col = (table?.names ?? table?.labels ?? []).indexOf("MIN");
    if (col < 0) continue;
    for (const a of table?.athletes ?? []) {
      const minutes = Number.parseFloat(a.stats?.[col] ?? "");
      if (a.athlete?.displayName && minutes > 0) out[normalizePlayerName(a.athlete.displayName)] = minutes;
    }
  }
  return out;
}

async function readRecentGames(): Promise<Record<string, GameMinutes>> {
  const raw = await chrome.storage.local.get(RECENT_MINUTES_KEY);
  return (raw[RECENT_MINUTES_KEY] as Record<string, GameMinutes> | undefined) ?? {};
}

/** Downloads box scores of the last days that are not saved yet. A finished game is only asked once. */
async function updateRecentGames(nowMs: number): Promise<void> {
  const checkedKey = "espn_recent_minutes_checked_v1";
  if (await getCached<boolean>(checkedKey)) return;
  const saved = await readRecentGames();
  const oldest = nowMs - RECENT_MINUTES_DAYS * 86_400_000;
  const games = Object.fromEntries(Object.entries(saved).filter(([, g]) => Date.parse(g.dateIso) >= oldest));

  const half = nowMs - 5 * 86_400_000;
  const boards = await Promise.all([fetchScoreboardDays(oldest, half), fetchScoreboardDays(half, nowMs)]);
  const missing = new Map<string, string>();
  for (const ev of boards.flatMap((b) => b?.events ?? [])) {
    const comp = ev.competitions?.[0];
    const date = comp?.date ?? ev.date;
    if (ev.id && date && comp?.status?.type?.state === "post" && !games[ev.id]) missing.set(ev.id, date);
  }
  const queue = [...missing].sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]));
  let failed = boards.some((b) => !b?.complete);
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [id, dateIso] = next;
      try {
        const res = await fetch(ESPN_SCOREBOARD_URL.replace("/scoreboard", `/summary?event=${id}`), {
          credentials: "omit",
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) {
          failed = true;
          continue;
        }
        // A postponed game has no box score: that is an answer, not a failure.
        const minutes = parseBoxScoreMinutes((await res.json()) as EspnBoxScorePayload);
        if (Object.keys(minutes).length > 0) games[id] = { dateIso, minutes };
      } catch {
        failed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  await chrome.storage.local.set({ [RECENT_MINUTES_KEY]: games });
  if (!failed) await setCached(checkedKey, true);
}

let recentGamesUpdate: Promise<void> | null = null;

/** Season averages with `avgMinutes` moved toward each player's latest games (their role right now). */
async function withRecentMinutes(stats: Record<string, PlayerSeasonStats>): Promise<Record<string, PlayerSeasonStats>> {
  recentGamesUpdate ??= updateRecentGames(Date.now())
    .catch(() => undefined)
    .finally(() => {
      recentGamesUpdate = null;
    });
  await Promise.race([recentGamesUpdate, new Promise<void>((r) => setTimeout(r, RECENT_MINUTES_MAX_WAIT_MS))]);
  const latest = latestMinutesByName(Object.values(await readRecentGames()));
  return Object.fromEntries(
    Object.entries(stats).map(([name, s]) => [name, { ...s, avgMinutes: expectedMinutes(s.avgMinutes, latest[name]) }]),
  );
}

/** ESPN season averages for every NBA player, with minutes that follow the current role. */
export async function fetchPlayerSeasonStats(): Promise<Record<string, PlayerSeasonStats>> {
  const stats = await fetchSeasonAverages();
  return Object.keys(stats).length > 0 ? withRecentMinutes(stats) : stats;
}

/** One request, cached 10 min. */
async function fetchSeasonAverages(): Promise<Record<string, PlayerSeasonStats>> {
  const cacheKey = "espn_player_season_stats_v3";
  const cached = await getCached<Record<string, PlayerSeasonStats>>(cacheKey);
  if (cached) return cached.value;
  const res = await fetch(
    "https://site.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete?limit=600&isqualified=false&sort=general.avgRebounds:desc",
    { credentials: "omit", signal: AbortSignal.timeout(12_000) },
  );
  if (!res.ok) return {};
  const payload = (await res.json()) as EspnByAthletePayload;
  const indexOf = (cat: string, stat: string) =>
    (payload.categories ?? []).find((c) => c.name === cat)?.names?.indexOf(stat) ?? -1;
  const iReb = indexOf("general", "avgRebounds");
  const iMin = indexOf("general", "avgMinutes");
  const iGp = indexOf("general", "gamesPlayed");
  const iPts = indexOf("offensive", "avgPoints");
  const iAst = indexOf("offensive", "avgAssists");
  const i3pm = indexOf("offensive", "avgThreePointFieldGoalsMade");
  const i3pa = indexOf("offensive", "avgThreePointFieldGoalsAttempted");
  const i3pPct = indexOf("offensive", "threePointFieldGoalPct");
  const iFtm = indexOf("offensive", "avgFreeThrowsMade");
  const iFtPct = indexOf("offensive", "freeThrowPct");
  const iFgm = indexOf("offensive", "avgFieldGoalsMade");
  const iFgPct = indexOf("offensive", "fieldGoalPct");
  const iTov = indexOf("offensive", "avgTurnovers");
  const iDd = indexOf("general", "doubleDouble");
  const iTd = indexOf("general", "tripleDouble");
  const iStl = indexOf("defensive", "avgSteals");
  const iBlk = indexOf("defensive", "avgBlocks");
  const out: Record<string, PlayerSeasonStats> = {};
  for (const a of payload.athletes ?? []) {
    const name = a.athlete?.displayName;
    if (!name) continue;
    const vals = (cat: string) => a.categories?.find((c) => c.name === cat)?.values ?? [];
    const g = vals("general");
    const o = vals("offensive");
    const d = vals("defensive");
    out[normalizePlayerName(name)] = {
      avgRebounds: Number(g[iReb] ?? 0) || 0,
      avgMinutes: Number(g[iMin] ?? 0) || 0,
      gamesPlayed: Number(g[iGp] ?? 0) || 0,
      avgPoints: Number(o[iPts] ?? 0) || 0,
      avgAssists: Number(o[iAst] ?? 0) || 0,
      avgThreePointersMade: Number(o[i3pm] ?? 0) || 0,
      avgThreePointersAttempted: Number(o[i3pa] ?? 0) || 0,
      threePointPct: Number(o[i3pPct] ?? 0) || 0,
      avgFreeThrowsMade: Number(o[iFtm] ?? 0) || 0,
      freeThrowPct: Number(o[iFtPct] ?? 0) || 0,
      avgFieldGoalsMade: Number(o[iFgm] ?? 0) || 0,
      fieldGoalPct: Number(o[iFgPct] ?? 0) || 0,
      avgTurnovers: Number(o[iTov] ?? 0) || 0,
      avgSteals: Number(d[iStl] ?? 0) || 0,
      avgBlocks: Number(d[iBlk] ?? 0) || 0,
      doubleDoubles: Number(g[iDd] ?? 0) || 0,
      tripleDoubles: Number(g[iTd] ?? 0) || 0,
    };
  }
  // An empty answer is a failure: do not keep it for 10 minutes.
  if (Object.keys(out).length > 0) await setCached(cacheKey, out);
  return out;
}

/**
 * Fetches the completed NBA Finals result for `seasonEndYear` (e.g. 2026 = 2025-26 Finals)
 * via ESPN's single-call monthly scoreboard (`?dates=YYYY06`), falling back to `NBA_FINALS_HISTORY`.
 */
export async function fetchNbaFinalsResult(seasonEndYear: number): Promise<NbaFinalsRecord | null> {
  const safeYear = Math.floor(seasonEndYear);
  if (!Number.isFinite(safeYear) || safeYear < 2020 || safeYear > 2050) return null;
  if (NBA_FINALS_HISTORY[safeYear]) {
    return NBA_FINALS_HISTORY[safeYear];
  }
  const cacheKey = `espn_nba_finals_v1_${safeYear}`;
  const cached = await getCached<NbaFinalsRecord | null>(cacheKey);
  if (cached) return cached.value;

  try {
    const res = await fetch(`${ESPN_SCOREBOARD_URL}?dates=${safeYear}06`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as unknown;
    const parsed = parseEspnFinalsScoreboard(payload, safeYear);
    if (parsed) {
      await setCached(cacheKey, parsed);
    }
    return parsed;
  } catch {
    return null;
  }
}
