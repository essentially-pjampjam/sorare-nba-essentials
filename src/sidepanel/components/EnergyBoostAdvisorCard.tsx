import {
  ChevronRight,
  ExternalLink,
  Sparkles,
  TrendingUp,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  evaluateLineupEnergyBoosts,
  formatBoostCooldownRemaining,
  isValidBoostCooldownExpiry,
  type EnergyBoostLineupContext,
  type EnergyBoostRecommendation,
  type EnergyBoostStepMode,
  type EnergyBoostVerdict,
} from "../../calculators/energyBoostMath";
import { SORARE_NBA_CARD_URL } from "../../shared/constants";
import type { GalleryCard, Rarity } from "../../shared/types";
import { openInActiveTab } from "../api";

interface EnergyBoostAdvisorCardProps {
  openLineupContexts: EnergyBoostLineupContext[];
  generatedLineupContexts: EnergyBoostLineupContext[];
  savedEnergyBalance?: number | null;
  detectedEnergyAmount?: number | null;
  activeRarity?: Rarity;
  allOwnedCards?: GalleryCard[];
  defaultOpen?: boolean;
  onUpdateEnergyBalance?: (next: number | null) => void;
}

const STEP_MODE_OPTIONS: Array<{
  id: EnergyBoostStepMode;
  label: string;
  hint: string;
}> = [
  { id: "plus_1", label: "+1 Lvl", hint: "Next single level (+1% card score)" },
  { id: "plus_3", label: "+3 Lvls", hint: "3-level boost (+3% card score)" },
  { id: "plus_5", label: "+5 Lvls", hint: "5-level boost (+5% card score)" },
  {
    id: "next_milestone",
    label: "Milestone",
    hint: "Boost to next level milestone (Lv 3 / 5 / 10)",
  },
  {
    id: "within_budget",
    label: "Max in Reserve",
    hint: "Highest level reachable within your XP Reserve",
  },
];

function verdictBadgeClasses(verdict: EnergyBoostVerdict): string {
  switch (verdict) {
    case "high_impact":
      return "border-emerald-400/50 bg-emerald-500/20 text-emerald-200";
    case "good_value":
      return "border-sky-400/45 bg-sky-500/15 text-sky-200";
    case "marginal":
      return "border-amber-400/45 bg-amber-500/15 text-amber-200";
    case "max_level":
      return "border-violet-400/40 bg-violet-500/15 text-violet-200";
    case "save_energy":
    default:
      return "border-white/10 bg-white/5 text-slate-400";
  }
}

export function EnergyBoostAdvisorCard({
  openLineupContexts,
  generatedLineupContexts,
  savedEnergyBalance,
  detectedEnergyAmount,
  activeRarity = "limited",
  allOwnedCards = [],
  defaultOpen = false,
  onUpdateEnergyBalance,
}: EnergyBoostAdvisorCardProps) {
  const [stepMode, setStepMode] = useState<EnergyBoostStepMode>("plus_1");
  const [lineupScope, setLineupScope] = useState<"all" | "open" | "generated">("all");
  const [energyFilter, setEnergyFilter] = useState<"all" | "affordable" | "save_for">("all");
  const [showAllRows, setShowAllRows] = useState(false);

  const hasDetectedEnergy =
    typeof detectedEnergyAmount === "number" &&
    Number.isFinite(detectedEnergyAmount) &&
    detectedEnergyAmount >= 0;
  const hasSavedEnergy =
    typeof savedEnergyBalance === "number" &&
    Number.isFinite(savedEnergyBalance) &&
    savedEnergyBalance >= 0;
  const effectiveSavedEnergy = hasSavedEnergy
    ? Math.floor(savedEnergyBalance!)
    : hasDetectedEnergy
      ? Math.floor(detectedEnergyAmount!)
      : null;

  const [isManualBudget, setIsManualBudget] = useState<boolean>(
    () =>
      hasSavedEnergy &&
      (!hasDetectedEnergy || Math.floor(savedEnergyBalance!) !== Math.floor(detectedEnergyAmount!)),
  );
  const prevDetectedRef = useRef<number | null>(
    hasDetectedEnergy ? Math.floor(detectedEnergyAmount!) : null,
  );
  const prevSavedRef = useRef<number | null>(
    hasSavedEnergy ? Math.floor(savedEnergyBalance!) : null,
  );
  const [energyInput, setEnergyInput] = useState<string>(() =>
    effectiveSavedEnergy !== null ? String(effectiveSavedEnergy) : "",
  );

  useEffect(() => {
    const nextDetected = hasDetectedEnergy ? Math.floor(detectedEnergyAmount!) : null;
    const nextSaved = hasSavedEnergy ? Math.floor(savedEnergyBalance!) : null;

    if (nextDetected !== null && nextDetected !== prevDetectedRef.current) {
      prevDetectedRef.current = nextDetected;
      prevSavedRef.current = nextSaved;
      setEnergyInput(String(nextDetected));
      setIsManualBudget(false);
      return;
    }

    if (nextSaved !== null && nextSaved !== prevSavedRef.current) {
      prevSavedRef.current = nextSaved;
      prevDetectedRef.current = nextDetected;
      setEnergyInput(String(nextSaved));
      setIsManualBudget(nextDetected === null || nextSaved !== nextDetected);
      return;
    }

    if (nextSaved === null && !isManualBudget && nextDetected !== null) {
      setEnergyInput(String(nextDetected));
    }

    prevDetectedRef.current = nextDetected;
    prevSavedRef.current = nextSaved;
  }, [detectedEnergyAmount, hasDetectedEnergy, hasSavedEnergy, isManualBudget, savedEnergyBalance]);

  const parsedEnergyBudget = useMemo(() => {
    const trimmed = energyInput.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return null;
    return Math.min(250000, Math.floor(num));
  }, [energyInput]);

  const commitTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
      }
    },
    [],
  );

  const commitEnergyBudget = (raw: string, manualOverride = true) => {
    setEnergyInput(raw);
    const trimmed = raw.trim();
    const detectedFloor = hasDetectedEnergy ? Math.floor(detectedEnergyAmount!) : null;
    const numericVal = trimmed ? Number(trimmed) : null;
    const isManual =
      manualOverride &&
      trimmed !== "" &&
      (detectedFloor === null || !Number.isFinite(numericVal) || Math.floor(numericVal!) !== detectedFloor);
    setIsManualBudget(isManual);

    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
    }
    commitTimerRef.current = window.setTimeout(() => {
      commitTimerRef.current = null;
      if (!trimmed || !isManual) {
        onUpdateEnergyBalance?.(null);
        return;
      }
      if (numericVal !== null && Number.isFinite(numericVal) && numericVal >= 0) {
        onUpdateEnergyBalance?.(Math.min(250000, Math.floor(numericVal)));
      }
    }, 250);
  };

  const snapToLiveXp = () => {
    if (!hasDetectedEnergy) return;
    setIsManualBudget(false);
    setEnergyInput(String(Math.floor(detectedEnergyAmount!)));
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    onUpdateEnergyBalance?.(null);
  };

  const activeContexts = useMemo(() => {
    if (lineupScope === "open" && openLineupContexts.length > 0) {
      return openLineupContexts;
    }
    if (lineupScope === "generated" && generatedLineupContexts.length > 0) {
      return generatedLineupContexts;
    }
    return [...openLineupContexts, ...generatedLineupContexts];
  }, [generatedLineupContexts, lineupScope, openLineupContexts]);

  const analysis = useMemo(
    () =>
      evaluateLineupEnergyBoosts(activeContexts, {
        stepMode,
        availableEnergy: parsedEnergyBudget,
      }),
    [activeContexts, parsedEnergyBudget, stepMode],
  );

  const filteredRecommendations = useMemo(() => {
    if (parsedEnergyBudget === null || energyFilter === "all") {
      return analysis.recommendations;
    }
    if (energyFilter === "affordable") {
      return analysis.recommendations.filter((r) => r.affordable);
    }
    return analysis.recommendations.filter((r) => !r.affordable);
  }, [analysis.recommendations, energyFilter, parsedEnergyBudget]);

  const affordableCount = useMemo(
    () => analysis.recommendations.filter((r) => r.affordable).length,
    [analysis.recommendations],
  );
  const saveForCount = analysis.recommendations.length - affordableCount;

  const visibleRows = showAllRows
    ? filteredRecommendations
    : filteredRecommendations.slice(0, 6);

  const renderRecommendationRow = (rec: EnergyBoostRecommendation) => {
    const powerBeforePct = Math.round((rec.currentPowerMultiplier - 1) * 1000) / 10;
    const powerAfterPct = Math.round((rec.targetPowerMultiplier - 1) * 1000) / 10;
    const cutoffText =
      rec.distanceToNearestCutoffPts >= 0
        ? `+${rec.distanceToNearestCutoffPts.toFixed(1)} pts above ${rec.nearestCutoffLabel}`
        : `${rec.distanceToNearestCutoffPts.toFixed(1)} pts to ${rec.nearestCutoffLabel}`;

    return (
      <div
        key={`${rec.lineupId}:${rec.cardSlug}`}
        className="rounded-xl border border-white/8 bg-card p-2.5 text-[11px]"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded border border-white/10 bg-white/5 px-1 py-0.2 text-[11px] font-bold text-slate-200">
                {rec.slotLabel}
              </span>
              <span className="truncate font-semibold text-slate-100">
                {rec.playerName}
              </span>
              <span className="rounded border border-amber-400/35 bg-amber-400/10 px-1 py-0.2 text-[11px] font-semibold text-amber-200">
                {rec.starCost}★
              </span>
              <span className="rounded border border-sky-400/35 bg-sky-500/10 px-1.5 py-0.2 text-[11px] font-bold text-sky-200">
                {rec.levelsGained > 0
                  ? `Lv ${rec.currentGrade} -> Lv ${rec.targetGrade} (+${rec.levelsGained})`
                  : `Lv ${rec.currentGrade}`}
              </span>
              <span className="rounded border border-white/10 bg-inset px-1.5 py-0.2 text-[11px] text-slate-300">
                {rec.lineupSource === "open" ? `Open: ${rec.lineupName}` : rec.lineupName}
              </span>
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums text-slate-300">
              <span>
                XP Cost:{" "}
                <strong
                  className={
                    rec.onCooldown
                      ? "text-amber-300"
                      : rec.affordable
                        ? "text-amber-300"
                        : "text-rose-300"
                  }
                  title={
                    rec.xpSource === "live_api"
                      ? "Exact remaining XP from Sorare GraphQL (xpNeededForNextGrade - xp)"
                      : "Estimated progressive XP curve beyond the immediate next level"
                  }
                >
                  {rec.xpSource === "live_api"
                    ? `${rec.energyCost.toLocaleString()} XP`
                    : `~${rec.energyCost.toLocaleString()} XP est.`}
                </strong>
                {rec.onCooldown && (
                  <span className="ml-1 text-[11px] text-amber-300">
                    (Boost cooldown: {rec.cooldownLabel ?? "active"})
                  </span>
                )}
                {!rec.onCooldown && !rec.affordable && parsedEnergyBudget !== null && (
                  <span className="ml-1 text-[11px] text-rose-300">
                    (need +{Math.max(1, rec.energyCost - parsedEnergyBudget)} XP
                    {rec.maxAffordableLevels > 0 ? `, can afford +${rec.maxAffordableLevels} lvl` : ""})
                  </span>
                )}
              </span>
              <span>
                Score:{" "}
                <strong className="text-emerald-300">
                  +{rec.deltaPts.toFixed(2)} pts
                </strong>{" "}
                <span className="text-slate-400">
                  ({rec.ptsPer100Energy.toFixed(2)} pts/100XP)
                </span>
              </span>
              <span className="text-slate-400">
                Power +{powerBeforePct}% -&gt; +{powerAfterPct}%
              </span>
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
              <span className="rounded border border-emerald-400/30 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-200">
                Reward: <strong>+{rec.deltaRewardPct.toFixed(2)}%</strong>{" "}
                <span className="text-emerald-300/80">
                  ({rec.rewardProbBefore.toFixed(1)}% -&gt; {rec.rewardProbAfter.toFixed(1)}%)
                </span>
              </span>
              <span className="rounded border border-sky-400/30 bg-sky-500/10 px-1.5 py-0.5 text-sky-200">
                Cash: <strong>+{rec.deltaCashPct.toFixed(2)}%</strong>
              </span>
              <span className="rounded border border-violet-400/30 bg-violet-500/10 px-1.5 py-0.5 text-violet-200">
                Podium: <strong>+{rec.deltaPodiumPct.toFixed(2)}%</strong>
              </span>
              {(rec.deltaCashEvUsd > 0 || rec.deltaEssenceEv > 0) && (
                <span className="rounded border border-amber-400/35 bg-amber-400/10 px-1.5 py-0.5 font-semibold text-amber-200">
                  Value:{" "}
                  {rec.deltaCashEvUsd > 0 && `+$${rec.deltaCashEvUsd.toFixed(2)} `}
                  {rec.deltaEssenceEv > 0 && `+${rec.deltaEssenceEv.toFixed(1)} Ess`}
                  {rec.essenceEvPer100Energy > 0 && (
                    <span className="ml-1 font-normal text-amber-300/85">
                      ({rec.essenceEvPer100Energy.toFixed(1)} Ess/100XP)
                    </span>
                  )}
                </span>
              )}
              <span className="rounded border border-white/10 bg-inset px-1.5 py-0.5 text-slate-400">
                {cutoffText}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1">
            <span
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold ${verdictBadgeClasses(
                rec.verdict,
              )}`}
            >
              <Zap className="h-2.5 w-2.5" />
              {rec.badgeLabel}
            </span>
            <button
              type="button"
              onClick={() =>
                void openInActiveTab(`${SORARE_NBA_CARD_URL}/${rec.cardSlug}`)
              }
              className="inline-flex cursor-pointer items-center gap-0.5 rounded-lg border border-white/10 bg-inset px-2 py-0.5 text-[11px] font-semibold text-sky-300 hover:border-sky-400/40"
              title="Open this card on Sorare to level it up"
            >
              Card
              <ExternalLink className="h-2.5 w-2.5" />
            </button>
          </div>
        </div>

        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
          {rec.reason}
        </p>
      </div>
    );
  };

  const hasLiveXp = analysis.recommendations.some((r) => r.xpSource === "live_api");
  const bulkBoostUrl = `https://sorare.com/nba/my-cards/cards/${activeRarity}?selectionMode=boost`;
  const activeCooldownCards = useMemo(() => {
    const now = Date.now();
    return allOwnedCards
      .filter((c) => isValidBoostCooldownExpiry(c.boostCooldownUntilMs, now))
      .map((c) => ({
        slug: c.slug,
        playerName: c.playerName,
        label: formatBoostCooldownRemaining(c.boostCooldownUntilMs, now) ?? "Cooldown",
      }))
      .slice(0, 8);
  }, [allOwnedCards]);

  return (
    <details
      id="sec-energy"
      open={defaultOpen || undefined}
      className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-card"
    >
      <summary className="flex w-full cursor-pointer items-center justify-between px-3 py-2.5 text-left text-xs hover:bg-white/[0.03]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-200">
          <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-amber-400" />
          <Zap className="h-3.5 w-3.5 text-amber-400" />
          XP Boost Advisor
          <span
            className={`shrink-0 whitespace-nowrap rounded border px-1 py-px text-[11px] font-medium ${
              hasLiveXp
                ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-300"
                : "border-amber-400/30 bg-amber-500/10 text-amber-300"
            }`}
            title={
              hasLiveXp
                ? "Next-level XP comes live from Sorare GraphQL (multi-level totals use Sorare's progressive XP curve)"
                : "Level-up XP cost curve is an estimate; verify exact cost on Sorare"
            }
          >
            {hasLiveXp ? "live XP" : "estimated XP"}
          </span>
        </span>
        <span className="shrink-0 text-[11px] font-semibold text-emerald-300">
          {analysis.highImpactCount > 0
            ? `${analysis.highImpactCount} High Impact • ${analysis.actionableCount} Boosts`
            : `${analysis.actionableCount} Boost${analysis.actionableCount === 1 ? "" : "s"}`}
        </span>
      </summary>

      <div className="space-y-2.5 border-t border-white/8 bg-inset p-3 text-[11px]">
        <div className="rounded-lg border border-amber-400/20 bg-amber-500/[0.06] px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-300">
          <strong className="text-amber-200">How XP Reserve works:</strong> Spend reserve XP on any Pro card to push its level (+1% score/level up to Lv 10). Boosting triggers a card cooldown (1d Lv1, 1w Lv2-3, 2-4w Lv4+). Selling a card halves its XP.
        </div>
        {activeCooldownCards.length > 0 && (
          <div className="rounded-lg border border-sky-400/20 bg-card px-2.5 py-1.5 text-[11px]">
            <div className="mb-1 font-semibold text-sky-200">
              Active XP Boost Cooldowns ({activeCooldownCards.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {activeCooldownCards.map((c) => (
                <span
                  key={c.slug}
                  className="rounded border border-white/10 bg-inset px-1.5 py-0.5 text-[11px] text-slate-300"
                >
                  {c.playerName}:{" "}
                  <strong className="text-amber-300">
                    {c.label}
                  </strong>
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            {STEP_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                title={opt.hint}
                onClick={() => setStepMode(opt.id)}
                aria-pressed={stepMode === opt.id}
                className={`cursor-pointer rounded-lg border px-2 py-1 font-semibold transition ${
                  stepMode === opt.id
                    ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                    : "border-white/8 bg-card text-slate-300 hover:border-white/25"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {openLineupContexts.length > 0 && generatedLineupContexts.length > 0 && (
              <div className="flex items-center gap-1 rounded-lg border border-white/8 bg-card p-0.5 text-[11px]">
                {(
                  [
                    { id: "all", label: "All Lineups" },
                    { id: "open", label: `Open (${openLineupContexts.length})` },
                    { id: "generated", label: `Auto-Built (${generatedLineupContexts.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLineupScope(tab.id)}
                    aria-pressed={lineupScope === tab.id}
                    className={`cursor-pointer rounded-md px-2 py-0.5 font-semibold transition ${
                      lineupScope === tab.id
                        ? "bg-sky-500/20 text-sky-100"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => void openInActiveTab(bulkBoostUrl)}
              className="jam-btn-secondary inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold"
              title="Open Sorare's multi-card Boost selection mode for this rarity"
            >
              Boost Mode
              <ExternalLink className="h-2.5 w-2.5" />
            </button>
          </div>
        </div>

        {/* XP Reserve Budget Input & Quick Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-card px-2.5 py-2 text-[11px]">
          <div className="flex items-center gap-1.5">
            <Zap className="h-3.5 w-3.5 text-amber-400" />
            <label
              htmlFor="jamassist-energy-budget-input"
              className="font-semibold text-slate-200"
            >
              Available XP Reserve:
            </label>
            <input
              id="jamassist-energy-budget-input"
              type="number"
              min={0}
              max={250000}
              step={50}
              value={energyInput}
              onChange={(e) => commitEnergyBudget(e.target.value)}
              placeholder="XP (e.g. 500)"
              aria-label="Available XP Reserve"
              className="w-24 rounded-lg border border-white/10 bg-inset px-2 py-1 text-right text-[11px] font-semibold tabular-nums text-amber-300 placeholder-slate-400 focus:border-sky-400"
            />
            {isManualBudget && hasDetectedEnergy && (
              <button
                type="button"
                onClick={snapToLiveXp}
                className="jam-btn-secondary cursor-pointer rounded px-1.5 py-0.5 text-[11px] font-semibold"
                title="Reset to live Sorare XP Reserve"
              >
                Live ({Math.floor(detectedEnergyAmount!)})
              </button>
            )}
            {energyInput.trim() !== "" && (
              <button
                type="button"
                onClick={() => commitEnergyBudget("", true)}
                className="cursor-pointer rounded border border-white/10 px-1.5 py-0.5 text-[11px] text-slate-400 hover:text-slate-200"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {[250, 500, 1000, 2500].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => commitEnergyBudget(String(preset))}
                aria-pressed={parsedEnergyBudget === preset}
                className={`cursor-pointer rounded-md border px-1.5 py-0.5 font-semibold tabular-nums transition ${
                  parsedEnergyBudget === preset
                    ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                    : "border-white/8 bg-inset text-slate-300 hover:border-white/25"
                }`}
              >
                {preset} XP
              </button>
            ))}
            {typeof detectedEnergyAmount === "number" && detectedEnergyAmount >= 0 && (
              <span
                className="rounded-md border border-emerald-400/35 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-200"
                title="Live XP Reserve detected from your open Sorare tab"
              >
                Synced: {Math.floor(detectedEnergyAmount)} XP
              </span>
            )}
            {hasDetectedEnergy &&
              parsedEnergyBudget !== Math.floor(detectedEnergyAmount!) && (
                <button
                  type="button"
                  onClick={snapToLiveXp}
                  className="jam-btn-secondary cursor-pointer rounded-md px-1.5 py-0.5 font-semibold"
                >
                  Use Synced ({Math.floor(detectedEnergyAmount!)} XP)
                </button>
              )}
          </div>
        </div>

        {/* Optimal Greedy Budget Allocation Plan */}
        {analysis.budgetPlan && analysis.budgetPlan.allocations.length > 0 && (
          <div className="space-y-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/[0.07] p-2.5 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1 font-bold text-emerald-200">
                <Sparkles className="h-3 w-3 text-emerald-400" />
                Optimal {analysis.budgetPlan.availableEnergy} XP Allocation Plan (Spends{" "}
                {analysis.budgetPlan.energySpent} XP, {analysis.budgetPlan.energyRemaining} XP left)
              </span>
              <span className="font-semibold tabular-nums text-amber-200">
                +{analysis.budgetPlan.totalDeltaPts.toFixed(2)} pts • +
                {analysis.budgetPlan.totalDeltaRewardPct.toFixed(2)}% Reward
                {analysis.budgetPlan.totalDeltaCashEvUsd > 0 &&
                  ` • +$${analysis.budgetPlan.totalDeltaCashEvUsd.toFixed(2)} EV`}
                {analysis.budgetPlan.totalDeltaEssenceEv > 0 &&
                  ` • +${analysis.budgetPlan.totalDeltaEssenceEv.toFixed(1)} Ess EV`}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {analysis.budgetPlan.allocations.map((alloc) => (
                <div
                  key={alloc.cardSlug}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-card px-2 py-1 text-[11px]"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-100">
                      {alloc.playerName}
                    </span>{" "}
                    <span className="text-sky-300">
                      Lv {alloc.fromGrade} -&gt; Lv {alloc.toGrade}
                    </span>
                  </div>
                  <span className="shrink-0 tabular-nums text-slate-300">
                    <strong className="text-amber-300">{alloc.energyCost} XP</strong> •{" "}
                    <span className="text-emerald-300">
                      +{alloc.deltaPts.toFixed(2)} pts
                    </span>{" "}
                    (+{alloc.deltaRewardPct.toFixed(2)}% Rew)
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Ranked Starter Recommendations */}
        {analysis.recommendations.length === 0 ? (
          <div className="rounded-xl border border-white/6 bg-card p-3 text-center text-[11px] text-slate-400">
            Build a Pro lineup or sync your Open Lineups to evaluate card level-up XP ROI and cutoff impact.
          </div>
        ) : (
          <div className="space-y-1.5">
            {parsedEnergyBudget !== null && (
              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setEnergyFilter("all")}
                  aria-pressed={energyFilter === "all"}
                  className={`cursor-pointer rounded-md border px-2 py-0.5 font-semibold transition ${
                    energyFilter === "all"
                      ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                      : "border-white/8 bg-card text-slate-400 hover:text-slate-200"
                  }`}
                >
                  All ({analysis.recommendations.length})
                </button>
                <button
                  type="button"
                  onClick={() => setEnergyFilter("affordable")}
                  aria-pressed={energyFilter === "affordable"}
                  className={`cursor-pointer rounded-md border px-2 py-0.5 font-semibold transition ${
                    energyFilter === "affordable"
                      ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                      : "border-white/8 bg-card text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Fits My XP ({affordableCount})
                </button>
                <button
                  type="button"
                  onClick={() => setEnergyFilter("save_for")}
                  aria-pressed={energyFilter === "save_for"}
                  className={`cursor-pointer rounded-md border px-2 py-0.5 font-semibold transition ${
                    energyFilter === "save_for"
                      ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                      : "border-white/8 bg-card text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Save For ({saveForCount})
                </button>
              </div>
            )}
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1 font-semibold text-slate-300">
                <TrendingUp className="h-3 w-3 text-amber-400" />
                Ranked by Cutoff Impact &amp; EV per 100 XP ({filteredRecommendations.length} starters)
              </span>
              {filteredRecommendations.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllRows((prev) => !prev)}
                  className="cursor-pointer font-semibold text-sky-300 hover:underline"
                >
                  {showAllRows
                    ? "Show Top 6"
                    : `Show All (${filteredRecommendations.length})`}
                </button>
              )}
            </div>
            {visibleRows.length === 0 ? (
              <div className="rounded-xl border border-white/6 bg-card p-2.5 text-center text-[11px] text-slate-400">
                {energyFilter === "affordable"
                  ? `No queued upgrades fit within ${parsedEnergyBudget} XP yet. Switch to Save For or +1 Lvl.`
                  : "All starter upgrades already fit within your current XP Reserve."}
              </div>
            ) : (
              visibleRows.map(renderRecommendationRow)
            )}
          </div>
        )}
      </div>
    </details>
  );
}
