/**
 * Which Sorare questions the website may ask: one read under a name from the list, nothing about a signed-in
 * account, no writes. Only the name is compared, not the fields, so this keeps to public data and leaves
 * fair use to pace.ts. A test compares the list with the tool's own queries.
 */

/** Seconds an answer may be reused, by what it is about. */
const MANAGER = 60;
const MARKET = 120;
const GAME = 300;
const RULES = 900;

export const ALLOWED_QUERIES: Readonly<Record<string, number>> = {
  ExchangeRates: RULES,
  UserNbaCollections: MANAGER,
  CollectionMissingSlots: MANAGER,
  GroupedTeamFloor: MARKET,
  BatchCardPrices: MARKET,
  CraftPoolTier: GAME,
  CraftRules: RULES,
  CraftPlayerFloor: MARKET,
  HydrateNewGalleryCards: MANAGER,
  GalleryAndFixtures: MANAGER,
  RecentFixtures: GAME,
  FixtureGames: GAME,
  LiveGameRules: RULES,
  SetShopSections: GAME,
  SetShopPacks: GAME,
  SetShopPackOdds: RULES,
  TeamRecentGames: GAME,
  DailyPickerRosters: GAME,
  ClosedFixtureBoards: RULES,
  ClosedCutoffs: RULES,
  UserQuestCards: MANAGER,
  GroupedBargainIds: MARKET,
  HydrateBargainCards: MARKET,
  DiscoverAuctionIds: MANAGER,
  HydrateAuctionCards: MANAGER,
  UserCreatedAt: RULES,
  CardOwnershipPnl: MANAGER,
  UserNbaTradeHistory: MANAGER,
  PlayerTokenPriceHistory: GAME,
  NbaGameWeeks: GAME,
  NbaGames: MANAGER,
  SetGame: MANAGER,
  OwnedPack: GAME,
  OwnedPackOdds: RULES,
  ActiveSet: RULES,
  ActiveSets: RULES,
  SetCollections: MANAGER,
  SetMissingPlayers: MANAGER,
  SetSpecialOffers: GAME,
  SetPackDetails: GAME,
  SetPackPlayers: GAME,
};

/** The wallet stays between the manager and Sorare: the website never asks for it, signed in or not. */
export const SIGNED_IN_ONLY = ["CurrentUserAccountCashFlow"];

export const MAX_BODY_BYTES = 24_000;
/** Signed in, the tool asks for more cards at once. */
export const MAX_SIGNED_IN_BODY_BYTES = 60_000;

export interface SorareRequest {
  query: string;
  variables: Record<string, unknown>;
  cacheSeconds: number;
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

  const bare = withoutText(raw.query);
  const name = bare?.match(/^\s*query\s+(\w+)\s*[({]/)?.[1];
  if (!bare || !name || !Object.hasOwn(ALLOWED_QUERIES, name)) return null;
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

  return { query: raw.query, variables, cacheSeconds: ALLOWED_QUERIES[name] };
}
