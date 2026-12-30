import {
  BookOpen,
  Calculator,
  CheckSquare,
  Layers,
  Lock,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trophy,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  applyLineupBonus,
  calculateSorareNbaScore,
  SORARE_NBA_SCORING_WEIGHTS,
  type NbaBoxScoreInput,
} from "../../calculators/nbaScoringMath";

import { MODEL } from "../../calculators/modelTuning";
import { activeSeasonLabel } from "../../shared/constants";
import { findCompetitionRuleByKind, maxPerTeamDefault, starCapFor } from "../../shared/gameRules";

/** Rule text built from the live rules, so the guide never disagrees with the optimizer. */
function guideRules() {
  const limit = (kind: string) => findCompetitionRuleByKind(kind)?.entryLimit ?? null;
  return {
    champion: starCapFor("champion_16"),
    contender: starCapFor("contender_11"),
    perTeam: maxPerTeamDefault(),
    inSeasonEntries: limit("limited_in_season_champion"),
    classicEntries: limit("limited_champion"),
  };
}

type GuideTabId =
  | "scoring"
  | "competitions"
  | "stars"
  | "vault"
  | "set"
  | "checklist"
  | "math";

interface GuidesModalProps {
  initialTab?: GuideTabId;
  onClose: () => void;
}

const CHECKLIST_STORAGE_KEY = "jamassist_prelock_checklist_v1";

const PRELOCK_CHECKLIST_ITEMS: Array<{ id: string; title: string; detail: string }> = [
  {
    id: "injuries",
    title: "Check injuries",
    detail: "Swap out players who are Out or Doubtful before the Game Week starts.",
  },
  {
    id: "schedule-0g",
    title: "Check that every player has a game",
    detail: "Players with 2 games get two tries at a good score. Avoid players with no game.",
  },
  {
    id: "max-4-team",
    title: "Use at most 4 players from one NBA team",
    detail: "Sorare does not accept a Pro lineup with 5.",
  },
  {
    id: "delist-cards",
    title: "Take your best cards off the market",
    detail: "A card that is for sale does not count for your Team Collection bonus.",
  },
  {
    id: "season-cap",
    title: "Check seasons and stars",
    detail: `In-Season lineups need at least 4 cards from ${activeSeasonLabel()}, and every lineup must fit its star limit.`,
  },
  {
    id: "daily-reset",
    title: "Open the free pack and play the Daily Picker",
    detail: "Both start again at 07:00 UTC every day.",
  },
];

const BOX_SCORE_PRESETS: Array<{ label: string; stats: NbaBoxScoreInput }> = [
  {
    label: "Defender",
    stats: { points: 14, rebounds: 5, assists: 2, steals: 2, blocks: 1, turnovers: 1, threePointersMade: 3 },
  },
  {
    label: "Star guard",
    stats: { points: 28, rebounds: 5, assists: 9, steals: 2, blocks: 0, turnovers: 3, threePointersMade: 4 },
  },
  {
    label: "Triple-double",
    stats: { points: 24, rebounds: 13, assists: 10, steals: 1, blocks: 2, turnovers: 3, threePointersMade: 1 },
  },
];

/** Sorare's real limits, checked against 216 players on 2026-12-24 (docs/SORARE_FACTS.md). */
const STAR_BRACKETS: Array<{ stars: string; l10: string }> = [
  { stars: "5★", l10: "50 or more" },
  { stars: "4.5★", l10: "45 to 49" },
  { stars: "4★", l10: "40 to 44" },
  { stars: "3.5★", l10: "35 to 39" },
  { stars: "3★", l10: "30 to 34" },
  { stars: "2.5★", l10: "25 to 29" },
  { stars: "2★", l10: "20 to 24" },
  { stars: "1.5★", l10: "15 to 19" },
  { stars: "1★", l10: "under 15" },
];

const GUIDE_TABS: Array<{ id: GuideTabId; label: string; icon: typeof BookOpen }> = [
  { id: "scoring", label: "Scoring", icon: Calculator },
  { id: "competitions", label: "Competitions", icon: Trophy },
  { id: "stars", label: "Stars", icon: Sparkles },
  { id: "vault", label: "Vault", icon: Lock },
  { id: "set", label: "Set", icon: Layers },
  { id: "checklist", label: "Checklist", icon: CheckSquare },
  { id: "math", label: "How it works", icon: ShieldCheck },
];

function loadChecklistState(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "boolean") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function GuidesModal({ initialTab = "scoring", onClose }: GuidesModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [activeTab, setActiveTab] = useState<GuideTabId>(initialTab);
  const [boxScore, setBoxScore] = useState<NbaBoxScoreInput>(BOX_SCORE_PRESETS[1].stats);
  const [bonusPct, setBonusPct] = useState<number>(5);
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() => loadChecklistState());

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
      titleRef.current?.focus();
    }
    const onCloseEvent = () => onClose();
    dialog.addEventListener("close", onCloseEvent);

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
    };

    if (!("closedBy" in HTMLDialogElement.prototype)) {
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
    }

    return () => {
      dialog.removeEventListener("close", onCloseEvent);
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, [onClose]);

  const calc = useMemo(() => calculateSorareNbaScore(boxScore), [boxScore]);
  const boostedTotal = useMemo(
    () => applyLineupBonus(calc.totalScore, bonusPct),
    [calc.totalScore, bonusPct],
  );

  const toggleChecklist = (id: string) => {
    setCheckedMap((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const resetChecklist = () => {
    setCheckedMap({});
    try {
      localStorage.removeItem(CHECKLIST_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const checkedCount = PRELOCK_CHECKLIST_ITEMS.filter((item) => checkedMap[item.id]).length;

  const updateStat = (field: keyof NbaBoxScoreInput, raw: string) => {
    const num = Math.max(0, Math.min(99, Math.floor(Number(raw) || 0)));
    setBoxScore((prev) => ({ ...prev, [field]: num }));
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby="guides-hub-title"
      className="m-auto w-[min(95vw,440px)] overflow-hidden rounded-2xl border border-white/12 bg-inset p-0 text-slate-100 shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm"
    >
      <div className="flex h-[88vh] max-h-[660px] flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 bg-card px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-sky-400" />
            <h2 ref={titleRef} tabIndex={-1} style={{ outline: "none" }} id="guides-hub-title" className="text-xs font-bold tracking-tight text-slate-100">
              Guides
            </h2>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close guides"
            className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-white/8 bg-inset px-3 py-2" role="tablist">
          {GUIDE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-6 items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[11px] font-semibold transition ${
                  active
                    ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                    : "border-white/8 bg-white/[0.03] text-slate-400 hover:border-white/15 hover:text-slate-200"
                }`}
              >
                <Icon className="h-3 w-3" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="flex-1 space-y-3 overflow-y-auto p-3.5 text-[11px] leading-relaxed text-slate-300">
          {activeTab === "scoring" && (
            <div className="space-y-3">
              <div className="rounded-xl border border-white/8 bg-card p-2.5">
                <div className="mb-1.5 text-[11px] font-bold text-slate-100">
                  Points per stat
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                  <div className="rounded-lg border border-white/6 bg-inset px-2 py-1">
                    <span className="text-slate-400">PTS</span>{" "}
                    <span className="float-right font-bold text-emerald-300">+{SORARE_NBA_SCORING_WEIGHTS.points}</span>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-inset px-2 py-1">
                    <span className="text-slate-400">REB</span>{" "}
                    <span className="float-right font-bold text-emerald-300">+{SORARE_NBA_SCORING_WEIGHTS.rebounds}</span>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-inset px-2 py-1">
                    <span className="text-slate-400">AST</span>{" "}
                    <span className="float-right font-bold text-emerald-300">+{SORARE_NBA_SCORING_WEIGHTS.assists}</span>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-inset px-2 py-1">
                    <span className="text-slate-400">STL</span>{" "}
                    <span className="float-right font-bold text-sky-300">+{SORARE_NBA_SCORING_WEIGHTS.steals}</span>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-inset px-2 py-1">
                    <span className="text-slate-400">BLK</span>{" "}
                    <span className="float-right font-bold text-sky-300">+{SORARE_NBA_SCORING_WEIGHTS.blocks}</span>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-inset px-2 py-1">
                    <span className="text-slate-400">TO</span>{" "}
                    <span className="float-right font-bold text-rose-300">{SORARE_NBA_SCORING_WEIGHTS.turnovers}</span>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-inset px-2 py-1">
                    <span className="text-slate-400">3PM</span>{" "}
                    <span className="float-right font-bold text-emerald-300">+{SORARE_NBA_SCORING_WEIGHTS.threePointersMade}</span>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-inset px-2 py-1">
                    <span className="text-slate-400">DD</span>{" "}
                    <span className="float-right font-bold text-amber-300">+{SORARE_NBA_SCORING_WEIGHTS.doubleDouble}</span>
                  </div>
                  <div className="rounded-lg border border-white/6 bg-inset px-2 py-1">
                    <span className="text-slate-400">TD</span>{" "}
                    <span className="float-right font-bold text-amber-300">+1 (+2 tot)</span>
                  </div>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400">
                  Steals and blocks count most, and every turnover costs 2. A double-double gives 1 extra point, a
                  triple-double 2.
                </p>
              </div>

              <div className="rounded-xl border border-sky-400/20 bg-card p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[11px] font-bold text-sky-200">Try a game</span>
                  <div className="flex flex-wrap gap-1">
                    {BOX_SCORE_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setBoxScore(preset.stats)}
                        className="min-h-6 rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[11px] font-medium text-slate-300 hover:border-sky-400/40 hover:text-white"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      ["points", "PTS"],
                      ["rebounds", "REB"],
                      ["assists", "AST"],
                      ["steals", "STL"],
                      ["blocks", "BLK"],
                      ["turnovers", "TO"],
                      ["threePointersMade", "3PM"],
                    ] as Array<[keyof NbaBoxScoreInput, string]>
                  ).map(([field, label]) => (
                    <label key={field} className="flex flex-col gap-0.5 text-[11px] text-slate-400">
                      <span>{label}</span>
                      <input
                        type="number"
                        min={0}
                        max={99}
                        value={boxScore[field]}
                        onChange={(e) => updateStat(field, e.target.value)}
                        aria-label={`Box score ${label}`}
                        className="rounded-lg border border-white/10 bg-inset px-2 py-1 text-xs font-semibold text-slate-100 focus:border-sky-400"
                      />
                    </label>
                  ))}
                  <label className="flex flex-col gap-0.5 text-[11px] text-slate-400">
                    <span>Bonus %</span>
                    <input
                      type="number"
                      min={0}
                      max={40}
                      value={bonusPct}
                      onChange={(e) => setBonusPct(Math.max(0, Math.min(40, Number(e.target.value) || 0)))}
                      aria-label="Card bonus percentage"
                      className="rounded-lg border border-white/10 bg-inset px-2 py-1 text-xs font-semibold text-amber-200 focus:border-sky-400"
                    />
                  </label>
                </div>

                <div className="flex items-center justify-between rounded-lg border border-white/8 bg-inset px-2.5 py-2">
                  <div>
                    <div className="text-[11px] text-slate-400">
                      Score
                      {calc.doubleDoubleBonus > 0 && (
                        <span className="ml-1.5 rounded bg-amber-500/20 px-1 py-0.5 text-[11px] font-semibold text-amber-200">
                          {calc.tripleDoubleBonus > 0 ? "Triple-double +2" : "Double-double +1"}
                        </span>
                      )}
                    </div>
                    <div className="text-base font-extrabold text-slate-100">{calc.totalScore.toFixed(1)} pts</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-slate-400">With +{bonusPct}% bonus</div>
                    <div className="text-base font-extrabold text-emerald-300">{boostedTotal.toFixed(1)} pts</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "competitions" && (
            <div className="space-y-2.5">
              <div className="rounded-xl border border-white/8 bg-card p-2.5 space-y-1.5">
                <div className="font-bold text-slate-100">Pro competitions</div>
                <ul className="list-disc space-y-1 pl-4 text-[11px] text-slate-300">
                  <li>
                    <strong className="text-slate-100">Champion:</strong> 5 cards with {guideRules().champion} stars or less.
                  </li>
                  <li>
                    <strong className="text-slate-100">Contender:</strong> 5 cards with {guideRules().contender} stars or less. Cheap players who score well matter most.
                  </li>
                  <li>
                    <strong className="text-slate-100">In-Season:</strong> at least 4 of the 5 cards from {activeSeasonLabel()}. Up to {guideRules().inSeasonEntries} lineups per competition.
                  </li>
                  <li>
                    <strong className="text-slate-100">Classic:</strong> cards from any season. Up to {guideRules().classicEntries} lineups per competition.
                  </li>
                  <li>
                    <strong className="text-slate-100">Arena:</strong> rooms of 10 managers where the best half earns a reward. U23 rooms take players up to 23, Veterans rooms from 30.
                  </li>
                </ul>
                <p className="text-[11px] text-slate-400">
                  Everywhere: at most {guideRules().perTeam} players from one NBA team, any positions, no captain.
                </p>
              </div>
              <div className="rounded-xl border border-white/8 bg-card p-2.5 space-y-1">
                <div className="font-bold text-slate-100">Only the best game counts</div>
                <p className="text-[11px] text-slate-300">
                  Sorare takes each player&apos;s <strong className="text-slate-100">best game</strong> of the Game Week, not the average. Most players have 1 or 2 games, sometimes 3. With 2 games the best one is usually 1.2x to 1.4x a single game, and more for cheap players.
                </p>
                <p className="text-[11px] text-slate-400">
                  Use <strong className="text-slate-200">Safe floor</strong> in Arena rooms and <strong className="text-slate-200">High ceiling</strong> in big competitions where only the top places earn a lot.
                </p>
              </div>
            </div>
          )}

          {activeTab === "stars" && (
            <div className="space-y-2.5">
              <div className="rounded-xl border border-white/8 bg-card p-2.5">
                <div className="mb-1.5 font-bold text-slate-100">Stars by average of the last 10 games</div>
                <div className="space-y-1 text-[11px]">
                  {STAR_BRACKETS.map((row) => (
                    <div
                      key={row.stars}
                      className="flex items-center justify-between rounded-md border border-white/6 bg-inset px-2 py-1"
                    >
                      <span className="w-10 font-bold text-amber-300">{row.stars}</span>
                      <span className="text-slate-200">{row.l10}</span>
                    </div>
                  ))}
                </div>
                <p className="mt-1.5 text-slate-400">
                  Checked 24 Dec 2026. The stars on the card are what count: injured players can be rated lower for a while.
                </p>
              </div>
              <div className="rounded-xl border border-white/8 bg-card p-2.5 space-y-1.5">
                <div className="font-bold text-slate-100">Changing stars and bonuses</div>
                <ul className="list-disc space-y-1 pl-4 text-[11px]">
                  <li>
                    <strong className="text-emerald-300">May rise:</strong> the last 5 games were better than the last 10, so the player may soon cost more stars.
                  </li>
                  <li>
                    <strong className="text-sky-300">May drop:</strong> the last 5 games were worse, so the player may soon cost fewer stars.
                  </li>
                  <li>
                    <strong className="text-slate-100">Bonuses add up:</strong> +5% for {activeSeasonLabel()} cards, +1% to +5% for your Team Collection and +1% per card level, up to +10%. A sold card loses half its XP. Rare cards get +10% in Champion.
                  </li>
                </ul>
              </div>
            </div>
          )}

          {activeTab === "vault" && (
            <div className="space-y-2.5">
              <div className="rounded-xl border border-white/8 bg-card p-2.5 space-y-1.5">
                <div className="font-bold text-slate-100">Sealing Points</div>
                <p>
                  Sealing a card in the Vault gives 1, 2, 5, 20, 50 or 200 points. It depends on the card&apos;s rarity and
                  the player&apos;s level. Sorare shows the exact number before you seal.
                </p>
              </div>
              <div className="rounded-xl border border-amber-400/20 bg-amber-500/5 p-2.5 space-y-1">
                <div className="font-bold text-amber-200">Before you seal</div>
                <ul className="list-disc space-y-1 pl-4 text-[11px] text-slate-300">
                  <li>
                    A sealed card cannot be played or sold. You can unseal 1 card per rarity every 14 days.
                  </li>
                  <li>
                    Sealing takes the card off the market and cancels any open lineup it is in.
                  </li>
                  <li>
                    A higher Vault level raises your Pro competition rewards, not Arena rewards. Set cards have no Vault.
                  </li>
                  <li>
                    Seal cheap spare copies. Sell extra cards that have a good price.
                  </li>
                </ul>
              </div>
            </div>
          )}

          {activeTab === "set" && (
            <div className="space-y-2.5">
              <div className="rounded-xl border border-white/8 bg-card p-2.5 space-y-1.5">
                <div className="font-bold text-slate-100">How to play Set</div>
                <ol className="list-decimal space-y-1 pl-4 text-[11px]">
                  <li>
                    <strong className="text-slate-100">Every day:</strong> open the free Daily Pack and play the Daily Picker. The day starts at 07:00 UTC.
                  </li>
                  <li>
                    <strong className="text-slate-100">Solo:</strong> up to 4 teams with 16 stars or less. A team that misses the target costs one of your 4 lives. Lives you do not use stay for a later day.
                  </li>
                  <li>
                    <strong className="text-slate-100">Squad:</strong> 1 team per manager, up to 10 managers. The 3 best teams count together. If they miss the target, the squad starts again at level 1.
                  </li>
                  <li>
                    <strong className="text-slate-100">Extra copies:</strong> keep 2 of good players and scrap the rest for Essence. A Bronze pack costs 1,000. Keep Shiny (+5% or +15%), Holo (+10% or +20%) and Legendary (+30%) cards.
                  </li>
                  <li>
                    <strong className="text-slate-100">New Set:</strong> cards and Essence of a Set cannot be used in the next one. The panel tells you when the last week starts.
                  </li>
                </ol>
              </div>
            </div>
          )}

          {activeTab === "checklist" && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-100">
                  Before the Game Week ({checkedCount}/{PRELOCK_CHECKLIST_ITEMS.length})
                </span>
                <button
                  type="button"
                  onClick={resetChecklist}
                  className="inline-flex min-h-6 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] font-semibold text-slate-300 hover:border-sky-400/40 hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  Clear all
                </button>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-emerald-400 transition-all"
                  style={{
                    width: `${Math.round((checkedCount / PRELOCK_CHECKLIST_ITEMS.length) * 100)}%`,
                  }}
                />
              </div>

              <div className="space-y-1.5">
                {PRELOCK_CHECKLIST_ITEMS.map((item) => {
                  const done = Boolean(checkedMap[item.id]);
                  return (
                    <label
                      key={item.id}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2 transition ${
                        done
                          ? "border-emerald-400/30 bg-emerald-500/10"
                          : "border-white/8 bg-card hover:border-white/15"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => toggleChecklist(item.id)}
                        className="mt-0.5 h-3.5 w-3.5 accent-sky-400"
                      />
                      <div className="min-w-0">
                        <div className={`font-semibold ${done ? "text-emerald-200 line-through" : "text-slate-100"}`}>
                          {item.title}
                        </div>
                        <div className="text-[11px] text-slate-400">{item.detail}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === "math" && (
            <div className="space-y-2.5">
              <div className="rounded-xl border border-white/8 bg-card p-2.5 space-y-1.5">
                <div className="font-bold text-slate-100">Where the numbers come from</div>
                <ul className="list-disc space-y-1 pl-4 text-[11px]">
                  <li>
                    <strong className="text-slate-100">Predicted score:</strong> {Math.round(MODEL.blend.sorare * 100)}% Sorare&apos;s own prediction, {Math.round(MODEL.blend.l5 * 100)}% last 5 and {Math.round(MODEL.blend.l10 * 100)}% last 10 games. A real game often lands 10 points higher or lower.
                  </li>
                  <li>
                    <strong className="text-slate-100">Safe floor and High ceiling:</strong> a lineup beats its safe floor about 9 times out of 10, and reaches its high ceiling about 1 time in 10.
                  </li>
                  <li>
                    <strong className="text-slate-100">Score you need:</strong> the average of the last {MODEL.cutoff.gameWeeks} Game Weeks, adjusted for the number of NBA games. It is usually off by about {Math.round(MODEL.cutoff.typicalError * 100)}%.
                  </li>
                  <li>
                    <strong className="text-slate-100">Sealing deals:</strong> finds the cards that give the most Sealing Points for your budget.
                  </li>
                  <li>
                    <strong className="text-slate-100">Prices:</strong> the lowest Instant Buy listing. Auction bids and bundles are never mixed in.
                  </li>
                </ul>
              </div>
              <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/5 p-2.5 space-y-1">
                <div className="font-bold text-emerald-200">Your data</div>
                <p className="text-[11px] text-slate-300">
                  Your data stays on this computer unless you sign in with Sorare. Then your tags, settings, saved lineups and Game Week history are also stored on the sync server. Your API key never is. Cards and prices come from Sorare, injuries and schedules from ESPN. The extension also reads your own lineups, Squad and Essence from your open Sorare tab, on your computer only. Once a day it asks GitHub if there is a new version. No tracking.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
