import { useState } from "react";
import { IS_WEB } from "../../shared/platform";
import {
  bestUse,
  bronzePlusText,
  canBuy,
  isComing,
  oddsDateNote,
  type PackCurrency,
  type PackGoal,
  type PackPlan,
  packPaneView,
  pctText,
  packTiming,
  planText,
  priceText,
  savingText,
  type SetShopData,
} from "../../calculators/packChoiceMath";

const GOALS: Array<{ id: PackGoal; label: string }> = [
  { id: "lineups", label: "Best cards for lineups" },
  { id: "collections", label: "Finish collections" },
];

function planReason(plan: PackPlan, goal: PackGoal, currency: PackCurrency): string {
  const t = plan.totals;
  if (goal === "collections") return `${pctText(t.missing ?? 0)} for at least one player you miss`;
  if (currency === "COMMON_ESSENCE") return `${pctText(t.chance3)} for a 3★ or better, ${pctText(t.chance4)} for a 4★ or better`;
  return `Most 4★ cards for your gems: ${pctText(t.chance4)} for at least one`;
}

/** Why there is no advice for a balance. */
function noPlanText(shop: SetShopData, currency: PackCurrency, goal: PackGoal, balance: number | null): string {
  const packs = shop.packs.filter((p) => p.currency === currency && canBuy(p, Date.now()));
  if (balance === null) return "Not read yet. Open Sorare's Set shop once.";
  const cheapest = Math.min(...packs.map((p) => p.price));
  if (packs.length > 0 && balance < cheapest) return `${priceText(cheapest - balance, currency)} more for the cheapest pack`;
  if (goal === "collections" && shop.missingCount === 0) return "You already have every player of this Set";
  if (!shop.signedIn) return "Sign in with Sorare to compare the odds";
  return goal === "collections" ? "Your missing players are not loaded yet" : "Odds not loaded. Try again in a minute";
}

/** The website cannot read a balance: there the advice is for a usual one. */
const EXAMPLE: Record<PackCurrency, number> = { COMMON_GEM: 50, COMMON_ESSENCE: 5000 };

function BalanceRow({ shop, currency, goal }: { shop: SetShopData; currency: PackCurrency; goal: PackGoal }) {
  const own = currency === "COMMON_GEM" ? shop.gems : shop.essence;
  const isExample = IS_WEB && own === null;
  const balance = isExample ? EXAMPLE[currency] : own;
  if (!shop.packs.some((p) => p.currency === currency)) return null;
  const plan = balance === null ? null : bestUse(shop.packs, currency, balance, goal, Date.now());
  const unit = currency === "COMMON_GEM" ? "gems" : "Essence";
  const saving = currency === "COMMON_GEM" && goal === "lineups" && !isExample ? savingText(shop, Date.now()) : null;
  return (
    <div className="rounded-xl bg-inset px-2.5 py-2">
      <div className="text-[11px] text-slate-400">{balance === null ? `Your ${unit}` : `With ${isExample ? "" : "your "}${priceText(balance, currency)}${isExample ? ", for example" : ""}`}</div>
      {plan ? (
        <>
          <div className="text-sm font-semibold text-emerald-300">{planText(plan)}</div>
          <div className="text-[11px] text-slate-300">{planReason(plan, goal, currency)}</div>
        </>
      ) : (
        <div className="text-xs text-slate-200">{noPlanText(shop, currency, goal, balance)}</div>
      )}
      {saving && <div className="mt-1 text-[11px] text-amber-200">If you save up: {saving}</div>}
    </div>
  );
}

/** Which packs to open now: one answer for the gems and one for the Essence the manager has. */
export function PackChoiceCard({ shop, firstGoal = "lineups" }: { shop: SetShopData; firstGoal?: PackGoal }) {
  const [goal, setGoal] = useState<PackGoal>(firstGoal);
  const now = Date.now();
  const bronzePlus = bronzePlusText(shop.shopStatus);
  // Old odds are fine to use, but never without their date.
  const oldest = shop.packs.reduce<number | null>((min, p) => (p.oddsAt !== null && (min === null || p.oddsAt < min) ? p.oddsAt : min), null);
  const oldOdds = oddsDateNote(oldest, now);
  const specials = shop.packs.filter((p) => p.special && (canBuy(p, now) || isComing(p, now)));
  return (
    <div className="space-y-2">
      <div role="group" aria-label="What do you want from packs?" className="flex gap-1">
        {GOALS.map((g) => (
          <button
            key={g.id}
            type="button"
            aria-pressed={goal === g.id}
            onClick={() => setGoal(g.id)}
            className={`flex-1 cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
              goal === g.id ? "border-sky-400/50 bg-sky-500/20 text-sky-100" : "border-white/8 bg-inset text-slate-400 hover:text-slate-200"
            }`}
          >
            {g.label}
          </button>
        ))}
      </div>
      {shop.shopStatus?.dailyPackClaimed === false && (
        <div className="text-xs font-semibold text-amber-200">First: open your free Daily Pack in Daily Solo.</div>
      )}
      {IS_WEB && !shop.signedIn ? (
        <div className="text-xs text-slate-200">Sign in with Sorare at the top to see which pack is best.</div>
      ) : (
        <>
          <BalanceRow shop={shop} currency="COMMON_GEM" goal={goal} />
          <BalanceRow shop={shop} currency="COMMON_ESSENCE" goal={goal} />
        </>
      )}
      {oldOdds && <div className="text-[11px] text-slate-400">{oldOdds}</div>}
      {bronzePlus && <div className="text-[11px] text-slate-300">{bronzePlus}</div>}
      {specials.map((p) => {
        const view = packPaneView(p, shop, now);
        return (
          <div key={p.slug} className="border-t border-white/8 pt-2 text-[11px] text-slate-300">
            <div className="font-semibold text-slate-100">
              Special: {view.title}
              <span className="font-normal text-slate-400">
                {" "}
                {view.price}
                {p.buysLeft !== null ? `, ${p.buysLeft} left for you` : ""}
                {packTiming(p, now) ? `, ${packTiming(p, now)}` : ""}
              </span>
            </div>
            <div>{view.verdict}.</div>
            {view.special && <div>{view.special}</div>}
            {view.specialNote && <div>{view.specialNote}</div>}
          </div>
        );
      })}
    </div>
  );
}
