import {
  BUILTIN_GAME_RULES,
  boardKindFromSlug,
  findCompetitionRuleByKind,
  parseRuleBoard,
  type CompetitionRule,
  type GameRules,
  type RawRuleBoard,
} from "../shared/gameRules";
import { scoreBargainListing } from "../calculators/bargainHunterMath";
import { buildMarketPriceKey } from "../calculators/collectionEssenceMath";
import { readL5 } from "../calculators/lineupOptimizerMath";
import { convertCardPriceCents, DEFAULT_EUR_TO_USD } from "../calculators/portfolioMath";
import { classifyListingQuestLabels } from "../calculators/questOptimizerMath";
import { summarizeRewardTiers, type RawRankReward } from "../calculators/rewardTiersMath";
import { buildTierStarMap, resolveStarRating } from "../calculators/starRatings";
import {
  getActiveNbaSeasonYear,
  NBA_26_DRAFT_TOP_30_SLUGS,
  NBA_TEAM_CONFERENCE,
  NBA_TEAM_DIVISION,
  QUALITY_TIERS,
  SORARE_GRAPHQL_URL,
  SORARE_NBA_CARD_URL,
  SORARE_NBA_MARKET_URL,
} from "../shared/constants";
import type { RawPlayerGames } from "./recentScores";
import type {
  AccountCashFlowSummary,
  SeasonEligibility,
  AccountDealKind,
  AccountDealRecord,
  BargainListing,
  BargainMode,
  CardCounts,
  CardAcquisitionType,
  CardMarketPrice,
  CardOwnershipRecord,
  CardQualityTier,
  CardRarity,
  CollectionRaw,
  CraftPoolPlayer,
  CraftRules,
  Currency,
  CurrentLineupEntry,
  GalleryCard,
  LeaderboardBenchmark,
  LeaderboardRewardTier,
  LineupAgeFilter,
  LineupFormat,
  MissingSlot,
  NbaPosition,
  PlayerPricePoint,
  QuestCardSummary,
  Rarity,
  So5FixtureSummary,
  SetPackInfo,
  WrappedSaleRecord,
} from "../shared/types";
import {
  RateLimitedError,
  RateLimitQueue,
  ScanCancelledError,
} from "./rateLimitQueue";

function combineWithTimeout(signal: AbortSignal | undefined, timeoutMs = 20_000): AbortSignal {
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSig;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([signal, timeoutSig]);
  }
  return signal;
}

let liveEurToUsdRate = DEFAULT_EUR_TO_USD;

/** Value of 1 ETH in cents. These start values (Sorare, 2026-12-24) are used until the first daily read. */
let ethCents: Record<Currency, number> = { EUR: 143_087, USD: 152_930 };

export interface ExchangeRates {
  eurToUsd: number;
  ethCents: Record<Currency, number>;
}

export function setExchangeRates(rates: ExchangeRates): void {
  liveEurToUsdRate = rates.eurToUsd;
  ethCents = rates.ethCents;
}

/** Returns the latest live EUR->USD ratio observed from Sorare GraphQL monetary amounts. */
export function getLiveEurToUsdRate(): number {
  return liveEurToUsdRate;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
}

interface MonetaryAmountsRaw {
  usdCents?: number | null;
  eurCents?: number | null;
  referenceCurrency?: string | null;
}

interface LiveOfferRaw {
  dealStatus?: string | null;
  endDate?: string | null;
  receiverSide?: {
    amounts?: MonetaryAmountsRaw | null;
  } | null;
}

interface AuctionRaw {
  dealStatus?: string | null;
  cancelled?: boolean | null;
  endDate?: string | null;
  currency?: string | null;
  currentPrice?: string | null;
  minNextBid?: string | null;
  bidsCount?: number | null;
  bundledAnyCards?: Array<{ slug: string }> | null;
  bestBid?: {
    amounts?: MonetaryAmountsRaw | null;
  } | null;
}

interface CardDetailsRaw {
  slug: string;
  assetId: string;
  seasonYear?: number | null;
  anyPlayer?: { slug: string; displayName: string } | null;
  livePrimaryOffer?: { price?: MonetaryAmountsRaw | null } | null;
  liveSingleSaleOffer?: LiveOfferRaw | null;
  latestEnglishAuction?: AuctionRaw | null;
}

/** Pack names Sorare does not know that one load may drop, each with a new request. */
const MAX_UNKNOWN_PACKS = 3;
const MAX_REALISTIC_AUCTION_REMAINING_MS = 60 * 60 * 1000;

export function extractSeasonFromFilters(
  transferMarketFilters: string,
  collectionSlug: string,
): number | null {
  if (transferMarketFilters) {
    const params = new URLSearchParams(transferMarketFilters);
    const seasonParam = params.get("season");
    if (seasonParam && /^\d{4}$/.test(seasonParam)) {
      return Number(seasonParam);
    }
  }
  const slugMatch = collectionSlug.match(/(\d{4})-\d{2}$/);
  if (slugMatch) {
    return Number(slugMatch[1]);
  }
  return null;
}

/** Only for prices of cards listed now: old deals carry the rate of their own day. */
function rememberLiveRate(amounts: MonetaryAmountsRaw | null | undefined): void {
  const eur = amounts?.eurCents ?? 0;
  const usd = amounts?.usdCents ?? 0;
  if (eur < 100 || usd < 100) return;
  const ratio = usd / eur;
  if (ratio >= 0.8 && ratio <= 1.5) liveEurToUsdRate = Math.round(ratio * 10000) / 10000;
}

export function convertAmountsToCurrencyCents(
  amounts: MonetaryAmountsRaw | null | undefined,
  targetCurrency: Currency,
): number | null {
  if (!amounts) return null;
  if (targetCurrency === "USD") {
    if (typeof amounts.usdCents === "number" && amounts.usdCents > 0) {
      return amounts.usdCents;
    }
    if (typeof amounts.eurCents === "number" && amounts.eurCents > 0) {
      return Math.round(amounts.eurCents * liveEurToUsdRate);
    }
    return null;
  }

  if (typeof amounts.eurCents === "number" && amounts.eurCents > 0) {
    return amounts.eurCents;
  }
  if (typeof amounts.usdCents === "number" && amounts.usdCents > 0) {
    return Math.round(amounts.usdCents / liveEurToUsdRate);
  }
  return null;
}

function parseAuctionPriceCents(
  auction: AuctionRaw | null | undefined,
  targetCurrency: Currency,
  maxRemainingMs = MAX_REALISTIC_AUCTION_REMAINING_MS,
): number | null {
  if (!auction || auction.cancelled) return null;
  if (auction.bundledAnyCards && auction.bundledAnyCards.length > 1) return null;

  const endMs = auction.endDate ? Date.parse(auction.endDate) : NaN;
  const now = Date.now();
  if (!Number.isFinite(endMs) || endMs <= now) return null;
  if (maxRemainingMs > 0 && endMs - now > maxRemainingMs) return null;

  const fromBestBid = convertAmountsToCurrencyCents(
    auction.bestBid?.amounts,
    targetCurrency,
  );
  if (fromBestBid !== null) return fromBestBid;

  const rawPrice =
    (auction.bidsCount ?? 0) === 0 && auction.minNextBid
      ? auction.minNextBid
      : auction.currentPrice ?? auction.minNextBid;

  if (rawPrice) {
    const num = Number(rawPrice);
    if (Number.isFinite(num) && num > 0) {
      if (auction.currency === "USD" || auction.currency === "EUR") {
        const cents = Math.round(num * 100);
        if (auction.currency === targetCurrency) return cents;
        return auction.currency === "EUR"
          ? Math.round(cents * liveEurToUsdRate)
          : Math.round(cents / liveEurToUsdRate);
      }
      if (auction.currency === "WEI") {
        const eth = num / 1e18;
        if (Number.isFinite(eth) && eth > 0) {
          return Math.max(1, Math.round(eth * ethCents[targetCurrency]));
        }
      }
    }
  }
  return null;
}

export class SorareClient {
  private readonly queue: RateLimitQueue;
  private apiKey = "";
  private oauthToken = "";
  private onRefreshOAuth: (() => Promise<string | null>) | null = null;
  private onOAuthInvalidated: (() => void) | null = null;

  constructor(queue: RateLimitQueue) {
    this.queue = queue;
  }

  setApiKey(apiKey: string): void {
    this.apiKey = apiKey.trim();
  }

  hasApiKey(): boolean {
    return this.apiKey.length > 0;
  }

  setOAuthToken(
    token: string | null,
    hooks?: {
      onRefresh?: () => Promise<string | null>;
      onInvalidated?: () => void;
    },
  ): void {
    this.oauthToken = (token ?? "").trim();
    if (hooks?.onRefresh !== undefined) {
      this.onRefreshOAuth = hooks.onRefresh;
    }
    if (hooks?.onInvalidated !== undefined) {
      this.onOAuthInvalidated = hooks.onInvalidated;
    }
  }

  hasOAuthToken(): boolean {
    return this.oauthToken.length > 0;
  }

  /** True when either a personal APIKEY or a signed-in Sorare OAuth Bearer token lifts the 500-complexity / 20-rpm public cap. */
  hasElevatedAuth(): boolean {
    return this.hasApiKey() || this.hasOAuthToken();
  }

  getAuthTier(): "api_key" | "oauth" | "public" {
    if (this.hasApiKey()) return "api_key";
    if (this.hasOAuthToken()) return "oauth";
    return "public";
  }

  private async executeGraphQLFetch(
    query: string,
    variables: Record<string, unknown>,
    useBearer: boolean,
    signal?: AbortSignal,
    preferBearer = false,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (preferBearer && useBearer && this.oauthToken) {
      headers["Authorization"] = `Bearer ${this.oauthToken}`;
    } else if (this.apiKey) {
      headers["APIKEY"] = this.apiKey;
    } else if (useBearer && this.oauthToken) {
      headers["Authorization"] = `Bearer ${this.oauthToken}`;
    }

    return fetch(SORARE_GRAPHQL_URL, {
      method: "POST",
      headers,
      // Keep extension calls isolated from the user's sorare.com browser session cookies
      credentials: "omit",
      signal: combineWithTimeout(signal, 20_000),
      body: JSON.stringify({ query, variables }),
    });
  }

  async postGraphQL<T>(
    query: string,
    variables: Record<string, unknown>,
    dedupeKey?: string,
    signal?: AbortSignal,
    preferBearer = false,
  ): Promise<T> {
    return this.queue.enqueue(
      async () => {
        let usingBearer = preferBearer
          ? this.oauthToken.length > 0
          : !this.apiKey && this.oauthToken.length > 0;
        let response = await this.executeGraphQLFetch(
          query,
          variables,
          usingBearer,
          signal,
          preferBearer,
        );

        const recoverFromBearerAuthFailure = async (): Promise<Response> => {
          const refreshed = this.onRefreshOAuth
            ? await this.onRefreshOAuth().catch(() => null)
            : null;
          if (refreshed) {
            this.oauthToken = refreshed;
            const retryAuth = await this.executeGraphQLFetch(
              query,
              variables,
              true,
              signal,
              preferBearer,
            );
            if (retryAuth.status !== 401) {
              return retryAuth;
            }
          }
          this.oauthToken = "";
          usingBearer = false;
          this.onOAuthInvalidated?.();
          return this.executeGraphQLFetch(query, variables, false, signal, false);
        };

        // If an OAuth Bearer token expired/revoked (HTTP 401), try refreshing once then gracefully fall back.
        if (response.status === 401 && usingBearer) {
          response = await recoverFromBearerAuthFailure();
        }

        if (response.status === 429) {
          const retryAfter = response.headers.get("Retry-After");
          const retryMs = retryAfter ? Number(retryAfter) * 1000 : undefined;
          throw new RateLimitedError(
            "Sorare rate limit (429) - paused 60s to protect your Sorare access.",
            429,
            Number.isFinite(retryMs) ? retryMs : 65_000,
          );
        }

        if (!response.ok) {
          throw new Error(`Sorare API HTTP ${response.status}`);
        }

        let json = (await response.json()) as GraphQLResponse<T>;
        // Sorare GraphQL can also return HTTP 200 with a GraphQL-level auth error for expired Bearer tokens.
        if (
          usingBearer &&
          json.errors &&
          json.errors.length > 0 &&
          !json.data &&
          json.errors.some((e) =>
            /unauthorized|invalid.*token|expired.*token|not authenticated/i.test(e.message),
          )
        ) {
          response = await recoverFromBearerAuthFailure();
          if (response.ok) {
            json = (await response.json()) as GraphQLResponse<T>;
          }
        }

        if (json.errors && json.errors.length > 0 && !json.data) {
          throw new Error(json.errors.map((e) => e.message).join("; "));
        }
        if (!json.data) {
          throw new Error("Sorare API returned empty data");
        }
        return json.data;
      },
      dedupeKey,
      signal,
    );
  }

  /** Sorare's own exchange rates (public). Null when the answer makes no sense. */
  async fetchExchangeRates(): Promise<ExchangeRates | null> {
    const data = await this.postGraphQL<{
      config?: { exchangeRate?: { rates?: { eth?: { eur?: number; usd?: number } } } | null } | null;
    }>(`query ExchangeRates { config { exchangeRate { rates } } }`, {}, "exchange_rates_v1");
    const eth = data.config?.exchangeRate?.rates?.eth;
    const eur = Number(eth?.eur);
    const usd = Number(eth?.usd);
    const eurToUsd = Math.round((usd / eur) * 10_000) / 10_000;
    if (!(eur > 0) || !(eurToUsd >= 0.8 && eurToUsd <= 1.5)) return null;
    return { eurToUsd, ethCents: { EUR: Math.round(eur * 100), USD: Math.round(usd * 100) } };
  }

  async fetchUserCollections(
    username: string,
    rarity: Rarity,
    inSeasonOnly: boolean,
    signal?: AbortSignal,
    onPage?: (
      collectionsSoFar: CollectionRaw[],
      cardCounts: CardCounts | null,
    ) => void,
  ): Promise<{ collections: CollectionRaw[]; cardCounts: CardCounts | null }> {
    const useFast = this.hasElevatedAuth();
    const pageSize = useFast ? 30 : 8;
    // Omit nested `bonusThresholds` in unauthenticated list queries to stay well below complexity 500
    const query = `
      query UserNbaCollections(
        $slug: String!
        $rarity: Rarity!
        $inSeasonOnly: Boolean
        $first: Int!
        $after: String
      ) {
        user(slug: $slug) {
          slug
          cardCounts(sport: NBA) {
            limited
            rare
            superRare
            unique
            total
          }
          cardCollections(
            sport: NBA
            rarities: [$rarity]
            inSeasonOnly: $inSeasonOnly
            first: $first
            after: $after
          ) {
            pageInfo {
              hasNextPage
              endCursor
            }
            nodes {
              slug
              name
              rarity
              inSeason
              anyTeam {
                name
                slug
              }
              ${useFast ? "bonusThresholds { threshold bonus }" : ""}
              userCardCollection(forUserSlug: $slug) {
                score
                complete
                fulfilledSlotsCount
                slotsCount
                ownedPlayersCount
                totalPlayersCount
                bonus
              }
            }
          }
        }
      }
    `;

    interface CollectionsPage {
      user: {
        slug: string;
        cardCounts: CardCounts | null;
        cardCollections: {
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
          nodes: Array<{
            slug: string;
            name: string;
            rarity: Rarity | null;
            inSeason: boolean;
            anyTeam: { name: string; slug: string } | null;
            bonusThresholds?: Array<{ threshold: number; bonus: number }>;
            userCardCollection: {
              score: number;
              complete: boolean;
              fulfilledSlotsCount: number;
              slotsCount: number;
              ownedPlayersCount: number;
              totalPlayersCount: number;
              bonus: number;
            };
          }>;
        } | null;
      } | null;
    }

    const collected: CollectionRaw[] = [];
    let cardCounts: CardCounts | null = null;
    let after: string | null = null;
    let safetyPages = 0;

    while (safetyPages < 20) {
      safetyPages += 1;
      const data: CollectionsPage = await this.postGraphQL<CollectionsPage>(
        query,
        {
          slug: username,
          rarity,
          inSeasonOnly: inSeasonOnly ? true : null,
          first: pageSize,
          after,
        },
        `collections:${username}:${rarity}:${inSeasonOnly}:${pageSize}:${after ?? "first"}`,
        signal,
      );

      if (!data.user) {
        throw new Error(`Sorare user "${username}" not found.`);
      }

      if (!cardCounts && data.user.cardCounts) {
        cardCounts = data.user.cardCounts;
      }

      const conn = data.user.cardCollections;
      if (!conn) break;

      for (const node of conn.nodes) {
        collected.push({
          slug: node.slug,
          name: node.name,
          rarity: node.rarity ?? rarity,
          inSeason: node.inSeason,
          teamName: node.anyTeam?.name ?? null,
          teamSlug: node.anyTeam?.slug ?? null,
          bonusThresholds: node.bonusThresholds ?? [],
          score: node.userCardCollection.score,
          complete: node.userCardCollection.complete,
          fulfilledSlotsCount: node.userCardCollection.fulfilledSlotsCount,
          slotsCount: node.userCardCollection.slotsCount,
          ownedPlayersCount: node.userCardCollection.ownedPlayersCount,
          totalPlayersCount: node.userCardCollection.totalPlayersCount,
          bonus: node.userCardCollection.bonus,
        });
      }

      onPage?.([...collected], cardCounts);

      if (!conn.pageInfo.hasNextPage || !conn.pageInfo.endCursor) {
        break;
      }
      after = conn.pageInfo.endCursor;
    }

    return { collections: collected, cardCounts };
  }

  async fetchMissingSlotsForCollection(
    collection: CollectionRaw,
    username: string,
    signal?: AbortSignal,
  ): Promise<MissingSlot[]> {
    const query = `
      query CollectionMissingSlots($collectionSlug: String!, $userSlug: String!) {
        cardCollection(slug: $collectionSlug) {
          slug
          userCardCollection(forUserSlug: $userSlug) {
            allSlots: slots(onlyFulfilled: false) {
              slug
              slot {
                id
                rarity
                displayedRequirements
                transferMarketFilters
                player {
                  slug
                  displayName
                }
                anyTeam {
                  name
                  slug
                }
              }
            }
            fulfilledSlots: slots(onlyFulfilled: true) {
              slot {
                id
              }
            }
          }
        }
      }
    `;

    interface SlotsResult {
      cardCollection: {
        slug: string;
        userCardCollection: {
          allSlots: Array<{
            slug: string;
            slot: {
              id: string;
              rarity: Rarity | null;
              displayedRequirements: string | null;
              transferMarketFilters: string;
              player: { slug: string; displayName: string };
              anyTeam: { name: string; slug: string } | null;
            };
          }>;
          fulfilledSlots?: Array<{ slot: { id: string } }>;
        };
      };
    }

    const data = await this.postGraphQL<SlotsResult>(
      query,
      { collectionSlug: collection.slug, userSlug: username },
      `slots_v2:${collection.slug}:${username}`,
      signal,
    );

    const ucc = data.cardCollection?.userCardCollection;
    const rawSlots = ucc?.allSlots ?? [];
    const fulfilledIds = new Set(
      (ucc?.fulfilledSlots ?? []).map((s) => s.slot.id),
    );
    return rawSlots
      .filter((entry) => !fulfilledIds.has(entry.slot.id))
      .map((entry) => ({
        slotId: entry.slot.id,
        collectionSlug: collection.slug,
        collectionName: collection.name,
        playerSlug: entry.slot.player.slug,
        playerName: entry.slot.player.displayName,
        teamName: entry.slot.anyTeam?.name ?? collection.teamName,
        teamSlug: entry.slot.anyTeam?.slug ?? collection.teamSlug,
        rarity: entry.slot.rarity ?? collection.rarity,
        seasonYear: extractSeasonFromFilters(
          entry.slot.transferMarketFilters,
          collection.slug,
        ),
        displayedRequirements: entry.slot.displayedRequirements,
        transferMarketFilters: entry.slot.transferMarketFilters,
      }));
  }

  /**
   * Batches market floor lookup by (teamName, rarity, seasonYear) via searchGroupedCards,
   * then hydrates exact USD/EUR receiverSide amounts via anyCards(assetIds).
   * Keeps fallback individual lookups small (max 6) so unauthenticated rate limits stay safe.
   */
  async fetchMarketPricesForMissingSlots(
    slots: MissingSlot[],
    currency: Currency,
    signal?: AbortSignal,
    onStep?: (done: number, total: number) => void,
    /** Filled with teams whose listings did not fit on one page: a missing player proves nothing. */
    fullPageTeams?: Set<string>,
  ): Promise<Record<string, CardMarketPrice>> {
    const uniqueGroups = new Map<
      string,
      { teamName: string; rarity: Rarity; seasonYear: number | null }
    >();
    const neededPlayerSlugs = new Set<string>();

    for (const slot of slots) {
      neededPlayerSlugs.add(slot.playerSlug);
      const queryName =
        slot.teamName ??
        slot.collectionName
          .replace(/\s+(Limited|Rare|Super Rare|Unique).*$/i, "")
          .trim();
      if (queryName) {
        const gKey = `${queryName}::${slot.rarity}::${slot.seasonYear ?? "any"}`;
        if (!uniqueGroups.has(gKey)) {
          uniqueGroups.set(gKey, {
            teamName: queryName,
            rarity: slot.rarity,
            seasonYear: slot.seasonYear,
          });
        }
      }
    }

    const useFast = this.hasElevatedAuth();
    const groupedPageSize = useFast ? 40 : 25;
    const groupedQuery = `
      query GroupedTeamFloor($filters: [SearchFilterInput!], $query: String, $pageSize: Int!) {
        searchGroupedCards(
          filters: $filters
          query: $query
          onSaleOnly: true
          cheapestWithinGroup: true
          groupBy: [PLAYER_AND_RARITY]
          groupLimit: 1
          sorts: [{ field: "price", direction: ASC }]
          pageSize: $pageSize
        ) {
          groups {
            hits {
              slug
              card {
                assetId
                anyPlayer { slug displayName }
              }
            }
          }
        }
      }
    `;

    interface GroupedResp {
      searchGroupedCards: {
        groups: Array<{
          hits: Array<{
            slug: string;
            card: {
              assetId: string;
              anyPlayer: { slug: string; displayName: string };
            } | null;
          }>;
        }>;
      };
    }

    const discoveredAssetIds: Array<{
      assetId: string;
      cardSlug: string;
      playerSlug: string;
      rarity: Rarity;
      seasonYear: number | null;
    }> = [];

    const groupList = Array.from(uniqueGroups.values());
    let doneCount = 0;
    const estimatedSteps = Math.max(1, groupList.length + 1);

    await this.runWithFastPipelining(groupList, signal, async (group) => {
      const filters: Array<Record<string, unknown>> = [
        {
          field: "sport",
          operator: "EQUAL",
          values: [{ stringValue: "nba" }],
        },
        {
          field: "rarity",
          operator: "EQUAL",
          values: [{ stringValue: group.rarity }],
        },
        {
          field: "sale.type",
          operator: "EQUAL",
          values: [{ stringValue: "SingleSaleOffer" }],
        },
      ];
      if (group.seasonYear !== null) {
        filters.push({
          field: "season",
          operator: "EQUAL",
          values: [{ stringValue: String(group.seasonYear) }],
        });
      }

      const data = await this.postGraphQL<GroupedResp>(
        groupedQuery,
        { filters, query: group.teamName, pageSize: groupedPageSize },
        `grouped_sso:${group.teamName}:${group.rarity}:${group.seasonYear ?? "any"}:${groupedPageSize}`,
        signal,
      );

      if ((data.searchGroupedCards?.groups ?? []).length >= groupedPageSize) {
        fullPageTeams?.add(`${group.teamName}::${group.seasonYear}`);
      }
      for (const grp of data.searchGroupedCards?.groups ?? []) {
        const hit = grp.hits?.[0];
        if (!hit?.card?.assetId) continue;
        if (
          neededPlayerSlugs.size > 0 &&
          !neededPlayerSlugs.has(hit.card.anyPlayer.slug)
        ) {
          continue;
        }
        discoveredAssetIds.push({
          assetId: hit.card.assetId,
          cardSlug: hit.slug,
          playerSlug: hit.card.anyPlayer.slug,
          rarity: group.rarity,
          seasonYear: group.seasonYear,
        });
      }

      doneCount += 1;
      onStep?.(doneCount, estimatedSteps);
    });

    const prices: Record<string, CardMarketPrice> = {};
    const now = Date.now();

    const batchQuery = `
      query BatchCardPrices($assetIds: [String!]) {
        anyCards(assetIds: $assetIds) {
          slug
          assetId
          seasonYear
          anyPlayer { slug displayName }
          livePrimaryOffer {
            price { usdCents eurCents referenceCurrency }
          }
          liveSingleSaleOffer {
            dealStatus
            endDate
            receiverSide {
              amounts { usdCents eurCents referenceCurrency }
            }
          }
          latestEnglishAuction {
            dealStatus
            cancelled
            endDate
            currency
            currentPrice
            minNextBid
            bidsCount
            bundledAnyCards { slug }
            bestBid {
              amounts { usdCents eurCents referenceCurrency }
            }
          }
        }
      }
    `;

    const uniqueAssetIds = Array.from(
      new Set(discoveredAssetIds.map((d) => d.assetId)),
    );
    const metaByAssetId = new Map(discoveredAssetIds.map((d) => [d.assetId, d]));

    const chunkSize = useFast ? 35 : 12;
    for (let i = 0; i < uniqueAssetIds.length; i += chunkSize) {
      if (signal?.aborted) break;
      const chunk = uniqueAssetIds.slice(i, i + chunkSize);
      const res = await this.postGraphQL<{ anyCards: CardDetailsRaw[] }>(
        batchQuery,
        { assetIds: chunk },
        undefined,
        signal,
      );

      for (const card of res.anyCards ?? []) {
        const meta = metaByAssetId.get(card.assetId);
        if (!meta) continue;
        const playerSlug = card.anyPlayer?.slug ?? meta.playerSlug;
        const key = buildMarketPriceKey(
          playerSlug,
          meta.rarity,
          meta.seasonYear,
        );

        const sso = card.liveSingleSaleOffer;
        const ssoOpen =
          sso &&
          (!sso.dealStatus ||
            sso.dealStatus === "opened" ||
            sso.dealStatus === "UNKNOWN");
        rememberLiveRate(ssoOpen ? sso.receiverSide?.amounts : card.livePrimaryOffer?.price);
        const instantBuyCents =
          convertAmountsToCurrencyCents(
            ssoOpen ? sso.receiverSide?.amounts : null,
            currency,
          ) ??
          convertAmountsToCurrencyCents(card.livePrimaryOffer?.price, currency);
        const isBundle =
          (card.latestEnglishAuction?.bundledAnyCards?.length ?? 0) > 1;
        const auctionBidCents = parseAuctionPriceCents(
          card.latestEnglishAuction,
          currency,
        );

        const existing = prices[key];
        const bestInstant =
          instantBuyCents !== null &&
          (existing?.instantBuyCents === null ||
            existing?.instantBuyCents === undefined ||
            instantBuyCents < existing.instantBuyCents)
            ? instantBuyCents
            : existing?.instantBuyCents ?? null;

        const bestAuction =
          auctionBidCents !== null &&
          (existing?.auctionBidCents === null ||
            existing?.auctionBidCents === undefined ||
            auctionBidCents < existing.auctionBidCents)
            ? auctionBidCents
            : existing?.auctionBidCents ?? null;

        prices[key] = {
          key,
          playerSlug,
          rarity: meta.rarity,
          seasonYear: meta.seasonYear,
          instantBuyCents: bestInstant,
          instantBuyCurrency: bestInstant !== null ? currency : null,
          instantBuyCardSlug:
            instantBuyCents !== null && bestInstant === instantBuyCents
              ? card.slug
              : existing?.instantBuyCardSlug ?? null,
          instantBuyUrl:
            instantBuyCents !== null && bestInstant === instantBuyCents
              ? `${SORARE_NBA_CARD_URL}/${card.slug}`
              : existing?.instantBuyUrl ?? null,
          auctionBidCents: bestAuction,
          auctionCurrency: bestAuction !== null ? currency : null,
          auctionCardSlug:
            auctionBidCents !== null && bestAuction === auctionBidCents
              ? card.slug
              : existing?.auctionCardSlug ?? null,
          auctionEndDate:
            auctionBidCents !== null && bestAuction === auctionBidCents
              ? card.latestEnglishAuction?.endDate ?? null
              : existing?.auctionEndDate ?? null,
          auctionBidsCount:
            auctionBidCents !== null && bestAuction === auctionBidCents
              ? card.latestEnglishAuction?.bidsCount ?? null
              : existing?.auctionBidsCount ?? null,
          auctionUrl:
            auctionBidCents !== null && bestAuction === auctionBidCents
              ? `${SORARE_NBA_CARD_URL}/${card.slug}`
              : existing?.auctionUrl ?? null,
          excludedBundlesCount:
            (existing?.excludedBundlesCount ?? 0) + (isBundle ? 1 : 0),
          fetchedAt: now,
        };
      }
    }

    onStep?.(estimatedSteps, estimatedSteps);
    return prices;
  }

  /**
   * Fetches the live NBA crafting pool (`cardShardsPool`) across TIER_0..TIER_5
   * for the given rarity (6 lightweight GraphQL calls, cached 10 min).
   */
  async fetchCraftPool(
    rarity: Rarity,
    signal?: AbortSignal,
    onTier?: (done: number, total: number, tier: CardQualityTier) => void,
  ): Promise<{ computedAt: string | null; players: CraftPoolPlayer[] }> {
    const query = `
      query CraftPoolTier($rarity: Rarity!, $quality: CardQuality!) {
        cardShardsPoolComputedAt(sport: NBA)
        cardShardsPool(rarity: $rarity, sport: NBA, quality: $quality) {
          slug
          availableSupply
          anyPlayer {
            slug
            displayName
            age
            anyPositions
            country { code }
            activeClub { name slug }
            averageScore(type: LAST_TEN_PLAYED_SO5_AVERAGE_SCORE)
            ... on NBAPlayer { gameplayTier }
          }
        }
      }
    `;

    interface PoolResp {
      cardShardsPoolComputedAt: string | null;
      cardShardsPool: Array<{
        slug: string;
        availableSupply: number | null;
        anyPlayer: {
          slug: string;
          displayName: string;
          age: number;
          anyPositions: string[];
          country?: { code?: string | null } | null;
          activeClub: { name: string; slug: string } | null;
          averageScore: number | null;
          gameplayTier?: string | null;
        };
      }>;
    }

    const bySlug = new Map<string, CraftPoolPlayer>();
    let computedAt: string | null = null;

    for (let i = 0; i < QUALITY_TIERS.length; i += 1) {
      if (signal?.aborted) break;
      const tier = QUALITY_TIERS[i];
      onTier?.(i, QUALITY_TIERS.length, tier);

      const data = await this.postGraphQL<PoolResp>(
        query,
        { rarity, quality: tier },
        `craft_pool:${rarity}:${tier}`,
        signal,
      );

      if (!computedAt && data.cardShardsPoolComputedAt) {
        computedAt = data.cardShardsPoolComputedAt;
      }

      for (const entry of data.cardShardsPool ?? []) {
        const p = entry.anyPlayer;
        if (!p || bySlug.has(p.slug)) continue;
        const positions = (p.anyPositions ?? []).filter(
          (pos): pos is NbaPosition =>
            pos === "basketball_guard" ||
            pos === "basketball_forward" ||
            pos === "basketball_center",
        );
        const teamSlug = p.activeClub?.slug ?? null;
        const avgL10 =
          typeof p.averageScore === "number" ? Math.round(p.averageScore * 10) / 10 : null;
        const rating = resolveStarRating(p.gameplayTier, avgL10);
        bySlug.set(p.slug, {
          playerSlug: p.slug,
          playerName: p.displayName,
          age: p.age,
          positions,
          teamName: p.activeClub?.name ?? null,
          teamSlug,
          conference: teamSlug ? NBA_TEAM_CONFERENCE[teamSlug] ?? null : null,
          division: teamSlug ? NBA_TEAM_DIVISION[teamSlug] ?? null : null,
          countryCode: p.country?.code ? p.country.code.trim().toUpperCase() : null,
          gameplayTier: p.gameplayTier ?? null,
          starCost: rating.stars,
          averageL10: avgL10,
          qualityTier: tier,
          availableSupply: entry.availableSupply ?? 1,
          floorCents: null,
          floorCardSlug: null,
          marketUrl: `${SORARE_NBA_MARKET_URL}?player=${encodeURIComponent(p.displayName)}&rarity=${encodeURIComponent(rarity)}`,
        });
      }
    }

    onTier?.(QUALITY_TIERS.length, QUALITY_TIERS.length, "TIER_5");
    return { computedAt, players: Array.from(bySlug.values()) };
  }

  /** Clue costs and the refund share per draw type (public, no key). Null when Sorare does not answer. */
  async fetchCraftRules(rarity: Rarity, signal?: AbortSignal): Promise<CraftRules | null> {
    interface Resp {
      cardPullConfigs: Array<{
        name: string;
        ratioRefundedShardsBasisPoints: number;
        revealCosts: Array<{ propertyName: string; amountInShards: number; amountInCurrency: number }>;
      }>;
    }
    try {
      const data = await this.postGraphQL<Resp>(
        `query CraftRules($rarity: Rarity!) {
          cardPullConfigs(rarity: $rarity, sport: NBA) {
            name
            ratioRefundedShardsBasisPoints
            revealCosts { propertyName amountInShards amountInCurrency }
          }
        }`,
        { rarity },
        `craft_rules:${rarity}`,
        signal,
      );
      const configs = data.cardPullConfigs ?? [];
      const ratio = configs.find((c) => c.name === "standard")?.ratioRefundedShardsBasisPoints;
      if (typeof ratio !== "number") return null;
      const draws = ["standard", "full_roster", "full_key", "special_star"] as const;
      const clues = ["DIVISION", "POSITION", "FIFTY_FIFTY", "BEST_STAR_RANK", "RESHUFFLE"] as const;
      const revealCosts: CraftRules["revealCosts"] = {};
      for (const cfg of configs) {
        const draw = draws.find((d) => d === cfg.name);
        if (!draw) continue;
        revealCosts[draw] = {};
        for (const cost of cfg.revealCosts) {
          const clue = clues.find((x) => x === cost.propertyName);
          if (clue) revealCosts[draw]![clue] = { essenceCost: cost.amountInShards, clueCost: cost.amountInCurrency };
        }
      }
      return { refundRatio: ratio / 10_000, revealCosts };
    } catch {
      return null;
    }
  }

  /**
   * Cheapest Instant Buy price of this season for up to 30 craft-pool players. A craft gives a card of this
   * season, and older cards are much cheaper. Offers in crypto have no price in euros or dollars: skipped.
   */
  async priceCraftPlayers(
    players: CraftPoolPlayer[],
    rarity: Rarity,
    currency: Currency,
    signal?: AbortSignal,
  ): Promise<Record<string, { floorCents: number | null; floorCardSlug: string | null }>> {
    const seasonYear = getActiveNbaSeasonYear();
    const query = `
      query CraftPlayerFloor($filters: [SearchFilterInput!], $query: String) {
        searchCards(
          filters: $filters
          query: $query
          onSaleOnly: true
          sorts: [{ field: "price", direction: ASC }]
          pageSize: 20
        ) {
          hits {
            slug
            card {
              slug
              anyPlayer { slug }
              liveSingleSaleOffer {
                receiverSide {
                  amounts { usdCents eurCents referenceCurrency }
                }
              }
            }
          }
        }
      }
    `;

    const filters = [
      { field: "sport", operator: "EQUAL", values: [{ stringValue: "nba" }] },
      { field: "rarity", operator: "EQUAL", values: [{ stringValue: rarity }] },
      { field: "sale.type", operator: "EQUAL", values: [{ stringValue: "SingleSaleOffer" }] },
      { field: "season", operator: "EQUAL", values: [{ stringValue: String(seasonYear) }] },
    ];

    const out: Record<
      string,
      { floorCents: number | null; floorCardSlug: string | null }
    > = {};

    await this.runWithFastPipelining(players.slice(0, 30), signal, async (player) => {
      try {
        const res = await this.postGraphQL<{
          searchCards: {
            hits: Array<{
              slug: string;
              card: {
                slug: string;
                anyPlayer: { slug: string };
                liveSingleSaleOffer: LiveOfferRaw | null;
              } | null;
            }>;
          };
        }>(
          query,
          { filters, query: player.playerName },
          `craft_floor:${player.playerSlug}:${rarity}:${seasonYear}`,
          signal,
        );

        let bestCents: number | null = null;
        let bestSlug: string | null = null;
        for (const hit of res.searchCards?.hits ?? []) {
          const card = hit.card;
          if (!card || card.anyPlayer.slug !== player.playerSlug) continue;
          const cents = convertAmountsToCurrencyCents(
            card.liveSingleSaleOffer?.receiverSide?.amounts,
            currency,
          );
          if (cents !== null && (bestCents === null || cents < bestCents)) {
            bestCents = cents;
            bestSlug = card.slug;
          }
        }
        out[player.playerSlug] = {
          floorCents: bestCents,
          floorCardSlug: bestSlug,
        };
      } catch (err) {
        if (
          err instanceof RateLimitedError ||
          err instanceof ScanCancelledError ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          throw err;
        }
        // Individual player price miss is non-fatal
      }
    });
    return out;
  }

  /**
   * Runs independent batch queries with up to 2 workers in Fast Mode (API key active)
   * and 1 worker in Safe Mode, routing every query through RateLimitQueue.
   * Stops dispatching new items immediately on abort or fatal error (e.g. HTTP 429).
   */
  private async runWithFastPipelining<T>(
    items: T[],
    signal: AbortSignal | undefined,
    worker: (item: T) => Promise<void>,
  ): Promise<void> {
    if (items.length === 0) return;
    const workerCount = this.hasElevatedAuth() ? Math.min(2, items.length) : 1;
    let nextIndex = 0;
    let fatalError: unknown = null;

    const runners = Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        if (signal?.aborted || fatalError !== null) break;
        const idx = nextIndex++;
        try {
          await worker(items[idx]);
        } catch (err) {
          if (fatalError === null) {
            fatalError = err;
          }
          break;
        }
      }
    });

    await Promise.all(runners);
    if (fatalError !== null) {
      throw fatalError;
    }
  }

  private mapRawGalleryCardNode(
    n: {
      slug: string;
      rarityTyped: CardRarity;
      seasonYear: number;
      inSeasonEligible: boolean;
      grade?: number | null;
      xp?: number | null;
      xpNeededForCurrentGrade?: number | null;
      xpNeededForNextGrade?: number | null;
      power: string;
      pictureUrl?: string | null;
      cardEditionName?: string | null;
      cardSet?: { slug?: string | null; name?: string | null } | null;
      skinEdition?: {
        skin?: string | null;
        skinName?: string | null;
        variant?: string | null;
        variantName?: string | null;
        bonus?: number | null;
      } | null;
      ownershipHistory?: Array<{ transferType: string }>;
      anyTeam: { name: string; slug: string } | null;
      anyPlayer: {
        slug: string;
        displayName: string;
        age?: number | null;
        anyPositions: string[];
        l10: number | null;
        l5: number | null;
        nextClassicFixtureProjectedScore: number | null;
        nextDailyFixtureProjectedScore: number | null;
        gameplayTier?: string | null;
      };
      sealed?: boolean | null;
      sealedAt?: string | null;
      sealableFor?: number | null;
      unsealableAt?: string | null;
      powerBreakdown?: {
        xp: string | null;
        season: string;
        collection: string;
        scarcity: string;
      };
      openedSo5Lineups?: Array<{
        id: string;
        name: string | null;
        draft: boolean;
        so5Leaderboard?: { slug: string; displayName: string } | null;
        so5Rankings?: Array<{ ranking: number | null; score: number | null }> | null;
      }>;
    },
    tierStars: ReturnType<typeof buildTierStarMap>,
    lineupsById?: Map<string, CurrentLineupEntry>,
  ): GalleryCard {
    const pwr = Number(n.power);
    const positions = (n.anyPlayer.anyPositions ?? []).filter(
      (pos): pos is NbaPosition =>
        pos === "basketball_guard" ||
        pos === "basketball_forward" ||
        pos === "basketball_center",
    );
    const openedIds: string[] = [];
    if (lineupsById) {
      for (const ln of n.openedSo5Lineups ?? []) {
        openedIds.push(ln.id);
        const existing = lineupsById.get(ln.id);
        if (existing) {
          if (!existing.cardSlugs.includes(n.slug)) {
            existing.cardSlugs.push(n.slug);
          }
          if (
            existing.playerNames &&
            !existing.playerNames.includes(n.anyPlayer.displayName)
          ) {
            existing.playerNames.push(n.anyPlayer.displayName);
          }
        } else {
          lineupsById.set(ln.id, {
            id: ln.id,
            name: ln.name?.trim() || ln.so5Leaderboard?.displayName || "Open Lineup",
            leaderboardSlug: ln.so5Leaderboard?.slug ?? "",
            leaderboardName: ln.so5Leaderboard?.displayName ?? ln.name ?? "Sorare Pro",
            draft: ln.draft,
            cardSlugs: [n.slug],
            playerNames: [n.anyPlayer.displayName],
            captainCardSlug: null,
            source: "api",
            rank: ln.so5Rankings?.[0]?.ranking ?? null,
            score:
              typeof ln.so5Rankings?.[0]?.score === "number"
                ? Math.round(ln.so5Rankings[0].score * 10) / 10
                : null,
          });
        }
      }
    }

    const pb = n.powerBreakdown
      ? {
          xp: Number(n.powerBreakdown.xp ?? 0) || 0,
          season: Number(n.powerBreakdown.season ?? 0) || 0,
          collection: Number(n.powerBreakdown.collection ?? 0) || 0,
          scarcity: Number(n.powerBreakdown.scarcity ?? 0) || 0,
        }
      : undefined;

    const skinBonus =
      typeof n.skinEdition?.bonus === "number" &&
      Number.isFinite(n.skinEdition.bonus) &&
      n.skinEdition.bonus > 0
        ? n.skinEdition.bonus >= 3
          ? 1 + n.skinEdition.bonus / 100
          : n.skinEdition.bonus
        : null;
    const editionLower = (n.cardEditionName ?? "").toLowerCase();
    const editionFallbackPower = (() => {
      if (n.rarityTyped !== "common") return 1;
      if (editionLower.includes("legendary") || editionLower.includes("mythic")) return 1.3;
      if (
        (editionLower.includes("holo") &&
          (editionLower.includes("variant") ||
            editionLower.includes("eclipse") ||
            editionLower.includes("prophecy") ||
            editionLower.includes("action") ||
            editionLower.includes("full_art") ||
            editionLower.includes("full art"))) ||
        editionLower.includes("full_art") ||
        editionLower.includes("full art") ||
        editionLower.includes("eclipse") ||
        editionLower.includes("prophecy")
      ) {
        return 1.2;
      }
      if (
        editionLower.includes("shiny") &&
        (editionLower.includes("variant") ||
          editionLower.includes("four_suits") ||
          editionLower.includes("four suits"))
      ) {
        return 1.15;
      }
      if (editionLower.includes("four_suits") || editionLower.includes("four suits")) {
        return editionLower.includes("holo") ? 1.2 : 1.15;
      }
      if (editionLower.includes("holo")) return 1.1;
      if (editionLower.includes("shiny")) return 1.05;
      return 1;
    })();
    const effectivePower =
      Number.isFinite(pwr) && pwr > 1.0001
        ? pwr
        : skinBonus !== null && skinBonus > 1.0001
          ? skinBonus
          : editionFallbackPower;

    const transfers = n.ownershipHistory ?? [];
    const rating = resolveStarRating(n.anyPlayer.gameplayTier, n.anyPlayer.l10, tierStars);
    return {
      slug: n.slug,
      rarity: n.rarityTyped,
      seasonYear: n.seasonYear,
      inSeasonEligible: n.inSeasonEligible,
      grade: typeof n.grade === "number" ? n.grade : 0,
      xp: typeof n.xp === "number" ? n.xp : null,
      xpNeededForCurrentGrade:
        typeof n.xpNeededForCurrentGrade === "number" ? n.xpNeededForCurrentGrade : null,
      xpNeededForNextGrade:
        typeof n.xpNeededForNextGrade === "number" ? n.xpNeededForNextGrade : null,
      powerMultiplier: effectivePower,
      pictureUrl: n.pictureUrl ?? null,
      isFirstOwner: transfers.length === 1,
      playerAge: typeof n.anyPlayer.age === "number" ? n.anyPlayer.age : null,
      cardEditionName: n.cardEditionName ?? null,
      cardSet: n.cardSet?.slug
        ? { slug: n.cardSet.slug, name: n.cardSet.name ?? null }
        : null,
      skinEdition: n.skinEdition
        ? {
            skin: n.skinEdition.skin ?? null,
            skinName: n.skinEdition.skinName ?? null,
            variant: n.skinEdition.variant ?? null,
            variantName: n.skinEdition.variantName ?? null,
            bonus: skinBonus,
          }
        : null,
      acquisitionType:
        transfers.length > 0 ? transfers[transfers.length - 1]?.transferType ?? null : null,
      powerBreakdown: pb,
      openedLineupIds: openedIds.length > 0 ? openedIds : undefined,
      teamName: n.anyTeam?.name ?? null,
      teamSlug: n.anyTeam?.slug ?? null,
      playerSlug: n.anyPlayer.slug,
      playerName: n.anyPlayer.displayName,
      positions,
      l10: n.anyPlayer.l10,
      ...readL5(n.anyPlayer.l5, n.anyPlayer.l10),
      sorareClassicProjected: n.anyPlayer.nextClassicFixtureProjectedScore,
      sorareDailyProjected: n.anyPlayer.nextDailyFixtureProjectedScore,
      starCost: rating.stars,
      starSource: rating.source,
      gameplayTier: n.anyPlayer.gameplayTier ?? null,
      sealed: n.sealed === true,
      sealedAt: n.sealedAt ?? null,
      sealingPoints: typeof n.sealableFor === "number" ? n.sealableFor : null,
      unsealableAt: n.unsealableAt ?? null,
    };
  }

  /**
   * Fetches specific NBA cards by slug using `anyCards(slugs:)` for fast incremental
   * hydration after a purchase, craft, or pack claim without rescanning the entire gallery.
   */
  async fetchCardsBySlugs(
    slugs: string[],
    signal?: AbortSignal,
  ): Promise<GalleryCard[]> {
    const cleanSlugs = Array.from(
      new Set(slugs.map((s) => s.trim().toLowerCase()).filter((s) => /^[a-z0-9_-]+$/.test(s))),
    ).slice(0, 20);
    if (cleanSlugs.length === 0) return [];

    const useFast = this.hasElevatedAuth();
    const chunkSize = useFast ? 20 : 6;
    const out: GalleryCard[] = [];
    let tierStars = buildTierStarMap(null);

    const buildHydrateQuery = (includeMetaRoot: boolean) => `
      query HydrateNewGalleryCards($slugs: [String!]!) {
        anyCards(slugs: $slugs) {
          slug
          rarityTyped
          seasonYear
          inSeasonEligible
          grade
          xp
          xpNeededForCurrentGrade
          xpNeededForNextGrade
          power
          pictureUrl(derivative: "tinified")
          ownershipHistory { transferType }
          ... on NBACard {
            cardEditionName
            cardSet { slug name }
            skinEdition { skin skinName variant variantName bonus }
          }
          anyTeam { name slug }
          anyPlayer {
            slug
            displayName
            age
            anyPositions
            l10: averageScore(type: LAST_TEN_PLAYED_SO5_AVERAGE_SCORE)
            l5: averageScore(type: LAST_FIVE_AVERAGE_ALL_AROUND_SCORE)
            nextClassicFixtureProjectedScore
            nextDailyFixtureProjectedScore
            ... on NBAPlayer { gameplayTier }
          }
          sealed
          sealedAt
          sealableFor
          unsealableAt${
            useFast
              ? `
          powerBreakdown {
            xp
            season
            collection
            scarcity
          }`
              : ""
          }
        }${
          includeMetaRoot
            ? `
        config { gameplayTierRatings(sport: NBA) { gameplayTier stars } }`
            : ""
        }
      }
    `;

    interface HydrateResp {
      anyCards?: Parameters<SorareClient["mapRawGalleryCardNode"]>[0][] | null;
      config?: { gameplayTierRatings?: Array<{ gameplayTier: string; stars: number }> } | null;
    }

    for (let i = 0; i < cleanSlugs.length; i += chunkSize) {
      const slice = cleanSlugs.slice(i, i + chunkSize);
      const isFirst = i === 0;
      const data = await this.postGraphQL<HydrateResp>(
        buildHydrateQuery(isFirst),
        { slugs: slice },
        `hydrate_cards_v1:${slice.slice().sort().join(",")}`,
        signal,
      );
      if (isFirst && data.config?.gameplayTierRatings) {
        tierStars = buildTierStarMap(data.config.gameplayTierRatings);
      }
      for (const node of data.anyCards ?? []) {
        if (node && typeof node.slug === "string") {
          out.push(this.mapRawGalleryCardNode(node, tierStars));
        }
      }
    }

    return out;
  }

  /**
   * Fetches the user's NBA gallery cards (Pro + Common/Set), upcoming Game Week fixtures,
   * and open/submitted SO5 lineups (when available within complexity limits).
   */
  async fetchUserGalleryAndFixtures(
    username: string,
    signal?: AbortSignal,
    options?: {
      scope?: "all" | "pro" | "set";
      cachedFixtures?: So5FixtureSummary[];
      cachedBenchmarks?: LeaderboardBenchmark[];
      cachedClosedFixtureSlug?: string | null;
      /** Card counts from the last load, so the bar has a real total before the first answer. */
      expectedCounts?: { pro: number; common: number } | null;
      onProgress?: (p: { completed: number; total: number; message: string }) => void;
    },
  ): Promise<{
    cards: GalleryCard[];
    commonCards: GalleryCard[];
    fixtures: So5FixtureSummary[];
    currentLineups: CurrentLineupEntry[];
    leaderboardBenchmarks: LeaderboardBenchmark[];
    /** Cards owned according to Sorare, only for a side that stopped at the page limit. */
    partialOf: { pro?: number; common?: number };
  }> {
    const scope = options?.scope ?? "all";
    const fetchPro = scope === "all" || scope === "pro";
    const fetchCommon = scope === "all" || scope === "set";
    const useFast = this.hasElevatedAuth();
    const proExtraFields = useFast
      ? `
              powerBreakdown {
                xp
                season
                collection
                scarcity
              }
              openedSo5Lineups {
                id
                name
                draft
                so5Leaderboard { slug displayName }
                so5Rankings { ranking score }
              }`
      : ""; // Without a login Sorare returns no open lineups (98 cards of 7 active managers, 2026-12-23).

    const buildCardsQuery = (
      raritiesLiteral: string,
      includeProExtra: boolean,
      includeSetMeta: boolean,
      includeMetaRoot: boolean,
    ) => `
      query GalleryAndFixtures($slug: String!, $first: Int!, $after: String) {
        user(slug: $slug) {${includeMetaRoot ? "\n          cardCounts(sport: NBA) { limited rare superRare unique common }" : ""}
          cards(
            sport: NBA
            rarities: [${raritiesLiteral}]
            first: $first
            after: $after
          ) {
            pageInfo { hasNextPage endCursor }
            nodes {
              slug
              rarityTyped
              seasonYear
              inSeasonEligible${
                includeProExtra
                  ? `
              grade
              xp
              xpNeededForCurrentGrade
              xpNeededForNextGrade`
                  : ""
              }
              power
              pictureUrl(derivative: "tinified")${
                includeProExtra
                  ? `
              ownershipHistory { transferType }`
                  : ""
              }
              ... on NBACard {
                cardEditionName${includeSetMeta ? "\n                cardSet { slug name }\n                skinEdition { skin skinName variant variantName bonus }" : ""}
              }
              anyTeam { name slug }
              anyPlayer {
                slug
                displayName
                age
                anyPositions
                l10: averageScore(type: LAST_TEN_PLAYED_SO5_AVERAGE_SCORE)
                l5: averageScore(type: LAST_FIVE_AVERAGE_ALL_AROUND_SCORE)
                nextClassicFixtureProjectedScore
                nextDailyFixtureProjectedScore
                ... on NBAPlayer { gameplayTier }
              }${
                includeProExtra
                  ? `
              sealed
              sealedAt
              sealableFor
              unsealableAt${proExtraFields}`
                  : ""
              }
            }
          }
        }${
          includeMetaRoot
            ? `
        config { gameplayTierRatings(sport: NBA) { gameplayTier stars } }
        so5 {
          featuredSo5Fixtures(sport: NBA, first: 4) {
            slug
            displayName
            cutOffDate
            endDate
            aasmState
          }
        }`
            : ""
        }
      }
    `;

    type RawCardNode = Parameters<SorareClient["mapRawGalleryCardNode"]>[0];

    interface Resp {
      user: {
        cardCounts?: Record<"limited" | "rare" | "superRare" | "unique" | "common", number> | null;
        cards: {
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
          nodes: RawCardNode[];
        };
      } | null;
      config?: { gameplayTierRatings?: Array<{ gameplayTier: string; stars: number }> } | null;
      so5?: {
        featuredSo5Fixtures: So5FixtureSummary[];
      };
    }

    // No-key limit is complexity 500; a Pro card costs 39 and the first page adds 56
    // (checked live 2026-12-23: 12 cards = 524, refused).
    const pageSize = useFast ? 50 : 11;
    let tierStars = buildTierStarMap(null);
    const cards: GalleryCard[] = [];
    const commonCards: GalleryCard[] = [];
    let fixtures: So5FixtureSummary[] = options?.cachedFixtures ?? [];
    const lineupsById = new Map<string, CurrentLineupEntry>();
    let fetchedMetaRoot = false;

    const commonPageSize = useFast ? 50 : 12;
    // A signed-in load takes every card (a manager can own 1,000+ Set cards). Without a login only
    // about 12 requests a minute are allowed, so it stops after a few minutes and says so.
    const maxProPages = useFast ? 60 : 10;
    const maxCommonPages = useFast ? 120 : 30;
    const partialOf: { pro?: number; common?: number } = {};
    let counts = options?.expectedCounts ?? null;
    let pagesDone = 0;
    /** One step per page, plus reward lines and NBA schedule at the end. Total 0 = not known yet. */
    const report = (message: string, pagesLeftAtLeast = 0): void => {
      const pages = (on: boolean, count: number, size: number, max: number) =>
        on ? Math.min(max, Math.max(1, Math.ceil(count / size))) : 0;
      const planned = counts
        ? pages(fetchPro, counts.pro, pageSize, maxProPages) +
          pages(fetchCommon, counts.common, commonPageSize, maxCommonPages)
        : 0;
      options?.onProgress?.({
        completed: pagesDone,
        total: counts ? Math.max(planned, pagesDone + pagesLeftAtLeast) + 2 : 0,
        message,
      });
    };
    const readCounts = (user: Resp["user"]): void => {
      const c = user?.cardCounts;
      if (c) counts = { pro: c.limited + c.rare + c.superRare + c.unique, common: c.common };
    };
    const ofTotal = (count: number | undefined) => (count ? ` of ${count.toLocaleString("en-US")}` : "");
    report("Loading your cards...");

    const mapNode = (n: RawCardNode): GalleryCard =>
      this.mapRawGalleryCardNode(n, tierStars, lineupsById);

    // 1) Pro Cards (Limited / Rare / Super Rare / Unique)
    if (fetchPro) {
      let after: string | null = null;
      let pages = 0;
      const proFirstPageQuery = buildCardsQuery(
        "limited, rare, super_rare, unique",
        true,
        useFast,
        true,
      );
      const proNextPageQuery = buildCardsQuery(
        "limited, rare, super_rare, unique",
        true,
        useFast,
        false,
      );
      while (pages < maxProPages) {
        pages += 1;
        const needMeta = !fetchedMetaRoot;
        const data: Resp = await this.postGraphQL<Resp>(
          needMeta ? proFirstPageQuery : proNextPageQuery,
          { slug: username, first: pageSize, after },
          `gallery:${username}:${pageSize}:${after ?? "first"}`,
          signal,
        );
        if (!data.user) {
          throw new Error(`Sorare user "${username}" not found.`);
        }
        if (needMeta) {
          readCounts(data.user);
          fetchedMetaRoot = true;
          if (data.so5?.featuredSo5Fixtures) {
            fixtures = data.so5.featuredSo5Fixtures;
          }
          if (data.config?.gameplayTierRatings) {
            tierStars = buildTierStarMap(data.config.gameplayTierRatings);
          }
        }
        for (const n of data.user.cards?.nodes ?? []) {
          cards.push(mapNode(n));
        }
        const hasMore = Boolean(
          data.user.cards?.pageInfo?.hasNextPage && data.user.cards.pageInfo.endCursor,
        );
        pagesDone += 1;
        const moreAllowed = hasMore && pages < maxProPages;
        if (hasMore && !moreAllowed) partialOf.pro = Math.max(counts?.pro ?? 0, cards.length + 1);
        report(`Loaded ${cards.length}${ofTotal(counts?.pro)} Pro cards`, (moreAllowed ? 1 : 0) + (fetchCommon ? 1 : 0));
        if (!hasMore) break;
        after = data.user.cards.pageInfo.endCursor;
      }
    }

    // 2) Set / Common Cards (omits Pro-only XP/ownership/sealing/lineup fields to stay ~45% lighter)
    if (fetchCommon) {
      const commonFirstQuery = buildCardsQuery("common", false, true, true);
      const commonNextQuery = buildCardsQuery("common", false, true, false);
      let commonAfter: string | null = null;
      let commonPages = 0;
      while (commonPages < maxCommonPages) {
        commonPages += 1;
        const needMeta = !fetchedMetaRoot;
        const data: Resp = await this.postGraphQL<Resp>(
          needMeta ? commonFirstQuery : commonNextQuery,
          { slug: username, first: commonPageSize, after: commonAfter },
          `gallery_common_v3:${username}:${commonPageSize}:${commonAfter ?? "first"}`,
          signal,
        );
        if (needMeta) {
          if (!data.user) {
            throw new Error(`Sorare user "${username}" not found.`);
          }
          readCounts(data.user);
          fetchedMetaRoot = true;
          if (data.so5?.featuredSo5Fixtures) {
            fixtures = data.so5.featuredSo5Fixtures;
          }
          if (data.config?.gameplayTierRatings) {
            tierStars = buildTierStarMap(data.config.gameplayTierRatings);
          }
        }
        for (const n of data.user?.cards?.nodes ?? []) {
          commonCards.push(mapNode(n));
        }
        const hasMore = Boolean(
          data.user?.cards?.pageInfo?.hasNextPage && data.user.cards.pageInfo.endCursor,
        );
        pagesDone += 1;
        const moreAllowed = hasMore && commonPages < maxCommonPages;
        if (hasMore && !moreAllowed) partialOf.common = Math.max(counts?.common ?? 0, commonCards.length + 1);
        report(`Loaded ${commonCards.length}${ofTotal(counts?.common)} Set cards`, moreAllowed ? 1 : 0);
        if (!hasMore) break;
        commonAfter = data.user?.cards?.pageInfo?.endCursor ?? null;
      }
    }

    const closedFixture = fixtures.find((f) => f.aasmState === "closed") ?? null;
    let leaderboardBenchmarks: LeaderboardBenchmark[] = [];
    if (
      closedFixture &&
      options?.cachedClosedFixtureSlug &&
      closedFixture.slug === options.cachedClosedFixtureSlug &&
      Array.isArray(options.cachedBenchmarks) &&
      options.cachedBenchmarks.length > 0
    ) {
      leaderboardBenchmarks = options.cachedBenchmarks;
    } else if (closedFixture) {
      try {
        leaderboardBenchmarks = await this.fetchClosedLeaderboardBenchmarks(
          closedFixture.slug,
          closedFixture.displayName,
          "limited",
          signal,
        );
      } catch {
        // Non-fatal: lineup builder falls back cleanly to static targets
      }
    }

    return {
      cards,
      commonCards,
      fixtures,
      currentLineups: Array.from(lineupsById.values()),
      leaderboardBenchmarks,
      partialOf,
    };
  }

  /** Recent NBA Game Weeks, newest first (opened, started, closed). */
  async fetchRecentFixtures(first: number, signal?: AbortSignal): Promise<So5FixtureSummary[]> {
    const data = await this.postGraphQL<{ so5: { featuredSo5Fixtures: So5FixtureSummary[] | null } }>(
      `query RecentFixtures($first: Int!) {
        so5 { featuredSo5Fixtures(sport: NBA, first: $first) { slug displayName cutOffDate endDate aasmState } }
      }`,
      { first },
      `recent_fixtures_v1:${first}`,
      signal,
    );
    return data.so5?.featuredSo5Fixtures ?? [];
  }

  /** Number of NBA games in a Game Week. */
  async fetchFixtureGameCount(fixtureSlug: string, signal?: AbortSignal): Promise<number | null> {
    const data = await this.postGraphQL<{ so5: { so5Fixture: { anyGames: Array<{ date: string }> | null } | null } }>(
      `query FixtureGames($slug: String!) { so5 { so5Fixture(slug: $slug) { anyGames { date } } } }`,
      { slug: fixtureSlug },
      `fixture_games_v1:${fixtureSlug}`,
      signal,
    );
    const n = data.so5?.so5Fixture?.anyGames?.length ?? 0;
    return n > 0 ? n : null;
  }

  /**
   * Competition rules exactly as Sorare publishes them for a Game Week (public, no key needed):
   * star caps, entry limits, team limits, In-Season minimums, age rooms, Arena entry cost, fees.
   */
  async fetchGameRules(
    fixtureSlug: string,
    signal?: AbortSignal,
  ): Promise<{ rules: GameRules; games: number | null } | null> {
    interface Resp {
      so5: { so5Fixture: { anyGames: Array<{ date: string }> | null; so5Leaderboards: RawRuleBoard[] } | null };
      config: {
        marketFeeRateBasisPoints: number | null;
        sealingConfig: { unsealPeriodDays: number | null; unsealsPerPeriod: number | null } | null;
      } | null;
    }
    const data = await this.postGraphQL<Resp>(
      `query LiveGameRules($slug: String!) {
        so5 {
          so5Fixture(slug: $slug) {
            anyGames { date }
            so5Leaderboards {
              slug displayName teamsCap rarityType isArena seasonality
              displayedTypedRules {
                __typename
                ... on So5AverageScoresRule { averageType max }
                ... on So5SameActiveClubRule { boundaries { max } }
                ... on So5SeasonBonusRule { boundaries { min } }
                ... on So5AgeRule { age { min max } }
                ... on So5ScarcityRule { rarities }
                ... on So5EntryItemRule { entryItem { ... on So5CardShardsEntryItem { quantity } } }
              }
            }
          }
        }
        config { marketFeeRateBasisPoints sealingConfig(sport: NBA) { unsealPeriodDays unsealsPerPeriod } }
      }`,
      { slug: fixtureSlug },
      `game_rules_v1:${fixtureSlug}`,
      signal,
    );
    const rawBoards = data.so5?.so5Fixture?.so5Leaderboards ?? [];
    const boards = new Map<string, CompetitionRule>();
    for (const raw of rawBoards) {
      const rule = parseRuleBoard(raw);
      if (rule && !boards.has(rule.kind)) boards.set(rule.kind, rule);
    }
    if (boards.size === 0) return null;
    const positive = (n: number | null | undefined, fallback: number) =>
      typeof n === "number" && Number.isFinite(n) && n > 0 ? n : fallback;
    const cfg = data.config;
    const games = data.so5?.so5Fixture?.anyGames?.length ?? 0;
    return {
      games: games > 0 ? games : null,
      rules: {
        source: "live",
        fixtureSlug,
        checkedAt: Date.now(),
        boards: Array.from(boards.values()),
        marketFeeBps: positive(cfg?.marketFeeRateBasisPoints, BUILTIN_GAME_RULES.marketFeeBps),
        unsealPeriodDays: positive(cfg?.sealingConfig?.unsealPeriodDays, BUILTIN_GAME_RULES.unsealPeriodDays),
        unsealsPerPeriod: positive(cfg?.sealingConfig?.unsealsPerPeriod, BUILTIN_GAME_RULES.unsealsPerPeriod),
      },
    };
  }

  /**
   * Fetches real closed-Gameweek field counts, paid places, and exact cutoff scores
   * across In-Season, Classic, and Arena rooms so win odds & entry recommendations
   * reflect live Sorare NBA competition difficulty rather than static estimates.
   */
  /**
   * Active players of the given NBA teams (`team(slug).activePlayers`, public) as Common-card
   * stand-ins for the Daily Picker: any player in today's games can be picked, owned or not.
   * Needs an API key for more than one team (no-key complexity limit 500).
   */
  /**
   * Set shop packs (public `market`): today's Live Today packs from `setSections`, plus the set's
   * standard Gold / Silver / Bronze packs (slug pattern `<set>-nba-<quality>-pack`, set taken from
   * the active Set, else from a pack slug). Slot odds (`slotGameplayTierOdds`) need an API key (complexity ~1000 per slot).
   */
  async fetchSetPacks(
    discovered: Array<{ slug: string; firstSeen: number }> = [],
    signal?: AbortSignal,
  ): Promise<SetPackInfo[]> {
    interface Sections {
      cardSets?: { nodes?: Array<{ slug: string }> | null } | null;
      market?: { setSections?: Array<{ __typename?: string; cardPacks?: Array<{ slug: string }> | null }> | null } | null;
    }
    const sections = await this.postGraphQL<Sections>(
      `query SetShopSections { cardSets(active: true, first: 2, sport: NBA) { nodes { slug } } market { setSections(sport: NBA) { __typename ... on MarketLiveOps { cardPacks { slug } } } } }`,
      {},
      "set_shop_sections_v2",
      signal,
    );
    const liveSlugs = (sections.market?.setSections ?? [])
      .flatMap((s) => s.cardPacks ?? [])
      .map((p) => p.slug)
      .filter((slug) => /^[a-z0-9-]+$/.test(slug));
    // Two active Sets (the days of a change) do not say which one the shop sells.
    const activeSets = (sections.cardSets?.nodes ?? []).map((s) => s.slug).filter((s) => /^[a-z0-9-]+$/.test(s));
    const setPrefix =
      (activeSets.length === 1 ? activeSets[0] : undefined) ??
      [...liveSlugs, ...discovered.map((d) => d.slug)].find((s) => s.includes("-nba-"))?.split("-nba-")[0];
    const standard = setPrefix ? ["gold", "silver", "bronze"].map((q) => `${setPrefix}-nba-${q}-pack`) : [];
    // Special offers (e.g. "Emirates Cup Platinum") are only listed for logged-in users: the
    // extension finds them on the user's Shop page, then reads price and odds publicly by slug.
    const special = discovered.map((d) => d.slug).filter((slug) => /^[a-z0-9-]+$/.test(slug));
    let slugs = Array.from(new Set([...special, ...liveSlugs, ...standard])).slice(0, 10);
    if (slugs.length === 0) return [];
    const withOdds = this.hasElevatedAuth();
    type Odds = Array<{ gameplayTier: string; probabilityBasisPoint: number }> | null;
    interface RawPack {
      slug: string;
      title: string | null;
      price: number | null;
      currency: string | null;
      category: string | null;
      endDate: string | null;
      cardsCount: number | null;
      s0?: Odds;
      s1?: Odds;
      s2?: Odds;
      s3?: Odds;
      s4?: Odds;
    }
    const fetchPlain = () =>
      this.postGraphQL<{ market?: Record<string, RawPack | null> | null }>(
        `query SetShopPacks { market { ${slugs
          .map((slug, i) => `p${i}: cardPack(slug: "${slug}") { slug title price currency category endDate cardsCount }`)
          .join(" ")} } }`,
        {},
        `set_shop_packs_v2:${slugs.join(",")}`,
        signal,
      );
    // One unknown name makes Sorare refuse the whole query: leave that name out and ask again.
    let plain: Awaited<ReturnType<typeof fetchPlain>> | null = null;
    for (let attempt = 0; plain === null; attempt += 1) {
      try {
        plain = await fetchPlain();
      } catch (err) {
        const unknown = /PackConfig\(slug=([a-z0-9-]+)\) not found/.exec(err instanceof Error ? err.message : "")?.[1];
        if (!unknown || !slugs.includes(unknown) || attempt >= MAX_UNKNOWN_PACKS) throw err;
        slugs = slugs.filter((s) => s !== unknown);
        if (slugs.length === 0) return [];
      }
    }
    // Only packs you can buy: Squad / mission reward packs (price 0) are rewards, not shop offers.
    const rawPacks = Object.values(plain.market ?? {}).filter(
      (p): p is RawPack => p !== null && Number(p.price ?? 0) > 0 && Boolean(p.currency),
    );
    if (withOdds && rawPacks.length > 0) {
      // One query per pack (~1000 complexity per slot): a single combined query for 8+ packs went
      // over Sorare's limit and lost the odds of every pack. Each pack is cached on its own.
      for (const p of rawPacks) {
        const n = Math.min(5, Math.max(1, Number(p.cardsCount ?? 4) || 4));
        const slots = Array.from({ length: n }, (_, s) => `s${s}: slotGameplayTierOdds(slotIndex: ${s}) { gameplayTier probabilityBasisPoint }`);
        try {
          const odds = await this.postGraphQL<{ market?: { cardPack?: RawPack | null } | null }>(
            `query SetShopPackOdds { market { cardPack(slug: "${p.slug}") { slug ${slots.join(" ")} } } }`,
            {},
            `set_shop_odds_v2:${p.slug}`,
            signal,
          );
          const o = odds.market?.cardPack;
          if (o) Object.assign(p, { s0: o.s0, s1: o.s1, s2: o.s2, s3: o.s3, s4: o.s4 });
        } catch {
          // Odds are optional: price and timing still show for this pack.
        }
      }
    }
    const packs: SetPackInfo[] = [];
    for (const raw of rawPacks) {
      const slots = [raw.s0, raw.s1, raw.s2, raw.s3, raw.s4]
        .filter((s): s is NonNullable<Odds> => Array.isArray(s) && s.length > 0)
        .map((s) => s.map((o) => ({ tier: o.gameplayTier, basisPoints: Number(o.probabilityBasisPoint) || 0 })));
      packs.push({
        slug: raw.slug,
        title: raw.title ?? raw.slug,
        price: Number(raw.price ?? 0) || 0,
        currency: raw.currency ?? "",
        category: raw.category ?? null,
        endDate: raw.endDate ?? null,
        cardsCount: Number(raw.cardsCount ?? slots.length) || slots.length,
        slots,
        special: special.includes(raw.slug),
        firstSeen: discovered.find((d) => d.slug === raw.slug)?.firstSeen ?? null,
      });
    }
    // Special packs first, then the order Sorare lists them.
    return packs.sort((a, b) => Number(Boolean(b.special)) - Number(Boolean(a.special)));
  }

  async fetchTeamRosterCards(
    teamSlugs: string[],
    signal?: AbortSignal,
  ): Promise<{ cards: GalleryCard[]; teamsLoaded: number; teamsRequested: number; error?: string }> {
    const slugs = Array.from(new Set(teamSlugs.filter((t) => /^[a-z0-9-]+$/.test(t)))).slice(0, 30);
    // Sorare rejects the same root field twice in one query ("Duplicated root field: team"), even
    // with aliases, so each team is its own request (cached 10 min, paced by the queue).
    const perRequest = 1;
    const cards: GalleryCard[] = [];
    let teamsLoaded = 0;
    let error: string | undefined;
    for (let i = 0; i < slugs.length; i += perRequest) {
      try {
        const batch = await this.fetchTeamRosterBatch(slugs.slice(i, i + perRequest), signal);
        cards.push(...batch.cards);
        teamsLoaded += batch.teams;
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
        if (err instanceof RateLimitedError) break;
      }
    }
    return { cards, teamsLoaded, teamsRequested: slugs.length, error };
  }

  /** Last 15 team games of every player of one team: score (null = did not play) and tip-off time. */
  async fetchTeamRecentGames(teamSlug: string): Promise<RawPlayerGames[]> {
    if (!/^[a-z0-9-]+$/.test(teamSlug)) return [];
    // Scores and dates in one request, so a new game can never shift only one of the two lists.
    const data = await this.postGraphQL<{
      team: {
        activePlayers?: {
          nodes?: Array<{
            slug: string;
            displayName: string;
            rawPlayerGameScores?: (number | null)[] | null;
            playerGameScores?: Array<{ anyGame: { date: string } } | null> | null;
          }>;
        } | null;
      } | null;
    }>(
      `query TeamRecentGames { team(slug: "${teamSlug}") { activePlayers(first: 18) { nodes {
        slug displayName rawPlayerGameScores(last: 15) playerGameScores(last: 15) { anyGame { date } }
      } } } }`,
      {},
      `team_recent_games_v1:${teamSlug}`,
    );
    return (data.team?.activePlayers?.nodes ?? []).map((p) => ({
      playerSlug: p.slug,
      playerName: p.displayName,
      scores: p.rawPlayerGameScores ?? [],
      dates: (p.playerGameScores ?? []).map((g) => g?.anyGame.date ?? ""),
    }));
  }

  private async fetchTeamRosterBatch(slugs: string[], signal?: AbortSignal): Promise<{ cards: GalleryCard[]; teams: number }> {
    const blocks = slugs.map(
      (slug, i) => `
        t${i}: team(slug: "${slug}") {
          slug
          name
          activePlayers(first: 18) {
            nodes {
              slug
              displayName
              anyPositions
              l10: averageScore(type: LAST_TEN_PLAYED_SO5_AVERAGE_SCORE)
              l5: averageScore(type: LAST_FIVE_AVERAGE_ALL_AROUND_SCORE)
              daily: nextDailyFixtureProjectedScore
              classic: nextClassicFixtureProjectedScore
            }
          }
        }`,
    );
    interface RosterTeam {
      slug: string;
      name: string;
      activePlayers?: {
        nodes?: Array<{
          slug: string;
          displayName: string;
          anyPositions?: string[] | null;
          l10?: number | null;
          l5?: number | null;
          daily?: number | null;
          classic?: number | null;
        }>;
      } | null;
    }
    const data = await this.postGraphQL<Record<string, RosterTeam | null>>(
      `query DailyPickerRosters { ${blocks.join("\n")} }`,
      {},
      `daily_rosters_v5:${slugs.slice().sort().join(",")}`,
      signal,
    );
    const round1 = (v: number | null | undefined): number | null =>
      typeof v === "number" && Number.isFinite(v) ? Math.round(v * 10) / 10 : null;
    const cards: GalleryCard[] = [];
    let teams = 0;
    for (const team of Object.values(data ?? {})) {
      if (!team) continue;
      teams += 1;
      for (const p of team.activePlayers?.nodes ?? []) {
        const positions = (p.anyPositions ?? []).filter(
          (pos): pos is NbaPosition =>
            pos === "basketball_guard" || pos === "basketball_forward" || pos === "basketball_center",
        );
        const l10 = round1(p.l10);
        const rating = resolveStarRating(null, l10);
        cards.push({
          slug: `roster:${p.slug}`,
          rarity: "common",
          seasonYear: new Date().getUTCFullYear(),
          inSeasonEligible: false,
          grade: 0,
          powerMultiplier: 1,
          teamName: team.name,
          teamSlug: team.slug,
          playerSlug: p.slug,
          playerName: p.displayName,
          positions,
          l10,
          ...readL5(round1(p.l5), l10),
          // A 0 can belong to another Game Week, so only a real projection counts.
          sorareClassicProjected: (p.classic ?? 0) > 0 ? round1(p.classic) : null,
          sorareDailyProjected: round1(p.daily),
          starCost: rating.stars,
          starSource: rating.source,
          gameplayTier: null,
        });
      }
    }
    return { cards, teams };
  }

  async fetchClosedLeaderboardBenchmarks(
    fixtureSlug: string,
    fixtureName: string,
    rarity: CardRarity = "limited",
    signal?: AbortSignal,
  ): Promise<LeaderboardBenchmark[]> {
    const listQuery = `
      query ClosedFixtureBoards($slug: String!) {
        so5 {
          so5Fixture(slug: $slug) {
            slug
            so5Leaderboards {
              slug
              displayName
              rarityType
              so5LineupsCount
              rewardsConfig {
                ranking {
                  ranks
                  rewardConfigs {
                    __typename
                    ... on MonetaryRewardConfig { amount { usdCents eurCents } }
                    ... on CardShardRewardConfig { quantity }
                    ... on InGameCurrencyRewardConfig { currency amount }
                  }
                }
              }
            }
          }
        }
      }
    `;

    interface RawLb {
      slug: string;
      displayName: string;
      rarityType: string | null;
      so5LineupsCount: number | null;
      rewardsConfig?: {
        ranking?: RawRankReward[];
      } | null;
    }

    interface ListResp {
      so5: {
        so5Fixture: {
          slug: string;
          so5Leaderboards: RawLb[];
        } | null;
      };
    }

    let listResp: ListResp;
    try {
      // Without a key this query is always refused (depth 8), so go straight to the basic one.
      if (!this.hasElevatedAuth()) throw new Error("needs a key");
      listResp = await this.postGraphQL<ListResp>(
        listQuery,
        { slug: fixtureSlug },
        `benchmarks_list_v2:${fixtureSlug}:${rarity}`,
        signal,
      );
    } catch {
      // Typed reward tiers need depth 8 (API key limit 13, no-key limit 7): fall back to rank counts.
      listResp = await this.postGraphQL<ListResp>(
        listQuery.replace(/rewardConfigs \{[\s\S]*?\n {18}\}/, ""),
        { slug: fixtureSlug },
        `benchmarks_list_v2_basic:${fixtureSlug}:${rarity}`,
        signal,
      );
    }

    const allBoards = listResp.so5?.so5Fixture?.so5Leaderboards ?? [];
    const suffixRarity = rarity.toLowerCase();

    interface TargetAgg {
      key: string;
      format: LineupFormat;
      seasonScope: "in_season" | "classic" | "arena";
      ageScope: LineupAgeFilter;
      displayName: string;
      sampleSlug: string;
      sampleTotal: number;
      samplePaid: number;
      totalEntries: number;
      paidPlaces: number;
      isPod: boolean;
      cashPlaces: number;
      topCashLabel: string | null;
      rewardTiers: LeaderboardRewardTier[];
    }

    const aggMap = new Map<string, TargetAgg>();

    const recordAgg = (
      key: string,
      lb: RawLb,
      format: LineupFormat,
      seasonScope: "in_season" | "classic" | "arena",
      ageScope: LineupAgeFilter,
      isPod: boolean,
    ) => {
      const entries = Math.max(0, Number(lb.so5LineupsCount ?? 0) || 0);
      if (entries <= 0) return;
      const tierInfo = summarizeRewardTiers(lb.rewardsConfig?.ranking);
      const paid = tierInfo.paidPlaces;
      const existing = aggMap.get(key);
      if (existing) {
        existing.totalEntries += entries;
        existing.paidPlaces += paid;
        if (entries > existing.sampleTotal) {
          existing.sampleSlug = lb.slug;
          existing.sampleTotal = entries;
          existing.samplePaid = paid;
          existing.cashPlaces = tierInfo.cashPlaces;
          existing.topCashLabel = tierInfo.topCashLabel;
          existing.rewardTiers = tierInfo.tiers;
        }
      } else {
        aggMap.set(key, {
          key,
          format,
          seasonScope,
          ageScope,
          displayName: lb.displayName,
          sampleSlug: lb.slug,
          sampleTotal: entries,
          samplePaid: paid,
          totalEntries: entries,
          paidPlaces: paid,
          isPod,
          cashPlaces: tierInfo.cashPlaces,
          topCashLabel: tierInfo.topCashLabel,
          rewardTiers: tierInfo.tiers,
        });
      }
    };

    for (const lb of allBoards) {
      if ((lb.rarityType ?? "").toLowerCase() !== suffixRarity) continue;
      // Same classifier as the live rules, so a renamed or new board is recognised in one place.
      const rule = parseRuleBoard(lb);
      if (!rule?.format) continue;
      const known = findCompetitionRuleByKind(rule.kind);
      recordAgg(
        boardKindFromSlug(lb.slug).replace(/[^a-z0-9]+/g, "_"),
        lb,
        rule.format,
        rule.scope,
        known?.ageScope ?? rule.ageScope,
        rule.scope === "arena",
      );
    }

    const targets = Array.from(aggMap.values()).filter((t) => t.sampleTotal >= 5);
    if (targets.length === 0) return [];

    const encodeRankCursor = (rankOneBased: number): string => {
      const offset = Math.max(0, Math.min(rankOneBased - 1, 50_000));
      return btoa(
        JSON.stringify([offset, "00000000-0000-0000-0000-000000000000"]),
      );
    };

    const varDecls: string[] = [];
    const variables: Record<string, string> = {};
    const blocks: string[] = [];

    targets.forEach((t, idx) => {
      const n = t.sampleTotal;
      const paidRank =
        t.samplePaid > 0
          ? Math.min(n, t.samplePaid)
          : Math.max(1, Math.round(n * 0.2));
      const top20Rank = Math.max(1, Math.min(n, Math.round(n * 0.2)));
      const top5Rank = Math.max(1, Math.min(n, Math.round(n * 0.05)));
      const podiumRank = Math.max(1, Math.min(n, Math.min(3, Math.round(n * 0.02))));

      const cashRank = t.cashPlaces > 0 ? Math.min(n, t.cashPlaces) : 0;
      const vCash = `c_${idx}`;
      if (cashRank > 0) {
        varDecls.push(`$${vCash}: String`);
        variables[vCash] = encodeRankCursor(cashRank);
      }
      const vPaid = `p_${idx}`;
      const vTop20 = `t20_${idx}`;
      const vTop5 = `t5_${idx}`;
      const vPod = `pod_${idx}`;
      varDecls.push(`$${vPaid}: String`, `$${vTop20}: String`, `$${vTop5}: String`, `$${vPod}: String`);
      variables[vPaid] = encodeRankCursor(paidRank);
      variables[vTop20] = encodeRankCursor(top20Rank);
      variables[vTop5] = encodeRankCursor(top5Rank);
      variables[vPod] = encodeRankCursor(podiumRank);

      blocks.push(`
        ${t.key}: so5Leaderboard(slug: "${t.sampleSlug}") {
          top1: so5Rankings(first: 1) { nodes { score } }
          podium: so5Rankings(first: 1, after: $${vPod}) { nodes { score } }
          top5: so5Rankings(first: 1, after: $${vTop5}) { nodes { score } }
          top20: so5Rankings(first: 1, after: $${vTop20}) { nodes { score } }
          paidCut: so5Rankings(first: 1, after: $${vPaid}) { nodes { score } }
          ${cashRank > 0 ? `cashCut: so5Rankings(first: 1, after: $${vCash}) { nodes { score } }` : ""}
        }
      `);
    });

    const cutoffQuery = `
      query ClosedCutoffs(${varDecls.join(", ")}) {
        so5 {
          ${blocks.join("\n")}
        }
      }
    `;

    interface ScoreConn {
      nodes?: Array<{ score?: number | null }>;
    }
    interface CutoffBoardResp {
      top1?: ScoreConn;
      podium?: ScoreConn;
      top5?: ScoreConn;
      top20?: ScoreConn;
      paidCut?: ScoreConn;
      cashCut?: ScoreConn;
    }
    interface CutoffResp {
      so5: Record<string, CutoffBoardResp | null>;
    }

    const cutoffsResp = await this.postGraphQL<CutoffResp>(
      cutoffQuery,
      variables,
      `benchmarks_cutoffs_v2:${fixtureSlug}:${rarity}`,
      signal,
    );

    const readScore = (conn?: ScoreConn): number | null => {
      const val = conn?.nodes?.[0]?.score;
      return typeof val === "number" && Number.isFinite(val)
        ? Math.round(val * 10) / 10
        : null;
    };

    return targets.map((t) => {
      const b = cutoffsResp.so5?.[t.key];
      const winRate =
        t.totalEntries > 0
          ? Math.min(100, Math.round((t.paidPlaces / t.totalEntries) * 1000) / 10)
          : 0;
      return {
        fixtureSlug,
        fixtureName,
        leaderboardSlug: t.sampleSlug,
        displayName: t.displayName,
        format: t.format,
        seasonScope: t.seasonScope,
        ageScope: t.ageScope,
        rarity,
        totalEntries: t.totalEntries,
        paidPlaces: t.paidPlaces,
        rewardWinRatePct: winRate,
        paidCutoffScore: readScore(b?.paidCut),
        top20Score: readScore(b?.top20),
        top5Score: readScore(b?.top5),
        podiumScore: readScore(b?.podium),
        top1Score: readScore(b?.top1),
        podSize: t.isPod ? t.sampleTotal : undefined,
        cashPlaces: t.cashPlaces,
        cashCutoffScore: t.cashPlaces > 0 ? readScore(b?.cashCut) : null,
        topCashLabel: t.topCashLabel,
        rewardTiers: t.rewardTiers,
      };
    });
  }

  /**
   * Fetches lightweight 1st-owner / team / age summaries of the user's NBA cards
   * for live NBA League Collect Quest progress calculation (`ownershipHistory.length === 1`).
   */
  async fetchUserQuestCards(
    username: string,
    rarity: Rarity,
    signal?: AbortSignal,
  ): Promise<QuestCardSummary[]> {
    const query = `
      query UserQuestCards($slug: String!, $rarity: Rarity!, $first: Int!, $after: String) {
        user(slug: $slug) {
          cards(sport: NBA, rarities: [$rarity], first: $first, after: $after) {
            pageInfo { hasNextPage endCursor }
            nodes {
              slug
              seasonYear
              ... on NBACard { cardEditionName }
              anyTeam { slug }
              anyPlayer { slug displayName age }
              ownershipHistory { transferType }
            }
          }
        }
      }
    `;
    interface QuestResp {
      user: {
        cards: {
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
          nodes: Array<{
            slug: string;
            seasonYear: number;
            cardEditionName?: string | null;
            anyTeam: { slug: string } | null;
            anyPlayer: { slug: string; displayName: string; age?: number | null };
            ownershipHistory?: Array<{ transferType: string }>;
          }>;
        };
      } | null;
    }

    const pageSize = this.hasElevatedAuth() ? 50 : 18;
    const maxPages = this.hasElevatedAuth() ? 6 : 5;
    const out: QuestCardSummary[] = [];
    let after: string | null = null;
    let pages = 0;

    while (pages < maxPages) {
      pages += 1;
      const data: QuestResp = await this.postGraphQL<QuestResp>(
        query,
        { slug: username, rarity, first: pageSize, after },
        `quest_cards_v2:${username}:${rarity}:${pageSize}:${after ?? "first"}`,
        signal,
      );
      const activeSeason = getActiveNbaSeasonYear();
      const nodes = data.user?.cards?.nodes ?? [];
      let sawActiveSeason = false;
      for (const n of nodes) {
        if (n.seasonYear >= activeSeason) sawActiveSeason = true;
        out.push({
          slug: n.slug,
          seasonYear: n.seasonYear,
          teamSlug: n.anyTeam?.slug ?? null,
          playerSlug: n.anyPlayer.slug,
          playerName: n.anyPlayer.displayName,
          age: typeof n.anyPlayer.age === "number" ? n.anyPlayer.age : null,
          isFirstOwner: (n.ownershipHistory?.length ?? 99) === 1,
          cardEditionName: n.cardEditionName ?? null,
        });
      }
      if (
        !sawActiveSeason ||
        !data.user?.cards?.pageInfo?.hasNextPage ||
        !data.user.cards.pageInfo.endCursor
      ) {
        break;
      }
      after = data.user.cards.pageInfo.endCursor;
    }
    return out;
  }

  /**
   * Looks up the cheapest listing for every owned Pro card of one rarity, grouped by team and
   * season. `checkedKeys` holds the cards Sorare gave a full answer for: a checked card without a
   * price has no listing now.
   */
  async priceGalleryCards(
    cards: GalleryCard[],
    rarity: Rarity,
    currency: Currency,
    signal?: AbortSignal,
    onStep?: (done: number, total: number) => void,
  ): Promise<{ prices: Record<string, CardMarketPrice>; checkedKeys: Set<string> }> {
    const seen = new Set<string>();
    const syntheticSlots: MissingSlot[] = [];

    for (const card of cards) {
      if (card.rarity === "common") continue;
      if (card.rarity !== rarity) continue;
      if (!card.teamName) continue;
      const key = `${card.playerSlug}::${card.rarity}::${card.seasonYear}`;
      if (seen.has(key)) continue;
      seen.add(key);

      syntheticSlots.push({
        slotId: key,
        collectionSlug: key,
        collectionName: card.teamName,
        playerSlug: card.playerSlug,
        playerName: card.playerName,
        teamName: card.teamName,
        teamSlug: card.teamSlug,
        rarity,
        seasonYear: card.seasonYear,
        displayedRequirements: null,
        transferMarketFilters: "",
      });
    }

    if (syntheticSlots.length === 0) return { prices: {}, checkedKeys: new Set() };
    const fullPageTeams = new Set<string>();
    const prices = await this.fetchMarketPricesForMissingSlots(
      syntheticSlots,
      currency,
      signal,
      onStep,
      fullPageTeams,
    );
    const checkedKeys = new Set(
      syntheticSlots
        .map((slot) => ({
          key: buildMarketPriceKey(slot.playerSlug, slot.rarity, slot.seasonYear),
          isPageFull: fullPageTeams.has(`${slot.teamName}::${slot.seasonYear}`),
        }))
        // A listing that was found but closed since: a dearer one may exist, so nothing is known.
        .filter(({ key, isPageFull }) =>
          prices[key] ? prices[key].instantBuyCents !== null : !isPageFull,
        )
        .map(({ key }) => key),
    );
    return { prices, checkedKeys };
  }

  /**
   * Scans live Sorare NBA marketplace listings (grouped unique-player Instant Buys + 1ST Primary Offers,
   * or realistic <1h active English Auctions) including L10 + L5 + Projected + Card Artwork.
   * Keeps unauthenticated queries strictly under Sorare's 500 complexity limit.
   */
  async fetchNbaBargains(
    rarity: Rarity,
    mode: BargainMode,
    currency: Currency,
    signal?: AbortSignal,
  ): Promise<BargainListing[]> {
    const groupedDiscoverQuery = `
      query GroupedBargainIds($filters: [SearchFilterInput!], $sorts: [SearchSortInput!], $pageSize: Int!) {
        searchGroupedCards(
          filters: $filters
          onSaleOnly: true
          cheapestWithinGroup: true
          groupBy: [PLAYER_AND_RARITY]
          groupLimit: 1
          sorts: $sorts
          pageSize: $pageSize
        ) {
          groups {
            hits {
              card {
                assetId
              }
            }
          }
        }
      }
    `;

    const hydrateBuyQuery = `
      query HydrateBargainCards($assetIds: [String!]) {
        anyCards(assetIds: $assetIds) {
          slug
          assetId
          rarityTyped
          seasonYear
          inSeasonEligible
          sealableFor
          pictureUrl(derivative: "tinified")
          ... on NBACard { cardEditionName }
          ownershipHistory { transferType }
          anyTeam { name slug }
          anyPlayer {
            slug
            displayName
            age
            anyPositions
            l10: averageScore(type: LAST_TEN_PLAYED_SO5_AVERAGE_SCORE)
            l5: averageScore(type: LAST_FIVE_AVERAGE_ALL_AROUND_SCORE)
            projected: nextClassicFixtureProjectedScore
            ... on NBAPlayer { gameplayTier }
          }
          liveSingleSaleOffer {
            dealStatus
            endDate
            receiverSide { amounts { usdCents eurCents referenceCurrency } }
          }
          livePrimaryOffer {
            price { usdCents eurCents referenceCurrency }
          }
        }
      }
    `;

    const discoverAuctionIdsQuery = `
      query DiscoverAuctionIds($filters: [SearchFilterInput!], $sorts: [SearchSortInput!], $page: Int!, $pageSize: Int!) {
        searchCards(
          filters: $filters
          onSaleOnly: true
          sorts: $sorts
          page: $page
          pageSize: $pageSize
        ) {
          hits {
            card {
              assetId
              latestEnglishAuction { endDate }
            }
          }
        }
      }
    `;

    const hydrateAuctionQuery = `
      query HydrateAuctionCards($assetIds: [String!]) {
        anyCards(assetIds: $assetIds) {
          slug
          assetId
          rarityTyped
          seasonYear
          inSeasonEligible
          pictureUrl(derivative: "tinified")
          ... on NBACard { cardEditionName }
          ownershipHistory { transferType }
          anyTeam { name slug }
          anyPlayer {
            slug
            displayName
            age
            anyPositions
            l10: averageScore(type: LAST_TEN_PLAYED_SO5_AVERAGE_SCORE)
            l5: averageScore(type: LAST_FIVE_AVERAGE_ALL_AROUND_SCORE)
            projected: nextClassicFixtureProjectedScore
            ... on NBAPlayer { gameplayTier }
          }
          latestEnglishAuction {
            dealStatus
            cancelled
            endDate
            currency
            currentPrice
            minNextBid
            bidsCount
            bundledAnyCards { slug }
            bestBid { amounts { usdCents eurCents referenceCurrency } }
          }
        }
      }
    `;

    const baseFilters = [
      { field: "sport", operator: "EQUAL", values: [{ stringValue: "nba" }] },
      { field: "rarity", operator: "EQUAL", values: [{ stringValue: rarity }] },
    ];

    interface RawBargainCard {
      slug: string;
      assetId: string;
      rarityTyped: Rarity;
      seasonYear: number;
      inSeasonEligible: boolean;
      pictureUrl?: string | null;
      cardEditionName?: string | null;
      ownershipHistory?: Array<{ transferType: string }>;
      anyTeam: { name: string; slug: string } | null;
      anyPlayer: {
        slug: string;
        displayName: string;
        age?: number | null;
        anyPositions: string[];
        l10: number | null;
        l5: number | null;
        projected: number | null;
        gameplayTier?: string | null;
      };
      liveSingleSaleOffer?: LiveOfferRaw | null;
      livePrimaryOffer?: { price?: MonetaryAmountsRaw | null } | null;
      latestEnglishAuction?: AuctionRaw | null;
      sealableFor?: number | null;
    }

    interface GroupedIdsResp {
      searchGroupedCards: {
        groups: Array<{
          hits: Array<{ card: { assetId: string } | null }>;
        }>;
      };
    }

    interface HydrateCardsResp {
      anyCards: RawBargainCard[];
    }

    interface AuctionIdsResp {
      searchCards: {
        hits: Array<{
          card: {
            assetId: string;
            latestEnglishAuction?: { endDate?: string | null } | null;
          } | null;
        }>;
      };
    }

    const useFast = this.hasElevatedAuth();
    const hydrateChunkSize = useFast ? 35 : 9; // 9 cards ~ complexity 430 without a key (stays well under 500)
    const auctionChunkSize = useFast ? 35 : 9;
    const activeSeasonStr = String(getActiveNbaSeasonYear());
    const activeSeasonNum = Number(activeSeasonStr);
    const draft26SlugValues = Array.from(NBA_26_DRAFT_TOP_30_SLUGS).map(
      (slug) => ({ stringValue: slug }),
    );
    const now = Date.now();
    const bySlug = new Map<string, BargainListing>();
    const hydratedAssetIds = new Set<string>();

    const recordCard = (
      c: RawBargainCard,
      passKind: "auction" | "primary_instant" | "secondary_instant",
    ): void => {
      if (bySlug.has(c.slug)) return;

      let saleType: "instant_buy" | "auction" = "instant_buy";
      let isPrimaryOffer = false;
      let priceCents: number | null = null;
      let endDate: string | null = null;
      let bidsCount: number | null = null;

      if (passKind === "auction") {
        const auc = c.latestEnglishAuction;
        if (!auc || auc.cancelled) return;
        const aucEnd = auc.endDate ? Date.parse(auc.endDate) : 0;
        if (
          !Number.isFinite(aucEnd) ||
          aucEnd <= now ||
          aucEnd - now > MAX_REALISTIC_AUCTION_REMAINING_MS
        ) {
          return;
        }
        priceCents = parseAuctionPriceCents(auc, currency);
        if (priceCents === null) return;
        saleType = "auction";
        endDate = auc.endDate ?? null;
        bidsCount = auc.bidsCount ?? 0;
      } else if (passKind === "primary_instant") {
        const primaryPrice = c.livePrimaryOffer?.price;
        if (!primaryPrice) return;
        priceCents = convertAmountsToCurrencyCents(primaryPrice, currency);
        if (priceCents === null) return;
        saleType = "instant_buy";
        isPrimaryOffer = true;
      } else {
        const offer = c.liveSingleSaleOffer;
        if (!offer) return;
        if (
          offer.dealStatus &&
          offer.dealStatus !== "opened" &&
          offer.dealStatus !== "UNKNOWN"
        ) {
          return;
        }
        priceCents = convertAmountsToCurrencyCents(
          offer.receiverSide?.amounts,
          currency,
        );
        if (priceCents === null) return;
        saleType = "instant_buy";
        endDate = offer.endDate ?? null;
      }

      const l10 = c.anyPlayer.l10 ?? 0;
      const l5 =
        typeof c.anyPlayer.l5 === "number"
          ? Math.round(c.anyPlayer.l5 * 10) / 10
          : null;
      const projected =
        typeof c.anyPlayer.projected === "number"
          ? Math.round(c.anyPlayer.projected * 10) / 10
          : null;

      const { centsPerL10, valueScore } = scoreBargainListing(
        l10,
        priceCents,
        c.inSeasonEligible,
        l5,
      );
      const positions = (c.anyPlayer.anyPositions ?? []).filter(
        (pos): pos is NbaPosition =>
          pos === "basketball_guard" ||
          pos === "basketball_forward" ||
          pos === "basketball_center",
      );

      const isFirstOwnerEligible =
        (isPrimaryOffer || saleType === "auction") &&
        (c.inSeasonEligible || c.seasonYear >= activeSeasonNum) &&
        (c.ownershipHistory?.length ?? 0) === 0;

      bySlug.set(c.slug, {
        cardSlug: c.slug,
        assetId: c.assetId,
        playerSlug: c.anyPlayer.slug,
        playerName: c.anyPlayer.displayName,
        teamName: c.anyTeam?.name ?? null,
        teamSlug: c.anyTeam?.slug ?? null,
        pictureUrl: c.pictureUrl ?? null,
        cardEditionName: c.cardEditionName ?? null,
        isPrimaryOffer,
        isFirstOwnerEligible,
        questLabels: classifyListingQuestLabels(
          c.anyPlayer.slug,
          c.anyTeam?.slug ?? null,
          c.seasonYear,
          c.inSeasonEligible,
          activeSeasonNum,
        ),
        positions,
        rarity: c.rarityTyped,
        seasonYear: c.seasonYear,
        inSeasonEligible: c.inSeasonEligible,
        l10,
        l5,
        projected,
        ...(() => {
          const rating = resolveStarRating(c.anyPlayer.gameplayTier, l10);
          return { starCost: rating.stars, starSource: rating.source };
        })(),
        saleType,
        priceCents,
        currency,
        endDate,
        bidsCount,
        centsPerL10,
        valueScore,
        marketUrl: `${SORARE_NBA_CARD_URL}/${c.slug}`,
        sealingPoints: typeof c.sealableFor === "number" ? c.sealableFor : null,
        playerAge: typeof c.anyPlayer.age === "number" ? c.anyPlayer.age : null,
      });
    };

    const runGroupedBuys = async (
      passKind: "primary_instant" | "secondary_instant",
      extraFilters: Array<Record<string, unknown>>,
      groupPageSize: number,
      maxHydrate: number,
      tag: string,
      sortField: "price" | "best_value" = "price",
      sortDir: "ASC" | "DESC" = "ASC",
    ): Promise<void> => {
      if (signal?.aborted) return;
      const groupResp = await this.postGraphQL<GroupedIdsResp>(
        groupedDiscoverQuery,
        {
          filters: [...baseFilters, ...extraFilters],
          sorts: [{ field: sortField, direction: sortDir }],
          pageSize: groupPageSize,
        },
        `bargains_grp_v8:${rarity}:${tag}:${sortField}:${sortDir}:${groupPageSize}`,
        signal,
      );

      const ids = Array.from(
        new Set(
          (groupResp.searchGroupedCards?.groups ?? [])
            .map((g) => g.hits?.[0]?.card?.assetId)
            .filter(
              (id): id is string =>
                typeof id === "string" &&
                id.length > 0 &&
                !hydratedAssetIds.has(id),
            ),
        ),
      ).slice(0, maxHydrate);

      for (const id of ids) hydratedAssetIds.add(id);

      for (let i = 0; i < ids.length; i += hydrateChunkSize) {
        if (signal?.aborted) break;
        const chunk = ids.slice(i, i + hydrateChunkSize);
        const hydResp = await this.postGraphQL<HydrateCardsResp>(
          hydrateBuyQuery,
          { assetIds: chunk },
          `bargains_hyd_v7:${rarity}:${tag}:${i}:${chunk.length}`,
          signal,
        );
        for (const c of hydResp.anyCards ?? []) {
          recordCard(c, passKind);
        }
      }
    };

    const runEndingAuctionPass = async (
      extraFilters: Array<Record<string, unknown>>,
      pageSize: number,
      maxHydrate: number,
      tag: string,
    ): Promise<void> => {
      if (signal?.aborted) return;
      const discResp = await this.postGraphQL<AuctionIdsResp>(
        discoverAuctionIdsQuery,
        {
          filters: [...baseFilters, ...extraFilters],
          sorts: [{ field: "sale.end_date", direction: "ASC" }],
          page: 1,
          pageSize,
        },
        `bargains_auc_disc_v7:${rarity}:${tag}:${pageSize}`,
        signal,
      );

      const ids: string[] = [];
      for (const hit of discResp.searchCards?.hits ?? []) {
        const assetId = hit.card?.assetId;
        const endDate = hit.card?.latestEnglishAuction?.endDate;
        if (!assetId || !endDate || hydratedAssetIds.has(assetId)) continue;
        const endMs = Date.parse(endDate);
        if (
          !Number.isFinite(endMs) ||
          endMs <= now ||
          endMs - now > MAX_REALISTIC_AUCTION_REMAINING_MS
        ) {
          continue;
        }
        hydratedAssetIds.add(assetId);
        ids.push(assetId);
        if (ids.length >= maxHydrate) break;
      }

      for (let i = 0; i < ids.length; i += auctionChunkSize) {
        if (signal?.aborted) break;
        const chunk = ids.slice(i, i + auctionChunkSize);
        const hydResp = await this.postGraphQL<HydrateCardsResp>(
          hydrateAuctionQuery,
          { assetIds: chunk },
          `bargains_auc_hyd_v7:${rarity}:${tag}:${i}:${chunk.length}`,
          signal,
        );
        for (const c of hydResp.anyCards ?? []) {
          recordCard(c, "auction");
        }
      }
    };

    if (mode === "primary_instant") {
      await runGroupedBuys(
        "primary_instant",
        [
          {
            field: "sale.type",
            operator: "EQUAL",
            values: [{ stringValue: "PrimaryOffer" }],
          },
          {
            field: "season",
            operator: "EQUAL",
            values: [{ stringValue: activeSeasonStr }],
          },
        ],
        useFast ? 40 : 35,
        useFast ? 40 : 24,
        `prim_${activeSeasonStr}`,
      );

      await runGroupedBuys(
        "primary_instant",
        [
          {
            field: "sale.type",
            operator: "EQUAL",
            values: [{ stringValue: "PrimaryOffer" }],
          },
          {
            field: "season",
            operator: "EQUAL",
            values: [{ stringValue: activeSeasonStr }],
          },
          {
            field: "player.slug",
            operator: "EQUAL",
            values: draft26SlugValues,
          },
        ],
        30,
        30,
        `prim_draft26_${activeSeasonStr}`,
      );
      return Array.from(bySlug.values());
    }

    if (mode === "seal_value") {
      // Cheapest Instant Buy per player, any season: the cheapest cards usually give the most
      // Sealing Points per euro. Sealing Points come live from each card (`sealableFor`).
      await runGroupedBuys(
        "secondary_instant",
        [{ field: "sale.type", operator: "EQUAL", values: [{ stringValue: "SingleSaleOffer" }] }],
        useFast ? 100 : 35,
        useFast ? 100 : 24,
        "seal_cheapest",
      );
      return Array.from(bySlug.values());
    }

    if (mode === "ending_auctions") {
      await runEndingAuctionPass(
        [
          {
            field: "sale.type",
            operator: "EQUAL",
            values: [{ stringValue: "EnglishAuction" }],
          },
          {
            field: "season",
            operator: "EQUAL",
            values: [{ stringValue: activeSeasonStr }],
          },
        ],
        30,
        useFast ? 30 : 20,
        `auc_${activeSeasonStr}`,
      );

      await runEndingAuctionPass(
        [
          {
            field: "sale.type",
            operator: "EQUAL",
            values: [{ stringValue: "EnglishAuction" }],
          },
          {
            field: "season",
            operator: "EQUAL",
            values: [{ stringValue: activeSeasonStr }],
          },
          {
            field: "player.slug",
            operator: "EQUAL",
            values: draft26SlugValues,
          },
        ],
        15,
        15,
        `auc_draft26_${activeSeasonStr}`,
      );

      await runEndingAuctionPass(
        [
          {
            field: "sale.type",
            operator: "EQUAL",
            values: [{ stringValue: "EnglishAuction" }],
          },
        ],
        25,
        useFast ? 20 : 10,
        "auc_all",
      );
      return Array.from(bySlug.values());
    }

    // mode === "instant_value": best-value starters + unique cheap players across all seasons, 2026 In-Season, and 1ST Primary Offers
    await runGroupedBuys(
      "secondary_instant",
      [
        {
          field: "sale.type",
          operator: "EQUAL",
          values: [{ stringValue: "SingleSaleOffer" }],
        },
      ],
      useFast ? 40 : 30,
      useFast ? 36 : 24,
      "sso_best_val_all",
      "best_value",
      "DESC",
    );

    await runGroupedBuys(
      "secondary_instant",
      [
        {
          field: "sale.type",
          operator: "EQUAL",
          values: [{ stringValue: "SingleSaleOffer" }],
        },
      ],
      useFast ? 40 : 25,
      useFast ? 36 : 24,
      "sso_all",
    );

    await runGroupedBuys(
      "secondary_instant",
      [
        {
          field: "sale.type",
          operator: "EQUAL",
          values: [{ stringValue: "SingleSaleOffer" }],
        },
        {
          field: "season",
          operator: "EQUAL",
          values: [{ stringValue: activeSeasonStr }],
        },
      ],
      useFast ? 40 : 30,
      useFast ? 36 : 24,
      `sso_${activeSeasonStr}`,
      "best_value",
      "DESC",
    );

    await runGroupedBuys(
      "primary_instant",
      [
        {
          field: "sale.type",
          operator: "EQUAL",
          values: [{ stringValue: "PrimaryOffer" }],
        },
        {
          field: "season",
          operator: "EQUAL",
          values: [{ stringValue: activeSeasonStr }],
        },
      ],
      25,
      useFast ? 24 : 12,
      `prim_${activeSeasonStr}`,
    );

    return Array.from(bySlug.values());
  }

  /** Fetches the manager's public Sorare account creation timestamp (`User.createdAt`) in ms. */
  async fetchUserCreatedAtMs(username: string, signal?: AbortSignal): Promise<number | null> {
    const clean = username.trim().toLowerCase().replace(/^@/, "");
    if (!clean) return null;
    try {
      const data = await this.postGraphQL<{
        user?: { createdAt?: string | null } | null;
      }>(
        `query UserCreatedAt($slug: String!) { user(slug: $slug) { createdAt } }`,
        { slug: clean },
        `user_created_${clean}`,
        signal,
      );
      const ts = data.user?.createdAt ? Date.parse(data.user.createdAt) : NaN;
      return Number.isFinite(ts) && ts > 0 ? ts : null;
    } catch (err) {
      if (err instanceof RateLimitedError || err instanceof ScanCancelledError) throw err;
      return null;
    }
  }

  /**
   * Fetches how and when the manager got each card (strictly batched under Sorare's 500
   * complexity / 7 depth caps). Cards of a failed batch are left out, so the next sync asks again.
   */
  async fetchCardAcquisitionHistory(
    cards: GalleryCard[],
    currency: Currency,
    signal?: AbortSignal,
    maxCards?: number,
  ): Promise<CardOwnershipRecord[]> {
    const useFast = this.hasElevatedAuth();
    const limit = Math.max(1, maxCards ?? (useFast ? 60 : 30));
    const proCards = [...cards]
      .filter((c) => c.rarity !== "common")
      .sort(
        (a, b) =>
          (b.lowestAskCents ?? 0) - (a.lowestAskCents ?? 0) || (b.l10 ?? 0) - (a.l10 ?? 0),
      )
      .slice(0, limit);
    if (proCards.length === 0) return [];

    const chunkSize = useFast ? 10 : 6;
    const query = `
      query CardOwnershipPnl($slugs: [String!]!) {
        anyCards(slugs: $slugs) {
          slug
          ownershipHistory {
            from
            transferType
            amounts {
              eurCents
              usdCents
              referenceCurrency
            }
          }
        }
      }
    `;

    const mapTransferType = (raw?: string | null): CardAcquisitionType => {
      const upper = (raw ?? "").toUpperCase();
      if (upper.includes("AUCTION")) return "auction";
      // SINGLE_BUY_OFFER = the manager's own offer was accepted.
      if (upper.includes("SINGLE_BUY") || upper.includes("SINGLE_SALE") || upper.includes("PRIMARY") || upper.includes("INSTANT")) {
        return "instant_buy";
      }
      if (upper.includes("DIRECT") || upper.includes("TRADE") || upper.includes("SWAP")) {
        return "trade";
      }
      if (upper.includes("REWARD")) return "reward";
      // SHARDS = made with essence.
      if (upper.includes("SHARDS") || upper.includes("CRAFT") || upper.includes("PACK") || upper.includes("MINT")) {
        return "craft";
      }
      return "unknown";
    };

    const bySlug = new Map<
      string,
      {
        acquiredAtMs: number | null;
        acquiredPriceCents: number | null;
        acquisitionType: CardAcquisitionType;
      }
    >();

    const hashSlugs = (list: string[]): string => {
      let h = 2166136261;
      for (const s of list) {
        for (let j = 0; j < s.length; j++) {
          h ^= s.charCodeAt(j);
          h = Math.imul(h, 16777619);
        }
        h ^= 44;
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0).toString(36);
    };

    for (let i = 0; i < proCards.length; i += chunkSize) {
      const slice = proCards.slice(i, i + chunkSize);
      const slugs = slice.map((c) => c.slug);
      try {
        const data = await this.postGraphQL<{
          anyCards?: Array<{
            slug: string;
            ownershipHistory?: Array<{
              from?: string | null;
              transferType?: string | null;
              amounts?: MonetaryAmountsRaw | null;
            }> | null;
          }> | null;
        }>(query, { slugs }, `pnl_hist_v2_${slugs.length}_${hashSlugs(slugs)}`, signal);

        for (const node of data.anyCards ?? []) {
          const hist = node.ownershipHistory ?? [];
          if (hist.length === 0) {
            bySlug.set(node.slug, {
              acquiredAtMs: null,
              acquiredPriceCents: null,
              acquisitionType: "unknown",
            });
            continue;
          }
          // Pick the entry with the most recent `from` timestamp (order-independent);
          // fall back to the last entry if timestamps are absent.
          let latest = hist[hist.length - 1];
          let latestTs = latest.from ? Date.parse(latest.from) : NaN;
          for (const entry of hist) {
            const ts = entry.from ? Date.parse(entry.from) : NaN;
            if (Number.isFinite(ts) && (!Number.isFinite(latestTs) || ts >= latestTs)) {
              latest = entry;
              latestTs = ts;
            }
          }
          const cents = convertAmountsToCurrencyCents(latest.amounts, currency);
          bySlug.set(node.slug, {
            acquiredAtMs: Number.isFinite(latestTs) ? latestTs : null,
            acquiredPriceCents: cents,
            acquisitionType: mapTransferType(latest.transferType),
          });
        }
      } catch (err) {
        if (err instanceof RateLimitedError || err instanceof ScanCancelledError) throw err;
        // Skip this batch: its cards are not in the result, so the next sync asks again.
      }
    }

    const historyCheckedAtMs = Date.now();
    return proCards.flatMap((card) => {
      const found = bySlug.get(card.slug);
      if (!found) return [];
      return {
        cardSlug: card.slug,
        playerSlug: card.playerSlug,
        playerName: card.playerName,
        teamSlug: card.teamSlug,
        rarity: card.rarity,
        seasonYear: card.seasonYear,
        ...found,
        historyCheckedAtMs,
        currentFloorCents: convertCardPriceCents(
          card.lowestAskCents,
          card.lowestAskCurrency,
          currency,
          liveEurToUsdRate,
        ),
        // Without a price the saved one stays, together with its own check times.
        ...(typeof card.lowestAskCents === "number"
          ? {
              floorCheckedAtMs: card.floorCheckedAtMs,
              floorSeenAtMs: card.floorSeenAtMs,
              floorIsOwnListing: card.floorIsOwnListing,
            }
          : {}),
        currency,
      };
    });
  }

  /**
   * Fetches incremental account activity for Sorare NBA Wrapped:
   * 1. Acquisition / craft / reward / purchase history for owned cards not yet cached in the local ledger.
   * 2. When authenticated (OAuth or API key), gracefully probes accepted sales so Wrapped can highlight
   *    the user's biggest sale & total sales revenue without re-querying old records on every open.
   */
  async fetchWrappedAccountActivity(params: {
    username?: string;
    cards: GalleryCard[];
    currency: Currency;
    knownCardSlugs?: Set<string>;
    signal?: AbortSignal;
  }): Promise<{
    acquisitions: CardOwnershipRecord[];
    sales: WrappedSaleRecord[];
    deals: AccountDealRecord[];
    authMode: "oauth" | "api_key" | "public";
  }> {
    const { username, cards, currency, knownCardSlugs = new Set<string>(), signal } = params;
    const authMode: "oauth" | "api_key" | "public" = this.hasApiKey()
      ? "api_key"
      : this.hasOAuthToken()
        ? "oauth"
        : "public";
    const useFast = this.hasElevatedAuth();

    // Prioritize unscanned Pro cards (highest L10 first) so we never re-query already stored cards.
    const proUnscanned = cards
      .filter((c) => c.rarity !== "common" && !knownCardSlugs.has(c.slug))
      .sort((a, b) => (b.l10 ?? 0) - (a.l10 ?? 0))
      .slice(0, useFast ? 120 : 24);

    const acquisitions: CardOwnershipRecord[] = [];
    if (proUnscanned.length > 0) {
      const batchSize = useFast ? 30 : 24;
      for (let i = 0; i < proUnscanned.length; i += batchSize) {
        const chunk = proUnscanned.slice(i, i + batchSize);
        const res = await this.fetchCardAcquisitionHistory(chunk, currency, signal);
        acquisitions.push(...res);
      }
    }

    let deals: AccountDealRecord[] = [];
    const salesMap = new Map<string, WrappedSaleRecord>();
    if (username?.trim()) {
      const hist = await this.fetchUserNbaTradeHistory(username, currency, signal).catch(() => ({
        deals: [] as AccountDealRecord[],
        sales: [] as WrappedSaleRecord[],
      }));
      deals = hist.deals;
      for (const s of hist.sales) {
        salesMap.set(s.id, s);
      }
    }

    if (this.hasOAuthToken()) {
      const salesQuery = `
        query WrappedAcceptedSales($first: Int!) {
          currentUser {
            sentOffers: tokenOffers(
              sport: NBA
              direction: SENT
              states: [ACCEPTED]
              first: $first
            ) {
              nodes {
                id
                acceptedAt
                senderSide {
                  nfts {
                    slug
                    rarityTyped
                    metadata {
                      ... on TokenCardMetadata {
                        playerDisplayName
                      }
                    }
                  }
                }
                receiverSide {
                  nfts {
                    slug
                  }
                  amounts {
                    eurCents
                    usdCents
                    referenceCurrency
                  }
                }
              }
            }
            receivedOffers: tokenOffers(
              sport: NBA
              direction: RECEIVED
              states: [ACCEPTED]
              first: $first
            ) {
              nodes {
                id
                acceptedAt
                senderSide {
                  nfts {
                    slug
                  }
                  amounts {
                    eurCents
                    usdCents
                    referenceCurrency
                  }
                }
                receiverSide {
                  nfts {
                    slug
                    rarityTyped
                    metadata {
                      ... on TokenCardMetadata {
                        playerDisplayName
                      }
                    }
                  }
                }
              }
            }
          }
        }
      `;
      type RawSaleOfferNode = {
        id?: string | null;
        acceptedAt?: string | null;
        senderSide?: {
          nfts?: Array<{
            slug?: string | null;
            rarityTyped?: string | null;
            metadata?: { playerDisplayName?: string | null } | null;
          }> | null;
          amounts?: MonetaryAmountsRaw | null;
        } | null;
        receiverSide?: {
          nfts?: Array<{
            slug?: string | null;
            rarityTyped?: string | null;
            metadata?: { playerDisplayName?: string | null } | null;
          }> | null;
          amounts?: MonetaryAmountsRaw | null;
        } | null;
      };
      try {
        const data = await this.postGraphQL<{
          currentUser?: {
            tokenOffers?: { nodes?: RawSaleOfferNode[] | null } | null;
            sentOffers?: { nodes?: RawSaleOfferNode[] | null } | null;
            receivedOffers?: { nodes?: RawSaleOfferNode[] | null } | null;
          } | null;
        }>(salesQuery, { first: 20 }, `wrapped_sales_v2_${currency}_oauth`, signal, true);

        const pushSale = (
          node: RawSaleOfferNode,
          soldSide: RawSaleOfferNode["senderSide"],
          paidSide: RawSaleOfferNode["receiverSide"],
        ) => {
          const soldNfts = soldSide?.nfts ?? [];
          const receivedNfts = paidSide?.nfts ?? [];
          if (soldNfts.length !== 1 || receivedNfts.length > 0) return;
          const nft = soldNfts[0];
          const cents = convertAmountsToCurrencyCents(paidSide?.amounts, currency);
          const soldTs = node.acceptedAt ? Date.parse(node.acceptedAt) : NaN;
          if (!node.id || !nft?.slug || cents === null || cents <= 0 || !Number.isFinite(soldTs)) {
            return;
          }
          const rawRarity = (nft.rarityTyped ?? "limited").toLowerCase();
          const rarity: CardRarity =
            rawRarity === "rare" ||
            rawRarity === "super_rare" ||
            rawRarity === "unique" ||
            rawRarity === "common"
              ? rawRarity
              : "limited";
          if (!salesMap.has(node.id)) {
            salesMap.set(node.id, {
              id: node.id,
              cardSlug: nft.slug,
              playerName:
                nft.metadata?.playerDisplayName?.trim() ||
                nft.slug
                  .replace(/-\d{4}-.*$/, "")
                  .split("-")
                  .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
                  .join(" "),
              rarity,
              priceCents: cents,
              currency,
              soldAtMs: soldTs,
            });
          }
        };

        const sentNodes =
          data.currentUser?.sentOffers?.nodes ?? data.currentUser?.tokenOffers?.nodes ?? [];
        for (const node of sentNodes) {
          pushSale(node, node.senderSide, node.receiverSide);
        }
        for (const node of data.currentUser?.receivedOffers?.nodes ?? []) {
          pushSale(node, node.receiverSide, node.senderSide);
        }
      } catch (err) {
        if (err instanceof RateLimitedError || err instanceof ScanCancelledError) throw err;
      }
    }

    const sales = Array.from(salesMap.values());
    return { acquisitions, sales, deals, authMode };
  }

  /**
   * Fetches paginated public NBA marketplace deal history (`User.trades`) across
   * accepted secondary offers/sales, auctions won, primary buys, and card trades.
   * Works cleanly without OAuth and respects Sorare's 500 complexity / 7 depth caps.
   */
  async fetchUserNbaTradeHistory(
    username: string,
    currency: Currency,
    signal?: AbortSignal,
    maxPages?: number,
  ): Promise<{
    deals: AccountDealRecord[];
    sales: WrappedSaleRecord[];
    tradesTruncated: boolean;
  }> {
    const cleanUser = username.trim().toLowerCase().replace(/^@/, "");
    if (!cleanUser) return { deals: [], sales: [], tradesTruncated: false };

    const useFast = this.hasElevatedAuth();
    const pageCap = maxPages ?? (useFast ? 12 : 5);
    const pageSize = useFast ? 15 : 10;

    const query = `
      query UserNbaTradeHistory($slug: String!, $first: Int!, $after: String) {
        user(slug: $slug) {
          trades(first: $first, after: $after, sport: [NBA]) {
            nodes {
              __typename
              ... on TokenOffer {
                id
                type
                acceptedAt
                transactionDate
                userBuyer { slug }
                userSeller { slug }
                sender { ... on User { slug } }
                receiver { ... on User { slug } }
                senderSide {
                  amounts { eurCents usdCents referenceCurrency }
                  anyCards { slug rarityTyped anyPlayer { displayName } }
                }
                receiverSide {
                  amounts { eurCents usdCents referenceCurrency }
                  anyCards { slug rarityTyped anyPlayer { displayName } }
                }
              }
              ... on TokenAuction {
                id
                endDate
                bestBid { amounts { eurCents usdCents referenceCurrency } }
                anyCards { slug rarityTyped anyPlayer { displayName } }
              }
              ... on TokenPrimaryOffer {
                id
                acceptedAt
                transactionDate
                price { eurCents usdCents referenceCurrency }
                anyCards { slug rarityTyped anyPlayer { displayName } }
              }
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      }
    `;

    type RawCardRef = {
      slug?: string | null;
      rarityTyped?: string | null;
      anyPlayer?: { displayName?: string | null } | null;
    };
    type RawTradeNode = {
      __typename?: string | null;
      id?: string | null;
      type?: string | null;
      acceptedAt?: string | null;
      transactionDate?: string | null;
      endDate?: string | null;
      userBuyer?: { slug?: string | null } | null;
      userSeller?: { slug?: string | null } | null;
      sender?: { slug?: string | null } | null;
      receiver?: { slug?: string | null } | null;
      senderSide?: { amounts?: MonetaryAmountsRaw | null; anyCards?: RawCardRef[] | null } | null;
      receiverSide?: { amounts?: MonetaryAmountsRaw | null; anyCards?: RawCardRef[] | null } | null;
      bestBid?: { amounts?: MonetaryAmountsRaw | null } | null;
      price?: MonetaryAmountsRaw | null;
      anyCards?: RawCardRef[] | null;
    };

    const parseRarity = (raw?: string | null): CardRarity => {
      const r = (raw ?? "limited").toLowerCase();
      if (r === "rare" || r === "super_rare" || r === "unique" || r === "common") return r;
      return "limited";
    };

    const nameFromCard = (c?: RawCardRef | null): string => {
      const dn = c?.anyPlayer?.displayName?.trim();
      if (dn) return dn;
      if (!c?.slug) return "Unknown";
      return c.slug
        .replace(/-\d{4,}-.*$/, "")
        .split("-")
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
        .join(" ");
    };

    const dealsById = new Map<string, AccountDealRecord>();
    const salesById = new Map<string, WrappedSaleRecord>();
    let after: string | null = null;
    let tradesTruncated = false;

    for (let page = 0; page < pageCap; page += 1) {
      let data: {
        user?: {
          trades?: {
            nodes?: RawTradeNode[] | null;
            pageInfo?: { hasNextPage?: boolean; endCursor?: string | null } | null;
          } | null;
        } | null;
      };
      try {
        data = await this.postGraphQL(
          query,
          { slug: cleanUser, first: pageSize, after },
          `user_trades_${cleanUser}_${currency}_p${page}`,
          signal,
        );
      } catch (err) {
        if (err instanceof RateLimitedError || err instanceof ScanCancelledError) throw err;
        break;
      }

      const nodes = data.user?.trades?.nodes ?? [];
      for (const node of nodes) {
        if (!node?.id) continue;
        const tsIso = node.transactionDate ?? node.acceptedAt ?? node.endDate;
        const occurredAtMs = tsIso ? Date.parse(tsIso) : NaN;
        if (!Number.isFinite(occurredAtMs) || occurredAtMs <= 0) continue;

        if (node.__typename === "TokenAuction") {
          const card = (node.anyCards ?? [])[0];
          const priceCents = convertAmountsToCurrencyCents(node.bestBid?.amounts, currency) ?? 0;
          if (!card?.slug) continue;
          dealsById.set(node.id, {
            id: node.id,
            kind: "auction_win",
            cardSlug: card.slug,
            playerName: nameFromCard(card),
            rarity: parseRarity(card.rarityTyped),
            cardCount: Math.max(1, node.anyCards?.length ?? 1),
            priceCents,
            currency,
            occurredAtMs,
          });
          continue;
        }

        if (node.__typename === "TokenPrimaryOffer") {
          const card = (node.anyCards ?? [])[0];
          const priceCents = convertAmountsToCurrencyCents(node.price, currency) ?? 0;
          if (!card?.slug) continue;
          dealsById.set(node.id, {
            id: node.id,
            kind: "primary_buy",
            cardSlug: card.slug,
            playerName: nameFromCard(card),
            rarity: parseRarity(card.rarityTyped),
            cardCount: Math.max(1, node.anyCards?.length ?? 1),
            priceCents,
            currency,
            occurredAtMs,
          });
          continue;
        }

        if (node.__typename === "TokenOffer") {
          const sCards = node.senderSide?.anyCards ?? [];
          const rCards = node.receiverSide?.anyCards ?? [];
          const sCents = convertAmountsToCurrencyCents(node.senderSide?.amounts, currency) ?? 0;
          const rCents = convertAmountsToCurrencyCents(node.receiverSide?.amounts, currency) ?? 0;

          const sellerSlug = (node.userSeller?.slug ?? node.sender?.slug ?? "").toLowerCase();
          const buyerSlug = (node.userBuyer?.slug ?? node.receiver?.slug ?? "").toLowerCase();
          const isSeller = sellerSlug === cleanUser;
          const isBuyer = buyerSlug === cleanUser;

          let kind: AccountDealKind = "trade";
          let primaryCard = sCards[0] ?? rCards[0];
          let priceCents = Math.max(sCents, rCents);
          let cardCount = Math.max(1, sCards.length + rCards.length);

          if (sCards.length > 0 && rCards.length > 0) {
            kind = "trade";
            const mine = isSeller ? sCards : isBuyer ? rCards : sCards;
            primaryCard = mine[0] ?? primaryCard;
            priceCents = Math.abs(rCents - sCents);
          } else if (sCards.length > 0 && rCards.length === 0) {
            // Sender gave card(s), receiver paid cash
            primaryCard = sCards[0];
            cardCount = sCards.length;
            priceCents = rCents > 0 ? rCents : sCents;
            kind = isSeller ? "sale" : "secondary_buy";
          } else if (rCards.length > 0 && sCards.length === 0) {
            // Receiver gave card(s), sender paid cash
            primaryCard = rCards[0];
            cardCount = rCards.length;
            priceCents = sCents > 0 ? sCents : rCents;
            kind = isBuyer ? "secondary_buy" : isSeller ? "sale" : "secondary_buy";
          }

          if (!primaryCard?.slug) continue;
          const rarity = parseRarity(primaryCard.rarityTyped);
          const playerName = nameFromCard(primaryCard);
          dealsById.set(node.id, {
            id: node.id,
            kind,
            cardSlug: primaryCard.slug,
            playerName,
            rarity,
            cardCount,
            priceCents,
            currency,
            occurredAtMs,
          });

          if (kind === "sale" && cardCount === 1 && priceCents > 0) {
            salesById.set(node.id, {
              id: node.id,
              cardSlug: primaryCard.slug,
              playerName,
              rarity,
              priceCents,
              currency,
              soldAtMs: occurredAtMs,
            });
          }
        }
      }

      const pageInfo = data.user?.trades?.pageInfo;
      if (!pageInfo?.hasNextPage || !pageInfo.endCursor || nodes.length === 0) {
        break;
      }
      if (page === pageCap - 1) {
        tradesTruncated = true;
        break;
      }
      after = pageInfo.endCursor;
    }

    return {
      deals: Array.from(dealsById.values()).sort((a, b) => b.occurredAtMs - a.occurredAtMs),
      sales: Array.from(salesById.values()).sort((a, b) => b.soldAtMs - a.soldAtMs),
      tradesTruncated,
    };
  }

  /**
   * Fetches Sorare wallet cash-flow ledger entries (deposits, withdrawals, cash rewards,
   * payment/withdrawal/FX fees) via authenticated `currentUser.accountEntries`.
   * Gracefully returns `null` when unauthenticated or when Sorare scopes restrict wallet ledger access.
   */
  async fetchCurrentUserCashFlow(
    currency: Currency,
    signal?: AbortSignal,
    maxPages = 8,
  ): Promise<AccountCashFlowSummary | null> {
    if (!this.hasOAuthToken() && !this.hasApiKey()) return null;
    const source: "oauth" | "api_key" = this.hasApiKey() ? "api_key" : "oauth";

    const query = `
      query CurrentUserAccountCashFlow($first: Int!, $after: String) {
        currentUser {
          accountEntries(
            first: $first
            after: $after
            entryType: [DEPOSIT, WITHDRAWAL, REWARD, CREDIT_CARD_FEE, PAYMENT_FEE, FX_FEE, WITHDRAWAL_FEE]
          ) {
            nodes {
              id
              entryType
              aasmState
              provisional
              amounts {
                eurCents
                usdCents
                referenceCurrency
              }
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      }
    `;

    let depositedCents = 0;
    let depositCount = 0;
    let withdrawnCents = 0;
    let withdrawalCount = 0;
    let rewardsCents = 0;
    let rewardCount = 0;
    let feesCents = 0;
    let feeCount = 0;
    let sawAnyResponse = false;
    let truncated = false;
    let after: string | null = null;

    for (let page = 0; page < maxPages; page += 1) {
      let data: {
        currentUser?: {
          accountEntries?: {
            nodes?: Array<{
              id?: string | null;
              entryType?: string | null;
              aasmState?: string | null;
              provisional?: boolean | null;
              amounts?: MonetaryAmountsRaw | null;
            }> | null;
            pageInfo?: { hasNextPage?: boolean; endCursor?: string | null } | null;
          } | null;
        } | null;
      };
      try {
        data = await this.postGraphQL(
          query,
          { first: 50, after },
          `acct_cashflow_${currency}_p${page}`,
          signal,
          true,
        );
      } catch (err) {
        if (err instanceof RateLimitedError || err instanceof ScanCancelledError) throw err;
        return null;
      }

      const conn = data.currentUser?.accountEntries;
      if (!conn) break;
      sawAnyResponse = true;

      const nodes = conn.nodes ?? [];
      for (const n of nodes) {
        if (!n || n.provisional) continue;
        if (n.aasmState && /cancel|fail|reject|void|expire/i.test(n.aasmState)) continue;
        const cents = convertAmountsToCurrencyCents(n.amounts, currency);
        if (cents === null) continue;
        const absCents = Math.abs(cents);
        if (absCents <= 0) continue;

        switch (n.entryType) {
          case "DEPOSIT":
            depositedCents += absCents;
            depositCount += 1;
            break;
          case "WITHDRAWAL":
            withdrawnCents += absCents;
            withdrawalCount += 1;
            break;
          case "REWARD":
            rewardsCents += absCents;
            rewardCount += 1;
            break;
          case "CREDIT_CARD_FEE":
          case "PAYMENT_FEE":
          case "FX_FEE":
          case "WITHDRAWAL_FEE":
            feesCents += absCents;
            feeCount += 1;
            break;
          default:
            break;
        }
      }

      const pageInfo = conn.pageInfo;
      if (!pageInfo?.hasNextPage || !pageInfo.endCursor || nodes.length === 0) {
        break;
      }
      truncated = page === maxPages - 1;
      after = pageInfo.endCursor;
    }

    if (!sawAnyResponse) return null;
    return {
      depositedCents,
      depositCount,
      withdrawnCents,
      withdrawalCount,
      rewardsCents,
      rewardCount,
      feesCents,
      feeCount,
      currency,
      source,
      truncated,
      syncedAtMs: Date.now(),
    };
  }

  /**
   * Fetches the last 20 public sales (Sorare's maximum) of a player's cards of one rarity, either
   * this season's cards or older ones: they sell at very different prices. A failed request throws,
   * so it is never shown or cached as "no sales". Depth 4, complexity ~40.
   */
  async fetchPlayerPriceHistory(
    playerSlug: string,
    rarity: Rarity,
    currency: Currency,
    seasonEligibility: SeasonEligibility,
    signal?: AbortSignal,
  ): Promise<PlayerPricePoint[]> {
    const cleanSlug = playerSlug.trim();
    if (!cleanSlug) return [];
    const query = `
      query PlayerTokenPriceHistory($playerSlug: String!, $rarity: Rarity!) {
        tokens {
          tokenPrices(
            playerSlug: $playerSlug
            rarity: $rarity
            first: 20
            seasonEligibility: ${seasonEligibility}
          ) {
            date
            amounts {
              eurCents
              usdCents
              referenceCurrency
            }
            deal {
              __typename
            }
          }
        }
      }
    `;

    const data = await this.postGraphQL<{
      tokens?: {
        tokenPrices?: Array<{
          date?: string | null;
          amounts?: MonetaryAmountsRaw | null;
          deal?: { __typename?: string | null } | null;
        }> | null;
      } | null;
    }>(query, { playerSlug: cleanSlug, rarity }, `token_prices_v2_${cleanSlug}_${rarity}_${seasonEligibility}`, signal);

    const out: PlayerPricePoint[] = [];
    for (const node of data.tokens?.tokenPrices ?? []) {
      if (!node.date) continue;
      const ts = Date.parse(node.date);
      const cents = convertAmountsToCurrencyCents(node.amounts, currency);
      if (!Number.isFinite(ts) || cents === null || cents <= 0) continue;
      out.push({
        date: node.date,
        timestampMs: ts,
        priceCents: cents,
        currency,
        source: node.deal?.__typename ?? undefined,
      });
    }
    return out.sort((a, b) => a.timestampMs - b.timestampMs);
  }
}
