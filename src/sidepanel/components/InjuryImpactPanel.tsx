import { Activity, ChevronRight, UserMinus } from "lucide-react";
import { useState } from "react";
import type { TeamInjuryImpact } from "../../calculators/injuryImpactMath";
import { NBA_POSITION_LABELS, NBA_TEAM_META } from "../../shared/constants";
import type { InjuryReportEntry } from "../../shared/types";
import { bestScoresText, useRecentScores, withoutText } from "./RecentScoresNote";

interface InjuryImpactPanelProps {
  impacts: TeamInjuryImpact[];
  injuriesByName: Record<string, InjuryReportEntry>;
}

/**
 * "Who Steps Up": missing players and the healthy teammates most likely to get more minutes,
 * best match first.
 */
export function InjuryImpactPanel({ impacts, injuriesByName }: InjuryImpactPanelProps) {
  const [opened, setOpened] = useState(false);
  const { byTeam, loading, incomplete } = useRecentScores(opened ? impacts.map((t) => t.teamSlug) : []);
  if (impacts.length === 0) return null;

  return (
    <details
      id="sec-injury-impact"
      onToggle={(e) => {
        // The rows inside fold too: only the panel itself starts the download.
        if (e.target === e.currentTarget && e.currentTarget.open) setOpened(true);
      }}
      className="cascade-section overflow-hidden rounded-2xl border border-white/8 bg-card"
    >
      <summary className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-semibold text-slate-100 hover:bg-white/3">
        <span className="flex items-center gap-1.5">
          <Activity className="h-3.5 w-3.5 text-rose-400" />
          Who Steps Up
        </span>
        <span className="jam-chip jam-chip-live">{impacts.length} {impacts.length === 1 ? "team" : "teams"}</span>
      </summary>

      <div className="space-y-2 border-t border-white/6 p-2.5">
        <p className="text-[11px] text-slate-400">
          Teammates who may play more while someone is missing. The order is an estimate. Median = his middle score.
          {loading ? " Loading real scores..." : incomplete ? " Real scores of some teams could not be loaded." : ""}
        </p>

        {impacts.map((team) => {
          const meta = NBA_TEAM_META[team.teamSlug];
          return (
            <div
              key={team.teamSlug}
              className="rounded-xl border border-white/8 bg-inset p-2"
              style={{
                borderLeftWidth: "3px",
                borderLeftColor: meta?.color ?? "#f43f5e",
              }}
            >
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px]">
                <span className="font-semibold text-slate-100">
                  {team.teamName}{" "}
                  <span className="text-[11px] font-normal text-slate-400">
                    ({team.gamesInSlate} {team.gamesInSlate === 1 ? "game" : "games"})
                  </span>
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {team.injuredPlayers.map((inj) => (
                    <span
                      key={inj.normalizedName}
                      className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-rose-200"
                      title={inj.comment || `${inj.playerName} ${inj.status}`}
                    >
                      <UserMinus className="h-2.5 w-2.5" />
                      {inj.playerName} ({inj.status === "OUT" ? "out" : "doubtful"}
                      {inj.positions.length > 0
                        ? ` · ${inj.positions.map((p) => NBA_POSITION_LABELS[p] ?? p).join("/")}`
                        : ""})
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                {team.beneficiaries.map((b) => {
                  const without = withoutText(b.card, byTeam, injuriesByName);
                  const best = bestScoresText(b.card, byTeam);
                  const row = (
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      {b.card.pictureUrl ? (
                        <img
                          src={b.card.pictureUrl}
                          alt={b.card.playerName}
                          loading="lazy"
                          decoding="async"
                          className="h-6 w-6 shrink-0 rounded-md object-cover object-top border border-white/10"
                        />
                      ) : (
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/8 text-[11px] font-bold text-slate-300">
                          {b.card.positions[0] ? NBA_POSITION_LABELS[b.card.positions[0]] : "F"}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className="truncate font-semibold text-slate-100">
                            {b.card.playerName}
                          </span>
                          {b.isOwned && (
                            <span className="rounded bg-emerald-500/20 px-1 py-0.2 text-[11px] font-semibold text-emerald-300">
                              Owned
                            </span>
                          )}
                        </div>
                        <div className={`text-[11px] tabular-nums ${without ? "text-slate-200" : "text-slate-400"}`}>
                          {without ?? b.reason}
                        </div>
                      </div>
                    </div>
                  );
                  const boxClass = "rounded-lg border border-white/6 bg-white/[0.025] text-[11px]";
                  return best ? (
                    <details key={b.card.slug} className={`group ${boxClass}`}>
                      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2 py-1">
                        {row}
                        <ChevronRight className="h-3 w-3 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
                      </summary>
                      <div className="border-t border-white/6 px-2 py-1 tabular-nums text-slate-400">
                        {without && <div>{b.reason}</div>}
                        <div>{best}</div>
                      </div>
                    </details>
                  ) : (
                    <div key={b.card.slug} className={`px-2 py-1 ${boxClass}`}>
                      {row}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </details>
  );
}
