import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { medianPriceCents } from "../../../calculators/portfolioMath";
import type { Currency, PlayerPricePoint, Rarity, SeasonEligibility } from "../../../shared/types";
import { fetchPlayerPriceHistory } from "../../api";
import { formatMoney } from "../../utils/format";
import { formatDayTime, RARITY_LOOK } from "./format";
import { ValueChart } from "./ValueChart";

export interface PlayerSalesTarget {
  playerSlug: string;
  playerName: string;
  rarity: Rarity;
  /** Kinds of this player's card the manager owns, the first one is shown. */
  seasons: SeasonEligibility[];
}

const SEASON_LABELS: Record<SeasonEligibility, string> = {
  IN_SEASON: "This season's cards",
  CLASSIC: "Older cards",
};

/** Last sales of one player, one dot per sale. */
export function PlayerSales({
  target,
  currency,
  onClose,
}: {
  target: PlayerSalesTarget;
  currency: Currency;
  onClose: () => void;
}) {
  const [season, setSeason] = useState<SeasonEligibility>(target.seasons[0]);
  const [sales, setSales] = useState<PlayerPricePoint[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    boxRef.current?.scrollIntoView({ block: "nearest" });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setSales(null);
    setFailed(false);
    setActiveIdx(null);
    fetchPlayerPriceHistory(target.playerSlug, target.rarity, currency, season)
      .then((points) => {
        if (!cancelled) setSales(points);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [target, season, currency]);

  const median = sales ? medianPriceCents(sales) : null;
  const active = sales && activeIdx !== null ? sales[activeIdx] : null;
  const nowMs = Date.now();

  return (
    <div ref={boxRef} className="rounded-xl border border-white/8 bg-inset p-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate text-xs font-semibold text-slate-100">
            {target.playerName}, {RARITY_LOOK[target.rarity].label}
          </h4>
          <p className="text-[11px] text-slate-400">
            Last {sales && sales.length > 1 ? `${sales.length} ` : ""}sales
            {target.seasons.length === 1 ? `, ${SEASON_LABELS[season].toLowerCase()}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sales"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:text-slate-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {target.seasons.length > 1 && (
        <div className="mt-1.5 flex gap-1">
          {target.seasons.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSeason(s)}
              aria-pressed={season === s}
              className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${
                season === s ? "bg-sky-500/20 text-sky-100" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {SEASON_LABELS[s]}
            </button>
          ))}
        </div>
      )}

      {failed ? (
        <p className="py-4 text-center text-[11px] text-amber-200">
          Could not load the sales. Close this and try again in a minute.
        </p>
      ) : sales === null ? (
        <p className="py-4 text-center text-[11px] text-slate-400">Loading sales...</p>
      ) : sales.length === 0 || median === null ? (
        <p className="py-4 text-center text-[11px] text-slate-400">No sales found for these cards.</p>
      ) : (
        <>
          <p className="mb-1 mt-1.5 text-sm font-semibold tabular-nums text-slate-100">
            {formatMoney(active ? active.priceCents : median, currency)}{" "}
            <span className="text-[11px] font-normal text-slate-400">
              {active ? `sold ${formatDayTime(active.timestampMs, nowMs)}` : "middle price (dotted line)"}
            </span>
          </p>
          <ValueChart
            points={sales.map((s) => ({ timestampMs: s.timestampMs, valueCents: s.priceCents }))}
            currency={currency}
            guideCents={median}
            label={`Last ${sales.length} sales of ${target.playerName}, middle price ${formatMoney(median, currency)}`}
            describePoint={(p) => formatDayTime(p.timestampMs, nowMs)}
            activeIdx={activeIdx}
            onActiveIdx={setActiveIdx}
            looseDots
          />
        </>
      )}
    </div>
  );
}
