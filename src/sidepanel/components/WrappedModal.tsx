import {
  Award,
  ChevronLeft,
  ChevronRight,
  Download,
  Flame,
  Layers,
  Sparkles,
  Trophy,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
  WrappedMode,
} from "../../shared/types";
import { getNbaFinalsResult } from "../api";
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
    spotlight: "radial-gradient(85% 75% at 15% 10%, rgba(217, 70, 239, 0.28), transparent 65%), radial-gradient(70% 65% at 90% 90%, rgba(56, 189, 248, 0.2), transparent 65%)",
    badge: "border-fuchsia-300/45 bg-fuchsia-500/20 text-fuchsia-100",
    metric: "bg-gradient-to-r from-white via-fuchsia-100 to-sky-200 bg-clip-text text-transparent",
    barFill: "from-purple-500 via-fuchsia-500 to-pink-500",
    chip: "border-fuchsia-400/25 bg-fuchsia-950/50 text-fuchsia-100",
  },
  peak: {
    shell: "border-emerald-400/35 from-[#0d221d] via-[#0e1522] to-[#090b12]",
    spotlight: "radial-gradient(85% 75% at 15% 10%, rgba(16, 185, 129, 0.28), transparent 65%), radial-gradient(70% 65% at 90% 90%, rgba(56, 189, 248, 0.18), transparent 65%)",
    badge: "border-emerald-300/45 bg-emerald-500/20 text-emerald-100",
    metric: "bg-gradient-to-r from-white via-emerald-200 to-teal-300 bg-clip-text text-transparent",
    barFill: "from-emerald-400 to-teal-300",
    chip: "border-emerald-400/25 bg-emerald-950/50 text-emerald-100",
  },
  mvp: {
    shell: "border-sky-400/35 from-[#0f1d32] via-[#111326] to-[#090b12]",
    spotlight: "radial-gradient(85% 75% at 18% 12%, rgba(56, 189, 248, 0.28), transparent 65%), radial-gradient(70% 65% at 88% 88%, rgba(168, 85, 247, 0.24), transparent 65%)",
    badge: "border-sky-300/45 bg-sky-500/20 text-sky-100",
    metric: "bg-gradient-to-r from-white via-sky-100 to-indigo-200 bg-clip-text text-transparent",
    barFill: "from-sky-400 to-indigo-400",
    chip: "border-sky-400/25 bg-sky-950/50 text-sky-100",
  },
  market: {
    shell: "border-violet-400/35 from-[#1b1130] via-[#121224] to-[#090b12]",
    spotlight: "radial-gradient(85% 75% at 15% 10%, rgba(139, 92, 246, 0.3), transparent 65%), radial-gradient(70% 65% at 88% 88%, rgba(236, 72, 153, 0.22), transparent 65%)",
    badge: "border-violet-300/45 bg-violet-500/20 text-violet-100",
    metric: "bg-gradient-to-r from-white via-violet-100 to-fuchsia-200 bg-clip-text text-transparent",
    barFill: "from-violet-400 to-fuchsia-400",
    chip: "border-violet-400/25 bg-violet-950/50 text-violet-100",
  },
  summary: {
    shell: "border-pink-400/40 from-[#230e2c] via-[#131126] to-[#090b12]",
    spotlight: "radial-gradient(85% 75% at 15% 10%, rgba(236, 72, 153, 0.3), transparent 65%), radial-gradient(75% 70% at 88% 88%, rgba(124, 58, 237, 0.28), transparent 65%)",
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
}: WrappedModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const seasonalDefault = useMemo(() => detectDefaultWrappedMode(), []);
  const [mode, setMode] = useState<WrappedMode>(seasonalDefault.mode);
  const [slideIdx, setSlideIdx] = useState(0);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [liveFinalsRecord, setLiveFinalsRecord] = useState<NbaFinalsRecord | null | undefined>(
    undefined,
  );
  const activeSeasonYear = getActiveNbaSeasonYear();
  const targetFinalsEndYear = mode === "year_end" ? activeSeasonYear : activeSeasonYear + 1;

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open) {
      setSlideIdx(0);
      setExportStatus(null);
      if (!el.open) {
        el.showModal();
      }
    } else if (el.open) {
      el.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open || typeof chrome === "undefined" || !chrome.runtime?.sendMessage) return;
    let cancelled = false;
    setLiveFinalsRecord(undefined);
    void getNbaFinalsResult(targetFinalsEndYear)
      .then((rec) => {
        if (!cancelled && rec) setLiveFinalsRecord(rec);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, targetFinalsEndYear]);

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
      essenceByRarity,
      commonEssence,
      currency,
    ],
  );

  const topRosterCards = useMemo(() => {
    const proCards = galleryCards.filter((c) => c.rarity !== "common");
    const pool = proCards.length > 0 ? proCards : galleryCards;
    return [...pool].sort((a, b) => (b.l10 ?? 0) - (a.l10 ?? 0)).slice(0, 3);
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

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        setSlideIdx((i) => Math.min(slides.length - 1, i + 1));
      } else if (e.key === "ArrowLeft") {
        setSlideIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, slides.length]);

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

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby="wrapped-modal-title"
      onClose={onClose}
      className="m-auto w-[95vw] max-w-[440px] overflow-hidden rounded-2xl border border-fuchsia-400/25 bg-[#0a0a12] p-0 text-slate-100 shadow-[0_24px_64px_rgba(0,0,0,0.85)] backdrop:bg-black/80"
    >
      <div
        className="relative p-4"
        style={{
          backgroundImage: `radial-gradient(90% 180px at 50% -20px, ${palette.canvasGlowA}, transparent 72%)`,
        }}
      >
        {/* Top bar */}
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-gradient-to-br ${palette.gradientBar} shadow-md`}>
              <Sparkles className="h-4 w-4 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 id="wrapped-modal-title" className="text-sm font-extrabold tracking-tight text-white">
                  Sorare NBA Wrapped
                </h1>
                <span className={`rounded-full border px-2 py-0.5 text-[9.5px] font-bold ${palette.badgeClass}`}>
                  {summary.wrappedYear} • {palette.editionLabel}
                </span>
              </div>
              <p className="truncate text-[10.5px] text-slate-400">
                {displayHandle} • {summary.seasonLabel} • {summary.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Wrapped modal"
            className="cursor-pointer rounded-full border border-white/10 bg-white/5 p-1.5 text-slate-300 transition hover:border-white/20 hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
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
          <div className="mb-3.5 flex items-center gap-1.5">
            {slides.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSlideIdx(idx)}
                aria-label={`Slide ${idx + 1}: ${s.eyebrow}`}
                className="group relative h-1.5 flex-1 cursor-pointer overflow-hidden rounded-full bg-white/15 transition hover:bg-white/25"
              >
                <span
                  className={`block h-full rounded-full transition-all duration-300 ${
                    idx < clampedIdx
                      ? "w-full bg-white/80"
                      : idx === clampedIdx
                        ? `w-full bg-gradient-to-r ${theme.barFill}`
                        : "w-0"
                  }`}
                />
              </button>
            ))}
          </div>

          {/* Slide Body - Bespoke Visual Per Slide */}
          <div key={activeSlide.id} className="jam-panel-enter flex min-h-[228px] flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wider ${theme.badge}`}
              >
                {activeSlide.eyebrow}
              </span>
              <span className="text-[10px] font-bold tabular-nums text-white/55">
                {String(clampedIdx + 1).padStart(2, "0")} / {String(slides.length).padStart(2, "0")}
              </span>
            </div>

            {activeSlide.id === "overview" && (
              <div className="my-2">
                <p className="text-xs font-semibold text-slate-300">{activeSlide.headline}</p>
                <div className={`mt-1 text-[42px] font-black leading-none tracking-tight tabular-nums ${theme.metric}`}>
                  {activeSlide.metric}
                </div>
                <div className="mt-3 rounded-xl border border-white/10 bg-black/35 p-2.5">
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
                  <div className="mt-2 rounded-xl border border-white/10 bg-black/40 px-2.5 py-2 text-[10px]">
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
              <div className="my-2">
                <p className="text-xs font-semibold text-slate-300">{activeSlide.headline}</p>
                <div className={`mt-1 text-[42px] font-black leading-none tracking-tight tabular-nums ${theme.metric}`}>
                  {activeSlide.metric}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-1.5">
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
                  <div className="mt-2 rounded-xl border border-emerald-400/20 bg-black/35 px-2.5 py-1.5 text-[10px]">
                    <div className="font-bold text-emerald-200">{summary.yoyComparison.headline}</div>
                    <div className="text-slate-300">{summary.yoyComparison.subtext}</div>
                  </div>
                )}
              </div>
            )}

            {activeSlide.id === "mvp" && (
              <div className="my-2">
                <div className="flex items-center gap-3.5">
                  <div
                    className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border-2 bg-zinc-900 shadow-lg"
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
                    <div className={`mt-0.5 text-3xl font-black leading-none tracking-tight tabular-nums ${theme.metric}`}>
                      {activeSlide.metric}
                    </div>
                    {mvpCard?.teamName && (
                      <div className="mt-1 truncate text-[10.5px] font-semibold text-sky-200/85">
                        {mvpCard.teamName} • {mvpCard.starCost}★
                      </div>
                    )}
                  </div>
                </div>

                {topRosterCards.length > 1 && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-white/10 bg-black/35 px-2.5 py-2">
                    <span className="shrink-0 text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                      Core
                    </span>
                    <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
                      {topRosterCards.slice(1).map((card) => (
                        <div key={card.slug} className="flex min-w-0 items-center gap-1.5">
                          <div className="h-6 w-6 shrink-0 overflow-hidden rounded-lg border border-white/15 bg-zinc-900">
                            {card.pictureUrl ? (
                              <img
                                src={card.pictureUrl}
                                alt={card.playerName}
                                className="h-full w-full object-cover object-top"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[8px] font-bold text-slate-300">
                                {getInitials(card.playerName)}
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-[10px] font-bold text-slate-100">
                              {card.playerName}
                            </div>
                            <div className="text-[9px] tabular-nums text-sky-300">
                              {(card.l10 ?? 0).toFixed(1)} L10
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeSlide.id === "market" && (
              <div className="my-2">
                <p className="text-xs font-semibold text-slate-300">Essence Vault & Market Edge</p>
                <div className={`mt-1 text-[42px] font-black leading-none tracking-tight tabular-nums ${theme.metric}`}>
                  {activeSlide.metric}
                </div>
                <div className="mt-3.5 grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-white/10 bg-black/35 p-2.5">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-violet-300/80">
                      Top Value / Steal
                    </div>
                    <div className="mt-1 truncate text-[11px] font-bold text-white" title={summary.bestAuctionStealLabel ?? undefined}>
                      {summary.bestAuctionStealLabel ?? "Scan floors"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/35 p-2.5">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-fuchsia-300/80">
                      Est. Pro Floor
                    </div>
                    <div className="mt-1 text-[11px] font-bold tabular-nums text-white">
                      {summary.totalFloorCents > 0
                        ? `${currencySymbol}${(summary.totalFloorCents / 100).toFixed(2)}`
                        : pluralize(proCardCount, "Pro card")}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeSlide.id === "finals" && (
              <div className="my-2 space-y-2.5">
                <div>
                  <p className="text-xs font-semibold text-slate-300">{summary.finalsVerdict.seasonLabel} NBA Finals</p>
                  <div className={`mt-0.5 text-2xl font-black leading-tight tracking-tight ${theme.metric}`}>
                    {summary.finalsVerdict.headline}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-black/40 p-2.5">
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
              <div className="my-2">
                <div className="flex items-center justify-between gap-2">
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
                <div className="mt-3 grid grid-cols-2 gap-1.5">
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
                  <div className="mt-2 rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-[10px]">
                    <span className="font-bold text-amber-200">
                      {summary.finalsVerdict.seasonLabel} Finals: {summary.finalsVerdict.headline}
                    </span>
                    <div className="mt-0.5 text-slate-300">&ldquo;{summary.finalsVerdict.quote}&rdquo;</div>
                  </div>
                )}
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-slate-300/90">
              {activeSlide.id === "finals" ? summary.finalsVerdict.subtext : activeSlide.subtext}
            </p>
          </div>
          </div>
        </div>

        {/* Clean Bento Quick-Stats Strip */}
        <div className="mt-3 grid grid-cols-3 gap-2 text-[10.5px]">
          <div className="flex flex-col gap-0.5 rounded-xl border border-white/8 bg-[#12131f] px-2.5 py-2">
            <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-slate-400">
              <Flame className="h-3 w-3 text-fuchsia-400" />
              Game Weeks
            </span>
            <span className="text-xs font-extrabold tabular-nums text-white">
              {summary.totalGameWeeks}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 rounded-xl border border-white/8 bg-[#12131f] px-2.5 py-2">
            <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-slate-400">
              <Trophy className="h-3 w-3 text-emerald-400" />
              MVP L10
            </span>
            <span className="truncate text-xs font-extrabold tabular-nums text-white">
              {summary.mvpCardL10 !== null ? summary.mvpCardL10.toFixed(1) : "--"}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 rounded-xl border border-white/8 bg-[#12131f] px-2.5 py-2">
            <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-slate-400">
              {summary.favoriteTeamName ? (
                <Award className="h-3 w-3 text-sky-400" />
              ) : (
                <Layers className="h-3 w-3 text-sky-400" />
              )}
              {summary.favoriteTeamName ? "Top Team" : "Cards"}
            </span>
            <span className="truncate text-xs font-extrabold text-white" title={summary.favoriteTeamName ?? undefined}>
              {summary.favoriteTeamName ?? summary.totalCardsOwned}
            </span>
          </div>
        </div>

        {/* Navigation + 16:9 PNG Export */}
        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-white/10 pt-3">
          <div className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-black/45 p-1">
            <button
              type="button"
              onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
              disabled={clampedIdx === 0}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <span className="px-1.5 text-[10.5px] font-bold tabular-nums text-slate-400">
              {clampedIdx + 1} / {slides.length}
            </span>
            <button
              type="button"
              onClick={() => setSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
              disabled={clampedIdx >= slides.length - 1}
              autoFocus
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={exporting}
            className="jam-wrapped-cta inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition disabled:opacity-50"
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
