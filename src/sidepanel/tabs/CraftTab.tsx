import { ArrowDown, ArrowUp, ChevronRight, ExternalLink, Loader2, RefreshCw, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { craftClock } from "../../calculators/craftClock";
import { DEFAULT_CRAFT_CLUES, evaluateCraftPool } from "../../calculators/craftAdvisorMath";
import { pickPlayersToPrice } from "../../calculators/craftOdds";
import { evaluateLiveCraftBoard } from "../../calculators/liveCraftMath";
import { normalizePlayerName } from "../../calculators/lineupOptimizerMath";
import {
  LIVE_CRAFT_DRAW_CONFIGS,
  NBA_DIVISIONS,
  NBA_DIVISION_LABELS,
  NBA_GAMEPLAY_TIER_META,
  NBA_POSITION_LABELS,
  RARITY_META,
} from "../../shared/constants";
import { buildCraftPoolUrl, buildCraftUrl, buildEssenceHistoryUrl } from "../../shared/routes";
import type {
  CraftClueFilter,
  CraftPoolResult,
  Currency,
  InjuryReportEntry,
  LiveCraftAnalysis,
  LiveCraftBefore,
  LiveCraftOverlayPayload,
  LiveCraftStep,
  NbaDivision,
  NbaPosition,
  Rarity,
} from "../../shared/types";
import { openInActiveTab } from "../api";
import { formatMoney } from "../utils/format";

type CraftSortField = "stars" | "pullChance" | "floor" | "l10" | "name";

interface CraftTabProps {
  craftPool: CraftPoolResult | null;
  rarity: Rarity;
  currency: Currency;
  isLoading: boolean;
  isPricing: boolean;
  collectionNeedSlugs: Set<string>;
  injuriesByName?: Record<string, InjuryReportEntry>;
  /** Leave out while the balance was never read: 0 would be a wrong answer. */
  essenceBalance?: number;
  craftThreshold?: number;
  liveCraft?: LiveCraftOverlayPayload | null;
  isLiveCraftSyncing?: boolean;
  onSyncLiveCraft?: () => void;
  onLoadPool: (forceRefresh?: boolean) => void;
  onPriceTopCandidates: (playerSlugs: string[]) => void;
}

const POSITIONS: NbaPosition[] = ["basketball_guard", "basketball_forward", "basketball_center"];
/** Football clues that also turn up in Sorare's page data. */
const NOT_NBA_CLUE = /country|competition|league|nation/i;
const STAGES = ["Best star", "Clues", "Pick", "Keep"];
const SMALL_BUTTON = "jam-btn-secondary inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold disabled:opacity-50";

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
  liveCraft = null,
  isLiveCraftSyncing = false,
  onSyncLiveCraft,
  onLoadPool,
  onPriceTopCandidates,
}: CraftTabProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const rarityLabel = RARITY_META[rarity].label;
  const snapshot = liveCraft?.snapshot ?? null;
  const hasTimer = Boolean(snapshot?.promoEvent || snapshot?.promoEvents?.length);
  useEffect(() => {
    if (!hasTimer) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [hasTimer]);

  const analysis = useMemo((): LiveCraftAnalysis | null => {
    const live = liveCraft?.analysis?.rarity === rarity ? liveCraft.analysis : null;
    // During a draw both the page and this panel show the background's own answer.
    if (!craftPool || (live && live.mode !== "pre_craft")) return live;
    return evaluateLiveCraftBoard(craftPool.players, snapshot, {
      rarity,
      currency,
      collectionNeedSlugs,
      craftCostEssence: craftThreshold,
      essenceBalance,
      pricedSlugs: craftPool.pricedSlugs,
      rules: craftPool.rules,
      nowMs,
    });
  }, [collectionNeedSlugs, craftPool, craftThreshold, currency, essenceBalance, liveCraft, nowMs, rarity, snapshot]);

  const boardSlugs = (analysis?.slots ?? []).flatMap((s) => s.revealedCard?.playerSlug || []);
  const slugsToPrice = craftPool ? pickPlayersToPrice(craftPool.players, boardSlugs, craftPool.pricedSlugs) : boardSlugs;
  const priceButton = (label: string) => (
    <button
      type="button"
      disabled={isPricing}
      onClick={() => onPriceTopCandidates(slugsToPrice)}
      className="jam-btn-primary inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold text-slate-950 disabled:opacity-50"
    >
      {isPricing && <Loader2 className="h-3 w-3 animate-spin" />}
      {isPricing ? "Getting prices..." : label}
    </button>
  );

  const pageButtons = (
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold text-slate-100">{rarityLabel} crafting</h2>
      <div className="flex items-center gap-1">
        {onSyncLiveCraft && (
          <button
            type="button"
            disabled={isLiveCraftSyncing}
            onClick={onSyncLiveCraft}
            title="Read your Essence, clues and draw from your open Sorare craft page"
            className={SMALL_BUTTON}
          >
            <RefreshCw className={`h-3 w-3 ${isLiveCraftSyncing ? "animate-spin" : ""}`} />
            Read page
          </button>
        )}
        <button type="button" onClick={() => void openInActiveTab(buildCraftUrl(rarity))} className={SMALL_BUTTON}>
          Craft page
          <ExternalLink className="h-3 w-3" />
        </button>
      </div>
    </div>
  );

  if (craftPool && craftPool.players.length === 0) {
    return (
      <div className="rounded-2xl border border-white/8 bg-card p-4 text-center">
        <h2 className="text-sm font-semibold text-slate-100">Sorare has no {rarityLabel} crafting right now.</h2>
        <p className="mt-1 text-xs text-slate-300">Choose another rarity at the top to craft.</p>
      </div>
    );
  }
  if (!craftPool && isLoading) {
    return (
      <div className="rounded-xl border border-white/8 bg-card p-4 text-center text-xs text-slate-300">
        Loading the {rarityLabel} card pool...
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {pageButtons}
      {analysis?.step && (
        <StepCard step={analysis.step}>
          {analysis.step.needsPrices && slugsToPrice.length > 0 && priceButton(slugsToPrice.some((slug) => boardSlugs.includes(slug)) ? `Get prices of these ${boardSlugs.length} cards` : "Get more prices")}
          {analysis.before && (
            <BeforeRows
              before={analysis.before}
              currency={currency}
              priced={analysis.pricedPlayerCount}
              players={analysis.totalPoolCount}
              pricesLeft={slugsToPrice.length > 0}
              priceButton={craftPool && slugsToPrice.length > 0 ? priceButton("Get prices") : null}
            />
          )}
        </StepCard>
      )}
      {analysis?.mode === "post_pick" && <BoardCards analysis={analysis} currency={currency} />}

      {!craftPool && (
        <div className="rounded-2xl border border-dashed border-white/10 bg-card p-4 text-center">
          <p className="text-xs text-slate-300">
            Load the cards you can craft to see your chances, the worth of a craft and which clue to use.
          </p>
          <button
            type="button"
            onClick={() => onLoadPool(false)}
            className="jam-btn-primary mt-3 min-h-7 cursor-pointer rounded-xl px-4 py-1.5 text-xs font-semibold text-slate-950"
          >
            Load Live {rarityLabel} Pool
          </button>
        </div>
      )}

      {analysis && analysis.totalPoolCount > 0 && analysis.mode !== "post_pick" && (
        <Fold title="All clues">
          <ul className="space-y-1.5">
            {analysis.clueAdvice.map((a) => (
              <li key={a.clueType} className="rounded-lg bg-inset px-2 py-1.5">
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  <span className="font-semibold text-slate-100">
                    {a.label}
                    {a.clueBalance !== null && (
                      <span className="ml-1 font-normal text-slate-400">
                        you have {a.clueBalance}{a.priceKnown && `, it costs ${a.clueCost}`}
                      </span>
                    )}
                  </span>
                  <span className={`font-semibold ${a.verdict === "RECOMMENDED" ? "text-emerald-300" : "text-slate-300"}`}>
                    {a.verdictLabel}
                  </span>
                </div>
                <div className="text-slate-300">{a.reason}</div>
              </li>
            ))}
            {(snapshot?.extraClues ?? [])
              .filter((c) => c.rarity === rarity && Boolean(c.amount) && !NOT_NBA_CLUE.test(`${c.key} ${c.label}`))
              .map((c) => (
                <li key={c.key} className="rounded-lg bg-inset px-2 py-1.5 text-slate-300">
                  <span className="font-semibold text-slate-100">{c.label}</span>
                  {` you have ${c.amount}.`} This clue is new. We cannot say yet what it adds.
                </li>
              ))}
          </ul>
        </Fold>
      )}

      {craftPool && (
        <PoolList
          craftPool={craftPool}
          rarity={rarity}
          currency={currency}
          isPricing={isPricing}
          collectionNeedSlugs={collectionNeedSlugs}
          injuriesByName={injuriesByName}
          liveCraft={liveCraft}
          drawType={analysis && analysis.mode !== "pre_craft" ? analysis.drawType : "any"}
          onPriceTopCandidates={onPriceTopCandidates}
        />
      )}

      <LastCrafts liveCraft={liveCraft} rarity={rarity} />

      {craftPool && (
        <Fold title="How this is counted">
          <ul className="list-disc space-y-1 pl-4 text-slate-300">
            <li>Sorare publishes the chance per star. The chance of one player is our own guess: more of his cards left means a higher chance.</li>
            <li>Sorare removes your oldest 1,000 Essence for each craft. NBA has one card pool, so the kind of Essence you have does not change your chances.</li>
            <li>Chances with clues come from many test draws with these numbers. Nothing about your hidden cards is read.</li>
            <li>Prices are the cheapest Instant Buy cards of this season, because a craft gives a card of this season. Offers in crypto are not counted.</li>
            <li>
              Until enough prices are loaded, clues and picks are compared by stars: each extra star counts double. That is a rule of thumb, so no
              keep or return advice is based on it.
            </li>
            <li>
              Returning a card gives {Math.round((craftPool.rules?.refundRatio ?? 0.2) * craftThreshold)} Essence. Its worth depends on what a
              craft brings in on average.
            </li>
          </ul>
          <div className="mt-2 flex flex-wrap gap-1">
            <button type="button" onClick={() => void openInActiveTab(buildCraftPoolUrl(rarity))} className={SMALL_BUTTON}>
              Card pool on Sorare
              <ExternalLink className="h-3 w-3" />
            </button>
            <button type="button" onClick={() => void openInActiveTab(buildEssenceHistoryUrl())} className={SMALL_BUTTON}>
              Essence history
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        </Fold>
      )}
    </div>
  );
}

function Fold({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <details className="cascade-section rounded-xl border border-white/8 bg-card text-[11px]">
      <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 px-2.5 py-1.5 hover:bg-white/[0.03]">
        <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-slate-400" />
        <span className="font-semibold text-slate-200">{title}</span>
        {hint && <span className="ml-auto text-slate-400">{hint}</span>}
      </summary>
      <div className="border-t border-white/8 p-2.5">{children}</div>
    </details>
  );
}

/** The one thing to do now, with the same words as the helper on the craft page. */
function StepCard({ step, children }: { step: LiveCraftStep; children?: ReactNode }) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const expiresAtMs = step.clock?.expiresAtMs ?? null;
  useEffect(() => {
    if (expiresAtMs === null) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [expiresAtMs]);
  const clock = step.clock && craftClock(expiresAtMs, nowMs);
  const lateTitle = clock?.level === "now" ? step.clock?.lateTitle : undefined;
  const titleColor = lateTitle ? "text-rose-200" : { do: "text-sky-200", good: "text-emerald-200", attention: "text-amber-200" }[step.tone];
  return (
    <section aria-label="What to do now" className="space-y-1.5 rounded-2xl border border-white/10 bg-card p-3 text-xs">
      <ol className="flex justify-between text-[11px]">
        {STAGES.map((name, i) => (
          <li
            key={name}
            aria-current={i === step.stage ? "step" : undefined}
            className={`flex items-center gap-1 ${i === step.stage ? "font-bold text-sky-100" : "text-slate-400"}`}
          >
            <span className={`h-2 w-2 rounded-full border ${i === step.stage ? "border-sky-400 bg-sky-400" : "border-slate-500"}`} />
            {name}
          </li>
        ))}
      </ol>
      <h3 className={`text-base leading-snug font-bold ${titleColor}`}>{lateTitle ?? step.title}</h3>
      <p className="text-slate-200">{step.why}</p>
      {step.facts.map((fact) => (
        <p key={fact} className="font-semibold tabular-nums text-slate-100">
          {fact}
        </p>
      ))}
      {clock && (
        <p className={`font-semibold tabular-nums ${{ calm: "text-slate-300", soon: "text-amber-200", now: "text-rose-200", over: "text-rose-200" }[clock.level]}`}>
          {clock.text}
        </p>
      )}
      {children}
    </section>
  );
}

function BeforeRows({
  before,
  currency,
  priced,
  players,
  pricesLeft,
  priceButton,
}: {
  before: LiveCraftBefore;
  currency: Currency;
  priced: number;
  players: number;
  pricesLeft: boolean;
  priceButton: ReactNode;
}) {
  return (
    <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-white/8 pt-2 text-slate-300">
        <dt>One craft is worth</dt>
        <dd className="text-right font-semibold text-slate-100">
          {before.averageCents !== null
            ? `about ${formatMoney(before.averageCents, currency)}`
            : pricesLeft || priced === 0
              ? "not known yet"
              : "not known: too few cards for sale"}
          <span className="block font-normal text-slate-400">
            {priced} of {players} players have a price
          </span>
        </dd>
        {before.neededCount > 0 && (
          <>
            <dt>Needed for your loaded collections</dt>
            <dd className="text-right font-semibold text-slate-100">
              {before.neededCount} player{before.neededCount === 1 ? "" : "s"}, {before.neededPct}% per craft
            </dd>
          </>
        )}
        {before.event && (
          <>
            <dt>Event</dt>
            <dd className="text-right font-semibold text-slate-100">{before.event}</dd>
          </>
        )}
      </dl>
      {before.fullClues.length > 0 && (
        <p className="font-semibold text-amber-200">Almost full, new clues will be lost: {before.fullClues.join(", ")}</p>
      )}
      {before.averageCents === null && priceButton}
    </>
  );
}

function BoardCards({ analysis, currency }: { analysis: LiveCraftAnalysis; currency: Currency }) {
  const starsOf = (s: LiveCraftAnalysis["slots"][number]): number => (s.gameplayTier ? NBA_GAMEPLAY_TIER_META[s.gameplayTier].stars : 0);
  const shown = analysis.slots
    .filter((s) => s.revealedCard !== null)
    .sort((a, b) => Number(b.status === "picked") - Number(a.status === "picked") || (b.floorCents ?? -1) - (a.floorCents ?? -1) || starsOf(b) - starsOf(a));
  if (shown.length === 0) return null;
  return (
    <ul aria-label="Cards of this draw" className="divide-y divide-white/5 rounded-xl border border-white/8 bg-card px-2.5 text-xs">
      {shown.map((s) => (
        <li key={s.cardId} className="flex items-center gap-2 py-1.5">
          <span className="w-9 shrink-0 font-semibold tabular-nums text-slate-300">{s.gameplayTier ? `${starsOf(s)}★` : "--"}</span>
          <span className="min-w-0 flex-1 truncate text-slate-100">{s.revealedCard?.playerName}</span>
          {s.needed && <span className="shrink-0 text-[11px] font-semibold text-emerald-300">Needed</span>}
          {s.status === "picked" && <span className="shrink-0 rounded bg-sky-500/20 px-1.5 text-[11px] font-semibold text-sky-100">Your card</span>}
          <span className="shrink-0 font-semibold tabular-nums text-slate-100">
            {s.floorCents !== null ? formatMoney(s.floorCents, currency) : <span className="font-normal text-slate-400">no price</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function LastCrafts({ liveCraft, rarity }: { liveCraft: LiveCraftOverlayPayload | null; rarity: Rarity }) {
  const rows = (liveCraft?.snapshot?.recentCrafts ?? []).filter((c) => c.rarity === rarity);
  if (rows.length === 0) return null;
  const stars = rows.map((c) => NBA_GAMEPLAY_TIER_META[c.gameplayTier].stars);
  return (
    <Fold title="Your last crafts" hint={`${rows.length}, average ${(stars.reduce((s, v) => s + v, 0) / stars.length).toFixed(1)}★`}>
      <ul className="space-y-1 text-slate-300">
        {rows.slice(0, 10).map((c) => (
          <li key={c.id} className="flex justify-between gap-2">
            <span className="truncate">
              {NBA_GAMEPLAY_TIER_META[c.gameplayTier].stars}★ {c.playerName}
            </span>
            <span className="shrink-0 text-slate-400">
              {LIVE_CRAFT_DRAW_CONFIGS[c.drawType].shortLabel}, {new Date(c.seenAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
            </span>
          </li>
        ))}
      </ul>
    </Fold>
  );
}

function PoolList({
  craftPool,
  rarity,
  currency,
  isPricing,
  collectionNeedSlugs,
  injuriesByName,
  liveCraft,
  drawType,
  onPriceTopCandidates,
}: Pick<CraftTabProps, "rarity" | "currency" | "isPricing" | "collectionNeedSlugs" | "onPriceTopCandidates"> & {
  craftPool: CraftPoolResult;
  injuriesByName: Record<string, InjuryReportEntry>;
  liveCraft: LiveCraftOverlayPayload | null;
  drawType: CraftClueFilter["drawType"];
}) {
  const [clues, setClues] = useState<CraftClueFilter>(DEFAULT_CRAFT_CLUES);
  const [sortField, setSortField] = useState<CraftSortField>("stars");
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const drawOdds = liveCraft?.snapshot?.drawOdds;
  const drawMix = liveCraft?.snapshot?.chestsByRarity?.[rarity]?.drawMix;

  const evaluation = useMemo(
    () => evaluateCraftPool(craftPool.players, { ...clues, drawType }, collectionNeedSlugs, drawOdds, drawMix),
    [clues, collectionNeedSlugs, craftPool, drawMix, drawOdds, drawType],
  );
  const rows = useMemo(() => {
    const dir = sortAsc ? 1 : -1;
    const value = (c: (typeof evaluation.candidates)[number]): number =>
      sortField === "pullChance"
        ? c.pullChancePct
        : sortField === "floor"
          ? (c.player.floorCents ?? -1)
          : sortField === "l10"
            ? (c.player.averageL10 ?? -1)
            : c.stars;
    return [...evaluation.candidates].sort(
      (a, b) => (sortField === "name" ? a.player.playerName.localeCompare(b.player.playerName) : value(a) - value(b)) * dir,
    );
  }, [evaluation, sortAsc, sortField]);
  const excluded = useMemo(() => {
    const names = new Map(craftPool.players.map((p) => [p.playerSlug, p.playerName]));
    return clues.excludedPlayerSlugs.map((slug) => ({ slug, name: names.get(slug) ?? slug }));
  }, [clues.excludedPlayerSlugs, craftPool]);

  const shownRows = rows.slice(0, 80);
  const tried = new Set(craftPool.pricedSlugs);
  const unpriced = shownRows
    .filter((c) => c.player.floorCents === null && !tried.has(c.player.playerSlug))
    .slice(0, 10)
    .map((c) => c.player.playerSlug);
  const update = (patch: Partial<CraftClueFilter>) => setClues((prev) => ({ ...prev, ...patch }));
  const sortBy = (field: CraftSortField) => {
    setSortAsc(sortField === field ? !sortAsc : field === "name");
    setSortField(field);
  };
  const header = (field: CraftSortField, label: string, className: string) => (
    <button
      type="button"
      onClick={() => sortBy(field)}
      className={`flex min-h-6 cursor-pointer items-center gap-0.5 hover:text-slate-200 ${className}`}
    >
      {label}
      {sortField === field && (sortAsc ? <ArrowUp className="h-3 w-3 text-sky-300" /> : <ArrowDown className="h-3 w-3 text-sky-300" />)}
    </button>
  );
  const selectClass = "min-h-7 rounded-lg border border-white/8 bg-inset px-1.5 py-1 text-slate-200";

  return (
    <Fold title="Players in the pool" hint={`${evaluation.candidates.length} players`}>
      <div className="space-y-2">
        <p className="text-slate-400">
          {drawType === "any" ? "Chance per craft over all four draws." : `Chance per card in this ${LIVE_CRAFT_DRAW_CONFIGS[drawType].shortLabel} draw.`}
          {craftPool.computedAt &&
            ` Pool from ${new Date(craftPool.computedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.`}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="text"
            value={clues.searchQuery}
            aria-label="Search a player or team"
            placeholder="Search a player or team"
            onChange={(e) => update({ searchQuery: e.target.value })}
            className="min-h-7 min-w-36 flex-1 rounded-lg border border-white/8 bg-inset px-2 py-1 text-slate-100 placeholder-slate-400"
          />
          <select
            value={clues.minStars ?? ""}
            aria-label="Fewest stars"
            onChange={(e) => update({ minStars: e.target.value ? Number(e.target.value) : null })}
            className={selectClass}
          >
            <option value="">All stars</option>
            {[2.5, 3, 3.5, 4, 4.5].map((s) => (
              <option key={s} value={s}>
                {s}★ or better
              </option>
            ))}
          </select>
          <select
            value={clues.division}
            aria-label="Division"
            onChange={(e) => update({ division: e.target.value as NbaDivision | "ALL" })}
            className={selectClass}
          >
            <option value="ALL">All divisions</option>
            {NBA_DIVISIONS.map((d) => (
              <option key={d} value={d}>
                {NBA_DIVISION_LABELS[d]}
              </option>
            ))}
          </select>
          {POSITIONS.map((pos) => {
            const active = clues.positions.includes(pos);
            return (
              <button
                key={pos}
                type="button"
                aria-pressed={active}
                onClick={() => update({ positions: active ? clues.positions.filter((p) => p !== pos) : [...clues.positions, pos] })}
                className={`min-h-7 cursor-pointer rounded-lg border px-2 font-semibold ${
                  active ? "border-sky-400/50 bg-sky-500/20 text-sky-100" : "border-white/8 bg-inset text-slate-300 hover:text-white"
                }`}
              >
                {NBA_POSITION_LABELS[pos]}
              </button>
            );
          })}
          {unpriced.length > 0 && (
            <button type="button" disabled={isPricing} onClick={() => onPriceTopCandidates(unpriced)} className={SMALL_BUTTON}>
              {isPricing && <Loader2 className="h-3 w-3 animate-spin" />}
              Get {unpriced.length} price{unpriced.length === 1 ? "" : "s"}
            </button>
          )}
        </div>
        {excluded.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-slate-400">Left out:</span>
            {excluded.map((ex) => (
              <button
                key={ex.slug}
                type="button"
                aria-label={`Put ${ex.name} back`}
                onClick={() => update({ excludedPlayerSlugs: clues.excludedPlayerSlugs.filter((s) => s !== ex.slug) })}
                className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded border border-white/10 bg-inset px-1.5 text-slate-200"
              >
                {ex.name}
                <X className="h-3 w-3" />
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-12 items-center gap-1 border-b border-white/8 font-semibold text-slate-400">
          {header("name", "Player", "col-span-4")}
          {header("stars", "Stars", "col-span-2 justify-end")}
          {header("l10", "L10", "col-span-1 justify-end")}
          {header("pullChance", "Chance", "col-span-2 justify-end")}
          {header("floor", "Price", "col-span-3 justify-end")}
        </div>
        <div className="max-h-80 divide-y divide-white/5 overflow-y-auto">
          {shownRows.length === 0 && <p className="p-3 text-center text-slate-300">No players match.</p>}
          {shownRows.map((c) => {
            const inj = injuriesByName[normalizePlayerName(c.player.playerName)] ?? null;
            return (
              <div key={c.player.playerSlug} className="grid grid-cols-12 items-center gap-1 py-1.5">
                <div className="col-span-4 min-w-0">
                  <div className="font-medium text-slate-100">{c.player.playerName}</div>
                  <div className="flex flex-wrap gap-x-1.5 text-slate-400">
                    <span>{c.player.positions.map((p) => NBA_POSITION_LABELS[p]).join("/") || "NBA"}</span>
                    {c.division && <span>{NBA_DIVISION_LABELS[c.division]}</span>}
                    <span className={c.fewLeft ? "font-semibold text-amber-300" : ""}>
                      {c.fewLeft ? "Only " : ""}
                      {c.player.availableSupply} left
                    </span>
                    {inj && inj.status !== "ACTIVE" && (
                      <span
                        title={`ESPN ${inj.rawStatus}: ${inj.comment}`}
                        className={`font-semibold ${inj.status === "OUT" || inj.status === "DOUBTFUL" ? "text-rose-300" : "text-amber-300"}`}
                      >
                        {{ OUT: "Out", DOUBTFUL: "Doubtful", DAY_TO_DAY: "Day to day", QUESTIONABLE: "Questionable" }[inj.status]}
                      </span>
                    )}
                    {c.advancesCollection && <span className="font-semibold text-emerald-300">Needed</span>}
                  </div>
                </div>
                <div className="col-span-2 text-right font-semibold text-slate-200">{c.stars}★</div>
                <div className="col-span-1 text-right text-slate-300">{c.player.averageL10 !== null ? Math.round(c.player.averageL10) : "--"}</div>
                <div className="col-span-2 text-right font-semibold tabular-nums text-slate-100">
                  {c.pullChancePct.toFixed(c.pullChancePct < 1 ? 2 : 1)}%
                </div>
                <div className="col-span-3 flex items-center justify-end gap-0.5">
                  <button
                    type="button"
                    onClick={() => void openInActiveTab(c.player.marketUrl)}
                    aria-label={`Open the market for ${c.player.playerName}`}
                    className="min-h-6 cursor-pointer rounded px-1 font-semibold text-slate-200 hover:text-sky-200 hover:underline"
                  >
                    {c.player.floorCents !== null ? formatMoney(c.player.floorCents, currency) : "Market"}
                  </button>
                  <button
                    type="button"
                    aria-label={`Leave out ${c.player.playerName}`}
                    title="Leave out: you already saw this player in your draw"
                    onClick={() => update({ excludedPlayerSlugs: [...clues.excludedPlayerSlugs, c.player.playerSlug] })}
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-slate-400 hover:text-slate-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Fold>
  );
}
