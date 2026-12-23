/**
 * Everything that changes once per NBA season, in one file.
 *
 * New season checklist (Sorare rolls over in October):
 *  1. Conference Finals teams, Playoff teams and draft list below (last season's results).
 *  2. League Collect missions: names, targets and Essence (Sorare > Collect).
 *  3. Run `npm run rules:check` for the competition rules, which live in gameRules.ts.
 *  4. QUEST_SEASON below: the year Sorare prints on the League Collect quests.
 * Season labels such as "2026-27" are calculated, so they need no edit.
 * Quest ids like "draft-26" are only internal keys (saved in users' settings): keep them.
 * The all-time list of past champions is in wrappedMath.ts: add last season's finals there.
 */

/** Year as Sorare prints it on League Collect quests, e.g. "Draft 26'". */
export const QUEST_SEASON = "26'";

export const QUEST_LABEL = {
  draft: `Draft ${QUEST_SEASON}`,
  nonPlayoffs: `${QUEST_SEASON} Non Playoffs`,
  nonPlayoffsDashed: `${QUEST_SEASON} Non-Playoffs`,
  playoffs: `${QUEST_SEASON} Playoffs`,
  confFinals: `${QUEST_SEASON} Conference Finals`,
  confFinalsShort: `${QUEST_SEASON} Conf Finals`,
} as const;

/**
 * Dynamically resolves the active Sorare NBA season start year (e.g. 2026 for 2026-27,
 * advancing each October when the new NBA season tips off, with 2026 as floor).
 */
export function getActiveNbaSeasonYear(now: Date = new Date()): number {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const computed = month >= 10 ? year : year - 1;
  return Math.max(2026, computed);
}

/** Season as Sorare writes it, e.g. "2026-27". */
export function activeSeasonLabel(now: Date = new Date()): string {
  const year = getActiveNbaSeasonYear(now);
  return `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
}

export const NBA_26_CONF_FINALS_TEAMS = new Set<string>([
  "oklahoma-city-thunder",
  "san-antonio-spurs",
  "cleveland-cavaliers",
  "new-york-knicks",
]);

/** 2025-26 Playoff teams (excluding the 4 Conference Finals teams above) */
export const NBA_26_PLAYOFF_TEAMS = new Set<string>([
  "detroit-pistons",
  "boston-celtics",
  "orlando-magic",
  "philadelphia-76ers",
  "atlanta-hawks",
  "toronto-raptors",
  "denver-nuggets",
  "phoenix-suns",
  "minnesota-timberwolves",
  "los-angeles-lakers",
  "houston-rockets",
  "portland-trail-blazers",
]);

/** Exact 30 prospects eligible for Sorare's Draft 26' League Quest */
export const NBA_26_DRAFT_TOP_30_SLUGS: ReadonlySet<string> = new Set<string>([
  "ebuka-okorie-20070410",
  "karim-lopez-20070412",
  "zuby-ejiofor-20040420",
  "allen-graves-20060728",
  "christian-anderson-jr-20060402",
  "hannes-steinbach-20060501",
  "labaron-philon-jr-20051124",
  "chris-cenac-jr-20070201",
  "alex-karaban-20021111",
  "joshua-jefferson-20031121",
  "aday-mara-20050407",
  "aj-dybantsa-20070129",
  "bennett-stirtz-20031003",
  "brayden-burries-20050918",
  "caleb-wilson-20060718",
  "cameron-boozer-20070718",
  "cameron-carr-20041121",
  "dailyn-swain-20050715",
  "darius-acuff-20061116",
  "darryn-peterson-20070117",
  "jayden-quaintance-20070711",
  "keaton-wagler-20070203",
  "kingston-flemings-20070103",
  "koa-peat-20070120",
  "mikel-brown-20060403",
  "morez-johnson-20060125",
  "nate-ament-20061210",
  "sergio-de-larrea-20051104",
  "tarris-reed-jr-20030805",
  "yaxel-lendeborg-20020930",
]);

export interface LeagueEssenceMissionDef {
  id: string;
  name: string;
  description: string;
  nextStepTarget: number;
  essenceReward: number;
  firstOwnerOnly: boolean;
  /** Optional team slugs restricting eligibility (e.g. Conference Finals teams) */
  eligibleTeamSlugs?: string[];
}

export const LEAGUE_ESSENCE_MISSIONS: LeagueEssenceMissionDef[] = [
  {
    id: "draft-26",
    name: QUEST_LABEL.draft,
    description: "Collect first-owner cards from the top 30 of this season's draft.",
    nextStepTarget: 5,
    essenceReward: 500,
    firstOwnerOnly: true,
  },
  {
    id: "non-playoffs-26",
    name: QUEST_LABEL.nonPlayoffs,
    description: `First-owner players from teams outside the ${QUEST_SEASON} NBA Playoffs.`,
    nextStepTarget: 10,
    essenceReward: 1000,
    firstOwnerOnly: true,
  },
  {
    id: "conf-finals-26",
    name: QUEST_LABEL.confFinals,
    description: "First-owner players from OKC, SAS, CLE & NYK.",
    nextStepTarget: 10,
    essenceReward: 500,
    firstOwnerOnly: true,
    eligibleTeamSlugs: [...NBA_26_CONF_FINALS_TEAMS],
  },
  {
    id: "playoffs-26",
    name: QUEST_LABEL.playoffs,
    description: `First-owner players from ${QUEST_SEASON} Playoff teams (Conf Finals excl.).`,
    nextStepTarget: 12,
    essenceReward: 500,
    firstOwnerOnly: true,
  },
  {
    id: "full-collection",
    name: "Full Collection",
    description: "Collect all available players in a single NBA team.",
    nextStepTarget: 1,
    essenceReward: 2000,
    firstOwnerOnly: false,
  },
];

export type QuestStep = { target: number; reward: number };
const ladder = (targets: number[], rewards: number[]): QuestStep[] =>
  targets.map((target, i) => ({ target, reward: rewards[i] }));

/**
 * Live NBA League Collect ladders (Sorare `TasksTrack.steps`, checked 2026-11-20). Each quest has
 * its own milestones and Essence rewards; Full Collection counts complete teams.
 */
export const QUEST_LADDERS: Record<string, QuestStep[]> = {
  "draft-26": ladder([5, 10, 12, 14, 16, 18, 20, 25, 28, 30], [500, 500, 500, 500, 500, 500, 1000, 1000, 1000, 3000]),
  "non-playoffs-26": ladder(
    [10, 20, 35, 50, 75, 100, 125, 150, 200, 250],
    [1000, 1000, 1000, 2000, 2000, 2000, 3000, 4000, 4500, 5000],
  ),
  "playoffs-26": ladder(
    [12, 25, 40, 60, 80, 100, 125, 150, 175, 200],
    [500, 500, 750, 750, 1000, 2000, 3000, 4000, 5000, 6000],
  ),
  "conf-finals-26": ladder(
    [10, 15, 20, 25, 30, 40, 50, 60, 65, 70],
    [500, 500, 750, 750, 1000, 2000, 3000, 4000, 5000, 6000],
  ),
  "full-collection": ladder(
    [1, 3, 6, 8, 10, 12, 15, 20, 25, 30],
    [2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 15000],
  ),
};
