import { describe, expect, it } from "vitest";
import type { GalleryCard, PlayerSeasonStats } from "../shared/types";
import { buildDailyPickIdeas, DAILY_MISSIONS, missionGames, missionGameTeams, parsePickerMission } from "./dailyPicksMath";

/** The Christmas missions as Sorare showed them on 2026-12-25. */
const mission = (game: string, rule: string, reward = "50 Essence per correct choice") =>
  parsePickerMission(
    { title: `Christmas Game Picker: ${game}`, description: `Classic: Pick a player who ${rule} and win ${reward}. Win up to 250 Essence if all picks are successful.`, mode: "DECISIVE", slug: "x", picks: 3 },
    "limited",
  );
const NUGGETS = mission("Nuggets @ Warriors", "makes 3+ Three-Pointers in Nuggets @ Warriors");
const THUNDER = mission("Thunder @ Timberwolves", "outperforms his L10 by 5 points in Thunder @ Timberwolves, with a minimum score of 20,");

const SLATE = ["miami-heat", "boston-celtics", "philadelphia-76ers", "los-angeles-lakers", "oklahoma-city-thunder", "minnesota-timberwolves", "denver-nuggets", "golden-state-warriors"];
const card = (playerName: string, teamSlug: string): GalleryCard => ({
  slug: playerName, rarity: "limited", seasonYear: 2026, inSeasonEligible: true, grade: 0, powerMultiplier: 1, teamName: teamSlug, teamSlug, playerSlug: playerName, playerName,
  positions: ["basketball_guard"], l10: 25, l5: 25, sorareClassicProjected: null, sorareDailyProjected: null, starCost: 2,
});
const stats = { gamesPlayed: 20, avgMinutes: 28, avgPoints: 14, avgRebounds: 4, avgThreePointersMade: 1.9 } as PlayerSeasonStats;
const cards = [card("bennett stirtz", "oklahoma-city-thunder"), card("quentin grimes", "los-angeles-lakers"), card("aaron gordon", "denver-nuggets")];
const picks = (spec: typeof NUGGETS, slateTeamSlugs = SLATE, extraPlayers: GalleryCard[] = []) =>
  buildDailyPickIdeas({
    mission: spec, strategy: "best", ownership: "all", ownedCards: cards, extraPlayers, injuriesByName: {}, slateTeamSlugs,
    statsByName: Object.fromEntries([...cards, ...extraPlayers].map((c) => [c.playerName, stats])),
  }).map((i) => i.card.playerName);

describe("missions for one game", () => {
  it("read both teams from the mission", () => {
    expect(NUGGETS).toMatchObject({ gameTeamSlugs: ["denver-nuggets", "golden-state-warriors"], stat: "three_pointers", target: 3 });
    expect(THUNDER).toMatchObject({ gameTeamSlugs: ["oklahoma-city-thunder", "minnesota-timberwolves"], kind: "score", overperformBy: 5 });
    expect(mission("76ers @ Lakers", "records 2+ Steals in 76ers @ Lakers")).toMatchObject({ gameTeamSlugs: ["philadelphia-76ers", "los-angeles-lakers"], stat: "steals", target: 2 });
    expect(mission("Heat @ Celtics", "grabs 10+ Rebounds in Heat @ Celtics")).toMatchObject({ gameTeamSlugs: ["miami-heat", "boston-celtics"], stat: "rebounds", target: 10 });
    expect(mission("Spurs @ Knicks", "makes 1+ Blocks in Spurs @ Knicks")).toMatchObject({ gameTeamSlugs: ["san-antonio-spurs", "new-york-knicks"], stat: "blocks", target: 1 });
    expect(missionGameTeams("Portland Trail Blazers vs. LA Clippers")).toEqual(["portland-trail-blazers", "los-angeles-clippers"]);
  });

  it("only offer players of that game, owned or not", () => {
    expect(picks(NUGGETS)).toEqual(["aaron gordon"]);
    expect(picks(NUGGETS, SLATE, [card("steph", "golden-state-warriors"), card("lebron", "los-angeles-lakers")]).sort()).toEqual(["aaron gordon", "steph"]);
    expect(picks(THUNDER)).toEqual(["bennett stirtz"]);
  });

  it("know both spellings of the Clippers", () => {
    const clippers = mission("Clippers @ Warriors", "makes 3+ Three-Pointers in Clippers @ Warriors");
    expect(picks(clippers, ["la-clippers", "golden-state-warriors"], [card("kawhi", "la-clippers")])).toEqual(["kawhi"]);
  });

  it("offer nobody once the game is no longer open", () => {
    expect(picks(NUGGETS, SLATE.slice(0, 6))).toEqual([]);
  });

  it("leave the other missions open to every game", () => {
    expect(DAILY_MISSIONS.sharpshooter.gameTeamSlugs).toBeUndefined();
    expect(picks(DAILY_MISSIONS.sharpshooter)).toHaveLength(3);
    for (const text of ["Heat Check Picker: 3+ blocks", "Pick a player who beats his L10 by 7 points at least", "Magic at the rim"]) expect(missionGameTeams(text)).toEqual([]);
    const games = [{ homeTeamSlug: "golden-state-warriors", awayTeamSlug: "denver-nuggets" }, { homeTeamSlug: "boston-celtics", awayTeamSlug: "miami-heat" }];
    expect(missionGames(NUGGETS, games)).toEqual([games[0]]);
    expect(missionGames(DAILY_MISSIONS.pro_daily, games)).toEqual(games);
  });
});
