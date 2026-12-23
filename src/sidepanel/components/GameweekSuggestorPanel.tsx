import { useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, Layers, RefreshCw, SlidersHorizontal, Sparkles } from "lucide-react";
import {
  getAllocatedEntryKey,
  type GameweekPlanReplacementReport,
} from "../../calculators/lineupReplacementMath";
import type {
  AllocatedContestLineup,
  GameweekPortfolioPlan,
  GameweekPortfolioPlanReport,
  UnusedBenchReason,
} from "../../calculators/portfolioAllocatorMath";
import type { StarDisplayMode } from "../../shared/types";
import { SuggestedPortfolioCard } from "./SuggestedPortfolioCard";

interface GameweekSuggestorPanelProps {
  rarityLabel: string;
  portfolioPlan: GameweekPortfolioPlanReport | null;
  activePlan: GameweekPortfolioPlan | null;
  planChoices: GameweekPortfolioPlan[];
  selectedPlanId: string | null;
  onSelectPlanId: (planId: string) => void;
  includeArenaInPlan: boolean;
  onToggleIncludeArena: () => void;
  excludeOut: boolean;
  onToggleExcludeOut: () => void;
  excludeQuestionable: boolean;
  onToggleExcludeQuestionable: () => void;
  excludeSubmittedCards: boolean;
  onToggleExcludeSubmittedCards: () => void;
  submittedCardsCount: number;
  excludedCount: number;
  onClearExcluded: () => void;
  starDisplayMode?: StarDisplayMode;
  avgMinutesByName?: Record<string, number>;
  openFixtureSlug?: string | null;
  replacementReport?: GameweekPlanReplacementReport | null;
  onApplyEntry: (entry: AllocatedContestLineup) => void;
  onExcludeCard: (cardSlug: string) => void;
  filtersContent?: ReactNode;
  benchmarksContent?: ReactNode;
}

function formatUnusedBenchReason(reason: UnusedBenchReason, unusedCount: number): string {
  switch (reason) {
    case "all_placed":
      return "All active eligible cards placed across your Gameweek lineups.";
    case "fewer_than_5_left":
      return `Fewer than 5 cards left (${unusedCount} idle card${unusedCount === 1 ? "" : "s"}).`;
    case "free_caps_full":
      return "All 0-Energy free Pro contest entry caps are full for this rarity.";
    case "duplicate_players_only":
      return "Only duplicate copies of the same player(s) remain (Sorare allows 1 per player in a lineup).";
    case "cap_or_season_unfit":
      return "Remaining stars or out-of-season cards do not fit open free star/season limits.";
  }
}

/**
 * Primary Gameweek Suggestor panel: shows solid-chance optimal lineups instantly
 * above the fold, and tucks low-odds 0-Energy free XP fill lineups into a crisp drawer.
 */
export function GameweekSuggestorPanel({
  rarityLabel,
  portfolioPlan,
  activePlan,
  planChoices,
  selectedPlanId,
  onSelectPlanId,
  includeArenaInPlan,
  onToggleIncludeArena,
  excludeOut,
  onToggleExcludeOut,
  excludeQuestionable,
  onToggleExcludeQuestionable,
  excludeSubmittedCards,
  onToggleExcludeSubmittedCards,
  submittedCardsCount,
  excludedCount,
  onClearExcluded,
  starDisplayMode = "vertical",
  avgMinutesByName,
  openFixtureSlug = null,
  replacementReport = null,
  onApplyEntry,
  onExcludeCard,
  filtersContent,
  benchmarksContent,
}: GameweekSuggestorPanelProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [forceCompactFills, setForceCompactFills] = useState<boolean | null>(null);
  const drawerRef = useRef<HTMLDetailsElement | null>(null);

  const solidToDisplay: AllocatedContestLineup[] = [];
  const drawerLongShots: AllocatedContestLineup[] = [];

  if (activePlan) {
    if (activePlan.solidEntries.length > 0) {
      solidToDisplay.push(...activePlan.solidEntries);
      drawerLongShots.push(...activePlan.longShotEntries);
    } else if (activePlan.longShotEntries.length > 0) {
      // Weak-roster fallback: promote #1 best available lineup out of the drawer cleanly.
      solidToDisplay.push(activePlan.longShotEntries[0]);
      drawerLongShots.push(...activePlan.longShotEntries.slice(1));
    }
  }

  const activeTotal = portfolioPlan?.activeCardCount ?? 0;
  const solidCardsCount = solidToDisplay.reduce((s, e) => s + e.lineup.slots.length, 0);
  const drawerCardsCount = drawerLongShots.reduce((s, e) => s + e.lineup.slots.length, 0);
  const fullUsed = activePlan?.fullRosterCardsUsedCount ?? solidCardsCount + drawerCardsCount;
  const unusedCards = activePlan?.unusedActiveCards ?? [];
  const unusedCount = Math.max(0, activeTotal - fullUsed);
  const safeDenom = Math.max(1, activeTotal);
  const solidPct = Math.round((solidCardsCount / safeDenom) * 100);
  const fillPct = Math.round((drawerCardsCount / safeDenom) * 100);

  const useCompactFills =
    forceCompactFills !== null ? forceCompactFills : drawerLongShots.length > 6;

  const urgentUnmatchedAlerts =
    replacementReport?.unmatchedSubmittedAlerts.filter((a) => a.urgent) ?? [];
  const totalReplaceCount =
    (replacementReport?.replaceUrgentCount ?? 0) +
    (replacementReport?.replaceUpgradeCount ?? 0);
  const totalAlertCount = totalReplaceCount + urgentUnmatchedAlerts.length;
  const hasUrgentAlerts =
    (replacementReport?.replaceUrgentCount ?? 0) > 0 || urgentUnmatchedAlerts.length > 0;
  const adviseItems = replacementReport
    ? Object.values(replacementReport.adviceByEntryKey)
        .filter((a) => a.status === "replace_urgent" || a.status === "replace_upgrade")
        .sort((a, b) => (a.status === "replace_urgent" ? -1 : b.status === "replace_urgent" ? 1 : (b.scoreDelta ?? 0) - (a.scoreDelta ?? 0)))
    : [];

  const openAndScrollToDrawer = () => {
    const el = drawerRef.current;
    if (!el) return;
    el.open = true;
    el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  return (
    <div className="space-y-2.5">
      {/* Row 1: Rarity scope + Filter Drawer trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/15 px-2 py-0.5 text-[10.5px] font-bold text-sky-100">
            <Sparkles className="h-3 w-3 text-sky-300" />
            {rarityLabel}
          </span>
          <span className="text-[10px] text-slate-400">
            up to 5 Arena/In-Season entries
          </span>
        </div>

        <button
          type="button"
          onClick={() => setFiltersOpen((prev) => !prev)}
          aria-expanded={filtersOpen}
          className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
            filtersOpen
              ? "border-sky-400/45 bg-sky-500/15 text-sky-100"
              : "border-white/10 bg-[#111726] text-slate-300 hover:border-white/20 hover:text-white"
          }`}
        >
          <SlidersHorizontal className="h-3 w-3" />
          Filters
          <ChevronDown
            className={`h-3 w-3 transition-transform ${filtersOpen ? "rotate-180" : ""}`}
          />
        </button>
      </div>

      {/* Collapsible Advanced Filters Slot (Ref source, Lobby Rules, Age, CSV Paste) */}
      {filtersOpen && filtersContent && (
        <div className="rounded-xl border border-white/10 bg-[#111726]/90 p-2.5">
          {filtersContent}
        </div>
      )}

      {/* Row 2: Compact Quick Chips + Plan Strategy Toggle */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={onToggleIncludeArena}
          className={`cursor-pointer rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition ${
            includeArenaInPlan
              ? "border-sky-400/40 bg-sky-500/15 text-sky-200"
              : "border-white/10 bg-[#111726] text-slate-400 hover:text-slate-200"
          }`}
        >
          Arena: {includeArenaInPlan ? "ON" : "OFF"}
        </button>

        <button
          type="button"
          onClick={onToggleExcludeOut}
          className={`cursor-pointer rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition ${
            excludeOut
              ? "border-sky-400/40 bg-sky-500/15 text-sky-200"
              : "border-white/10 bg-[#111726] text-slate-400 hover:text-slate-200"
          }`}
        >
          {excludeOut ? "Hiding OUT" : "Show OUT"}
        </button>

        <button
          type="button"
          onClick={onToggleExcludeQuestionable}
          className={`cursor-pointer rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition ${
            excludeQuestionable
              ? "border-sky-400/40 bg-sky-500/15 text-sky-200"
              : "border-white/10 bg-[#111726] text-slate-400 hover:text-slate-200"
          }`}
        >
          {excludeQuestionable ? "Hiding GTD" : "Allow GTD"}
        </button>

        {submittedCardsCount > 0 && (
          <button
            type="button"
            onClick={onToggleExcludeSubmittedCards}
            className={`cursor-pointer rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition ${
              excludeSubmittedCards
                ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-200"
                : "border-white/10 bg-[#111726] text-slate-300 hover:border-sky-400/35"
            }`}
          >
            Skip Locked ({submittedCardsCount})
          </button>
        )}

        {excludedCount > 0 && (
          <button
            type="button"
            onClick={onClearExcluded}
            className="cursor-pointer rounded-lg border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/25"
          >
            Reset Skipped ({excludedCount})
          </button>
        )}
      </div>

      {/* 1-Click Submitted Banner when synced lineups exist */}
      {submittedCardsCount > 0 && !excludeSubmittedCards && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/35 bg-sky-500/10 px-2.5 py-1.5 text-[10.5px] text-sky-100">
          <span>
            <strong>{submittedCardsCount}</strong> card{submittedCardsCount === 1 ? "" : "s"} already in upcoming lineups - plan remaining unused cards?
          </span>
          <button
            type="button"
            onClick={onToggleExcludeSubmittedCards}
            className="shrink-0 cursor-pointer rounded-lg border border-sky-300/45 bg-sky-500/25 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-sky-500/35"
          >
            Skip Locked
          </button>
        </div>
      )}

      {/* Replacement Warning Banner when submitted upcoming lineups have injuries or better options */}
      {replacementReport && totalAlertCount > 0 && (
        <div
          className={`rounded-xl border px-3 py-2 text-[10.5px] ${
            hasUrgentAlerts
              ? "border-rose-400/45 bg-rose-500/12 text-rose-100"
              : "border-sky-400/40 bg-sky-500/10 text-sky-100"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold">
              {hasUrgentAlerts ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-300" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 shrink-0 text-sky-300" />
              )}
              <span>
                {totalAlertCount} Submitted Lineup{totalAlertCount === 1 ? "" : "s"} could be better
              </span>
            </div>
            {replacementReport.drawerReplaceCount > 0 && (
              <button
                type="button"
                onClick={openAndScrollToDrawer}
                className={`shrink-0 cursor-pointer rounded-lg border px-2 py-0.5 text-[10px] font-bold ${
                  hasUrgentAlerts
                    ? "border-rose-300/45 bg-rose-500/20 text-white hover:bg-rose-500/30"
                    : "border-sky-300/45 bg-sky-500/20 text-white hover:bg-sky-500/30"
                }`}
              >
                View {replacementReport.drawerReplaceCount} in Free Fills
              </button>
            )}
          </div>
          <ul className="mt-1 space-y-0.5 text-[10px] text-slate-200">
            {adviseItems.slice(0, 3).map((item) => (
              <li key={item.entryKey} className="truncate">
                <span className="font-semibold">
                  {item.matchedSubmittedName ?? "Submitted Lineup"}:
                </span>{" "}
                {item.reasons[0] ?? item.headline}
                {item.scoreDelta !== null && item.scoreDelta > 0 && !(item.reasons[0] ?? item.headline).includes(" pts")
                  ? ` (+${item.scoreDelta.toFixed(1)} pts)`
                  : ""}
              </li>
            ))}
            {urgentUnmatchedAlerts
              .slice(0, Math.max(0, 3 - Math.min(3, adviseItems.length)))
              .map((alert) => (
                <li key={alert.lineupId} className="truncate text-rose-200">
                  <span className="font-semibold">{alert.lineupName}:</span>{" "}
                  {alert.reasons[0] ?? "Needs replacement"}
                </li>
              ))}
          </ul>
        </div>
      )}

      {/* Portfolio Summary & Roster Utilization Bar */}
      <div
        id="sec-entry"
        className="rounded-xl border border-emerald-400/30 bg-gradient-to-b from-emerald-500/10 to-[#111726] p-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
              Recommended Entry · Gameweek Plan
            </div>
            <div className="text-[12.5px] font-bold text-slate-100">
              {activePlan
                ? activePlan.promotedFallback
                  ? "Best Available Plan (Long-Shot)"
                  : `${solidToDisplay.length} Solid Lineup${solidToDisplay.length === 1 ? "" : "s"} Ready`
                : "Not Enough Active Cards"}
            </div>
          </div>

          {drawerLongShots.length > 0 && (
            <button
              type="button"
              onClick={openAndScrollToDrawer}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/[0.05] px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-white/10"
            >
              +{drawerLongShots.length} Free Fills
              <ChevronDown className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Alternative Plan Switcher (Best EV / Split vs Best Single) */}
        {planChoices.length > 1 && activePlan && (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {planChoices.map((p, idx) => {
              const selected = (selectedPlanId ?? activePlan.planId) === p.planId;
              return (
                <button
                  key={p.planId}
                  type="button"
                  onClick={() => onSelectPlanId(p.planId)}
                  className={`cursor-pointer rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition ${
                    selected
                      ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-100"
                      : "border-white/10 bg-[#0b0f17]/70 text-slate-300 hover:text-white"
                  }`}
                >
                  {idx === 0 ? "Best EV" : p.lineupCount === 1 ? "Best Single" : `Alt ${idx}`}: {p.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Segmented Roster Coverage Bar */}
        {activeTotal > 0 && activePlan && (
          <div className="mt-2">
            <div className="flex items-center justify-between text-[10px] text-slate-300 tabular-nums">
              <span className="inline-flex items-center gap-1 font-semibold">
                <Layers className="h-3 w-3 text-emerald-300" />
                {fullUsed} / {activeTotal} active cards placed
              </span>
              <span className="text-slate-400">
                {unusedCount > 0 ? `${unusedCount} bench` : "100% deployed"}
              </span>
            </div>
            <div
              className="mt-1 flex h-2 w-full overflow-hidden rounded-full bg-slate-800"
              aria-label={`Roster coverage: ${solidCardsCount} in solid lineups, ${drawerCardsCount} in free fills, ${unusedCount} bench`}
            >
              {solidPct > 0 && (
                <div
                  className="bg-emerald-400 transition-all"
                  style={{ width: `${solidPct}%` }}
                  title={`${solidCardsCount} cards in Solid lineups`}
                />
              )}
              {fillPct > 0 && (
                <div
                  className="bg-slate-400/70 transition-all"
                  style={{ width: `${fillPct}%` }}
                  title={`${drawerCardsCount} cards in expandable Free Fills`}
                />
              )}
            </div>
          </div>
        )}

        {/* 3 Compact Core KPIs */}
        {activePlan && (
          <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[10px]">
            <div className="rounded-lg border border-white/6 bg-[#0d1320] px-1.5 py-1">
              <div className="text-slate-400">Chance of a reward</div>
              <div className="font-bold tabular-nums text-emerald-300">
                {activePlan.atLeastOneRewardPct}%
              </div>
            </div>
            <div className="rounded-lg border border-white/6 bg-[#0d1320] px-1.5 py-1">
              <div className="text-slate-400">Average rewards</div>
              <div className="font-bold tabular-nums text-sky-200">
                {activePlan.expectedRewardsCount.toFixed(2)}
                {activePlan.totalExpectedCashUsd > 0
                  ? ` ($${activePlan.totalExpectedCashUsd.toFixed(2)})`
                  : activePlan.totalExpectedEssence > 0
                    ? ` (+${Math.round(activePlan.totalExpectedEssence)}E)`
                    : ""}
              </div>
            </div>
            <div className="rounded-lg border border-white/6 bg-[#0d1320] px-1.5 py-1">
              <div className="text-slate-400">Arena Cost</div>
              <div
                className={`font-bold tabular-nums ${
                  activePlan.totalArenaEnergyCost > 0 ? "text-amber-300" : "text-slate-200"
                }`}
              >
                {activePlan.totalArenaEnergyCost}E
              </div>
            </div>
          </div>
        )}

        {activePlan?.whyBetterThanSingle && (
          <p className="mt-1.5 text-[10px] leading-relaxed text-emerald-200/90">
            {activePlan.whyBetterThanSingle}
          </p>
        )}
      </div>

      {/* Empty state when < 5 active cards */}
      {(!activePlan || solidToDisplay.length === 0) && (
        <div className="rounded-xl border border-white/10 bg-[#111726] p-3 text-[11px] text-slate-300">
          {portfolioPlan?.summary ??
            "Need at least 5 active eligible cards to build your Gameweek lineup plan."}
        </div>
      )}

      {/* Instant Section: Solid-Chance Lineups */}
      {solidToDisplay.length > 0 && (
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
          {solidToDisplay.map((entry) => {
            const entryKey = getAllocatedEntryKey(entry);
            return (
              <SuggestedPortfolioCard
                key={entryKey}
                entry={entry}
                starDisplayMode={starDisplayMode}
                avgMinutesByName={avgMinutesByName}
                openFixtureSlug={openFixtureSlug}
                isPromotedFallback={Boolean(activePlan?.promotedFallback)}
                replacementAdvice={replacementReport?.adviceByEntryKey[entryKey] ?? null}
                hasSubmittedLineups={Boolean(replacementReport?.hasSubmittedLineups)}
                onApplyEntry={onApplyEntry}
                onExcludeCard={onExcludeCard}
              />
            );
          })}
        </div>
      )}

      {/* Expandable Drawer: Low-Chance 0-Energy Free XP Fills + Honest Unused Bench */}
      {activePlan && (drawerLongShots.length > 0 || unusedCards.length > 0) && (
        <details
          ref={drawerRef}
          id="sec-longshot-fills"
          className="cascade-section rounded-xl border border-white/10 bg-[#101624]"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-[11px]">
            <span className="font-semibold text-slate-200">
              {drawerLongShots.length > 0
                ? `Fill Remaining Players: +${drawerLongShots.length} Low-Chance Lineup${drawerLongShots.length === 1 ? "" : "s"} (${drawerCardsCount} cards)`
                : `Unused Active Bench (${unusedCards.length} card${unusedCards.length === 1 ? "" : "s"})`}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {replacementReport && replacementReport.drawerReplaceCount > 0 && (
                <span
                  className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                    hasUrgentAlerts
                      ? "border-rose-400/45 bg-rose-500/20 text-rose-200"
                      : "border-sky-400/45 bg-sky-500/20 text-sky-200"
                  }`}
                >
                  {replacementReport.drawerReplaceCount} replace alert
                </span>
              )}
              <span className="shrink-0 rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                0 Energy · Free XP + upside
              </span>
            </div>
          </summary>

          <div className="space-y-2 border-t border-white/8 px-2.5 py-2">
            {drawerLongShots.length > 0 && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] text-slate-400">
                    0-Energy free Pro entries only - low reward odds, free Card XP &amp; ceiling upside.
                  </p>
                  {drawerLongShots.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setForceCompactFills(!useCompactFills)}
                      className="shrink-0 cursor-pointer rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300 hover:text-white"
                    >
                      {useCompactFills ? "Card View" : "Compact View"}
                    </button>
                  )}
                </div>

                <div
                  className={
                    useCompactFills
                      ? "space-y-1.5"
                      : "grid grid-cols-1 gap-2 lg:grid-cols-2"
                  }
                >
                  {drawerLongShots.map((entry) => {
                    const entryKey = getAllocatedEntryKey(entry);
                    return (
                      <SuggestedPortfolioCard
                        key={entryKey}
                        entry={entry}
                        starDisplayMode={starDisplayMode}
                        avgMinutesByName={avgMinutesByName}
                        openFixtureSlug={openFixtureSlug}
                        compactRowMode={useCompactFills}
                        replacementAdvice={replacementReport?.adviceByEntryKey[entryKey] ?? null}
                        hasSubmittedLineups={Boolean(replacementReport?.hasSubmittedLineups)}
                        onApplyEntry={onApplyEntry}
                        onExcludeCard={onExcludeCard}
                      />
                    );
                  })}
                </div>
              </>
            )}

            {/* Honest Unused Bench Footer */}
            <div className="rounded-lg border border-white/8 bg-[#0b0f17] px-2.5 py-2 text-[10px]">
              <div className="font-semibold text-slate-200">
                Bench Status: {formatUnusedBenchReason(activePlan.unusedBenchReason, unusedCards.length)}
              </div>
              {unusedCards.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1 text-[10px] text-slate-300">
                  {unusedCards.slice(0, 18).map((ev) => (
                    <span
                      key={ev.card.slug}
                      className="rounded border border-white/8 bg-white/5 px-1.5 py-0.5"
                    >
                      {ev.card.playerName} {ev.card.starCost}★ · {ev.effectiveScore.toFixed(0)}p
                    </span>
                  ))}
                  {unusedCards.length > 18 && (
                    <span className="px-1 py-0.5 text-slate-400">
                      +{unusedCards.length - 18} more
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </details>
      )}

      {/* Optional Collapsed Contest Benchmark Table */}
      {benchmarksContent && (
        <details className="rounded-xl border border-white/8 bg-[#111726]/70">
          <summary className="cursor-pointer px-3 py-2 text-[10.5px] font-semibold text-slate-300 hover:text-white">
            Contest Benchmarks &amp; Payout Odds Table
          </summary>
          <div className="border-t border-white/8 p-2">{benchmarksContent}</div>
        </details>
      )}
    </div>
  );
}
