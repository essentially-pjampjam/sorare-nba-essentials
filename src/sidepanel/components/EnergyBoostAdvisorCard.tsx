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
  type EnergyBoostLineupContext,
  type EnergyBoostRecommendation,
  type EnergyBoostStepMode,
  type EnergyBoostVerdict,
} from "../../calculators/energyBoostMath";
import { SORARE_NBA_CARD_URL } from "../../shared/constants";
import { openInActiveTab } from "../api";

interface EnergyBoostAdvisorCardProps {
  openLineupContexts: EnergyBoostLineupContext[];
  generatedLineupContexts: EnergyBoostLineupContext[];
  savedEnergyBalance?: number | null;
  detectedEnergyAmount?: number | null;
  onUpdateEnergyBalance?: (next: number | null) => void;
}

const STEP_MODE_OPTIONS: Array<{
  id: EnergyBoostStepMode;
  label: string;
  hint: string;
}> = [
  { id: "plus_1", label: "+1 Lvl", hint: "Next single level (+0.5% card score)" },
  { id: "plus_3", label: "+3 Lvls", hint: "3-level boost (+1.5% card score)" },
  { id: "plus_5", label: "+5 Lvls", hint: "5-level boost (+2.5% card score)" },
  {
    id: "next_milestone",
    label: "Milestone",
    hint: "Boost to next 5-level milestone (Lv 5 / 10 / 15 / 20)",
  },
  {
    id: "within_budget",
    label: "Max in Budget",
    hint: "Highest level reachable within your Energy pool",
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
  onUpdateEnergyBalance,
}: EnergyBoostAdvisorCardProps) {
  const [stepMode, setStepMode] = useState<EnergyBoostStepMode>("plus_1");
  const [lineupScope, setLineupScope] = useState<"all" | "open" | "generated">("all");
  const [energyFilter, setEnergyFilter] = useState<"all" | "affordable" | "save_for">("all");
  const [showAllRows, setShowAllRows] = useState(false);

  const effectiveSavedEnergy =
    typeof savedEnergyBalance === "number" && Number.isFinite(savedEnergyBalance) && savedEnergyBalance >= 0
      ? Math.floor(savedEnergyBalance)
      : typeof detectedEnergyAmount === "number" &&
          Number.isFinite(detectedEnergyAmount) &&
          detectedEnergyAmount >= 0
        ? Math.floor(detectedEnergyAmount)
        : null;

  const [energyInput, setEnergyInput] = useState<string>(() =>
    effectiveSavedEnergy !== null ? String(effectiveSavedEnergy) : "",
  );

  useEffect(() => {
    if (
      typeof savedEnergyBalance === "number" &&
      Number.isFinite(savedEnergyBalance) &&
      savedEnergyBalance >= 0
    ) {
      setEnergyInput(String(Math.floor(savedEnergyBalance)));
    } else if (savedEnergyBalance === null && energyInput === "" && detectedEnergyAmount) {
      setEnergyInput(String(Math.floor(detectedEnergyAmount)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedEnergyBalance, detectedEnergyAmount]);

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

  const commitEnergyBudget = (raw: string) => {
    setEnergyInput(raw);
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
    }
    const trimmed = raw.trim();
    commitTimerRef.current = window.setTimeout(() => {
      commitTimerRef.current = null;
      if (!trimmed) {
        onUpdateEnergyBalance?.(null);
        return;
      }
      const num = Number(trimmed);
      if (Number.isFinite(num) && num >= 0) {
        onUpdateEnergyBalance?.(Math.min(250000, Math.floor(num)));
      }
    }, 250);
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
        className="rounded-xl border border-white/8 bg-[#111726] p-2.5 text-[10.5px]"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded border border-white/10 bg-white/5 px-1 py-0.2 text-[9px] font-bold text-slate-200">
                {rec.slotLabel}
              </span>
              <span className="truncate font-semibold text-slate-100">
                {rec.playerName}
              </span>
              <span className="rounded border border-amber-400/35 bg-amber-400/10 px-1 py-0.2 text-[9px] font-semibold text-amber-200">
                {rec.starCost}★
              </span>
              <span className="rounded border border-sky-400/35 bg-sky-500/10 px-1.5 py-0.2 text-[9px] font-bold text-sky-200">
                {rec.levelsGained > 0
                  ? `Lv ${rec.currentGrade} -> Lv ${rec.targetGrade} (+${rec.levelsGained})`
                  : `Lv ${rec.currentGrade}`}
              </span>
              <span className="rounded border border-white/10 bg-[#0b101b] px-1.5 py-0.2 text-[9px] text-slate-300">
                {rec.lineupSource === "open" ? `Open: ${rec.lineupName}` : rec.lineupName}
              </span>
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] tabular-nums text-slate-300">
              <span>
                Energy:{" "}
                <strong
                  className={
                    rec.affordable ? "text-amber-300" : "text-rose-300"
                  }
                  title="Estimated level-up cost curve; verify exact cost in Sorare before spending"
                >
                  ~{rec.energyCost} E est.
                </strong>
                {!rec.affordable && parsedEnergyBudget !== null && (
                  <span className="ml-1 text-[9px] text-rose-300">
                    (need +{Math.max(1, rec.energyCost - parsedEnergyBudget)} E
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
                  ({rec.ptsPer100Energy.toFixed(2)} pts/100E)
                </span>
              </span>
              <span className="text-slate-400">
                Power +{powerBeforePct}% -&gt; +{powerAfterPct}%
              </span>
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[9.5px] tabular-nums">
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
                      ({rec.essenceEvPer100Energy.toFixed(1)} Ess/100E)
                    </span>
                  )}
                </span>
              )}
              <span className="rounded border border-white/10 bg-[#0b101b] px-1.5 py-0.5 text-slate-400">
                {cutoffText}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1">
            <span
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[9.5px] font-bold ${verdictBadgeClasses(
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
              className="inline-flex cursor-pointer items-center gap-0.5 rounded-lg border border-white/10 bg-[#0b101b] px-2 py-0.5 text-[9.5px] font-semibold text-sky-300 hover:border-sky-400/40"
              title="Open this card on Sorare to level it up"
            >
              Card
              <ExternalLink className="h-2.5 w-2.5" />
            </button>
          </div>
        </div>

        <p className="mt-1 text-[9.5px] leading-relaxed text-slate-400">
          {rec.reason}
        </p>
      </div>
    );
  };

  return (
    <details
      id="sec-energy"
      className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-[#111726]"
    >
      <summary className="flex w-full cursor-pointer items-center justify-between px-3 py-2.5 text-left text-xs hover:bg-white/[0.03]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-200">
          <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-amber-400" />
          <Zap className="h-3.5 w-3.5 text-amber-400" />
          Energy &amp; Level-Up Boost Advisor (ROI &amp; Cutoff Impact)
          <span
            className="rounded border border-amber-400/30 bg-amber-500/10 px-1 py-px text-[8.5px] font-medium text-amber-300"
            title="Level-up Energy cost curve is an estimate; verify exact cost on Sorare"
          >
            est. curve
          </span>
        </span>
        <span className="text-[10px] font-semibold text-emerald-300">
          {analysis.highImpactCount > 0
            ? `${analysis.highImpactCount} High Impact • ${analysis.actionableCount} Boosts`
            : `${analysis.actionableCount} Boosts`}
        </span>
      </summary>

      <div className="space-y-2.5 border-t border-white/8 bg-[#0b101b] p-3 text-[11px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 text-[10px]">
            {STEP_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                title={opt.hint}
                onClick={() => setStepMode(opt.id)}
                className={`cursor-pointer rounded-lg border px-2 py-1 font-semibold transition ${
                  stepMode === opt.id
                    ? "border-amber-400/50 bg-amber-400/20 text-amber-200"
                    : "border-white/8 bg-[#111726] text-slate-300 hover:border-white/25"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {openLineupContexts.length > 0 && generatedLineupContexts.length > 0 && (
            <div className="flex items-center gap-1 rounded-lg border border-white/8 bg-[#111726] p-0.5 text-[9.5px]">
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
                  className={`cursor-pointer rounded-md px-2 py-0.5 font-semibold transition ${
                    lineupScope === tab.id
                      ? "bg-sky-500/20 text-sky-200"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Energy Pool Budget Input & Quick Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#111726] px-2.5 py-2 text-[10px]">
          <div className="flex items-center gap-1.5">
            <Zap className="h-3.5 w-3.5 text-amber-400" />
            <label
              htmlFor="jamassist-energy-budget-input"
              className="font-semibold text-slate-200"
            >
              Available Energy:
            </label>
            <input
              id="jamassist-energy-budget-input"
              type="number"
              min={0}
              max={250000}
              step={25}
              value={energyInput}
              onChange={(e) => commitEnergyBudget(e.target.value)}
              placeholder="Pool (e.g. 500)"
              aria-label="Available Energy budget"
              className="w-24 rounded-lg border border-white/10 bg-[#0b101b] px-2 py-1 text-right text-[10.5px] font-semibold tabular-nums text-amber-300 placeholder-slate-500 focus:border-amber-400/50 focus:outline-none"
            />
            {energyInput.trim() !== "" && (
              <button
                type="button"
                onClick={() => commitEnergyBudget("")}
                className="cursor-pointer rounded border border-white/10 px-1.5 py-0.5 text-[9px] text-slate-400 hover:text-slate-200"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {[150, 300, 500, 1000].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => commitEnergyBudget(String(preset))}
                className={`cursor-pointer rounded-md border px-1.5 py-0.5 font-semibold tabular-nums transition ${
                  parsedEnergyBudget === preset
                    ? "border-amber-400/50 bg-amber-400/20 text-amber-200"
                    : "border-white/8 bg-[#0b101b] text-slate-300 hover:border-white/25"
                }`}
              >
                {preset} E
              </button>
            ))}
            {typeof detectedEnergyAmount === "number" && detectedEnergyAmount >= 0 && (
              <span
                className="rounded-md border border-emerald-400/35 bg-emerald-500/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-200"
                title="Live Energy detected from your open Sorare tab"
              >
                Synced: {Math.floor(detectedEnergyAmount)} E
              </span>
            )}
            {typeof detectedEnergyAmount === "number" &&
              detectedEnergyAmount > 0 &&
              parsedEnergyBudget !== Math.floor(detectedEnergyAmount) && (
                <button
                  type="button"
                  onClick={() =>
                    commitEnergyBudget(String(Math.floor(detectedEnergyAmount)))
                  }
                  className="cursor-pointer rounded-md border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-200"
                >
                  Use Synced ({Math.floor(detectedEnergyAmount)} E)
                </button>
              )}
          </div>
        </div>

        {/* Optimal Greedy Budget Allocation Plan */}
        {analysis.budgetPlan && analysis.budgetPlan.allocations.length > 0 && (
          <div className="space-y-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/[0.07] p-2.5 text-[10px]">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1 font-bold text-emerald-200">
                <Sparkles className="h-3 w-3 text-emerald-400" />
                Optimal {analysis.budgetPlan.availableEnergy} E Allocation Plan (Spends{" "}
                {analysis.budgetPlan.energySpent} E, {analysis.budgetPlan.energyRemaining} E left)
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
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#111726] px-2 py-1 text-[9.5px]"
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
                    <strong className="text-amber-300">{alloc.energyCost} E</strong> •{" "}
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
          <div className="rounded-xl border border-white/6 bg-[#111726] p-3 text-center text-[11px] text-slate-400">
            Build a Pro lineup or sync your Open Lineups to evaluate card level-up Energy ROI and cutoff impact.
          </div>
        ) : (
          <div className="space-y-1.5">
            {parsedEnergyBudget !== null && (
              <div className="flex flex-wrap items-center gap-1 text-[9.5px]">
                <button
                  type="button"
                  onClick={() => setEnergyFilter("all")}
                  className={`cursor-pointer rounded-md border px-2 py-0.5 font-semibold transition ${
                    energyFilter === "all"
                      ? "border-white/25 bg-white/10 text-slate-100"
                      : "border-white/8 bg-[#111726] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  All ({analysis.recommendations.length})
                </button>
                <button
                  type="button"
                  onClick={() => setEnergyFilter("affordable")}
                  className={`cursor-pointer rounded-md border px-2 py-0.5 font-semibold transition ${
                    energyFilter === "affordable"
                      ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                      : "border-white/8 bg-[#111726] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Fits My Energy ({affordableCount})
                </button>
                <button
                  type="button"
                  onClick={() => setEnergyFilter("save_for")}
                  className={`cursor-pointer rounded-md border px-2 py-0.5 font-semibold transition ${
                    energyFilter === "save_for"
                      ? "border-amber-400/50 bg-amber-400/20 text-amber-200"
                      : "border-white/8 bg-[#111726] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Save For ({saveForCount})
                </button>
              </div>
            )}
            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span className="inline-flex items-center gap-1 font-semibold text-slate-300">
                <TrendingUp className="h-3 w-3 text-amber-400" />
                Ranked by Cutoff Impact &amp; EV per 100 Energy ({filteredRecommendations.length} starters)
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
              <div className="rounded-xl border border-white/6 bg-[#111726] p-2.5 text-center text-[10.5px] text-slate-400">
                {energyFilter === "affordable"
                  ? `No queued upgrades fit within ${parsedEnergyBudget} E yet. Switch to Save For or +1 Lvl.`
                  : "All starter upgrades already fit within your current Energy budget."}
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
