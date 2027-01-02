import { SOLO_BOARD_QUERY } from "../../../src/shared/soloBoardQuery";

/**
 * Which Sorare questions the website may ask for a signed-in manager: one read under a name from the list,
 * nothing about the account itself except the running Solo teams, no writes. Only the name is compared, not the fields. A test compares
 * the list with the tool's own queries.
 */

export const ALLOWED_QUERIES: ReadonlySet<string> = new Set([
  "ExchangeRates",
  "UserNbaCollections",
  "CollectionMissingSlots",
  "GroupedTeamFloor",
  "BatchCardPrices",
  "CraftPoolTier",
  "CraftRules",
  "CraftPlayerFloor",
  "HydrateNewGalleryCards",
  "GalleryAndFixtures",
  "RecentFixtures",
  "FixtureGames",
  "LiveGameRules",
  "SetShopSections",
  "SetShopPacks",
  "SetShopPackOdds",
  "TeamRecentGames",
  "DailyPickerRosters",
  "ClosedFixtureBoards",
  "ClosedCutoffs",
  "UserQuestCards",
  "GroupedBargainIds",
  "HydrateBargainCards",
  "DiscoverAuctionIds",
  "HydrateAuctionCards",
  "UserCreatedAt",
  "CardOwnershipPnl",
  "UserNbaTradeHistory",
  "PlayerTokenPriceHistory",
  "NbaGameWeeks",
  "NbaGames",
  "SetGame",
  "OwnedPack",
  "OwnedPackOdds",
  "ActiveSet",
  "ActiveSets",
  "SetCollections",
  "SetMissingPlayers",
  "SetSpecialOffers",
  "SetPackDetails",
  "SetPackPlayers",
]);

/** The wallet stays between the manager and Sorare: the website never asks for it, signed in or not. */
export const SIGNED_IN_ONLY = ["CurrentUserAccountCashFlow"];

export const MAX_BODY_BYTES = 60_000;

export interface SorareRequest {
  query: string;
  variables: Record<string, unknown>;
  /** About the manager's own account. A refusal by Sorare then says nothing about the login. */
  own?: true;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Text and comments cannot hide or fake a keyword once they are gone. Null when a text never ends. */
function withoutText(query: string): string | null {
  let out = "";
  for (let i = 0; i < query.length; i++) {
    const char = query[i];
    if (char === "#") {
      while (i < query.length && query[i] !== "\n" && query[i] !== "\r") i++;
      out += " ";
    } else if (char === '"') {
      if (query.startsWith('"""', i)) return null;
      i++;
      while (i < query.length && query[i] !== '"') {
        if (query[i] === "\n") return null;
        i += query[i] === "\\" ? 2 : 1;
      }
      if (i >= query.length) return null;
      out += '""';
    } else {
      out += char;
    }
  }
  return out;
}

/** The checked request, or null when the website should not send it. */
export function checkSorareRequest(body: string): SorareRequest | null {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  if (!isRecord(raw) || typeof raw.query !== "string") return null;
  const variables = raw.variables ?? {};
  if (!isRecord(variables)) return null;

  // The one question about an account. Its whole text must match, so nothing can be added to it.
  if (raw.query === SOLO_BOARD_QUERY) return { query: SOLO_BOARD_QUERY, variables: {}, own: true };

  const bare = withoutText(raw.query);
  const name = bare?.match(/^\s*query\s+(\w+)\s*[({]/)?.[1];
  if (!bare || !name || !ALLOWED_QUERIES.has(name)) return null;
  if (/\b(mutation|subscription|currentUser|__schema|__type)\b/.test(bare)) return null;

  // Exactly one operation: after its closing bracket only fragments may follow.
  let depth = 0;
  let topLevel = "";
  for (const char of bare) {
    if (char === "}") depth--;
    if (depth < 0) return null;
    if (depth === 0) topLevel += char;
    if (char === "{") depth++;
  }
  if (depth !== 0) return null;
  if (!/^\s*query\s+\w+\s*(\([^)]*\))?\s*\{\}\s*(fragment\s+\w+\s+on\s+\w+\s*\{\}\s*)*$/.test(topLevel)) return null;

  return { query: raw.query, variables };
}
