import { ChevronRight, Copy, ShieldCheck, Sparkles, Wand2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  buildDuplicateAdvice,
  buildScrapHelperPlan,
  editionLabel,
  editionRank,
  type SetKeepStrategy,
} from "../../calculators/duplicateAdvisorMath";
import { convertCardPriceCents, DEFAULT_EUR_TO_USD } from "../../calculators/portfolioMath";
import { buildSetScrapUrl } from "../../shared/routes";
import type { Currency, GalleryResult } from "../../shared/types";
import { getScrapEssenceCache, startSetScrapHelper } from "../api";
import { formatMoney } from "../utils/format";

const projection = (c: { sorareClassicProjected: number | null; l10: number | null }) =>
  c.sorareClassicProjected ?? c.l10 ?? 0;

/** Duplicate Sell & Set Scrap Advisor: flags extra copies to sell (Pro) or scrap (Set) with safe semi-auto selection. */
export function DuplicateAdvisorSection({
  gallery,
  currency,
  pool: forcedPool,
}: {
  gallery: GalleryResult | null;
  currency: Currency;
  /** Global Set | Pro switch; hides the own Pro / Set toggle. */
  pool?: "pro" | "common";
}) {
  const [localPool, setPool] = useState<"pro" | "common">("common");
  const pool = forcedPool ?? localPool;
  const [keepN, setKeepN] = useState<Record<"pro" | "common", number>>({ pro: 1, common: 2 });
  const [smartStarterKeep, setSmartStarterKeep] = useState(true);
  const [keepStrategy, setKeepStrategy] = useState<SetKeepStrategy>("smart_default");
  const [protectInjuredAndDepressed, setProtectInjuredAndDepressed] = useState(true);
  const [countSpecialTowardKeep, setCountSpecialTowardKeep] = useState(false);
  const [scrapExcessShiny, setScrapExcessShiny] = useState(false);
  const [exactScrapBySlug, setExactScrapBySlug] = useState<Record<string, number>>({});
  const [helperStatus, setHelperStatus] = useState<string | null>(null);
  const [helperBusy, setHelperBusy] = useState(false);

  useEffect(() => {
    if (pool !== "common") return;
    let active = true;
    void getScrapEssenceCache()
      .then((cache) => {
        if (active && cache && typeof cache === "object") {
          setExactScrapBySlug(cache);
        }
      })
      .catch(() => undefined);

    const onStorageChange = (
      changes: Record<string, { newValue?: unknown }>,
      areaName: string,
    ) => {
      if (areaName !== "local" || !active) return;
      const updated = changes.jamassist_scrap_essence_cache_v1?.newValue;
      if (updated && typeof updated === "object") {
        setExactScrapBySlug(updated as Record<string, number>);
      }
    };
    const storageApi = typeof chrome !== "undefined" ? chrome.storage?.onChanged : undefined;
    storageApi?.addListener(onStorageChange);

    return () => {
      active = false;
      storageApi?.removeListener(onStorageChange);
    };
  }, [pool, gallery?.fetchedAt]);

  const groups = useMemo(() => {
    if (!gallery) return [];
    const fx = gallery.fxEurToUsd ?? DEFAULT_EUR_TO_USD;
    const cards =
      pool === "pro"
        ? gallery.cards.map((c) => {
            const src = c.lowestAskCurrency ?? gallery.floorsCurrency;
            if (!src || src === currency || typeof c.lowestAskCents !== "number") return c;
            return {
              ...c,
              lowestAskCents: convertCardPriceCents(c.lowestAskCents, src, currency, fx),
            };
          })
        : gallery.commonCards;
    const best = new Set(
      [...cards]
        .sort((a, b) => projection(b) - projection(a))
        .map((c) => c.playerSlug)
        .filter((s, i, arr) => arr.indexOf(s) === i)
        .slice(0, 15),
    );
    return buildDuplicateAdvice(cards, {
      lineupPlayerSlugs: best,
      currentLineups: gallery.currentLineups,
      keepPerPlayer: keepN[pool],
      injuriesByName: gallery.injuriesByName,
      exactScrapBySlug: pool === "common" ? exactScrapBySlug : undefined,
      countSpecialEditionsTowardKeep: pool === "common" ? countSpecialTowardKeep : false,
      smartStarterKeep: pool === "common" && keepStrategy === "smart_default" ? smartStarterKeep : false,
      scrapExcessShinyCap: pool === "common" && scrapExcessShiny ? 2 : null,
      keepStrategy: pool === "common" ? keepStrategy : "smart_default",
      protectInjuredAndDepressed: pool === "common" ? protectInjuredAndDepressed : true,
    });
  }, [
    gallery,
    currency,
    keepN,
    pool,
    exactScrapBySlug,
    countSpecialTowardKeep,
    smartStarterKeep,
    keepStrategy,
    protectInjuredAndDepressed,
    scrapExcessShiny,
  ]);

  const scrapPlan = useMemo(
    () => (pool === "common" ? buildScrapHelperPlan(groups) : null),
    [groups, pool],
  );

  const flagged = groups.reduce((s, g) => s + g.extras, 0);
  const held = groups.reduce((s, g) => s + g.held, 0);
  const cardCount = gallery
    ? pool === "pro"
      ? gallery.cards.length
      : gallery.commonCards.length
    : 0;
  const sellValue = groups.reduce((s, g) => s + g.sellValueCents, 0);
  const scrapEssenceTotal = scrapPlan?.totalEssence ?? 0;
  const scrapHasEstimates = scrapPlan?.hasEstimates ?? false;
  const exactScannedCount = Object.keys(exactScrapBySlug).length;
  const depressedGroups = groups.filter((g) => g.depressedTier && g.held > 0);
  const depressedHeldCount = depressedGroups.reduce((s, g) => s + g.held, 0);
  const totalHealthyRecoverableE = depressedGroups.reduce(
    (s, g) =>
      s +
      g.cards
        .filter((a) => a.action === "hold")
        .reduce((cs, a) => cs + (a.healthyScrapEssence ?? g.depressedTier?.healthyEssence ?? 0), 0),
    0,
  );

  async function handleLaunchScrapHelper(): Promise<void> {
    if (!scrapPlan || scrapPlan.totalCards === 0 || helperBusy) return;
    setHelperBusy(true);
    setHelperStatus(null);
    try {
      const targetUrl = buildSetScrapUrl(scrapPlan.primarySetSlug);
      await startSetScrapHelper({
        targets: scrapPlan.targets,
        totalCards: scrapPlan.totalCards,
        totalEssence: scrapPlan.totalEssence,
        hasEstimates: scrapPlan.hasEstimates,
        targetUrl,
      });
      setHelperStatus(
        `Opened Sorare Set Scrap Helper for ${scrapPlan.totalCards} card${scrapPlan.totalCards === 1 ? "" : "s"}. Review & click Scrap on Sorare.`,
      );
    } catch (err) {
      setHelperStatus(
        err instanceof Error ? err.message : "Could not launch Set Scrap Helper.",
      );
    } finally {
      setHelperBusy(false);
    }
  }

  return (
    <details className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-[#111726]">
      <summary className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] hover:bg-white/[0.03]">
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
          <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-amber-300" />
          <Copy className="h-3.5 w-3.5 text-amber-300" />
          {pool === "common" ? "Set Duplicate Scrap Advisor" : "Duplicate Sell Advisor"}
        </span>
        <span className="text-[10px] text-slate-400">
          {flagged} to {pool === "pro" ? "sell" : "scrap"} • {held} hold
          {pool === "pro" && sellValue > 0
            ? ` • ~${formatMoney(sellValue, currency)} at floor`
            : ""}
          {pool === "common" && scrapEssenceTotal > 0
            ? ` • ${scrapHasEstimates ? "~" : ""}${scrapEssenceTotal.toLocaleString()}E${scrapHasEstimates ? " est." : ""}`
            : ""}
        </span>
      </summary>
      <div className="space-y-2 border-t border-white/8 bg-[#0b101b] p-3 text-[10.5px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {forcedPool === undefined &&
            (["pro", "common"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPool(p)}
                className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold ${
                  pool === p
                    ? p === "pro"
                      ? "border-sky-300/60 bg-sky-500/20 text-sky-100"
                      : "border-set-300/60 bg-set-500/25 text-set-200"
                    : "border-white/10 text-slate-400"
                }`}
              >
                {p === "pro" ? "Pro cards (sell)" : "Set cards (scrap)"}
              </button>
            ))}
          {(pool === "pro" || keepStrategy === "smart_default") && (
            <>
              <span className="text-[10px] text-slate-400">Keep per player:</span>
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setKeepN((k) => ({ ...k, [pool]: n }))}
                  className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                    keepN[pool] === n
                      ? pool === "pro"
                        ? "border-sky-300/60 bg-sky-500/20 text-sky-100"
                        : "border-set-300/60 bg-set-500/25 text-set-200"
                      : "border-white/10 text-slate-400"
                  }`}
                >
                  {n}
                </button>
              ))}
            </>
          )}
        </div>

        {pool === "common" && (
          <div className="space-y-2 rounded-xl border border-set-400/20 bg-set-500/5 p-2.5">
            <div className="flex flex-wrap items-center gap-1 text-[10px]">
              <span className="text-slate-400">Strategy:</span>
              {(
                [
                  ["smart_default", "Smart (2/1)", "Keep up to 2 copies for starters, 1 for bench"],
                  ["keep_one_best", "Keep 1 Best", "Keep only the single best copy per player"],
                  [
                    "keep_boosted_only",
                    "Boosted (>=+5%) Only",
                    "Keep +5% Shiny/Holo/boosted cards; scrap unboosted copies while protecting >=1 card per player so collection coverage stays intact",
                  ],
                ] as const
              ).map(([id, label, hint]) => (
                <button
                  key={id}
                  type="button"
                  title={hint}
                  onClick={() => setKeepStrategy(id)}
                  className={`cursor-pointer rounded-lg border px-2 py-0.5 font-semibold ${
                    keepStrategy === id
                      ? "border-set-400/60 bg-set-500/25 text-set-100"
                      : "border-white/10 bg-[#0b101b] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {keepStrategy === "smart_default" && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-300">
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={smartStarterKeep}
                    onChange={(e) => setSmartStarterKeep(e.target.checked)}
                    className="accent-purple-400"
                  />
                  <span>Cap bench to 1 / stars to 2</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={countSpecialTowardKeep}
                    onChange={(e) => setCountSpecialTowardKeep(e.target.checked)}
                    className="accent-purple-400"
                  />
                  <span>Count Shiny/Holo toward keep</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={scrapExcessShiny}
                    onChange={(e) => setScrapExcessShiny(e.target.checked)}
                    className="accent-purple-400"
                  />
                  <span>Scrap 3rd+ Shiny</span>
                </label>
              </div>
            )}

            <label
              className="inline-flex cursor-pointer items-center gap-1.5 text-[10px] text-amber-200"
              title="Prevents scrapping injured superstars whose live Sorare tier temporarily dropped to DNP (5E) while L10 remains star-level"
            >
              <input
                type="checkbox"
                checked={protectInjuredAndDepressed}
                onChange={(e) => setProtectInjuredAndDepressed(e.target.checked)}
                className="accent-amber-400"
              />
              <span>Hold injured / DNP-drop stars (5E trap)</span>
            </label>

            {depressedGroups.length > 0 && (
              <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-100">
                Protected <span className="font-bold">{depressedHeldCount}</span> injured/DNP star duplicate
                {depressedHeldCount === 1 ? "" : "s"} from 5E scrap traps (worth ~
                <span className="font-bold">{totalHealthyRecoverableE.toLocaleString()}E</span> once Sorare
                restores healthy star ratings).
              </div>
            )}

            {scrapPlan && scrapPlan.totalCards > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-1.5 text-[10.5px]">
                  <Sparkles className="h-3.5 w-3.5 text-set-300" />
                  <span className="font-semibold text-set-200">
                    {scrapHasEstimates ? "~" : ""}
                    {scrapEssenceTotal.toLocaleString()}E
                  </span>
                  <span className="text-slate-400">
                    ({scrapPlan.totalCards} card{scrapPlan.totalCards === 1 ? "" : "s"}
                      {scrapHasEstimates
                      ? exactScannedCount > 0
                        ? `, ${exactScannedCount} exact cached + tier est.`
                        : ", tier-calibrated est."
                      : ", exact (live)"}
                    )
                  </span>
                </div>
                <button
                  type="button"
                  disabled={helperBusy}
                  onClick={() => void handleLaunchScrapHelper()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-set-300/50 bg-gradient-to-r from-set-500/30 to-sky-500/25 px-2.5 py-1 text-[10.5px] font-bold text-white transition hover:brightness-110 disabled:opacity-50"
                >
                  <Wand2 className="h-3 w-3" />
                  Auto-Select to Scrap ({scrapPlan.totalCards}, {scrapHasEstimates ? "~" : ""}
                  {scrapEssenceTotal.toLocaleString()}E)
                </button>
              </div>
            )}

            <div className="flex items-center gap-1 text-[9.5px] text-slate-400">
              <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-400" />
              <span>
                Never selects Holo/Legendary, Sealed, or In-Lineup cards, and never clicks Sorare's
                final Scrap confirmation button.
              </span>
            </div>

            {helperStatus && (
              <div className="rounded-lg border border-set-400/30 bg-[#111726] px-2 py-1 text-[10px] text-set-200">
                {helperStatus}
              </div>
            )}
          </div>
        )}

        <div className="text-[10px] text-slate-400">
          {pool === "common" && keepStrategy === "keep_one_best" ? (
            <>
              Keeps only the single best copy (plus Holo / Legendary, sealed and in-lineup cards) per
              player, scrapping extras.
            </>
          ) : pool === "common" && keepStrategy === "keep_boosted_only" ? (
            <>
              Keeps +5% Shiny / Holo / Legendary / boosted copies and always protects at least 1 copy per
              player so collection coverage is never lost; extra unboosted copies flag to scrap.
            </>
          ) : (
            <>
              Keeps the best {keepN[pool]} cop{keepN[pool] === 1 ? "y" : "ies"} of each player
              {pool === "common" && smartStarterKeep ? " (1 for bench, up to 2 for starters)" : ""} plus
              every Holo / Legendary
              {scrapExcessShiny && pool === "common" ? " (and up to 2 Shiny)" : " / Shiny"}, sealed and
              in-lineup card.
            </>
          )}{" "}
          Extra copies of injured, DNP-dropped stars, or young / rookie players are on{" "}
          <span className="font-semibold text-slate-200">Hold</span>. Checked {cardCount} cards.
          {pool === "pro" ? " Prices are the lowest Instant Buy listing." : ""}
        </div>

        {!gallery ? (
          <div className="text-slate-400">Load your gallery first.</div>
        ) : groups.length === 0 ? (
          <div className="text-slate-400">No duplicate players in this pool.</div>
        ) : (
          <ul className="space-y-1.5">
            {groups.map((g) => (
              <li
                key={`${g.rarity}:${g.playerSlug}`}
                className={`rounded-lg border border-white/6 bg-[#111726] px-2 py-1.5 ${
                  g.rarity === "common" ? "jam-attn-set" : "jam-attn-info"
                }`}
              >
                <div className="flex items-center justify-between font-semibold text-slate-100">
                  <span>
                    {g.playerName}{" "}
                    <span className="font-normal text-slate-400">x{g.cards.length}</span>
                  </span>
                  {g.extras > 0 || g.held > 0 ? (
                    <span className="text-amber-300">
                      {g.extras > 0
                        ? `${g.extras} to ${g.rarity === "common" ? "scrap" : "sell"}`
                        : ""}
                      {g.rarity === "common" && g.scrapEssenceTotal > 0
                        ? ` (${g.scrapEssenceHasEstimates ? "~" : ""}${g.scrapEssenceTotal}E)`
                        : ""}
                      {g.sellValueCents > 0
                        ? ` (~${formatMoney(g.sellValueCents, currency)})`
                        : ""}
                      {g.held > 0 ? (
                        <span className="text-slate-300">
                          {g.extras > 0 ? " • " : ""}
                          {g.held} hold
                        </span>
                      ) : null}
                    </span>
                  ) : (
                    <span className="text-emerald-300">keep all</span>
                  )}
                </div>
                {g.depressedTier && (
                  <div className="mt-0.5 inline-flex flex-wrap items-center gap-1 rounded border border-amber-400/35 bg-amber-500/10 px-1.5 py-[1px] text-[9.5px] font-semibold text-amber-200">
                    <span>
                      Temp {g.depressedTier.liveStars}★ ({g.depressedTier.liveEssence}E now) -&gt; norm ~
                      {g.depressedTier.healthyStars}★ (~
                      {g.depressedTier.healthyEssence.toLocaleString()}E healthy) • HOLD
                    </span>
                  </div>
                )}
                <div className="mt-0.5 flex flex-wrap gap-x-2 text-[10px]">
                  {g.cards.map((a) => {
                    const edRank = editionRank(a.card);
                    const edColorClass =
                      edRank >= 6
                        ? "text-violet-300 font-semibold"
                        : edRank === 5 || edRank === 3
                          ? "text-amber-300 font-semibold"
                          : edRank === 4 || edRank === 2
                            ? "text-cyan-300 font-semibold"
                            : "text-slate-400";
                    return (
                      <span
                        key={a.card.slug}
                        title={a.reason}
                        className={
                          a.action === "keep"
                            ? "text-slate-300"
                            : a.action === "hold"
                              ? "italic text-slate-400"
                              : "text-amber-200"
                        }
                      >
                        {a.action === "keep"
                          ? "Keep"
                          : a.action === "hold"
                            ? "Hold"
                            : a.action === "sell"
                              ? "Sell"
                              : "Scrap"}
                        :{" "}
                        <span className={edColorClass}>{editionLabel(a.card)}</span>
                        {a.action === "scrap" && a.scrapEssence
                          ? ` (${a.scrapEssenceEstimated ? "~" : ""}${a.scrapEssence}E)`
                          : a.action === "hold" &&
                              a.healthyScrapEssence &&
                              a.scrapEssence &&
                              a.healthyScrapEssence > a.scrapEssence
                            ? ` (${a.scrapEssence}E -> ~${a.healthyScrapEssence.toLocaleString()}E)`
                            : ""}
                        {a.card.inSeasonEligible ? " in-season" : ""}{" "}
                        {a.card.powerMultiplier > 1
                          ? `+${Math.round((a.card.powerMultiplier - 1) * 100)}%`
                          : ""}
                      </span>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
