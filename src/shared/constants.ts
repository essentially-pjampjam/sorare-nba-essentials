import {
  buildArenaOngoingUrl,
  buildProPlayUrl,
  buildSetPlayUrl,
  SORARE_NBA_CARD_URL,
  SORARE_NBA_MARKET_URL,
} from "./routes";
import type {
  AppTheme,
  CardQualityTier,
  EssenceMilestoneRule,
  LiveCraftClueType,
  LiveCraftDrawType,
  NbaConference,
  NbaDivision,
  NbaGameplayTier,
  NbaPosition,
  Rarity,
  UserSettings,
} from "./types";

export const SORARE_GRAPHQL_URL = "https://api.sorare.com/graphql";
export const GITHUB_REPO_SLUG = "essentially-pjampjam/sorare-nba-essentials";
export const GITHUB_RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_REPO_SLUG}/releases/latest`;
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO_SLUG}/releases`;
export { SORARE_NBA_CARD_URL, SORARE_NBA_MARKET_URL };

/**
 * Dynamically resolves the active Sorare NBA season start year (e.g. 2026 for 2026-27,
 * advancing each October when the new NBA season tips off, with 2026 as floor).
 */
export function getActiveNbaSeasonYear(now: Date = new Date()): number {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const computed = month >= 10 ? year : year - 1;
  return Math.max(2026, computed);
}

export function formatCardSeasonLabel(
  seasonYear: number,
  inSeasonEligible?: boolean,
): string {
  if (inSeasonEligible) {
    const nextShort = String((seasonYear + 1) % 100).padStart(2, "0");
    return `${seasonYear % 100}-${nextShort}`;
  }
  return String(seasonYear);
}

export const RESERVED_USER_SLUGS: ReadonlySet<string> = new Set([
  "nba",
  "football",
  "mlb",
  "baseball",
  "market",
  "cards",
  "club",
  "my-club",
  "my-cards",
  "my-sorare",
  "play",
  "rewards",
  "lobby",
  "invite",
  "settings",
  "help",
  "terms",
  "privacy",
  "auth",
  "login",
  "signup",
  "craft",
  "card-factory",
  "essence",
  "collections",
  "common",
  "limited",
  "rare",
  "super-rare",
  "super_rare",
  "unique",
  "custom",
  "lineups",
  "pro",
  "set",
  "arcade",
  "series",
  "squad",
  "boards",
  "cash",
  "prev",
  "ongoing",
  "leaderboards",
  "gameplay",
  "daily",
  "following",
  "search",
  "scores",
  "missions",
  "arena",
  "classic",
  "divination",
  "rookie",
  "special",
  "all",
  "packs",
  "vault",
  "shop",
  "notifications",
]);

export const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const MAX_REQUESTS_PER_MINUTE = 12; // Safe public cap while sorare.com shares your IP
export const MIN_REQUEST_SPACING_MS = 950;
export const OAUTH_MODE_REQUESTS_PER_MINUTE = 36; // Authenticated OAuth Bearer cap (under Sorare's 60/min limit)
export const OAUTH_MODE_SPACING_MS = 350;
export const FAST_MODE_REQUESTS_PER_MINUTE = 45; // Unlocked when user supplies their own Sorare APIKEY
export const FAST_MODE_SPACING_MS = 220;
export const COOLDOWN_429_MS = 65_000;
export const CRAFT_THRESHOLD_DEFAULT = 1000;
export const AUTO_PRICE_TOP_N = 0;

export const QUALITY_TIERS: CardQualityTier[] = [
  "TIER_0",
  "TIER_1",
  "TIER_2",
  "TIER_3",
  "TIER_4",
  "TIER_5",
];

export const QUALITY_TIER_META: Record<
  CardQualityTier,
  { label: string; shortLabel: string; rank: number; badgeClass: string }
> = {
  TIER_0: {
    label: "Tier 0 (Star / Icon)",
    shortLabel: "T0",
    rank: 0,
    badgeClass: "border-amber-400/50 bg-amber-400/20 text-amber-200",
  },
  TIER_1: {
    label: "Tier 1 (Star)",
    shortLabel: "T1",
    rank: 1,
    badgeClass: "border-emerald-400/45 bg-emerald-500/15 text-emerald-200",
  },
  TIER_2: {
    label: "Tier 2 (Key)",
    shortLabel: "T2",
    rank: 2,
    badgeClass: "border-sky-400/45 bg-sky-500/15 text-sky-200",
  },
  TIER_3: {
    label: "Tier 3 (Roster+)",
    shortLabel: "T3",
    rank: 3,
    badgeClass: "border-indigo-400/40 bg-indigo-500/15 text-indigo-200",
  },
  TIER_4: {
    label: "Tier 4 (Roster)",
    shortLabel: "T4",
    rank: 4,
    badgeClass: "border-slate-600 bg-slate-800/70 text-slate-300",
  },
  TIER_5: {
    label: "Tier 5 (Reserve)",
    shortLabel: "T5",
    rank: 5,
    badgeClass: "border-slate-700 bg-slate-900 text-slate-400",
  },
};

export const NBA_POSITION_LABELS: Record<NbaPosition, string> = {
  basketball_guard: "G",
  basketball_forward: "F",
  basketball_center: "C",
};

export const NBA_TEAM_CONFERENCE: Record<string, NbaConference> = {
  "atlanta-hawks": "EAST",
  "boston-celtics": "EAST",
  "brooklyn-nets": "EAST",
  "charlotte-hornets": "EAST",
  "chicago-bulls": "EAST",
  "cleveland-cavaliers": "EAST",
  "detroit-pistons": "EAST",
  "indiana-pacers": "EAST",
  "miami-heat": "EAST",
  "milwaukee-bucks": "EAST",
  "new-york-knicks": "EAST",
  "orlando-magic": "EAST",
  "philadelphia-76ers": "EAST",
  "toronto-raptors": "EAST",
  "washington-wizards": "EAST",
  "dallas-mavericks": "WEST",
  "denver-nuggets": "WEST",
  "golden-state-warriors": "WEST",
  "houston-rockets": "WEST",
  "la-clippers": "WEST",
  "los-angeles-clippers": "WEST",
  "los-angeles-lakers": "WEST",
  "memphis-grizzlies": "WEST",
  "minnesota-timberwolves": "WEST",
  "new-orleans-pelicans": "WEST",
  "oklahoma-city-thunder": "WEST",
  "phoenix-suns": "WEST",
  "portland-trail-blazers": "WEST",
  "sacramento-kings": "WEST",
  "san-antonio-spurs": "WEST",
  "utah-jazz": "WEST",
};

export const NBA_DIVISIONS: NbaDivision[] = [
  "ATLANTIC",
  "CENTRAL",
  "SOUTHEAST",
  "NORTHWEST",
  "PACIFIC",
  "SOUTHWEST",
];

export const NBA_DIVISION_LABELS: Record<NbaDivision, string> = {
  ATLANTIC: "Atlantic",
  CENTRAL: "Central",
  SOUTHEAST: "Southeast",
  NORTHWEST: "Northwest",
  PACIFIC: "Pacific",
  SOUTHWEST: "Southwest",
};

export const NBA_TEAM_DIVISION: Record<string, NbaDivision> = {
  "boston-celtics": "ATLANTIC",
  "brooklyn-nets": "ATLANTIC",
  "new-york-knicks": "ATLANTIC",
  "philadelphia-76ers": "ATLANTIC",
  "toronto-raptors": "ATLANTIC",
  "chicago-bulls": "CENTRAL",
  "cleveland-cavaliers": "CENTRAL",
  "detroit-pistons": "CENTRAL",
  "indiana-pacers": "CENTRAL",
  "milwaukee-bucks": "CENTRAL",
  "atlanta-hawks": "SOUTHEAST",
  "charlotte-hornets": "SOUTHEAST",
  "miami-heat": "SOUTHEAST",
  "orlando-magic": "SOUTHEAST",
  "washington-wizards": "SOUTHEAST",
  "denver-nuggets": "NORTHWEST",
  "minnesota-timberwolves": "NORTHWEST",
  "oklahoma-city-thunder": "NORTHWEST",
  "portland-trail-blazers": "NORTHWEST",
  "utah-jazz": "NORTHWEST",
  "golden-state-warriors": "PACIFIC",
  "la-clippers": "PACIFIC",
  "los-angeles-clippers": "PACIFIC",
  "los-angeles-lakers": "PACIFIC",
  "phoenix-suns": "PACIFIC",
  "sacramento-kings": "PACIFIC",
  "dallas-mavericks": "SOUTHWEST",
  "houston-rockets": "SOUTHWEST",
  "memphis-grizzlies": "SOUTHWEST",
  "new-orleans-pelicans": "SOUTHWEST",
  "san-antonio-spurs": "SOUTHWEST",
};

export const NBA_TEAM_META: Record<string, { abbr: string; color: string }> = {
  "atlanta-hawks": { abbr: "ATL", color: "#E03A3E" },
  "boston-celtics": { abbr: "BOS", color: "#008348" },
  "brooklyn-nets": { abbr: "BKN", color: "#94A3B8" },
  "charlotte-hornets": { abbr: "CHA", color: "#00788C" },
  "chicago-bulls": { abbr: "CHI", color: "#CE1141" },
  "cleveland-cavaliers": { abbr: "CLE", color: "#860038" },
  "dallas-mavericks": { abbr: "DAL", color: "#00538C" },
  "denver-nuggets": { abbr: "DEN", color: "#FEC524" },
  "detroit-pistons": { abbr: "DET", color: "#C8102E" },
  "golden-state-warriors": { abbr: "GSW", color: "#1D428A" },
  "houston-rockets": { abbr: "HOU", color: "#CE1141" },
  "indiana-pacers": { abbr: "IND", color: "#FDBB30" },
  "la-clippers": { abbr: "LAC", color: "#C8102E" },
  "los-angeles-clippers": { abbr: "LAC", color: "#C8102E" },
  "los-angeles-lakers": { abbr: "LAL", color: "#552583" },
  "memphis-grizzlies": { abbr: "MEM", color: "#5D76A9" },
  "miami-heat": { abbr: "MIA", color: "#98002E" },
  "milwaukee-bucks": { abbr: "MIL", color: "#00471B" },
  "minnesota-timberwolves": { abbr: "MIN", color: "#236192" },
  "new-orleans-pelicans": { abbr: "NOP", color: "#0C2340" },
  "new-york-knicks": { abbr: "NYK", color: "#F58426" },
  "oklahoma-city-thunder": { abbr: "OKC", color: "#007AC1" },
  "orlando-magic": { abbr: "ORL", color: "#0077C0" },
  "philadelphia-76ers": { abbr: "PHI", color: "#006BB6" },
  "phoenix-suns": { abbr: "PHX", color: "#E56020" },
  "portland-trail-blazers": { abbr: "POR", color: "#E03A3E" },
  "sacramento-kings": { abbr: "SAC", color: "#5A2D81" },
  "san-antonio-spurs": { abbr: "SAS", color: "#94A3B8" },
  "toronto-raptors": { abbr: "TOR", color: "#CE1141" },
  "utah-jazz": { abbr: "UTA", color: "#4E2A84" },
  "washington-wizards": { abbr: "WAS", color: "#002B5C" },
};

export const NBA_26_CONF_FINALS_TEAMS = new Set<string>([
  "oklahoma-city-thunder",
  "san-antonio-spurs",
  "cleveland-cavaliers",
  "new-york-knicks",
]);

/** 2025-26 Playoff teams (excluding the 4 Conference Finals teams above) */
export const NBA_26_PLAYOFF_TEAMS = new Set<string>([
  "detroit-pistons",
  "boston-celtics",
  "orlando-magic",
  "philadelphia-76ers",
  "atlanta-hawks",
  "toronto-raptors",
  "denver-nuggets",
  "phoenix-suns",
  "minnesota-timberwolves",
  "los-angeles-lakers",
  "houston-rockets",
  "portland-trail-blazers",
]);

/** Exact 30 prospects eligible for Sorare's Draft 26' League Quest */
export const NBA_26_DRAFT_TOP_30_SLUGS: ReadonlySet<string> = new Set<string>([
  "ebuka-okorie-20070410",
  "karim-lopez-20070412",
  "zuby-ejiofor-20040420",
  "allen-graves-20060728",
  "christian-anderson-jr-20060402",
  "hannes-steinbach-20060501",
  "labaron-philon-jr-20051124",
  "chris-cenac-jr-20070201",
  "alex-karaban-20021111",
  "joshua-jefferson-20031121",
  "aday-mara-20050407",
  "aj-dybantsa-20070129",
  "bennett-stirtz-20031003",
  "brayden-burries-20050918",
  "caleb-wilson-20060718",
  "cameron-boozer-20070718",
  "cameron-carr-20041121",
  "dailyn-swain-20050715",
  "darius-acuff-20061116",
  "darryn-peterson-20070117",
  "jayden-quaintance-20070711",
  "keaton-wagler-20070203",
  "kingston-flemings-20070103",
  "koa-peat-20070120",
  "mikel-brown-20060403",
  "morez-johnson-20060125",
  "nate-ament-20061210",
  "sergio-de-larrea-20051104",
  "tarris-reed-jr-20030805",
  "yaxel-lendeborg-20020930",
]);

export const RARITIES: Rarity[] = ["limited", "rare", "super_rare", "unique"];

export const RARITY_META: Record<
  Rarity,
  { label: string; shortLabel: string; badgeClass: string; accentClass: string; ringClass: string }
> = {
  limited: {
    label: "Limited",
    shortLabel: "LIM",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/35",
    accentClass: "text-amber-400",
    ringClass: "border-amber-500/50",
  },
  rare: {
    label: "Rare",
    shortLabel: "RAR",
    badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/35",
    accentClass: "text-rose-400",
    ringClass: "border-rose-500/50",
  },
  super_rare: {
    label: "Super Rare",
    shortLabel: "SR",
    badgeClass: "bg-sky-500/15 text-sky-300 border-sky-500/35",
    accentClass: "text-sky-400",
    ringClass: "border-sky-500/50",
  },
  unique: {
    label: "Unique",
    shortLabel: "UNQ",
    badgeClass: "bg-violet-500/15 text-violet-300 border-violet-500/35",
    accentClass: "text-violet-400",
    ringClass: "border-violet-500/50",
  },
};

/**
 * Optional custom Team Collection Essence milestone rules per rarity.
 * Empty by default because Sorare NBA 2026-27 Team Collections award Lineup Scoring
 * Bonus % (+1% to +5%) and +2,000E only upon Full Collection (tracked in League Quests).
 * Pre-2.6.4 untouched preset IDs are listed in LEGACY_TEAM_PRESET_RULE_IDS for migration.
 */
export const LEGACY_TEAM_PRESET_RULE_IDS: ReadonlySet<string> = new Set([
  "lim-5",
  "lim-10",
  "lim-15",
  "rar-5",
  "rar-10",
  "rar-15",
  "sr-3",
  "sr-6",
  "sr-10",
  "unq-2",
  "unq-5",
  "unq-8",
]);

export const DEFAULT_MILESTONE_RULES: Record<Rarity, EssenceMilestoneRule[]> = {
  limited: [],
  rare: [],
  super_rare: [],
  unique: [],
};

export const APP_THEMES: Array<{
  id: AppTheme;
  label: string;
  swatch: string;
  surfaceSwatch: string;
  accentSwatch: string;
  description: string;
}> = [
  {
    id: "obsidian_gray",
    label: "Obsidian Gray (Default)",
    swatch: "#17191d",
    surfaceSwatch: "#242730",
    accentSwatch: "#eab308",
    description: "Deep matte dark charcoal with subtle gold glow",
  },
  {
    id: "midnight_navy",
    label: "Midnight Navy",
    swatch: "#0f1e3a",
    surfaceSwatch: "#182d54",
    accentSwatch: "#38bdf8",
    description: "Electric slate blue with cool cyan highlights",
  },
  {
    id: "court_emerald",
    label: "Court Emerald",
    swatch: "#0d291e",
    surfaceSwatch: "#143d2c",
    accentSwatch: "#10b981",
    description: "Deep pine with vivid hardwood emerald glow",
  },
  {
    id: "royal_amethyst",
    label: "Amethyst Noir",
    swatch: "#221338",
    surfaceSwatch: "#311b52",
    accentSwatch: "#a855f7",
    description: "Rich indigo-violet with spotlight accents",
  },
  {
    id: "crimson_arena",
    label: "Arena Crimson",
    swatch: "#301119",
    surfaceSwatch: "#451724",
    accentSwatch: "#f43f5e",
    description: "NBA crimson velvet with bold ember highlights",
  },
];

export const DEFAULT_SETTINGS: UserSettings = {
  username: "",
  usernameLockedByUser: false,
  sorareApiKey: "",
  apiKeyPromptDismissed: false,
  theme: "obsidian_gray",
  density: "cozy",
  essenceByRarity: {
    limited: 0,
    rare: 0,
    super_rare: 0,
    unique: 0,
  },
  walletBalance: {
    cashAmount: null,
    cashSymbol: "€",
    ethAmount: null,
    cluesCount: null,
    energyAmount: null,
    updatedAt: null,
  },
  energyBalance: null,
  starDisplayMode: "vertical",
  launcherPosition: "bottom_left",
  showCardOverlays: true,
  autoShowInPageWizards: true,
  showEssenceMilestones: false,
  trackDailyTasks: true,
  watchlist: [],
  watchlistAlerts: [],
  currency: "USD",
  selectedRarity: "limited",
  craftThreshold: CRAFT_THRESHOLD_DEFAULT,
  inSeasonOnly: true,
  craftReadyOnly: false,
  autoOpenOnCraft: true,
  autoOpenOnSorare: false,
  autoPriceTopN: AUTO_PRICE_TOP_N,
  projectionSource: "pjampjam_ref",
  customProjectionsRaw: "",
  milestoneRulesByRarity: DEFAULT_MILESTONE_RULES,
};

export const SORARE_OAUTH_CLIENT_ID =
  "Qn1aUypGLLagS1id6iIgPGqXbUdc1SXgLpGMpzp6Xl8";
export const SORARE_OAUTH_AUTHORIZE_URL = "https://sorare.com/oauth/authorize";
export const SORARE_OAUTH_CALLBACK_PATH = "sorare-callback";
export const DEFAULT_CLOUD_SYNC_WORKER_URL =
  "https://sorare-nba-essentials-tags.pps-essentials.workers.dev";

export interface LeagueEssenceMissionDef {
  id: string;
  name: string;
  description: string;
  nextStepTarget: number;
  essenceReward: number;
  firstOwnerOnly: boolean;
  /** Optional team slugs restricting eligibility (e.g. Conference Finals teams) */
  eligibleTeamSlugs?: string[];
}

export const LEAGUE_ESSENCE_MISSIONS: LeagueEssenceMissionDef[] = [
  {
    id: "draft-26",
    name: "Draft 26'",
    description: "Collect first-owner cards from the top 30 of this season's draft.",
    nextStepTarget: 5,
    essenceReward: 500,
    firstOwnerOnly: true,
  },
  {
    id: "non-playoffs-26",
    name: "26' Non Playoffs",
    description: "First-owner players from teams outside the 26' NBA Playoffs.",
    nextStepTarget: 10,
    essenceReward: 1000,
    firstOwnerOnly: true,
  },
  {
    id: "conf-finals-26",
    name: "26' Conference Finals",
    description: "First-owner players from OKC, SAS, CLE & NYK.",
    nextStepTarget: 10,
    essenceReward: 500,
    firstOwnerOnly: true,
    eligibleTeamSlugs: [
      "oklahoma-city-thunder",
      "san-antonio-spurs",
      "cleveland-cavaliers",
      "new-york-knicks",
    ],
  },
  {
    id: "playoffs-26",
    name: "26' Playoffs",
    description: "First-owner players from 26' Playoff teams (Conf Finals excl.).",
    nextStepTarget: 12,
    essenceReward: 500,
    firstOwnerOnly: true,
  },
  {
    id: "full-collection",
    name: "Full Collection",
    description: "Collect all available players in a single NBA team.",
    nextStepTarget: 1,
    essenceReward: 2000,
    firstOwnerOnly: false,
  },
];

export const ESSENCE_EARNING_SOURCES = [
  {
    id: "league-missions",
    label: "League Collect Missions",
    detail: "Draft 26', Playoffs, Non-Playoffs, Conf Finals, Full Team (First-Owner)",
  },
  {
    id: "team-collections",
    label: "Team Collections",
    detail: "Up to 5% Lineup Bonus + Full Collection (+2,000E)",
  },
  {
    id: "set-career-board",
    label: "Set Solo (Arcade) & Missions",
    detail: "16★ cap Solo stages, Squad boards & daily tasks",
  },
  {
    id: "pro-leaderboards",
    label: "Pro & Arena Leaderboards",
    detail: "Champion 16★, Contender 11★ & Arena Rooms",
  },
  {
    id: "scrap-duplicates",
    label: "Card Scrapping",
    detail: "Scrap spare / duplicate Set cards directly for Essence",
  },
];

export const LINEUP_FORMAT_TARGETS: Record<
  import("./types").LineupFormat,
  { essenceTarget: number; tier1Target: number; podiumTarget: number }
> = {
  champion_16: { essenceTarget: 175, tier1Target: 215, podiumTarget: 255 },
  contender_11: { essenceTarget: 105, tier1Target: 130, podiumTarget: 155 },
  arena_champion_15: { essenceTarget: 165, tier1Target: 200, podiumTarget: 240 },
  arena_contender_12: { essenceTarget: 115, tier1Target: 140, podiumTarget: 170 },
  daily_120_mvp: { essenceTarget: 135, tier1Target: 165, podiumTarget: 195 },
  uncapped: { essenceTarget: 205, tier1Target: 245, podiumTarget: 280 },
};

export interface CompetitionRoomInfo {
  id: string;
  group: "Pro Bi-Weekly" | "Pro Arena" | "Set / Arcade";
  name: string;
  capLabel: string;
  eligibility: string;
  /** Short live rules line (docs/SORARE_FACTS.md). */
  rulesSummary?: string;
  url: string;
  maxEntries?: number;
  lineupsUrl?: string;
}

export const COMPETITION_ENTRY_LIMITS = {
  proInSeasonMaxEntries: 5,
  arenaCashMaxEntries: 5,
  // Live 2026-11-19: Classic Limited boards show "0 SET / 3" (docs/SORARE_FACTS.md).
  // Rare / Super Rare / Unique values are from the handoff spec, not yet live-verified.
  proClassicMaxEntriesByRarity: {
    limited: 3,
    rare: 4,
    super_rare: 2,
    unique: 2,
  },
  hotStreakMaxEntries: 3,
  squadBestLineupsCounted: 3,
  arenaPodSize: 10,
} as const;

export const SET_ARCADE_RULES = {
  livesPerRun: 4,
  collectionBonusPctMax: 5,
  editionBoostPct: {
    standard: 0,
    shiny: 5,
    holo: 10,
    shinySpecial: 15,
    holoSpecial: 20,
    legendary: 30,
  },
  dailyPickerMinScore: 20,
  dailyPickerL10Offset: 7,
  squadSalaryCap: 120,
  squadMvpFree: true,
  hotStreakDefaultTargetPts: 150,
  duplicateScrapReward: "Essence",
  cardTiers: ["TIER_0", "TIER_1", "TIER_2", "TIER_3", "TIER_4", "TIER_5"] as const,
} as const;

/**
 * Live Sorare NBA competitions (checked 2026-11-19 with the user's screenshots and the live site,
 * docs/SORARE_FACTS.md). M3+ reads rules live where the API allows; this is the display copy.
 */
export const NBA_COMPETITION_DIRECTORY: CompetitionRoomInfo[] = [
  {
    id: "pro-in-season-champ",
    group: "Pro Bi-Weekly",
    name: "In-Season Champion",
    capLabel: "16★ Cap • Up to 5",
    eligibility:
      "Min 4 In-Season (2026-27) cards, max 4 per NBA team, Rare cards +10% • Up to 5 entries (0 SET / 5) • Hot Streak: Limited 240+ pts -> $5",
    rulesSummary: "16★ Cap • Min 4 In-Season • Up to 5 entries",
    url: buildProPlayUrl(),
    maxEntries: COMPETITION_ENTRY_LIMITS.proInSeasonMaxEntries,
  },
  {
    id: "pro-in-season-cont",
    group: "Pro Bi-Weekly",
    name: "In-Season Contender",
    capLabel: "11★ Cap • Up to 5",
    eligibility:
      "Min 4 In-Season cards, max 4 per NBA team • Limited / Rare / Super Rare • Up to 5 entries • Hot Streak: Limited 190+ pts -> 150 energy",
    rulesSummary: "11★ Cap • Min 4 In-Season • Up to 5 entries",
    url: buildProPlayUrl(),
    maxEntries: COMPETITION_ENTRY_LIMITS.proInSeasonMaxEntries,
  },
  {
    id: "pro-classic",
    group: "Pro Bi-Weekly",
    name: "Classic Champion & Contender",
    capLabel: "16★ / 11★ • 3 Entries",
    eligibility:
      "Any season, all rarities, max 4 per NBA team • Up to 3 entries per competition (Limited, live)",
    rulesSummary: "16★ / 11★ • Any season • 3 entries",
    url: buildProPlayUrl(),
    maxEntries: COMPETITION_ENTRY_LIMITS.proClassicMaxEntriesByRarity.limited,
  },
  {
    id: "arena-main",
    group: "Pro Arena",
    name: "Arena Rooms: Contender, Champion & Uncapped",
    capLabel: "11★ / 16★ / ∞ • Energy",
    eligibility:
      "10-manager rooms in Limited / Rare / Super Rare • Contender 11★ (75 energy), Champion 16★ (150 energy), Uncapped (200 energy)",
    rulesSummary: "11★ / 16★ / Uncapped • 10-manager rooms",
    url: buildArenaOngoingUrl(),
    lineupsUrl: buildArenaOngoingUrl(),
    maxEntries: COMPETITION_ENTRY_LIMITS.arenaCashMaxEntries,
  },
  {
    id: "arena-sub",
    group: "Pro Arena",
    name: "Arena Rooms: U23 & Veterans",
    capLabel: "U23 11★ / Vet 11★",
    eligibility: "Age-restricted 10-manager rooms (U23: 23 and under, Veterans: 30+), both 11★",
    rulesSummary: "U23 11★ • Veterans 11★",
    url: buildProPlayUrl(),
    lineupsUrl: buildArenaOngoingUrl(),
    maxEntries: COMPETITION_ENTRY_LIMITS.arenaCashMaxEntries,
  },
  {
    id: "set-arcade",
    group: "Set / Arcade",
    name: "Set Solo Mode (Arcade, incl. Hot Streak)",
    capLabel: "16★ Cap • 4 Teams • 4 Lives",
    eligibility:
      "Solo (Arcade): up to 4 teams of 5 Common cards, sum of stars 16 or less, 4 Lives; Hot Streak chapter/step ladder (e.g. 180 PTS) with rewards along the path; up to +5% Collection boost; card tiers Reserve to Icon (1-5★), duplicates scrap for Essence (Bronze pack = 1000 Essence)",
    rulesSummary: "Up to 4 Teams • 16★ Cap • 4 Lives • Hot Streak ladder",
    url: buildSetPlayUrl("arcade"),
    maxEntries: 4,
  },
  {
    id: "set-squad",
    group: "Set / Arcade",
    name: "Set Squad Mode",
    capLabel: "16★ Cap • 1 Team",
    eligibility:
      "Squad of up to 10 managers, 1 team each (16★ cap); the squad's 3 best teams must beat the stage target, failing resets to level 1",
    rulesSummary: "1 Team per manager • 16★ Cap • Squad of 10 • 3 best teams count",
    url: buildSetPlayUrl("squad"),
    maxEntries: 1,
  },
];

export const BOOSTING_GUIDE_RULES = [
  {
    id: "star-cap-pro",
    title: "2026-27 Star-Cap Scoring (No Captain in Pro)",
    tag: "Pro Rules",
    detail:
      "Bi-weekly Pro (Champion 16★, Contender 11★) and Arena Rooms (Champion 16★, Contender 11★, Uncapped, U23 11★, Veterans 11★) count each player's single best game per Game Week with no Captain multiplier. Set/Common Squad uses its own board rules.",
  },
  {
    id: "in-season-flat",
    title: "In-Season Card Bonus (+5%) + Team Collection (+1% to +5%)",
    tag: "Stackable",
    detail:
      "Current 2026-27 Pro cards carry a flat +5% In-Season score boost. Team Collections permanently add +1% to +5% to every matching team/season card you field (and Set Collection boosts up to +5% in Set mode).",
  },
  {
    id: "xp-scarcity-vault",
    title: "Card XP (+1%/Lvl), Scarcity Mix & Vault Sealing",
    tag: "Rewards Boost",
    detail:
      "Cards level 0-10 (+1% score/lvl; XP halves by 50% when sold). Mixing higher-scarcity cards or raising your Vault Level via Sealing adds % reward boosts on permanent Pro Cash & Essence leaderboards.",
  },
  {
    id: "unlisted-discipline",
    title: "Keep Core & Collection Cards Unlisted",
    tag: "Checklist",
    detail:
      "Cards listed on the market do NOT count toward Team Collection Score thresholds while listed, and selling resets half of accumulated card XP. Delist before locking lineups or checking bonuses.",
  },
];

export const NBA_GAMEPLAY_TIERS: readonly NbaGameplayTier[] = [
  "GOAT",
  "STAR_PLUS",
  "STAR",
  "IMPACT_PLUS",
  "IMPACT",
  "ROSTER_PLUS",
  "ROSTER",
  "DNP_PLUS",
  "DNP",
] as const;

export const NBA_GAMEPLAY_TIER_META: Record<
  NbaGameplayTier,
  {
    label: string;
    shortLabel: string;
    stars: number;
    rank: number;
    badgeClass: string;
  }
> = {
  GOAT: {
    label: "GOAT (5.0★)",
    shortLabel: "5.0★ GOAT",
    stars: 5.0,
    rank: 0,
    badgeClass: "border-amber-400/60 bg-amber-400/20 text-amber-200",
  },
  STAR_PLUS: {
    label: "Star+ (4.5★)",
    shortLabel: "4.5★ Star+",
    stars: 4.5,
    rank: 1,
    badgeClass: "border-emerald-400/50 bg-emerald-500/20 text-emerald-200",
  },
  STAR: {
    label: "Star (4.0★)",
    shortLabel: "4.0★ Star",
    stars: 4.0,
    rank: 2,
    badgeClass: "border-teal-400/45 bg-teal-500/15 text-teal-200",
  },
  IMPACT_PLUS: {
    label: "Key+ (3.5★)",
    shortLabel: "3.5★ Key+",
    stars: 3.5,
    rank: 3,
    badgeClass: "border-sky-400/45 bg-sky-500/15 text-sky-200",
  },
  IMPACT: {
    label: "Key (3.0★)",
    shortLabel: "3.0★ Key",
    stars: 3.0,
    rank: 4,
    badgeClass: "border-blue-400/40 bg-blue-500/15 text-blue-200",
  },
  ROSTER_PLUS: {
    label: "Roster+ (2.5★)",
    shortLabel: "2.5★ Ros+",
    stars: 2.5,
    rank: 5,
    badgeClass: "border-indigo-400/40 bg-indigo-500/15 text-indigo-200",
  },
  ROSTER: {
    label: "Roster (2.0★)",
    shortLabel: "2.0★ Ros",
    stars: 2.0,
    rank: 6,
    badgeClass: "border-slate-500/50 bg-slate-700/60 text-slate-200",
  },
  DNP_PLUS: {
    label: "Reserve+ (1.5★)",
    shortLabel: "1.5★ Rsv+",
    stars: 1.5,
    rank: 7,
    badgeClass: "border-slate-600 bg-slate-800/70 text-slate-300",
  },
  DNP: {
    label: "Reserve (1.0★)",
    shortLabel: "1.0★ Rsv",
    stars: 1.0,
    rank: 8,
    badgeClass: "border-slate-700 bg-slate-900 text-slate-400",
  },
};

export interface LiveCraftDrawConfig {
  id: LiveCraftDrawType;
  label: string;
  shortLabel: string;
  rollChancePct: number;
  craftCostEssence: number;
  isSpecial: boolean;
  hint: string;
  /** Standard per-slot tier odds (%) across all 9 Gameplay Tiers. */
  tierOddsPct: Record<NbaGameplayTier, number>;
  /** When set, 1 of the 10 cards uses these guaranteed tier odds while the other 9 use `tierOddsPct`. */
  guaranteedSlotOddsPct?: Partial<Record<NbaGameplayTier, number>>;
}

export const LIVE_CRAFT_DRAW_CONFIGS: Record<LiveCraftDrawType, LiveCraftDrawConfig> = {
  standard: {
    id: "standard",
    label: "Standard Draw (80%)",
    shortLabel: "Standard",
    rollChancePct: 80,
    craftCostEssence: 1000,
    isSpecial: false,
    hint: "80% roll chance: GOAT 0.3%, Star+ 0.4%, Star 1%, Key+ 5%, Key 6%, Roster+ 13%, Roster 15.5%, Reserve+ 17.8%, Reserve 41%.",
    tierOddsPct: {
      GOAT: 0.3,
      STAR_PLUS: 0.4,
      STAR: 1.0,
      IMPACT_PLUS: 5.0,
      IMPACT: 6.0,
      ROSTER_PLUS: 13.0,
      ROSTER: 15.5,
      DNP_PLUS: 17.8,
      DNP: 41.0,
    },
  },
  full_roster: {
    id: "full_roster",
    label: "Full Roster (10%)",
    shortLabel: "Full Roster",
    rollChancePct: 10,
    craftCostEssence: 1000,
    isSpecial: true,
    hint: "10% roll chance: 0% Reserve / Reserve+. GOAT 0.6%, Star+ 0.8%, Star 2.5%, Key+ 6%, Key 10%, Roster+ 32.5%, Roster 47.6%.",
    tierOddsPct: {
      GOAT: 0.6,
      STAR_PLUS: 0.8,
      STAR: 2.5,
      IMPACT_PLUS: 6.0,
      IMPACT: 10.0,
      ROSTER_PLUS: 32.5,
      ROSTER: 47.6,
      DNP_PLUS: 0,
      DNP: 0,
    },
  },
  full_key: {
    id: "full_key",
    label: "Full Key (5%)",
    shortLabel: "Full Key",
    rollChancePct: 5,
    craftCostEssence: 1000,
    isSpecial: true,
    hint: "5% roll chance: Key (3.0★) or better only. GOAT 1.2%, Star+ 1.5%, Star 5%, Key+ 23%, Key 69.3%.",
    tierOddsPct: {
      GOAT: 1.2,
      STAR_PLUS: 1.5,
      STAR: 5.0,
      IMPACT_PLUS: 23.0,
      IMPACT: 69.3,
      ROSTER_PLUS: 0,
      ROSTER: 0,
      DNP_PLUS: 0,
      DNP: 0,
    },
  },
  special_star: {
    id: "special_star",
    label: "Special Star (5%)",
    shortLabel: "Special Star",
    rollChancePct: 5,
    craftCostEssence: 1000,
    isSpecial: true,
    hint: "5% roll chance: 1 card guaranteed Star+ (11% GOAT / 30% Star+ / 59% Star), remaining 9 cards use Standard odds.",
    tierOddsPct: {
      GOAT: 0.3,
      STAR_PLUS: 0.4,
      STAR: 1.0,
      IMPACT_PLUS: 5.0,
      IMPACT: 6.0,
      ROSTER_PLUS: 13.0,
      ROSTER: 15.5,
      DNP_PLUS: 17.8,
      DNP: 41.0,
    },
    guaranteedSlotOddsPct: {
      GOAT: 11.0,
      STAR_PLUS: 30.0,
      STAR: 59.0,
    },
  },
};

export interface LiveCraftClueConfig {
  type: LiveCraftClueType;
  label: string;
  shortLabel: string;
  currencySuffix: string;
  clueCost: number;
  standardEssenceCost: number;
  specialEssenceCost: number;
  description: string;
}

export const LIVE_CRAFT_CLUE_CONFIGS: Record<LiveCraftClueType, LiveCraftClueConfig> = {
  DIVISION: {
    type: "DIVISION",
    label: "Division",
    shortLabel: "Div",
    currencySuffix: "DIVISION_CRAFT_CLUE",
    clueCost: 10,
    standardEssenceCost: 500,
    specialEssenceCost: 1000,
    description: "View NBA Division of each of the 10 cards.",
  },
  POSITION: {
    type: "POSITION",
    label: "Position",
    shortLabel: "Pos",
    currencySuffix: "POSITION_CRAFT_CLUE",
    clueCost: 10,
    standardEssenceCost: 500,
    specialEssenceCost: 1000,
    description: "View Position (G / F / C) of each of the 10 cards.",
  },
  FIFTY_FIFTY: {
    type: "FIFTY_FIFTY",
    label: "Keep Best 5 (50/50)",
    shortLabel: "50/50",
    currencySuffix: "FIFTY_FIFTY_CRAFT_CLUE",
    clueCost: 5,
    standardEssenceCost: 1000,
    specialEssenceCost: 2000,
    description: "Keep the 5 highest-tier cards out of 10.",
  },
  BEST_STAR_RANK: {
    type: "BEST_STAR_RANK",
    label: "Best Star Rank",
    shortLabel: "Best ★",
    currencySuffix: "BEST_STAR_RANK_CRAFT_CLUE",
    clueCost: 10,
    standardEssenceCost: 300,
    specialEssenceCost: 300,
    description: "Display highest Gameplay Tier / Star Rank among the drawn cards.",
  },
  RESHUFFLE: {
    type: "RESHUFFLE",
    label: "Event Reshuffle",
    shortLabel: "Shuffle",
    currencySuffix: "SPECIAL_EVENT_CRAFT_CLUE",
    clueCost: 10,
    standardEssenceCost: 1000,
    specialEssenceCost: 1000,
    description: "Reshuffle & pick a 2nd time (disables clues once activated).",
  },
};

export interface CanonicalNbaTeamInfo {
  slug: string;
  name: string;
  abbr: string;
  color: string;
  division: NbaDivision;
}

export const NBA_CANONICAL_TEAMS: readonly CanonicalNbaTeamInfo[] = [
  { slug: "boston-celtics", name: "Boston Celtics", abbr: "BOS", color: "#008348", division: "ATLANTIC" },
  { slug: "brooklyn-nets", name: "Brooklyn Nets", abbr: "BKN", color: "#94A3B8", division: "ATLANTIC" },
  { slug: "new-york-knicks", name: "New York Knicks", abbr: "NYK", color: "#F58426", division: "ATLANTIC" },
  { slug: "philadelphia-76ers", name: "Philadelphia 76ers", abbr: "PHI", color: "#006BB6", division: "ATLANTIC" },
  { slug: "toronto-raptors", name: "Toronto Raptors", abbr: "TOR", color: "#CE1141", division: "ATLANTIC" },
  { slug: "chicago-bulls", name: "Chicago Bulls", abbr: "CHI", color: "#CE1141", division: "CENTRAL" },
  { slug: "cleveland-cavaliers", name: "Cleveland Cavaliers", abbr: "CLE", color: "#860038", division: "CENTRAL" },
  { slug: "detroit-pistons", name: "Detroit Pistons", abbr: "DET", color: "#C8102E", division: "CENTRAL" },
  { slug: "indiana-pacers", name: "Indiana Pacers", abbr: "IND", color: "#FDBB30", division: "CENTRAL" },
  { slug: "milwaukee-bucks", name: "Milwaukee Bucks", abbr: "MIL", color: "#00471B", division: "CENTRAL" },
  { slug: "atlanta-hawks", name: "Atlanta Hawks", abbr: "ATL", color: "#E03A3E", division: "SOUTHEAST" },
  { slug: "charlotte-hornets", name: "Charlotte Hornets", abbr: "CHA", color: "#00788C", division: "SOUTHEAST" },
  { slug: "miami-heat", name: "Miami Heat", abbr: "MIA", color: "#98002E", division: "SOUTHEAST" },
  { slug: "orlando-magic", name: "Orlando Magic", abbr: "ORL", color: "#0077C0", division: "SOUTHEAST" },
  { slug: "washington-wizards", name: "Washington Wizards", abbr: "WAS", color: "#002B5C", division: "SOUTHEAST" },
  { slug: "denver-nuggets", name: "Denver Nuggets", abbr: "DEN", color: "#FEC524", division: "NORTHWEST" },
  { slug: "minnesota-timberwolves", name: "Minnesota Timberwolves", abbr: "MIN", color: "#236192", division: "NORTHWEST" },
  { slug: "oklahoma-city-thunder", name: "Oklahoma City Thunder", abbr: "OKC", color: "#007AC1", division: "NORTHWEST" },
  { slug: "portland-trail-blazers", name: "Portland Trail Blazers", abbr: "POR", color: "#E03A3E", division: "NORTHWEST" },
  { slug: "utah-jazz", name: "Utah Jazz", abbr: "UTA", color: "#4E2A84", division: "NORTHWEST" },
  { slug: "golden-state-warriors", name: "Golden State Warriors", abbr: "GSW", color: "#1D428A", division: "PACIFIC" },
  { slug: "los-angeles-clippers", name: "LA Clippers", abbr: "LAC", color: "#C8102E", division: "PACIFIC" },
  { slug: "los-angeles-lakers", name: "Los Angeles Lakers", abbr: "LAL", color: "#552583", division: "PACIFIC" },
  { slug: "phoenix-suns", name: "Phoenix Suns", abbr: "PHX", color: "#E56020", division: "PACIFIC" },
  { slug: "sacramento-kings", name: "Sacramento Kings", abbr: "SAC", color: "#5A2D81", division: "PACIFIC" },
  { slug: "dallas-mavericks", name: "Dallas Mavericks", abbr: "DAL", color: "#00538C", division: "SOUTHWEST" },
  { slug: "houston-rockets", name: "Houston Rockets", abbr: "HOU", color: "#CE1141", division: "SOUTHWEST" },
  { slug: "memphis-grizzlies", name: "Memphis Grizzlies", abbr: "MEM", color: "#5D76A9", division: "SOUTHWEST" },
  { slug: "new-orleans-pelicans", name: "New Orleans Pelicans", abbr: "NOP", color: "#0C2340", division: "SOUTHWEST" },
  { slug: "san-antonio-spurs", name: "San Antonio Spurs", abbr: "SAS", color: "#94A3B8", division: "SOUTHWEST" },
] as const;

export function canonicalizeNbaTeamSlug(slug: string | null | undefined): string | null {
  if (!slug) return null;
  const clean = slug.trim().toLowerCase();
  if (!clean) return null;
  if (clean === "la-clippers") return "los-angeles-clippers";
  return clean;
}

export const SUPPORT_DONATION_INFO = {
  // Public club page (checked 2026-11-20; the old /nba/club/ path is "Page not found").
  sorareTradeUrl: "https://sorare.com/nba/my-club/pjampjam",
  sorareHandle: "@pjampjam",
  githubUrl: "https://github.com/essentially-pjampjam/sorare-nba-essentials",
  feedbackUrl: "https://github.com/essentially-pjampjam/sorare-nba-essentials/issues/new",
  wallets: [
    {
      network: "EVM",
      hint: "ETH • Base • Arbitrum • Optimism • Polygon • BSC",
      address: "0x8e00Db956a70Bdca56D3f9dfFe8fE289B7458bB2",
    },
    {
      network: "Solana",
      hint: "SOL & SPL tokens",
      address: "371kYcJysMAQkMXCrMUT1QA56b1xZScbGPYh9Ye8WmRA",
    },
    {
      network: "TON",
      hint: "Toncoin / Jettons",
      address: "UQC7rfx-FGuXL0KMAYD_HwO-2G0CNyU2tnBnX_6ncobLgpCW",
    },
    {
      network: "NEAR",
      hint: "NEAR Protocol",
      address: "pjampjams-essentials.near",
    },
    {
      network: "TRON",
      hint: "TRX / TRC-20",
      address: "TNv3ytwYQPbqUN9VkBuTNFBVhtB7x57HNr",
    },
    {
      network: "Bitcoin (SegWit)",
      hint: "BTC Bech32",
      address: "bc1q8gwz25x95zjpdl9d6h4yldtasyxqtur7g32th2",
    },
  ],
};
