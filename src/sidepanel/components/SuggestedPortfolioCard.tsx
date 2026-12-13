import { useState, type ReactNode } from "react";
import { AlertTriangle, Ban, Check, ChevronRight, Copy, RefreshCw, Send } from "lucide-react";
import type { LineupReplacementAdvice } from "../../calculators/lineupReplacementMath";
import type { AllocatedContestLineup } from "../../calculators/portfolioAllocatorMath";
import { getFormatStarCap } from "../../calculators/lineupOptimizerMath";
import { buildArenaLineupsUrl, buildProPlayUrl } from "../../shared/routes";
import type { StarDisplayMode } from "../../shared/types";
import { GoButton } from "./GoButton";
import { LineupCardStrip } from "./LineupCardStrip";
import { LineupRangeBar } from "./LineupRangeBar";

interface SuggestedPortfolioCardProps {
  entry: AllocatedContestLineup;
  starDisplayMode?: StarDisplayMode;
  avgMinutesByName?: Record<string, number>;
  openFixtureSlug?: string | null;
  compactRowMode?: boolean;
  isPromotedFallback?: boolean;
  replacementAdvice?: LineupReplacementAdvice | null;
  hasSubmittedLineups?: boolean;
  onApplyEntry: (entry: AllocatedContestLineup) => void;
  onExcludeCard?: (cardSlug: string) => void;
}

function normalizePlayerNameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function scopeBadgeClass(scope: AllocatedContestLineup["seasonScope"]): string {
  if (scope === "arena") return "border-amber-400/40 bg-amber-500/15 text-amber-200";
  if (scope === "in_season") return "border-sky-400/40 bg-sky-500/15 text-sky-200";
  return "border-violet-400/40 bg-violet-500/15 text-violet-200";
}

function oddsBadgeClass(cashProb: number, tier: AllocatedContestLineup["tier"]): string {
  if (tier === "strong" || cashProb >= 45) return "border-emerald-400/40 bg-emerald-500/15 text-emerald-200";
  if (tier === "solid") return "border-sky-400/35 bg-sky-500/15 text-sky-200";
  return "border-amber-400/35 bg-amber-500/15 text-amber-200";
}

/**
 * Modular suggested lineup card for the Recommended Entry / Gameweek Suggestor view.
 * Renders full 5-card portrait preview + range bar for core entries, or a crisp
 * single-row card strip when many low-odds free XP fill lineups are expanded.
 */
export function SuggestedPortfolioCard({
  entry,
  starDisplayMode = "vertical",
  avgMinutesByName,
  openFixtureSlug = null,
  compactRowMode = false,
  isPromotedFallback = false,
  replacementAdvice = null,
  hasSubmittedLineups = false,
  onApplyEntry,
  onExcludeCard,
}: SuggestedPortfolioCardProps) {
  const [copied, setCopied] = useState(false);

  const isUrgentReplace = replacementAdvice?.status === "replace_urgent";
  const isUpgradeReplace = replacementAdvice?.status === "replace_upgrade";
  const isReplaceAdvised = isUrgentReplace || isUpgradeReplace;
  const isInSync = Boolean(hasSubmittedLineups && replacementAdvice?.status === "in_sync");
  const isNewEntry = Boolean(hasSubmittedLineups && replacementAdvice?.status === "new_entry");

  const renderReplacementCallout = (compact: boolean) => {
    if (!replacementAdvice || !isReplaceAdvised) return null;
    const toneBorder = isUrgentReplace
      ? "border-rose-400/40 bg-rose-500/12 text-rose-100"
      : "border-amber-400/40 bg-amber-500/10 text-amber-100";
    const accentText = isUrgentReplace ? "text-rose-200" : "text-amber-200";
    const delta = replacementAdvice.scoreDelta;
    const swapPairsCount = Math.min(
      replacementAdvice.cardsOut.length,
      replacementAdvice.cardsIn.length,
    );

    return (
      <div
        className={`rounded-lg border px-2 py-1.5 text-[10px] ${toneBorder} ${
          compact ? "mt-1.5" : "mt-2"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className={`inline-flex items-center gap-1 font-bold ${accentText}`}>
            {isUrgentReplace ? (
              <AlertTriangle className="h-3 w-3 shrink-0" />
            ) : (
              <RefreshCw className="h-3 w-3 shrink-0" />
            )}
            {isUrgentReplace ? "Replace · Urgent" : "Replace Advised"}
            {replacementAdvice.matchedSubmittedName && (
              <span className="font-medium text-slate-200">
                ({replacementAdvice.matchedSubmittedName})
              </span>
            )}
          </span>
          {delta !== null && delta !== 0 && (
            <span
              className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums ${
                delta > 0
                  ? "bg-emerald-500/20 text-emerald-200"
                  : "bg-white/10 text-slate-200"
              }`}
            >
              {delta > 0 ? "+" : ""}
              {delta.toFixed(1)} pts
            </span>
          )}
        </div>

        {(replacementAdvice.cardsOut.length > 0 || replacementAdvice.cardsIn.length > 0) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] text-slate-200">
            {swapPairsCount > 0 ? (
              <>
                {Array.from({ length: Math.min(2, swapPairsCount) }).map((_, idx) => {
                  const outItem = replacementAdvice.cardsOut[idx];
                  const inItem = replacementAdvice.cardsIn[idx];
                  return (
                    <span key={`${outItem.name}->${inItem.name}`} className="inline-flex items-center gap-1">
                      <span className="text-rose-200/90 line-through decoration-rose-400/70">
                        {outItem.name}
                        {outItem.flag ? ` (${outItem.flag})` : ""}
                      </span>
                      <span className="text-slate-400">{"->"}</span>
                      <span className="font-semibold text-emerald-200">{inItem.name}</span>
                    </span>
                  );
                })}
                {swapPairsCount > 2 && (
                  <span className="text-slate-400">+{swapPairsCount - 2} more swap</span>
                )}
              </>
            ) : (
              <>
                {replacementAdvice.cardsOut.length > 0 && (
                  <span>
                    Out:{" "}
                    {replacementAdvice.cardsOut
                      .slice(0, 2)
                      .map((c) => `${c.name}${c.flag ? ` (${c.flag})` : ""}`)
                      .join(", ")}
                  </span>
                )}
                {replacementAdvice.cardsIn.length > 0 && (
                  <span className="text-emerald-200">
                    In: {replacementAdvice.cardsIn.slice(0, 2).map((c) => c.name).join(", ")}
                  </span>
                )}
              </>
            )}
          </div>
        )}

        {replacementAdvice.reasons.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1 text-[9px]">
            {replacementAdvice.reasons.slice(0, 3).map((reason) => (
              <span
                key={reason}
                className="rounded border border-white/10 bg-[#0b0f17]/75 px-1.5 py-0.5 text-slate-200"
              >
                {reason}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };

  const starCap = getFormatStarCap(entry.format);
  const pl = entry.lineup;
  const goUrl =
    entry.seasonScope === "arena"
      ? buildArenaLineupsUrl(openFixtureSlug)
      : buildProPlayUrl();
  const goTitle =
    entry.seasonScope === "arena"
      ? "Open Arena Lineups on Sorare"
      : "Open Pro Play on Sorare";

  const copyLineupText = () => {
    const names = pl.slots.map((s) => `${s.slotLabel}: ${s.evaluated.card.playerName}`).join(" | ");
    const txt = `${entry.label}${entry.entryIndex > 1 ? ` #${entry.entryIndex}` : ""} (${pl.totalScore.toFixed(1)} pts, ${entry.cashProb}% reward) - ${names}`;
    void navigator.clipboard?.writeText(txt).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }).catch(() => {});
  };

  if (compactRowMode) {
    const compactShellClass = isUrgentReplace
      ? "rounded-xl border border-rose-400/45 bg-rose-500/[0.06] px-2.5 py-2"
      : isUpgradeReplace
        ? "rounded-xl border border-amber-400/40 bg-amber-500/[0.05] px-2.5 py-2"
        : "rounded-xl border border-white/8 bg-[#101624] px-2.5 py-2";
    return (
      <div className={compactShellClass}>
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span
              className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${scopeBadgeClass(entry.seasonScope)}`}
            >
              {entry.label}
              {entry.entryIndex > 1 ? ` #${entry.entryIndex}` : ""}
            </span>
            <span className="text-[10.5px] font-bold tabular-nums text-slate-100">
              {pl.totalScore.toFixed(1)} pts
            </span>
            <span className="text-[9.5px] tabular-nums text-slate-400">
              {starCap ? `${pl.capUsed}/${starCap}★` : `${pl.totalStars}★`}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold tabular-nums ${oddsBadgeClass(entry.cashProb, entry.tier)}`}
            >
              {entry.cashProb}% Rew
            </span>
            {entry.energyCost === 0 && (
              <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[9px] text-slate-300">
                Free · XP
              </span>
            )}
            {isInSync && (
              <span
                className="rounded border border-emerald-400/35 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-200"
                title={replacementAdvice?.headline}
              >
                Matches Submitted
              </span>
            )}
            {isNewEntry && (
              <span className="rounded border border-sky-400/30 bg-sky-500/10 px-1.5 py-0.5 text-[9px] text-sky-200">
                New Entry
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onApplyEntry(entry)}
              title={
                isReplaceAdvised && replacementAdvice?.matchedSubmittedName
                  ? `Auto-fill replacement for ${replacementAdvice.matchedSubmittedName}`
                  : "Auto-fill this lineup on Sorare"
              }
              className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-semibold ${
                isUrgentReplace
                  ? "bg-rose-500/25 text-rose-100 hover:bg-rose-500/35"
                  : isUpgradeReplace
                    ? "bg-amber-500/25 text-amber-100 hover:bg-amber-500/35"
                    : "bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
              }`}
            >
              <Send className="h-2.5 w-2.5" />
              {isReplaceAdvised ? "Replace" : "Apply"}
            </button>
            <GoButton url={goUrl} title={goTitle} />
          </div>
        </div>
        {renderReplacementCallout(true)}
        <div className="mt-1.5 flex flex-wrap gap-1 text-[9.5px] text-slate-300">
          {pl.slots.map((s) => (
            <span
              key={s.evaluated.card.slug}
              className="inline-flex items-center gap-1 rounded bg-white/5 px-1.5 py-0.5"
            >
              <span className="font-medium text-slate-100">{s.evaluated.card.playerName}</span>
              <span className="text-amber-300">{s.evaluated.card.starCost}★</span>
              <span className="text-slate-400">{s.slotScore.toFixed(0)}p</span>
            </span>
          ))}
        </div>
      </div>
    );
  }

  const cardShellClass = isUrgentReplace
    ? "rounded-xl border border-rose-400/45 bg-rose-500/[0.05] p-2.5 shadow-sm"
    : isUpgradeReplace
      ? "rounded-xl border border-amber-400/40 bg-amber-500/[0.04] p-2.5 shadow-sm"
      : "rounded-xl border border-white/10 bg-[#111726]/95 p-2.5 shadow-sm";

  return (
    <div className={cardShellClass}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${scopeBadgeClass(entry.seasonScope)}`}
            >
              {entry.label}
              {entry.entryIndex > 1 ? ` #${entry.entryIndex}` : ""}
            </span>
            {entry.energyCost > 0 && (
              <span className="rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-200">
                {entry.energyCost}E
              </span>
            )}
            {isPromotedFallback && (
              <span className="rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-200">
                Best Available · Long-Shot
              </span>
            )}
            {!isPromotedFallback && entry.isFreeFill && (
              <span className="rounded border border-white/12 bg-white/5 px-1.5 py-0.5 text-[9.5px] text-slate-300">
                Free · XP + upside
              </span>
            )}
            {isInSync && (
              <span
                className="rounded border border-emerald-400/35 bg-emerald-500/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-200"
                title={replacementAdvice?.headline}
              >
                Matches Submitted
              </span>
            )}
            {isNewEntry && (
              <span className="rounded border border-sky-400/30 bg-sky-500/10 px-1.5 py-0.5 text-[9.5px] text-sky-200">
                New Entry
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] tabular-nums text-slate-300">
            <span className="font-bold text-slate-100">{pl.totalScore.toFixed(1)} pts</span>
            <span className="text-slate-500">·</span>
            <span>{starCap ? `${pl.capUsed}/${starCap}★` : `${pl.totalStars}★`}</span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-400">{pl.inSeasonCount}/5 In-Season</span>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1">
          <span
            className={`rounded-lg border px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${oddsBadgeClass(entry.cashProb, entry.tier)}`}
          >
            {entry.cashProb}% Reward
          </span>
          {entry.moneyProb !== null && (
            <span className="text-[9.5px] tabular-nums text-emerald-300">
              {entry.moneyProb}% Cash $
            </span>
          )}
        </div>
      </div>

      {renderReplacementCallout(false)}

      <div className="mt-2">
        <LineupCardStrip
          compact
          starDisplayMode={starDisplayMode}
          cards={pl.slots.map((s) => ({
            key: s.evaluated.card.slug,
            playerName: s.evaluated.card.playerName,
            teamSlug: s.evaluated.card.teamSlug,
            rarity: s.evaluated.card.rarity,
            pictureUrl: s.evaluated.card.pictureUrl,
            starCost: s.evaluated.card.starCost,
            projectedPts: s.slotScore,
            l10: s.evaluated.card.l10,
            l5: s.evaluated.card.l5,
            gamesInSlate: s.evaluated.gamesInSlate,
            powerMultiplier: s.evaluated.card.powerMultiplier,
            avgMinutes:
              avgMinutesByName?.[normalizePlayerNameKey(s.evaluated.card.playerName)] ??
              s.evaluated.card.avgMinutes ??
              null,
            badge: null,
            isCaptain: s.isCaptainOrMvp,
          }))}
        />
      </div>

      {renderReplacementCallout(false)}

      <div className="mt-2">
        {(() => {
          const sd = pl.stdDev ?? 0;
          return (
            <LineupRangeBar
              p10={Math.max(0, pl.totalScore - 1.2816 * sd)}
              mean={pl.totalScore}
              p90={pl.totalScore + 1.2816 * sd}
              cutLine={entry.paidCutoffScore}
              cashLine={entry.cashCutoffScore}
              label={`${entry.label} range`}
            />
          );
        })()}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2">
        <details className="min-w-0 flex-1">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-[10px] font-semibold text-slate-300 hover:text-white">
            <ChevronRight className="h-3 w-3 text-slate-400" />
            Details &amp; Skip Card
          </summary>
          <div className="mt-1.5 divide-y divide-white/5 rounded-lg border border-white/8 bg-[#0b0f17] px-2 py-1 text-[10px]">
            {pl.slots.map((s) => {
              const ev = s.evaluated;
              const boostPct =
                ev.card.powerMultiplier > 1.005
                  ? Math.round((ev.card.powerMultiplier - 1) * 100)
                  : 0;
              return (
                <div key={ev.card.slug} className="flex items-center justify-between gap-2 py-1">
                  <div className="min-w-0">
                    <span className="truncate font-semibold text-slate-100">
                      {ev.card.playerName}
                    </span>{" "}
                    <span className="text-amber-300">{ev.card.starCost}★</span>{" "}
                    <span className="text-slate-400">
                      {s.slotScore.toFixed(1)}p · {ev.gamesInSlate}G
                      {boostPct > 0 ? ` · +${boostPct}%` : ""}
                    </span>
                  </div>
                  {onExcludeCard && (
                    <button
                      type="button"
                      onClick={() => onExcludeCard(ev.card.slug)}
                      title={`Skip ${ev.card.playerName} and rebuild plan`}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[9px] text-slate-300 hover:border-rose-400/40 hover:text-rose-200"
                    >
                      <Ban className="h-2.5 w-2.5" />
                      Skip
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </details>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={copyLineupText}
            title="Copy lineup to clipboard"
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-semibold text-slate-300 hover:border-white/20 hover:text-white"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            onClick={() => onApplyEntry(entry)}
            title={
              isReplaceAdvised && replacementAdvice?.matchedSubmittedName
                ? `Auto-fill replacement for ${replacementAdvice.matchedSubmittedName}`
                : "Auto-fill this lineup on Sorare"
            }
            className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[10.5px] font-semibold ${
              isUrgentReplace
                ? "bg-rose-500/25 text-rose-100 hover:bg-rose-500/35"
                : isUpgradeReplace
                  ? "bg-amber-500/25 text-amber-100 hover:bg-amber-500/35"
                  : "bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
            }`}
          >
            <Send className="h-3 w-3" />
            {isReplaceAdvised ? "Replace" : "Apply"}
          </button>
          <GoButton url={goUrl} title={goTitle} />
        </div>
      </div>
    </div>
  );
}

export type SuggestedBenchSectionRenderer = ReactNode;
