import { ChevronRight, ShieldCheck } from "lucide-react";
import { MODEL_SOURCES } from "../../calculators/modelTuning";
import { describeRuleBoard, type GameRuleChange } from "../../shared/gameRules";
import { NBA_COMPETITION_DIRECTORY } from "../../shared/constants";
import type { GameDataSnapshot, Rarity } from "../../shared/types";

export function describeRuleChange(c: GameRuleChange): string {
  if (c.type === "new") return `New: ${c.label}`;
  if (c.type === "removed") return `Not open this Game Week: ${c.label}`;
  return `${c.label} ${c.from} -> ${c.to}`;
}

/** Changes a manager should know about (boards that only pause for a week are left out). */
export function importantRuleChanges(data: GameDataSnapshot | null, sinceMs: number): GameRuleChange[] {
  if (!data) return [];
  return data.log.filter((e) => e.at > sinceMs).flatMap((e) => e.changes.filter((c) => c.type !== "removed"));
}

function ago(ms: number): string {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

export function LiveRulesCard({
  data,
  rarity,
  onRefresh,
  isRefreshing,
}: {
  data: GameDataSnapshot | null;
  rarity: Rarity;
  onRefresh: () => void;
  isRefreshing: boolean;
}) {
  const rules = data?.rules ?? null;
  const boards = (rules?.boards ?? []).filter((b) => b.rarity === rarity);
  const unknown = (rules?.boards ?? []).filter((b) => b.format === null);
  const log = (data?.log ?? []).slice(0, 6);

  return (
    <details id="sec-live-rules" className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-[#111726]">
      <summary className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-[11px] hover:bg-white/[0.03]">
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
          <ChevronRight className="cascade-chevron h-3.5 w-3.5 shrink-0 text-sky-400" />
          <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
          Competition rules
        </span>
        <span className="text-[11px] text-slate-400">
          {rules?.source === "live" ? `from Sorare, ${ago(rules.checkedAt)}` : "saved copy, not checked yet"}
        </span>
      </summary>
      <div className="space-y-3 border-t border-white/8 bg-[#0b101b] p-3 text-[11px] text-slate-300">
        {unknown.length > 0 && (
          <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-2 text-amber-100">
            <div className="font-semibold">New on Sorare, not in the lineup builder yet</div>
            {unknown.map((b) => (
              <div key={b.kind}>
                {describeRuleBoard(b)}: {b.starCap === null ? "no star cap" : `${b.starCap}★ cap`}
              </div>
            ))}
          </div>
        )}

        <table className="w-full text-left">
          <thead className="text-slate-400">
            <tr>
              <th className="pb-1 font-medium">Competition</th>
              <th className="pb-1 text-right font-medium">Stars</th>
              <th className="pb-1 text-right font-medium">Entries</th>
              <th className="pb-1 text-right font-medium">Cost</th>
            </tr>
          </thead>
          <tbody>
            {boards.map((b) => (
              <tr key={b.kind} className="border-t border-white/6">
                <td className="py-1 text-slate-100">
                  {describeRuleBoard(b).replace(/^(Limited|Rare|Super Rare|Unique)\s/, "")}
                  {b.minInSeason > 0 && <span className="text-slate-400"> (min {b.minInSeason} In-Season)</span>}
                </td>
                <td className="py-1 text-right tabular-nums">{b.starCap ?? "none"}</td>
                <td className="py-1 text-right tabular-nums">{b.entryLimit ?? "no limit"}</td>
                <td className="py-1 text-right tabular-nums">{b.entryCost > 0 ? `${b.entryCost} E` : "free"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rules && (
          <p className="text-slate-400">
            Max {boards[0]?.maxPerTeam ?? 4} players per NBA team. Market fee {rules.marketFeeBps / 100}%. Vault:{" "}
            {rules.unsealsPerPeriod} unseal every {rules.unsealPeriodDays} days.
          </p>
        )}

        <div className="space-y-1">
          {NBA_COMPETITION_DIRECTORY.map((room) => (
            <p key={room.id}>
              <span className="font-semibold text-slate-100">{room.name}.</span>{" "}
              <span className="text-slate-400">{room.eligibility}</span>
            </p>
          ))}
        </div>

        <div>
          <div className="mb-1 font-semibold text-slate-100">What changed</div>
          {log.length === 0 ? (
            <p className="text-slate-400">No changes seen since this version.</p>
          ) : (
            log.map((e) => (
              <div key={e.at} className="mb-1">
                <span className="text-slate-400">{new Date(e.at).toLocaleDateString()}</span>
                {e.changes.slice(0, 8).map((c, i) => (
                  <div key={`${c.kind}-${c.field ?? c.type}-${i}`}>{describeRuleChange(c)}</div>
                ))}
              </div>
            ))
          )}
        </div>

        <details>
          <summary className="cursor-pointer font-semibold text-slate-100">How sure are the numbers?</summary>
          <p className="mt-1 text-slate-400">
            Reward lines use {data?.gameWeeksKnown ?? 0} closed Game Weeks
            {data?.upcomingGames ? `, scaled to ${data.upcomingGames} NBA games in the coming one` : ""}.
          </p>
          <ul className="mt-1 space-y-1">
            {MODEL_SOURCES.map((m) => (
              <li key={m.part}>
                <span className={m.status === "measured" ? "text-emerald-300" : "text-amber-200"}>
                  {m.status === "measured" ? "Tested" : "Estimate"}
                </span>{" "}
                <span className="text-slate-100">{m.part}.</span> {m.note}
              </li>
            ))}
          </ul>
        </details>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="rounded-lg border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 font-semibold text-sky-100 hover:bg-sky-500/25 disabled:opacity-60"
        >
          {isRefreshing ? "Checking..." : "Check Sorare now"}
        </button>
      </div>
    </details>
  );
}
