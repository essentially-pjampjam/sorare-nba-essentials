import type {
  CardOwnershipRecord,
  CardRarity,
  Currency,
  EssenceBalances,
  GalleryCard,
  ProProgressRecord,
  SetPackInfo,
  SquadSnapshot,
  WrappedActivityLedger,
  WrappedMode,
} from "../shared/types";
import { getActiveNbaSeasonYear } from "../shared/seasonData";
import { computePortfolioPnl } from "./portfolioMath";
import { summarizeProHistory } from "./proProgressMath";

export interface WrappedSlide {
  id: string;
  eyebrow: string;
  /** Short Spotify-Wrapped-style setup line announcing what is coming in this slide */
  teaserLine: string;
  /** True when the slide opens with a brief teaser beat before revealing the hero metric */
  revealable?: boolean;
  headline: string;
  metric: string;
  subtext: string;
  accent: "emerald" | "sky" | "amber" | "violet";
}

export interface WrappedActivityStats {
  essenceEarnedInPeriod: number;
  totalEssenceEarnedAllTime: number;
  cardsBoughtCount: number;
  cardsCraftedCount: number;
  cardsRewardedCount: number;
  cardsTradedCount: number;
  cardsSoldCount: number;
  totalActionsCount: number;
  biggestPurchase: {
    playerName: string;
    rarity: CardRarity;
    priceCents: number;
    acquisitionType: string;
  } | null;
  biggestSale: {
    playerName: string;
    rarity: CardRarity;
    priceCents: number;
  } | null;
  totalSalesRevenueCents: number;
  bestCraft: {
    playerName: string;
    rarity: CardRarity;
    l10: number | null;
    starCost: number;
    floorCents: number | null;
  } | null;
  bestCraftByRarity: Partial<
    Record<
      "limited" | "rare" | "super_rare" | "unique",
      {
        playerName: string;
        rarity: "limited" | "rare" | "super_rare" | "unique";
        l10: number | null;
        starCost: number;
        floorCents: number | null;
        count: number;
      }
    >
  >;
  bestRewardCard: {
    playerName: string;
    rarity: CardRarity;
    l10: number | null;
    starCost: number;
  } | null;
}

export interface WrappedXpVaultStats {
  totalGalleryXp: number;
  xpGainedInPeriod: number;
  mostXpDrainedCard: {
    playerName: string;
    rarity: CardRarity;
    xp: number;
    grade: number;
    xpGain: number;
    xpBoostPct: number;
  } | null;
  mostBoostedCard: {
    playerName: string;
    rarity: CardRarity;
    totalBoostPct: number;
    xpBoostPct: number;
    grade: number;
  } | null;
  sealedCardsCount: number;
  totalSealingPoints: number;
  topSealedCard: {
    playerName: string;
    rarity: CardRarity;
    sealingPoints: number;
  } | null;
}

export interface WrappedRarityBreakdown {
  unique: number;
  super_rare: number;
  rare: number;
  limited: number;
  common: number;
  setLegendary: number;
  setHolo: number;
  setShiny: number;
  setStandard: number;
}

export interface WrappedIdentityStats {
  seasonFavoriteTeamSlug: string | null;
  seasonFavoriteTeamName: string | null;
  seasonFavoriteTeamCount: number;
  favoritePlayer: {
    playerName: string;
    playerSlug: string;
    copiesOwned: number;
    teamName: string | null;
    bestL10: number | null;
    pictureUrl: string | null;
  } | null;
  wildcardPlayer: {
    playerName: string;
    playerSlug: string;
    starCost: number;
    l10: number;
    l5: number | null;
    surgeDelta: number | null;
    efficiencyRatio: number;
    reason: string;
    pictureUrl: string | null;
  } | null;
}

export interface WrappedCommonSetStats {
  totalCommonCards: number;
  scrappedCardsCount: number;
  scrappedEssenceTotal: number;
  squadName: string | null;
  squadFirstPlaceCount: number;
  squadCarriedCount: number;
  squadStagesTracked: number;
  biggestSoloLevel: number;
  biggestSoloTarget: number;
  soloStagesWon: number;
  bestCommonPull: {
    playerName: string;
    teamName: string | null;
    edition: "Legendary" | "Holo" | "Shiny" | "Standard";
    starCost: number;
    tierLabel: string;
    l10: number | null;
    oddsPct: number;
    oddsLabel: string;
    oddsSource: string;
    pictureUrl: string | null;
  } | null;
}

export interface WrappedAnnualPalette {
  year: number;
  id: string;
  name: string;
  editionLabel: string;
  tagline: string;
  /** Primary gradient Tailwind classes for active tabs/progress/header icon */
  gradientBar: string;
  /** Shell border & gradient classes for the hero poster */
  heroShell: string;
  /** CSS radial-gradient spotlight background */
  heroSpotlight: string;
  /** Eyebrow badge classes */
  badgeClass: string;
  /** Hero metric text gradient */
  metricClass: string;
  /** Raw hex palette for 16:9 Canvas PNG export */
  canvasStops: [string, string, string];
  canvasGlowA: string;
  canvasGlowB: string;
  canvasPillBg: string;
  canvasPillBorder: string;
  canvasPillText: string;
}

export interface WrappedManagerPersona {
  id: string;
  archetype: string;
  era: string;
  slogan: string;
  signatureMove: string;
}

export interface WrappedSeasonSneakPeek {
  prevSeasonLabel: string;
  currentSeasonLabel: string;
  prevSeasonGws: number;
  prevSeasonLineups: number;
  prevSeasonHitRatePct: number;
  currentSeasonGws: number;
  currentSeasonLineups: number;
  currentSeasonHitRatePct: number;
  currentSeasonCardsCount: number;
  hottestEarlyCardName: string | null;
  hottestEarlyCardL10: number | null;
  verdictLine: string;
}

export interface WrappedYoyComparison {
  currentSeasonLabel: string;
  previousSeasonLabel: string;
  hasPreviousData: boolean;
  gwDelta: number;
  hitRateDeltaPct: number;
  bestScoreDelta: number | null;
  headline: string;
  subtext: string;
}

export type FinalsVerdictOutcome =
  | "fav_won_finals"
  | "fav_lost_to_rival"
  | "fav_lost_finals"
  | "rival_won_finals"
  | "neutral_champ"
  | "finals_pending";

export interface NbaFinalsRecord {
  seasonEndYear: number;
  seasonLabel: string;
  championSlug: string;
  championName: string;
  runnerUpSlug: string;
  runnerUpName: string;
  seriesScore?: string;
}

export interface WrappedFinalsVerdict {
  outcome: FinalsVerdictOutcome;
  seasonLabel: string;
  favoriteTeamSlug: string | null;
  favoriteTeamName: string | null;
  favoriteSource: "profile" | "collection" | "none";
  championSlug: string | null;
  championName: string | null;
  runnerUpSlug: string | null;
  runnerUpName: string | null;
  seriesScore: string | null;
  badge: string;
  headline: string;
  quote: string;
  subtext: string;
  isRivalInvolved: boolean;
}

export interface WrappedSummaryData {
  mode: WrappedMode;
  title: string;
  subtitle: string;
  username: string | null;
  seasonLabel: string;
  wrappedYear: number;
  annualPalette: WrappedAnnualPalette;
  persona: WrappedManagerPersona;
  yearEndSneakPeek: WrappedSeasonSneakPeek | null;
  yoyComparison: WrappedYoyComparison;
  finalsVerdict: WrappedFinalsVerdict;
  totalGameWeeks: number;
  totalLineups: number;
  rewardedLineups: number;
  cashLineups: number;
  rewardHitRatePct: number;
  bestScore: number | null;
  bestTopPct: number | null;
  longestRewardStreak: number;
  mvpCardName: string | null;
  mvpCardL10: number | null;
  bestAuctionStealLabel: string | null;
  totalEssence: number;
  favoriteTeamSlug: string | null;
  favoriteTeamName: string | null;
  favoriteTeamCount: number;
  totalCardsOwned: number;
  totalFloorCents: number;
  currency: Currency;
  activityStats: WrappedActivityStats;
  xpVaultStats: WrappedXpVaultStats;
  rarityBreakdown: WrappedRarityBreakdown;
  identityStats: WrappedIdentityStats;
  commonSetStats: WrappedCommonSetStats;
  hasSyncedLedger: boolean;
  ledgerSyncedAtMs: number | null;
  slides: WrappedSlide[];
}

const MODE_META: Record<WrappedMode, { title: string; subtitle: string }> = {
  regular_season: {
    title: "Regular Season Wrapped",
    subtitle: "Your Sorare NBA grind, YoY evolution & top cards",
  },
  playoffs: {
    title: "Playoffs & Finals Wrapped",
    subtitle: "Postseason clutch scores, trophy verdict & steals",
  },
  year_end: {
    title: "Year-End Wrapped",
    subtitle: "Last season's full recap + sneak peek of the new tip-off",
  },
};

/**
 * Predetermined annual Wrapped color palettes.
 * 2026 uses the signature Electric Pink/Magenta neon look (no "Vice City" text anywhere);
 * subsequent years deterministically cycle through curated signature themes.
 */
export const WRAPPED_ANNUAL_PALETTES: readonly WrappedAnnualPalette[] = [
  {
    year: 2026,
    id: "neon_magenta_2026",
    name: "Electric Neon",
    editionLabel: "",
    tagline: "Neon magenta lights, late-night lineups & pure hardwood heat",
    gradientBar: "from-purple-600 via-fuchsia-500 to-pink-500",
    heroShell: "border-fuchsia-400/40 from-[#230e2f] via-[#121126] to-[#090b12]",
    heroSpotlight:
      "radial-gradient(85% 75% at 15% 10%, rgba(236, 72, 153, 0.32), transparent 65%), radial-gradient(70% 65% at 90% 90%, rgba(56, 189, 248, 0.22), transparent 65%)",
    badgeClass: "border-fuchsia-300/45 bg-fuchsia-500/20 text-fuchsia-100",
    metricClass: "bg-gradient-to-r from-white via-pink-100 to-cyan-200 bg-clip-text text-transparent",
    canvasStops: ["#7e22ce", "#d946ef", "#ec4899"],
    canvasGlowA: "rgba(217, 70, 239, 0.28)",
    canvasGlowB: "rgba(236, 72, 153, 0.22)",
    canvasPillBg: "rgba(217, 70, 239, 0.22)",
    canvasPillBorder: "rgba(240, 171, 252, 0.52)",
    canvasPillText: "#fae8ff",
  },
  {
    year: 2027,
    id: "championship_gold",
    name: "Championship Gold",
    editionLabel: "LARRY O'BRIEN GOLD",
    tagline: "Black-tie hardwood luxury & trophy-case shine",
    gradientBar: "from-amber-500 via-yellow-400 to-orange-500",
    heroShell: "border-amber-400/40 from-[#261c0a] via-[#141219] to-[#090b12]",
    heroSpotlight:
      "radial-gradient(85% 75% at 15% 10%, rgba(245, 158, 11, 0.3), transparent 65%), radial-gradient(70% 65% at 90% 90%, rgba(251, 191, 36, 0.2), transparent 65%)",
    badgeClass: "border-amber-300/45 bg-amber-500/20 text-amber-100",
    metricClass: "bg-gradient-to-r from-white via-amber-100 to-yellow-300 bg-clip-text text-transparent",
    canvasStops: ["#b45309", "#f59e0b", "#facc15"],
    canvasGlowA: "rgba(245, 158, 11, 0.28)",
    canvasGlowB: "rgba(234, 179, 8, 0.2)",
    canvasPillBg: "rgba(245, 158, 11, 0.22)",
    canvasPillBorder: "rgba(252, 211, 77, 0.5)",
    canvasPillText: "#fef3c7",
  },
  {
    year: 2028,
    id: "cyber_emerald",
    name: "Cyber Emerald Court",
    editionLabel: "HARDWOOD EMERALD",
    tagline: "Mint-fresh analytics, razor-sharp edges & green lights",
    gradientBar: "from-emerald-500 via-teal-400 to-cyan-400",
    heroShell: "border-emerald-400/40 from-[#0a231c] via-[#0e1621] to-[#090b12]",
    heroSpotlight:
      "radial-gradient(85% 75% at 15% 10%, rgba(16, 185, 129, 0.3), transparent 65%), radial-gradient(70% 65% at 90% 90%, rgba(34, 211, 238, 0.2), transparent 65%)",
    badgeClass: "border-emerald-300/45 bg-emerald-500/20 text-emerald-100",
    metricClass: "bg-gradient-to-r from-white via-emerald-100 to-cyan-200 bg-clip-text text-transparent",
    canvasStops: ["#059669", "#10b981", "#22d3ee"],
    canvasGlowA: "rgba(16, 185, 129, 0.28)",
    canvasGlowB: "rgba(34, 211, 238, 0.2)",
    canvasPillBg: "rgba(16, 185, 129, 0.22)",
    canvasPillBorder: "rgba(110, 231, 183, 0.5)",
    canvasPillText: "#d1fae5",
  },
  {
    year: 2029,
    id: "hyper_cobalt",
    name: "Hyper Cobalt Arena",
    editionLabel: "ELECTRIC COBALT",
    tagline: "High-voltage stadium spotlights & ice-cold clutch calls",
    gradientBar: "from-blue-600 via-sky-500 to-cyan-400",
    heroShell: "border-sky-400/40 from-[#0c1b36] via-[#101424] to-[#090b12]",
    heroSpotlight:
      "radial-gradient(85% 75% at 15% 10%, rgba(56, 189, 248, 0.3), transparent 65%), radial-gradient(70% 65% at 90% 90%, rgba(99, 102, 241, 0.24), transparent 65%)",
    badgeClass: "border-sky-300/45 bg-sky-500/20 text-sky-100",
    metricClass: "bg-gradient-to-r from-white via-sky-100 to-indigo-200 bg-clip-text text-transparent",
    canvasStops: ["#2563eb", "#0ea5e9", "#38bdf8"],
    canvasGlowA: "rgba(14, 165, 233, 0.28)",
    canvasGlowB: "rgba(99, 102, 241, 0.22)",
    canvasPillBg: "rgba(14, 165, 233, 0.22)",
    canvasPillBorder: "rgba(125, 211, 252, 0.5)",
    canvasPillText: "#e0f2fe",
  },
  {
    year: 2030,
    id: "solar_crimson",
    name: "Solar Flare Crimson",
    editionLabel: "RED HOT EDITION",
    tagline: "Buzzer-beater heat checks & scorched-earth lineups",
    gradientBar: "from-rose-600 via-red-500 to-orange-500",
    heroShell: "border-rose-400/40 from-[#2a0e18] via-[#17111e] to-[#090b12]",
    heroSpotlight:
      "radial-gradient(85% 75% at 15% 10%, rgba(244, 63, 94, 0.3), transparent 65%), radial-gradient(70% 65% at 90% 90%, rgba(249, 115, 22, 0.22), transparent 65%)",
    badgeClass: "border-rose-300/45 bg-rose-500/20 text-rose-100",
    metricClass: "bg-gradient-to-r from-white via-rose-100 to-orange-200 bg-clip-text text-transparent",
    canvasStops: ["#e11d48", "#ef4444", "#f97316"],
    canvasGlowA: "rgba(244, 63, 94, 0.28)",
    canvasGlowB: "rgba(249, 115, 22, 0.2)",
    canvasPillBg: "rgba(244, 63, 94, 0.22)",
    canvasPillBorder: "rgba(253, 164, 175, 0.5)",
    canvasPillText: "#ffe4e6",
  },
  {
    year: 2031,
    id: "ultraviolet_dynasty",
    name: "Ultraviolet Dynasty",
    editionLabel: "ROYAL ULTRAVIOLET",
    tagline: "Built for banners, crafted for longevity",
    gradientBar: "from-indigo-600 via-violet-500 to-purple-500",
    heroShell: "border-violet-400/40 from-[#1b1033] via-[#121226] to-[#090b12]",
    heroSpotlight:
      "radial-gradient(85% 75% at 15% 10%, rgba(139, 92, 246, 0.32), transparent 65%), radial-gradient(70% 65% at 90% 90%, rgba(192, 132, 252, 0.22), transparent 65%)",
    badgeClass: "border-violet-300/45 bg-violet-500/20 text-violet-100",
    metricClass: "bg-gradient-to-r from-white via-violet-100 to-purple-200 bg-clip-text text-transparent",
    canvasStops: ["#4f46e5", "#7c3aed", "#a855f7"],
    canvasGlowA: "rgba(139, 92, 246, 0.28)",
    canvasGlowB: "rgba(192, 132, 252, 0.22)",
    canvasPillBg: "rgba(139, 92, 246, 0.22)",
    canvasPillBorder: "rgba(196, 181, 253, 0.5)",
    canvasPillText: "#ede9fe",
  },
];

export function getWrappedPaletteForYear(year: number): WrappedAnnualPalette {
  const safeYear = Number.isFinite(year) ? Math.floor(year) : 2026;
  const idx =
    ((safeYear - 2026) % WRAPPED_ANNUAL_PALETTES.length + WRAPPED_ANNUAL_PALETTES.length) %
    WRAPPED_ANNUAL_PALETTES.length;
  return { ...WRAPPED_ANNUAL_PALETTES[idx], year: safeYear };
}

/** Known NBA Finals champions keyed by the calendar year the Finals finished (e.g. 2026 = 2025-26 season). */
export const NBA_FINALS_HISTORY: Record<number, NbaFinalsRecord> = {
  2024: {
    seasonEndYear: 2024,
    seasonLabel: "2023-24",
    championSlug: "boston-celtics",
    championName: "Boston Celtics",
    runnerUpSlug: "dallas-mavericks",
    runnerUpName: "Dallas Mavericks",
    seriesScore: "4-1",
  },
  2025: {
    seasonEndYear: 2025,
    seasonLabel: "2024-25",
    championSlug: "oklahoma-city-thunder",
    championName: "Oklahoma City Thunder",
    runnerUpSlug: "indiana-pacers",
    runnerUpName: "Indiana Pacers",
    seriesScore: "4-3",
  },
  2026: {
    seasonEndYear: 2026,
    seasonLabel: "2025-26",
    championSlug: "new-york-knicks",
    championName: "New York Knicks",
    runnerUpSlug: "san-antonio-spurs",
    runnerUpName: "San Antonio Spurs",
    seriesScore: "4-1",
  },
};

const ESPN_ABBR_TO_NBA_SLUG: Record<string, string> = {
  ATL: "atlanta-hawks",
  BOS: "boston-celtics",
  BKN: "brooklyn-nets",
  CHA: "charlotte-hornets",
  CHI: "chicago-bulls",
  CLE: "cleveland-cavaliers",
  DAL: "dallas-mavericks",
  DEN: "denver-nuggets",
  DET: "detroit-pistons",
  GS: "golden-state-warriors",
  GSW: "golden-state-warriors",
  HOU: "houston-rockets",
  IND: "indiana-pacers",
  LAC: "los-angeles-clippers",
  LAL: "los-angeles-lakers",
  MEM: "memphis-grizzlies",
  MIA: "miami-heat",
  MIL: "milwaukee-bucks",
  MIN: "minnesota-timberwolves",
  NO: "new-orleans-pelicans",
  NOP: "new-orleans-pelicans",
  NY: "new-york-knicks",
  NYK: "new-york-knicks",
  OKC: "oklahoma-city-thunder",
  ORL: "orlando-magic",
  PHI: "philadelphia-76ers",
  PHX: "phoenix-suns",
  POR: "portland-trail-blazers",
  SA: "san-antonio-spurs",
  SAC: "sacramento-kings",
  SAS: "san-antonio-spurs",
  TOR: "toronto-raptors",
  UTA: "utah-jazz",
  UTAH: "utah-jazz",
  WAS: "washington-wizards",
  WSH: "washington-wizards",
};

function resolveEspnTeamSlug(displayName?: string, abbr?: string): string | null {
  const byAbbr = abbr ? ESPN_ABBR_TO_NBA_SLUG[abbr.trim().toUpperCase()] : undefined;
  if (byAbbr) return byAbbr;
  if (!displayName) return null;
  const slug = displayName
    .trim()
    .toLowerCase()
    .replace(/^la clippers$/, "los-angeles-clippers")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return NBA_TEAM_RIVALRIES[slug] ? slug : null;
}

/**
 * Pure parser for ESPN's June NBA scoreboard response (`scoreboard?dates=YYYY06`).
 * Detects a completed NBA Finals series automatically for any past or future season.
 */
export function parseEspnFinalsScoreboard(
  payload: unknown,
  seasonEndYear: number,
): NbaFinalsRecord | null {
  if (!payload || typeof payload !== "object") return null;
  const events = (payload as { events?: unknown[] }).events;
  if (!Array.isArray(events) || events.length === 0) return null;

  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i] as {
      status?: { type?: { completed?: boolean } };
      competitions?: Array<{
        notes?: Array<{ headline?: string }>;
        series?: { completed?: boolean; summary?: string };
        competitors?: Array<{
          winner?: boolean;
          team?: { displayName?: string; abbreviation?: string };
        }>;
      }>;
    };
    const comp = ev?.competitions?.[0];
    if (!comp) continue;
    const isFinals = (comp.notes ?? []).some((n) => /\bnba finals\b/i.test(n.headline ?? ""));
    if (!isFinals) continue;
    if (!ev.status?.type?.completed || !comp.series?.completed) continue;

    const competitors = comp.competitors ?? [];
    const winner = competitors.find((c) => c.winner === true);
    const loser = competitors.find((c) => c.winner === false);
    if (!winner?.team || !loser?.team) continue;

    const championSlug = resolveEspnTeamSlug(winner.team.displayName, winner.team.abbreviation);
    const runnerUpSlug = resolveEspnTeamSlug(loser.team.displayName, loser.team.abbreviation);
    if (!championSlug || !runnerUpSlug) continue;

    const scoreMatch = comp.series.summary?.match(/(\d-\d)/);
    return {
      seasonEndYear,
      seasonLabel: formatSeasonLabel(seasonEndYear - 1),
      championSlug,
      championName: winner.team.displayName?.trim() || formatTeamSlugLabel(championSlug),
      runnerUpSlug,
      runnerUpName: loser.team.displayName?.trim() || formatTeamSlugLabel(runnerUpSlug),
      ...(scoreMatch ? { seriesScore: scoreMatch[1] } : {}),
    };
  }
  return null;
}

/** Curated NBA franchise rivalry lookup covering all 30 teams. */
export const NBA_TEAM_RIVALRIES: Record<string, readonly string[]> = {
  "atlanta-hawks": ["boston-celtics", "new-york-knicks", "miami-heat", "charlotte-hornets"],
  "boston-celtics": ["los-angeles-lakers", "philadelphia-76ers", "miami-heat", "new-york-knicks", "milwaukee-bucks"],
  "brooklyn-nets": ["new-york-knicks", "boston-celtics", "philadelphia-76ers", "toronto-raptors"],
  "charlotte-hornets": ["miami-heat", "atlanta-hawks", "orlando-magic", "boston-celtics"],
  "chicago-bulls": ["detroit-pistons", "new-york-knicks", "miami-heat", "milwaukee-bucks", "cleveland-cavaliers"],
  "cleveland-cavaliers": ["golden-state-warriors", "boston-celtics", "chicago-bulls", "new-york-knicks"],
  "dallas-mavericks": ["san-antonio-spurs", "houston-rockets", "phoenix-suns", "miami-heat", "oklahoma-city-thunder", "boston-celtics"],
  "denver-nuggets": ["los-angeles-lakers", "minnesota-timberwolves", "phoenix-suns", "oklahoma-city-thunder"],
  "detroit-pistons": ["chicago-bulls", "boston-celtics", "indiana-pacers", "cleveland-cavaliers"],
  "golden-state-warriors": ["los-angeles-lakers", "cleveland-cavaliers", "houston-rockets", "memphis-grizzlies", "sacramento-kings"],
  "houston-rockets": ["golden-state-warriors", "dallas-mavericks", "san-antonio-spurs", "utah-jazz"],
  "indiana-pacers": ["new-york-knicks", "milwaukee-bucks", "detroit-pistons", "miami-heat", "oklahoma-city-thunder"],
  "los-angeles-clippers": ["los-angeles-lakers", "phoenix-suns", "dallas-mavericks", "golden-state-warriors"],
  "los-angeles-lakers": ["boston-celtics", "los-angeles-clippers", "denver-nuggets", "golden-state-warriors", "san-antonio-spurs"],
  "memphis-grizzlies": ["golden-state-warriors", "los-angeles-lakers", "los-angeles-clippers", "oklahoma-city-thunder"],
  "miami-heat": ["boston-celtics", "new-york-knicks", "milwaukee-bucks", "indiana-pacers", "dallas-mavericks"],
  "milwaukee-bucks": ["boston-celtics", "miami-heat", "indiana-pacers", "philadelphia-76ers", "chicago-bulls"],
  "minnesota-timberwolves": ["denver-nuggets", "dallas-mavericks", "oklahoma-city-thunder", "memphis-grizzlies"],
  "new-orleans-pelicans": ["los-angeles-lakers", "phoenix-suns", "houston-rockets", "memphis-grizzlies"],
  "new-york-knicks": ["miami-heat", "indiana-pacers", "boston-celtics", "brooklyn-nets", "philadelphia-76ers"],
  "oklahoma-city-thunder": ["dallas-mavericks", "denver-nuggets", "golden-state-warriors", "houston-rockets", "indiana-pacers"],
  "orlando-magic": ["miami-heat", "boston-celtics", "cleveland-cavaliers", "charlotte-hornets"],
  "philadelphia-76ers": ["boston-celtics", "new-york-knicks", "milwaukee-bucks", "toronto-raptors"],
  "phoenix-suns": ["dallas-mavericks", "los-angeles-lakers", "san-antonio-spurs", "denver-nuggets"],
  "portland-trail-blazers": ["los-angeles-lakers", "denver-nuggets", "oklahoma-city-thunder", "utah-jazz"],
  "sacramento-kings": ["los-angeles-lakers", "golden-state-warriors", "phoenix-suns"],
  "san-antonio-spurs": ["dallas-mavericks", "los-angeles-lakers", "houston-rockets", "phoenix-suns"],
  "toronto-raptors": ["boston-celtics", "philadelphia-76ers", "brooklyn-nets", "milwaukee-bucks"],
  "utah-jazz": ["houston-rockets", "denver-nuggets", "los-angeles-lakers", "chicago-bulls"],
  "washington-wizards": ["boston-celtics", "cleveland-cavaliers", "atlanta-hawks", "miami-heat"],
};

export function areNbaRivals(teamA: string | null | undefined, teamB: string | null | undefined): boolean {
  if (!teamA || !teamB) return false;
  const a = teamA.trim().toLowerCase();
  const b = teamB.trim().toLowerCase();
  if (!a || !b || a === b) return false;
  return Boolean(
    NBA_TEAM_RIVALRIES[a]?.includes(b) || NBA_TEAM_RIVALRIES[b]?.includes(a),
  );
}

const FINALS_QUOTES: Record<FinalsVerdictOutcome, readonly string[]> = {
  fav_won_finals: [
    "BANNER NIGHT! Your gallery manifested the Larry O'Brien trophy.",
    "Pop the champagne: your favorite squad won it all and your front office never doubted for a second.",
    "Ring szn is officially live. Hang this Wrapped next to the championship banner.",
    "Scouted the roster, collected the squad, watched them hoist gold. Legendary timeline.",
    "Parade route locked in. Nobody in your group chat can tell you anything until October.",
    "From tip-off to confetti - your favorite franchise owns the league this year.",
  ],
  fav_lost_to_rival: [
    "Absolute cinema... if you hate happiness. Losing the Finals to your rival builds unmatched character.",
    "Group chat muted until Media Day. Watching your rival lift the trophy over your squad is brutal.",
    "Tough scenes. Delete the highlights, protect your peace, and run the revenge tour next season.",
    "Worst-case bracket unlocked. At least your Sorare lineups don't have to watch the parade.",
    "Heartbreak on hard mode - dropping the Finals to your biggest rival fuels a generational comeback.",
    "Close the app, hydrate, and swear vengeance for next June. The sequel is going to hit different.",
  ],
  fav_lost_finals: [
    "So close you could smell the confetti. Runner-up heartbreak is just fuel for next year's title run.",
    "One series away from glory. Your squad proved they belong on the biggest stage - run it back.",
    "Silver medal pain, championship DNA. Keep the core locked in for next season's revenge arc.",
    "They left it all on the hardwood. Brutal ending, unforgettable playoff ride.",
    "Heartbreaker in June, dangerous in October. Your favorite team is knocking on the door.",
    "The Finals lights found your squad - next time they finish the job.",
  ],
  rival_won_finals: [
    "Worst possible timeline: your rival got a ring. Time to out-score them in Sorare every single week.",
    "Mute the parade clips and protect your peace - your rival took the crown this year.",
    "Rough summer ahead while your rival talks trash. Stack Essence now, cook them next season.",
    "Your rival lifted the trophy, which officially makes next season personal.",
    "Zero congrats to your rival, full focus on your gallery. October cannot get here fast enough.",
    "They got the banner this June, so consider next season's revenge arc officially greenlit.",
  ],
  neutral_champ: [
    "The {champ} claimed the crown - meanwhile your roster quietly stacked Essence and sharpened the edge.",
    "New champs on the throne ({champ}). Your squad's turn to shock the league next season.",
    "{champ} took home the Larry O'Brien while you played chess on the Sorare market.",
    "Hats off to the {champ} - now let's see if your favorite team crashes the Finals next June.",
    "The {champ} own the summer; your lineup builder owns next season's Game Weeks.",
    "Another NBA chapter in the books with the {champ} on top. Time to reload for tip-off.",
  ],
  finals_pending: [
    "The Larry O'Brien is still up for grabs - keep stacking cards before playoff pricing heats up.",
    "June hasn't crowned a champion yet. Once the buzzer sounds, your Finals verdict unlocks right here.",
    "Playoff race wide open: could {fav} make a run all the way to banner night?",
    "Trophy watch is on. Track every Game Week now and come back after the Finals for your verdict.",
    "No rings handed out yet - lock in your playoff core before the postseason surge.",
    "The Finals script is still being written. Stay sharp for the postseason sprint.",
  ],
};

function deterministicHash(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickQuote(
  pool: readonly string[],
  seed: string,
  replacements: Record<string, string>,
): string {
  const raw = pool[deterministicHash(seed) % pool.length] ?? pool[0] ?? "";
  let out = raw;
  for (const [key, val] of Object.entries(replacements)) {
    out = out.replace(new RegExp(`\\{${key}\\}`, "g"), val);
  }
  return out;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Selects the context-appropriate Wrapped mode and seasonal badge from the calendar date:
 * - April: Regular Season (end-of-season wrap as playoffs tip off)
 * - May-June: NBA Playoffs (and post-Finals Champion verdict once crowned)
 * - Nov 15 - Dec 31 and Jan 1 - Jan 5: Year-End Recap (last full season + new-season sneak peek)
 * - Other months: Regular Season pool with Season-to-Date Recap badge
 */
export function detectDefaultWrappedMode(now: Date = new Date()): {
  mode: WrappedMode;
  seasonBadge: string;
} {
  const month = now.getMonth(); // 0-indexed (0 = Jan, 3 = Apr, 4 = May, 5 = Jun, 10 = Nov, 11 = Dec)
  const day = now.getDate();
  if (month === 3) {
    return { mode: "regular_season", seasonBadge: "Regular Season" };
  }
  if (month === 4 || month === 5) {
    return { mode: "playoffs", seasonBadge: "NBA Playoffs" };
  }
  if ((month === 10 && day >= 15) || month === 11 || (month === 0 && day <= 5)) {
    return { mode: "year_end", seasonBadge: "Year-End Recap" };
  }
  return { mode: "regular_season", seasonBadge: "Season-to-Date Recap" };
}

/** Calendar year used for the annual palette & Year-End wrap (Jan 1-5 belongs to the year that just ended). */
export function getWrappedYearForDate(now: Date = new Date()): number {
  const month = now.getMonth();
  const day = now.getDate();
  if (month === 0 && day <= 5) {
    return now.getFullYear() - 1;
  }
  return now.getFullYear();
}

export function buildWrappedFilename(mode: WrappedMode, username?: string | null): string {
  const userPart = (username ?? "manager")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return `sorare-wrapped-${mode}-${userPart || "manager"}.png`;
}

function formatTeamSlugLabel(slug: string): string {
  return slug
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

function formatSeasonLabel(startYear: number): string {
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

/** Infers the NBA season start year (e.g. Oct 2025 - Sep 2026 -> 2025) from a fixture slug or record timestamp. */
export function inferRecordSeasonStartYear(record: ProProgressRecord, fallbackYear: number): number {
  // Slugs carry the calendar year and the end month, e.g. "nba-1-3-jan-2027" is season 2026-27.
  const slugDate = record.fixtureSlug.match(/(?:\b(jan|feb|mar|apr|may|jun|jul|aug|sep)[a-z]*-)?\b(20\d{2})\b/);
  if (slugDate) {
    const y = Number(slugDate[2]);
    if (y >= 2021 && y <= 2040) return slugDate[1] ? y - 1 : y;
  }
  if (typeof record.updatedAt === "number" && record.updatedAt > 1_600_000_000_000) {
    const d = new Date(record.updatedAt);
    return d.getUTCMonth() >= 9 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  }
  return fallbackYear;
}

function computeManagerPersona(args: {
  rewardHitRatePct: number;
  totalGameWeeks: number;
  totalEssence: number;
  favoriteTeamCount: number;
  totalCardsOwned: number;
  mvpCardL10: number | null;
  longestRewardStreak: number;
  bestAuctionStealLabel: string | null;
}): WrappedManagerPersona {
  const {
    rewardHitRatePct,
    totalGameWeeks,
    totalEssence,
    favoriteTeamCount,
    totalCardsOwned,
    mvpCardL10,
    longestRewardStreak,
    bestAuctionStealLabel,
  } = args;

  if (rewardHitRatePct >= 55 && totalGameWeeks >= 3) {
    return {
      id: "moneyball_architect",
      archetype: "THE MONEYBALL ARCHITECT",
      era: "Efficiency Era",
      slogan: "You don't chase hype - you print rewards with cold-blooded cap math.",
      signatureMove:
        longestRewardStreak >= 2
          ? `${pluralize(longestRewardStreak, "GW")} reward streak`
          : `${rewardHitRatePct}% reward hit rate`,
    };
  }
  if (totalEssence >= 2500) {
    return {
      id: "essence_dragon",
      archetype: "THE ESSENCE DRAGON",
      era: "Vault-Hoarder Era",
      slogan: "Sitting on a mountain of Essence waiting for the perfect craft.",
      signatureMove: `${totalEssence.toLocaleString()} Essence banked`,
    };
  }
  if (totalCardsOwned >= 6 && favoriteTeamCount / Math.max(1, totalCardsOwned) >= 0.35) {
    return {
      id: "franchise_diehard",
      archetype: "THE FRANCHISE DIE-HARD",
      era: "Loyalty Era",
      slogan: "One jersey, full conviction - your gallery bleeds team colors.",
      signatureMove: `${pluralize(favoriteTeamCount, "card")} stacked from one team`,
    };
  }
  if ((mvpCardL10 ?? 0) >= 44) {
    return {
      id: "superstar_scout",
      archetype: "THE SUPERSTAR SCOUT",
      era: "Showtime Era",
      slogan: "You build around 4.5★-5★ franchise engines and let them cook.",
      signatureMove: `${mvpCardL10?.toFixed(1)} L10 cornerstone`,
    };
  }
  if (bestAuctionStealLabel && bestAuctionStealLabel.includes("+")) {
    return {
      id: "market_sniper",
      archetype: "THE MARKET SNIPER",
      era: "Bargain Hunter Era",
      slogan: "Buying dips while everyone else sleeps on the <1h auction clock.",
      signatureMove: bestAuctionStealLabel,
    };
  }
  if (totalGameWeeks >= 4) {
    return {
      id: "ironman_grinder",
      archetype: "THE IRONMAN GRINDER",
      era: "Every-Slate Era",
      slogan: "Never misses a cutoff, always tweaking the final 0.5★ slot.",
      signatureMove: `${pluralize(totalGameWeeks, "Game Week")} locked in`,
    };
  }
  return {
    id: "sleeper_hunter",
    archetype: "THE SLEEPER HUNTER",
    era: "Breakout Era",
    slogan: "Early chapters written, hungry for a breakout reward run.",
    signatureMove: `${pluralize(totalCardsOwned, "card")} scouted & ready`,
  };
}

export function buildFinalsVerdict(args: {
  favoriteTeamSlug: string | null;
  favoriteSource: "profile" | "collection" | "none";
  finalsRecord: NbaFinalsRecord | null;
  seasonLabel: string;
  seedKey: string;
}): WrappedFinalsVerdict {
  const { favoriteTeamSlug, favoriteSource, finalsRecord, seasonLabel, seedKey } = args;
  const favSlug = favoriteTeamSlug ? favoriteTeamSlug.trim().toLowerCase() : null;
  const favName = favSlug ? formatTeamSlugLabel(favSlug) : null;

  if (!finalsRecord) {
    const quote = pickQuote(FINALS_QUOTES.finals_pending, `${seedKey}:pending`, {
      fav: favName ?? "your favorite squad",
    });
    return {
      outcome: "finals_pending",
      seasonLabel,
      favoriteTeamSlug: favSlug,
      favoriteTeamName: favName,
      favoriteSource,
      championSlug: null,
      championName: null,
      runnerUpSlug: null,
      runnerUpName: null,
      seriesScore: null,
      badge: "FINALS WATCH",
      headline: favName ? `${favName} Title Watch` : "NBA Finals Trophy Watch",
      quote,
      subtext: favName
        ? `Detected favorite team (${favoriteSource === "profile" ? "profile" : "most collected"}): ${favName}. Champion verdict unlocks once the Finals conclude.`
        : "Collect cards from your favorite NBA team to unlock personalized Finals & rivalry verdicts.",
      isRivalInvolved: false,
    };
  }

  const champSlug = finalsRecord.championSlug.toLowerCase();
  const runnerSlug = finalsRecord.runnerUpSlug.toLowerCase();
  const rivalWon = Boolean(favSlug && areNbaRivals(favSlug, champSlug));

  let outcome: FinalsVerdictOutcome = "neutral_champ";
  let badge = `${finalsRecord.seasonLabel} CHAMPS`;
  let headline = `${finalsRecord.championName} Won It All`;

  if (favSlug && favSlug === champSlug) {
    outcome = "fav_won_finals";
    badge = "CHAMPIONSHIP BANNER";
    headline = `${finalsRecord.championName} Are Champions!`;
  } else if (favSlug && favSlug === runnerSlug && rivalWon) {
    outcome = "fav_lost_to_rival";
    badge = "RIVALRY HEARTBREAK";
    headline = `${finalsRecord.runnerUpName} Fell to Rival ${finalsRecord.championName}`;
  } else if (favSlug && favSlug === runnerSlug) {
    outcome = "fav_lost_finals";
    badge = "FINALS HEARTBREAK";
    headline = `${finalsRecord.runnerUpName} Came Up Just Short`;
  } else if (rivalWon) {
    outcome = "rival_won_finals";
    badge = "RIVAL ALERT";
    headline = `Rival ${finalsRecord.championName} Took the Crown`;
  }

  const quote = pickQuote(
    FINALS_QUOTES[outcome],
    `${seedKey}:${finalsRecord.seasonEndYear}:${outcome}:${favSlug ?? "none"}`,
    {
      champ: finalsRecord.championName,
      runner: finalsRecord.runnerUpName,
      fav: favName ?? "your squad",
    },
  );

  const seriesSuffix = finalsRecord.seriesScore ? ` (${finalsRecord.seriesScore})` : "";
  const subtext = `${finalsRecord.seasonLabel} NBA Finals: ${finalsRecord.championName} def. ${finalsRecord.runnerUpName}${seriesSuffix}${
    favName ? ` • Your squad: ${favName}` : ""
  }`;

  return {
    outcome,
    seasonLabel: finalsRecord.seasonLabel,
    favoriteTeamSlug: favSlug,
    favoriteTeamName: favName,
    favoriteSource,
    championSlug: champSlug,
    championName: finalsRecord.championName,
    runnerUpSlug: runnerSlug,
    runnerUpName: finalsRecord.runnerUpName,
    seriesScore: finalsRecord.seriesScore ?? null,
    badge,
    headline,
    quote,
    subtext,
    isRivalInvolved: rivalWon,
  };
}

/**
 * Returns true when a timestamp (ms) falls inside the selected Wrapped period window:
 * - regular_season: Oct 1 of seasonYear through Apr 20 of seasonYear + 1
 * - playoffs: Apr 15 through Jul 10 of seasonYear + 1
 * - year_end: Jan 1 through Dec 31 of wrappedYear
 */
export function isTimestampInWrappedPeriod(
  tsMs: number | null | undefined,
  mode: WrappedMode,
  seasonYear: number,
  wrappedYear: number,
): boolean {
  if (typeof tsMs !== "number" || !Number.isFinite(tsMs) || tsMs <= 0) return false;
  if (mode === "year_end") {
    const start = Date.UTC(wrappedYear, 0, 1);
    const end = Date.UTC(wrappedYear + 1, 0, 1);
    return tsMs >= start && tsMs < end;
  }
  if (mode === "playoffs") {
    const start = Date.UTC(seasonYear + 1, 3, 15);
    const end = Date.UTC(seasonYear + 1, 6, 15);
    return tsMs >= start && tsMs <= end;
  }
  const start = Date.UTC(seasonYear, 9, 1);
  const end = Date.UTC(seasonYear + 1, 3, 25);
  return tsMs >= start && tsMs <= end;
}

const VERIFIED_BRONZE_SLOT4_ODDS_PCT: Record<string, { label: string; pct: number }> = {
  GOAT: { label: "Icon (5★)", pct: 0.1 },
  STAR_PLUS: { label: "Star+ (4.5★)", pct: 0.4 },
  STAR: { label: "Star (4★)", pct: 1.5 },
  IMPACT_PLUS: { label: "Key+ (3.5★)", pct: 2.76 },
  IMPACT: { label: "Key (3★)", pct: 15.64 },
  ROSTER_PLUS: { label: "Roster+ (2.5★)", pct: 11.94 },
  ROSTER: { label: "Roster (2★)", pct: 67.66 },
  DNP_PLUS: { label: "Reserve+ (1.5★)", pct: 10.5 },
  DNP: { label: "Reserve (1★)", pct: 59.5 },
};

function inferGameplayTierFromStars(stars: number): string {
  if (stars >= 5) return "GOAT";
  if (stars >= 4.5) return "STAR_PLUS";
  if (stars >= 4) return "STAR";
  if (stars >= 3.5) return "IMPACT_PLUS";
  if (stars >= 3) return "IMPACT";
  if (stars >= 2.5) return "ROSTER_PLUS";
  if (stars >= 2) return "ROSTER";
  if (stars >= 1.5) return "DNP_PLUS";
  return "DNP";
}

function detectCommonEdition(card: GalleryCard): "Legendary" | "Holo" | "Shiny" | "Standard" {
  const ed = `${card.cardEditionName ?? ""} ${card.slug}`.toLowerCase();
  if (ed.includes("legendary")) return "Legendary";
  if (ed.includes("holo")) return "Holo";
  if (ed.includes("shiny")) return "Shiny";
  return "Standard";
}

/**
 * Computes transparent pull odds for a Common/Set card using live Set pack slot #4 odds
 * when available, or verified Sorare Set Bronze #4 / Legendary Chase / Holo edition odds.
 */
export function resolveCommonPullOdds(
  card: GalleryCard,
  setPacks?: SetPackInfo[],
): {
  edition: "Legendary" | "Holo" | "Shiny" | "Standard";
  tierLabel: string;
  oddsPct: number;
  oddsLabel: string;
  oddsSource: string;
} {
  const edition = detectCommonEdition(card);
  const tierKey = (card.gameplayTier ?? inferGameplayTierFromStars(card.starCost)).toUpperCase();
  const fallback =
    VERIFIED_BRONZE_SLOT4_ODDS_PCT[tierKey] ??
    VERIFIED_BRONZE_SLOT4_ODDS_PCT[inferGameplayTierFromStars(card.starCost)] ??
    { label: `${card.starCost}★`, pct: 15.64 };

  // Prefer live Bronze Pack best-slot (#4) odds when loaded from Sorare Shop API
  let livePct: number | null = null;
  let livePackTitle: string | null = null;
  if (Array.isArray(setPacks) && setPacks.length > 0) {
    const bronzePack =
      setPacks.find((p) => /bronze/i.test(p.slug) && !/live-today/i.test(p.slug) && p.slots.length > 0) ??
      setPacks.find((p) => p.slots.length > 0);
    if (bronzePack) {
      const bestSlot = bronzePack.slots[bronzePack.slots.length - 1] ?? [];
      const found = bestSlot.find((o) => o.tier.toUpperCase() === tierKey);
      if (found && found.basisPoints > 0) {
        livePct = Math.round((found.basisPoints / 100) * 100) / 100;
        livePackTitle = bronzePack.title;
      }
    }
  }

  const tierPct = livePct ?? fallback.pct;
  const tierSource = livePackTitle ? `${livePackTitle} Slot #4` : "Bronze Pack Slot #4";

  if (edition === "Legendary") {
    return {
      edition,
      tierLabel: fallback.label,
      oddsPct: 1.0,
      oddsLabel: "1.0% Legendary bonus slot",
      oddsSource: "Legendary Chase Pack",
    };
  }
  if (edition === "Holo") {
    return {
      edition,
      tierLabel: fallback.label,
      oddsPct: 0.5,
      oddsLabel: `0.5% Holo • ${tierPct}% ${fallback.label}`,
      oddsSource: `Full Holo / ${tierSource}`,
    };
  }
  if (edition === "Shiny") {
    return {
      edition,
      tierLabel: fallback.label,
      oddsPct: Math.min(tierPct, 1.0),
      oddsLabel: `1.0% Full Shiny • ${tierPct}% ${fallback.label}`,
      oddsSource: `Shiny / ${tierSource}`,
    };
  }
  return {
    edition,
    tierLabel: fallback.label,
    oddsPct: tierPct,
    oddsLabel: `${tierPct}% ${fallback.label} pull`,
    oddsSource: tierSource,
  };
}

function formatMoneySimple(cents: number, symbol: string): string {
  return `${symbol}${(cents / 100).toFixed(2)}`;
}

/**
 * Builds the multi-slide Wrapped story deck and 16:9 PNG summary payload
 * from local Pro Progress history, persistent Account Activity Ledger,
 * Gallery cards, P&L records, Squad/Solo records, and Essence balances.
 */
export function buildWrappedSummary(params: {
  mode: WrappedMode;
  username?: string | null;
  seasonYear?: number;
  wrappedYear?: number;
  favoriteTeamSlug?: string | null;
  finalsRecordOverride?: NbaFinalsRecord | null;
  progressHistory: ProProgressRecord[];
  galleryCards: GalleryCard[];
  ownershipRecords?: CardOwnershipRecord[];
  activityLedger?: WrappedActivityLedger | null;
  squadSnapshot?: SquadSnapshot | null;
  setPacks?: SetPackInfo[];
  essenceByRarity?: EssenceBalances;
  commonEssence?: number;
  currency?: Currency;
}): WrappedSummaryData {
  const {
    mode,
    username = null,
    seasonYear = getActiveNbaSeasonYear(),
    wrappedYear = getWrappedYearForDate(),
    favoriteTeamSlug: explicitFavoriteTeamSlug = null,
    finalsRecordOverride,
    progressHistory,
    galleryCards,
    ownershipRecords = [],
    activityLedger = null,
    squadSnapshot = null,
    setPacks,
    essenceByRarity,
    commonEssence = 0,
    currency = "EUR",
  } = params;
  const currencySymbol = currency === "USD" ? "$" : "€";

  const meta = MODE_META[mode];
  const seasonLabel = formatSeasonLabel(seasonYear);
  const prevSeasonLabel = formatSeasonLabel(seasonYear - 1);
  const annualPalette = getWrappedPaletteForYear(wrappedYear);

  // Filter history slightly by mode when Playoff fixtures are tagged in slugs; otherwise use full history
  const modeHistory =
    mode === "playoffs"
      ? progressHistory.filter((r) => /playoff|final|postseason/i.test(r.fixtureSlug))
      : progressHistory;
  const effectiveHistory = modeHistory.length > 0 ? modeHistory : progressHistory;

  const weeks = summarizeProHistory(effectiveHistory);
  const totalGameWeeks = weeks.length;
  const totalLineups = weeks.reduce((s, w) => s + w.lineups, 0);
  const rewardedLineups = weeks.reduce((s, w) => s + w.rewarded, 0);
  const cashLineups = weeks.reduce((s, w) => s + w.cash, 0);
  const rewardHitRatePct =
    totalLineups > 0 ? Math.round((rewardedLineups / totalLineups) * 100) : 0;

  const scores = effectiveHistory
    .map((r) => r.score)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const bestScore = scores.length > 0 ? Math.round(Math.max(...scores) * 10) / 10 : null;

  const pcts = weeks
    .map((w) => w.bestTopPct)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const bestTopPct = pcts.length > 0 ? Math.min(...pcts) : null;

  // Longest consecutive GW reward streak across tracked history (chronological)
  let longestRewardStreak = 0;
  let running = 0;
  for (const w of [...weeks].reverse()) {
    if (w.rewarded > 0) {
      running += 1;
      if (running > longestRewardStreak) longestRewardStreak = running;
    } else {
      running = 0;
    }
  }

  // Split history into current vs previous NBA season for YoY comparison & Year-End Sneak Peek
  const prevSeasonRecords = progressHistory.filter(
    (r) => inferRecordSeasonStartYear(r, seasonYear) === seasonYear - 1,
  );
  const currentSeasonRecords = progressHistory.filter(
    (r) => inferRecordSeasonStartYear(r, seasonYear) >= seasonYear,
  );
  const prevWeeks = summarizeProHistory(prevSeasonRecords);
  const currWeeks = summarizeProHistory(currentSeasonRecords);
  const prevLineups = prevWeeks.reduce((s, w) => s + w.lineups, 0);
  const prevRewarded = prevWeeks.reduce((s, w) => s + w.rewarded, 0);
  const prevHitPct = prevLineups > 0 ? Math.round((prevRewarded / prevLineups) * 100) : 0;
  const currLineups = currWeeks.reduce((s, w) => s + w.lineups, 0);
  const currRewarded = currWeeks.reduce((s, w) => s + w.rewarded, 0);
  const currHitPct = currLineups > 0 ? Math.round((currRewarded / currLineups) * 100) : 0;

  const prevScores = prevSeasonRecords
    .map((r) => r.score)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const prevBestScore = prevScores.length > 0 ? Math.round(Math.max(...prevScores) * 10) / 10 : null;
  const currScores = currentSeasonRecords
    .map((r) => r.score)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const currBestScore = currScores.length > 0 ? Math.round(Math.max(...currScores) * 10) / 10 : null;

  const hasPreviousData = prevWeeks.length > 0;
  const gwDelta = currWeeks.length - prevWeeks.length;
  const hitRateDeltaPct = currHitPct - prevHitPct;
  const bestScoreDelta =
    currBestScore !== null && prevBestScore !== null
      ? Math.round((currBestScore - prevBestScore) * 10) / 10
      : null;

  const yoyComparison: WrappedYoyComparison = {
    currentSeasonLabel: seasonLabel,
    previousSeasonLabel: prevSeasonLabel,
    hasPreviousData,
    gwDelta,
    hitRateDeltaPct,
    bestScoreDelta,
    headline: !hasPreviousData
      ? `${seasonLabel} Baseline Set`
      : hitRateDeltaPct > 0
        ? `Up +${hitRateDeltaPct}% Hit Rate vs ${prevSeasonLabel}`
        : hitRateDeltaPct < 0
          ? `${hitRateDeltaPct}% Hit Rate vs ${prevSeasonLabel}`
          : `Steady Pace vs ${prevSeasonLabel}`,
    subtext: !hasPreviousData
      ? `First tracked season in Essentials - next year unlocks full ${prevSeasonLabel} -> ${seasonLabel} YoY comparison.`
      : `${prevSeasonLabel}: ${pluralize(prevWeeks.length, "GW")} (${prevHitPct}% hit) -> ${seasonLabel}: ${pluralize(currWeeks.length, "GW")} (${currHitPct}% hit)${
          bestScoreDelta !== null ? ` • Peak ${bestScoreDelta >= 0 ? "+" : ""}${bestScoreDelta.toFixed(1)} pts` : ""
        }`,
  };

  // Card pools & rarity breakdown
  const proCards = galleryCards.filter((c) => c.rarity !== "common");
  const commonCards = galleryCards.filter((c) => c.rarity === "common");
  const cardPool = proCards.length > 0 ? proCards : galleryCards;
  const cardsBySlug = new Map(galleryCards.map((c) => [c.slug, c]));

  const rarityBreakdown: WrappedRarityBreakdown = {
    unique: 0,
    super_rare: 0,
    rare: 0,
    limited: 0,
    common: 0,
    setLegendary: 0,
    setHolo: 0,
    setShiny: 0,
    setStandard: 0,
  };
  for (const c of galleryCards) {
    rarityBreakdown[c.rarity] += 1;
    if (c.rarity === "common") {
      const ed = detectCommonEdition(c);
      if (ed === "Legendary") rarityBreakdown.setLegendary += 1;
      else if (ed === "Holo") rarityBreakdown.setHolo += 1;
      else if (ed === "Shiny") rarityBreakdown.setShiny += 1;
      else rarityBreakdown.setStandard += 1;
    }
  }

  const isActiveUnsealedCard = (c: GalleryCard): boolean =>
    !c.sealed && c.seasonGamesPlayed !== 0;

  const activeCardPool = cardPool.filter(isActiveUnsealedCard);
  const unsealedCardPool = cardPool.filter((c) => !c.sealed);
  const mvpCandidatePool =
    activeCardPool.length > 0
      ? activeCardPool
      : unsealedCardPool.length > 0
        ? unsealedCardPool
        : cardPool;

  // MVP card: prefer unsealed cards who actually played this season (never stale 0-game sealed cards)
  const mvpCard =
    [...mvpCandidatePool].sort(
      (a, b) =>
        Number(Boolean(b.inSeasonEligible)) - Number(Boolean(a.inSeasonEligible)) ||
        (b.l10 ?? 0) - (a.l10 ?? 0),
    )[0] ?? null;

  // Favorite team collected overall AND specifically this season
  const teamCounts = new Map<string, number>();
  const seasonTeamCounts = new Map<string, number>();
  for (const c of galleryCards) {
    const team = c.cardTeamSlug ?? c.teamSlug;
    if (!team) continue;
    teamCounts.set(team, (teamCounts.get(team) ?? 0) + 1);
    if (c.seasonYear >= seasonYear) {
      seasonTeamCounts.set(team, (seasonTeamCounts.get(team) ?? 0) + 1);
    }
  }
  const topTeamEntry = [...teamCounts.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  const topSeasonTeamEntry =
    [...seasonTeamCounts.entries()].sort((a, b) => b[1] - a[1])[0] ?? topTeamEntry;
  const detectedTeamSlug = topTeamEntry ? topTeamEntry[0] : null;
  const effectiveFavoriteSlug = explicitFavoriteTeamSlug?.trim().toLowerCase() || detectedTeamSlug;
  const favoriteSource: "profile" | "collection" | "none" = explicitFavoriteTeamSlug?.trim()
    ? "profile"
    : detectedTeamSlug
      ? "collection"
      : "none";
  const favoriteTeamName = effectiveFavoriteSlug ? formatTeamSlugLabel(effectiveFavoriteSlug) : null;
  const favoriteTeamCount = effectiveFavoriteSlug ? (teamCounts.get(effectiveFavoriteSlug) ?? 0) : 0;

  // Favorite Player: prefer unsealed cards active this season so sealed 0-game players never hijack Top Player
  const activeGalleryCards = galleryCards.filter(isActiveUnsealedCard);
  const unsealedGalleryCards = galleryCards.filter((c) => !c.sealed);
  const favPlayerPool =
    activeGalleryCards.length > 0
      ? activeGalleryCards
      : unsealedGalleryCards.length > 0
        ? unsealedGalleryCards
        : galleryCards;

  const playerCopyMap = new Map<
    string,
    {
      playerName: string;
      playerSlug: string;
      copiesOwned: number;
      teamName: string | null;
      bestL10: number | null;
      pictureUrl: string | null;
    }
  >();
  for (const c of favPlayerPool) {
    if (!c.playerSlug) continue;
    const prev = playerCopyMap.get(c.playerSlug);
    const l10Val = typeof c.l10 === "number" && Number.isFinite(c.l10) ? c.l10 : null;
    if (!prev) {
      playerCopyMap.set(c.playerSlug, {
        playerName: c.playerName,
        playerSlug: c.playerSlug,
        copiesOwned: 1,
        teamName: c.teamName,
        bestL10: l10Val,
        pictureUrl: c.pictureUrl ?? null,
      });
    } else {
      prev.copiesOwned += 1;
      if (l10Val !== null && (prev.bestL10 === null || l10Val > prev.bestL10)) {
        prev.bestL10 = l10Val;
      }
      if (!prev.pictureUrl && c.pictureUrl) prev.pictureUrl = c.pictureUrl;
    }
  }
  const favoritePlayer =
    [...playerCopyMap.values()].sort(
      (a, b) =>
        b.copiesOwned - a.copiesOwned ||
        (b.bestL10 ?? 0) - (a.bestL10 ?? 0),
    )[0] ?? null;

  // Wildcard Pick: unsealed active low-star sleeper (<= 2.5★) with L5 surge or best L10/star efficiency
  const wildcardCandidates = mvpCandidatePool
    .filter((c) => isActiveUnsealedCard(c) && c.starCost <= 2.5 && (c.l10 ?? 0) >= 12 && c.slug !== mvpCard?.slug)
    .map((c) => {
      const l10 = c.l10 ?? 0;
      const l5 = typeof c.l5 === "number" && Number.isFinite(c.l5) ? c.l5 : null;
      const surgeDelta = l5 !== null ? Math.round((l5 - l10) * 10) / 10 : null;
      const efficiencyRatio = Math.round((l10 / Math.max(1, c.starCost)) * 10) / 10;
      const score = efficiencyRatio + (surgeDelta !== null && surgeDelta > 0 ? surgeDelta * 1.4 : 0);
      return { card: c, l10, l5, surgeDelta, efficiencyRatio, score };
    })
    .sort((a, b) => b.score - a.score);
  const topWildcard = wildcardCandidates[0] ?? null;
  const wildcardPlayer: WrappedIdentityStats["wildcardPlayer"] = topWildcard
    ? {
        playerName: topWildcard.card.playerName,
        playerSlug: topWildcard.card.playerSlug,
        starCost: topWildcard.card.starCost,
        l10: Math.round(topWildcard.l10 * 10) / 10,
        l5: topWildcard.l5 !== null ? Math.round(topWildcard.l5 * 10) / 10 : null,
        surgeDelta: topWildcard.surgeDelta,
        efficiencyRatio: topWildcard.efficiencyRatio,
        reason:
          topWildcard.surgeDelta !== null && topWildcard.surgeDelta >= 3
            ? `${topWildcard.card.starCost}★ sleeper running +${topWildcard.surgeDelta.toFixed(1)} L5 hot`
            : `${topWildcard.card.starCost}★ bargain engine (${topWildcard.efficiencyRatio} pts/★)`,
        pictureUrl: topWildcard.card.pictureUrl ?? null,
      }
    : null;

  const identityStats: WrappedIdentityStats = {
    seasonFavoriteTeamSlug: topSeasonTeamEntry?.[0] ?? null,
    seasonFavoriteTeamName: topSeasonTeamEntry?.[0]
      ? formatTeamSlugLabel(topSeasonTeamEntry[0])
      : null,
    seasonFavoriteTeamCount: topSeasonTeamEntry?.[1] ?? 0,
    favoritePlayer,
    wildcardPlayer,
  };

  // Merge ownership records from Portfolio P&L + persistent Activity Ledger (deduplicated by cardSlug)
  const mergedAcqMap = new Map<string, CardOwnershipRecord>();
  for (const r of activityLedger?.acquisitions ?? []) {
    if (r?.cardSlug) mergedAcqMap.set(r.cardSlug, r);
  }
  for (const r of ownershipRecords) {
    if (!r?.cardSlug) continue;
    const prev = mergedAcqMap.get(r.cardSlug);
    mergedAcqMap.set(r.cardSlug, prev ? { ...prev, ...r } : r);
  }
  const allAcquisitions = Array.from(mergedAcqMap.values());
  const periodAcquisitions = allAcquisitions.filter((r) =>
    isTimestampInWrappedPeriod(r.acquiredAtMs, mode, seasonYear, wrappedYear),
  );
  const effectiveAcquisitions =
    periodAcquisitions.length > 0 ? periodAcquisitions : allAcquisitions;

  // Also infer crafts & rewards from GalleryCard.acquisitionType when full ledger hasn't synced yet
  const craftedSlugs = new Set<string>();
  const rewardedSlugs = new Set<string>();
  let cardsBoughtCount = 0;
  let cardsTradedCount = 0;
  let biggestPurchase: WrappedActivityStats["biggestPurchase"] = null;

  for (const acq of effectiveAcquisitions) {
    if (acq.acquisitionType === "craft") craftedSlugs.add(acq.cardSlug);
    else if (acq.acquisitionType === "reward") rewardedSlugs.add(acq.cardSlug);
    else if (acq.acquisitionType === "trade") cardsTradedCount += 1;
    else if (acq.acquisitionType === "auction" || acq.acquisitionType === "instant_buy") {
      cardsBoughtCount += 1;
      if (
        typeof acq.acquiredPriceCents === "number" &&
        acq.acquiredPriceCents > 0 &&
        (!biggestPurchase || acq.acquiredPriceCents > biggestPurchase.priceCents)
      ) {
        biggestPurchase = {
          playerName: acq.playerName,
          rarity: acq.rarity,
          priceCents: acq.acquiredPriceCents,
          acquisitionType: acq.acquisitionType === "auction" ? "Auction" : "Instant Buy",
        };
      }
    }
  }
  for (const c of proCards) {
    // If the ledger has a dated acquisition for this card outside the selected period, do not leak it back in.
    const datedRec = mergedAcqMap.get(c.slug);
    if (
      periodAcquisitions.length > 0 &&
      datedRec?.acquiredAtMs &&
      !isTimestampInWrappedPeriod(datedRec.acquiredAtMs, mode, seasonYear, wrappedYear)
    ) {
      continue;
    }
    const raw = (c.acquisitionType ?? "").toUpperCase();
    if (raw.includes("CRAFT") || raw.includes("FACTORY")) craftedSlugs.add(c.slug);
    if (raw.includes("REWARD")) rewardedSlugs.add(c.slug);
  }

  const craftedCardsList = Array.from(craftedSlugs)
    .map((slug) => cardsBySlug.get(slug))
    .filter((c): c is GalleryCard => Boolean(c));

  const bestCraftCard =
    [...craftedCardsList].sort(
      (a, b) =>
        Number(b.seasonGamesPlayed !== 0) - Number(a.seasonGamesPlayed !== 0) ||
        (b.lowestAskCents ?? 0) - (a.lowestAskCents ?? 0) ||
        (b.l10 ?? 0) - (a.l10 ?? 0),
    )[0] ?? null;

  const bestCraftByRarity: WrappedActivityStats["bestCraftByRarity"] = {};
  for (const rKey of ["limited", "rare", "super_rare", "unique"] as const) {
    const matching = craftedCardsList.filter((c) => c.rarity === rKey);
    if (matching.length === 0) continue;
    const top = [...matching].sort(
      (a, b) =>
        Number(b.seasonGamesPlayed !== 0) - Number(a.seasonGamesPlayed !== 0) ||
        (b.lowestAskCents ?? 0) - (a.lowestAskCents ?? 0) ||
        (b.l10 ?? 0) - (a.l10 ?? 0),
    )[0];
    bestCraftByRarity[rKey] = {
      playerName: top.playerName,
      rarity: rKey,
      l10: top.l10 !== null ? Math.round(top.l10 * 10) / 10 : null,
      starCost: top.starCost,
      floorCents: top.lowestAskCents ?? null,
      count: matching.length,
    };
  }

  const bestRewardCardObj =
    Array.from(rewardedSlugs)
      .map((slug) => cardsBySlug.get(slug))
      .filter((c): c is GalleryCard => Boolean(c))
      .sort(
        (a, b) =>
          Number(b.seasonGamesPlayed !== 0) - Number(a.seasonGamesPlayed !== 0) ||
          (b.l10 ?? 0) - (a.l10 ?? 0),
      )[0] ?? null;

  const allSales = activityLedger?.sales ?? [];
  const periodSales = allSales.filter((s) =>
    isTimestampInWrappedPeriod(s.soldAtMs, mode, seasonYear, wrappedYear),
  );
  const effectiveSales = periodSales.length > 0 ? periodSales : allSales;
  const topSale =
    [...effectiveSales].sort((a, b) => b.priceCents - a.priceCents)[0] ?? null;
  const totalSalesRevenueCents = effectiveSales.reduce((s, x) => s + x.priceCents, 0);

  const allEssenceEvents = activityLedger?.essenceEarnedEvents ?? [];
  const periodEssenceEvents = allEssenceEvents.filter((e) =>
    isTimestampInWrappedPeriod(e.timestampMs, mode, seasonYear, wrappedYear),
  );
  const essenceEarnedInPeriod = periodEssenceEvents.reduce((s, e) => s + Math.max(0, e.delta), 0);
  const totalEssenceEarnedAllTime = allEssenceEvents.reduce((s, e) => s + Math.max(0, e.delta), 0);

  // Common / Set scrap events
  const allScraps = activityLedger?.scrapEvents ?? [];
  const periodScraps = allScraps.filter((e) =>
    isTimestampInWrappedPeriod(e.timestampMs, mode, seasonYear, wrappedYear),
  );
  const effectiveScraps = periodScraps.length > 0 ? periodScraps : allScraps;
  const scrappedCardsCount = effectiveScraps.reduce((s, e) => s + e.count, 0);
  const scrappedEssenceTotal = effectiveScraps.reduce((s, e) => s + e.essence, 0);

  const activityStats: WrappedActivityStats = {
    essenceEarnedInPeriod,
    totalEssenceEarnedAllTime,
    cardsBoughtCount,
    cardsCraftedCount: craftedSlugs.size,
    cardsRewardedCount: rewardedSlugs.size,
    cardsTradedCount,
    cardsSoldCount: effectiveSales.length,
    totalActionsCount:
      totalLineups +
      cardsBoughtCount +
      craftedSlugs.size +
      rewardedSlugs.size +
      cardsTradedCount +
      effectiveSales.length +
      scrappedCardsCount,
    biggestPurchase,
    biggestSale: topSale
      ? {
          playerName: topSale.playerName,
          rarity: topSale.rarity,
          priceCents: topSale.priceCents,
        }
      : null,
    totalSalesRevenueCents,
    bestCraft: bestCraftCard
      ? {
          playerName: bestCraftCard.playerName,
          rarity: bestCraftCard.rarity,
          l10: bestCraftCard.l10 !== null ? Math.round(bestCraftCard.l10 * 10) / 10 : null,
          starCost: bestCraftCard.starCost,
          floorCents: bestCraftCard.lowestAskCents ?? null,
        }
      : null,
    bestCraftByRarity,
    bestRewardCard: bestRewardCardObj
      ? {
          playerName: bestRewardCardObj.playerName,
          rarity: bestRewardCardObj.rarity,
          l10: bestRewardCardObj.l10 !== null ? Math.round(bestRewardCardObj.l10 * 10) / 10 : null,
          starCost: bestRewardCardObj.starCost,
        }
      : null,
  };

  // XP, Boosting & Sealed Vault Stats
  const xpSnapshots = activityLedger?.xpSnapshots ?? {};
  let totalGalleryXp = 0;
  let xpGainedInPeriod = 0;
  let mostXpDrainedCard: WrappedXpVaultStats["mostXpDrainedCard"] = null;
  let mostBoostedCard: WrappedXpVaultStats["mostBoostedCard"] = null;
  let sealedCardsCount = 0;
  let totalSealingPoints = 0;
  let topSealedCard: WrappedXpVaultStats["topSealedCard"] = null;

  for (const c of proCards) {
    const xp = typeof c.xp === "number" && Number.isFinite(c.xp) ? Math.max(0, Math.round(c.xp)) : 0;
    const snap = xpSnapshots[c.slug];
    const snapInPeriod =
      snap &&
      (!snap.updatedAtMs ||
        isTimestampInWrappedPeriod(snap.updatedAtMs, mode, seasonYear, wrappedYear));
    const xpGain = snap && snapInPeriod ? Math.max(0, snap.latestXp - snap.initialXp) : 0;
    const xpBoostPct = Math.round(((c.powerBreakdown?.xp ?? 0) * 100) * 10) / 10;
    const totalBoostPct = Math.round(((c.powerMultiplier - 1) * 100) * 10) / 10;

    totalGalleryXp += xp;
    xpGainedInPeriod += xpGain;

    if (
      xp > 0 &&
      (!mostXpDrainedCard ||
        xp > mostXpDrainedCard.xp ||
        (xp === mostXpDrainedCard.xp && c.grade > mostXpDrainedCard.grade))
    ) {
      mostXpDrainedCard = {
        playerName: c.playerName,
        rarity: c.rarity,
        xp,
        grade: c.grade,
        xpGain,
        xpBoostPct,
      };
    }

    if (
      totalBoostPct > 0 &&
      (!mostBoostedCard ||
        totalBoostPct > mostBoostedCard.totalBoostPct ||
        (totalBoostPct === mostBoostedCard.totalBoostPct && c.grade > mostBoostedCard.grade))
    ) {
      mostBoostedCard = {
        playerName: c.playerName,
        rarity: c.rarity,
        totalBoostPct,
        xpBoostPct,
        grade: c.grade,
      };
    }

    if (c.sealed) {
      sealedCardsCount += 1;
      const pts = typeof c.sealingPoints === "number" && Number.isFinite(c.sealingPoints) ? c.sealingPoints : 0;
      totalSealingPoints += pts;
      if (!topSealedCard || pts > topSealedCard.sealingPoints) {
        topSealedCard = {
          playerName: c.playerName,
          rarity: c.rarity,
          sealingPoints: pts,
        };
      }
    }
  }

  const xpVaultStats: WrappedXpVaultStats = {
    totalGalleryXp,
    xpGainedInPeriod,
    mostXpDrainedCard,
    mostBoostedCard,
    sealedCardsCount,
    totalSealingPoints,
    topSealedCard,
  };

  // Common / Set Section: Squad #1 & Carries, Biggest Solo Level, Best Common Pull & Odds
  const myNormUser = (username ?? "").trim().toLowerCase().replace(/^@/, "");
  const allLedgerSquadStages = activityLedger?.squadStages ?? [];
  const periodSquadStages = allLedgerSquadStages.filter((st) =>
    isTimestampInWrappedPeriod(st.recordedAtMs, mode, seasonYear, wrappedYear),
  );
  const ledgerSquadStages =
    periodSquadStages.length > 0 ? periodSquadStages : allLedgerSquadStages;
  let squadFirstPlaceCount = 0;
  let squadCarriedCount = 0;
  let squadStagesTracked = ledgerSquadStages.length;
  let squadName: string | null =
    squadSnapshot?.squadName ?? ledgerSquadStages[ledgerSquadStages.length - 1]?.squadName ?? null;

  if (ledgerSquadStages.length > 0) {
    for (const st of ledgerSquadStages) {
      if (st.myRank === 1) squadFirstPlaceCount += 1;
      if (st.carriedStage) squadCarriedCount += 1;
    }
  } else if (squadSnapshot && myNormUser) {
    squadStagesTracked = squadSnapshot.steps.length;
    for (const step of squadSnapshot.steps) {
      const rankIdx = step.lineupUsers.findIndex(
        (u) => u.slug.trim().toLowerCase() === myNormUser || u.nickname.trim().toLowerCase() === myNormUser,
      );
      if (rankIdx === 0) squadFirstPlaceCount += 1;
      if (
        rankIdx >= 0 &&
        rankIdx < Math.max(1, step.minimumLineups || 3) &&
        /^(?:CLAIMED|COMPLETED|WON|FINISHED|SETTLED|ACHIEVED)$/i.test(step.state)
      ) {
        squadCarriedCount += 1;
      }
    }
  }

  const chaseEditionTier: Record<"Legendary" | "Holo" | "Shiny" | "Standard", number> = {
    Legendary: 3,
    Holo: 2,
    Shiny: 1,
    Standard: 1,
  };
  const commonPullCandidates = commonCards.map((card) => ({
    card,
    odds: resolveCommonPullOdds(card, setPacks),
  }));
  const bestCommonEntry =
    commonPullCandidates.sort((a, b) => {
      const chaseDiff = chaseEditionTier[b.odds.edition] - chaseEditionTier[a.odds.edition];
      if (chaseDiff !== 0) return chaseDiff;
      if (a.odds.oddsPct !== b.odds.oddsPct) return a.odds.oddsPct - b.odds.oddsPct;
      if (b.card.starCost !== a.card.starCost) return b.card.starCost - a.card.starCost;
      return (b.card.l10 ?? 0) - (a.card.l10 ?? 0);
    })[0] ?? null;

  const bestCommonPull: WrappedCommonSetStats["bestCommonPull"] = bestCommonEntry
    ? {
        playerName: bestCommonEntry.card.playerName,
        teamName: bestCommonEntry.card.teamName,
        edition: bestCommonEntry.odds.edition,
        starCost: bestCommonEntry.card.starCost,
        tierLabel: bestCommonEntry.odds.tierLabel,
        l10: bestCommonEntry.card.l10 !== null ? Math.round(bestCommonEntry.card.l10 * 10) / 10 : null,
        oddsPct: bestCommonEntry.odds.oddsPct,
        oddsLabel: bestCommonEntry.odds.oddsLabel,
        oddsSource: bestCommonEntry.odds.oddsSource,
        pictureUrl: bestCommonEntry.card.pictureUrl ?? null,
      }
    : null;

  const commonSetStats: WrappedCommonSetStats = {
    totalCommonCards: commonCards.length,
    scrappedCardsCount,
    scrappedEssenceTotal,
    squadName,
    squadFirstPlaceCount,
    squadCarriedCount,
    squadStagesTracked,
    biggestSoloLevel: activityLedger?.soloRecord?.highestLevel ?? 0,
    biggestSoloTarget: activityLedger?.soloRecord?.highestTarget ?? 0,
    soloStagesWon: activityLedger?.soloRecord?.stagesWon ?? 0,
    bestCommonPull,
  };

  // Year-End Sneak Peek: wrap previous season + early peek of current season
  const currentSeasonCards = cardPool.filter((c) => c.seasonYear >= seasonYear);
  const hottestEarlyCard =
    [...currentSeasonCards].sort((a, b) => (b.l10 ?? 0) - (a.l10 ?? 0))[0] ?? mvpCard;
  const yearEndSneakPeek: WrappedSeasonSneakPeek | null =
    mode === "year_end"
      ? {
          prevSeasonLabel,
          currentSeasonLabel: seasonLabel,
          prevSeasonGws: prevWeeks.length,
          prevSeasonLineups: prevLineups,
          prevSeasonHitRatePct: prevHitPct,
          currentSeasonGws: currWeeks.length,
          currentSeasonLineups: currLineups,
          currentSeasonHitRatePct: currHitPct,
          currentSeasonCardsCount: currentSeasonCards.length,
          hottestEarlyCardName: hottestEarlyCard?.playerName ?? null,
          hottestEarlyCardL10: hottestEarlyCard ? Math.round((hottestEarlyCard.l10 ?? 0) * 10) / 10 : null,
          verdictLine:
            currWeeks.length > 0
              ? `${seasonLabel} tip-off peek: ${pluralize(currWeeks.length, "GW")} played (${currHitPct}% hit) with ${pluralize(currentSeasonCards.length, "in-season card")}.`
              : `${seasonLabel} tip-off peek: ${pluralize(currentSeasonCards.length, "new-season card")} locked in - ready for the first reward push.`,
        }
      : null;

  // Total Essence (Pro + Set)
  const proEssence = essenceByRarity
    ? (essenceByRarity.limited ?? 0) +
      (essenceByRarity.rare ?? 0) +
      (essenceByRarity.super_rare ?? 0) +
      (essenceByRarity.unique ?? 0)
    : 0;
  const totalEssence = Math.max(0, Math.round(proEssence + (commonEssence ?? 0)));

  // Best auction steal from merged P&L history (or fallback to best L10/floor value card)
  const pnl = computePortfolioPnl(allAcquisitions, { activeSeasonYear: seasonYear });
  let bestAuctionStealLabel: string | null = null;
  if (pnl.bestAuctionWon && pnl.bestAuctionWon.pnlCents !== null) {
    const sign = pnl.bestAuctionWon.pnlCents >= 0 ? "+" : "-";
    const absAmt = (Math.abs(pnl.bestAuctionWon.pnlCents) / 100).toFixed(2);
    bestAuctionStealLabel = `${pnl.bestAuctionWon.playerName} (${sign}${currencySymbol}${absAmt})`;
  } else {
    const pricedCards = cardPool.filter((c) => c.lowestAskCents && c.lowestAskCents > 0);
    const stealCard =
      [...pricedCards].sort(
        (a, b) =>
          (b.l10 ?? 0) / Math.max(1, (b.lowestAskCents ?? 100) / 100) -
          (a.l10 ?? 0) / Math.max(1, (a.lowestAskCents ?? 100) / 100),
      )[0] ?? null;
    if (stealCard) {
      bestAuctionStealLabel = `${stealCard.playerName} (${(stealCard.l10 ?? 0).toFixed(1)} L10)`;
    }
  }

  const totalFloorCents = cardPool.reduce((s, c) => s + (c.lowestAskCents ?? 0), 0);

  const persona = computeManagerPersona({
    rewardHitRatePct,
    totalGameWeeks,
    totalEssence,
    favoriteTeamCount,
    totalCardsOwned: galleryCards.length,
    mvpCardL10: mvpCard ? Math.round((mvpCard.l10 ?? 0) * 10) / 10 : null,
    longestRewardStreak,
    bestAuctionStealLabel,
  });

  // Resolve NBA Finals record: explicit override > season's Finals > reigning champion in Year-End mode
  const targetFinalsEndYear = mode === "year_end" ? seasonYear : seasonYear + 1;
  const resolvedFinalsRecord =
    finalsRecordOverride !== undefined
      ? finalsRecordOverride
      : (NBA_FINALS_HISTORY[targetFinalsEndYear] ??
        (mode === "year_end" ? (NBA_FINALS_HISTORY[targetFinalsEndYear - 1] ?? null) : null));

  const finalsVerdict = buildFinalsVerdict({
    favoriteTeamSlug: effectiveFavoriteSlug,
    favoriteSource,
    finalsRecord: resolvedFinalsRecord,
    seasonLabel: resolvedFinalsRecord?.seasonLabel ?? seasonLabel,
    seedKey: `${username ?? "manager"}:${wrappedYear}:${mode}`,
  });

  const overviewEyebrow =
    mode === "year_end"
      ? `${prevSeasonLabel} -> ${seasonLabel} YEAR-END WRAPPED`
      : `${seasonLabel} ${meta.title.toUpperCase()}`;

  const essenceDisplayMetric =
    essenceEarnedInPeriod > 0
      ? `+${essenceEarnedInPeriod.toLocaleString()} E`
      : `${totalEssence.toLocaleString()} E`;

  const slides: WrappedSlide[] = [
    {
      id: "overview",
      eyebrow: overviewEyebrow,
      teaserLine: "First up: let's see how often you stepped onto the hardwood...",
      revealable: false,
      headline:
        totalGameWeeks > 0
          ? totalGameWeeks === 1
            ? "First Game Week on the board"
            : "You showed up every Game Week"
          : "Ready for tip-off",
      metric: totalGameWeeks > 0 ? pluralize(totalGameWeeks, "GW") : pluralize(galleryCards.length, "Card"),
      subtext:
        totalLineups > 0
          ? `${pluralize(totalLineups, "lineup")} submitted • ${rewardedLineups} rewarded (${rewardHitRatePct}% hit rate)`
          : "Sync your Sorare Lineups tab to track every Game Week automatically.",
      accent: "sky",
    },
    {
      id: "peak",
      eyebrow: mode === "regular_season" ? "PEAK & YEAR-OVER-YEAR" : "PEAK PERFORMANCE",
      teaserLine: "One Game Week, every rotation clicked at once...",
      revealable: true,
      headline: bestScore !== null ? "Your highest scoring lineup" : "Chase your first reward",
      metric: bestScore !== null ? `${bestScore.toFixed(1)} PTS` : "--",
      subtext:
        [
          bestTopPct !== null ? `Best finish: Top ${bestTopPct}%` : null,
          longestRewardStreak > 0 ? `Best streak: ${pluralize(longestRewardStreak, "GW")}` : null,
          cashLineups > 0 ? pluralize(cashLineups, "cash finish", "cash finishes") : null,
        ]
          .filter(Boolean)
          .join(" • ") || "Your best Game Week finish will appear here once tracked.",
      accent: "emerald",
    },
    {
      id: "activity",
      eyebrow: "ESSENCE, RARITY & GRIND",
      teaserLine: "You didn't just watch - look at everything you stacked...",
      revealable: true,
      headline:
        essenceEarnedInPeriod > 0
          ? "Essence earned this period"
          : "Your Essence Vault & Collection Mix",
      metric: essenceDisplayMetric,
      subtext:
        activityStats.totalActionsCount > 0
          ? `${pluralize(activityStats.totalActionsCount, "tracked move")} • ${pluralize(proCards.length, "Pro card")} & ${pluralize(commonCards.length, "Set card")}`
          : `${pluralize(galleryCards.length, "card")} across ${[
              rarityBreakdown.unique > 0 ? `${rarityBreakdown.unique} Unique` : null,
              rarityBreakdown.super_rare > 0 ? `${rarityBreakdown.super_rare} SR` : null,
              rarityBreakdown.rare > 0 ? `${rarityBreakdown.rare} Rare` : null,
              rarityBreakdown.limited > 0 ? `${rarityBreakdown.limited} Limited` : null,
            ]
              .filter(Boolean)
              .join(" • ") || "your gallery"}`,
      accent: "violet",
    },
    {
      id: "xp_vault",
      eyebrow: "TRAINING ROOM & VAULT",
      teaserLine: "One card got the royal treatment in your training room...",
      revealable: true,
      headline: mostXpDrainedCard
        ? `Most XP drained into ${mostXpDrainedCard.playerName}`
        : mostBoostedCard
          ? `Most boosted: ${mostBoostedCard.playerName}`
          : "Training Room & Sealed Vault",
      metric: mostXpDrainedCard
        ? `${mostXpDrainedCard.xp.toLocaleString()} XP`
        : totalGalleryXp > 0
          ? `${totalGalleryXp.toLocaleString()} XP`
          : `${pluralize(sealedCardsCount, "Sealed")}`,
      subtext:
        [
          mostXpDrainedCard ? `Grade ${mostXpDrainedCard.grade}` : null,
          mostBoostedCard ? `Top boost: ${mostBoostedCard.playerName} (+${mostBoostedCard.totalBoostPct}%)` : null,
          sealedCardsCount > 0
            ? `${pluralize(sealedCardsCount, "sealed card")} (${totalSealingPoints} VP)`
            : null,
        ]
          .filter(Boolean)
          .join(" • ") || "Load your Pro gallery to unlock XP training & Vault stats.",
      accent: "sky",
    },
    {
      id: "market",
      eyebrow: "MARKET, SALES & CRAFTS",
      teaserLine: "Biggest payday, boldest buy, and sharpest craft...",
      revealable: true,
      headline: activityStats.biggestSale
        ? `Biggest Sale: ${activityStats.biggestSale.playerName}`
        : activityStats.biggestPurchase
          ? `Biggest Buy: ${activityStats.biggestPurchase.playerName}`
          : activityStats.bestCraft
            ? `Best Craft: ${activityStats.bestCraft.playerName}`
            : bestAuctionStealLabel ?? "Market & Craft Ledger",
      metric: activityStats.biggestSale
        ? formatMoneySimple(activityStats.biggestSale.priceCents, currencySymbol)
        : activityStats.biggestPurchase
          ? formatMoneySimple(activityStats.biggestPurchase.priceCents, currencySymbol)
          : `${totalEssence.toLocaleString()} E`,
      subtext:
        [
          activityStats.bestCraft ? `Best craft: ${activityStats.bestCraft.playerName}` : null,
          activityStats.biggestPurchase
            ? `Top buy: ${activityStats.biggestPurchase.playerName} (${formatMoneySimple(activityStats.biggestPurchase.priceCents, currencySymbol)})`
            : null,
          totalFloorCents > 0
            ? `Pro floor: ${formatMoneySimple(totalFloorCents, currencySymbol)}`
            : null,
        ]
          .filter(Boolean)
          .join(" • ") || "Click Sync Account History to store purchases, sales & crafts locally.",
      accent: "violet",
    },
    {
      id: "mvp",
      eyebrow: "FRANCHISE, TEAM & WILDCARD",
      teaserLine: "Your gallery has a favorite jersey - and a sneaky wildcard...",
      revealable: true,
      headline: mvpCard ? mvpCard.playerName : "No cards scanned yet",
      metric: mvpCard ? `${(mvpCard.l10 ?? 0).toFixed(1)} L10` : "--",
      subtext: identityStats.seasonFavoriteTeamName
        ? `Most collected this season: ${identityStats.seasonFavoriteTeamName} (${pluralize(identityStats.seasonFavoriteTeamCount, "card")})`
        : favoriteTeamName
          ? `Favorite team collected: ${favoriteTeamName} (${pluralize(favoriteTeamCount, "card")})`
          : `${pluralize(galleryCards.length, "card")} in gallery`,
      accent: "amber",
    },
    {
      id: "common_set",
      eyebrow: "COMMON & SET ARCADE",
      teaserLine: "Over on the Set court: pulls, scraps, Solo & Squad carries...",
      revealable: true,
      headline: bestCommonPull
        ? `Best Pull: ${bestCommonPull.playerName}`
        : commonCards.length > 0
          ? `${pluralize(commonCards.length, "Set Card")} Collected`
          : "Set Arcade & Squad Hub",
      metric: bestCommonPull
        ? `${bestCommonPull.oddsPct}% ODDS`
        : scrappedCardsCount > 0
          ? `${scrappedCardsCount} SCRAPPED`
          : `${commonCards.length} SET`,
      subtext:
        [
          squadFirstPlaceCount > 0
            ? `Placed #1 in Squad ${pluralize(squadFirstPlaceCount, "time")}`
            : null,
          squadCarriedCount > 0
            ? `Carried squad through ${pluralize(squadCarriedCount, "stage")}`
            : null,
          commonSetStats.biggestSoloLevel > 0
            ? `Biggest Solo: Lv.${commonSetStats.biggestSoloLevel} (${commonSetStats.biggestSoloTarget} PTS)`
            : null,
          scrappedCardsCount > 0
            ? `${pluralize(scrappedCardsCount, "card")} scrapped`
            : null,
        ]
          .filter(Boolean)
          .join(" • ") ||
        (bestCommonPull
          ? `${bestCommonPull.edition} • ${bestCommonPull.oddsLabel} (${bestCommonPull.oddsSource})`
          : "Scan Set Squad & Solo pages to unlock your Common & Set career highlights."),
      accent: "sky",
    },
    ...(mode === "playoffs" || (mode === "regular_season" && finalsVerdict.outcome !== "finals_pending")
      ? [
          {
            id: "finals",
            eyebrow: finalsVerdict.badge,
            teaserLine: "June arrived. Only one franchise hoisted the Larry O'Brien...",
            revealable: true,
            headline: finalsVerdict.headline,
            metric: finalsVerdict.championName
              ? finalsVerdict.seriesScore
                ? `${finalsVerdict.seriesScore} FINALS`
                : "NBA CHAMPS"
              : "WATCH",
            subtext: finalsVerdict.quote,
            accent: "amber" as const,
          },
        ]
      : []),
    {
      id: "summary",
      eyebrow: `${persona.archetype}`,
      teaserLine: "Put it all together, and we know your exact manager DNA...",
      revealable: true,
      headline: username ? `@${username.replace(/^@/, "")}` : "Sorare NBA Manager",
      metric: `${rewardHitRatePct}% HIT RATE`,
      subtext: persona.slogan,
      accent: "emerald",
    },
  ];

  return {
    mode,
    title: meta.title,
    subtitle: meta.subtitle,
    username,
    seasonLabel,
    wrappedYear,
    annualPalette,
    persona,
    yearEndSneakPeek,
    yoyComparison,
    finalsVerdict,
    totalGameWeeks,
    totalLineups,
    rewardedLineups,
    cashLineups,
    rewardHitRatePct,
    bestScore,
    bestTopPct,
    longestRewardStreak,
    mvpCardName: mvpCard?.playerName ?? null,
    mvpCardL10: mvpCard ? Math.round((mvpCard.l10 ?? 0) * 10) / 10 : null,
    bestAuctionStealLabel,
    favoriteTeamSlug: effectiveFavoriteSlug,
    favoriteTeamName,
    favoriteTeamCount,
    totalEssence,
    totalCardsOwned: galleryCards.length,
    totalFloorCents,
    currency,
    activityStats,
    xpVaultStats,
    rarityBreakdown,
    identityStats,
    commonSetStats,
    hasSyncedLedger: Boolean(activityLedger?.lastSyncedAtMs),
    ledgerSyncedAtMs: activityLedger?.lastSyncedAtMs ?? null,
    slides,
  };
}
