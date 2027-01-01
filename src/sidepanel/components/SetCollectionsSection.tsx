import { RefreshCw } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { SetShopData } from "../../calculators/packChoiceMath";
import { type SetCollectionsData, type SetTeam, summarizeSet, teamLeftText } from "../../calculators/setCollectionsMath";
import { getSetCollections } from "../api";
import { formatTimeLeft } from "../utils/format";
import { useSetShop } from "../utils/useSetShop";
import { ExtensionOnlyNote } from "./ExtensionOnlyNote";
import { PackChoiceCard } from "./PackChoiceCard";
import { SetEndCard } from "./SetEndCard";

const TEAMS_SHOWN = 6;

function Bar({ value, total, label }: { value: number; total: number; label: string }) {
  return (
    <progress
      value={value}
      max={Math.max(1, total)}
      aria-label={label}
      className="block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-black/40 [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-emerald-400"
    />
  );
}

function TeamRow({ team }: { team: SetTeam }) {
  return (
    <li className="rounded-xl bg-inset px-2.5 py-2">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="min-w-0 truncate font-semibold text-slate-100" title={team.name}>
          {team.name}
        </span>
        <span className="shrink-0 tabular-nums text-slate-400">
          {team.ownedPlayers} of {team.totalPlayers}
        </span>
      </div>
      <div className="mt-0.5 text-[11px] text-slate-300" title={team.missing?.map((p) => p.name).join(", ")}>
        {teamLeftText(team)}
      </div>
    </li>
  );
}

const FOLD = "cursor-pointer py-1 text-[11px] font-semibold text-sky-300";

/** What the Collections tab shows in Set mode, without any loading of its own. */
export function SetCollectionsView({
  data,
  shop,
  loading,
  error,
  onRefresh,
  onLoadAll,
  ending = null,
}: {
  data: SetCollectionsData | null;
  shop: SetShopData | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onLoadAll: () => void;
  /** The plan for the last week of a Set. */
  ending?: ReactNode;
}) {
  const sum = data ? summarizeSet(data.teams) : null;
  const unnamed = sum?.open.filter((t) => t.missing === null).length ?? 0;
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-white/8 bg-card p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-400">
              {data ? `${data.setName} Set${data.setEndsAt ? `, last games in ${formatTimeLeft(data.setEndsAt)}` : ""}` : "Set collections"}
            </div>
            {sum && sum.totalPlayers > 0 ? (
              <h2 className="text-sm font-semibold text-slate-100">
                {sum.ownedPlayers} of {sum.totalPlayers} players, {sum.complete.length} of {data?.teams.length} teams complete
              </h2>
            ) : (
              <h2 className="text-sm font-semibold text-slate-100">
                {loading ? "Loading your collections..." : data ? "No team collections found" : "Collections not loaded"}
              </h2>
            )}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="jam-btn-secondary inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            Update
          </button>
        </div>
        {sum && sum.totalPlayers > 0 && (
          <div className="mt-2">
            <Bar value={sum.ownedPlayers} total={sum.totalPlayers} label="Players you own in this Set" />
          </div>
        )}
        {error && (
          <div role="alert" className="mt-2 text-[11px] text-rose-300">
            {error}
          </div>
        )}
      </div>

      {ending}

      {shop && shop.packs.length > 0 && sum && (
        <div className="rounded-2xl border border-white/8 bg-card p-3">
          <h3 className="mb-2 text-xs font-semibold text-slate-100">Which pack to open</h3>
          <PackChoiceCard shop={shop} firstGoal={sum.open.length > 0 ? "collections" : "lineups"} />
        </div>
      )}

      {sum && sum.open.length > 0 && (
        <div className="rounded-2xl border border-white/8 bg-card p-3">
          <h3 className="mb-2 text-xs font-semibold text-slate-100">Nearest to complete</h3>
          <ul className="space-y-1.5">
            {sum.open.slice(0, TEAMS_SHOWN).map((t) => (
              <TeamRow key={t.slug} team={t} />
            ))}
          </ul>
          {sum.open.length > TEAMS_SHOWN && (
            <details className="mt-1.5">
              <summary className={FOLD}>{sum.open.length - TEAMS_SHOWN} more team{sum.open.length - TEAMS_SHOWN === 1 ? "" : "s"}</summary>
              {unnamed > 0 && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={onLoadAll}
                  className="jam-btn-secondary mb-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold disabled:opacity-50"
                >
                  Show missing players of {unnamed} team{unnamed === 1 ? "" : "s"}
                </button>
              )}
              <ul className="space-y-1.5">
                {sum.open.slice(TEAMS_SHOWN).map((t) => (
                  <TeamRow key={t.slug} team={t} />
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {sum && sum.totalPlayers > 0 && (
        <div className="rounded-2xl border border-white/8 bg-card px-3 py-2">
          {sum.complete.length > 0 && (
            <details>
              <summary className={FOLD}>
                {sum.complete.length} complete team{sum.complete.length === 1 ? "" : "s"}
              </summary>
              <p className="pb-1 text-[11px] text-slate-300">{sum.complete.map((t) => t.name).join(", ")}</p>
            </details>
          )}
          <details>
            <summary className={FOLD}>Card versions (Holo, Shiny and others)</summary>
            <div className="pb-1 text-[11px] text-slate-300">
              <p className="mb-1">
                {sum.ownedVersions.toLocaleString("en-US")} of {sum.totalVersions.toLocaleString("en-US")} versions. A team counts as complete with
                one card of every player.
              </p>
              <Bar value={sum.ownedVersions} total={sum.totalVersions} label="Card versions you own in this Set" />
            </div>
          </details>
        </div>
      )}
      <ExtensionOnlyNote>your Collect missions with their rewards, and your gem and Essence balance.</ExtensionOnlyNote>
    </div>
  );
}

/** Collections tab in Set mode: progress of the running Set and which pack brings missing players. */
export function SetCollectionsSection({ username, refreshSeq }: { username: string; refreshSeq: number }) {
  const [data, setData] = useState<SetCollectionsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { shop, reload } = useSetShop();
  /** Only the newest load may change the screen. */
  const run = useRef(0);

  const load = useCallback(
    async (refresh: boolean, all = false) => {
      if (!username) return;
      const mine = ++run.current;
      const show = (next: SetCollectionsData) => {
        if (mine === run.current) setData(next);
      };
      setLoading(true);
      setError(null);
      try {
        // Numbers first, then the names of the players that are missing, then the packs that have them.
        if (!all) show(await getSetCollections(username, { refresh }));
        show(await getSetCollections(username, { missing: all ? "all" : "nearest" }));
        await reload(refresh);
        show(await getSetCollections(username));
      } catch (e) {
        if (mine === run.current) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (mine === run.current) setLoading(false);
      }
    },
    [reload, username],
  );

  useEffect(() => {
    setData(null);
    void load(false);
    return () => {
      run.current += 1;
    };
  }, [load]);

  const seenRefresh = useRef(refreshSeq);
  useEffect(() => {
    if (seenRefresh.current === refreshSeq) return;
    seenRefresh.current = refreshSeq;
    void load(true);
  }, [load, refreshSeq]);

  if (!username) {
    return (
      <div className="rounded-2xl border border-white/8 bg-card p-4 text-center text-xs text-slate-300">
        Type your Sorare username at the top to see your Set collections.
      </div>
    );
  }
  return (
    <SetCollectionsView
      data={data}
      shop={shop}
      loading={loading}
      error={error}
      onRefresh={() => void load(true)}
      onLoadAll={() => void load(false, true)}
      ending={data && <SetEndCard username={username} teams={data.teams} shop={shop} />}
    />
  );
}
