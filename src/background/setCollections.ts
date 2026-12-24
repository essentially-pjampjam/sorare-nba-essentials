import { isTeamComplete, openTeams, type SetCollectionsData, type SetTeam } from "../calculators/setCollectionsMath";
import { getCached, setCached } from "./cache";
import type { SorareClient } from "./sorareClient";

const LIST_TTL_MS = 10 * 60_000;
/** Kept long: the entry says for how many owned players it is right, so a new card makes it stale by itself. */
const MISSING_TTL_MS = 7 * 24 * 3600_000;
/** Without a key Sorare allows about 20 requests a minute and each team is one request. */
export const NEAREST_TEAMS = 6;

/** Which teams get their missing players loaded; "cached" asks Sorare nothing extra. */
export type MissingScope = "cached" | "nearest" | "all";
type Client = Pick<SorareClient, "postGraphQL" | "hasElevatedAuth">;

interface ListPage {
  user: {
    cardCollections: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: Array<{
        slug: string;
        name: string;
        anyTeam: { name: string } | null;
        userCardCollection: {
          fulfilledSlotsCount: number;
          slotsCount: number;
          ownedPlayersCount: number;
          totalPlayersCount: number;
        } | null;
      }>;
    } | null;
  } | null;
}

async function fetchList(client: Client, username: string): Promise<SetCollectionsData> {
  const sets = await client.postGraphQL<{ cardSets: { nodes: Array<{ slug: string; name: string; lastGameDate: string | null }> } | null }>(
    // Never ask for CardSet.endDate: its outdated `sport` argument has a default value, so Sorare
    // counts it as used and sends the key's owner a warning (2026-12-24).
    `query ActiveSet { cardSets(active: true, first: 2, sport: NBA) { nodes { slug name lastGameDate } } }`,
    {},
    "active_set_v2",
  );
  const set = sets.cardSets?.nodes[0];
  if (!set) throw new Error("No NBA Set is running right now.");
  const teams: SetTeam[] = [];
  const first = client.hasElevatedAuth() ? 30 : 8;
  let after: string | null = null;
  for (let page = 0; page < 10; page += 1) {
    const data: ListPage = await client.postGraphQL<ListPage>(
      `query SetCollections($user: String!, $set: String!, $first: Int!, $after: String) {
        user(slug: $user) {
          cardCollections(sport: NBA, rarities: [common], cardSetSlug: $set, first: $first, after: $after) {
            pageInfo { hasNextPage endCursor }
            nodes {
              slug name anyTeam { name }
              userCardCollection(forUserSlug: $user) { fulfilledSlotsCount slotsCount ownedPlayersCount totalPlayersCount }
            }
          }
        }
      }`,
      { user: username, set: set.slug, first, after },
      `set_collections:${username}:${set.slug}:${first}:${after ?? "first"}`,
    );
    if (!data.user) throw new Error(`Sorare user "${username}" not found.`);
    const conn = data.user.cardCollections;
    for (const n of conn?.nodes ?? []) {
      const u = n.userCardCollection;
      if (!u) continue;
      teams.push({
        slug: n.slug,
        name: n.anyTeam?.name ?? n.name,
        ownedPlayers: u.ownedPlayersCount,
        totalPlayers: u.totalPlayersCount,
        ownedVersions: u.fulfilledSlotsCount,
        totalVersions: u.slotsCount,
        missing: null,
      });
    }
    after = conn?.pageInfo.hasNextPage ? conn.pageInfo.endCursor : null;
    if (!after) break;
  }
  return { setName: set.name, setEndsAt: set.lastGameDate, teams, fetchedAt: Date.now() };
}

async function fetchMissing(client: Client, username: string, team: SetTeam): Promise<NonNullable<SetTeam["missing"]>> {
  const data = await client.postGraphQL<{
    cardCollection: {
      userCardCollection: {
        slots: Array<{ cardCollectionCardsCount: number; slot: { anyPlayer: { slug: string; displayName: string } } }>;
      } | null;
    } | null;
  }>(
    `query SetMissingPlayers($collection: String!, $user: String!) {
      cardCollection(slug: $collection) {
        userCardCollection(forUserSlug: $user) {
          slots(onlyFulfilled: false, stackByPlayer: true) { cardCollectionCardsCount slot { anyPlayer { slug displayName } } }
        }
      }
    }`,
    { collection: team.slug, user: username },
    `set_missing:${username}:${team.slug}`,
  );
  const slots = data.cardCollection?.userCardCollection?.slots;
  if (!slots) throw new Error("Sorare did not send this team's players.");
  return slots
    .filter((s) => s.cardCollectionCardsCount === 0)
    .map((s) => ({ slug: s.slot.anyPlayer.slug, name: s.slot.anyPlayer.displayName }));
}

/** The manager's collections of the running NBA Set. Public data: works without a key. */
export async function loadSetCollections(
  client: Client,
  username: string,
  options: { refresh?: boolean; missing?: MissingScope; savedOnly?: boolean } = {},
): Promise<SetCollectionsData> {
  const user = username.trim().toLowerCase();
  if (!user) throw new Error("Type your Sorare username first.");
  const listKey = `set_collections_v1:${user}`;
  const cached = options.refresh ? null : await getCached<SetCollectionsData>(listKey, LIST_TTL_MS);
  if (!cached && options.savedOnly) throw new Error("Set collections are not loaded yet.");
  const data = cached?.value ?? (await fetchList(client, user));
  if (!cached && data.teams.length > 0) await setCached(listKey, data, LIST_TTL_MS);

  const scope = options.missing ?? "cached";
  const load = scope === "all" ? Number.POSITIVE_INFINITY : scope === "nearest" ? NEAREST_TEAMS : 0;
  const wanted = new Set(openTeams(data.teams).slice(0, load).map((t) => t.slug));
  const teams = await Promise.all(
    data.teams.map(async (team): Promise<SetTeam> => {
      if (isTeamComplete(team)) return { ...team, missing: [] };
      const key = `set_missing_v1:${user}:${team.slug}`;
      const saved = await getCached<{ owned: number; players: NonNullable<SetTeam["missing"]> }>(key, MISSING_TTL_MS);
      if (saved?.value.owned === team.ownedPlayers) return { ...team, missing: saved.value.players };
      if (!wanted.has(team.slug)) return team;
      try {
        const players = await fetchMissing(client, user, team);
        // The list can be some minutes older than this answer: keep it only when both agree.
        if (players.length === team.totalPlayers - team.ownedPlayers) {
          await setCached(key, { owned: team.ownedPlayers, players }, MISSING_TTL_MS);
        }
        return { ...team, missing: players };
      } catch {
        // One team that failed stays "not loaded"; the others still show.
        return team;
      }
    }),
  );
  return { ...data, teams };
}
