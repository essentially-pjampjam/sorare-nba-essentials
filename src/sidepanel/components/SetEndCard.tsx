import { useCallback, useEffect, useState } from "react";
import { priceText, type SetShopData } from "../../calculators/packChoiceMath";
import type { SetTeam } from "../../calculators/setCollectionsMath";
import { giftFor, giftText, isSetEnding, matchdayOf, type MissionPlan, NEXT_SET_BONUS, planMissions, playersToNextGift, type SetEndData } from "../../calculators/setEndMath";
import { IS_WEB } from "../../shared/platform";
import { getSetEnd } from "../api";
import { formatTimeLeft } from "../utils/format";

const dayName = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

const routeText = (r: NonNullable<MissionPlan["gems"]>) => `about ${r.count} ${r.pack.title} (${priceText(r.cost, r.pack.currency)})`;

function profitText(m: MissionPlan): string | null {
  if (m.gemProfit === null) return null;
  return m.gemProfit >= 0 ? "Gems come back." : "Costs more gems than it pays.";
}

function Mission({ m, today }: { m: MissionPlan; today: string }) {
  const routes = [m.essence, m.gems].filter((r) => r !== null).map(routeText);
  return (
    <li className="rounded-xl bg-inset px-2.5 py-2">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="min-w-0 truncate font-semibold text-slate-100" title={m.title}>
          {m.title}
        </span>
        <span className="shrink-0 text-emerald-300">{m.reward}</span>
      </div>
      <div className="mt-0.5 text-[11px] text-slate-300">
        {m.claim ? "Done: claim it on Sorare before the Set closes." : `${m.left} to go, ${m.progress} of ${m.target}`}
        {m.day && `. Best for Live Today packs: ${m.day.day === today ? "today" : dayName(m.day.day)}`}
      </div>
      {m.players.length > 0 && <div className="text-[11px] text-slate-400">Helps: {m.players.join(", ")}{m.morePlayers > 0 && ` +${m.morePlayers}`}</div>}
      {m.namesMissing && <div className="text-[11px] text-slate-400">Show the missing players of all teams below to see who helps.</div>}
      {routes.length > 0 && (
        <div className="text-[11px] text-slate-400">
          On average {routes.join(" or ")}. {profitText(m)}
        </div>
      )}
    </li>
  );
}

/** The last week of a Set: which Collect rewards are in reach, what the next Set may start with, what stays. */
export function SetEndView({ data, teams, shop, nowMs }: { data: SetEndData; teams: SetTeam[]; shop: SetShopData | null; nowMs: number }) {
  const missions = planMissions(data, teams, shop?.packs ?? [], nowMs);
  const sum = (pick: (t: SetTeam) => number) => teams.reduce((s, t) => s + pick(t), 0);
  const players = [sum((t) => t.ownedPlayers), sum((t) => t.totalPlayers)] as const;
  const gift = giftFor(...players);
  const next = playersToNextGift(...players);
  // Sorare can change the rules from Set to Set: these are confirmed for one of them only.
  const confirmed = data.setSlug === NEXT_SET_BONUS.setSlug;
  const { boughtGems } = NEXT_SET_BONUS;
  const over = nowMs >= data.lastGameMs;
  return (
    <div className="space-y-2 rounded-2xl border border-white/8 bg-card p-3">
      <div>
        <h3 className="text-xs font-semibold text-slate-100">Before the Set ends</h3>
        <p className="text-[11px] text-amber-200">
          {over ? "The last game is over." : `Last games in ${formatTimeLeft(new Date(data.lastGameMs).toISOString())}.`}
          {data.closesMs !== null &&
            ` Sorare closes it ${new Date(data.closesMs).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}, your time.`}{" "}
          Scrap extra copies, open your packs and claim rewards before that.
        </p>
      </div>

      {missions.length > 0 && (
        <ul className="space-y-1.5" aria-label="Collect rewards in reach">
          {missions.map((m) => (
            <Mission key={m.title} m={m} today={matchdayOf(nowMs)} />
          ))}
        </ul>
      )}
      {data.tasks === null && !IS_WEB && (
        <p className="text-[11px] text-slate-300">
          Open{" "}
          <a href="https://sorare.com/nba/series/play?missions=collect" target="_blank" rel="noopener noreferrer" className="font-semibold text-sky-300 underline underline-offset-2">
            Collect on Sorare
          </a>{" "}
          once and your nearest rewards show here. Click a mission there to also see which players it needs.
        </p>
      )}

      {gift && (
        <div className="rounded-xl bg-inset px-2.5 py-2">
          <div className="text-[11px] text-slate-400">
            {confirmed ? "Next Set bonus" : `Next Set bonus, if Sorare keeps the ${NEXT_SET_BONUS.setName} rules`}
          </div>
          <div className="text-xs font-semibold text-slate-100">{giftText(gift)}</div>
          <div className="text-[11px] text-slate-300">
            {next && `${next.players} more player${next.players === 1 ? "" : "s"} for ${giftText(next)}. `}
            Keep one card of every player until the Set closes.
          </div>
        </div>
      )}

      <details>
        <summary className="cursor-pointer py-1 text-[11px] font-semibold text-sky-300">What carries over</summary>
        <ul className="list-disc space-y-0.5 pb-1 pl-4 text-[11px] text-slate-300">
          <li>Gems stay. Save them unless a pack finishes a reward that is worth more.</li>
          <li>Set cards and Set Essence cannot be used in the next Set.</li>
          <li>Sorare does not say what happens to unopened packs, so open them.</li>
          <li>
            {!confirmed && `In ${NEXT_SET_BONUS.setName}: `}
            {`${NEXT_SET_BONUS.essencePerTenth.toLocaleString("en-US")} Essence of the next Set for every 10% of the players, and ${NEXT_SET_BONUS.gems} gems from ${NEXT_SET_BONUS.gemsFromShare * 100}%.`}
          </li>
          <li>
            {`${confirmed ? "Extra" : `In ${NEXT_SET_BONUS.setName}: extra`} gems for gems you bought during the Set: from ${boughtGems.least} (${boughtGems.from} bought) to ${boughtGems.most} (${boughtGems.to} bought). Gems you won do not count.`}
          </li>
          <li>NBA and Football count separately. Your Set profile on Sorare shows your bonus.</li>
        </ul>
      </details>
    </div>
  );
}

/** Loads the plan; shows nothing outside the last week of a Set. */
export function SetEndCard({ username, teams, shop }: { username: string; teams: SetTeam[]; shop: SetShopData | null }) {
  const [data, setData] = useState<SetEndData | null>(null);
  const packs = (shop?.packs ?? []).map((p) => p.slug).join(",");
  const load = useCallback(() => {
    getSetEnd(username, packs ? packs.split(",") : [])
      .then(setData)
      .catch(() => undefined);
  }, [username, packs]);
  // The shop also loads the chances of each player, so a new answer can know more.
  useEffect(load, [load, shop?.fetchedAt]);
  useEffect(() => {
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && changes.set_collect_v1) load();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [load]);
  const nowMs = Date.now();
  return data && teams.length > 0 && isSetEnding(data.lastGameMs, nowMs, data.closesMs) ? (
    <SetEndView data={data} teams={teams} shop={shop} nowMs={nowMs} />
  ) : null;
}
