import { ChevronRight, ExternalLink, Lock, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { planSealBudget, rankSealDeals, type SealDeal } from "../../calculators/sealDealsMath";
import type { BargainListing, Currency, GalleryResult, Rarity } from "../../shared/types";
import { getSealDeals, openInActiveTab } from "../api";
import { formatMoney } from "../utils/format";

const BUDGETS = [200, 500, 1000, 2500];
/** A big budget can buy dozens of cards: the rest of the plan stays folded. */
const PLAN_ROWS = 8;

/** Badge color by Sealing Points tier (1 / 2 / 5 / 20 / 50 / 200). */
function pointsBadge(points: number): string {
  if (points >= 50) return "border-fuchsia-300/60 bg-fuchsia-500/25 text-fuchsia-100";
  if (points >= 20) return "border-violet-300/60 bg-violet-500/25 text-violet-100";
  if (points >= 5) return "border-amber-300/50 bg-amber-500/20 text-amber-100";
  if (points >= 2) return "border-sky-300/40 bg-sky-500/15 text-sky-100";
  return "border-white/15 bg-white/5 text-slate-300";
}

/** The best deals that the budget does not buy. */
export function otherSealDeals(deals: SealDeal[], planned: SealDeal[], limit = 10): SealDeal[] {
  const inPlan = new Set(planned.map((d) => d.listing.cardSlug));
  return deals.filter((d) => !inPlan.has(d.listing.cardSlug)).slice(0, limit);
}

export function DealList({ deals, currency }: { deals: SealDeal[]; currency: Currency }) {
  return (
    <ul className="space-y-1">
      {deals.map((d) => (
        <li key={d.listing.cardSlug} className="flex items-center justify-between gap-2 rounded-lg border border-white/6 bg-card px-2 py-1">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`flex h-8 w-11 shrink-0 flex-col items-center justify-center rounded-lg border leading-none ${pointsBadge(d.sealingPoints)}`}
              title={`${d.sealingPoints} Sealing Points (Sorare's live value for this card)`}
            >
              <span className="text-xs font-bold">{d.sealingPoints}</span>
              <span className="text-[11px] opacity-80">pts</span>
            </span>
            <div className="min-w-0">
              <div className="truncate font-semibold text-slate-100">
                {d.listing.playerName} <span className="font-normal text-slate-400">{d.listing.seasonYear}</span>
              </div>
              <div className="text-[11px] text-slate-400">
                L10 {Math.round(d.listing.l10)}
                {d.ownedPlayer && <span className="text-sky-300"> • you own this player</span>}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void openInActiveTab(d.listing.marketUrl)}
            title={`Open ${d.listing.playerName} on Sorare`}
            className="jam-btn-secondary inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 font-bold tabular-nums"
          >
            {formatMoney(d.priceCents, currency)}
            <ExternalLink className="h-3 w-3" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Sealing Deal Finder: cheapest market cards ranked by live Sealing Points per euro. */
export function SealDealsSection({ gallery, rarity, currency }: { gallery: GalleryResult | null; rarity: Rarity; currency: Currency }) {
  const [listings, setListings] = useState<BargainListing[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [budget, setBudget] = useState(500);
  const requestIdRef = useRef(0);

  useEffect(() => {
    requestIdRef.current += 1;
    setListings(null);
    setError(null);
    setBusy(false);
  }, [rarity, currency]);

  const scan = () => {
    const reqId = ++requestIdRef.current;
    setBusy(true);
    setError(null);
    getSealDeals(rarity)
      .then((res) => {
        if (requestIdRef.current !== reqId) return;
        setListings(res);
      })
      .catch((e: unknown) => {
        if (requestIdRef.current !== reqId) return;
        setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (requestIdRef.current !== reqId) return;
        setBusy(false);
      });
  };

  const owned = useMemo(() => new Set((gallery?.cards ?? []).map((c) => c.playerSlug)), [gallery]);
  const deals = useMemo(() => rankSealDeals(listings ?? [], { ownedPlayerSlugs: owned }), [listings, owned]);
  const plan = useMemo(() => planSealBudget(deals, budget), [budget, deals]);
  const otherDeals = useMemo(() => otherSealDeals(deals, plan.deals), [deals, plan]);

  return (
    <details className="cascade-section overflow-hidden rounded-2xl border border-white/8 jam-attn-seal bg-card">
      <summary className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] hover:bg-white/[0.03]">
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
          <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-violet-300" />
          <Lock className="h-3.5 w-3.5 text-violet-300" />
          Cards to seal ({rarity.replace("_", " ")})
        </span>
        <span className="text-[11px] text-slate-400">
          {deals.length > 0
            ? `best: ${deals[0].sealingPoints} pts for ${formatMoney(deals[0].priceCents, currency)}`
            : "cheap cards with the most Sealing Points"}
        </span>
      </summary>
      <div className="space-y-2 border-t border-white/8 bg-inset p-3 text-[11px]">
        <div className="text-[11px] text-slate-400">
          Sealed cards cannot be played or sold, so only buy what you want to seal. Instant Buy prices only.
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={scan}
            className="inline-flex items-center gap-1 rounded-lg border border-violet-300/40 px-2 py-1 text-[11px] font-semibold text-violet-100 hover:bg-violet-500/15 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${busy ? "animate-spin" : ""}`} />
            {busy ? "Scanning..." : listings ? "Rescan market" : "Scan market"}
          </button>
          <span className="ml-2 text-[11px] text-slate-400">Budget:</span>
          {BUDGETS.map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setBudget(b)}
              aria-pressed={budget === b}
              className={`rounded-md border px-1.5 py-1 text-[11px] font-semibold ${
                budget === b ? "border-sky-400/50 bg-sky-500/20 text-sky-100" : "border-white/10 text-slate-400"
              }`}
            >
              {formatMoney(b, currency)}
            </button>
          ))}
        </div>
        {error && <div className="text-rose-300">{error}</div>}
        {plan.deals.length > 0 && (
          <>
            <div className="font-semibold text-violet-200">
              Buy {plan.deals.length === 1 ? "this one" : `these ${plan.deals.length}`} for{" "}
              {formatMoney(plan.totalCents, currency)}: {plan.totalPoints} Sealing Points
            </div>
            <DealList deals={plan.deals.slice(0, PLAN_ROWS)} currency={currency} />
            {plan.deals.length > PLAN_ROWS && (
              <details>
                <summary className="cursor-pointer py-1 text-[11px] font-semibold text-violet-200 hover:text-white">
                  The other {plan.deals.length - PLAN_ROWS} to buy
                </summary>
                <DealList deals={plan.deals.slice(PLAN_ROWS)} currency={currency} />
              </details>
            )}
          </>
        )}
        {listings && deals.length > 0 && plan.deals.length === 0 && (
          <div className="text-slate-400">No card fits a budget of {formatMoney(budget, currency)}.</div>
        )}
        {otherDeals.length > 0 && (
          <details>
            <summary className="cursor-pointer py-1 text-[11px] font-semibold text-slate-300 hover:text-white">
              Other good options ({otherDeals.length})
            </summary>
            <DealList deals={otherDeals} currency={currency} />
          </details>
        )}
        {listings && deals.length === 0 && <div className="text-slate-400">No Instant Buy listings with Sealing Points found.</div>}
      </div>
    </details>
  );
}
