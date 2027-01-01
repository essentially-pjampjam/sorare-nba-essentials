import { ChevronRight, Copy, ShieldCheck, Sparkles, Wand2 } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  buildDuplicateAdvice,
  buildScrapHelperPlan,
  editionLabel,
  editionRank,
  summarizeInjuredHolds,
  type SetKeepStrategy,
} from "../../calculators/duplicateAdvisorMath";
import { convertCardPriceCents, DEFAULT_EUR_TO_USD } from "../../calculators/portfolioMath";
import { buildSetScrapUrl } from "../../shared/routes";
import type { Currency, GalleryResult } from "../../shared/types";
import { isSetEnding } from "../../calculators/setEndMath";
import { getActiveSet, getScrapEssenceCache, startSetScrapHelper } from "../api";
import { formatMoney } from "../utils/format";
import { PartialCardsNote } from "./PartialCardsNote";

const projection = (c: { sorareClassicProjected: number | null; l10: number | null }) =>
  c.sorareClassicProjected ?? c.l10 ?? 0;

const PLAYERS_PER_STEP = 20;

/** A folded list of players; its rows are only built while it is open, 20 at a time. */
function Fold({ title, count, startOpen, children }: { title: string; count: number; startOpen: boolean; children: (limit: number) => ReactNode }) {
  const [open, setOpen] = useState(startOpen);
  const [limit, setLimit] = useState(PLAYERS_PER_STEP);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-h-6 w-full items-center gap-1 text-left text-slate-200">
        <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-amber-300 transition ${open ? "rotate-90" : ""}`} />
        <span className="font-medium">{title}</span>
        <span className="text-slate-400">{count} player{count === 1 ? "" : "s"}</span>
      </button>
      {open && children(limit)}
      {open && count > limit && (
        <button type="button" onClick={() => setLimit((n) => n + PLAYERS_PER_STEP)} className="jam-btn-secondary mt-1 w-full rounded-lg px-2 py-1 text-[11px] font-semibold">
          Show {Math.min(PLAYERS_PER_STEP, count - limit)} more
        </button>
      )}
    </div>
  );
}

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
  const [activeSet, setActiveSet] = useState<{ slug: string; endMs: number | null } | null>(null);
  const setEndsAtMs = activeSet?.endMs && isSetEnding(activeSet.endMs, Date.now()) ? activeSet.endMs : null;

  useEffect(() => {
    if (pool !== "common") return;
    let alive = true;
    getActiveSet()
      .then((s) => alive && setActiveSet(s))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pool, gallery?.fetchedAt]);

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
      setEndsAtMs: pool === "common" ? setEndsAtMs : null,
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
    setEndsAtMs,
  ]);

  const scrapPlan = useMemo(
    () => (pool === "common" ? buildScrapHelperPlan(groups, activeSet?.slug ?? null) : null),
    [groups, pool, activeSet?.slug],
  );

  const flagged = groups.reduce((s, g) => s + g.extras, 0);
  const held = groups.reduce((s, g) => s + g.held, 0);
  const sellValue = groups.reduce((s, g) => s + g.sellValueCents, 0);
  const scrapEssenceTotal = scrapPlan?.totalEssence ?? 0;
  const scrapHasEstimates = scrapPlan?.hasEstimates ?? false;
  const injuredHolds = protectInjuredAndDepressed ? summarizeInjuredHolds(groups) : { copies: 0, healthyEssence: 0 };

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
        `Opened the scrap helper on Sorare for ${scrapPlan.totalCards} card${scrapPlan.totalCards === 1 ? "" : "s"} of ${scrapPlan.targets.length} player${scrapPlan.targets.length === 1 ? "" : "s"}. Start it there; you press the final Scrap button yourself.`,
      );
    } catch (err) {
      setHelperStatus(
        err instanceof Error ? err.message : "Could not open the scrap page.",
      );
    } finally {
      setHelperBusy(false);
    }
  }

  const action = pool === "pro" ? "sell" : "scrap";
  const sections = [
    { title: `To ${action}`, list: groups.filter((g) => g.extras > 0), open: true },
    { title: "On hold", list: groups.filter((g) => g.extras === 0 && g.held > 0), open: false },
    { title: "Keep all", list: groups.filter((g) => g.extras === 0 && g.held === 0), open: false },
  ].filter((x) => x.list.length > 0);

  const copies = `${keepN[pool]} cop${keepN[pool] === 1 ? "y" : "ies"}`;
  const keepRule =
    pool === "common" && keepStrategy === "keep_one_best"
      ? "Keeps only the best copy of each player."
      : pool === "common" && keepStrategy === "keep_boosted_only"
        ? "Keeps boosted cards and at least 1 card of each player."
        : pool === "common" && smartStarterKeep
          ? `Keeps ${copies} of good players and 1 of bench players.`
          : `Keeps the best ${copies} of each player.`;
  const keepsAllShiny =
    pool === "pro" ||
    keepStrategy === "keep_boosted_only" ||
    (keepStrategy === "smart_default" && !scrapExcessShiny);
  const severalSets = new Set(groups.map((g) => g.setSlug).filter(Boolean)).size > 1;

  return (
    <details className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-card">
      <summary className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] hover:bg-white/[0.03]">
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
          <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-amber-300" />
          <Copy className="h-3.5 w-3.5 text-amber-300" />
          {pool === "common" ? "Extra Set copies to scrap" : "Extra copies to sell"}
        </span>
        <span className="text-[11px] text-slate-400">
          {scrapPlan ? scrapPlan.totalCards : flagged} to {pool === "pro" ? "sell" : "scrap"} • {held} hold
          {pool === "pro" && sellValue > 0
            ? ` • ~${formatMoney(sellValue, currency)} at floor`
            : ""}
          {pool === "common" && scrapEssenceTotal > 0
            ? ` • ${scrapHasEstimates ? "~" : ""}${scrapEssenceTotal.toLocaleString()} Essence`
            : ""}
        </span>
      </summary>
      <div className="space-y-2 border-t border-white/8 bg-inset p-3 text-[11px]">
        {gallery && <PartialCardsNote gallery={gallery} pool={pool} />}
        {forcedPool === undefined && (
        <div className="flex flex-wrap items-center gap-1.5">
            {(["pro", "common"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPool(p)}
                aria-pressed={pool === p}
                className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${
                  pool === p
                    ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                    : "border-white/10 text-slate-400"
                }`}
              >
                {p === "pro" ? "Pro cards (sell)" : "Set cards (scrap)"}
              </button>
            ))}
        </div>
        )}

        {pool === "common" && (
          <div className="space-y-2 rounded-xl border border-set-400/20 bg-set-500/5 p-2.5">
            {scrapPlan && scrapPlan.totalCards > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-1.5 text-[11px]">
                  <Sparkles className="h-3.5 w-3.5 text-set-300" />
                  <span className="font-semibold text-set-200">
                    {scrapHasEstimates ? "~" : ""}
                    {scrapEssenceTotal.toLocaleString()} Essence
                  </span>
                  <span className="text-slate-400">
                    from {scrapPlan.totalCards} card{scrapPlan.totalCards === 1 ? "" : "s"}
                    {scrapHasEstimates ? " (estimate)" : ""}
                  </span>
                </div>
                <button data-extension-only
                  type="button"
                  disabled={helperBusy}
                  onClick={() => void handleLaunchScrapHelper()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg jam-btn-primary px-2.5 py-1 text-[11px] font-semibold text-slate-950 disabled:opacity-50"
                >
                  <Wand2 className="h-3 w-3" />
                  Auto-Select to scrap ({scrapPlan.totalCards})
                </button>
              </div>
            )}

            <div className="flex items-center gap-1 text-[11px] text-slate-400">
              <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-400" />
              <span>
                Never selects Holo, Legendary, sealed or lineup cards. You press Sorare&apos;s final Scrap
                button yourself.{severalSets ? " It does one Set at a time." : ""}
              </span>
            </div>

            {setEndsAtMs !== null && (
              <p className="text-[11px] text-amber-200">
                {Date.now() < setEndsAtMs
                  ? "The Set ends soon. Scrap these now and open packs. Once your last teams are in, switch to Best copy only for the good players too."
                  : "The last game is over. Scrap your extra copies and open packs before Sorare closes the Set."}{" "}
                One card of every version stays: last time Sorare paid a start bonus for the collection.
              </p>
            )}

            {helperStatus && (
              <div className="rounded-lg border border-set-400/30 bg-card px-2 py-1 text-[11px] text-set-200">
                {helperStatus}
              </div>
            )}
          </div>
        )}

        <details className="cascade-section">
          <summary className="flex min-h-6 items-center gap-1 text-slate-300">
            <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-sky-400" />
            <span>
              <span className="font-medium">What to keep:</span> <span className="text-slate-400">{keepRule}</span>
            </span>
          </summary>
          <div className="space-y-2 pt-1.5 pl-4">
            <div className="flex flex-wrap items-center gap-1.5">
          {(pool === "pro" || keepStrategy === "smart_default") && (
            <>
              <span className="text-[11px] text-slate-400">Keep per player:</span>
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setKeepN((k) => ({ ...k, [pool]: n }))}
                  aria-pressed={keepN[pool] === n}
                  className={`rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${
                    keepN[pool] === n
                      ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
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
              <>
            <div className="flex flex-wrap items-center gap-1 text-[11px]">
              <span className="text-slate-400">Keep:</span>
              {(
                [
                  ["smart_default", "Good players more", "Keep more copies of good players than of bench players"],
                  ["keep_one_best", "Best copy only", "Keep only the best copy of each player"],
                  [
                    "keep_boosted_only",
                    "Boosted cards only",
                    "Keep Shiny, Holo and other boosted cards, and always at least 1 card of each player",
                  ],
                ] as const
              ).map(([id, label, hint]) => (
                <button
                  key={id}
                  type="button"
                  title={hint}
                  onClick={() => setKeepStrategy(id)}
                  aria-pressed={keepStrategy === id}
                  className={`cursor-pointer rounded-lg border px-2 py-0.5 font-semibold ${
                    keepStrategy === id
                      ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                      : "border-white/10 bg-inset text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {keepStrategy === "smart_default" && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={smartStarterKeep}
                    onChange={(e) => setSmartStarterKeep(e.target.checked)}
                    className="accent-sky-400"
                  />
                  <span>Keep only 1 of bench players</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={countSpecialTowardKeep}
                    onChange={(e) => setCountSpecialTowardKeep(e.target.checked)}
                    className="accent-sky-400"
                  />
                  <span>Count Shiny and Holo as kept copies</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={scrapExcessShiny}
                    onChange={(e) => setScrapExcessShiny(e.target.checked)}
                    className="accent-sky-400"
                  />
                  <span>Scrap Shiny copies after the 2nd</span>
                </label>
              </div>
            )}

            <label
              className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-amber-200"
              title="Sorare can lower the rating of an injured star for a while, and his scrap value drops with it"
            >
              <input
                type="checkbox"
                checked={protectInjuredAndDepressed}
                onChange={(e) => setProtectInjuredAndDepressed(e.target.checked)}
                className="accent-sky-400"
              />
              <span>Hold injured stars, they scrap for very little now</span>
            </label>

            {injuredHolds.copies > 0 && (
              <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-100">
                Holding <span className="font-bold">{injuredHolds.copies}</span> cop
                {injuredHolds.copies === 1 ? "y" : "ies"} of injured stars. They scrap for about{" "}
                <span className="font-bold">{injuredHolds.healthyEssence.toLocaleString()} Essence</span> once
                Sorare restores their rating.
              </div>
            )}

              </>
            )}
        <div className="text-[11px] text-slate-400">
          Sealed, lineup, Holo and Legendary cards are always kept
          {keepsAllShiny ? ", Shiny too" : ""}. Extra copies of injured or very young
          players are on <span className="font-semibold text-slate-200">Hold</span>.
          {pool === "pro" ? " Prices are the lowest Instant Buy listing." : ""}
        </div>

          </div>
        </details>

        {!gallery ? (
          <div className="text-slate-400">Load your gallery first.</div>
        ) : groups.length === 0 ? (
          <div className="text-slate-400">You have no extra copies here.</div>
        ) : (
          <div className="space-y-1.5">
            {sections.map(({ title, list, open }) => (
              <Fold key={title} title={title} count={list.length} startOpen={open}>
                {(limit) => (
          <ul className="space-y-1">
            {list.slice(0, limit).map((g) => (
              <li
                key={`${g.rarity}:${g.setSlug ?? ""}:${g.playerSlug}`}
                className={`rounded-lg border border-white/6 bg-card px-2 py-1.5 ${
                  g.rarity === "common" ? "jam-attn-set" : "jam-attn-info"
                }`}
              >
                <details className="cascade-section">
                <summary className="flex min-h-6 items-center justify-between gap-2 font-semibold text-slate-100">
                  <span className="inline-flex items-center gap-1">
                    <ChevronRight className="cascade-chevron h-3 w-3 shrink-0 text-slate-400" />
                    {g.playerName}{" "}
                    <span className="font-normal text-slate-400">
                      x{g.cards.length}
                      {severalSets && g.setSlug ? ` (${g.setSlug})` : ""}
                    </span>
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
                </summary>
                {g.depressedTier && (
                  <div className="mt-0.5 inline-flex flex-wrap items-center gap-1 rounded border border-amber-400/35 bg-amber-500/10 px-1.5 py-[1px] text-[11px] font-semibold text-amber-200">
                    <span>
                      {g.depressedTier.liveStars}★ for now ({g.depressedTier.liveEssence} Essence), normally about{" "}
                      {g.depressedTier.healthyStars}★ ({g.depressedTier.healthyEssence.toLocaleString()} Essence)
                    </span>
                  </div>
                )}
                <div className="mt-0.5 flex flex-wrap gap-x-2 text-[11px]">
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
                </details>
              </li>
            ))}
          </ul>
                )}
              </Fold>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}
