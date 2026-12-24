/** One team of the running Set. Players and card versions are counted apart. */
export interface SetTeam {
  slug: string;
  name: string;
  ownedPlayers: number;
  totalPlayers: number;
  ownedVersions: number;
  totalVersions: number;
  /** Null when not loaded yet; empty when the team is complete. */
  missing: Array<{ slug: string; name: string }> | null;
}

export interface SetCollectionsData {
  setName: string;
  setEndsAt: string | null;
  teams: SetTeam[];
  fetchedAt: number;
}

export const isTeamComplete = (t: SetTeam) => t.totalPlayers > 0 && t.ownedPlayers >= t.totalPlayers;
const left = (t: SetTeam) => Math.max(0, t.totalPlayers - t.ownedPlayers);

/** Teams that still need players, the nearest to complete first. */
export function openTeams(teams: SetTeam[]): SetTeam[] {
  return teams
    .filter((t) => t.totalPlayers > 0 && !isTeamComplete(t))
    .sort((a, b) => left(a) - left(b) || b.ownedPlayers / b.totalPlayers - a.ownedPlayers / a.totalPlayers || a.name.localeCompare(b.name));
}

export interface SetSummary {
  ownedPlayers: number;
  totalPlayers: number;
  ownedVersions: number;
  totalVersions: number;
  complete: SetTeam[];
  open: SetTeam[];
}

export function summarizeSet(teams: SetTeam[]): SetSummary {
  const total = (pick: (t: SetTeam) => number) => teams.reduce((s, t) => s + pick(t), 0);
  return {
    ownedPlayers: total((t) => t.ownedPlayers),
    totalPlayers: total((t) => t.totalPlayers),
    ownedVersions: total((t) => t.ownedVersions),
    totalVersions: total((t) => t.totalVersions),
    complete: teams.filter(isTeamComplete).sort((a, b) => a.name.localeCompare(b.name)),
    open: openTeams(teams),
  };
}

/** Every missing player, or null while one team is not loaded: half a list would make the chances too low. */
export function allMissing(teams: SetTeam[]): Set<string> | null {
  const out = new Set<string>();
  for (const t of openTeams(teams)) {
    if (t.missing === null) return null;
    for (const p of t.missing) out.add(p.slug);
  }
  return teams.length > 0 ? out : null;
}

/** "1 player left: Royce O'Neale" / "5 players left: A, B, C +2" */
export function teamLeftText(t: SetTeam, show = 3): string {
  const n = left(t);
  const head = `${n} player${n === 1 ? "" : "s"} left`;
  if (!t.missing || t.missing.length === 0) return head;
  const names = t.missing.slice(0, show).map((p) => p.name).join(", ");
  return `${head}: ${names}${t.missing.length > show ? ` +${t.missing.length - show}` : ""}`;
}
