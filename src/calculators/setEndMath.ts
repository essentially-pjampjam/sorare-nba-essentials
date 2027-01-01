import type { SetTeam } from "./setCollectionsMath";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** The plan shows in the last week of a Set. */
const PLAN_FROM_MS = 8 * DAY_MS;
/** Sorare closes a Set some hours after its last game (Divination: 12 hours). Used until the real time is known. */
const CLOSING_MS = 12 * HOUR_MS;

export type CollectReward = { kind: "gems" | "essence" | "limited_essence"; amount: number } | { kind: "pack"; amount: number } | { kind: "other"; amount: 0 };

/** One open step of a Collect mission, as Sorare's Collect page has it. */
export interface SetCollectTask {
  title: string;
  /** "teams" counts complete teams, "cards" counts cards or players. */
  counts: "cards" | "teams";
  progress: number;
  target: number;
  reward: CollectReward;
  /** Teams of the first cards Sorare lists for it; only trusted when the numbers add up (`taskTeams`). */
  sampleTeams: string[];
}

export interface SetEndGame {
  tipMs: number;
  teamSlugs: string[];
}

export interface SetEndData {
  setSlug: string;
  lastGameMs: number;
  /** When Sorare closes the Set; null until the Collect page was open once. */
  closesMs: number | null;
  /** Null when the Collect page was never read (always so on the website). */
  tasks: SetCollectTask[] | null;
  games: SetEndGame[];
  /** Per pack slug: chance (0 to 1) of each player in one pack. */
  playerChances: Record<string, Record<string, number>>;
}

/** True from the last week until Sorare has closed the Set. */
export const isSetEnding = (lastGameMs: number, nowMs: number, closesMs: number | null = null): boolean =>
  lastGameMs - nowMs <= PLAN_FROM_MS && nowMs < (closesMs ?? lastGameMs + CLOSING_MS);

// ---- Collect missions ----

const teamOf = (teams: SetTeam[], slug: string) => teams.find((t) => t.slug === slug || t.slug.startsWith(`${slug}-common-`));

/**
 * The teams a mission is about ("Top 4 West"), or null. Sorare does not name them, but the players owned
 * of the right teams add up to the mission's progress. Two cards of difference are allowed for a list
 * that is some minutes older than the other.
 */
export function taskTeams(task: SetCollectTask, teams: SetTeam[]): SetTeam[] | null {
  if (task.counts !== "cards" || task.sampleTeams.length === 0) return null;
  const found = task.sampleTeams.flatMap((slug) => teamOf(teams, slug) ?? []);
  if (found.length !== task.sampleTeams.length) return null;
  const owned = found.reduce((s, t) => s + t.ownedPlayers, 0);
  return Math.abs(owned - task.progress) <= 2 ? found : null;
}

type Wanted = Array<{ team: SetTeam; slug: string; name: string }>;

const missingOf = (teams: SetTeam[]): Wanted | null =>
  teams.some((t) => t.missing === null) ? null : teams.flatMap((team) => (team.missing ?? []).map((p) => ({ team, ...p })));

/** Players that bring this mission forward; null when that is not known. */
export function wantedPlayers(task: SetCollectTask, teams: SetTeam[]): Wanted | null {
  const left = task.target - task.progress;
  const from =
    task.counts === "teams" ? teams.filter((t) => t.totalPlayers > 0 && t.totalPlayers - t.ownedPlayers === 1) : taskTeams(task, teams);
  const wanted = from ? missingOf(from) : null;
  return wanted && wanted.length >= left && left > 0 ? wanted : null;
}

// ---- Best day for Live Today packs ----

/** Sorare's game day runs from 07:00 to 07:00 UTC and is named after the day it starts. */
export const matchdayOf = (ms: number): string => new Date(ms - 7 * HOUR_MS).toISOString().slice(0, 10);

export interface PackDay {
  day: string;
  /** Wanted players whose team plays that day. */
  players: number;
  teams: number;
}

/** Days by how many wanted players their Live Today packs can have for each team in them; the best first. */
export function packDays(games: SetEndGame[], wanted: Wanted, nowMs: number): PackDay[] {
  const byDay = new Map<string, Set<string>>();
  for (const g of games) {
    const day = matchdayOf(g.tipMs);
    if (day < matchdayOf(nowMs)) continue;
    const teams = byDay.get(day) ?? new Set<string>();
    for (const t of g.teamSlugs) teams.add(t);
    byDay.set(day, teams);
  }
  const plays = (teams: Set<string>, t: SetTeam) => [...teams].some((slug) => t.slug === slug || t.slug.startsWith(`${slug}-common-`));
  return [...byDay]
    .map(([day, teams]) => ({ day, teams: teams.size, players: wanted.filter((w) => plays(teams, w.team)).length }))
    .filter((d) => d.players > 0)
    .sort((a, b) => b.players / b.teams - a.players / a.teams || a.day.localeCompare(b.day));
}

// ---- Packs needed ----

const MAX_PACKS = 300;

/** About how many packs bring `need` different ones of the wanted players; null when that is out of reach. */
export function packsToFind(chances: Record<string, number>, wanted: string[], need: number): number | null {
  const each = wanted.map((slug) => Math.min(1, chances[slug] ?? 0)).filter((p) => p > 0);
  if (need <= 0 || each.length < need) return null;
  for (let n = 1; n <= MAX_PACKS; n += 1) {
    // Half a player less: the average only creeps up to the last one.
    if (each.reduce((s, p) => s + 1 - (1 - p) ** n, 0) >= need - 0.5) return n;
  }
  return null;
}

export interface PlanPack {
  slug: string;
  title: string;
  price: number;
  currency: string;
}

export interface PackRoute {
  pack: PlanPack;
  count: number;
  cost: number;
}

/** The cheapest pack of one currency for a mission. */
export function cheapestRoute(packs: PlanPack[], currency: string, data: SetEndData, wanted: Wanted, need: number): PackRoute | null {
  return (
    packs
      .filter((p) => p.currency === currency)
      .flatMap((pack) => {
        const chances = data.playerChances[pack.slug];
        const count = chances ? packsToFind(chances, wanted.map((w) => w.slug), need) : null;
        return count === null ? [] : [{ pack, count, cost: count * pack.price }];
      })
      .sort((a, b) => a.cost - b.cost)[0] ?? null
  );
}

// ---- The plan ----

export interface MissionPlan {
  title: string;
  progress: number;
  target: number;
  left: number;
  reward: string;
  /** Reached, but the reward is not collected yet. */
  claim: boolean;
  /** Names of the players that help, at most six. */
  players: string[];
  morePlayers: number;
  /** The missing players of its teams are not loaded yet. */
  namesMissing: boolean;
  day: PackDay | null;
  gems: PackRoute | null;
  essence: PackRoute | null;
  /** Gems won minus gems spent when packs are bought for this alone; null when that cannot be said. */
  gemProfit: number | null;
}

const number = (n: number) => n.toLocaleString("en-US");

export function rewardText(r: CollectReward): string {
  if (r.kind === "gems") return `${number(r.amount)} gems`;
  if (r.kind === "essence") return `${number(r.amount)} Essence`;
  if (r.kind === "limited_essence") return `${number(r.amount)} Limited Essence`;
  return r.kind === "pack" ? `${r.amount} pack${r.amount === 1 ? "" : "s"}` : "a reward";
}

/** Open missions, the nearest to its goal first. Missions under half way are left out: a few days do not finish them. */
export function planMissions(data: SetEndData, teams: SetTeam[], packs: PlanPack[], nowMs: number): MissionPlan[] {
  return (data.tasks ?? [])
    .filter((t) => t.target > 0 && t.progress / t.target >= 0.5)
    .sort((a, b) => b.progress / b.target - a.progress / a.target || a.target - a.progress - (b.target - b.progress))
    .map((t) => {
      const left = Math.max(0, t.target - t.progress);
      const wanted = wantedPlayers(t, teams);
      const gems = wanted ? cheapestRoute(packs, "COMMON_GEM", data, wanted, left) : null;
      return {
        title: t.title,
        progress: t.progress,
        target: t.target,
        left,
        reward: rewardText(t.reward),
        claim: left === 0,
        players: (wanted ?? []).slice(0, 6).map((w) => w.name),
        morePlayers: Math.max(0, (wanted?.length ?? 0) - 6),
        namesMissing: left > 0 && !wanted && Boolean(taskTeams(t, teams)?.some((x) => x.missing === null)),
        day: wanted ? (packDays(data.games, wanted, nowMs)[0] ?? null) : null,
        gems,
        essence: wanted ? cheapestRoute(packs, "COMMON_ESSENCE", data, wanted, left) : null,
        gemProfit: gems && t.reward.kind === "gems" ? t.reward.amount - gems.cost : null,
      };
    });
}

// ---- Start of the next Set ----

/**
 * Sorare's loyalty rewards at the end of Divination (its post of 2026-12-30). Different players count, not
 * card versions. Check them again when the next Set ends, then change `setSlug` too.
 */
export const NEXT_SET_BONUS = {
  setSlug: "divination",
  setName: "Divination",
  essencePerTenth: 1000,
  gems: 10,
  gemsFromShare: 0.7,
  /** Least and most gems for gems bought during the Set, and how many bought gems they take. */
  boughtGems: { from: 50, least: 5, to: 750, most: 60 },
} as const;

export interface NextSetGift {
  essence: number;
  gems: number;
}

export function giftFor(owned: number, total: number): NextSetGift | null {
  if (total <= 0) return null;
  const share = Math.min(1, owned / total);
  return {
    essence: Math.floor(share * 10 + 1e-9) * NEXT_SET_BONUS.essencePerTenth,
    gems: share >= NEXT_SET_BONUS.gemsFromShare ? NEXT_SET_BONUS.gems : 0,
  };
}

/** How many more players bring the next step of the bonus, and what it is then; null at the top. */
export function playersToNextGift(owned: number, total: number): (NextSetGift & { players: number }) | null {
  if (total <= 0 || owned >= total) return null;
  const tenth = Math.floor((owned / total) * 10 + 1e-9) + 1;
  const needed = Math.ceil((tenth * total) / 10 - 1e-9);
  const gift = giftFor(needed, total);
  return gift && { ...gift, players: needed - owned };
}

export const giftText = (g: NextSetGift) => `${number(g.essence)} Essence${g.gems > 0 ? ` and ${g.gems} gems` : ""}`;
