import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  DollarSign,
  ExternalLink,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Sparkles,
  TrendingUp,
  Trophy,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_CRAFT_CLUES,
  evaluateCraftDrawDecisions,
  evaluateCraftPool,
  evaluateShuffleDecision,
  recommendBestCraftClue,
} from "../../calculators/craftAdvisorMath";
import {
  evaluateLiveCraftBoard,
  formatCraftEventCountdown,
  getCraftEventsForRarity,
  getOtherRarityCraftHighlights,
} from "../../calculators/liveCraftMath";
import { normalizePlayerName } from "../../calculators/lineupOptimizerMath";
import {
  LIVE_CRAFT_CLUE_CONFIGS,
  LIVE_CRAFT_DRAW_CONFIGS,
  NBA_DIVISIONS,
  NBA_DIVISION_LABELS,
  NBA_GAMEPLAY_TIER_META,
  NBA_POSITION_LABELS,
  QUALITY_TIERS,
  QUALITY_TIER_META,
  RARITY_META,
} from "../../shared/constants";
import {
  buildCraftPoolUrl,
  buildCraftUrl,
  buildEssenceHistoryUrl,
} from "../../shared/routes";
import type {
  CardQualityTier,
  CraftClueFilter,
  CraftDrawType,
  CraftPoolResult,
  Currency,
  InjuryReportEntry,
  LiveCraftDrawType,
  LiveCraftOverlayPayload,
  NbaDivision,
  NbaPosition,
  Rarity,
} from "../../shared/types";
import { openInActiveTab } from "../api";
import { formatMoney } from "../utils/format";

type CraftSortField = "tier" | "pullChance" | "floor" | "l10" | "supply" | "name";

const DRAW_TYPE_OPTIONS: Array<{ id: LiveCraftDrawType; label: string; hint: string }> = [
  {
    id: "standard",
    label: "Standard (80%)",
    hint: LIVE_CRAFT_DRAW_CONFIGS.standard.hint,
  },
  {
    id: "full_roster",
    label: "Full Roster (10%)",
    hint: LIVE_CRAFT_DRAW_CONFIGS.full_roster.hint,
  },
  {
    id: "full_key",
    label: "Full Key (5%)",
    hint: LIVE_CRAFT_DRAW_CONFIGS.full_key.hint,
  },
  {
    id: "special_star",
    label: "Special Star (5%)",
    hint: LIVE_CRAFT_DRAW_CONFIGS.special_star.hint,
  },
];

interface CraftTabProps {
  craftPool: CraftPoolResult | null;
  rarity: Rarity;
  currency: Currency;
  isLoading: boolean;
  isPricing: boolean;
  collectionNeedSlugs: Set<string>;
  injuriesByName?: Record<string, InjuryReportEntry>;
  essenceBalance?: number;
  craftThreshold?: number;
  cluesCount?: number | null;
  liveCraft?: LiveCraftOverlayPayload | null;
  isLiveCraftSyncing?: boolean;
  onSyncLiveCraft?: () => void;
  onLoadPool: (forceRefresh?: boolean) => void;
  onPriceTopCandidates: (playerSlugs: string[]) => void;
}

const POSITIONS: NbaPosition[] = [
  "basketball_guard",
  "basketball_forward",
  "basketball_center",
];

function formatDeltaPct(delta: number): string {
  const sign = delta > 0 ? "+" : "";
  return `${sign}${delta.toFixed(1)}%`;
}

export function CraftTab({
  craftPool,
  rarity,
  currency,
  isLoading,
  isPricing,
  collectionNeedSlugs,
  injuriesByName = {},
  essenceBalance,
  craftThreshold = 1000,
  cluesCount = null,
  liveCraft = null,
  isLiveCraftSyncing = false,
  onSyncLiveCraft,
  onLoadPool,
  onPriceTopCandidates,
}: CraftTabProps) {
  const [clues, setClues] = useState<CraftClueFilter>(DEFAULT_CRAFT_CLUES);
  const [sortField, setSortField] = useState<CraftSortField>("tier");
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [keep5CostDraft, setKeep5CostDraft] = useState<string>("1000");
  const [pulledFloorDraft, setPulledFloorDraft] = useState<string>("2.50");
  const [missedFloorsDraft, setMissedFloorsDraft] = useState<string>("12, 8, 5, 3, 2, 1.5, 1, 1, 1");
  const [shuffleCostDraft, setShuffleCostDraft] = useState<string>("0");
  const [focusedLiveSlot, setFocusedLiveSlot] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const rarityMeta = RARITY_META[rarity];
  const activeDrawType: CraftDrawType = clues.drawType ?? "standard";
  const liveDrawFallback: LiveCraftDrawType =
    activeDrawType === "full_roster" ||
    activeDrawType === "full_key" ||
    activeDrawType === "special_star"
      ? activeDrawType
      : "standard";

  const liveSnapshot = liveCraft?.snapshot ?? null;
  const syncedChest = liveSnapshot?.chestsByRarity?.[rarity] ?? null;
  const liveSyncedEssence =
    syncedChest?.balance ??
    (liveSnapshot && liveSnapshot.rarity === rarity ? liveSnapshot.essenceBalance : null);
  const effectiveEssenceBalance =
    liveSyncedEssence !== null
      ? liveSyncedEssence
      : typeof essenceBalance === "number"
        ? essenceBalance
        : null;
  const craftsAvailable =
    typeof effectiveEssenceBalance === "number" && craftThreshold > 0
      ? Math.floor(effectiveEssenceBalance / craftThreshold)
      : null;

  const { matchingEvents } = useMemo(
    () => getCraftEventsForRarity(liveSnapshot, rarity, nowMs),
    [liveSnapshot, nowMs, rarity],
  );
  const otherRarityHighlights = useMemo(
    () => getOtherRarityCraftHighlights(liveSnapshot, rarity, nowMs),
    [liveSnapshot, nowMs, rarity],
  );
  const hasLiveEventTimer =
    matchingEvents.some((ev) => Boolean(ev.endDate || ev.startDate)) ||
    otherRarityHighlights.some((h) => Boolean(h.countdownLabel));

  useEffect(() => {
    if (!hasLiveEventTimer) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [hasLiveEventTimer]);

  const primaryEventName = matchingEvents[0]
    ? matchingEvents[0].name || matchingEvents[0].title || matchingEvents[0].slug
    : null;
  const reshuffleDisplayName = primaryEventName
    ? /shuffle/i.test(primaryEventName)
      ? primaryEventName
      : `${primaryEventName} Reshuffle`
    : "Reshuffle";

  const liveAnalysis = useMemo(() => {
    const matchesRarity =
      liveCraft?.analysis && liveCraft.analysis.rarity === rarity;
    if (
      matchesRarity &&
      liveCraft.analysis &&
      liveCraft.snapshot?.activePull &&
      liveCraft.snapshot.activePull.rarity === rarity
    ) {
      return liveCraft.analysis;
    }
    if (!craftPool) return matchesRarity ? liveCraft?.analysis ?? null : null;
    return evaluateLiveCraftBoard(craftPool.players, liveSnapshot, {
      rarity,
      collectionNeedSlugs,
      craftCostEssence: craftThreshold,
      fallbackDrawType: liveDrawFallback,
      nowMs,
    });
  }, [
    collectionNeedSlugs,
    craftPool,
    craftThreshold,
    liveCraft,
    liveDrawFallback,
    liveSnapshot,
    nowMs,
    rarity,
  ]);

  const syncedClueBalances = useMemo(
    () => (liveSnapshot?.clueBalances ?? []).filter((b) => b.rarity === rarity),
    [liveSnapshot, rarity],
  );

  const syncedExtraClues = useMemo(
    () => (liveSnapshot?.extraClues ?? []).filter((ec) => ec.rarity === rarity),
    [liveSnapshot, rarity],
  );

  const teamsInPool = useMemo(() => {
    if (!craftPool) return [];
    const map = new Map<string, string>();
    for (const p of craftPool.players) {
      if (p.teamSlug && p.teamName) {
        map.set(p.teamSlug, p.teamName);
      }
    }
    return Array.from(map.entries())
      .map(([slug, name]) => ({ slug, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [craftPool]);

  const evaluation = useMemo(() => {
    if (!craftPool) return null;
    return evaluateCraftPool(craftPool.players, clues, collectionNeedSlugs);
  }, [clues, collectionNeedSlugs, craftPool]);

  const clueEvoi = useMemo(() => {
    if (!craftPool) return null;
    return recommendBestCraftClue(craftPool.players, clues, collectionNeedSlugs);
  }, [clues, collectionNeedSlugs, craftPool]);

  const drawDecisions = useMemo(() => {
    if (!evaluation) return null;
    const keep5Cost = Math.max(0, Math.round(Number(keep5CostDraft) || 0));
    const liveRefundShards =
      liveSnapshot?.activePull &&
      liveSnapshot.activePull.rarity === rarity &&
      typeof liveSnapshot.activePull.refundAmountInShards === "number" &&
      Number.isFinite(liveSnapshot.activePull.refundAmountInShards)
        ? liveSnapshot.activePull.refundAmountInShards
        : null;
    const liveRefundPct =
      liveRefundShards !== null && craftThreshold > 0
        ? Math.round((liveRefundShards / craftThreshold) * 100)
        : undefined;
    return evaluateCraftDrawDecisions(evaluation, {
      drawType: activeDrawType,
      craftCostEssence: craftThreshold,
      keep5CostEssence: keep5Cost,
      refundPct: liveRefundPct,
    });
  }, [activeDrawType, craftThreshold, evaluation, keep5CostDraft, liveSnapshot, rarity]);

  const shuffleEval = useMemo(() => {
    const pulledCents = Math.max(0, Math.round((Number(pulledFloorDraft) || 0) * 100));
    const missedCents = missedFloorsDraft
      .split(/[,\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n >= 0)
      .slice(0, 9)
      .map((n) => Math.round(n * 100));
    const shuffleCost = Math.max(0, Math.round(Number(shuffleCostDraft) || 0));
    return evaluateShuffleDecision({
      pulledFloorCents: pulledCents,
      missedBoardFloorsCents: missedCents,
      shuffleCostEssence: shuffleCost,
      essenceValuePer1000Cents: drawDecisions?.refund.essenceValuePer1000Cents ?? null,
    });
  }, [drawDecisions?.refund.essenceValuePer1000Cents, missedFloorsDraft, pulledFloorDraft, shuffleCostDraft]);

  const excludedEntries = useMemo(() => {
    if (!craftPool || clues.excludedPlayerSlugs.length === 0) return [];
    const bySlug = new Map(craftPool.players.map((p) => [p.playerSlug, p.playerName]));
    return clues.excludedPlayerSlugs.map((slug) => ({
      slug,
      name: bySlug.get(slug) ?? slug,
    }));
  }, [clues.excludedPlayerSlugs, craftPool]);

  const sortedCandidates = useMemo(() => {
    if (!evaluation) return [];
    const dir = sortAsc ? 1 : -1;
    return [...evaluation.candidates].sort((a, b) => {
      switch (sortField) {
        case "name":
          return a.player.playerName.localeCompare(b.player.playerName) * dir;
        case "pullChance":
          return (a.pullChancePct - b.pullChancePct) * dir;
        case "floor": {
          const va = a.player.floorCents ?? -1;
          const vb = b.player.floorCents ?? -1;
          return (va - vb) * dir;
        }
        case "l10": {
          const va = a.player.averageL10 ?? -1;
          const vb = b.player.averageL10 ?? -1;
          return (va - vb) * dir;
        }
        case "supply":
          return (a.player.availableSupply - b.player.availableSupply) * dir;
        case "tier":
        default: {
          const ra = QUALITY_TIER_META[a.player.qualityTier].rank;
          const rb = QUALITY_TIER_META[b.player.qualityTier].rank;
          if (ra !== rb) return (ra - rb) * dir;
          return (b.player.averageL10 ?? -1) - (a.player.averageL10 ?? -1);
        }
      }
    });
  }, [evaluation, sortAsc, sortField]);

  const handleSort = (field: CraftSortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field === "tier" || field === "name");
    }
  };

  const toggleTier = (tier: CardQualityTier) => {
    setClues((prev) => ({
      ...prev,
      tiers: prev.tiers.includes(tier)
        ? prev.tiers.filter((t) => t !== tier)
        : [...prev.tiers, tier],
    }));
  };

  const togglePosition = (pos: NbaPosition) => {
    setClues((prev) => ({
      ...prev,
      positions: prev.positions.includes(pos)
        ? prev.positions.filter((p) => p !== pos)
        : [...prev.positions, pos],
    }));
  };

  const excludePlayer = (slug: string) => {
    setClues((prev) => ({
      ...prev,
      excludedPlayerSlugs: prev.excludedPlayerSlugs.includes(slug)
        ? prev.excludedPlayerSlugs
        : [...prev.excludedPlayerSlugs, slug],
    }));
  };

  const restoreExcludedPlayer = (slug: string) => {
    setClues((prev) => ({
      ...prev,
      excludedPlayerSlugs: prev.excludedPlayerSlugs.filter((s) => s !== slug),
    }));
  };

  const renderEventsAndOtherEssences = () => {
    if (matchingEvents.length === 0 && otherRarityHighlights.length === 0) return null;
    return (
      <div className="space-y-1">
        {matchingEvents.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 text-[9.5px] tabular-nums">
            <span className="text-slate-400">Events:</span>
            {matchingEvents.map((ev) => {
              const cd = formatCraftEventCountdown(ev, nowMs);
              const evName = ev.name || ev.title || ev.slug;
              return (
                <span
                  key={ev.slug}
                  title={ev.description ?? evName}
                  className="rounded border border-amber-400/35 bg-amber-400/15 px-1.5 py-px font-semibold text-amber-200"
                >
                  {evName}
                  {cd.label ? ` • ${cd.label}` : ""}
                </span>
              );
            })}
          </div>
        )}
        {otherRarityHighlights.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 text-[9.5px] tabular-nums">
            <span className="text-slate-400">Other Essences:</span>
            {otherRarityHighlights.map((h) => {
              const parts = [
                h.label,
                h.balance !== null ? `${h.balance.toLocaleString()}E` : null,
                h.eventLabel,
                h.countdownLabel,
              ].filter(Boolean);
              const hasEvent = Boolean(h.eventLabel || h.countdownLabel);
              return (
                <span
                  key={h.rarity}
                  className={`rounded border px-1.5 py-px font-semibold ${
                    hasEvent
                      ? "border-amber-400/30 bg-amber-400/10 text-amber-200"
                      : "border-white/10 bg-[#0b101b] text-slate-300"
                  }`}
                >
                  {parts.join(" • ")}
                </span>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderLiveCraftPanel = () => {
    if (!liveAnalysis) return null;
    const focusedSlot =
      focusedLiveSlot !== null
        ? liveAnalysis.slots.find(
            (s) => s.index === focusedLiveSlot && s.status === "selectable",
          ) ?? null
        : null;
    const teams = focusedSlot ? focusedSlot.topTeams : liveAnalysis.topTeams;
    const players = focusedSlot ? focusedSlot.topPlayers : liveAnalysis.topBestPlayers;
    const ruledOut = focusedSlot ? focusedSlot.ruledOutTeams : liveAnalysis.ruledOutTeams;
    const revealedSlots =
      liveAnalysis.mode === "post_pick"
        ? [...liveAnalysis.slots]
            .filter((s) => s.revealedCard !== null)
            .sort((a, b) => {
              if (a.status === "picked" && b.status !== "picked") return -1;
              if (b.status === "picked" && a.status !== "picked") return 1;
              return (b.revealedCard?.averageScore ?? -1) - (a.revealedCard?.averageScore ?? -1);
            })
        : [];
    const postPick = liveAnalysis.mode === "post_pick" ? liveAnalysis.postPick : null;
    const actionCallout =
      liveAnalysis.mode === "active_draw"
        ? liveAnalysis.slotsDifferentiated && liveAnalysis.bestSlotIndex !== null
          ? (() => {
              const bestSlot = liveAnalysis.slots.find(
                (s) => s.index === liveAnalysis.bestSlotIndex,
              );
              if (!bestSlot) return null;
              const topHit = bestSlot.topPlayers[0];
              return {
                title: `Pick Card #${bestSlot.index + 1}${bestSlot.divisionLabel ? ` (${bestSlot.divisionLabel})` : ""}`,
                detail: `5★ ${bestSlot.goatPct.toFixed(1)}% • 4★+ ${bestSlot.starPlusPct.toFixed(1)}%${
                  topHit
                    ? ` • Top: ${topHit.playerName} (${topHit.probabilityPct.toFixed(1)}%)`
                    : ""
                }`,
              };
            })()
          : (() => {
              const recClue = liveAnalysis.clueAdvice.find(
                (c) => !c.used && c.verdict === "RECOMMENDED",
              );
              if (!recClue) return null;
              return {
                title: `Suggested Next Clue: ${recClue.label}${
                  recClue.canUseFreeClues
                    ? ` (${recClue.clueBalance}/${recClue.clueCost} free)`
                    : ""
                }`,
                detail: recClue.reason,
              };
            })()
        : null;

    return (
      <div className="space-y-2 rounded-2xl border border-amber-400/25 bg-[#111726] p-2.5 text-[10.5px]">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded px-1.5 py-px text-[9px] font-bold uppercase ${
                liveAnalysis.mode === "active_draw"
                  ? "bg-emerald-500/20 text-emerald-200"
                  : liveAnalysis.mode === "post_pick"
                    ? "bg-amber-400/20 text-amber-200"
                    : "bg-sky-500/15 text-sky-200"
              }`}
            >
              {liveAnalysis.mode === "active_draw"
                ? "Live Draw"
                : liveAnalysis.mode === "post_pick"
                  ? "Post-Pick"
                  : "Pool Odds"}
            </span>
            <span className="font-semibold text-slate-100">
              {liveAnalysis.drawName}
            </span>
            {liveAnalysis.activeClueLabels.map((lbl) => (
              <span
                key={lbl}
                className="rounded border border-amber-400/35 bg-amber-400/15 px-1.5 py-px text-[9px] font-semibold text-amber-200"
              >
                {lbl}
              </span>
            ))}
          </div>
          {liveAnalysis.mode !== "post_pick" && (
            <span className="text-[10px] tabular-nums text-slate-400">
              5★ {liveAnalysis.boardGoatPct.toFixed(1)}% • 4★+ {liveAnalysis.boardStarPlusPct.toFixed(1)}%
            </span>
          )}
        </div>

        {actionCallout && (
          <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-2.5 py-1.5 text-[10px]">
            <div className="font-bold text-amber-200">{actionCallout.title}</div>
            <div className="text-slate-200">{actionCallout.detail}</div>
          </div>
        )}

        {postPick && (
          <div
            className={`space-y-1.5 rounded-xl border p-2 text-[10px] ${
              postPick.primaryAction === "USE_SNOWGLOBE"
                ? "border-violet-400/45 bg-gradient-to-br from-violet-500/15 to-amber-500/10 text-violet-100"
                : postPick.primaryAction === "REFUND_ESSENCE"
                  ? "border-sky-400/45 bg-sky-500/12 text-sky-100"
                  : "border-emerald-400/40 bg-emerald-500/12 text-emerald-100"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`rounded px-1.5 py-px text-[9.5px] font-extrabold uppercase tracking-wide ${
                    postPick.primaryAction === "USE_SNOWGLOBE"
                      ? "bg-amber-400/25 text-amber-200"
                      : postPick.primaryAction === "REFUND_ESSENCE"
                        ? "bg-sky-500/25 text-sky-100"
                        : "bg-emerald-500/25 text-emerald-200"
                  }`}
                >
                  {postPick.primaryActionLabel ?? "Claim Pull"}
                </span>
                <span className="font-semibold text-white">
                  Picked: {postPick.pickedPlayerName}
                  {postPick.pickedStars ? ` (${postPick.pickedStars}★` : ""}
                  {postPick.pickedL10 !== null
                    ? `${postPick.pickedStars ? " · " : " ("}L10 ${postPick.pickedL10})`
                    : postPick.pickedStars
                      ? ")"
                      : ""}
                </span>
              </div>
              <span className="rounded border border-white/15 bg-black/25 px-1.5 py-px text-[9px] font-semibold tabular-nums text-slate-200">
                {postPick.refundPct}% Refund (+{postPick.refundEssence}E): {postPick.refundVerdict}
              </span>
            </div>

            {postPick.primaryActionReason && (
              <div className="text-[10px] leading-snug text-slate-100">
                {postPick.primaryActionReason}
              </div>
            )}

            {(postPick.snowglobePoolCount ?? 0) > 0 && (
              <div className="grid grid-cols-3 gap-1.5 pt-0.5 text-center tabular-nums">
                <div className="rounded-lg border border-white/10 bg-[#0b101b]/80 px-1.5 py-1">
                  <div className="text-[8.5px] uppercase tracking-wide text-slate-400">
                    {postPick.snowglobeAlreadyUsed ? "Snowglobe" : "Upgrade Odds"}
                  </div>
                  <div
                    className={`text-[11px] font-bold ${
                      postPick.snowglobeAlreadyUsed
                        ? "text-slate-300"
                        : (postPick.snowglobeUpgradeChancePct ?? 0) >= 50
                          ? "text-emerald-300"
                          : "text-amber-300"
                    }`}
                  >
                    {postPick.snowglobeAlreadyUsed
                      ? "Used"
                      : `${(postPick.snowglobeUpgradeChancePct ?? 0).toFixed(0)}%`}
                  </div>
                  <div className="text-[8.5px] text-slate-400">
                    {postPick.snowglobePoolCount} left ({(postPick.snowglobePerCardChancePct ?? 0).toFixed(1)}% ea)
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#0b101b]/80 px-1.5 py-1">
                  <div className="text-[8.5px] uppercase tracking-wide text-slate-400">
                    Globe Avg
                  </div>
                  <div className="text-[11px] font-bold text-slate-100">
                    {postPick.snowglobeAvgStars !== null && postPick.snowglobeAvgStars !== undefined
                      ? `${postPick.snowglobeAvgStars.toFixed(1)}★`
                      : "--"}
                    {postPick.snowglobeAvgL10 !== null && postPick.snowglobeAvgL10 !== undefined
                      ? ` · L${Math.round(postPick.snowglobeAvgL10)}`
                      : ""}
                  </div>
                  <div className="text-[8.5px] text-slate-400">
                    {postPick.boardAvgFloorCents !== null
                      ? `Avg ${formatMoney(postPick.boardAvgFloorCents, currency)}`
                      : `4★+ ${(postPick.snowglobeStarPlusChancePct ?? 0).toFixed(0)}%`}
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#0b101b]/80 px-1.5 py-1">
                  <div className="text-[8.5px] uppercase tracking-wide text-slate-400">
                    Top Target
                  </div>
                  <div className="truncate text-[10.5px] font-bold text-amber-300">
                    {postPick.snowglobeBestTarget?.playerName ?? "--"}
                  </div>
                  <div className="text-[8.5px] text-slate-400">
                    {postPick.snowglobeBestTarget
                      ? `${postPick.snowglobeBestTarget.starCost}★ · ${postPick.snowglobeBestTarget.hitChancePct.toFixed(1)}%`
                      : reshuffleDisplayName}
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-1 text-[9px] text-slate-300">
              <span>
                {reshuffleDisplayName}: <strong>{postPick.reshuffleVerdict}</strong>
                {postPick.reshuffleNetGainCents !== null
                  ? ` (${postPick.reshuffleNetGainCents >= 0 ? "+" : ""}${formatMoney(postPick.reshuffleNetGainCents, currency)})`
                  : ""}
              </span>
              {postPick.snowglobeAlreadyUsed ? (
                <span className="text-slate-400">Snowglobe already used on this draw</span>
              ) : postPick.snowglobeDetected ? (
                <span className="text-violet-200">
                  {postPick.snowglobePerCardChancePct?.toFixed(1)}% equal odds across remaining cards
                </span>
              ) : null}
            </div>
          </div>
        )}

        {liveAnalysis.mode === "post_pick" ? (
          revealedSlots.length > 0 && (
            <div className="space-y-1 rounded-xl border border-white/8 bg-[#0b101b] p-2">
              <div className="flex items-center justify-between text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">
                <span>Revealed Board Cards</span>
                <span>{revealedSlots.length} shown</span>
              </div>
              <div className="space-y-1">
                {revealedSlots.slice(0, 6).map((s) => {
                  const targetMatch = (postPick?.snowglobeTopTargets ?? []).find(
                    (t) =>
                      t.playerSlug === s.revealedCard?.playerSlug ||
                      t.playerName === s.revealedCard?.playerName,
                  );
                  return (
                    <div key={s.cardId} className="flex items-center justify-between gap-1.5 text-[10px]">
                      <div className="flex min-w-0 items-center gap-1">
                        {s.gameplayTier && (
                          <span className="shrink-0 rounded bg-amber-400/15 px-1 text-[8.5px] font-bold text-amber-200">
                            {NBA_GAMEPLAY_TIER_META[s.gameplayTier].stars}★
                          </span>
                        )}
                        <span className="truncate font-medium text-slate-100">
                          {s.revealedCard?.playerName}
                        </span>
                        {s.revealedCard?.teamName && (
                          <span className="truncate text-[9px] text-slate-500">
                            {s.revealedCard.teamName}
                          </span>
                        )}
                        {targetMatch?.betterThanPicked && !postPick?.snowglobeAlreadyUsed && (
                          <span className="shrink-0 rounded bg-emerald-500/20 px-1 text-[8px] font-bold text-emerald-300">
                            UPGRADE
                          </span>
                        )}
                      </div>
                      <span
                        className={`shrink-0 text-[9.5px] font-bold tabular-nums ${
                          s.status === "picked"
                            ? "text-emerald-300"
                            : targetMatch?.betterThanPicked
                              ? "text-amber-300"
                              : "text-slate-400"
                        }`}
                      >
                        {s.status === "picked"
                          ? "PICKED"
                          : [
                              s.revealedCard?.averageScore != null
                                ? `L10 ${s.revealedCard.averageScore}`
                                : `#${s.index + 1}`,
                              targetMatch ? `${targetMatch.hitChancePct.toFixed(1)}%` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )
        ) : (
          <>
            {liveAnalysis.mode === "active_draw" && liveAnalysis.slots.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 text-[9.5px]">
                <button
                  type="button"
                  onClick={() => setFocusedLiveSlot(null)}
                  className={`cursor-pointer rounded border px-1.5 py-0.5 font-semibold ${
                    focusedSlot === null
                      ? "border-sky-400/60 bg-sky-500/20 text-sky-100"
                      : "border-white/10 bg-[#0b101b] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  All ({liveAnalysis.selectableSlotCount})
                </button>
                {liveAnalysis.slots.map((s) => {
                  const isDisabled = s.status !== "selectable";
                  const isSel = focusedSlot?.index === s.index;
                  return (
                    <button
                      key={s.cardId}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => setFocusedLiveSlot(s.index)}
                      className={`rounded border px-1.5 py-0.5 font-semibold ${
                        isDisabled
                          ? "cursor-default border-white/5 bg-black/20 text-slate-600 line-through"
                          : isSel
                            ? "cursor-pointer border-sky-400/60 bg-sky-500/20 text-sky-100"
                            : s.isBestSlot && liveAnalysis.slotsDifferentiated
                              ? "cursor-pointer border-amber-400/60 bg-amber-400/15 text-amber-200"
                              : "cursor-pointer border-white/10 bg-[#0b101b] text-slate-300 hover:text-white"
                      }`}
                    >
                      #{s.index + 1}
                      {s.division ? ` ${NBA_DIVISION_LABELS[s.division].slice(0, 3)}` : ""}
                      {s.position ? `/${NBA_POSITION_LABELS[s.position]}` : ""}
                      {s.isBestSlot && liveAnalysis.slotsDifferentiated ? " ★" : ""}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1 rounded-xl border border-white/8 bg-[#0b101b] p-2">
                <div className="flex items-center justify-between text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">
                  <span>{focusedSlot ? `Card #${focusedSlot.index + 1} Top Teams` : "Best Team Odds"}</span>
                  <span>{teams.length} active</span>
                </div>
                <div className="space-y-1">
                  {teams.slice(0, 4).map((t) => (
                    <div key={t.teamSlug} className="flex items-center justify-between gap-1.5 text-[10px]">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: t.color }}
                        />
                        <span className="truncate font-semibold text-slate-100">
                          {t.abbr}
                        </span>
                        <span className="truncate text-[9.5px] text-slate-400">
                          {t.topPlayers.slice(0, 2).join(", ")}
                        </span>
                      </div>
                      <span className="shrink-0 font-bold tabular-nums text-amber-300">
                        {t.probabilityPct.toFixed(1)}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-1 rounded-xl border border-white/8 bg-[#0b101b] p-2">
                <div className="flex items-center justify-between text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">
                  <span>{focusedSlot ? `Card #${focusedSlot.index + 1} Top Hits` : "Top Best Players"}</span>
                  <span>Tier • Odds</span>
                </div>
                <div className="space-y-1">
                  {players.slice(0, 4).map((p) => (
                    <div key={p.playerSlug} className="flex items-center justify-between gap-1.5 text-[10px]">
                      <div className="flex min-w-0 items-center gap-1">
                        <span className="shrink-0 rounded bg-amber-400/15 px-1 text-[8.5px] font-bold text-amber-200">
                          {NBA_GAMEPLAY_TIER_META[p.gameplayTier].stars}★
                        </span>
                        <span className="truncate font-medium text-slate-100">
                          {p.playerName}
                        </span>
                        {p.teamAbbr && (
                          <span className="shrink-0 text-[9px] text-slate-500">
                            {p.teamAbbr}
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 font-bold tabular-nums text-emerald-300">
                        {p.probabilityPct.toFixed(2)}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <details
                open={ruledOut.length > 0 && ruledOut.length < 30}
                className="col-span-full rounded-xl border border-rose-400/20 bg-[#0b101b] p-2"
              >
                <summary className="flex cursor-pointer items-center justify-between text-[9.5px] font-semibold uppercase tracking-wide text-rose-300">
                  <span>Won&apos;t Be For Sure (0%): {ruledOut.length} / 30 NBA Teams</span>
                  <span className="text-[9px] text-slate-400">
                    {ruledOut.length > 0 ? "Toggle" : "All 30 active"}
                  </span>
                </summary>
                {ruledOut.length === 0 ? (
                  <div className="mt-1 text-[9.5px] text-slate-400">
                    All 30 NBA teams still possible. Use Division, Best Star Rank, or 50/50 on Sorare to rule teams out live.
                  </div>
                ) : (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {ruledOut.map((rt) => (
                      <span
                        key={rt.teamSlug}
                        title={`${rt.teamName} (${rt.reason})`}
                        className="rounded border border-rose-400/30 bg-rose-500/10 px-1.5 py-px text-[9px] font-bold text-rose-200"
                      >
                        {rt.abbr}
                      </span>
                    ))}
                  </div>
                )}
              </details>
            </div>
          </>
        )}
      </div>
    );
  };

  if (!craftPool && !isLoading) {
    const hasSyncedHeader =
      matchingEvents.length > 0 ||
      otherRarityHighlights.length > 0 ||
      syncedClueBalances.length > 0 ||
      syncedExtraClues.length > 0 ||
      liveSyncedEssence !== null;
    return (
      <div className="space-y-3">
        {hasSyncedHeader && (
          <div className="space-y-1.5 rounded-2xl border border-amber-400/20 bg-[#111726] p-2.5 text-[10.5px]">
            {liveSyncedEssence !== null && (
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] tabular-nums">
                <span className="text-slate-400">{rarityMeta.label} Essence:</span>
                <span className="rounded border border-emerald-400/35 bg-emerald-500/15 px-1.5 py-px font-semibold text-emerald-200">
                  {liveSyncedEssence.toLocaleString()}E
                  {craftsAvailable !== null
                    ? ` • ${craftsAvailable} craft${craftsAvailable === 1 ? "" : "s"}`
                    : ""}
                </span>
              </div>
            )}
            {(syncedClueBalances.length > 0 || syncedExtraClues.length > 0) && (
              <div className="flex flex-wrap items-center gap-1 text-[9.5px] tabular-nums">
                <span className="text-slate-400">Live Clues:</span>
                {syncedClueBalances.map((cb) => (
                  <span
                    key={cb.clueType}
                    className="rounded border border-sky-400/30 bg-sky-500/10 px-1.5 py-px font-semibold text-sky-200"
                  >
                    {LIVE_CRAFT_CLUE_CONFIGS[cb.clueType].shortLabel}: {cb.amount}
                    {cb.cap ? `/${cb.cap}` : ""}
                  </span>
                ))}
                {syncedExtraClues.map((ec) => (
                  <span
                    key={`pre-extra:${ec.key}`}
                    className="rounded border border-violet-400/35 bg-violet-500/15 px-1.5 py-px font-semibold text-violet-200"
                  >
                    {ec.label}:{" "}
                    {ec.amount !== null
                      ? `${ec.amount}${ec.cap ? `/${ec.cap}` : ""}`
                      : ec.essenceCost !== null
                        ? `${ec.essenceCost}E`
                        : "New"}
                  </span>
                ))}
              </div>
            )}
            {renderEventsAndOtherEssences()}
          </div>
        )}
        {renderLiveCraftPanel()}
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#111726] p-5 text-center">
          <Sparkles className={`mx-auto mb-2 h-7 w-7 ${rarityMeta.accentClass}`} />
          <h3 className="text-sm font-semibold text-slate-100">
            {rarityMeta.label} Craft Reveal &amp; EV Advisor
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Load Sorare&apos;s live NBA crafting pool across Tiers 0-5 to narrow
            clues, track exact win-% shifts, and spot your best possible pull.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => onLoadPool(false)}
              className="cursor-pointer rounded-xl jam-btn-primary px-4 py-1.5 text-xs font-semibold text-slate-950 shadow-sm"
            >
              Load Live {rarityMeta.label} Pool
            </button>
            {onSyncLiveCraft && (
              <button
                type="button"
                disabled={isLiveCraftSyncing}
                onClick={onSyncLiveCraft}
                className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${isLiveCraftSyncing ? "animate-spin" : ""}`} />
                Sync Craft
              </button>
            )}
            <button
              type="button"
              onClick={() => void openInActiveTab(buildCraftUrl(rarity))}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/25"
            >
              Open Craft
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!evaluation) {
    return (
      <div className="rounded-xl border border-white/8 bg-[#111726] p-4 text-center text-xs text-slate-400">
        Loading {rarityMeta.label} crafting pool...
      </div>
    );
  }

  const topUnpricedSlugs = sortedCandidates
    .filter((c) => c.player.floorCents === null)
    .slice(0, 15)
    .map((c) => c.player.playerSlug);

  return (
    <div className="space-y-3">
      {/* Craft Status & Draw Type Bar */}
      <div className="space-y-2 rounded-2xl border border-white/8 bg-[#111726] p-2.5 text-[10.5px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Sparkles className={`h-3.5 w-3.5 ${rarityMeta.accentClass}`} />
            <span className="font-semibold text-slate-100">
              {rarityMeta.label} Card Factory
            </span>
            {typeof effectiveEssenceBalance === "number" && (
              <span className="rounded border border-white/10 bg-[#0b101b] px-1.5 py-px text-[10px] font-semibold tabular-nums text-slate-200">
                {effectiveEssenceBalance.toLocaleString()}E
                {craftsAvailable !== null ? ` • ${craftsAvailable} craft${craftsAvailable === 1 ? "" : "s"}` : ""}
              </span>
            )}
            {typeof cluesCount === "number" && cluesCount >= 0 && (
              <span className="rounded border border-sky-400/35 bg-sky-500/15 px-1.5 py-px text-[10px] font-semibold tabular-nums text-sky-200">
                {cluesCount} Clue{cluesCount === 1 ? "" : "s"} synced
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {onSyncLiveCraft && (
              <button
                type="button"
                disabled={isLiveCraftSyncing}
                onClick={onSyncLiveCraft}
                title="Read live active craft pull & clue balances from your open Sorare craft tab"
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                <RefreshCw className={`h-2.5 w-2.5 ${isLiveCraftSyncing ? "animate-spin" : ""}`} />
                Sync Craft
              </button>
            )}
            <button
              type="button"
              onClick={() => void openInActiveTab(buildCraftUrl(rarity))}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-100 hover:bg-sky-500/25"
            >
              Open Craft
              <ExternalLink className="h-2.5 w-2.5" />
            </button>
            <button
              type="button"
              onClick={() => void openInActiveTab(buildCraftPoolUrl(rarity))}
              title="Open Sorare live crafting pool"
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-[#0b101b] px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-300 hover:text-white"
            >
              Pool
            </button>
            <button
              type="button"
              onClick={() => void openInActiveTab(buildEssenceHistoryUrl())}
              title="Open Sorare Essence transaction history"
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-[#0b101b] px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-300 hover:text-white"
            >
              History
            </button>
          </div>
        </div>

        {(syncedClueBalances.length > 0 || syncedExtraClues.length > 0) && (
          <div className="flex flex-wrap items-center gap-1 text-[9.5px] tabular-nums">
            <span className="text-slate-400">Live Clues:</span>
            {syncedClueBalances.map((cb) => (
              <span
                key={cb.clueType}
                className="rounded border border-sky-400/30 bg-sky-500/10 px-1.5 py-px font-semibold text-sky-200"
              >
                {LIVE_CRAFT_CLUE_CONFIGS[cb.clueType].shortLabel}: {cb.amount}
                {cb.cap ? `/${cb.cap}` : ""}
              </span>
            ))}
            {syncedExtraClues.map((ec) => {
              const tipParts = [
                ec.amount !== null ? `${ec.amount}${ec.cap ? `/${ec.cap}` : ""} clues` : null,
                ec.clueCost !== null ? `Cost: ${ec.clueCost} clues` : null,
                ec.essenceCost !== null ? `${ec.essenceCost}E` : null,
                ec.currencyKey,
              ].filter(Boolean);
              return (
                <span
                  key={`extra:${ec.key}`}
                  title={tipParts.join(" • ")}
                  className="rounded border border-violet-400/35 bg-violet-500/15 px-1.5 py-px font-semibold text-violet-200"
                >
                  {ec.label}:{" "}
                  {ec.amount !== null
                    ? `${ec.amount}${ec.cap ? `/${ec.cap}` : ""}`
                    : ec.essenceCost !== null
                      ? `${ec.essenceCost}E`
                      : "New"}
                </span>
              );
            })}
          </div>
        )}

        {renderEventsAndOtherEssences()}

        <div className="flex flex-wrap items-center gap-1 text-[10px]">
          <span className="text-slate-400">Draw:</span>
          {DRAW_TYPE_OPTIONS.map((dt) => (
            <button
              key={dt.id}
              type="button"
              title={dt.hint}
              onClick={() => {
                setClues((prev) => ({ ...prev, drawType: dt.id }));
                setKeep5CostDraft(dt.id === "standard" ? "1000" : "2000");
              }}
              className={`cursor-pointer rounded-lg border px-2 py-0.5 font-semibold transition ${
                activeDrawType === dt.id
                  ? "border-amber-400/60 bg-amber-400/20 text-amber-100"
                  : "border-white/8 bg-[#0b101b] text-slate-400 hover:text-slate-200"
              }`}
            >
              {dt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Craft Board Odds: Best Teams, Top Players & Ruled-Out Teams (0%) */}
      {renderLiveCraftPanel()}

      {/* KPI Probability & Value Strip */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <div className="rounded-xl border border-white/8 bg-[#111726] p-2.5">
          <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wide text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Trophy className="h-3 w-3 text-amber-400" />
              Tier 0 Odds
            </span>
            {evaluation.tier0DeltaPct !== 0 && (
              <span
                className={`rounded px-1 font-semibold ${
                  evaluation.tier0DeltaPct > 0
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-rose-500/20 text-rose-300"
                }`}
              >
                {formatDeltaPct(evaluation.tier0DeltaPct)}
              </span>
            )}
          </div>
          <div className="mt-1 text-base font-bold text-amber-300">
            {evaluation.tier0ChancePct.toFixed(1)}%
            <span className="ml-1.5 text-[10px] font-normal text-slate-400">
              T0+T1: {evaluation.topTwoTierChancePct.toFixed(1)}%
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-white/8 bg-[#111726] p-2.5">
          <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wide text-slate-400">
            <span className="inline-flex items-center gap-1">
              <TrendingUp className="h-3 w-3 text-sky-400" />
              Pool Left
            </span>
            {evaluation.highL10DeltaPct !== 0 && (
              <span
                className={`rounded px-1 font-semibold ${
                  evaluation.highL10DeltaPct > 0
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-rose-500/20 text-rose-300"
                }`}
              >
                L10≥45 {formatDeltaPct(evaluation.highL10DeltaPct)}
              </span>
            )}
          </div>
          <div className="mt-1 text-base font-bold text-slate-100">
            {evaluation.filteredCount}
            <span className="ml-1 text-[11px] font-normal text-slate-400">
              / {evaluation.totalPoolCount} ({evaluation.poolShareRemainingPct.toFixed(1)}%)
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-white/8 bg-[#111726] p-2.5">
          <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-slate-400">
            <DollarSign className="h-3 w-3 text-emerald-400" />
            Most Expensive
          </div>
          {evaluation.mostExpensivePlayer ? (
            <>
              <div className="mt-1 text-sm font-bold text-emerald-300">
                {formatMoney(
                  evaluation.mostExpensivePlayer.player.floorCents,
                  currency,
                )}
              </div>
              <div className="truncate text-[10px] text-slate-400">
                {evaluation.mostExpensivePlayer.player.playerName} (
                {evaluation.mostExpensivePlayer.pullChancePct.toFixed(1)}%)
              </div>
            </>
          ) : (
            <div className="mt-1 text-[11px] text-slate-400">
              {evaluation.bestL10Player
                ? `Top L10: ${evaluation.bestL10Player.player.playerName}`
                : "Click Price Top 10"}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/8 bg-[#111726] p-2.5">
          <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-slate-400">
            <Sparkles className={`h-3 w-3 ${rarityMeta.accentClass}`} />
            Expected Value
          </div>
          {evaluation.expectedValueCents !== null ? (
            <>
              <div className="mt-1 text-sm font-bold text-slate-100">
                {formatMoney(evaluation.expectedValueCents, currency)}
              </div>
              <div className="text-[10px] text-slate-400">
                Across {evaluation.pricedCount} priced ({evaluation.pricedSupplyCoveragePct}% supply)
              </div>
            </>
          ) : (
            <div className="mt-1 text-[11px] text-slate-400">
              Price top pulls to see EV
            </div>
          )}
        </div>
      </div>

      {/* Collection Overlap Callout */}
      {evaluation.bestCollectionNeedPlayer && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-violet-500/35 bg-violet-500/10 px-2.5 py-1.5 text-[11px] text-violet-200">
          <span className="inline-flex items-center gap-1.5 truncate">
            <Layers className="h-3.5 w-3.5 shrink-0 text-violet-300" />
            <span>
              Collection match in pool:{" "}
              <strong>
                {evaluation.bestCollectionNeedPlayer.player.playerName}
              </strong>{" "}
              ({evaluation.bestCollectionNeedPlayer.pullChancePct.toFixed(1)}%)
            </span>
          </span>
        </div>
      )}

      {/* Craft Clue EVOI Advisor ("Best Clue to Use") */}
      {clueEvoi && clueEvoi.bestClue && (
        <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 p-2.5 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="inline-flex items-center gap-1.5 font-semibold text-sky-200">
              <Sparkles className="h-3.5 w-3.5 text-sky-300" />
              Best Clue to Use: {clueEvoi.bestClue.label}
            </span>
            <div className="flex items-center gap-1.5 text-[10px] tabular-nums">
              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-semibold text-sky-100">
                -{clueEvoi.bestClue.expectedPoolReductionPct}% pool
              </span>
              {clueEvoi.bestClue.evoiCents !== null && clueEvoi.bestClue.evoiCents > 0 && (
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-semibold text-emerald-200">
                  +{formatMoney(clueEvoi.bestClue.evoiCents, currency)} EVOI
                </span>
              )}
            </div>
          </div>
          <div className="mt-1 text-[10px] text-slate-300">
            Top outcome: <span className="text-slate-100">{clueEvoi.bestClue.bestOutcomeLabel}</span>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1 text-[9.5px] tabular-nums">
            {clueEvoi.rankedClues
              .filter((c) => !c.alreadyUsed)
              .slice(0, 4)
              .map((c, idx) => (
                <span
                  key={c.id}
                  className={`rounded-md border px-1.5 py-0.5 ${
                    idx === 0
                      ? "border-sky-400/40 bg-sky-500/20 text-sky-100 font-semibold"
                      : "border-white/10 bg-black/25 text-slate-400"
                  }`}
                >
                  #{idx + 1} {c.label} (-{c.expectedPoolReductionPct}%)
                </span>
              ))}
          </div>
        </div>
      )}

      {/* Collapsible Manual Clue Reveal Controls & Pool Filters */}
      <details
        open={liveAnalysis?.mode !== "post_pick"}
        className="cascade-section rounded-xl border border-white/8 bg-[#111726]"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between px-2.5 py-2 text-[10.5px] hover:bg-white/[0.03]">
          <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider text-slate-300">
            <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-sky-300" />
            Revealed Clues &amp; Manual Filters
          </span>
          <span className="text-[10px] tabular-nums text-slate-400">
            {evaluation.filteredCount} / {evaluation.totalPoolCount} players
          </span>
        </summary>
        <div className="space-y-2 border-t border-white/8 p-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Filter by Clue or Attribute
            </span>
            <div className="flex items-center gap-1.5">
              {topUnpricedSlugs.length > 0 && (
                <button
                  type="button"
                  disabled={isPricing}
                  onClick={() => onPriceTopCandidates(topUnpricedSlugs)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50"
                >
                  {isPricing ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <DollarSign className="h-3 w-3" />
                  )}
                  Price Top {topUnpricedSlugs.length}
                </button>
              )}
              <button
                type="button"
                onClick={() => setClues(DEFAULT_CRAFT_CLUES)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:text-white"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                Reset
              </button>
            </div>
          </div>

        {/* Quality Tier Clues */}
        <div className="flex flex-wrap gap-1">
          {QUALITY_TIERS.map((tier) => {
            const meta = QUALITY_TIER_META[tier];
            const active = clues.tiers.includes(tier);
            return (
              <button
                key={tier}
                type="button"
                onClick={() => toggleTier(tier)}
                className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                  active
                    ? meta.badgeClass
                    : "border-white/8 bg-[#0b101b] text-slate-400 hover:text-slate-200"
                }`}
              >
                {meta.shortLabel}
              </button>
            );
          })}
          <span className="mx-0.5 border-l border-white/8" />
          {POSITIONS.map((pos) => {
            const active = clues.positions.includes(pos);
            return (
              <button
                key={pos}
                type="button"
                onClick={() => togglePosition(pos)}
                className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                  active
                    ? "border-sky-400/50 bg-sky-500/20 text-sky-200"
                    : "border-white/8 bg-[#0b101b] text-slate-400 hover:text-slate-200"
                }`}
              >
                {NBA_POSITION_LABELS[pos]}
              </button>
            );
          })}
        </div>

        {/* Division, Conference, Team, Nationality, Stars, L10, Age */}
        <div className="grid grid-cols-12 gap-1.5 text-[11px]">
          <select
            value={clues.division ?? "ALL"}
            aria-label="Filter by NBA division"
            onChange={(e) =>
              setClues((prev) => ({
                ...prev,
                division: e.target.value as NbaDivision | "ALL",
              }))
            }
            className="col-span-4 rounded-lg border border-white/8 bg-[#0b101b] px-1.5 py-1 text-slate-200 focus:border-amber-400 focus:outline-none"
          >
            <option value="ALL">All Divisions</option>
            {NBA_DIVISIONS.map((d) => (
              <option key={d} value={d}>
                {NBA_DIVISION_LABELS[d]}
              </option>
            ))}
          </select>

          <select
            value={clues.conference}
            aria-label="Filter by conference"
            onChange={(e) =>
              setClues((prev) => ({
                ...prev,
                conference: e.target.value as CraftClueFilter["conference"],
              }))
            }
            className="col-span-3 rounded-lg border border-white/8 bg-[#0b101b] px-1.5 py-1 text-slate-200 focus:border-amber-400 focus:outline-none"
          >
            <option value="ALL">All Conf</option>
            <option value="EAST">East</option>
            <option value="WEST">West</option>
          </select>

          <select
            value={clues.teamSlug}
            aria-label="Filter by NBA team"
            onChange={(e) =>
              setClues((prev) => ({ ...prev, teamSlug: e.target.value }))
            }
            className="col-span-5 rounded-lg border border-white/8 bg-[#0b101b] px-1.5 py-1 text-slate-200 focus:border-amber-400 focus:outline-none"
          >
            <option value="">All Teams</option>
            {teamsInPool.map((t) => (
              <option key={t.slug} value={t.slug}>
                {t.name}
              </option>
            ))}
          </select>

          <select
            value={clues.nationalityScope ?? "ALL"}
            aria-label="Filter by nationality"
            onChange={(e) =>
              setClues((prev) => ({
                ...prev,
                nationalityScope: e.target.value as CraftClueFilter["nationalityScope"],
              }))
            }
            className="col-span-4 rounded-lg border border-white/8 bg-[#0b101b] px-1.5 py-1 text-slate-200 focus:border-amber-400 focus:outline-none"
          >
            <option value="ALL">All Nations</option>
            <option value="USA">USA Only</option>
            <option value="INTL">International</option>
          </select>

          <select
            value={clues.minStars ?? ""}
            aria-label="Minimum star rating"
            onChange={(e) =>
              setClues((prev) => ({
                ...prev,
                minStars: e.target.value ? Number(e.target.value) : null,
              }))
            }
            className="col-span-4 rounded-lg border border-white/8 bg-[#0b101b] px-1.5 py-1 text-slate-200 focus:border-amber-400 focus:outline-none"
          >
            <option value="">Any Stars</option>
            <option value="2.5">2.5★+</option>
            <option value="3">3.0★+</option>
            <option value="3.5">3.5★+</option>
            <option value="4">4.0★+</option>
          </select>

          <input
            type="number"
            min={0}
            placeholder="Min L10"
            aria-label="Minimum L10 average score"
            value={clues.minL10 || ""}
            onChange={(e) =>
              setClues((prev) => ({
                ...prev,
                minL10: Math.max(0, Number(e.target.value) || 0),
              }))
            }
            className="col-span-2 rounded-lg border border-white/8 bg-[#0b101b] px-1.5 py-1 text-slate-200 placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            title="Minimum L10 average score"
          />

          <input
            type="number"
            min={18}
            max={45}
            placeholder="Max Age"
            aria-label="Maximum player age"
            value={clues.ageMax ?? ""}
            onChange={(e) =>
              setClues((prev) => ({
                ...prev,
                ageMax: e.target.value ? Number(e.target.value) : null,
              }))
            }
            className="col-span-2 rounded-lg border border-white/8 bg-[#0b101b] px-1.5 py-1 text-slate-200 placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            title="Maximum player age"
          />
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={clues.searchQuery}
            aria-label="Search player or team in craft pool"
            onChange={(e) =>
              setClues((prev) => ({ ...prev, searchQuery: e.target.value }))
            }
            placeholder="Search player or team in pool..."
            className="flex-1 rounded-lg border border-white/8 bg-[#0b101b] px-2.5 py-1 text-xs text-slate-100 placeholder-slate-500 focus:border-amber-400 focus:outline-none"
          />
          {clues.excludedPlayerSlugs.length > 0 && (
            <span className="rounded-md bg-rose-500/15 px-2 py-1 text-[10px] text-rose-200">
              {clues.excludedPlayerSlugs.length} excluded
            </span>
          )}
        </div>

        {excludedEntries.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[9.5px]">
            <span className="text-slate-400">Excluded:</span>
            {excludedEntries.map((ex) => (
              <button
                key={ex.slug}
                type="button"
                onClick={() => restoreExcludedPlayer(ex.slug)}
                title={`Restore ${ex.name} to craft pool`}
                className="inline-flex cursor-pointer items-center gap-1 rounded border border-rose-400/35 bg-rose-500/10 px-1.5 py-px text-rose-200 hover:bg-rose-500/20"
              >
                <span>{ex.name}</span>
                <X className="h-2.5 w-2.5" />
              </button>
            ))}
          </div>
        )}
        </div>
      </details>

      {/* Draw Decisions: Keep Best 5, Dynamic Refund Break-Even & Shuffle EV */}
      {drawDecisions && (
        <details className="cascade-section rounded-2xl border border-white/8 bg-[#111726]">
          <summary className="flex cursor-pointer items-center justify-between px-3 py-2 text-[11px] hover:bg-white/[0.03]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
              <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-amber-300" />
              <Shuffle className="h-3.5 w-3.5 text-amber-300" />
              Draw Decisions: Keep Best 5, {drawDecisions.refund.refundPct}% Refund &amp; Shuffle EV
            </span>
            <span className="text-[10px] text-slate-400">
              T0: {drawDecisions.keep5.baseTier0Pct}% -&gt; {drawDecisions.keep5.keep5Tier0Pct}%
            </span>
          </summary>
          <div className="space-y-2.5 border-t border-white/8 bg-[#0b101b] p-2.5 text-[10.5px]">
            {/* Keep Best 5 + Dynamic Refund */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1 rounded-xl border border-white/8 bg-[#111726] p-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-sky-200">Keep Best 5 (10 -&gt; 5)</span>
                  <span
                    className={`rounded px-1.5 py-px text-[9px] font-bold ${
                      drawDecisions.keep5.verdict === "USE_CLUE"
                        ? "bg-emerald-500/20 text-emerald-200"
                        : drawDecisions.keep5.verdict === "FREE_CLUE_ONLY"
                          ? "bg-amber-500/20 text-amber-200"
                          : "bg-white/10 text-slate-300"
                    }`}
                  >
                    {drawDecisions.keep5.verdict === "USE_CLUE"
                      ? "+EV Clue"
                      : drawDecisions.keep5.verdict === "FREE_CLUE_ONLY"
                        ? "Free Clue Only"
                        : "Hold Essence"}
                  </span>
                </div>
                <div className="text-[10px] text-slate-300">
                  T0: {drawDecisions.keep5.baseTier0Pct}% -&gt;{" "}
                  <strong className="text-amber-300">{drawDecisions.keep5.keep5Tier0Pct}%</strong> • T0+T1:{" "}
                  {drawDecisions.keep5.baseTopTwoPct}% -&gt;{" "}
                  <strong className="text-emerald-300">{drawDecisions.keep5.keep5TopTwoPct}%</strong>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-400">
                  <label className="inline-flex items-center gap-1">
                    <span>Cost (E):</span>
                    <input
                      type="number"
                      min={0}
                      step={250}
                      value={keep5CostDraft}
                      onChange={(e) => setKeep5CostDraft(e.target.value)}
                      className="w-14 rounded border border-white/10 bg-[#0b101b] px-1 py-0.5 text-right text-[10px] font-semibold text-slate-100"
                      aria-label="Keep Best 5 Essence cost"
                    />
                  </label>
                  {drawDecisions.keep5.evLiftCents !== null ? (
                    <span className="tabular-nums text-emerald-300">
                      EV +{formatMoney(drawDecisions.keep5.evLiftCents, currency)}
                      {drawDecisions.keep5.netEvAfterClueCents !== null
                        ? ` (net ${drawDecisions.keep5.netEvAfterClueCents >= 0 ? "+" : ""}${formatMoney(drawDecisions.keep5.netEvAfterClueCents, currency)})`
                        : ""}
                    </span>
                  ) : (
                    <span>Price top pulls for EV lift</span>
                  )}
                </div>
              </div>

              <div className="space-y-1 rounded-xl border border-white/8 bg-[#111726] p-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-amber-200">
                    {drawDecisions.refund.refundPct}% Essence Refund Rule
                  </span>
                  <span className="rounded bg-white/10 px-1.5 py-px text-[9px] font-semibold text-slate-200">
                    +{drawDecisions.refund.refundEssence}E back
                  </span>
                </div>
                <div className="text-[10px] text-slate-300">
                  {drawDecisions.refund.breakEvenFloorCents !== null ? (
                    <>
                      Refund any card worth under{" "}
                      <strong className="text-emerald-300">
                        {formatMoney(drawDecisions.refund.breakEvenFloorCents, currency)}
                      </strong>{" "}
                      (based on {formatMoney(drawDecisions.refund.essenceValuePer1000Cents ?? 0, currency)}/1,000E).
                    </>
                  ) : (
                    <>Price top pulls above to compute the exact {currency} refund threshold.</>
                  )}
                </div>
              </div>
            </div>

            {/* Post-Pick Event Reshuffle Calculator */}
            <div className="space-y-1.5 rounded-xl border border-white/8 bg-[#111726] p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-200">
                  Post-Pick {reshuffleDisplayName} EV
                </span>
                <span
                  className={`rounded px-1.5 py-px text-[9.5px] font-bold ${
                    shuffleEval.verdict === "SHUFFLE"
                      ? "bg-emerald-500/20 text-emerald-200"
                      : "bg-slate-700 text-slate-300"
                  }`}
                >
                  {shuffleEval.verdict} ({shuffleEval.netGainCents >= 0 ? "+" : ""}
                  {formatMoney(shuffleEval.netGainCents, currency)})
                </span>
              </div>
              <div className="grid grid-cols-12 gap-1.5 text-[10px]">
                <label className="col-span-3 space-y-0.5 text-slate-400">
                  <span>Pulled ({currency})</span>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={pulledFloorDraft}
                    onChange={(e) => setPulledFloorDraft(e.target.value)}
                    className="w-full rounded border border-white/10 bg-[#0b101b] px-1.5 py-0.5 text-slate-100"
                    aria-label="Pulled card floor"
                  />
                </label>
                <label className="col-span-6 space-y-0.5 text-slate-400">
                  <span>Revealed missed floors ({currency}, comma list)</span>
                  <input
                    type="text"
                    value={missedFloorsDraft}
                    onChange={(e) => setMissedFloorsDraft(e.target.value)}
                    className="w-full rounded border border-white/10 bg-[#0b101b] px-1.5 py-0.5 text-slate-100"
                    aria-label="Revealed missed board card floors"
                  />
                </label>
                <label className="col-span-3 space-y-0.5 text-slate-400">
                  <span>Cost (E)</span>
                  <input
                    type="number"
                    min={0}
                    step={250}
                    value={shuffleCostDraft}
                    onChange={(e) => setShuffleCostDraft(e.target.value)}
                    className="w-full rounded border border-white/10 bg-[#0b101b] px-1.5 py-0.5 text-slate-100"
                    aria-label="Shuffle Essence cost"
                  />
                </label>
              </div>
              <div className="text-[9.5px] text-slate-400">
                Board ({shuffleEval.boardSize} cards) avg{" "}
                <strong className="text-slate-200">
                  {formatMoney(shuffleEval.avgBoardFloorCents, currency)}
                </strong>{" "}
                • Max {formatMoney(shuffleEval.maxBoardFloorCents, currency)} •{" "}
                {shuffleEval.betterCardChancePct}% chance to beat kept card after{" "}
                {formatMoney(shuffleEval.shuffleCostCents, currency)} E cost.
              </div>
            </div>
          </div>
        </details>
      )}

      {/* Sortable Candidate Table */}
      <div className="overflow-hidden rounded-2xl border border-white/8 bg-[#111726]">
        <div className="grid grid-cols-12 items-center gap-1 border-b border-white/8 bg-[#0e1422] px-2.5 py-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <button
            type="button"
            onClick={() => handleSort("name")}
            className="col-span-5 flex items-center gap-0.5 text-left hover:text-slate-200"
          >
            Player
            <SortArrow active={sortField === "name"} asc={sortAsc} />
          </button>
          <button
            type="button"
            onClick={() => handleSort("l10")}
            className="col-span-2 flex items-center justify-end gap-0.5 hover:text-slate-200"
          >
            L10
            <SortArrow active={sortField === "l10"} asc={sortAsc} />
          </button>
          <button
            type="button"
            onClick={() => handleSort("pullChance")}
            className="col-span-2 flex items-center justify-end gap-0.5 hover:text-slate-200"
          >
            Odds
            <SortArrow active={sortField === "pullChance"} asc={sortAsc} />
          </button>
          <button
            type="button"
            onClick={() => handleSort("floor")}
            className="col-span-3 flex items-center justify-end gap-0.5 hover:text-slate-200"
          >
            Floor
            <SortArrow active={sortField === "floor"} asc={sortAsc} />
          </button>
        </div>

        <div className="max-h-80 divide-y divide-slate-800/80 overflow-y-auto">
          {sortedCandidates.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-400">
              No players match these clues.
            </div>
          ) : (
            sortedCandidates.slice(0, 80).map((c) => {
              const tierMeta = QUALITY_TIER_META[c.player.qualityTier];
              const posText = c.player.positions
                .map((p) => NBA_POSITION_LABELS[p])
                .join("/");
              const inj =
                injuriesByName[normalizePlayerName(c.player.playerName)] ?? null;

              return (
                <div
                  key={c.player.playerSlug}
                  className="grid grid-cols-12 items-center gap-1 px-2.5 py-2 text-xs hover:bg-slate-800/40"
                >
                  <div className="col-span-5 min-w-0 pr-1">
                    <div className="flex items-center gap-1">
                      <span
                        className={`shrink-0 rounded border px-1 text-[9px] font-bold ${tierMeta.badgeClass}`}
                      >
                        {tierMeta.shortLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => void openInActiveTab(c.player.marketUrl)}
                        className="inline-flex min-w-0 items-center gap-0.5 truncate font-medium text-slate-100 hover:text-amber-300 hover:underline"
                      >
                        <span className="truncate">{c.player.playerName}</span>
                        <ExternalLink className="h-2.5 w-2.5 shrink-0 text-slate-500" />
                      </button>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-slate-400">
                      <span>
                        {posText || "NBA"} • {c.starCost}★ • {c.player.age}y
                      </span>
                      {c.division && (
                        <span className="rounded bg-white/5 px-1 text-[9px] text-slate-300">
                          {NBA_DIVISION_LABELS[c.division]}
                        </span>
                      )}
                      {inj && inj.status !== "ACTIVE" && (
                        <span
                          className={`rounded border px-1 text-[9px] font-semibold ${
                            inj.status === "OUT" || inj.status === "DOUBTFUL"
                              ? "border-rose-400/45 bg-rose-500/15 text-rose-200"
                              : "border-amber-400/45 bg-amber-500/15 text-amber-200"
                          }`}
                          title={`ESPN ${inj.rawStatus}: ${inj.comment}`}
                        >
                          {inj.status === "OUT" ? "OUT" : "GTD"}
                        </span>
                      )}
                      {c.advancesCollection && (
                        <span className="rounded border border-violet-500/40 bg-violet-500/15 px-1 text-[9px] font-semibold text-violet-300">
                          Need
                        </span>
                      )}
                      {c.questLabels.slice(0, 1).map((ql) => (
                        <span
                          key={ql}
                          className="rounded border border-emerald-400/35 bg-emerald-500/15 px-1 text-[8.5px] font-semibold text-emerald-200"
                          title="Crafting mints 1st-Owner cards eligible for this League Quest"
                        >
                          +{ql}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="col-span-2 text-right font-semibold text-slate-200">
                    {c.player.averageL10 !== null ? c.player.averageL10 : "--"}
                  </div>

                  <div className="col-span-2 text-right">
                    <div className="font-semibold text-amber-300">
                      {c.pullChancePct.toFixed(1)}%
                    </div>
                    {c.oddsMultiplier > 1.05 && (
                      <div className="text-[9px] text-emerald-300">
                        {c.oddsMultiplier.toFixed(1)}x
                      </div>
                    )}
                  </div>

                  <div className="col-span-3 flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => void openInActiveTab(c.player.marketUrl)}
                      className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                        c.player.floorCents !== null
                          ? "bg-slate-800 text-emerald-300 hover:bg-slate-700"
                          : "bg-slate-800/50 text-slate-400 hover:bg-slate-800"
                      }`}
                    >
                      {c.player.floorCents !== null
                        ? formatMoney(c.player.floorCents, currency)
                        : "Market"}
                    </button>
                    <button
                      type="button"
                      onClick={() => excludePlayer(c.player.playerSlug)}
                      className="rounded p-0.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                      title="Exclude player (already seen in draw)"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

function SortArrow({ active, asc }: { active: boolean; asc: boolean }) {
  if (!active) return null;
  return asc ? (
    <ArrowUp className="h-2.5 w-2.5 text-amber-400" />
  ) : (
    <ArrowDown className="h-2.5 w-2.5 text-amber-400" />
  );
}
