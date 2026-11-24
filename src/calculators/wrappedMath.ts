import type {
  CardOwnershipRecord,
  Currency,
  EssenceBalances,
  GalleryCard,
  ProProgressRecord,
  WrappedMode,
} from "../shared/types";
import { computePortfolioPnl } from "./portfolioMath";
import { summarizeProHistory } from "./proProgressMath";

export interface WrappedSlide {
  id: string;
  eyebrow: string;
  headline: string;
  metric: string;
  subtext: string;
  accent: "emerald" | "sky" | "amber" | "violet";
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
 * 2026 stays Vice City Neon Pink/Magenta (GTA VI launch year tribute);
 * subsequent years deterministically cycle through curated signature themes.
 */
export const WRAPPED_ANNUAL_PALETTES: readonly WrappedAnnualPalette[] = [
  {
    year: 2026,
    id: "vice_city_pink",
    name: "Vice City Neon",
    editionLabel: "VICE CITY EDITION",
    tagline: "Neon pink skies, late-night lineups & pure synthwave heat",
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

/** Infers the NBA season start year (e.g. Oct 2025 - Sep 2026 -> 2025) from a record timestamp or fixture slug. */
function inferRecordSeasonStartYear(record: ProProgressRecord, fallbackYear: number): number {
  const slugYear = record.fixtureSlug.match(/\b(20\d{2})\b/);
  if (slugYear) {
    const y = Number(slugYear[1]);
    if (y >= 2021 && y <= 2040) return y;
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
 * Builds the multi-slide Wrapped story deck and 16:9 PNG summary payload
 * from local Pro Progress history, Gallery cards, P&L records, and Essence balances.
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
  essenceByRarity?: EssenceBalances;
  commonEssence?: number;
  currency?: Currency;
}): WrappedSummaryData {
  const {
    mode,
    username = null,
    seasonYear = 2026,
    wrappedYear = getWrappedYearForDate(),
    favoriteTeamSlug: explicitFavoriteTeamSlug = null,
    finalsRecordOverride,
    progressHistory,
    galleryCards,
    ownershipRecords = [],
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
      ? `First tracked season in Essentials - next year unlocks full ${prevSeasonLabel} → ${seasonLabel} YoY comparison.`
      : `${prevSeasonLabel}: ${pluralize(prevWeeks.length, "GW")} (${prevHitPct}% hit) → ${seasonLabel}: ${pluralize(currWeeks.length, "GW")} (${currHitPct}% hit)${
          bestScoreDelta !== null ? ` • Peak ${bestScoreDelta >= 0 ? "+" : ""}${bestScoreDelta.toFixed(1)} pts` : ""
        }`,
  };

  // MVP card: highest L10 pro card (fallback to any card)
  const proCards = galleryCards.filter((c) => c.rarity !== "common");
  const cardPool = proCards.length > 0 ? proCards : galleryCards;
  const mvpCard =
    [...cardPool].sort((a, b) => (b.l10 ?? 0) - (a.l10 ?? 0))[0] ?? null;

  // Favorite team collected (prefer Pro cards when tied, then all cards)
  const teamCounts = new Map<string, number>();
  for (const c of galleryCards) {
    if (!c.teamSlug) continue;
    teamCounts.set(c.teamSlug, (teamCounts.get(c.teamSlug) ?? 0) + 1);
  }
  const topTeamEntry = [...teamCounts.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  const detectedTeamSlug = topTeamEntry ? topTeamEntry[0] : null;
  const effectiveFavoriteSlug = explicitFavoriteTeamSlug?.trim().toLowerCase() || detectedTeamSlug;
  const favoriteSource: "profile" | "collection" | "none" = explicitFavoriteTeamSlug?.trim()
    ? "profile"
    : detectedTeamSlug
      ? "collection"
      : "none";
  const favoriteTeamName = effectiveFavoriteSlug ? formatTeamSlugLabel(effectiveFavoriteSlug) : null;
  const favoriteTeamCount = effectiveFavoriteSlug ? (teamCounts.get(effectiveFavoriteSlug) ?? 0) : 0;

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

  // Best auction steal from P&L history (or fallback to best L10/floor value card)
  const pnl = computePortfolioPnl(ownershipRecords, { activeSeasonYear: seasonYear });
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
      ? `${prevSeasonLabel} → ${seasonLabel} ${annualPalette.editionLabel}`
      : `${seasonLabel} ${meta.title.toUpperCase()}`;

  const slides: WrappedSlide[] = [
    {
      id: "overview",
      eyebrow: overviewEyebrow,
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
      id: "mvp",
      eyebrow: "FRANCHISE CORNERSTONE",
      headline: mvpCard ? mvpCard.playerName : "No cards scanned yet",
      metric: mvpCard ? `${(mvpCard.l10 ?? 0).toFixed(1)} L10` : "--",
      subtext: favoriteTeamName
        ? `Favorite team collected: ${favoriteTeamName} (${pluralize(favoriteTeamCount, "card")})`
        : `${pluralize(galleryCards.length, "card")} in gallery`,
      accent: "amber",
    },
    {
      id: "market",
      eyebrow: "MARKET & ESSENCE",
      headline: bestAuctionStealLabel ?? "Essence Vault",
      metric: `${totalEssence.toLocaleString()} E`,
      subtext:
        totalFloorCents > 0
          ? `Est. Pro Gallery Floor: ${currencySymbol}${(totalFloorCents / 100).toFixed(2)} across ${pluralize(proCards.length, "Pro card")}`
          : "Scan Gallery floors & P&L history to unlock your best auction steal.",
      accent: "violet",
    },
    ...(mode === "playoffs" || (mode === "regular_season" && finalsVerdict.outcome !== "finals_pending")
      ? [
          {
            id: "finals",
            eyebrow: finalsVerdict.badge,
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
    slides,
  };
}
