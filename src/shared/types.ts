export type Rarity = "limited" | "rare" | "super_rare" | "unique";
export type CardRarity = Rarity | "common";

export type Currency = "USD" | "EUR";

export type EssenceBalances = Record<Rarity, number>;

export interface EssenceMilestoneRule {
  id: string;
  label: string;
  /** Whether the milestone triggers at fulfilled slot count or collection score */
  kind: "slots" | "score";
  /** Threshold value (e.g., 5 slots, or 100 score, or 100% if slots) */
  threshold: number;
  /** Essence rewarded upon reaching this tier */
  essenceReward: number;
}

export interface BonusThreshold {
  threshold: number;
  bonus: number;
}

export interface CollectionRaw {
  slug: string;
  name: string;
  rarity: Rarity;
  inSeason: boolean;
  teamName: string | null;
  teamSlug: string | null;
  bonusThresholds: BonusThreshold[];
  score: number;
  complete: boolean;
  fulfilledSlotsCount: number;
  slotsCount: number;
  ownedPlayersCount: number;
  totalPlayersCount: number;
  bonus: number;
}

export interface MissingSlot {
  slotId: string;
  collectionSlug: string;
  collectionName: string;
  playerSlug: string;
  playerName: string;
  teamName: string | null;
  teamSlug: string | null;
  rarity: Rarity;
  seasonYear: number | null;
  displayedRequirements: string | null;
  transferMarketFilters: string;
}

export interface CardMarketPrice {
  key: string;
  playerSlug: string;
  rarity: Rarity;
  seasonYear: number | null;
  instantBuyCents: number | null;
  instantBuyCurrency: Currency | null;
  instantBuyCardSlug: string | null;
  instantBuyUrl: string | null;
  auctionBidCents: number | null;
  auctionCurrency: Currency | null;
  auctionCardSlug: string | null;
  auctionEndDate: string | null;
  auctionBidsCount: number | null;
  auctionUrl: string | null;
  excludedBundlesCount: number;
  fetchedAt: number;
}

export interface MissingPlayerOpportunity {
  slot: MissingSlot;
  market: CardMarketPrice | null;
  /** Primary cost used for Instant Buy ranking (null if unlisted for instant buy) */
  instantBuyCents: number | null;
  /** Optional lowest active non-bundle auction bid in cents */
  auctionBidCents: number | null;
  /** Best actionable market URL for the player/card */
  targetUrl: string;
  /** Number of incomplete collections in this scan that need this player */
  overlapCount: number;
  overlappingCollections: Array<{ slug: string; name: string }>;
}

export interface NextEssenceMilestone {
  label: string;
  kind: "slots" | "score";
  targetValue: number;
  currentValue: number;
  cardsNeeded: number;
  essenceRewarded: number;
  /** Sum of the cheapest `cardsNeeded` missing players with Instant Buy prices */
  totalCostCents: number | null;
  /** Total Cost / Essence Rewarded (in cents per 1 Essence) */
  costPerEssenceCents: number | null;
  /** Preview cost if lowest active non-bundle auctions are used when cheaper than Instant Buy */
  auctionAssistedCostCents: number | null;
  rankedShoppingList: MissingPlayerOpportunity[];
  pricedInstantBuyCount: number;
  missingCount: number;
  /** True when this milestone's Essence reward bridges the user's remaining gap to 1,000 */
  isCraftReadyBridge: boolean;
  source: "live_session" | "preset";
}

export interface CollectionAnalysis {
  collection: CollectionRaw;
  nextBonusThreshold: {
    threshold: number;
    bonus: number;
    scoreNeeded: number;
    instantBuyCardsNeeded: number;
    firstOwnerCardsNeeded: number;
    totalCostCents?: number | null;
    auctionAssistedCostCents?: number | null;
  } | null;
  nextEssenceMilestone: NextEssenceMilestone | null;
  totalEssenceRemaining: number;
  missingSlotsCount: number;
  opportunities?: MissingPlayerOpportunity[];
  cheapestCardCents?: number | null;
  pricedInstantBuyCount?: number;
}

export interface CardCounts {
  limited: number;
  rare: number;
  superRare: number;
  unique: number;
  total: number;
}

export interface ScanProgress {
  phase: "idle" | "collections" | "slots" | "market" | "done" | "error";
  completed: number;
  total: number;
  message: string;
}

export interface QuestCardSummary {
  slug: string;
  seasonYear: number;
  teamSlug: string | null;
  playerSlug: string;
  playerName: string;
  age: number | null;
  isFirstOwner: boolean;
  cardEditionName?: string | null;
}

export interface QuestShoppingCandidate {
  playerSlug: string;
  playerName: string;
  teamName: string | null;
  teamSlug: string | null;
  priceCents: number;
  saleType: "instant_buy" | "auction";
  isPrimaryOffer?: boolean;
  isFirstOwnerEligible: boolean;
  endDate?: string | null;
  cardSlug: string | null;
  marketUrl: string;
  overlappingQuestIds: string[];
  overlappingQuestLabels: string[];
  advancesTeamCollection: boolean;
}

export interface LiveCollectQuestEntry {
  current: number;
  target?: number;
  rewardEssence?: number;
  label?: string;
}

export interface LiveCollectQuestProgress {
  /** Keyed by canonical quest id: "draft-26" | "non-playoffs-26" | "playoffs-26" | "conf-finals-26" | "full-collection" */
  quests: Record<string, LiveCollectQuestEntry>;
  rarity: Rarity;
  username?: string;
  syncedAt: number;
  source: "collect_modal" | "apollo" | "trades";
}

export interface ScanResult {
  username: string;
  rarity: Rarity;
  inSeasonOnly: boolean;
  cardCounts: CardCounts | null;
  collections: CollectionRaw[];
  missingSlotsByCollection: Record<string, MissingSlot[]>;
  marketPrices: Record<string, CardMarketPrice>;
  /** Collection slugs whose missing slots & market prices have been fetched */
  pricedCollectionSlugs: string[];
  /** Lightweight first-owner/team summary for live NBA League Quest progress */
  questCards?: QuestCardSummary[];
  /** The quest cards could not be read, so quest counts are too low. */
  questCardsFailed?: boolean;
  /** Previously owned 1st-owner active-season cards recorded before a sale (still count on Sorare Collect) */
  soldFirstOwnerQuestCards?: QuestCardSummary[];
  /** Exact Collect modal / Apollo progress snapshot synced from open Sorare tabs */
  liveCollectProgress?: LiveCollectQuestProgress | null;
  liveSessionSynced: boolean;
  liveEssenceBalances?: Partial<EssenceBalances>;
  fetchedAt: number;
  fromCache: boolean;
}

export type CardQualityTier =
  | "TIER_0"
  | "TIER_1"
  | "TIER_2"
  | "TIER_3"
  | "TIER_4"
  | "TIER_5";

export type NbaPosition =
  | "basketball_guard"
  | "basketball_forward"
  | "basketball_center";

export type NbaConference = "EAST" | "WEST";

export type NbaDivision =
  | "ATLANTIC"
  | "CENTRAL"
  | "SOUTHEAST"
  | "NORTHWEST"
  | "PACIFIC"
  | "SOUTHWEST";

export type NbaGameplayTier =
  | "GOAT"
  | "STAR_PLUS"
  | "STAR"
  | "IMPACT_PLUS"
  | "IMPACT"
  | "ROSTER_PLUS"
  | "ROSTER"
  | "DNP_PLUS"
  | "DNP";

export type LiveCraftDrawType =
  | "standard"
  | "full_roster"
  | "full_key"
  | "special_star";

export type LiveCraftClueType =
  | "DIVISION"
  | "POSITION"
  | "FIFTY_FIFTY"
  | "BEST_STAR_RANK"
  | "RESHUFFLE";

export type CraftChestRarity = Rarity | "common";

export interface LiveCraftClueBalance {
  clueType: LiveCraftClueType;
  currencyKey: string;
  rarity: Rarity;
  amount: number;
  cap: number | null;
}

export interface LiveCraftExtraClue {
  /** Normalized key derived from propertyName / currency (e.g. "AGE_RANGE"). */
  key: string;
  /** Human-readable display label formatted from key/currency. */
  label: string;
  currencyKey: string | null;
  rarity: Rarity;
  amount: number | null;
  cap: number | null;
  clueCost: number | null;
  essenceCost: number | null;
}

export interface LiveCraftRevealCost {
  essenceCost: number | null;
  clueCost: number | null;
}

export interface LiveCraftRevealedCard {
  slug: string;
  playerSlug: string;
  playerName: string;
  teamSlug: string | null;
  teamName: string | null;
  positions: NbaPosition[];
  seasonYear: number | null;
  serialNumber: number | null;
  supply: number | null;
  averageScore: number | null;
}

export interface LiveCraftCard {
  index: number;
  id: string;
  picked: boolean;
  /** null = 50/50 not used; true = kept in best 5; false = eliminated by 50/50. */
  fiftyFiftySelected: boolean | null;
  division: NbaDivision | null;
  divisionLabel: string | null;
  position: NbaPosition | null;
  countryCode: string | null;
  countryName: string | null;
  quality: CardQualityTier | null;
  gameplayTier: NbaGameplayTier | null;
  revealedCard: LiveCraftRevealedCard | null;
}

export interface LiveCraftPull {
  id: string;
  rarity: Rarity;
  drawType: LiveCraftDrawType;
  drawName: string;
  drawDescription: string | null;
  expiresAt: string | null;
  refundAmountInShards: number | null;
  bestQuality: CardQualityTier | null;
  bestGameplayTier: NbaGameplayTier | null;
  reshuffled: boolean;
  canReshuffle?: boolean | null;
  revealCosts: Partial<Record<LiveCraftClueType, LiveCraftRevealCost>>;
  cards: LiveCraftCard[];
}

export interface LiveCraftPromoEvent {
  slug: string;
  name: string | null;
  title?: string | null;
  description?: string | null;
  startDate?: string | null;
  endDate: string | null;
  /** Rarities affected by this event, or "all" when not restricted to specific rarities. */
  rarities?: CraftChestRarity[] | "all";
}

export interface LiveCraftEssenceChest {
  rarity: CraftChestRarity;
  balance: number | null;
  thresholdCount?: number | null;
  drawNames?: string[];
  /** Live chance (0..1) of each draw type. */
  drawMix?: Record<LiveCraftDrawType, number>;
  cardSetName?: string | null;
  cardSetSlug?: string | null;
  cardSetEndDate?: string | null;
}

export interface LiveCraftSnapshot {
  rarity: Rarity;
  pageUrl: string;
  userSlug: string | null;
  essenceBalance: number | null;
  activePull: LiveCraftPull | null;
  clueBalances: LiveCraftClueBalance[];
  /** Newly released or unrecognized crafting clues discovered dynamically from Apollo. */
  extraClues?: LiveCraftExtraClue[];
  /** Live odds table; Sorare loads it when "Draw and odds" is opened in its Rules window, then it is kept. */
  drawOdds?: CraftDrawOdds | null;
  promoEvent: LiveCraftPromoEvent | null;
  /** All active or upcoming NBA crafting promotional events auto-detected from Apollo. */
  promoEvents?: LiveCraftPromoEvent[];
  /** Per-rarity Essence chests detected across Limited, Rare, Super Rare, Unique, and Common/Set. */
  chestsByRarity?: Partial<Record<CraftChestRarity, LiveCraftEssenceChest>>;
  /** Your own last crafts, newest first; kept from one page read to the next. */
  recentCrafts?: LiveCraftLogEntry[];
  scannedAt: number;
}

export interface LiveCraftLogEntry {
  id: string;
  seenAt: number;
  rarity: Rarity;
  drawType: LiveCraftDrawType;
  playerName: string;
  gameplayTier: NbaGameplayTier;
}

export interface LiveCraftSlotAnalysis {
  index: number;
  cardId: string;
  status: "selectable" | "eliminated_5050" | "revealed" | "picked";
  gameplayTier: NbaGameplayTier | null;
  revealedCard: LiveCraftRevealedCard | null;
  /** Real price of a shown card; null when it is not loaded or nobody sells one. */
  floorCents: number | null;
  /** You still need this shown player for a collection. */
  needed: boolean;
  eligibleCount: number;
  goatPct: number;
  starPlusPct: number;
  /** Chance (%) that this is the best star tier Sorare showed for the board; null when it is not shown. */
  bestCardPct: number | null;
  isBestSlot: boolean;
}

export interface LiveCraftClueAdvice {
  clueType: LiveCraftClueType;
  label: string;
  used: boolean;
  clueCost: number;
  /** False for Rare and Super Rare without a live draw: Sorare names two different prices. */
  priceKnown: boolean;
  clueBalance: number | null;
  clueCap: number | null;
  canUseFreeClues: boolean;
  essenceCost: number;
  verdict: "RECOMMENDED" | "FREE_ONLY" | "WAIT" | "CAUTION";
  /** The verdict in words, the same in the panel and on the page. */
  verdictLabel: string;
  reason: string;
}

export interface LiveCraftPostPickSummary {
  pickedPlayerName: string;
  pickedPlayerSlug: string;
  pickedFloorCents: number | null;
  pickedStars: number | null;
  pickedNeeded: boolean;
  /** Cards that take part in a shuffle, your own card included. */
  boardCount: number;
  boardPricedCount: number;
  boardAvgFloorCents: number | null;
  boardAvgStars: number | null;
  refundEssence: number;
  refundPct: number;
  refundBreakEvenCents: number | null;
  refundVerdict: "REFUND" | "KEEP" | "NEED_PRICES";
  canReshuffle: boolean;
  /** You have enough shuffle clues; null when the clues were not read. */
  shuffleIsFree: boolean | null;
  shuffleGainCents: number | null;
  shuffleVerdict: "SHUFFLE" | "KEEP" | "UNAVAILABLE" | "NEED_PRICES";
  primaryAction: "SHUFFLE" | "KEEP" | "RETURN" | "NEED_PRICES";
}

/** What to do right now: one step, shown with the same words in the panel and on the page. */
export interface LiveCraftStep {
  /** 0 = best star, 1 = clues, 2 = pick, 3 = keep. */
  stage: 0 | 1 | 2 | 3;
  tone: "do" | "good" | "attention";
  title: string;
  /** The step in 2 or 3 words, for the folded helper on the page. */
  short: string;
  why: string;
  /** At most two short numbers; only one next to the clock. */
  facts: string[];
  /** Card to pick (0-based) when one is better than the others. */
  slotIndex: number | null;
  needsPrices: boolean;
  /** Only while you still have to pick. `lateTitle` replaces the title in the last minute. */
  clock: { expiresAtMs: number | null; lateTitle: string } | null;
}

/** The short summary before a craft. */
export interface LiveCraftBefore {
  craftsAffordable: number | null;
  /** Chance (%) of a 4 star card or better over all four draws. */
  fourStarPct: number;
  /** The same with all your free clues; null without any. */
  fourStarWithCluesPct: number | null;
  averageCents: number | null;
  neededCount: number;
  neededPct: number;
  event: string | null;
  /** Clues at their maximum: new ones are lost. */
  fullClues: string[];
}

export interface LiveCraftAnalysis {
  mode: "pre_craft" | "active_draw" | "post_pick";
  rarity: Rarity;
  drawType: LiveCraftDrawType;
  drawName: string;
  totalPoolCount: number;
  selectableSlotCount: number;
  bestGameplayTier: NbaGameplayTier | null;
  fiftyFiftyActive: boolean;
  reshuffled: boolean;
  slotsDifferentiated: boolean;
  bestSlotIndex: number | null;
  boardGoatPct: number;
  boardStarPlusPct: number;
  pricedPlayerCount: number;
  slots: LiveCraftSlotAnalysis[];
  clueAdvice: LiveCraftClueAdvice[];
  postPick: LiveCraftPostPickSummary | null;
  tierProbabilities: Record<NbaGameplayTier, number>;
  /** Null while there is no card pool to calculate with. */
  step: LiveCraftStep | null;
  before: LiveCraftBefore | null;
}

export interface LiveCraftOverlayPayload {
  snapshot: LiveCraftSnapshot | null;
  analysis: LiveCraftAnalysis | null;
  currency: Currency;
  poolStatus: "ready" | "loading" | "missing" | "error";
  poolCount: number;
  pricedCount: number;
  error?: string;
  updatedAt: number;
}

export interface CraftPoolPlayer {
  playerSlug: string;
  playerName: string;
  age: number;
  positions: NbaPosition[];
  teamName: string | null;
  teamSlug: string | null;
  conference: NbaConference | null;
  division?: NbaDivision | null;
  countryCode?: string | null;
  gameplayTier?: string | null;
  starCost?: number | null;
  averageL10: number | null;
  qualityTier: CardQualityTier;
  availableSupply: number;
  /** Floor instant-buy price in user's selected currency cents (if hydrated) */
  floorCents: number | null;
  floorCardSlug: string | null;
  marketUrl: string;
}

/** Sorare's odds (%) per star tier for each draw; `guaranteedSlotOddsPct` = the one sure star card. */
export type CraftDrawOdds = Record<
  LiveCraftDrawType,
  { tierOddsPct: Partial<Record<NbaGameplayTier, number>>; guaranteedSlotOddsPct?: Partial<Record<NbaGameplayTier, number>> }
>;

/** Clue costs and refund share per draw, from Sorare's public `cardPullConfigs`. */
export interface CraftRules {
  refundRatio: number;
  revealCosts: Partial<Record<LiveCraftDrawType, Partial<Record<LiveCraftClueType, LiveCraftRevealCost>>>>;
}

export interface CraftPoolResult {
  /** Null when Sorare did not answer: the built-in costs are used. */
  rules?: CraftRules | null;
  rarity: Rarity;
  currency: Currency;
  computedAt: string | null;
  players: CraftPoolPlayer[];
  pricedSlugs: string[];
  fetchedAt: number;
  fromCache: boolean;
}

export interface CraftClueFilter {
  /** "any" = the four draws together, weighted by how often each one comes. */
  drawType: LiveCraftDrawType | "any";
  /** These three are real clues: they change the odds. */
  positions: NbaPosition[];
  division: NbaDivision | "ALL";
  excludedPlayerSlugs: string[];
  /** These two only hide rows. */
  minStars: number | null;
  searchQuery: string;
}

export type ProjectionSource =
  | "pjampjam_ref"
  | "blended_smart"
  | "sorare_projected"
  | "sorare_l10"
  | "sorare_l5"
  | "custom_csv";

export type LineupFormat =
  | "champion_16"
  | "contender_11"
  | "arena_champion_15"
  | "arena_contender_12"
  | "daily_120_mvp"
  | "uncapped";

export type LineupAgeFilter = "all" | "u23" | "veterans";

export type InjuryStatus = "ACTIVE" | "DAY_TO_DAY" | "QUESTIONABLE" | "DOUBTFUL" | "OUT";

export interface InjuryReportEntry {
  playerName: string;
  normalizedName: string;
  teamName: string;
  status: InjuryStatus;
  rawStatus: string;
  comment: string;
  /** ESPN's estimated return day (YYYY-MM-DD), often only the team's next game. */
  returnDate?: string;
}

/** One player's finished games out of his last 15 team games, newest first; null = did not play. */
export interface PlayerRecentScores {
  playerSlug: string;
  playerName: string;
  scores: (number | null)[];
  /** On this team in all of these games. Only then the lists of two teammates line up. */
  sameTeamThroughout: boolean;
}

/** Per team slug. A team that could not be loaded is missing. */
export type RecentScoresByTeam = Record<string, PlayerRecentScores[]>;

export interface GalleryCard {
  slug: string;
  rarity: CardRarity;
  seasonYear: number;
  inSeasonEligible: boolean;
  grade: number;
  powerMultiplier: number;
  pictureUrl?: string | null;
  isFirstOwner?: boolean;
  playerAge?: number | null;
  cardEditionName?: string | null;
  cardSet?: {
    slug: string;
    name?: string | null;
  } | null;
  skinEdition?: {
    skin: string | null;
    skinName?: string | null;
    variant?: string | null;
    variantName?: string | null;
    bonus?: number | null;
  } | null;
  acquisitionType?: string | null;
  lowestAskCents?: number | null;
  lowestAskCurrency?: Currency;
  lowestAskCardSlug?: string | null;
  /** Last time Sorare answered a price check for this card, with or without a listing. */
  floorCheckedAtMs?: number;
  /** Last time a listing was found. Older than `floorCheckedAtMs` = nobody sells the card now. */
  floorSeenAtMs?: number;
  /** The cheapest listing is one of the manager's own cards, so it is not a market price. */
  floorIsOwnListing?: boolean;
  auctionBidCents?: number | null;
  auctionBidCurrency?: Currency;
  powerBreakdown?: {
    xp: number;
    season: number;
    collection: number;
    scarcity: number;
  };
  openedLineupIds?: string[];
  /** Card is sealed in the manager's Vault (locked: not sellable, tradeable or playable). */
  sealed?: boolean;
  sealedAt?: string | null;
  /** Live Sealing Points Sorare gives for sealing this card (`Card.sealableFor`). */
  sealingPoints?: number | null;
  /** When a sealed card can be unsealed again (`Card.unsealableAt`). */
  unsealableAt?: string | null;
  /** Sorare gameplay tier of the player (e.g. ROSTER); drives the live star rating. */
  gameplayTier?: string | null;
  /** "live" when starCost comes from Sorare's gameplay tier, else the L10 estimate. */
  starSource?: "live" | "estimated";
  /**
   * NBA games played this season (ESPN season stats). 0 = hasn't played this season (L10 / L5 may
   * be last season's), null / undefined = unknown.
   */
  seasonGamesPlayed?: number | null;
  /** Expected NBA minutes (ESPN: last 3 games and season average), used for minutes reliability & variance. */
  avgMinutes?: number | null;
  /** The team the player is on now: his games, injuries and teammates. Null = no team at the moment. */
  teamName: string | null;
  teamSlug: string | null;
  /** The team printed on the card, which stays after a trade: prices, quests and collections. */
  cardTeamName?: string | null;
  cardTeamSlug?: string | null;
  playerSlug: string;
  playerName: string;
  positions: NbaPosition[];
  l10: number | null;
  l5: number | null;
  /** Did not play in his team's last 5 games (Sorare's L5 is 0 then; `l5` is null here). */
  noRecentGames?: boolean;
  sorareClassicProjected: number | null;
  sorareDailyProjected: number | null;
  starCost: number;
  /** Live Sorare card XP & grade thresholds from Card GraphQL fields. */
  xp?: number | null;
  xpNeededForCurrentGrade?: number | null;
  xpNeededForNextGrade?: number | null;
  /** Live Sorare XP boost cooldown timestamp (ms) & display label (e.g. "6d 21h"). */
  boostCooldownUntilMs?: number | null;
  boostCooldownLabel?: string | null;
}

export interface CurrentLineupEntry {
  id: string;
  name: string;
  leaderboardSlug: string;
  leaderboardName: string;
  draft: boolean;
  cardSlugs: string[];
  captainCardSlug: string | null;
  playerNames?: string[];
  /** Per-starter NBA team slugs aligned with cardSlugs / playerNames when known (from Apollo page cache). */
  teamSlugs?: Array<string | null>;
  source?: "api" | "dom" | "page";
  /** DOM-synced extras (from the content script parser). */
  contestKind?: "arena" | "pro";
  seasonScope?: "in_season" | "classic";
  starCap?: number | null;
  fixtureSlug?: string | null;
  /** Sorare's own lineup UUID when the page exposes it; used to update lineups in place. */
  sorareLineupId?: string | null;
  /** When a page capture was taken (ms). Page captures can go stale if edited elsewhere. */
  detectedAt?: number;
  /** Live rank / score in its leaderboard (`So5Lineup.so5Rankings`, API key only). */
  rank?: number | null;
  score?: number | null;
  /** Lineups in its leaderboard, when the source knows it (page data). */
  totalEntries?: number | null;
  /** Page data only: the Game Week is closed, so rank and score are final. */
  final?: boolean;
  /** Page data only: end of the Game Week (ms). */
  weekEndMs?: number;
}

/** One lineup read from Sorare's own page data (Apollo cache) on a logged-in sorare.com tab. */
export interface PageLineup {
  id: string;
  name: string;
  leaderboardSlug: string;
  leaderboardName: string;
  fixtureSlug: string;
  /** "Game Week 10" */
  fixtureName: string;
  /** Sorare fixture state: "opened" (before cutoff), "started" (live), "closed". */
  fixtureState: string;
  cutOffDate: string | null;
  endDate: string | null;
  cardSlugs: string[];
  playerNames: string[];
  /** Per-starter NBA team slugs aligned with cardSlugs / playerNames when available in Sorare's page cache. */
  teamSlugs?: Array<string | null>;
  rank: number | null;
  liveProjectedRank: number | null;
  score: number | null;
  /** Lineups in that leaderboard. */
  totalEntries: number | null;
  canEdit: boolean;
}

export interface PageLineupSnapshot {
  userSlug: string;
  lineups: PageLineup[];
  scannedAt: number;
}

/** One Pro lineup result kept locally per Game Week for the progress tracker. */
export interface ProProgressRecord {
  lineupId: string;
  fixtureSlug: string;
  leaderboardSlug: string;
  leaderboardName: string;
  rank: number | null;
  score: number | null;
  totalEntries: number | null;
  paidPlaces: number | null;
  cashPlaces: number | null;
  updatedAt: number;
  /** true = Game Week closed, final rank. false = last seen while games ran. Missing = saved before 3.1.4. */
  final?: boolean;
  /** End of the Game Week (ms), when Sorare's page gave it. */
  weekEndMs?: number;
}

export interface LeaderboardBenchmark {
  fixtureSlug: string;
  fixtureName: string;
  leaderboardSlug: string;
  displayName: string;
  format: LineupFormat;
  seasonScope: "in_season" | "classic" | "arena";
  ageScope?: LineupAgeFilter;
  rarity: CardRarity;
  totalEntries: number;
  paidPlaces: number;
  rewardWinRatePct: number;
  paidCutoffScore: number | null;
  top20Score: number | null;
  top5Score: number | null;
  podiumScore: number | null;
  top1Score: number | null;
  podSize?: number;
  /** Ranks paid in cash (MonetaryRewardConfig), live from Sorare's rewardsConfig. */
  cashPlaces?: number;
  /** Score at the last cash rank (closed GW). */
  cashCutoffScore?: number | null;
  /** Best cash prize label, e.g. "$2,000". */
  topCashLabel?: string | null;
  /** Live reward tiers (cumulative ranks) for display. */
  rewardTiers?: LeaderboardRewardTier[];
  /** Set when the scores are a forecast from several closed Game Weeks (see cutoffForecastMath). */
  forecast?: CutoffForecastInfo;
}

/** Live rules, what changed, and the reward line forecast shown in the panel. */
export interface GameDataSnapshot {
  rules: import("./gameRules").GameRules;
  log: Array<{ at: number; fixtureSlug: string | null; changes: import("./gameRules").GameRuleChange[] }>;
  benchmarks: LeaderboardBenchmark[];
  /** NBA games in the coming Game Week. */
  upcomingGames: number | null;
  gameWeeksKnown: number;
}

export interface CutoffForecastInfo {
  /** Closed Game Weeks averaged. */
  gameWeeks: number;
  /** NBA games in the coming Game Week, when known. */
  games: number | null;
  /** Typical miss of the reward line, as a share (0.05 = 5%). */
  errorPct: number;
  low: number | null;
  high: number | null;
}

export type RewardTierKind = "cash" | "essence" | "xp" | "other";

export interface LeaderboardRewardTier {
  fromRank: number;
  toRank: number;
  kind: RewardTierKind;
  label: string;
  /** Numeric USD cash amount for this rank tier (when kind === "cash"). */
  cashUsd?: number;
  /** Numeric Essence quantity for this rank tier (when kind === "essence"). */
  essenceQty?: number;
}

/** One NBA game on the daily slate (ESPN scoreboard, team slugs match Sorare's). */
export interface DailySlateGame {
  id: string;
  tipOffIso: string;
  homeTeamSlug: string;
  awayTeamSlug: string;
  homeAbbr: string;
  awayAbbr: string;
  state: "pre" | "in" | "post";
}

export interface DailyPickerWindow {
  /** Window start (now, or the next reset when today's games already started). */
  startIso: string;
  /** Next 07:00 UTC daily reset after the start. */
  endIso: string;
  games: DailySlateGame[];
  teamSlugs: string[];
  /** True when every game before the next reset has tipped off and this is the next day's picker. */
  rolledToNext?: boolean;
  /** Games of the current picker day that already started (picks for them are locked). */
  lockedGames?: DailySlateGame[];
}

/** ESPN season averages (statistics/byathlete). */
export interface PlayerSeasonStats {
  avgRebounds: number;
  /** Expected minutes: last 3 games and season average (`expectedMinutes`). */
  avgMinutes: number;
  avgPoints: number;
  gamesPlayed: number;
  avgAssists?: number;
  avgSteals?: number;
  avgBlocks?: number;
  avgThreePointersMade?: number;
  avgThreePointersAttempted?: number;
  threePointPct?: number;
  avgFreeThrowsMade?: number;
  freeThrowPct?: number;
  avgFieldGoalsMade?: number;
  fieldGoalPct?: number;
  avgTurnovers?: number;
  /** Season double-doubles / triple-doubles (ESPN `general.doubleDouble` / `tripleDouble`). */
  doubleDoubles?: number;
  tripleDoubles?: number;
}

export interface DailyPickerPool {
  /** ESPN did not answer: the empty window does not mean "no games". */
  slateUnavailable?: boolean;
  /** Every known game around now, so the panel can drop games by the clock without a new request. */
  slateGames?: DailySlateGame[];
  window: DailyPickerWindow;
  /** Active players of the teams in the window (Common stand-ins). */
  rosterCards: GalleryCard[];
  /** ESPN season averages keyed by normalized player name. */
  statsByName?: Record<string, PlayerSeasonStats>;
  fetchedAt: number;
  /** Teams playing in the following daily window (after this picker's reset), for Set Solo timing. */
  laterTeamSlugs?: string[];
  /** Every team's games of the next days (not the Game Week): opponent, rest and betting line per day. */
  dayScheduleByTeam?: Record<string, TeamSlateSchedule>;
  /** Teams whose roster loaded / were requested (not-owned scan). */
  rosterTeamsLoaded?: number;
  rosterTeamsRequested?: number;
  /** Games and stats are here; the slower team rosters are still loading. */
  rosterPending?: boolean;
  /** Why the not-owned roster scan failed, if it did. */
  rosterError?: string;
}

export interface So5FixtureSummary {
  slug: string;
  displayName: string;
  cutOffDate: string;
  endDate: string;
  aasmState: string;
}

export interface TeamGameContext {
  date: string;
  matchup: string;
  impliedTeamTotal: number | null;
  spread: number | null;
  blowoutRisk: boolean;
  isBackToBack: boolean;
  /** Opponent's share of games won, 0..1; null = not known. */
  oppWinPct?: number | null;
}

export interface TeamSlateSchedule {
  teamSlug: string;
  teamName: string;
  abbr: string;
  games: number;
  matchups: string[];
  hasBackToBack: boolean;
  difficultyTag: "EASY" | "NEUTRAL" | "TOUGH";
  dvpByPos?: {
    G: "EASY" | "NEUTRAL" | "TOUGH";
    F: "EASY" | "NEUTRAL" | "TOUGH";
    C: "EASY" | "NEUTRAL" | "TOUGH";
  };
  liveGames?: number;
  completedGames?: number;
  /** Vegas game total (ESPN odds[0].overUnder); null when no line is posted. */
  overUnder?: number | null;
  /** Spread from this team's side (negative = favourite). */
  spread?: number | null;
  /** (overUnder - spread) / 2 for this team. */
  impliedTeamTotal?: number | null;
  /** |spread| large enough that starters risk reduced 4th-quarter minutes. */
  blowoutRisk?: boolean;
  /** Per-game Vegas & B2B context for exact peak-of-GW order statistics. */
  gameContexts?: TeamGameContext[];
  upcomingGames?: number;
  liveClockLabel?: string | null;
}

/** A live daily picker task read from Sorare's missions page. */
export interface RawPickerTaskSnapshot {
  title: string;
  description: string;
  mode: string;
  slug: string;
  picks: number;
  state: string;
  /** Structured Sorare DecisivePlayerPickerTask decisive action keys when exposed in Apollo cache (e.g. ["three_pointers"], ["rebounds"]). */
  decisiveActions?: string[];
  /** Structured numeric stat threshold from DecisivePlayerPickerTask.target when present. */
  statTarget?: number;
  /** Structured overperformance delta from DecisivePlayerPickerTask.overperform.by (default 7). */
  overperformBy?: number;
  /** Number of picks/appearances already submitted for this task (when present in Apollo cache). */
  pickedCount?: number;
  /** Number of owned cards eligible for this picker today (when known from Apollo cache or gallery). */
  eligibleOwnedCount?: number | null;
  /** True when Apollo cache shows the task has submitted picks/lineup or a completed/claimed state. */
  submitted?: boolean;
}

/** A live non-picker daily mission read from Sorare's missions or Set play page. */
export interface RawDailyMissionSnapshot {
  title: string;
  description: string;
  slug: string;
  state: string;
  progress: number | null;
  target: number | null;
  completed: boolean;
}

export interface PickerMissionsSnapshot {
  mode: "pro" | "set";
  tasks: RawPickerTaskSnapshot[];
  /** Non-picker daily missions discovered on the same Sorare page (e.g. Set/Pro daily quests). */
  dailyMissions?: RawDailyMissionSnapshot[];
  /** True when an active Set Daily Solo lineup is detected in Apollo cache on Set Play pages. */
  setSoloSubmitted?: boolean | null;
  scannedAt: number;
}

export type PickerMissionsByMode = Partial<Record<"pro" | "set", PickerMissionsSnapshot>>;

/** Odds of one gameplay tier in one pack slot (`slotGameplayTierOdds`). */
export interface PackTierOdds {
  /** Sorare tier enum, e.g. ROSTER_PLUS. */
  tier: string;
  /** Probability in basis points (450 = 4.5%). */
  basisPoints: number;
}

/** A Set pack from Sorare's shop (public `market.cardPack`). */
export interface SetPackInfo {
  slug: string;
  title: string;
  price: number;
  /** COMMON_GEM or COMMON_ESSENCE. */
  currency: string;
  /** LIVE_TODAY for the daily packs of today's teams; null for the standard packs. */
  category: string | null;
  endDate: string | null;
  cardsCount: number;
  /** Per slot (#1..#4) tier odds. */
  slots: PackTierOdds[][];
  /** Special offer found on the user's Shop page (not a standard or Live Today pack). */
  special?: boolean;
  /** When the extension first saw this special pack (ms). */
  firstSeen?: number | null;
}

/** Private Set shop status read from the user's open sorare.com Shop tab. */
export interface SetShopStatus {
  /** Daily free pack claimed today (`myCommonDailyClaimTask` CLAIMED). */
  dailyPackClaimed: boolean | null;
  /** Bronze+ unlock progress (`boughtPacksCountTask`). */
  bronzePlusProgress: number | null;
  bronzePlusTarget: number | null;
  scannedAt: number;
}

export interface SetPackAdvisorData {
  packs: SetPackInfo[];
  fetchedAt: number;
  error?: string;
  shopStatus: SetShopStatus | null;
}

/** One Set Squad stage as Sorare's page loaded it (`SquadStep`). */
export interface SquadStepSnapshot {
  /** LIVE, CLAIMED, ... */
  state: string;
  target: number;
  totalLineups: number;
  /** `minimumLineupsToStartStep` (the stage counts the squad's best teams, e.g. 3). */
  minimumLineups: number;
  totalScore: number;
  lineupUsers: Array<{ slug: string; nickname: string }>;
}

/** Set Squad data read from the user's open sorare.com Squad page (logged-in, not in the public API). */
export interface SquadSnapshot {
  squadName: string;
  membersCount: number;
  maxMembersCount: number;
  captainSlug: string | null;
  /** Empty until the Squad Members page was opened in that tab. */
  members: Array<{ slug: string; nickname: string }>;
  steps: SquadStepSnapshot[];
  /** Captain's call for the running game day (`Squad.playsCurrentMatchday`). */
  playsCurrentMatchday?: boolean | null;
  /** Start of the following game day on Sorare's Squad board, which dates the captain's call. */
  nextMatchdayAt?: string | null;
  scannedAt: number;
}

/** One step of the Set Solo board (`CareerStep`). */
export interface SetBoardStep {
  /** Sorare's id of the step; two sports can have the same target. */
  id?: string;
  level: number;
  target: number;
  state: string;
  /** Lives of a step (one life = one team). */
  maxLineups: number;
  /** Teams that are not settled yet, the started ones included. */
  pendingLineups: number;
  /** Those of them with a started game. */
  lockedLineups: number;
  /** Lives without a team. */
  remainingLineups: number;
}

/** A Solo team entered on Sorare and not settled yet. */
export interface EnteredSoloTeam {
  id: string;
  cards: Array<{ cardSlug: string; playerSlug: string; gameId: string | null; /** Card bonus, 1.25 = +25%. Null = not on the page. */ bonus: number | null; /** For a card that is not among the loaded ones. */ pictureUrl?: string }>;
}

/** One game with Sorare's score and projection per player slug (without card bonus). */
export interface SetGameScores {
  gameId: string;
  tipOffIso: string;
  state: "pre" | "live" | "done";
  players: Record<string, { score: number; projected: number; didNotPlay?: boolean }>;
}

/** Sorare's projection for each player's next game, by player slug. `day` = US game day. */
export type GameProjections = Record<string, { points: number; day: string }>;

/** Entered Solo teams of the step being played, with the scores of their games. */
export interface SoloLive {
  target: number;
  level: number;
  livesFree: number;
  teams: EnteredSoloTeam[];
  games: Record<string, SetGameScores>;
  readAt: number;
  byLogin: boolean;
}

/** Set Solo board read from an open sorare.com Set page. */
export interface SetBoardSnapshot {
  /** From Sorare with the manager's login, not from an open page. */
  byLogin?: true;
  /** Read on a step's own page, which knows only that step. */
  onlyStep?: true;
  soloSteps: SetBoardStep[];
  /** Unsettled team ids of all steps; missing on readings before 3.1.5-exp6. */
  teamIds?: string[];
  /** Their cards. Only the page of a step has them, so other pages keep the last reading. */
  teams?: EnteredSoloTeam[];
  setEndDate: string | null;
  scannedAt: number;
}

/** Play-or-skip advice for Set Solo and Squad, shown in the panel and on Sorare's Set pages. */
export interface SetPlayCalls {
  solo: import("../calculators/playOrSkipMath").PlayCall | null;
  squad: import("../calculators/playOrSkipMath").PlayCall | null;
  todayGames: number;
  nextLabel: string | null;
  soloTargets: number[] | null;
  /** The one running Set your cards belong to (only its cards are used here); null when unknown. */
  activeSetSlug?: string | null;
  /** Cards in entered Solo teams: Sorare does not offer them for another team. */
  enteredCardSlugs?: string[];
  /** Entered teams by id, once one has started: when a new team is worth more. */
  soloSwaps?: Record<string, import("../calculators/playOrSkipMath").SoloSwap>;
  /** Last game of the Set that counts. */
  setEndMs?: number | null;
  /** When the older of the two boards was read from Sorare. */
  readAt: number;
  computedAt: number;
  /** Made before Sorare's projections were there; they refine it. */
  projectionsPending?: true;
}

/** When ESPN's injury report and schedule were read; null = not available, so do not show zeros. */
export interface NbaFeedStatus {
  injuriesAt: number | null;
  scheduleAt: number | null;
  /** ESPN did not answer for one of the days, so games can be missing. */
  scheduleIncomplete?: boolean;
}

export interface GalleryResult {
  username: string;
  cards: GalleryCard[];
  commonCards: GalleryCard[];
  /** Cards owned according to Sorare, only for a side that could not be loaded completely. */
  partialOf?: { pro?: number; common?: number };
  fixtures: So5FixtureSummary[];
  currentLineups: CurrentLineupEntry[];
  leaderboardBenchmarks?: LeaderboardBenchmark[];
  /** The manager's own lineups read from open sorare.com Lineups tabs (live + upcoming Game Weeks). */
  pageLineups?: PageLineupSnapshot | null;
  injuriesByName: Record<string, InjuryReportEntry>;
  /** Missing on galleries saved before 3.1.2-exp10. */
  nbaFeed?: NbaFeedStatus;
  gamesPerTeam: Record<string, number>;
  scheduleByTeam?: Record<string, TeamSlateSchedule>;
  floorsCurrency?: Currency;
  fxEurToUsd?: number;
  fetchedAt: number;
  /** When Sorare's full card list was last read, per pool. Missing on older saves: use fetchedAt. */
  poolFetchedAt?: Record<GalleryPool, number>;
  fromCache: boolean;
}

/** "set" = Common cards, "pro" = Limited and up. */
export type GalleryPool = "pro" | "set";

/** Whether the saved cards still match what Sorare's own page showed last. */
export interface GalleryLiveStatus {
  username: string;
  /** When something changed on Sorare that the saved cards of this pool do not have yet. */
  changed: Partial<Record<GalleryPool, number>>;
  /** True while the extension will load the change by itself. */
  updating: boolean;
}

/** seal_value = cheapest Instant Buy per player with live Sealing Points, for Vault sealing. */
export type BargainMode = "instant_value" | "primary_instant" | "ending_auctions" | "seal_value";

export type BargainSortBy =
  | "value_score"
  | "l10_desc"
  | "l5_desc"
  | "price_asc"
  | "ending_soon";

export interface BargainListing {
  cardSlug: string;
  assetId: string;
  playerSlug: string;
  playerName: string;
  /** Team printed on the card. */
  teamName: string | null;
  teamSlug?: string | null;
  /** The team the player is on now; null = no team, missing = not known. */
  playerTeamSlug?: string | null;
  pictureUrl?: string | null;
  cardEditionName?: string | null;
  isPrimaryOffer?: boolean;
  isFirstOwnerEligible?: boolean;
  questLabels?: string[];
  advancesCollection?: boolean;
  positions: NbaPosition[];
  rarity: Rarity;
  seasonYear: number;
  inSeasonEligible: boolean;
  l10: number;
  l5: number | null;
  projected: number | null;
  starCost: number;
  starSource?: "live" | "estimated";
  saleType: "instant_buy" | "auction";
  priceCents: number | null;
  currency: Currency;
  endDate: string | null;
  bidsCount: number | null;
  centsPerL10: number | null;
  valueScore: number;
  marketUrl: string;
  /** Live Sealing Points Sorare gives for sealing this card (`Card.sealableFor`, public). */
  sealingPoints?: number | null;
  /** Live NBA games played this season (ESPN feed). `0` marks hiatus/retired/inactive players with stale L10. */
  seasonGamesPlayed?: number | null;
  /** Expected minutes from ESPN (last 3 games and season average). */
  avgMinutes?: number | null;
  /** Live ESPN injury status for the player. */
  injuryStatus?: InjuryStatus;
  /** Short injury detail / note from ESPN feed. */
  injuryDetail?: string | null;
  /** Player age from Sorare GraphQL (used for U23 / Veterans Arena eligibility). */
  playerAge?: number | null;
  /** Sorare next daily fixture projected score (optional). */
  dailyProjected?: number | null;
}

export interface BargainsResult {
  rarity: Rarity;
  mode: BargainMode;
  currency: Currency;
  listings: BargainListing[];
  fetchedAt: number;
  fromCache: boolean;
}

export type AppTheme =
  | "obsidian_gray"
  | "midnight_navy"
  | "court_emerald"
  | "royal_amethyst"
  | "crimson_arena";

export type UiDensity = "cozy" | "compact";

export interface MarketCreditEntry {
  id: string;
  label: string;
  amountCents: number;
  currency: Currency;
  /** Discount percentage cap per purchase (e.g. 50 for 50% credit, 100 for 100% credit). */
  discountPct: number;
  expiresAtMs: number | null;
  /** Sorare credits only apply on Primary Market (Auctions & Primary Instant Buy). */
  eligibleMarket: "primary";
  lockDays: number;
}

/** One December calendar (Set or Pro) as Sorare stores it (`calendarTasksTrack`). */
export interface AdventTrack {
  id: string;
  total: number;
  /** First door not opened yet, starting at 1; null when none is left. */
  nextDoor: number | null;
  /** When that door opens; null = it is open now. */
  nextOpenAtMs: number | null;
  seenAtMs: number;
}

export interface AdventCalendarStatus {
  set?: AdventTrack | null;
  pro?: AdventTrack | null;
}

export interface WalletBalanceInfo {
  cashAmount: number | null;
  cashSymbol: string | null;
  ethAmount: number | null;
  cluesCount: number | null;
  energyAmount?: number | null;
  gemsAmount?: number | null;
  marketCredits?: MarketCreditEntry[];
  xpReserveByRarity?: Partial<Record<Rarity, number>>;
  updatedAt: number | null;
}

export type WatchlistRuleKind =
  | "player"
  | "quest_draft_26"
  | "quest_non_playoffs"
  | "quest_conf_finals"
  | "any_first_owner";

export interface WatchlistEntry {
  id: string;
  kind: WatchlistRuleKind;
  label: string;
  playerSlug?: string;
  rarity: Rarity;
  maxPriceCents: number;
  firstOwnerOnly: boolean;
  createdAt: number;
}

export interface WatchlistAlert {
  id: string;
  ruleId: string;
  ruleLabel: string;
  cardSlug: string;
  playerSlug: string;
  playerName: string;
  rarity: Rarity;
  priceCents: number;
  currency: Currency;
  saleType: "instant_buy" | "auction";
  isPrimaryOffer: boolean;
  marketUrl: string;
  detectedAt: number;
}

export interface UserSettings {
  username: string;
  usernameLockedByUser: boolean;
  sorareApiKey: string;
  apiKeyPromptDismissed: boolean;
  theme: AppTheme;
  density?: UiDensity;
  essenceByRarity: EssenceBalances;
  /** Set (Common) Essence read from Sorare's Set pages; kept apart from Limited Essence. */
  commonEssence?: number;
  walletBalance?: WalletBalanceInfo;
  autoShowInPageWizards?: boolean;
  watchlist?: WatchlistEntry[];
  watchlistAlerts?: WatchlistAlert[];
  currency: Currency;
  selectedRarity: Rarity;
  craftThreshold: number;
  inSeasonOnly: boolean;
  craftReadyOnly: boolean;
  autoOpenOnCraft: boolean;
  autoOpenOnSorare: boolean;
  autoPriceTopN: number;
  projectionSource: ProjectionSource;
  customProjectionsRaw: string;
  milestoneRulesByRarity: Record<Rarity, EssenceMilestoneRule[]>;
  /** Local GW-cutoff reminder (chrome.alarms + notification). */
  cutoffReminderEnabled?: boolean;
  cutoffReminderMinutesBefore?: number;
  /** Master switch for the alert & price tracker. */
  alertsEnabled?: boolean;
  alertPreferences?: AlertPreferences;
  /** Local card tags (Keep / Sell / Core / Trade) keyed by cardSlug. */
  cardTags?: Record<string, CardTag>;
  /** Saved 5-card roster presets in Lineups tab. */
  savedRosters?: SavedRosterPreset[];
  /** Optional Cloudflare Worker base URL for cross-device Cloud Sync. */
  cloudSyncWorkerUrl?: string;
  /** Verified Sorare username linked to cloud sync JWT. */
  cloudSyncUsername?: string;
  /** Immutable Sorare user ID from OAuth2 (slug changes don't lose cloud data). */
  cloudSyncUserId?: string;
  /** ISO timestamp of the last successful Cloud Sync pull or push. */
  cloudLastSyncedAtIso?: string;
  /** Why the last Cloud Sync failed ("" after a good one). */
  cloudSyncError?: string;
  /** Latest GitHub release version dismissed by the user. */
  dismissedUpdateVersion?: string;
  /** Show subtle 25% / 50% / 75% etched milestone lines on the Essence progress tube (default false). */
  showEssenceMilestones?: boolean;
  /** Track daily tasks (Free Daily Pack, Daily Pickers, Set Solo & Daily Missions) in the on-page Dailies bar (default true). */
  trackDailyTasks?: boolean;
  /** Available Energy / XP balance for the Pro Lineups Energy & Level-Up Boost Advisor. */
  energyBalance?: number | null;
  /** Star cost visual style across Lineup & Gallery cards (default "vertical"). */
  starDisplayMode?: StarDisplayMode;
  /** On-page floating launcher dock anchor on sorare.com (default "bottom_center"). */
  launcherPosition?: LauncherPosition;
  /** Render Sorare NBA Essentials overlay badges on sorare.com card tiles (default true). */
  showCardOverlays?: boolean;
  /** Optional profile favorite NBA team slug (e.g. "new-york-knicks") used in Wrapped Finals/rivalry verdicts. */
  favoriteNbaTeamSlug?: string;
}

export type BackgroundRequest =
  | { type: "GET_SETTINGS" }
  | { type: "SAVE_SETTINGS"; settings: Partial<UserSettings> }
  | { type: "GET_DETECTED_USERNAME" }
  | {
      type: "SCAN_COLLECTIONS";
      username: string;
      rarity: Rarity;
      currency: Currency;
      inSeasonOnly: boolean;
      forceRefresh?: boolean;
      cacheOnly?: boolean;
    }
  | {
      type: "PRICE_COLLECTION";
      username: string;
      collectionSlug: string;
      rarity: Rarity;
      currency: Currency;
      inSeasonOnly: boolean;
    }
  | {
      type: "PRICE_TOP_COLLECTIONS";
      username: string;
      collectionSlugs: string[];
      rarity: Rarity;
      currency: Currency;
      inSeasonOnly: boolean;
    }
  | {
      type: "FETCH_CRAFT_POOL";
      rarity: Rarity;
      currency: Currency;
      forceRefresh?: boolean;
    }
  | {
      type: "PRICE_CRAFT_CANDIDATES";
      rarity: Rarity;
      currency: Currency;
      playerSlugs: string[];
    }
  | {
      type: "FETCH_GALLERY_FOR_LINEUPS";
      username: string;
      forceRefresh?: boolean;
      cacheOnly?: boolean;
      scope?: "all" | "pro" | "set";
      /** Started by the panel, not by the player: at most one of these per 2 minutes. */
      automatic?: boolean;
    }
  | {
      type: "FETCH_BARGAINS";
      rarity: Rarity;
      mode: BargainMode;
      currency: Currency;
      forceRefresh?: boolean;
      cacheOnly?: boolean;
    }
  | {
      type: "APPLY_LINEUP_HIGHLIGHT";
      playerNames: string[];
      formatLabel: string;
      projectedTotal: number;
      slots?: Array<{
        slotLabel: string;
        cardSlug: string;
        playerName: string;
        rarity: CardRarity;
        seasonYear: number;
        isCaptain: boolean;
        pictureUrl?: string | null;
        starCost?: number | null;
        projectedPts?: number | null;
        teamSlug?: string | null;
        cardEdition?: string | null;
        powerMultiplier?: number | null;
        skin?: string | null;
        variantName?: string | null;
      }>;
      /** Optional verified Sorare route to open before showing the HUD (Go actions). */
      targetUrl?: string;
      /** Auto-highlight the first resolved slot once the HUD renders. */
      autoHighlightFirst?: boolean;
    }
  | { type: "CANCEL_SCAN" }
  | {
      type: "OPEN_SIDE_PANEL";
      targetTab?: "collections" | "craft" | "lineups" | "bargains" | "gallery";
      targetMode?: "pro" | "set";
      targetSubTab?: "daily" | "solo_squad" | "packs" | "overview" | "upgrades";
    }
  | {
      type: "OPEN_DASHBOARD_TAB";
      targetTab?: "collections" | "craft" | "lineups" | "bargains" | "gallery";
    }
  | {
      type: "PRICE_GALLERY_CARDS";
      username: string;
      rarity: Rarity;
      currency: Currency;
    }
  | {
      type: "DETECTED_WALLET_FROM_CONTENT";
      wallet: Partial<WalletBalanceInfo>;
      energyApproximate?: boolean;
    }
  | { type: "SYNC_DAILIES_FROM_OPEN_TABS" }
  | {
      type: "SORARE_PAGE_CONTEXT";
      url: string;
      isCraftPage: boolean;
      username: string | null;
      syncDailies?: boolean;
    }
  | { type: "RELOAD_EXTENSION" }
  | { type: "OPEN_URL_IN_ACTIVE_TAB"; url: string }
  | { type: "CLEAR_CACHE" }
  | { type: "RUN_WATCHLIST_CHECK" }
  | { type: "RUN_ALERT_CHECK" }
  | { type: "SEND_TEST_ALERT_NOTIFICATION" }
  | { type: "GET_ALERT_FEED" }
  | { type: "GET_DAILY_PICKER_POOL"; refresh?: boolean; withRosters?: boolean }
  | { type: "GET_RECENT_SCORES"; teamSlugs: string[] }
  | { type: "SCAN_SQUAD_ACTIVITY" }
  | { type: "SYNC_PAGE_LINEUPS"; username?: string }
  | { type: "GET_PICKER_MISSIONS" }
  | { type: "GET_SEAL_DEALS"; rarity: Rarity }
  | { type: "SCAN_PICKER_MISSIONS" }
  | { type: "GET_PRO_PROGRESS_HISTORY" }
  | { type: "GET_NBA_FINALS_RESULT"; seasonEndYear: number }
  | { type: "GET_SET_PACK_ADVISOR"; withOdds?: boolean }
  | { type: "SCAN_SET_SHOP_STATUS" }
  | { type: "GET_SET_SHOP"; full?: boolean; refresh?: boolean }
  | { type: "GET_PAGE_PACKS" }
  | { type: "GET_OWNED_PACK"; slug: string; full?: boolean }
  | { type: "GET_SET_COLLECTIONS"; username: string; refresh?: boolean; missing?: "cached" | "nearest" | "all" }
  | { type: "GET_SET_END"; username: string; packs?: string[] }
  | { type: "GET_ACTIVE_SET" }
  | { type: "GET_SQUAD_SNAPSHOT" }
  | { type: "GET_SET_PLAY_CALLS"; /** Game days picked in the panel; the page button uses the last pick. */ timing?: string }
  | { type: "GET_GAME_PROJECTIONS" }
  | { type: "GET_SOLO_LIVE" }
  | { type: "CLEAR_WATCHLIST_ALERTS" }
  | { type: "DETECTED_USERNAME_FROM_CONTENT"; username: string; sourceUrl: string }
  | {
      type: "DETECTED_ESSENCE_FROM_CONTENT";
      /** `common` = Set Essence (read on /series/ pages), never stored as Limited. */
      balances: Partial<EssenceBalances> & { common?: number };
      approximateKeys?: string[];
    }
  | {
      type: "DETECTED_COLLECT_QUESTS_FROM_CONTENT";
      progress: LiveCollectQuestProgress;
    }
  | {
      type: "DETECTED_LINEUPS_FROM_CONTENT";
      lineups: CurrentLineupEntry[];
      /** True when the page shows only some lineups (board pages); merge instead of replace. */
      partial?: boolean;
    }
  | { type: "GET_UPDATE_STATUS"; force?: boolean }
  | { type: "DISMISS_UPDATE"; version: string }
  | { type: "GET_PORTFOLIO_SNAPSHOTS"; username: string }
  | {
      type: "FETCH_PORTFOLIO_PNL";
      username: string;
      rarity: PortfolioRarityScope;
      currency: Currency;
      forceRefresh?: boolean;
      cacheOnly?: boolean;
      priceAllFloors?: boolean;
    }
  | {
      type: "FETCH_PLAYER_PRICE_HISTORY";
      playerSlug: string;
      rarity: Rarity;
      currency: Currency;
      seasonEligibility: SeasonEligibility;
      forceRefresh?: boolean;
    }
  | {
      type: "CLOUD_START_AUTH";
      username: string;
      workerUrl: string;
    }
  | {
      type: "CLOUD_VERIFY_AUTH";
      username: string;
      challengeCode: string;
      workerUrl: string;
    }
  | { type: "CLOUD_DELETE_ACCOUNT" }
  | { type: "CLOUD_LOGOUT" }
  | {
      type: "CLOUD_OAUTH_LOGIN";
      workerUrl?: string;
    }
  | {
      type: "CLOUD_SYNC_NOW";
      workerUrl?: string;
    }
  | {
      type: "SET_CARD_TAG_FROM_CONTENT";
      cardSlug: string;
      tag: CardTag | null;
    }
  | {
      type: "DETECTED_BOOST_COOLDOWN_FROM_CONTENT";
      cardSlug: string;
      cooldownLabel: string;
      expiresAtMs: number;
    }
  | {
      type: "START_SET_SCRAP_HELPER";
      targets: ScrapTargetPlayer[];
      totalCards: number;
      totalEssence: number;
      hasEstimates: boolean;
      targetUrl: string;
    }
  | { type: "GET_SCRAP_ESSENCE_CACHE" }
  | {
      type: "DETECTED_SCRAP_ESSENCE_FROM_CONTENT";
      entries: Record<string, number>;
    }
  | { type: "GET_WRAPPED_ACTIVITY_LEDGER"; username?: string }
  | {
      type: "SYNC_WRAPPED_ACTIVITY";
      username: string;
      currency: Currency;
      forceRefresh?: boolean;
    }
  | {
      type: "RECORD_WRAPPED_SCRAP_EVENT";
      count: number;
      essence: number;
    }
  | {
      /** The player pressed Sorare's Scrap button for exactly these cards. */
      type: "SCRAP_PRESSED_ON_PAGE";
      cardSlugs: string[];
      essence: number;
    }
  | { type: "STAMP_SCRAP_GALLERY_CELLS" }
  | { type: "STAMP_DRAWER_CARD_CELLS" }
  | { type: "SYNC_ACCOUNT_STATE_FROM_TABS" }
  | {
      type: "SORARE_PURCHASE_OR_CLAIM_DETECTED";
      kind: "purchase" | "claim";
      sourceUrl?: string;
    }
  | {
      type: "GET_LIVE_CRAFT_ANALYSIS";
      rarity?: Rarity;
      loadPoolIfMissing?: boolean;
      forceRefreshPool?: boolean;
    }
  | { type: "SCAN_LIVE_CRAFT_STATE" }
  | { type: "GET_SAVED_LIVE_CRAFT_STATE" }
  | { type: "GET_ADVENT_STATUS" }
  | { type: "GET_STORAGE_USAGE" }
  | { type: "RESET_LOCAL_HISTORY" }
  | { type: "GET_GAME_DATA"; refresh?: boolean };

export interface StorageUsageInfo {
  bytesInUse: number;
  quotaBytes: number;
  historyBytes: number;
  cacheBytes: number;
}

export interface ScrapTargetPlayer {
  playerSlug: string;
  playerName: string;
  count: number;
  allowExcessShiny: boolean;
  cardSlugs: string[];
  pictureUuids?: string[];
  estimatedEssence: number;
  hasEstimates: boolean;
}

export type BackgroundResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Countdowns & alert tracker (Features #12, #16)
// ---------------------------------------------------------------------------

export interface CountdownSnapshot {
  /** Cutoff of the next opened Game Week, or null when none is open / parseable. */
  gwCutoffIso: string | null;
  gwRemainingMs: number | null;
  gwFixtureSlug: string | null;
  dailyResetIso: string;
  dailyRemainingMs: number;
}

export type AlertEventKind =
  | "price_surge"
  | "injury_risk"
  | "bargain_match"
  | "gw_cutoff"
  | "daily_reset";

export interface AlertPreferences {
  priceSurgeEnabled: boolean;
  /** Minimum floor rise (%) over the stored baseline that counts as a surge. */
  priceSurgePctThreshold: number;
  injuryRiskEnabled: boolean;
  /** When true, only alert on injury downgrades for players sitting in open/submitted lineups. */
  injuryLineupsOnly?: boolean;
  bargainAlertEnabled: boolean;
  cutoffAlertEnabled: boolean;
  dailyResetAlertEnabled: boolean;
  browserNotificationsEnabled: boolean;
  /** Same event (dedupeKey) is not re-emitted within this window. */
  cooldownMinutes: number;
}

export interface AlertTrackerConfig {
  alertsEnabled: boolean;
  alertPreferences: AlertPreferences;
  cutoffReminderEnabled?: boolean;
  cutoffReminderMinutesBefore?: number;
}

export interface PriceBaselineRecord {
  cardSlug: string;
  playerSlug: string;
  playerName: string;
  currency: Currency;
  /** Lowest price of the last 7 days. */
  baselineFloorCents: number;
  /** Lowest price per UTC day (YYYY-MM-DD), oldest first, at most 7 days back. */
  dailyLows?: Array<{ date: string; cents: number }>;
  recordedAtMs: number;
  updatedAtMs: number;
}

export interface TrackedAlertEvent {
  id: string;
  dedupeKey: string;
  kind: AlertEventKind;
  title: string;
  message: string;
  cardSlug?: string;
  playerSlug?: string;
  playerName?: string;
  lineupIds?: string[];
  pctChange?: number;
  baselineCents?: number;
  currentCents?: number;
  previousStatus?: InjuryStatus;
  currentStatus?: InjuryStatus;
  targetUrl?: string;
  createdAtMs: number;
  notifyBrowser: boolean;
}

export interface AlertEvaluationInputs {
  cards: GalleryCard[];
  currentLineups: CurrentLineupEntry[];
  previousInjuriesByName: Record<string, InjuryReportEntry>;
  currentInjuriesByName: Record<string, InjuryReportEntry>;
  /** Team slug -> games count in the active Game Week slate (for 0G pre-lock health check). */
  gamesPerTeam?: Record<string, number>;
  bargainListings: BargainListing[];
  watchlist: WatchlistEntry[];
  fixtures: So5FixtureSummary[];
  /** dedupeKey -> last emitted time (ms). */
  lastAlertAtByKey: Record<string, number>;
}

// ---------------------------------------------------------------------------
// Update checker, Portfolio P&L, Wrapped, Card Tags & Cloud Sync (v2.7.5-exp18)
// ---------------------------------------------------------------------------

export interface UpdateCheckState {
  currentVersion: string;
  latestVersion: string | null;
  releaseUrl: string | null;
  releaseName: string | null;
  publishedAt: string | null;
  updateAvailable: boolean;
  dismissedVersion: string | null;
  checkedAtMs: number | null;
}

export type PortfolioRarityScope = Rarity | "all";
export type PortfolioTimeRange = "24h" | "day" | "week" | "month" | "year" | "all";
/** Sorare sells this season's cards and older cards at very different prices. */
export type SeasonEligibility = "IN_SEASON" | "CLASSIC";

export interface PortfolioSnapshot {
  /** YYYY-MM-DD (UTC) */
  date: string;
  /** Optional intraday or period bucket key (e.g. YYYY-MM-DDTHH for hourly retention). */
  bucketKey?: string;
  totalFloorCents: number;
  cardCount: number;
  pricedCardCount: number;
  rarity: PortfolioRarityScope;
  currency: Currency;
  capturedAtMs: number;
  /** Lowercase manager name. Missing on dots saved before 3.1.4. */
  username?: string;
  /**
   * Price change since the dot before this one, only for cards that had a price both times.
   * Missing on the first dot and on dots saved before 3.1.4.
   */
  priceChangeCents?: number;
}

export type CardAcquisitionType =
  | "auction"
  | "instant_buy"
  | "trade"
  | "reward"
  | "craft"
  | "unknown";

export interface CardOwnershipRecord {
  cardSlug: string;
  playerSlug: string;
  playerName: string;
  teamSlug: string | null;
  rarity: CardRarity;
  seasonYear: number;
  acquiredAtMs: number | null;
  acquiredPriceCents: number | null;
  acquisitionType: CardAcquisitionType;
  currentFloorCents: number | null;
  currency: Currency;
  /** When Sorare last answered for this card's ownership history. Missing = ask again if unknown. */
  historyCheckedAtMs?: number;
  /** Same meaning as on `GalleryCard`. */
  floorCheckedAtMs?: number;
  floorSeenAtMs?: number;
  floorIsOwnListing?: boolean;
}

export interface PlayerPricePoint {
  date: string;
  timestampMs: number;
  priceCents: number;
  currency: Currency;
  source?: string;
}

export type AccountDealKind =
  | "sale"
  | "secondary_buy"
  | "primary_buy"
  | "auction_win"
  | "trade";

export interface AccountDealRecord {
  id: string;
  kind: AccountDealKind;
  cardSlug: string;
  playerName: string;
  rarity: CardRarity;
  cardCount: number;
  priceCents: number;
  currency: Currency;
  occurredAtMs: number;
}

export interface AccountCashFlowSummary {
  depositedCents: number;
  depositCount: number;
  withdrawnCents: number;
  withdrawalCount: number;
  rewardsCents: number;
  rewardCount: number;
  feesCents: number;
  feeCount: number;
  currency: Currency;
  source: "oauth" | "api_key" | "unavailable";
  /** True when Sorare had more entries than the sync reads. */
  truncated?: boolean;
  syncedAtMs: number;
}

export interface PortfolioPnlResult {
  username: string;
  rarity: PortfolioRarityScope;
  currency: Currency;
  records: CardOwnershipRecord[];
  scannedCards: number;
  totalGalleryCardsInScope?: number;
  accountCreatedAtMs?: number | null;
  sales?: WrappedSaleRecord[];
  deals?: AccountDealRecord[];
  tradesTruncated?: boolean;
  cashFlow?: AccountCashFlowSummary | null;
  updatedGallery?: GalleryResult | null;
  hasSyncedHistory?: boolean;
  lastSyncedAtMs?: number | null;
  fxEurToUsd?: number;
  fetchedAtMs: number;
}

export type WrappedMode = "regular_season" | "playoffs" | "year_end";

export interface WrappedSaleRecord {
  id: string;
  cardSlug: string;
  playerName: string;
  rarity: CardRarity;
  priceCents: number;
  currency: Currency;
  soldAtMs: number;
}

export interface WrappedEssenceDeltaEvent {
  timestampMs: number;
  rarity: CardRarity;
  delta: number;
  source: "balance_sync" | "scrap" | "reward" | "activity";
}

export interface WrappedXpSnapshot {
  cardSlug: string;
  playerSlug: string;
  playerName: string;
  rarity: CardRarity;
  initialXp: number;
  latestXp: number;
  latestGrade: number;
  firstSeenMs: number;
  updatedAtMs: number;
}

export interface WrappedSquadStageRecord {
  key: string;
  squadName: string;
  target: number;
  state: string;
  minimumLineups: number;
  myRank: number | null;
  carriedStage: boolean;
  recordedAtMs: number;
}

export interface WrappedSoloRecord {
  highestLevel: number;
  highestTarget: number;
  stagesWon: number;
  updatedAtMs: number;
}

export interface WrappedScrapEvent {
  timestampMs: number;
  count: number;
  essence: number;
}

export interface WrappedActivityLedger {
  username: string;
  lastSyncedAtMs: number | null;
  syncedWithAuth: "oauth" | "api_key" | "public" | "local";
  acquisitions: CardOwnershipRecord[];
  sales: WrappedSaleRecord[];
  deals?: AccountDealRecord[];
  tradesTruncated?: boolean;
  cashFlow?: AccountCashFlowSummary | null;
  accountCreatedAtMs?: number | null;
  essenceEarnedEvents: WrappedEssenceDeltaEvent[];
  lastEssenceByRarity?: Partial<Record<CardRarity, number>>;
  xpSnapshots: Record<string, WrappedXpSnapshot>;
  squadStages: WrappedSquadStageRecord[];
  soloRecord: WrappedSoloRecord | null;
  scrapEvents: WrappedScrapEvent[];
}

export type CardTag = "keep" | "sell" | "core" | "trade";

export type StarDisplayMode =
  | "vertical"
  | "constellation"
  | "number_star"
  | "both"
  | "number_only";

export type LauncherPosition =
  | "bottom_left"
  | "bottom_center"
  | "bottom_right"
  | "top_center"
  | "middle_left"
  | "middle_right"
  | "top_bar";

export interface SavedRosterPreset {
  id: string;
  name: string;
  formatLabel: string;
  cardSlugs: string[];
  playerNames: string[];
  projectedTotal: number;
  createdAtMs: number;
}

export interface CloudAuthChallenge {
  username: string;
  challengeCode: string;
  expiresAtIso: string;
}

export interface CloudAuthVerifyResult {
  username: string;
  verified: boolean;
}

export interface CloudSyncPreferences {
  theme?: AppTheme;
  density?: "cozy" | "compact";
  currency?: Currency;
  starDisplayMode?: StarDisplayMode;
  launcherPosition?: LauncherPosition;
  showCardOverlays?: boolean;
  showEssenceMilestones?: boolean;
  trackDailyTasks?: boolean;
  autoOpenOnCraft?: boolean;
  autoOpenOnSorare?: boolean;
  cutoffReminderEnabled?: boolean;
  cutoffReminderMinutesBefore?: number;
  alertsEnabled?: boolean;
}

export interface CloudSyncStatePayload {
  username: string;
  userId?: string;
  tags: Record<string, CardTag>;
  preferences: CloudSyncPreferences;
  savedRosters: SavedRosterPreset[];
  proProgressHistory: ProProgressRecord[];
  updatedAtIso: string | null;
}

export interface CloudOAuthLoginResult {
  username: string;
  userId: string;
  nickname?: string;
  verified: boolean;
  restored?: {
    tags: number;
    rosters: number;
    progress: number;
  };
}
