import { CACHE_TTL_MS } from "../shared/constants";
import type { GalleryCard } from "../shared/types";
import { getCached, setCached } from "./cache";

export interface TeamRosters {
  cards: GalleryCard[];
  teamsLoaded: number;
  teamsRequested: number;
  error?: string;
}

const cacheKey = (teamSlug: string) => `team_roster_v1:${teamSlug}`;

/**
 * The players of these teams. Each team costs one Sorare request, so it is kept for 10 minutes:
 * switching between Pro and Set asks nothing again. `refresh` asks for all of them.
 */
export async function getTeamRosters(teamSlugs: string[], load: (teamSlugs: string[]) => Promise<TeamRosters>, refresh = false): Promise<TeamRosters> {
  const wanted = [...new Set(teamSlugs)];
  const saved = new Map<string, GalleryCard[]>();
  if (!refresh) {
    for (const team of wanted) {
      const known = await getCached<GalleryCard[]>(cacheKey(team), CACHE_TTL_MS);
      if (known) saved.set(team, known.value);
    }
  }
  const missing = wanted.filter((t) => !saved.has(t));
  const loaded: TeamRosters = missing.length > 0 ? await load(missing) : { cards: [], teamsLoaded: 0, teamsRequested: 0 };
  for (const team of missing) {
    const cards = loaded.cards.filter((c) => c.teamSlug === team);
    if (cards.length > 0) await setCached(cacheKey(team), cards, CACHE_TTL_MS);
  }
  return {
    cards: [...[...saved.values()].flat(), ...loaded.cards],
    teamsLoaded: saved.size + loaded.teamsLoaded,
    teamsRequested: wanted.length,
    ...(loaded.error ? { error: loaded.error } : {}),
  };
}
