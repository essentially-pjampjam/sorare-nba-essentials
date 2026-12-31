import { ChevronDown, Download } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import {
  isFreeAcquisition,
  type AccountActivityStats,
  type CardPnlHighlight,
  type PortfolioHealthSummary,
  type PortfolioPnlSummary,
} from "../../../calculators/portfolioMath";
import type {
  AccountCashFlowSummary,
  AccountDealKind,
  AccountDealRecord,
  Currency,
  GalleryCard,
} from "../../../shared/types";
import { IS_WEB } from "../../../shared/platform";
import { formatMoney } from "../../utils/format";
import {
  countCards,
  formatDay,
  formatSignedMoney,
  formatSignedPct,
  gainClass,
  GOT_LABELS,
  RARITY_LOOK,
} from "./format";

function Fold({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <details className="group rounded-xl border border-white/8 bg-inset">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-2 text-xs font-semibold text-slate-200 [&::-webkit-details-marker]:hidden">
        <span className="flex-1">{title}</span>
        {hint && <span className="font-normal tabular-nums text-slate-400">{hint}</span>}
        <ChevronDown className="h-3.5 w-3.5 text-slate-400 transition group-open:rotate-180" />
      </summary>
      <div className="space-y-1.5 px-2.5 pb-2.5 text-[11px] text-slate-300">{children}</div>
    </details>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "font-semibold text-slate-100" : ""}`}>
      <span>{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );
}

export function SellFold({ health, currency }: { health: PortfolioHealthSummary; currency: Currency }) {
  const amount = (count: number, cents: number) =>
    `${countCards(count)}, ${formatMoney(cents, currency)}`;
  return (
    <Fold title="What could I sell now?">
      <Row label="Not in use" value={amount(health.liquidCount, health.liquidFloorCents)} />
      {health.inLineupCount > 0 && (
        <Row label="In a lineup" value={amount(health.inLineupCount, health.inLineupFloorCents)} />
      )}
      {health.vaultCount > 0 && (
        <Row
          label="Sealed in the Vault, can't be sold"
          value={amount(health.vaultCount, health.vaultFloorCents)}
        />
      )}
      <Row
        strong
        label="Cash for all but the sealed cards, after the 5% fee"
        value={formatMoney(health.netLiquidationCents, currency)}
      />
    </Fold>
  );
}

const DEAL_LABELS: Record<AccountDealKind, string> = {
  sale: "Sold",
  secondary_buy: "Bought",
  primary_buy: "Bought new",
  auction_win: "Auction won",
  trade: "Trade",
};
const DEALS_SHOWN = 80;

export function DealsFold({
  deals,
  stats,
  paidForOwnedCents,
  readCount,
  currency,
  nowMs,
}: {
  deals: AccountDealRecord[];
  stats: AccountActivityStats;
  paidForOwnedCents: number;
  /** Number of deals read when Sorare has older ones, else null. */
  readCount: number | null;
  currency: Currency;
  nowMs: number;
}) {
  return (
    <Fold title="Buys and sales">
      {readCount !== null && (
        <p className="text-amber-200">Only your newest deals are counted here ({readCount} read).</p>
      )}
      <Row
        label={`Bought (${stats.boughtCount})`}
        value={formatMoney(stats.totalBoughtCents, currency)}
      />
      <Row
        label={`Money from sales (${stats.soldCount})`}
        value={formatMoney(stats.totalSoldCents, currency)}
      />
      <Row
        strong
        label="Sales minus buys"
        value={formatSignedMoney(stats.netMarketFlowCents, currency)}
      />
      <Row label="Paid for cards you still own" value={formatMoney(paidForOwnedCents, currency)} />
      {deals.length > 0 && (
        <ul className="max-h-52 space-y-1 overflow-y-auto border-t border-white/8 pt-1.5">
          {deals.slice(0, DEALS_SHOWN).map((d) => (
            <li key={d.id} className="flex justify-between gap-2">
              <span className="min-w-0 truncate">
                <span className="text-slate-400">{DEAL_LABELS[d.kind]}</span> {d.playerName}
                {d.cardCount > 1 ? ` and ${d.cardCount - 1} more` : ""}
              </span>
              <span className="shrink-0 tabular-nums">
                <span className="text-slate-400">{formatDay(d.occurredAtMs, nowMs)}</span>{" "}
                {d.priceCents > 0 ? formatMoney(d.priceCents, currency) : "no money"}
              </span>
            </li>
          ))}
          {deals.length > DEALS_SHOWN && (
            <li className="text-slate-400">
              Newest {DEALS_SHOWN} of {deals.length} shown.
            </li>
          )}
        </ul>
      )}
    </Fold>
  );
}

export function WalletFold({
  cashFlow,
  currency,
}: {
  cashFlow: AccountCashFlowSummary | null;
  currency: Currency;
}) {
  // Needs a Sorare sign-in, which the website does not have.
  if (IS_WEB) return null;
  return (
    <Fold title="Wallet">
      {cashFlow ? (
        <>
          <p className="text-slate-400">
            Your whole Sorare account, all sports.
            {cashFlow.truncated ? " Older entries are not included." : ""}
          </p>
          <Row
            label={`Deposits (${cashFlow.depositCount})`}
            value={formatMoney(cashFlow.depositedCents, currency)}
          />
          <Row
            label={`Withdrawals (${cashFlow.withdrawalCount})`}
            value={formatMoney(cashFlow.withdrawnCents, currency)}
          />
          <Row
            strong
            label="Money put in (deposits minus withdrawals)"
            value={formatMoney(cashFlow.depositedCents - cashFlow.withdrawnCents, currency)}
          />
          <Row
            label={`Cash rewards (${cashFlow.rewardCount})`}
            value={formatMoney(cashFlow.rewardsCents, currency)}
          />
          <Row label="Payment fees" value={formatMoney(cashFlow.feesCents, currency)} />
        </>
      ) : (
        <p className="text-slate-400">
          Sign in with Sorare (button at the top), then sync, to see your deposits and withdrawals.
        </p>
      )}
    </Fold>
  );
}

type CardSort = "profit" | "percent" | "value" | "paid";
const SORTS: Array<{ id: CardSort; label: string; read: (c: CardPnlHighlight) => number | null }> = [
  { id: "profit", label: "Profit", read: (c) => c.pnlCents },
  { id: "percent", label: "Profit %", read: (c) => c.pnlPct },
  { id: "value", label: "Price now", read: (c) => c.currentFloorCents },
  { id: "paid", label: "Paid", read: (c) => c.acquiredPriceCents },
];

function priceNowText(
  row: CardPnlHighlight,
  card: GalleryCard | undefined,
  currency: Currency,
  nowMs: number,
): string {
  if (row.currentFloorCents !== null) return formatMoney(row.currentFloorCents, currency);
  if (!card?.lowestAskCents) return "no price";
  if (card.floorIsOwnListing) return "yours is the cheapest";
  const old = formatMoney(card.lowestAskCents, currency);
  return card.floorSeenAtMs ? `was ${old} on ${formatDay(card.floorSeenAtMs, nowMs)}` : `was ${old}`;
}

export function CardsFold({
  summary,
  cards,
  currency,
  nowMs,
  onPick,
  onExport,
}: {
  summary: PortfolioPnlSummary;
  cards: GalleryCard[];
  currency: Currency;
  nowMs: number;
  onPick: (row: CardPnlHighlight) => void;
  onExport: () => void;
}) {
  const [sort, setSort] = useState<CardSort>("profit");
  const cardBySlug = useMemo(() => new Map(cards.map((c) => [c.slug, c] as const)), [cards]);
  const rows = useMemo(() => {
    const read = SORTS.find((s) => s.id === sort)?.read ?? (() => null);
    return [...summary.allHighlights].sort(
      (a, b) => (read(b) ?? -Infinity) - (read(a) ?? -Infinity) || 0,
    );
  }, [summary, sort]);

  return (
    <Fold title="All cards" hint={String(rows.length)}>
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-slate-400">Sort by</span>
        {SORTS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSort(s.id)}
            aria-pressed={sort === s.id}
            className={`min-h-6 rounded-md px-1.5 font-semibold ${
              sort === s.id ? "bg-sky-500/20 text-sky-100" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="max-h-64 space-y-1 overflow-y-auto">
        {rows.map((row) => (
          <button
            key={row.cardSlug}
            type="button"
            onClick={() => onPick(row)}
            title="Show last sales"
            className="flex w-full items-center justify-between gap-2 rounded-md px-1.5 py-1 text-left hover:bg-raised"
          >
            <span className="min-w-0">
              <span className="block truncate font-medium text-slate-200">{row.playerName}</span>
              <span className="block text-slate-400">
                {row.rarity === "common" ? "Common" : RARITY_LOOK[row.rarity].label},{" "}
                {GOT_LABELS[row.acquisitionType].toLowerCase()}
              </span>
            </span>
            <span className="shrink-0 text-right tabular-nums">
              <span className="block text-slate-300">
                {priceNowText(row, cardBySlug.get(row.cardSlug), currency, nowMs)}
              </span>
              <span className="block text-slate-400">
                {row.acquiredPriceCents !== null
                  ? `paid ${formatMoney(row.acquiredPriceCents, currency)}`
                  : isFreeAcquisition(row.acquisitionType)
                    ? "free"
                    : "paid: unknown"}
                {row.pnlCents !== null && (
                  <span className={`ml-1 font-semibold ${gainClass(row.pnlCents)}`}>
                    {formatSignedMoney(row.pnlCents, currency)}
                    {row.pnlPct !== null ? ` (${formatSignedPct(row.pnlPct)})` : ""}
                  </span>
                )}
              </span>
            </span>
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={onExport}
        className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 font-semibold text-slate-200 hover:bg-raised"
      >
        <Download className="h-3 w-3" />
        Download as a table (CSV)
      </button>
    </Fold>
  );
}

export function CountedFold() {
  return (
    <Fold title="How this is counted">
      <ul className="list-disc space-y-1 pl-4 text-slate-400">
        <li>A card is worth the lowest price it is for sale at now. Auction bids are not used.</li>
        <li>Left out: cards nobody sells now, and cards where your own listing is the cheapest.</li>
        <li>Each price check saves one point for the chart. Nothing is saved in between.</li>
        <li>
          Price moves compare every card with its own last price, so new or sold cards never look
          like a gain. Points saved before version 3.1.4 can't tell the two apart: they show in grey.
        </li>
        <li>
          Profit only counts cards with a known price paid and a price today. Trades with several
          cards are often without a price.
        </li>
      </ul>
    </Fold>
  );
}
