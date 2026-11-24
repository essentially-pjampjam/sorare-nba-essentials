import {
  ChevronLeft,
  ChevronRight,
  Download,
  Pause,
  Play,
  RefreshCw,
  Shield,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildWrappedSummary,
  detectDefaultWrappedMode,
  NBA_TEAM_RIVALRIES,
  pluralize,
  type NbaFinalsRecord,
} from "../../calculators/wrappedMath";
import { getActiveNbaSeasonYear, NBA_TEAM_META } from "../../shared/constants";
import type {
  CardOwnershipRecord,
  Currency,
  EssenceBalances,
  GalleryCard,
  ProProgressRecord,
  SetPackInfo,
  SquadSnapshot,
  WrappedActivityLedger,
  WrappedMode,
} from "../../shared/types";
import {
  getNbaFinalsResult,
  getSetPackAdvisor,
  getSquadSnapshot,
  getWrappedActivityLedger,
  syncWrappedActivity,
} from "../api";
import { shareWrappedCard } from "../utils/wrappedShareCard";

interface WrappedModalProps {
  open: boolean;
  onClose: () => void;
  username: string | null;
  progressHistory: ProProgressRecord[];
  galleryCards: GalleryCard[];
  ownershipRecords?: CardOwnershipRecord[];
  essenceByRarity?: EssenceBalances;
  commonEssence?: number;
  currency?: Currency;
  favoriteTeamSlug?: string | null;
  onChangeFavoriteTeam?: (slug: string) => void;
  initialActivityLedger?: WrappedActivityLedger | null;
  initialSquadSnapshot?: SquadSnapshot | null;
  initialSetPacks?: SetPackInfo[];
}

interface SlideTheme {
  shell: string;
  spotlight: string;
  badge: string;
  metric: string;
  barFill: string;
  chip: string;
}

const SLIDE_THEMES: Record<string, SlideTheme> = {
  overview: {
    shell: "border-fuchsia-400/35 from-[#1b102d] via-[#101324] to-[#090b12]",
    spotlight:
      "radial-gradient(85% 75% at 15% 10%, rgba(217, 70, 239, 0.28), transparent 65%), radial-gradient(70% 65% at 90% 90%, rgba(56, 189, 248, 0.2), transparent 65%)",
    badge: "border-fuchsia-300/45 bg-fuchsia-500/20 text-fuchsia-100",
    metric: "bg-gradient-to-r from-white via-fuchsia-100 to-sky-200 bg-clip-text text-transparent",
    barFill: "from-purple-500 via-fuchsia-500 to-pink-500",
    chip: "border-fuchsia-400/25 bg-fuchsia-950/50 text-fuchsia-100",
  },
  peak: {
    shell: "border-emerald-400/35 from-[#0d221d] via-[#0e1522] to-[#090b12]",
    spotlight:
      "radial-gradient(85% 75% at 15% 10%, rgba(16, 185, 129, 0.28), transparent 65%), radial-gradient(70% 65% at 90% 90%, rgba(56, 189, 248, 0.18), transparent 65%)",
    badge: "border-emerald-300/45 bg-emerald-500/20 text-emerald-100",
    metric: "bg-gradient-to-r from-white via-emerald-200 to-teal-300 bg-clip-text text-transparent",
    barFill: "from-emerald-400 to-teal-300",
    chip: "border-emerald-400/25 bg-emerald-950/50 text-emerald-100",
  },
  activity: {
    shell: "border-fuchsia-400/35 from-[#211033] via-[#111225] to-[#090b12]",
    spotlight:
      "radial-gradient(85% 75% at 15% 10%, rgba(192, 132, 252, 0.3), transparent 65%), radial-gradient(70% 65% at 88% 88%, rgba(236, 72, 153, 0.22), transparent 65%)",
    badge: "border-fuchsia-300/45 bg-fuchsia-500/20 text-fuchsia-100",
    metric: "bg-gradient-to-r from-white via-fuchsia-100 to-pink-200 bg-clip-text text-transparent",
    barFill: "from-fuchsia-400 via-purple-400 to-pink-400",
    chip: "border-fuchsia-400/25 bg-fuchsia-950/50 text-fuchsia-100",
  },
  xp_vault: {
    shell: "border-cyan-400/35 from-[#0b1f2e] via-[#101425] to-[#090b12]",
    spotlight:
      "radial-gradient(85% 75% at 15% 10%, rgba(34, 211, 238, 0.28), transparent 65%), radial-gradient(70% 65% at 88% 88%, rgba(167, 139, 250, 0.24), transparent 65%)",
    badge: "border-cyan-300/45 bg-cyan-500/20 text-cyan-100",
    metric: "bg-gradient-to-r from-white via-cyan-100 to-violet-200 bg-clip-text text-transparent",
    barFill: "from-cyan-400 via-sky-400 to-violet-400",
    chip: "border-cyan-400/25 bg-cyan-950/50 text-cyan-100",
  },
  mvp: {
    shell: "border-sky-400/35 from-[#0f1d32] via-[#111326] to-[#090b12]",
    spotlight:
      "radial-gradient(85% 75% at 18% 12%, rgba(56, 189, 248, 0.28), transparent 65%), radial-gradient(70% 65% at 88% 88%, rgba(168, 85, 247, 0.24), transparent 65%)",
    badge: "border-sky-300/45 bg-sky-500/20 text-sky-100",
    metric: "bg-gradient-to-r from-white via-sky-100 to-indigo-200 bg-clip-text text-transparent",
    barFill: "from-sky-400 to-indigo-400",
    chip: "border-sky-400/25 bg-sky-950/50 text-sky-100",
  },
  market: {
    shell: "border-violet-400/35 from-[#1b1130] via-[#121224] to-[#090b12]",
    spotlight:
      "radial-gradient(85% 75% at 15% 10%, rgba(139, 92, 246, 0.3), transparent 65%), radial-gradient(70% 65% at 88% 88%, rgba(236, 72, 153, 0.22), transparent 65%)",
    badge: "border-violet-300/45 bg-violet-500/20 text-violet-100",
    metric: "bg-gradient-to-r from-white via-violet-100 to-fuchsia-200 bg-clip-text text-transparent",
    barFill: "from-violet-400 to-fuchsia-400",
    chip: "border-violet-400/25 bg-violet-950/50 text-violet-100",
  },
  common_set: {
    shell: "border-slate-300/35 from-[#1a1d2a] via-[#131524] to-[#090b12]",
    spotlight:
      "radial-gradient(85% 75% at 15% 10%, rgba(217, 217, 217, 0.24), transparent 65%), radial-gradient(70% 65% at 88% 88%, rgba(192, 132, 252, 0.26), transparent 65%)",
    badge: "border-slate-200/45 bg-white/15 text-slate-100",
    metric: "bg-gradient-to-r from-white via-slate-100 to-purple-200 bg-clip-text text-transparent",
    barFill: "from-slate-200 via-purple-300 to-fuchsia-400",
    chip: "border-white/20 bg-white/8 text-slate-100",
  },
  summary: {
    shell: "border-pink-400/40 from-[#230e2c] via-[#131126] to-[#090b12]",
    spotlight:
      "radial-gradient(85% 75% at 15% 10%, rgba(236, 72, 153, 0.3), transparent 65%), radial-gradient(75% 70% at 88% 88%, rgba(124, 58, 237, 0.28), transparent 65%)",
    badge: "border-pink-300/45 bg-pink-500/20 text-pink-100",
    metric: "bg-gradient-to-r from-white via-pink-100 to-fuchsia-200 bg-clip-text text-transparent",
    barFill: "from-purple-500 via-fuchsia-500 to-pink-500",
    chip: "border-pink-400/25 bg-pink-950/50 text-pink-100",
  },
};

function getTeamAccentColor(teamSlug?: string | null): string {
  if (!teamSlug) return "#d946ef";
  return NBA_TEAM_META[teamSlug]?.color ?? "#d946ef";
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function formatCents(cents: number, symbol: string): string {
  return `${symbol}${(cents / 100).toFixed(2)}`;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Smooth ease-out count-up animation for the hero metric text on slide reveal.
 * Renders the exact final string immediately during SSR or when prefers-reduced-motion is enabled.
 */
function useAnimatedMetricText(targetText: string, active: boolean): string {
  const [display, setDisplay] = useState(targetText);

  useEffect(() => {
    if (!active || prefersReducedMotion()) {
      setDisplay(targetText);
      return;
    }
    const match = targetText.match(/^([^\d-]*?)(\d[\d,]*(?:\.\d+)?)(.*)$/);
    if (!match) {
      setDisplay(targetText);
      return;
    }
    const prefix = match[1];
    const rawNum = match[2];
    const suffix = match[3];
    const hasCommas = rawNum.includes(",");
    const decIdx = rawNum.indexOf(".");
    const decimals = decIdx >= 0 ? rawNum.length - decIdx - 1 : 0;
    const endVal = Number(rawNum.replace(/,/g, ""));
    if (!Number.isFinite(endVal) || endVal <= 0) {
      setDisplay(targetText);
      return;
    }

    const durationMs = 850;
    let rafId = 0;
    const startTs = performance.now();

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTs) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const val = endVal * eased;
      const formatted =
        decimals > 0
          ? val.toFixed(decimals)
          : hasCommas
            ? Math.round(val).toLocaleString()
            : String(Math.round(val));
      setDisplay(`${prefix}${formatted}${suffix}`);
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setDisplay(targetText);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [targetText, active]);

  return display;
}

const ALL_NBA_TEAM_OPTIONS = Object.keys(NBA_TEAM_RIVALRIES)
  .sort()
  .map((slug) => ({
    slug,
    label: slug
      .split("-")
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
      .join(" "),
  }));

export function WrappedModal({
  open,
  onClose,
  username,
  progressHistory,
  galleryCards,
  ownershipRecords = [],
  essenceByRarity,
  commonEssence = 0,
  currency = "EUR",
  favoriteTeamSlug = null,
  onChangeFavoriteTeam,
  initialActivityLedger = null,
  initialSquadSnapshot = null,
  initialSetPacks,
}: WrappedModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const seasonalDefault = useMemo(() => detectDefaultWrappedMode(), []);
  const [mode, setMode] = useState<WrappedMode>(seasonalDefault.mode);
  const [slideIdx, setSlideIdx] = useState(0);
  const [navDir, setNavDir] = useState<"forward" | "backward">("forward");
  const [isTeasing, setIsTeasing] = useState(false);
  const [autoPlay, setAutoPlay] = useState(false);
  const [holdPaused, setHoldPaused] = useState(false);
  const remainingPlayMsRef = useRef(11000);
  const playStartedAtRef = useRef<number | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [liveFinalsRecord, setLiveFinalsRecord] = useState<NbaFinalsRecord | null | undefined>(
    undefined,
  );
  const [activityLedger, setActivityLedger] = useState<WrappedActivityLedger | null>(
    initialActivityLedger,
  );
  const [squadSnapshot, setSquadSnapshot] = useState<SquadSnapshot | null>(initialSquadSnapshot);
  const [setPacks, setSetPacks] = useState<SetPackInfo[] | undefined>(initialSetPacks);
  const [syncingHistory, setSyncingHistory] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const activeSeasonYear = getActiveNbaSeasonYear();
  const targetFinalsEndYear = mode === "year_end" ? activeSeasonYear : activeSeasonYear + 1;

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open) {
      setSlideIdx(0);
      setNavDir("forward");
      setIsTeasing(false);
      setAutoPlay(false);
      setHoldPaused(false);
      setExportStatus(null);
      setSyncNotice(null);
      if (!el.open) {
        el.showModal();
      }
    } else if (el.open) {
      el.close();
    }
  }, [open]);

  // Load persisted local Wrapped ledger, saved Squad snapshot, Set pack odds, and live Finals record on open
  useEffect(() => {
    if (!open || typeof chrome === "undefined" || !chrome.runtime?.sendMessage) return;
    let cancelled = false;
    setLiveFinalsRecord(undefined);

    void getNbaFinalsResult(targetFinalsEndYear)
      .then((rec) => {
        if (!cancelled && rec) setLiveFinalsRecord(rec);
      })
      .catch(() => {});

    void getWrappedActivityLedger(username ?? undefined)
      .then((ledger) => {
        if (!cancelled && ledger) setActivityLedger(ledger);
      })
      .catch(() => {});

    void getSquadSnapshot()
      .then((snap) => {
        if (!cancelled && snap) setSquadSnapshot(snap);
      })
      .catch(() => {});

    void getSetPackAdvisor()
      .then((adv) => {
        if (!cancelled && adv?.packs?.length) setSetPacks(adv.packs);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [open, targetFinalsEndYear, username]);

  const handleSyncHistory = useCallback(
    async (forceRefresh = false) => {
      if (!username || syncingHistory) return;
      setSyncingHistory(true);
      setSyncNotice(null);
      try {
        const updated = await syncWrappedActivity(username, currency, forceRefresh);
        setActivityLedger(updated);
        const totalItems = updated.acquisitions.length + updated.sales.length;
        setSyncNotice(
          `Saved ${pluralize(totalItems, "record")} locally (${updated.syncedWithAuth.toUpperCase()})`,
        );
      } catch (err) {
        setSyncNotice(err instanceof Error ? err.message : "History sync failed");
      } finally {
        setSyncingHistory(false);
      }
    },
    [username, currency, syncingHistory],
  );

  const summary = useMemo(
    () =>
      buildWrappedSummary({
        mode,
        username,
        seasonYear: activeSeasonYear,
        favoriteTeamSlug: favoriteTeamSlug || null,
        ...(liveFinalsRecord ? { finalsRecordOverride: liveFinalsRecord } : {}),
        progressHistory,
        galleryCards,
        ownershipRecords,
        activityLedger,
        squadSnapshot,
        setPacks,
        essenceByRarity,
        commonEssence,
        currency,
      }),
    [
      mode,
      username,
      activeSeasonYear,
      favoriteTeamSlug,
      liveFinalsRecord,
      progressHistory,
      galleryCards,
      ownershipRecords,
      activityLedger,
      squadSnapshot,
      setPacks,
      essenceByRarity,
      commonEssence,
      currency,
    ],
  );

  const topRosterCards = useMemo(() => {
    const proCards = galleryCards.filter((c) => c.rarity !== "common");
    const basePool = proCards.length > 0 ? proCards : galleryCards;
    const activePool = basePool.filter((c) => !c.sealed && c.seasonGamesPlayed !== 0);
    const unsealedPool = basePool.filter((c) => !c.sealed);
    const pool =
      activePool.length > 0 ? activePool : unsealedPool.length > 0 ? unsealedPool : basePool;
    return [...pool]
      .sort(
        (a, b) =>
          Number(Boolean(b.inSeasonEligible)) - Number(Boolean(a.inSeasonEligible)) ||
          (b.l10 ?? 0) - (a.l10 ?? 0),
      )
      .slice(0, 3);
  }, [galleryCards]);

  const proCardCount = useMemo(
    () => galleryCards.filter((c) => c.rarity !== "common").length,
    [galleryCards],
  );

  const mvpCard = topRosterCards[0] ?? null;
  const currencySymbol = currency === "USD" ? "$" : "€";
  const slides = summary.slides;
  const clampedIdx = Math.min(slideIdx, slides.length - 1);
  const activeSlide = slides[clampedIdx];
  const palette = summary.annualPalette;
  const baseTheme = SLIDE_THEMES[activeSlide.id] ?? SLIDE_THEMES.overview;
  const theme: SlideTheme =
    activeSlide.id === "overview" || activeSlide.id === "summary"
      ? {
          ...baseTheme,
          shell: palette.heroShell,
          spotlight: palette.heroSpotlight,
          badge: palette.badgeClass,
          metric: palette.metricClass,
          barFill: palette.gradientBar,
        }
      : activeSlide.id === "finals"
        ? summary.finalsVerdict.outcome === "fav_won_finals"
          ? {
              shell: "border-amber-400/45 from-[#2a1d08] via-[#17121b] to-[#090b12]",
              spotlight:
                "radial-gradient(85% 75% at 15% 10%, rgba(251, 191, 36, 0.34), transparent 65%), radial-gradient(70% 65% at 88% 88%, rgba(245, 158, 11, 0.22), transparent 65%)",
              badge: "border-amber-300/50 bg-amber-500/20 text-amber-100",
              metric: "bg-gradient-to-r from-amber-100 via-yellow-200 to-amber-300 bg-clip-text text-transparent",
              barFill: "from-amber-400 via-yellow-300 to-amber-500",
              chip: "border-amber-400/30 bg-amber-950/50 text-amber-100",
            }
          : summary.finalsVerdict.isRivalInvolved
            ? {
                shell: "border-rose-400/45 from-[#2b0d17] via-[#16101e] to-[#090b12]",
                spotlight:
                  "radial-gradient(85% 75% at 15% 10%, rgba(244, 63, 94, 0.34), transparent 65%), radial-gradient(70% 65% at 88% 88%, rgba(239, 68, 68, 0.2), transparent 65%)",
                badge: "border-rose-300/50 bg-rose-500/20 text-rose-100",
                metric: "bg-gradient-to-r from-white via-rose-200 to-orange-200 bg-clip-text text-transparent",
                barFill: "from-rose-500 via-red-500 to-orange-400",
                chip: "border-rose-400/30 bg-rose-950/50 text-rose-100",
              }
            : SLIDE_THEMES.mvp
        : baseTheme;

  const goToSlide = useCallback(
    (nextIdx: number) => {
      const bounded = Math.max(0, Math.min(slides.length - 1, nextIdx));
      if (bounded === clampedIdx) return;
      setNavDir(bounded > clampedIdx ? "forward" : "backward");
      setSlideIdx(bounded);
    },
    [clampedIdx, slides.length],
  );

  // Teaser beat (~5s calm Spotify-Wrapped anticipation) before smoothly revealing stats
  useEffect(() => {
    if (!open || !activeSlide.revealable || prefersReducedMotion()) {
      setIsTeasing(false);
      return;
    }
    setIsTeasing(true);
    const timer = window.setTimeout(() => {
      setIsTeasing(false);
    }, 4800);
    return () => window.clearTimeout(timer);
  }, [open, activeSlide.id, activeSlide.revealable, mode]);

  // Reset per-slide auto-play budget whenever the active slide, mode, or Play toggle resets
  useEffect(() => {
    remainingPlayMsRef.current = 11000;
    playStartedAtRef.current = null;
  }, [open, activeSlide.id, mode, autoPlay, isTeasing]);

  // Auto-play story progression (11s calm reading window per revealed slide, with hold-to-pause support)
  useEffect(() => {
    if (!open || !autoPlay || holdPaused || isTeasing) return;
    if (clampedIdx >= slides.length - 1) {
      setAutoPlay(false);
      return;
    }
    const waitMs = Math.max(80, remainingPlayMsRef.current);
    playStartedAtRef.current = Date.now();
    const timer = window.setTimeout(() => {
      remainingPlayMsRef.current = 11000;
      playStartedAtRef.current = null;
      goToSlide(clampedIdx + 1);
    }, waitMs);
    return () => {
      window.clearTimeout(timer);
      if (playStartedAtRef.current !== null) {
        const elapsed = Date.now() - playStartedAtRef.current;
        remainingPlayMsRef.current = Math.max(80, remainingPlayMsRef.current - elapsed);
        playStartedAtRef.current = null;
      }
    };
  }, [open, autoPlay, holdPaused, isTeasing, clampedIdx, slides.length, goToSlide]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)
      ) {
        return;
      }
      if (e.key === "ArrowRight") {
        goToSlide(clampedIdx + 1);
      } else if (e.key === "ArrowLeft") {
        goToSlide(clampedIdx - 1);
      } else if ((e.key === " " || e.key === "Enter") && isTeasing) {
        e.preventDefault();
        setIsTeasing(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, clampedIdx, isTeasing, goToSlide]);

  const animatedMetric = useAnimatedMetricText(activeSlide.metric, open && !isTeasing);

  const handleExport = async () => {
    setExporting(true);
    setExportStatus(null);
    try {
      const outcome = await shareWrappedCard(summary);
      setExportStatus(outcome === "copied" ? "Copied 16:9 PNG to clipboard" : "Downloaded 16:9 PNG");
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  if (!open) return null;

  const displayHandle = username ? `@${username.replace(/^@/, "")}` : "Sorare NBA Manager";
  const yearBadgeText = palette.editionLabel
    ? `${summary.wrappedYear} • ${palette.editionLabel}`
    : `${summary.wrappedYear} WRAPPED`;
  const { activityStats, xpVaultStats, rarityBreakdown, identityStats, commonSetStats } = summary;

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby="wrapped-modal-title"
      onClose={onClose}
      className="m-auto max-h-[92vh] w-[95vw] max-w-[448px] overflow-y-auto rounded-2xl border border-fuchsia-400/25 bg-[#0a0a12] p-0 text-slate-100 shadow-[0_24px_64px_rgba(0,0,0,0.85)] backdrop:bg-black/80"
    >
      <div
        className="relative p-4"
        style={{
          backgroundImage: `radial-gradient(90% 180px at 50% -20px, ${palette.canvasGlowA}, transparent 72%)`,
        }}
      >
        {/* Top bar (clean editorial header + compact inline Sync control) */}
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-gradient-to-br ${palette.gradientBar} shadow-md`}
            >
              <Sparkles className="h-4 w-4 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 id="wrapped-modal-title" className="text-sm font-extrabold tracking-tight text-white">
                  Sorare NBA Wrapped
                </h1>
                <span className={`rounded-full border px-2 py-0.5 text-[9.5px] font-bold ${palette.badgeClass}`}>
                  {yearBadgeText}
                </span>
              </div>
              <p className="truncate text-[10.5px] text-slate-400">
                {displayHandle} • {summary.seasonLabel}
                {syncNotice ? ` • ${syncNotice}` : ""}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={!username || syncingHistory}
              onClick={() => void handleSyncHistory(summary.hasSyncedLedger)}
              title={
                summary.hasSyncedLedger
                  ? `History cached (${pluralize(
                      (activityLedger?.acquisitions.length ?? 0) + (activityLedger?.sales.length ?? 0),
                      "deal",
                    )}) - click to refresh`
                  : "Sync account history once & save locally for Wrapped"
              }
              aria-label={summary.hasSyncedLedger ? "Refresh history" : "Sync History"}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-fuchsia-400/30 bg-fuchsia-500/12 px-2.5 py-1 text-[10px] font-bold text-fuchsia-100 transition hover:bg-fuchsia-500/22 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RefreshCw className={`h-2.5 w-2.5 ${syncingHistory ? "animate-spin" : ""}`} />
              <span>{syncingHistory ? "Syncing..." : summary.hasSyncedLedger ? "Synced" : "Sync History"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Wrapped modal"
              className="cursor-pointer rounded-full border border-white/10 bg-white/5 p-1.5 text-slate-300 transition hover:border-white/20 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Mode segmented control */}
        <div
          role="tablist"
          aria-label="Wrapped period"
          className="mb-3 grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-black/45 p-1 text-[10.5px]"
        >
          {(
            [
              { id: "regular_season", label: "Regular Season" },
              { id: "playoffs", label: "Playoffs & Finals" },
              { id: "year_end", label: "Year-End" },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              onClick={() => {
                setMode(m.id);
                setNavDir("forward");
                setSlideIdx(0);
              }}
              className={`jam-wrapped-tab cursor-pointer rounded-lg px-2 py-1.5 font-bold transition ${
                mode === m.id
                  ? `bg-gradient-to-r ${palette.gradientBar} text-white shadow-md`
                  : "text-slate-400 hover:bg-white/5 hover:text-slate-100"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Hero Story Poster Stage */}
        <div
          onPointerDown={(e) => {
            if (!autoPlay) return;
            if (e.target instanceof Element && e.target.closest("button, select, input, a")) {
              return;
            }
            setHoldPaused(true);
          }}
          onPointerUp={() => setHoldPaused(false)}
          onPointerCancel={() => setHoldPaused(false)}
          onPointerLeave={() => setHoldPaused(false)}
          className={`relative overflow-hidden rounded-2xl border bg-gradient-to-br p-4 shadow-inner ${theme.shell}`}
        >
          <div
            aria-hidden="true"
            className="jam-wrapped-grid pointer-events-none absolute inset-0 opacity-80"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{ backgroundImage: theme.spotlight }}
          />
          <div className="relative z-10">
            {/* Story Progress Bars inside poster */}
            <div className="mb-3.5 flex items-center gap-1">
              {slides.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => goToSlide(idx)}
                  aria-label={`Slide ${idx + 1}: ${s.eyebrow}`}
                  className="group relative h-1.5 flex-1 cursor-pointer overflow-hidden rounded-full bg-white/15 transition hover:bg-white/25"
                >
                  {idx < clampedIdx ? (
                    <span className="block h-full w-full rounded-full bg-white/80" />
                  ) : idx === clampedIdx ? (
                    <span
                      key={`${s.id}-${autoPlay ? "play" : "static"}-${isTeasing ? "tease" : "show"}`}
                      data-paused={holdPaused ? "true" : "false"}
                      className={`block h-full w-full rounded-full bg-gradient-to-r ${theme.barFill} ${
                        autoPlay && !isTeasing ? "jam-wrapped-story-progress" : ""
                      }`}
                    />
                  ) : (
                    <span className="block h-full w-0 rounded-full" />
                  )}
                </button>
              ))}
            </div>

            {/* Slide Body: Teaser Curtain OR Staggered Revealed Content */}
            <div
              key={`${activeSlide.id}-${isTeasing ? "teaser" : "reveal"}`}
              data-dir={navDir}
              className="jam-wrapped-slide flex min-h-[252px] flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wider ${theme.badge}`}
                >
                  {isTeasing ? "COMING UP" : activeSlide.eyebrow}
                </span>
                <span className="text-[10px] font-bold tabular-nums text-white/55">
                  {String(clampedIdx + 1).padStart(2, "0")} / {String(slides.length).padStart(2, "0")}
                </span>
              </div>

              {isTeasing ? (
                <button
                  type="button"
                  onClick={() => setIsTeasing(false)}
                  className="my-auto flex w-full cursor-pointer flex-col items-center justify-center rounded-2xl border border-white/15 bg-black/35 px-5 py-9 text-center transition hover:border-white/30 hover:bg-black/45"
                >
                  <span className="jam-wrapped-teaser-glow inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-0.5 text-[10px] font-bold uppercase tracking-widest text-white/90">
                    <Sparkles className="h-3 w-3" />
                    {activeSlide.eyebrow}
                  </span>
                  <p className="mt-4 text-base font-extrabold leading-relaxed text-white">
                    {activeSlide.teaserLine}
                  </p>
                  <div className="mt-5 h-1 w-28 overflow-hidden rounded-full bg-white/15">
                    <span
                      key={`teaser-bar-${activeSlide.id}-${mode}`}
                      data-paused={holdPaused ? "true" : "false"}
                      className={`jam-wrapped-teaser-bar block h-full w-full rounded-full bg-gradient-to-r ${theme.barFill}`}
                    />
                  </div>
                  <span className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-white/55">
                    Tap to reveal now
                  </span>
                </button>
              ) : (
                <>

                  {activeSlide.id === "overview" && (
                    <div className="my-1.5">
                      <p className="jam-wrapped-stagger-1 text-xs font-semibold text-slate-200">
                        {activeSlide.headline}
                      </p>
                      <div
                        className={`jam-wrapped-stagger-2 mt-1 text-[42px] font-black leading-none tracking-tight tabular-nums ${theme.metric}`}
                      >
                        {animatedMetric}
                      </div>
                      <div className="jam-wrapped-stagger-3 mt-3 rounded-xl border border-white/10 bg-black/35 p-2.5">
                        <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                          <span className="font-semibold text-slate-300">Reward Hit Rate</span>
                          <span className="font-extrabold tabular-nums text-fuchsia-200">
                            {summary.rewardHitRatePct}% ({summary.rewardedLineups}/{summary.totalLineups})
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-white/10">
                          <div
                            className={`h-full rounded-full bg-gradient-to-r ${theme.barFill} transition-all duration-500`}
                            style={{
                              width: `${
                                summary.rewardHitRatePct > 0
                                  ? Math.max(4, Math.min(100, summary.rewardHitRatePct))
                                  : 0
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                      {summary.yearEndSneakPeek && (
                        <div className="jam-wrapped-stagger-4 mt-2 rounded-xl border border-white/10 bg-black/40 px-2.5 py-2 text-[10px]">
                          <div className="flex items-center justify-between gap-2 font-bold text-white">
                            <span className="uppercase tracking-wider text-pink-200">
                              {summary.yearEndSneakPeek.currentSeasonLabel} Sneak Peek
                            </span>
                            {summary.yearEndSneakPeek.hottestEarlyCardName && (
                              <span className="truncate text-sky-200">
                                Early Star: {summary.yearEndSneakPeek.hottestEarlyCardName}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-slate-300">{summary.yearEndSneakPeek.verdictLine}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {activeSlide.id === "peak" && (
                    <div className="my-1.5">
                      <p className="jam-wrapped-stagger-1 text-xs font-semibold text-slate-200">
                        {activeSlide.headline}
                      </p>
                      <div
                        className={`jam-wrapped-stagger-2 mt-1 text-[42px] font-black leading-none tracking-tight tabular-nums ${theme.metric}`}
                      >
                        {animatedMetric}
                      </div>
                      <div className="jam-wrapped-stagger-3 mt-3 grid grid-cols-3 gap-1.5">
                        <div className={`rounded-xl border px-2 py-2 text-center ${theme.chip}`}>
                          <div className="text-[9px] uppercase tracking-wider text-emerald-200/75">Best Finish</div>
                          <div className="mt-0.5 text-xs font-extrabold tabular-nums">
                            {summary.bestTopPct !== null ? `Top ${summary.bestTopPct}%` : "--"}
                          </div>
                        </div>
                        <div className={`rounded-xl border px-2 py-2 text-center ${theme.chip}`}>
                          <div className="text-[9px] uppercase tracking-wider text-emerald-200/75">Hot Streak</div>
                          <div className="mt-0.5 text-xs font-extrabold tabular-nums">
                            {summary.longestRewardStreak > 0 ? `${summary.longestRewardStreak} GW` : "--"}
                          </div>
                        </div>
                        <div className={`rounded-xl border px-2 py-2 text-center ${theme.chip}`}>
                          <div className="text-[9px] uppercase tracking-wider text-emerald-200/75">Cash Wins</div>
                          <div className="mt-0.5 text-xs font-extrabold tabular-nums">
                            {summary.cashLineups}
                          </div>
                        </div>
                      </div>
                      {mode === "regular_season" && (
                        <div className="jam-wrapped-stagger-4 mt-2 rounded-xl border border-emerald-400/20 bg-black/35 px-2.5 py-1.5 text-[10px]">
                          <div className="font-bold text-emerald-200">{summary.yoyComparison.headline}</div>
                          <div className="text-slate-300">{summary.yoyComparison.subtext}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {activeSlide.id === "activity" && (
                    <div className="my-1.5">
                      <p className="jam-wrapped-stagger-1 text-xs font-semibold text-slate-200">
                        {activeSlide.headline}
                      </p>
                      <div
                        className={`jam-wrapped-stagger-2 mt-1 text-[40px] font-black leading-none tracking-tight tabular-nums ${theme.metric}`}
                      >
                        {animatedMetric}
                      </div>
                      <div className="jam-wrapped-stagger-3 mt-2.5 grid grid-cols-4 gap-1.5 text-center">
                        <div className="rounded-xl border border-white/10 bg-black/35 px-1.5 py-1.5">
                          <div className="text-[8.5px] font-bold uppercase text-fuchsia-200/80">Bought</div>
                          <div className="text-xs font-black tabular-nums text-white">
                            {activityStats.cardsBoughtCount}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-black/35 px-1.5 py-1.5">
                          <div className="text-[8.5px] font-bold uppercase text-pink-200/80">Crafted</div>
                          <div className="text-xs font-black tabular-nums text-white">
                            {activityStats.cardsCraftedCount}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-black/35 px-1.5 py-1.5">
                          <div className="text-[8.5px] font-bold uppercase text-emerald-200/80">Rewards</div>
                          <div className="text-xs font-black tabular-nums text-white">
                            {activityStats.cardsRewardedCount}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-black/35 px-1.5 py-1.5">
                          <div className="text-[8.5px] font-bold uppercase text-sky-200/80">Sold</div>
                          <div className="text-xs font-black tabular-nums text-white">
                            {activityStats.cardsSoldCount}
                          </div>
                        </div>
                      </div>
                      <div className="jam-wrapped-stagger-4 mt-2 flex flex-wrap gap-1 rounded-xl border border-white/10 bg-black/40 p-2 text-[9.5px] font-bold">
                        {rarityBreakdown.unique > 0 && (
                          <span className="rounded-md bg-purple-500/25 px-1.5 py-0.5 text-purple-100">
                            {rarityBreakdown.unique} Unique
                          </span>
                        )}
                        {rarityBreakdown.super_rare > 0 && (
                          <span className="rounded-md bg-sky-500/25 px-1.5 py-0.5 text-sky-100">
                            {rarityBreakdown.super_rare} Super Rare
                          </span>
                        )}
                        {rarityBreakdown.rare > 0 && (
                          <span className="rounded-md bg-rose-500/25 px-1.5 py-0.5 text-rose-100">
                            {rarityBreakdown.rare} Rare
                          </span>
                        )}
                        <span className="rounded-md bg-amber-500/25 px-1.5 py-0.5 text-amber-100">
                          {rarityBreakdown.limited} Limited
                        </span>
                        <span className="rounded-md bg-white/15 px-1.5 py-0.5 text-slate-100">
                          {rarityBreakdown.common} Set
                          {rarityBreakdown.setHolo > 0 ? ` (${rarityBreakdown.setHolo} Holo)` : ""}
                        </span>
                      </div>
                    </div>
                  )}

                  {activeSlide.id === "xp_vault" && (
                    <div className="my-1.5">
                      <p className="jam-wrapped-stagger-1 text-xs font-semibold text-slate-200">
                        {activeSlide.headline}
                      </p>
                      <div
                        className={`jam-wrapped-stagger-2 mt-1 text-[38px] font-black leading-none tracking-tight tabular-nums ${theme.metric}`}
                      >
                        {animatedMetric}
                      </div>
                      <div className="jam-wrapped-stagger-3 mt-2.5 grid grid-cols-2 gap-1.5">
                        <div className="rounded-xl border border-white/10 bg-black/35 p-2">
                          <div className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-cyan-200/85">
                            <Zap className="h-2.5 w-2.5" />
                            Most Boosted
                          </div>
                          <div className="mt-0.5 truncate text-[11px] font-extrabold text-white">
                            {xpVaultStats.mostBoostedCard
                              ? xpVaultStats.mostBoostedCard.playerName
                              : "--"}
                          </div>
                          <div className="text-[9.5px] text-cyan-200/80">
                            {xpVaultStats.mostBoostedCard
                              ? `+${xpVaultStats.mostBoostedCard.totalBoostPct}% total (G${xpVaultStats.mostBoostedCard.grade})`
                              : "Scan Pro gallery"}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-black/35 p-2">
                          <div className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-violet-200/85">
                            <Shield className="h-2.5 w-2.5" />
                            Sealed Vault
                          </div>
                          <div className="mt-0.5 text-[11px] font-extrabold tabular-nums text-white">
                            {pluralize(xpVaultStats.sealedCardsCount, "card")} •{" "}
                            {xpVaultStats.totalSealingPoints} VP
                          </div>
                          <div className="truncate text-[9.5px] text-violet-200/80">
                            {xpVaultStats.topSealedCard
                              ? `Top: ${xpVaultStats.topSealedCard.playerName}`
                              : "No sealed cards"}
                          </div>
                        </div>
                      </div>
                      <div className="jam-wrapped-stagger-4 mt-2 flex items-center justify-between rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-[10px]">
                        <span className="text-slate-300">Total Gallery XP</span>
                        <span className="font-extrabold tabular-nums text-cyan-100">
                          {xpVaultStats.totalGalleryXp.toLocaleString()} XP
                          {xpVaultStats.xpGainedInPeriod > 0
                            ? ` (+${xpVaultStats.xpGainedInPeriod.toLocaleString()} gained)`
                            : ""}
                        </span>
                      </div>
                    </div>
                  )}

                  {activeSlide.id === "market" && (
                    <div className="my-1.5">
                      <p className="jam-wrapped-stagger-1 text-xs font-semibold text-slate-200">
                        {activeSlide.headline}
                      </p>
                      <div
                        className={`jam-wrapped-stagger-2 mt-1 text-[40px] font-black leading-none tracking-tight tabular-nums ${theme.metric}`}
                      >
                        {animatedMetric}
                      </div>
                      <div className="jam-wrapped-stagger-3 mt-2.5 grid grid-cols-2 gap-1.5">
                        <div className="rounded-xl border border-white/10 bg-black/35 p-2">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-emerald-300/85">
                            Biggest Sale
                          </div>
                          <div className="mt-0.5 truncate text-[11px] font-bold text-white">
                            {activityStats.biggestSale
                              ? `${activityStats.biggestSale.playerName} (${formatCents(activityStats.biggestSale.priceCents, currencySymbol)})`
                              : "Sync w/ OAuth"}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-black/35 p-2">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-amber-300/85">
                            Biggest Purchase
                          </div>
                          <div className="mt-0.5 truncate text-[11px] font-bold text-white">
                            {activityStats.biggestPurchase
                              ? `${activityStats.biggestPurchase.playerName} (${formatCents(activityStats.biggestPurchase.priceCents, currencySymbol)})`
                              : "Sync History"}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-black/35 p-2">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-fuchsia-300/85">
                            Best Craft
                          </div>
                          <div className="mt-0.5 truncate text-[11px] font-bold text-white">
                            {activityStats.bestCraft
                              ? `${activityStats.bestCraft.playerName}${activityStats.bestCraft.l10 !== null ? ` (${activityStats.bestCraft.l10} L10)` : ""}`
                              : "No crafts logged"}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-black/35 p-2">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-violet-300/85">
                            Top Steal / Floor
                          </div>
                          <div
                            className="mt-0.5 truncate text-[11px] font-bold text-white"
                            title={summary.bestAuctionStealLabel ?? undefined}
                          >
                            {summary.bestAuctionStealLabel ??
                              (summary.totalFloorCents > 0
                                ? formatCents(summary.totalFloorCents, currencySymbol)
                                : pluralize(proCardCount, "Pro card"))}
                          </div>
                        </div>
                      </div>
                      {Object.keys(activityStats.bestCraftByRarity ?? {}).length > 0 && (
                        <div className="jam-wrapped-stagger-4 mt-2 flex flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-black/40 p-2 text-[9.5px]">
                          <span className="font-bold uppercase tracking-wider text-slate-400">
                            Crafts by Rarity:
                          </span>
                          {(
                            [
                              { key: "limited", label: "Lim", cls: "bg-amber-500/20 text-amber-200 border-amber-400/30" },
                              { key: "rare", label: "Rare", cls: "bg-rose-500/20 text-rose-200 border-rose-400/30" },
                              { key: "super_rare", label: "SR", cls: "bg-sky-500/20 text-sky-200 border-sky-400/30" },
                              { key: "unique", label: "Uniq", cls: "bg-purple-500/20 text-purple-200 border-purple-400/30" },
                            ] as const
                          ).map(({ key, label, cls }) => {
                            const rec = activityStats.bestCraftByRarity[key];
                            if (!rec) return null;
                            return (
                              <span
                                key={key}
                                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-semibold ${cls}`}
                              >
                                <span>{label}:</span>
                                <span className="text-white">{rec.playerName}</span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {activeSlide.id === "mvp" && (
                    <div className="my-1.5">
                      <div className="jam-wrapped-stagger-1 flex items-center gap-3.5">
                        <div
                          className="relative h-15 w-15 shrink-0 overflow-hidden rounded-2xl border-2 bg-zinc-900 shadow-lg"
                          style={{
                            borderColor: getTeamAccentColor(mvpCard?.teamSlug),
                            boxShadow: `0 8px 22px -6px ${getTeamAccentColor(mvpCard?.teamSlug)}`,
                          }}
                        >
                          {mvpCard?.pictureUrl ? (
                            <img
                              src={mvpCard.pictureUrl}
                              alt={mvpCard.playerName}
                              className="h-full w-full object-cover object-top"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-sm font-black text-slate-300">
                              {mvpCard ? getInitials(mvpCard.playerName) : "MVP"}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-base font-extrabold text-white">
                            {activeSlide.headline}
                          </div>
                          <div
                            className={`jam-wrapped-stagger-2 mt-0.5 text-3xl font-black leading-none tracking-tight tabular-nums ${theme.metric}`}
                          >
                            {animatedMetric}
                          </div>
                          {mvpCard?.teamName && (
                            <div className="mt-0.5 truncate text-[10px] font-semibold text-sky-200/85">
                              {mvpCard.teamName} • {mvpCard.starCost}★
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="jam-wrapped-stagger-3 mt-2.5 grid grid-cols-2 gap-1.5">
                        <div className="rounded-xl border border-white/10 bg-black/35 p-2">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-sky-300/85">
                            Favorite Player
                          </div>
                          <div className="mt-0.5 truncate text-[11px] font-extrabold text-white">
                            {identityStats.favoritePlayer
                              ? identityStats.favoritePlayer.playerName
                              : "--"}
                          </div>
                          <div className="text-[9.5px] text-slate-300">
                            {identityStats.favoritePlayer
                              ? `${pluralize(identityStats.favoritePlayer.copiesOwned, "card")} collected`
                              : "Scan gallery"}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-black/35 p-2">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-amber-300/85">
                            Wildcard Pick
                          </div>
                          <div className="mt-0.5 truncate text-[11px] font-extrabold text-white">
                            {identityStats.wildcardPlayer
                              ? identityStats.wildcardPlayer.playerName
                              : "--"}
                          </div>
                          <div className="truncate text-[9.5px] text-amber-200/85">
                            {identityStats.wildcardPlayer
                              ? identityStats.wildcardPlayer.reason
                              : "Low-star sleeper"}
                          </div>
                        </div>
                      </div>

                      {identityStats.seasonFavoriteTeamName && (
                        <div className="jam-wrapped-stagger-4 mt-2 flex items-center justify-between rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-[10px]">
                          <span className="text-slate-300">Most Collected This Season</span>
                          <span className="font-extrabold text-sky-100">
                            {identityStats.seasonFavoriteTeamName} (
                            {pluralize(identityStats.seasonFavoriteTeamCount, "card")})
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {activeSlide.id === "common_set" && (
                    <div className="my-1.5">
                      <p className="jam-wrapped-stagger-1 text-xs font-semibold text-slate-200">
                        {activeSlide.headline}
                      </p>
                      <div
                        className={`jam-wrapped-stagger-2 mt-1 text-[38px] font-black leading-none tracking-tight tabular-nums ${theme.metric}`}
                      >
                        {animatedMetric}
                      </div>
                      {commonSetStats.bestCommonPull && (
                        <div className="jam-wrapped-stagger-3 mt-2 rounded-xl border border-purple-300/25 bg-black/40 px-2.5 py-1.5 text-[10px]">
                          <div className="flex items-center justify-between gap-2 font-bold text-white">
                            <span className="truncate">
                              {commonSetStats.bestCommonPull.edition} •{" "}
                              {commonSetStats.bestCommonPull.tierLabel}
                            </span>
                            <span className="shrink-0 rounded-md bg-purple-500/25 px-1.5 py-0.5 text-[9px] text-purple-100">
                              {commonSetStats.bestCommonPull.oddsLabel}
                            </span>
                          </div>
                          <div className="mt-0.5 text-slate-300">
                            Source: {commonSetStats.bestCommonPull.oddsSource}
                          </div>
                        </div>
                      )}
                      <div className="jam-wrapped-stagger-4 mt-2 grid grid-cols-3 gap-1.5 text-center">
                        <div className="rounded-xl border border-white/10 bg-black/35 px-1.5 py-2">
                          <div className="text-[8.5px] font-bold uppercase text-purple-200/80">
                            Scrapped
                          </div>
                          <div className="mt-0.5 text-xs font-black tabular-nums text-white">
                            {commonSetStats.scrappedCardsCount}
                          </div>
                          <div className="text-[8.5px] text-slate-400">
                            {commonSetStats.scrappedEssenceTotal > 0
                              ? `${commonSetStats.scrappedEssenceTotal}E`
                              : "cards"}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-black/35 px-1.5 py-2">
                          <div className="text-[8.5px] font-bold uppercase text-amber-200/80">
                            Squad #1 / Carry
                          </div>
                          <div className="mt-0.5 text-xs font-black tabular-nums text-white">
                            {commonSetStats.squadFirstPlaceCount} / {commonSetStats.squadCarriedCount}
                          </div>
                          <div className="truncate text-[8.5px] text-slate-400">
                            {commonSetStats.squadCarriedCount > 0
                              ? "stages won"
                              : commonSetStats.squadName ?? "Scan Squad"}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-black/35 px-1.5 py-2">
                          <div className="text-[8.5px] font-bold uppercase text-emerald-200/80">
                            Best Solo
                          </div>
                          <div className="mt-0.5 text-xs font-black tabular-nums text-white">
                            {commonSetStats.biggestSoloLevel > 0
                              ? `Lv.${commonSetStats.biggestSoloLevel}`
                              : "--"}
                          </div>
                          <div className="text-[8.5px] text-slate-400">
                            {commonSetStats.biggestSoloTarget > 0
                              ? `${commonSetStats.biggestSoloTarget} PTS`
                              : "Scan Play"}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeSlide.id === "finals" && (
                    <div className="my-1.5 space-y-2.5">
                      <div className="jam-wrapped-stagger-1">
                        <p className="text-xs font-semibold text-slate-300">
                          {summary.finalsVerdict.seasonLabel} NBA Finals
                        </p>
                        <div
                          className={`jam-wrapped-stagger-2 mt-0.5 text-2xl font-black leading-tight tracking-tight ${theme.metric}`}
                        >
                          {summary.finalsVerdict.headline}
                        </div>
                      </div>
                      <div className="jam-wrapped-stagger-3 rounded-xl border border-white/10 bg-black/40 p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                          <span className="font-bold text-amber-200">
                            {summary.finalsVerdict.championName
                              ? `Champion: ${summary.finalsVerdict.championName}${summary.finalsVerdict.seriesScore ? ` (${summary.finalsVerdict.seriesScore})` : ""}`
                              : "Champion: TBD (June Finals)"}
                          </span>
                          {onChangeFavoriteTeam ? (
                            <select
                              aria-label="Favorite NBA team"
                              value={favoriteTeamSlug ?? ""}
                              onChange={(e) => onChangeFavoriteTeam(e.target.value)}
                              className="max-w-[160px] cursor-pointer rounded-md border border-white/15 bg-[#121422] px-1.5 py-0.5 text-[10px] font-semibold text-slate-100 focus:border-amber-400 focus:outline-none"
                            >
                              <option value="">
                                Auto ({summary.finalsVerdict.favoriteTeamName ?? "Most Collected"})
                              </option>
                              {ALL_NBA_TEAM_OPTIONS.map((t) => (
                                <option key={t.slug} value={t.slug}>
                                  {t.label}
                                </option>
                              ))}
                            </select>
                          ) : summary.finalsVerdict.favoriteTeamName ? (
                            <span className="rounded-md border border-white/15 bg-white/5 px-1.5 py-0.5 font-semibold text-slate-200">
                              Your Team: {summary.finalsVerdict.favoriteTeamName}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1.5 text-[11px] font-medium leading-relaxed text-white">
                          &ldquo;{summary.finalsVerdict.quote}&rdquo;
                        </p>
                      </div>
                    </div>
                  )}

                  {activeSlide.id === "summary" && (
                    <div className="my-1.5">
                      <div className="jam-wrapped-stagger-1 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-lg font-black text-white">{displayHandle}</div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold text-slate-200/90">
                            <span>{summary.persona.era}</span>
                            <span>•</span>
                            <span>{summary.persona.signatureMove}</span>
                          </div>
                        </div>
                        {mvpCard?.pictureUrl && (
                          <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/25 bg-zinc-900 shadow-md">
                            <img
                              src={mvpCard.pictureUrl}
                              alt={mvpCard.playerName}
                              className="h-full w-full object-cover object-top"
                            />
                          </div>
                        )}
                      </div>
                      <div className="jam-wrapped-stagger-2 mt-2.5 grid grid-cols-2 gap-1.5">
                        <div className="rounded-xl border border-white/10 bg-black/40 px-2.5 py-2">
                          <div className="text-[9px] uppercase tracking-wider text-slate-400">Hit Rate</div>
                          <div className="text-sm font-black tabular-nums text-fuchsia-200">
                            {summary.rewardHitRatePct}%
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-black/40 px-2.5 py-2">
                          <div className="text-[9px] uppercase tracking-wider text-slate-400">Best Score</div>
                          <div className="text-sm font-black tabular-nums text-emerald-200">
                            {summary.bestScore !== null ? `${summary.bestScore.toFixed(1)} PTS` : "--"}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-black/40 px-2.5 py-2">
                          <div className="text-[9px] uppercase tracking-wider text-slate-400">MVP Card</div>
                          <div className="truncate text-xs font-extrabold text-sky-100">
                            {summary.mvpCardName ?? "--"}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-black/40 px-2.5 py-2">
                          <div className="text-[9px] uppercase tracking-wider text-slate-400">Total Essence</div>
                          <div className="text-sm font-black tabular-nums text-violet-200">
                            {summary.totalEssence.toLocaleString()} E
                          </div>
                        </div>
                      </div>
                      {mode === "year_end" && summary.finalsVerdict.championName && (
                        <div className="jam-wrapped-stagger-3 mt-2 rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-[10px]">
                          <span className="font-bold text-amber-200">
                            {summary.finalsVerdict.seasonLabel} Finals: {summary.finalsVerdict.headline}
                          </span>
                          <div className="mt-0.5 text-slate-300">
                            &ldquo;{summary.finalsVerdict.quote}&rdquo;
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <p className="jam-wrapped-stagger-4 text-[11px] leading-relaxed text-slate-300/90">
                    {activeSlide.id === "finals" ? summary.finalsVerdict.subtext : activeSlide.subtext}
                  </p>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Navigation + Story Auto-Play Pause + 16:9 PNG Export */}
        <div className="mt-3 flex items-center justify-between gap-2 pt-1">
          <div className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-black/45 p-1">
            <button
              type="button"
              onClick={() => goToSlide(clampedIdx - 1)}
              disabled={clampedIdx === 0}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <button
              type="button"
              onClick={() => {
                if (!autoPlay && clampedIdx >= slides.length - 1) {
                  setNavDir("forward");
                  setSlideIdx(0);
                  setAutoPlay(true);
                } else {
                  setAutoPlay((p) => !p);
                }
              }}
              aria-label={autoPlay ? "Pause story auto-play" : "Play story auto-play"}
              title={autoPlay ? "Pause story" : "Auto-play story"}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 text-[10.5px] font-bold text-fuchsia-200 transition hover:bg-white/10"
            >
              {autoPlay ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              {autoPlay ? "Pause" : "Play"}
            </button>
            <button
              type="button"
              onClick={() => goToSlide(clampedIdx + 1)}
              disabled={clampedIdx >= slides.length - 1}
              autoFocus
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={exporting}
            className="jam-wrapped-cta inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? "Exporting..." : "Share 16:9 PNG"}
          </button>
        </div>

        {exportStatus && (
          <div className="mt-2 text-right text-[10.5px] font-semibold text-emerald-300">
            {exportStatus}
          </div>
        )}
      </div>
    </dialog>
  );
}
