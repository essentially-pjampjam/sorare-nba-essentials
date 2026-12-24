import { useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, Layers, RefreshCw, SlidersHorizontal } from "lucide-react";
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
import { FILTER_HINT, FilterChip } from "./FilterChip";
import { SuggestedPortfolioCard } from "./SuggestedPortfolioCard";

interface GameweekSuggestorPanelProps {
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
      return "All your active cards are in a lineup.";
    case "fewer_than_5_left":
      return `${unusedCount} card${unusedCount === 1 ? "" : "s"} left, too few for another lineup.`;
    case "free_caps_full":
      return "All free contests of this rarity already have the most lineups you can enter.";
    case "duplicate_players_only":
      return "Only second copies of the same players are left (a lineup takes each player once).";
    case "cap_or_season_unfit":
      return "The cards left do not fit the star or season limits of the free contests.";
  }
}

/** Suggested tab: one plan for this Game Week, its lineups first and the numbers behind it folded below. */
export function GameweekSuggestorPanel({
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
      <div className="flex flex-wrap items-center gap-1.5">
        <FilterChip
          active={includeArenaInPlan}
          onClick={onToggleIncludeArena}
          title="Also suggest Arena contests, which cost Energy to enter"
        >
          Use Arena
        </FilterChip>
        <FilterChip active={excludeOut} onClick={onToggleExcludeOut} title={FILTER_HINT.out}>
          Hide OUT
        </FilterChip>
        <FilterChip active={excludeQuestionable} onClick={onToggleExcludeQuestionable} title={FILTER_HINT.gtd}>
          Hide GTD
        </FilterChip>
        {submittedCardsCount > 0 && (
          <FilterChip active={excludeSubmittedCards} onClick={onToggleExcludeSubmittedCards} title={FILTER_HINT.used}>
            Skip used cards ({submittedCardsCount})
          </FilterChip>
        )}
        {excludedCount > 0 && (
          <button
            type="button"
            onClick={onClearExcluded}
            className="cursor-pointer rounded-lg border border-rose-400/40 bg-rose-500/15 px-2 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25"
          >
            Bring back skipped ({excludedCount})
          </button>
        )}
        <button
          type="button"
          onClick={() => setFiltersOpen((prev) => !prev)}
          aria-expanded={filtersOpen}
          title="Projection source, rarity and age"
          className={`ml-auto inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
            filtersOpen
              ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
              : "border-white/10 bg-card text-slate-300 hover:border-white/20 hover:text-white"
          }`}
        >
          <SlidersHorizontal className="h-3 w-3" />
          Filters
          <ChevronDown className={`h-3 w-3 transition-transform ${filtersOpen ? "rotate-180" : ""}`} />
        </button>
      </div>

      {filtersOpen && filtersContent && (
        <div className="rounded-xl border border-white/10 bg-card/90 p-2.5">{filtersContent}</div>
      )}

      {/* Replacement Warning Banner when submitted upcoming lineups have injuries or better options */}
      {replacementReport && totalAlertCount > 0 && (
        <div
          className={`rounded-xl border px-3 py-2 text-[11px] ${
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
                {totalAlertCount} entered lineup{totalAlertCount === 1 ? "" : "s"} could be better
              </span>
            </div>
            {replacementReport.drawerReplaceCount > 0 && (
              <button
                type="button"
                onClick={openAndScrollToDrawer}
                className={`shrink-0 cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-bold ${
                  hasUrgentAlerts
                    ? "border-rose-300/45 bg-rose-500/20 text-white hover:bg-rose-500/30"
                    : "border-sky-300/45 bg-sky-500/20 text-white hover:bg-sky-500/30"
                }`}
              >
                Show {replacementReport.drawerReplaceCount} in extra lineups
              </button>
            )}
          </div>
          <ul className="mt-1 space-y-0.5 text-[11px] text-slate-200">
            {adviseItems.slice(0, 3).map((item) => (
              <li key={item.entryKey} className="truncate">
                <span className="font-semibold">
                  {item.matchedSubmittedName ?? "Entered lineup"}:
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

      <div
        id="sec-entry"
        className="rounded-xl border border-emerald-400/30 bg-gradient-to-b from-emerald-500/10 to-card px-2.5 py-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-emerald-300">Recommended Entry</div>
            <div className="text-xs font-bold text-slate-100">
              {!activePlan || solidToDisplay.length === 0
                ? "Not enough cards"
                : activePlan.promotedFallback
                  ? "Your best lineup, but the chance is low"
                  : `Enter ${solidToDisplay.length === 1 ? "this lineup" : `these ${solidToDisplay.length} lineups`}`}
            </div>
          </div>

          {drawerLongShots.length > 0 && (
            <button
              type="button"
              onClick={openAndScrollToDrawer}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/[0.05] px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
            >
              +{drawerLongShots.length} free extra{drawerLongShots.length === 1 ? "" : "s"}
              <ChevronDown className="h-3 w-3" />
            </button>
          )}
        </div>

        {planChoices.length > 1 && activePlan && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            {planChoices.map((p, idx) => {
              const selected = (selectedPlanId ?? activePlan.planId) === p.planId;
              return (
                <button
                  key={p.planId}
                  type="button"
                  onClick={() => onSelectPlanId(p.planId)}
                  aria-pressed={selected}
                  className={`cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                    selected
                      ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                      : "border-white/10 bg-inset/70 text-slate-300 hover:text-white"
                  }`}
                >
                  {idx === 0 ? `Best: ${p.label}` : p.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Empty state when < 5 active cards */}
      {(!activePlan || solidToDisplay.length === 0) && (
        <div className="rounded-xl border border-white/10 bg-card p-3 text-[11px] text-slate-300">
          {portfolioPlan?.summary ??
            "Need at least 5 active eligible cards to build your Gameweek lineup plan."}
        </div>
      )}

      {/* The lineups to enter */}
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

      {/* Free extra lineups with a low chance, and the cards left over */}
      {activePlan && (drawerLongShots.length > 0 || unusedCards.length > 0) && (
        <details
          ref={drawerRef}
          id="sec-longshot-fills"
          className="cascade-section rounded-xl border border-white/10 bg-card"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-[11px]">
            <span className="font-semibold text-slate-200">
              {drawerLongShots.length > 0
                ? `${drawerLongShots.length} free extra lineup${drawerLongShots.length === 1 ? "" : "s"} for your other cards`
                : `Cards not used (${unusedCards.length})`}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {replacementReport && replacementReport.drawerReplaceCount > 0 && (
                <span
                  className={`rounded border px-1.5 py-0.5 text-[11px] font-bold ${
                    hasUrgentAlerts
                      ? "border-rose-400/45 bg-rose-500/20 text-rose-200"
                      : "border-sky-400/45 bg-sky-500/20 text-sky-200"
                  }`}
                >
                  {replacementReport.drawerReplaceCount} to replace
                </span>
              )}
            </div>
          </summary>

          <div className="space-y-2 border-t border-white/8 px-2.5 py-2">
            {drawerLongShots.length > 0 && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-400">
                    Free to enter and good for card XP, but a reward is not likely.
                  </p>
                  {drawerLongShots.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setForceCompactFills(!useCompactFills)}
                      className="shrink-0 cursor-pointer rounded border border-white/10 bg-white/5 px-1.5 py-1 text-[11px] font-semibold text-slate-300 hover:text-white"
                    >
                      {useCompactFills ? "Show pictures" : "Show as list"}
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

            <div className="rounded-lg border border-white/8 bg-inset px-2.5 py-2 text-[11px]">
              <div className="font-semibold text-slate-200">
                {formatUnusedBenchReason(activePlan.unusedBenchReason, unusedCards.length)}
              </div>
              {unusedCards.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1 text-[11px] text-slate-300">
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

      {/* The numbers behind the plan */}
      {activePlan && activeTotal > 0 && (
        <details className="rounded-xl border border-white/8 bg-card/70">
          <summary className="cursor-pointer px-3 py-2 text-[11px] font-semibold text-slate-300 hover:text-white">
            Plan details
          </summary>
          <div className="space-y-2 border-t border-white/8 p-2.5 text-[11px]">
            <div>
              <div className="flex items-center justify-between text-slate-300 tabular-nums">
                <span className="inline-flex items-center gap-1 font-semibold">
                  <Layers className="h-3 w-3 text-emerald-300" />
                  {fullUsed} / {activeTotal} active cards placed
                </span>
                {unusedCount > 0 && <span className="text-slate-400">{unusedCount} not used</span>}
              </div>
              <div
                className="mt-1 flex h-2 w-full overflow-hidden rounded-full bg-slate-800"
                role="img"
                aria-label={`${solidCardsCount} cards in the main lineups, ${drawerCardsCount} in free extras, ${unusedCount} not used`}
              >
                <div className="bg-emerald-400" style={{ width: `${solidPct}%` }} />
                <div className="bg-slate-400/70" style={{ width: `${fillPct}%` }} />
              </div>
            </div>
            <dl className="space-y-1 tabular-nums text-slate-300">
              {solidToDisplay.length > 1 && (
                <div className="flex justify-between gap-2">
                  <dt>Chance of at least one reward</dt>
                  <dd className="font-bold text-emerald-300">{activePlan.atLeastOneRewardPct}%</dd>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <dt>Rewards per Game Week, on average</dt>
                <dd className="font-bold text-slate-100">
                  {activePlan.expectedRewardsCount.toFixed(2)}
                  {activePlan.totalExpectedCashUsd > 0
                    ? ` ($${activePlan.totalExpectedCashUsd.toFixed(2)})`
                    : activePlan.totalExpectedEssence > 0
                      ? ` (+${Math.round(activePlan.totalExpectedEssence)} Essence)`
                      : ""}
                </dd>
              </div>
              {activePlan.totalArenaEnergyCost > 0 && (
                <div className="flex justify-between gap-2">
                  <dt>Arena entry cost</dt>
                  <dd className="font-bold text-amber-300">{activePlan.totalArenaEnergyCost} Energy</dd>
                </div>
              )}
            </dl>
            {activePlan.whyBetterThanSingle && !activePlan.promotedFallback && (
              <p className="leading-relaxed text-slate-300">{activePlan.whyBetterThanSingle}</p>
            )}
          </div>
        </details>
      )}

      {benchmarksContent && (
        <details className="rounded-xl border border-white/8 bg-card/70">
          <summary className="cursor-pointer px-3 py-2 text-[11px] font-semibold text-slate-300 hover:text-white">
            Compare all contests
          </summary>
          <div className="border-t border-white/8 p-2">{benchmarksContent}</div>
        </details>
      )}
    </div>
  );
}
