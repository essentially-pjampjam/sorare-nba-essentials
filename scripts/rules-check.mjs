#!/usr/bin/env node
// Compares the built-in copy of Sorare's rules (src/shared/gameRules.ts) with Sorare's public API.
// Read-only, no key needed. Exit code 1 when something changed or a new competition appeared.
import { BUILTIN_GAME_RULES, BUILTIN_RULES_CHECKED_ON, describeRuleBoard, diffGameRules, parseRuleBoard } from "../src/shared/gameRules.ts";

const query = async (q) => {
  const res = await fetch("https://api.sorare.com/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: q }),
  });
  const json = await res.json();
  if (!json.data) throw new Error(json.errors?.[0]?.message ?? `HTTP ${res.status}`);
  return json.data;
};

const fixtures = (await query(`{ so5 { featuredSo5Fixtures(sport: NBA, first: 4) { slug displayName aasmState } } }`)).so5.featuredSo5Fixtures;
const gw = fixtures.find((f) => f.aasmState === "opened") ?? fixtures[0];
const data = await query(`{
  so5 { so5Fixture(slug: "${gw.slug}") { so5Leaderboards {
    slug displayName teamsCap rarityType isArena seasonality
    displayedTypedRules { __typename
      ... on So5AverageScoresRule { averageType max }
      ... on So5SameActiveClubRule { boundaries { max } }
      ... on So5SeasonBonusRule { boundaries { min } }
      ... on So5AgeRule { age { min max } }
      ... on So5ScarcityRule { rarities }
      ... on So5EntryItemRule { entryItem { ... on So5CardShardsEntryItem { quantity } } }
    } } } }
  config { marketFeeRateBasisPoints sealingConfig(sport: NBA) { unsealPeriodDays unsealsPerPeriod } }
}`);
const boards = new Map();
for (const raw of data.so5.so5Fixture.so5Leaderboards) {
  const rule = parseRuleBoard(raw);
  if (rule) boards.set(rule.kind, rule);
}
const live = {
  source: "live",
  fixtureSlug: gw.slug,
  checkedAt: Date.now(),
  boards: [...boards.values()],
  marketFeeBps: data.config.marketFeeRateBasisPoints,
  unsealPeriodDays: data.config.sealingConfig.unsealPeriodDays,
  unsealsPerPeriod: data.config.sealingConfig.unsealsPerPeriod,
};
const changes = diffGameRules(BUILTIN_GAME_RULES, live);
const unknown = live.boards.filter((b) => b.format === null);
console.log(`${gw.displayName} (${gw.slug}): ${live.boards.length} competitions read. Built-in copy from ${BUILTIN_RULES_CHECKED_ON}.`);
for (const c of changes) console.log(`  ${c.type.toUpperCase()}  ${c.label}${c.field ? `: ${c.from} -> ${c.to}` : ""}`);
for (const b of unknown) console.log(`  UNKNOWN TYPE  ${describeRuleBoard(b)} (add its format in parseRuleBoard)`);
if (changes.length === 0 && unknown.length === 0) console.log("  No differences.");
else process.exitCode = 1;
