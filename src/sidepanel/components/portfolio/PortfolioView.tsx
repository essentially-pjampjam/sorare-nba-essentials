import { ArrowDownRight, ArrowUpRight, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import {
  buildHoldings,
  buildPortfolioHoldingsCsv,
  computeAccountActivityStats,
  computePortfolioHealth,
  computePortfolioPnl,
  computeRarityBreakdown,
  describePortfolioChange,
  getLiveFloorCents,
  needsOwnershipCheck,
  summarizePortfolioSeries,
  type CardPnlHighlight,
  type PortfolioChange,
  type PortfolioPnlSummary,
} from "../../../calculators/portfolioMath";
import type {
  Currency,
  GalleryCard,
  PortfolioPnlResult,
  PortfolioRarityScope,
  PortfolioSnapshot,
  PortfolioTimeRange,
  Rarity,
} from "../../../shared/types";
import { formatMoney } from "../../utils/format";
import {
  countCards,
  formatAge,
  formatDay,
  formatDayTime,
  formatSignedMoney,
  formatSignedPct,
  gainClass,
  RARITY_LOOK,
} from "./format";
import { PlayerSales, type PlayerSalesTarget } from "./PlayerSales";
import { CardsFold, CountedFold, DealsFold, SellFold, WalletFold } from "./PortfolioFolds";
import { ValueChart } from "./ValueChart";

const RANGES: Array<{ id: PortfolioTimeRange; label: string; long: string }> = [
  { id: "24h", label: "24H", long: "the last 24 hours" },
  { id: "day", label: "7D", long: "the last 7 days" },
  { id: "week", label: "30D", long: "the last 30 days" },
  { id: "month", label: "6M", long: "the last 6 months" },
  { id: "year", label: "1Y", long: "the last year" },
  { id: "all", label: "All", long: "all time" },
];
/** Tried in this order while the manager has not picked a range. */
const DEFAULT_RANGES: PortfolioTimeRange[] = ["week", "month", "year", "all"];
const DAY_MS = 24 * 60 * 60 * 1000;

export interface PortfolioViewProps {
  /** Gallery cards with prices already in `currency`. */
  cards: GalleryCard[];
  currency: Currency;
  eurToUsd: number;
  snapshots: PortfolioSnapshot[];
  /** All-rarity sync result, null before the first sync. */
  pnl: PortfolioPnlResult | null;
  nowMs: number;
  syncing: boolean;
  syncMessage: string | null;
  error: string | null;
  onSync: () => void;
  onExport: (csv: string, scope: PortfolioRarityScope) => void;
  player: PlayerSalesTarget | null;
  onPlayer: (target: { playerSlug: string; playerName: string; rarity: Rarity } | null) => void;
}

/** "3h ago", or the oldest age when some prices are a day older than others. */
function priceAgeText(cards: GalleryCard[], nowMs: number): string {
  const times = cards.flatMap((c) =>
    getLiveFloorCents(c) !== null && c.floorCheckedAtMs ? [c.floorCheckedAtMs] : [],
  );
  if (times.length === 0) return "";
  const oldest = times.reduce((a, b) => Math.min(a, b));
  const newest = times.reduce((a, b) => Math.max(a, b));
  return newest - oldest > DAY_MS
    ? `, oldest price ${formatAge(oldest, nowMs)}`
    : `, ${formatAge(oldest, nowMs)}`;
}

function countChangeText(change: PortfolioChange): string {
  const parts: string[] = [];
  if (change.cardCountDiff !== 0) {
    parts.push(
      `${countCards(Math.abs(change.cardCountDiff))} ${change.cardCountDiff > 0 ? "added" : "gone"}`,
    );
  }
  if (change.pricedCountDiff !== 0) {
    const n = Math.abs(change.pricedCountDiff);
    parts.push(`${n} ${change.pricedCountDiff > 0 ? "more" : "fewer"} with a price`);
  }
  return parts.join(", ");
}

function ChangeLine({
  change,
  currency,
  period,
}: {
  change: PortfolioChange;
  currency: Currency;
  period: string;
}) {
  if (change.priceCents === null) {
    const counts = countChangeText(change);
    return (
      <p className="text-xs tabular-nums text-slate-300">
        Value {formatSignedMoney(change.totalCents, currency)} {period}
        {counts && <span className="text-slate-400"> ({counts})</span>}
      </p>
    );
  }
  const Arrow = change.priceCents < 0 ? ArrowDownRight : ArrowUpRight;
  return (
    <>
      <p className="flex flex-wrap items-center gap-x-1 text-xs tabular-nums text-slate-400">
        <span className={`inline-flex items-center gap-0.5 font-semibold ${gainClass(change.priceCents)}`}>
          {change.priceCents !== 0 && <Arrow className="h-3.5 w-3.5" aria-hidden />}
          {formatSignedMoney(change.priceCents, currency)}
          {change.pricePct !== null && ` (${formatSignedPct(change.pricePct)})`}
        </span>
        <span>from prices {period}</span>
      </p>
      {change.cardsCents !== null && change.cardsCents !== 0 && (
        <p className="text-[11px] tabular-nums text-slate-400">
          {formatSignedMoney(change.cardsCents, currency)} from cards added, gone or newly priced
        </p>
      )}
    </>
  );
}

function ProfitCard({ summary, currency }: { summary: PortfolioPnlSummary; currency: Currency }) {
  const paid = summary.pairedCostBasisCents;
  const now = summary.pairedCurrentValueCents;
  const afterFee = Math.round(now * 0.95) - paid;
  const paidCards = summary.includedCards - summary.freeCards.count - summary.unknownCostCards.count;
  const withoutPrice = paidCards - summary.pairedCards;
  const others = [
    { label: "Free cards (rewards and crafted)", group: summary.freeCards },
    { label: "Price paid unknown", group: summary.unknownCostCards },
  ].filter(({ group }) => group.count > 0);
  return (
    <div className="rounded-xl border border-white/8 bg-inset p-2.5">
      <h4 className="text-xs font-semibold text-slate-100">Profit on cards you bought</h4>
      {summary.pairedCards === 0 ? (
        <p className="mt-1 text-[11px] text-slate-400">
          No card has both a known price paid and a price today.
        </p>
      ) : (
        <>
          <dl className="mt-1.5 grid grid-cols-3 gap-2 tabular-nums">
            <div>
              <dt className="text-[11px] text-slate-400">Paid</dt>
              <dd className="text-sm font-semibold text-slate-100">{formatMoney(paid, currency)}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-400">Worth now</dt>
              <dd className="text-sm font-semibold text-slate-100">{formatMoney(now, currency)}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-400">Profit</dt>
              <dd className={`text-sm font-semibold ${gainClass(summary.unrealizedPnlCents)}`}>
                {formatSignedMoney(summary.unrealizedPnlCents, currency)}
                {summary.unrealizedPnlPct !== null && (
                  <span className="block text-[11px]">{formatSignedPct(summary.unrealizedPnlPct)}</span>
                )}
              </dd>
            </div>
          </dl>
          <p className="mt-1 text-[11px] tabular-nums text-slate-400">
            {formatSignedMoney(afterFee, currency)} after the 5% selling fee.{" "}
            {countCards(summary.pairedCards)} counted
            {withoutPrice > 0 ? `, ${withoutPrice} without a price today left out` : ""}.
          </p>
        </>
      )}
      {others.length > 0 && (
        <div className="mt-1.5 space-y-0.5 border-t border-white/8 pt-1.5 text-[11px] text-slate-300">
          {others.map(({ label, group }) => (
            <div key={label} className="flex justify-between gap-3">
              <span>{label}</span>
              <span className="shrink-0 tabular-nums">
                {countCards(group.count)}, {formatMoney(group.valueCents, currency)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Movers({
  summary,
  currency,
  onPick,
}: {
  summary: PortfolioPnlSummary;
  currency: Currency;
  onPick: (row: CardPnlHighlight) => void;
}) {
  const lists = [
    { title: "Up the most", rows: summary.topGainers },
    { title: "Down the most", rows: summary.topLosers },
  ].filter((l) => l.rows.length > 0);
  if (lists.length === 0) return null;
  return (
    <div className="rounded-xl border border-white/8 bg-inset p-2.5">
      <h4 className="text-xs font-semibold text-slate-100">Since you bought them</h4>
      <div className="mt-1 grid grid-cols-2 gap-3">
        {lists.map((list) => (
          <div key={list.title} className="min-w-0">
            <div className="text-[11px] text-slate-400">{list.title}</div>
            {list.rows.map((row) => (
              <button
                key={row.cardSlug}
                type="button"
                onClick={() => onPick(row)}
                title="Show last sales"
                className="flex min-h-6 w-full items-center justify-between gap-2 rounded text-left text-[11px] hover:bg-raised"
              >
                <span className="truncate text-slate-200">{row.playerName}</span>
                <span className={`shrink-0 font-semibold tabular-nums ${gainClass(row.pnlCents)}`}>
                  {formatSignedMoney(row.pnlCents ?? 0, currency)}
                </span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function SyncButton({
  label,
  syncing,
  onSync,
  big,
}: {
  label: string;
  syncing: boolean;
  onSync: () => void;
  big?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onSync}
      disabled={syncing}
      title="Checks today's prices of your Pro cards and reads your buys and sales"
      className={`jam-btn-secondary inline-flex items-center gap-1.5 rounded-lg font-semibold disabled:opacity-50 ${
        big ? "px-4 py-2 text-xs" : "px-2.5 py-1 text-[11px]"
      }`}
    >
      <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} aria-hidden />
      {syncing ? "Syncing..." : label}
    </button>
  );
}

/** The whole portfolio screen from ready data. It loads nothing itself, so tests can render it. */
export function PortfolioView({
  cards,
  currency,
  eurToUsd,
  snapshots,
  pnl,
  nowMs,
  syncing,
  syncMessage,
  error,
  onSync,
  onExport,
  player,
  onPlayer,
}: PortfolioViewProps) {
  const [pickedScope, setScope] = useState<PortfolioRarityScope>("all");
  const [pickedRange, setPickedRange] = useState<PortfolioTimeRange | null>(null);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const breakdown = useMemo(() => computeRarityBreakdown(cards), [cards]);
  // Back to all cards when the last card of the picked rarity is gone.
  const scope = cards.some((c) => c.rarity === pickedScope) ? pickedScope : "all";
  const scopedCards = useMemo(
    () => cards.filter((c) => (scope === "all" ? c.rarity !== "common" : c.rarity === scope)),
    [cards, scope],
  );
  const health = useMemo(() => computePortfolioHealth(scopedCards), [scopedCards]);
  const holdings = useMemo(
    () => buildHoldings(scopedCards, pnl?.records ?? [], currency, eurToUsd),
    [scopedCards, pnl, currency, eurToUsd],
  );
  const summary = useMemo(() => computePortfolioPnl(holdings), [holdings]);
  const unreadCount = useMemo(() => {
    const known = new Map((pnl?.records ?? []).map((r) => [r.cardSlug, r] as const));
    return scopedCards.filter((c) => needsOwnershipCheck(known.get(c.slug), undefined)).length;
  }, [scopedCards, pnl]);
  const deals = useMemo(
    () => (pnl?.deals ?? []).filter((d) => scope === "all" || d.rarity === scope),
    [pnl, scope],
  );
  const dealStats = useMemo(() => computeAccountActivityStats(deals), [deals]);

  const pointsByRange = useMemo(
    () =>
      new Map(
        RANGES.map(
          (r) =>
            [
              r.id,
              summarizePortfolioSeries(snapshots, scope, currency, r.id, nowMs, eurToUsd),
            ] as const,
        ),
      ),
    [snapshots, scope, currency, nowMs, eurToUsd],
  );
  const hasLine = (id: PortfolioTimeRange) => (pointsByRange.get(id)?.points.length ?? 0) >= 2;
  const range =
    pickedRange && hasLine(pickedRange)
      ? pickedRange
      : (DEFAULT_RANGES.find(hasLine) ?? "all");
  const points = pointsByRange.get(range)?.points ?? [];
  const lastPoint = pointsByRange.get("all")?.lastPoint ?? null;

  const priced = scopedCards.filter((c) => getLiveFloorCents(c) !== null);
  const active = activeIdx !== null ? (points[activeIdx] ?? null) : null;
  const change = describePortfolioChange(points, active ? (activeIdx ?? 0) : undefined);

  if (breakdown.totalProCards === 0) {
    return <p className="py-3 text-center text-xs text-slate-400">No Pro cards in this gallery yet.</p>;
  }

  const errorLine = error && (
    <p role="alert" className="text-[11px] text-rose-300">
      Sync stopped: {error}
    </p>
  );
  const progressLine = syncing && (
    <p role="status" className="text-[11px] text-slate-400">
      {syncMessage ?? "Starting..."}
    </p>
  );

  const wasChecked = scopedCards.some((c) => c.floorCheckedAtMs !== undefined);
  if (priced.length === 0 && !lastPoint && scope === "all" && !pnl && !wasChecked) {
    return (
      <div className="space-y-2 py-3 text-center">
        <p className="text-sm font-semibold text-slate-100">What are your cards worth?</p>
        <p className="mx-auto max-w-xs text-xs text-slate-400">
          Checks today's lowest price of your {countCards(breakdown.totalProCards)} and reads what you
          paid. With many cards this takes a few minutes.
        </p>
        <SyncButton label="Get my portfolio value" syncing={syncing} onSync={onSync} big />
        {progressLine}
        {errorLine}
      </div>
    );
  }

  const headlineCents = active
    ? active.totalFloorCents
    : priced.length > 0
      ? health.totalFloorCents
      : (lastPoint?.totalFloorCents ?? null);
  const dayLabel = (ms: number) =>
    range === "24h" || range === "day" ? formatDayTime(ms, nowMs) : formatDay(ms, nowMs);
  const caption = active
    ? `${formatDayTime(active.capturedAtMs, nowMs)}, ${active.pricedCardCount} of ${countCards(active.cardCount)} priced`
    : priced.length > 0
      ? `${priced.length} of ${countCards(scopedCards.length)} priced${priceAgeText(priced, nowMs)}`
      : lastPoint
        ? `Last saved ${formatDay(lastPoint.capturedAtMs, nowMs)}. Sync to see today's value.`
        : wasChecked
          ? "None of these cards has a price right now."
          : "No prices yet. Sync to see today's value.";
  const pickRow = (row: CardPnlHighlight) => {
    if (row.rarity === "common") return;
    onPlayer({ playerSlug: row.playerSlug, playerName: row.playerName, rarity: row.rarity });
  };

  return (
    <div className="space-y-2.5">
      <div>
        <div className="flex items-start justify-between gap-2">
          <p className="text-[28px] font-bold leading-tight tabular-nums text-slate-50">
            {formatMoney(headlineCents, currency)}
          </p>
          <SyncButton label="Sync" syncing={syncing} onSync={onSync} />
        </div>
        <p className="text-[11px] tabular-nums text-slate-400">{caption}</p>
        {/* Fixed height: the chart must not jump away from the mouse while it moves. */}
        {points.length >= 2 && (
          <div className="mt-1 min-h-9">
            {change && <ChangeLine
              change={change}
              currency={currency}
              period={
                active
                  ? `${formatDay(change.fromMs, nowMs)} to ${formatDay(change.toMs, nowMs)}`
                  : `since ${dayLabel(change.fromMs)}`
              }
            />}
          </div>
        )}
        {progressLine}
        {errorLine}
      </div>

      {points.length >= 2 ? (
        <div>
          <ValueChart
            points={points.map((p) => ({ timestampMs: p.capturedAtMs, valueCents: p.totalFloorCents }))}
            currency={currency}
            guideCents={points[0].totalFloorCents}
            label={`Portfolio value from ${formatMoney(points[0].totalFloorCents, currency)} to ${formatMoney(points[points.length - 1].totalFloorCents, currency)}, ${formatDay(points[0].capturedAtMs, nowMs)} to ${formatDay(points[points.length - 1].capturedAtMs, nowMs)}`}
            describePoint={(p) => dayLabel(p.timestampMs)}
            activeIdx={activeIdx}
            onActiveIdx={setActiveIdx}
          />
          <div className="mt-1.5 grid grid-cols-6 gap-1" role="group" aria-label="Period of the chart">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                disabled={!hasLine(r.id)}
                onClick={() => {
                  setPickedRange(r.id);
                  setActiveIdx(null);
                }}
                aria-pressed={range === r.id}
                title={hasLine(r.id) ? `Show ${r.long}` : `Not enough prices saved in ${r.long}`}
                className={`rounded-lg py-1 text-[11px] font-semibold ${
                  range === r.id
                    ? "bg-sky-500/20 text-sky-100"
                    : "text-slate-400 hover:text-slate-200 disabled:text-slate-600"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        lastPoint && (
          <p className="rounded-xl border border-white/8 bg-inset p-3 text-center text-[11px] text-slate-400">
            Saved {formatDayTime(lastPoint.capturedAtMs, nowMs)}. The line starts after your next price
            check.
          </p>
        )
      )}

      {breakdown.activeRarityCount > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Rarity">
          {[
            { id: "all" as const, label: "All", dot: null, cents: breakdown.totalProFloorCents, share: null },
            ...breakdown.items
              .filter((i) => i.cardCount > 0)
              .map((i) => ({
                id: i.rarity,
                label: RARITY_LOOK[i.rarity].label,
                dot: RARITY_LOOK[i.rarity].dot,
                cents: i.totalFloorCents,
                share: breakdown.totalProFloorCents > 0 && i.pricedCount > 0 ? i.sharePct : null,
              })),
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setScope(item.id);
                setActiveIdx(null);
              }}
              aria-pressed={scope === item.id}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] tabular-nums ${
                scope === item.id
                  ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                  : "border-white/8 bg-inset text-slate-300 hover:bg-raised"
              }`}
            >
              {item.dot && <span className={`h-2 w-2 rounded-full ${item.dot}`} aria-hidden />}
              <span className="font-semibold">{item.label}</span>
              {item.cents > 0 ? formatMoney(item.cents, currency) : "no price"}
              {item.share !== null && <span className="opacity-75">{Math.round(item.share)}%</span>}
            </button>
          ))}
        </div>
      )}

      {pnl ? (
        <>
          <ProfitCard summary={summary} currency={currency} />
          {unreadCount > 0 && (
            <p className="text-[11px] text-amber-200">
              The price paid of {countCards(unreadCount)} is not read yet. Sync to try again.
            </p>
          )}
          <Movers summary={summary} currency={currency} onPick={pickRow} />
        </>
      ) : (
        <p className="text-[11px] text-slate-400">Sync to see what you paid and your profit.</p>
      )}

      {player && (
        <PlayerSales
          key={`${player.playerSlug}-${player.rarity}`}
          target={player}
          currency={currency}
          onClose={() => onPlayer(null)}
        />
      )}

      <div className="space-y-1.5">
        {priced.length > 0 && <SellFold health={health} currency={currency} />}
        {pnl && (
          <>
            <DealsFold
              deals={deals}
              stats={dealStats}
              paidForOwnedCents={summary.totalCostBasisCents}
              readCount={pnl.tradesTruncated ? (pnl.deals?.length ?? 0) : null}
              currency={currency}
              nowMs={nowMs}
            />
            <WalletFold cashFlow={pnl.cashFlow ?? null} currency={currency} />
            <CardsFold
              summary={summary}
              cards={scopedCards}
              currency={currency}
              nowMs={nowMs}
              onPick={pickRow}
              onExport={() => onExport(buildPortfolioHoldingsCsv(holdings, currency), scope)}
            />
          </>
        )}
        <CountedFold />
      </div>
    </div>
  );
}
