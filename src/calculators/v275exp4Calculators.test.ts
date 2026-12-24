import { describe, expect, it } from "vitest";
import { estimateTierRewardEv } from "./entryEvMath";
import { evaluateInjuryBeneficiaries } from "./injuryImpactMath";
import { evaluateCardForLineup } from "./lineupOptimizerMath";
import { summarizeRewardTiers } from "./rewardTiersMath";
import {
  evaluateUnsealResealOpportunities,
  mergeSealedBaselineSnapshots,
} from "./vaultSealingMath";
import { computePeakOrderStatistic, computePerGamePeakMultiplier } from "./vegasMath";
import type {
  GalleryCard,
  InjuryReportEntry,
  TeamSlateSchedule,
} from "../shared/types";

function makeCard(overrides: Partial<GalleryCard> = {}): GalleryCard {
  return {
    slug: "card-1",
    rarity: "limited",
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 10,
    powerMultiplier: 1.0,
    teamName: "Boston Celtics",
    teamSlug: "boston-celtics",
    playerSlug: "player-1",
    playerName: "Player One",
    positions: ["basketball_guard"],
    l10: 30,
    l5: 32,
    sorareClassicProjected: 30,
    sorareDailyProjected: 30,
    starCost: 3,
    ...overrides,
  };
}

describe("v2.7.5-exp4 pure calculators", () => {
  describe("per-game Vegas/B2B peak order statistics", () => {
    it("returns exact single-game mean for 1 game and higher expected max for 2+ games", () => {
      expect(computePeakOrderStatistic([], 0.35)).toBe(0);
      expect(computePeakOrderStatistic([40], 0.35)).toBe(40);
      const twoEqual = computePeakOrderStatistic([40, 40], 0.35);
      // For two identical normals N(40, 14^2), E[max] = 40 + 14 / sqrt(pi) = ~47.90
      expect(twoEqual).toBeGreaterThan(47.5);
      expect(twoEqual).toBeLessThan(48.3);
      const threeEqual = computePeakOrderStatistic([40, 40, 40], 0.35);
      expect(threeEqual).toBeGreaterThan(twoEqual);
    });

    it("favors a 2G slate with one shootout + one B2B over two neutral B2B blowout games", () => {
      const shootoutAndB2B = computePerGamePeakMultiplier([
        { impliedTeamTotal: 124, spread: -2, blowoutRisk: false, isBackToBack: false },
        { impliedTeamTotal: 108, spread: -12, blowoutRisk: true, isBackToBack: true },
      ]);
      const twoBadGames = computePerGamePeakMultiplier([
        { impliedTeamTotal: 108, spread: -12, blowoutRisk: true, isBackToBack: true },
        { impliedTeamTotal: 108, spread: -12, blowoutRisk: true, isBackToBack: true },
      ]);
      expect(shootoutAndB2B).toBeGreaterThan(twoBadGames);
    });

    it("wires gameContexts into evaluateCardForLineup without double-counting Vegas/rest", () => {
      const card = makeCard({ l10: 30, l5: 30, sorareClassicProjected: 30 });
      const sched: Record<string, TeamSlateSchedule> = {
        "boston-celtics": {
          teamSlug: "boston-celtics",
          teamName: "Boston Celtics",
          abbr: "BOS",
          games: 2,
          matchups: ["vs LAL", "@ GSW"],
          hasBackToBack: true,
          difficultyTag: "NEUTRAL",
          impliedTeamTotal: 122,
          blowoutRisk: false,
          gameContexts: [
            { date: "2026-11-22", matchup: "vs LAL", impliedTeamTotal: 122, spread: -3, blowoutRisk: false, isBackToBack: false },
            { date: "2026-11-23", matchup: "@ GSW", impliedTeamTotal: 112, spread: 4, blowoutRisk: false, isBackToBack: true },
          ],
        },
      };
      const ev = evaluateCardForLineup(card, "sorare_l10", new Map(), {}, { "boston-celtics": 2 }, sched);
      expect(ev.boostSummary.vegasMultiplier).toBe(1);
      expect(ev.boostSummary.restMultiplier).toBe(1);
      expect(ev.boostSummary.slateMultiplier).toBeGreaterThan(1.1);
      expect(ev.effectiveScore).toBeGreaterThan(33);
    });
  });

  describe("live rewardTiers-driven Dollar/Essence EV", () => {
    it("summarizes cash and Essence tiers and parses them cleanly for EV", () => {
      const summary = summarizeRewardTiers([
        { ranks: 1, rewardConfigs: [{ __typename: "MonetaryRewardConfig", amount: { usdCents: 100000 } }] },
        { ranks: 2, rewardConfigs: [{ __typename: "MonetaryRewardConfig", amount: { usdCents: 25000 } }] },
        { ranks: 50, rewardConfigs: [{ __typename: "CardShardRewardConfig", quantity: 100 }] },
      ]);
      expect(summary.tiers[0].label).toBe("$1,000");
      expect(summary.tiers[1].label).toBe("$250");
      expect(summary.tiers[2].label).toBe("100 Essence");
    });

    it("computes higher cash and Essence EV for stronger projected lineups", () => {
      const tiers = summarizeRewardTiers([
        { ranks: 1, rewardConfigs: [{ __typename: "MonetaryRewardConfig", amount: { usdCents: 50000 } }] },
        { ranks: 9, rewardConfigs: [{ __typename: "MonetaryRewardConfig", amount: { usdCents: 5000 } }] },
        { ranks: 90, rewardConfigs: [{ __typename: "CardShardRewardConfig", quantity: 150 }] },
      ]).tiers;

      const weak = estimateTierRewardEv({
        mean: 140,
        sd: 28,
        paidPlaces: 100,
        paidCutoffScore: 180,
        podiumScore: 240,
        top1Score: 260,
        rewardTiers: tiers,
      });
      const strong = estimateTierRewardEv({
        mean: 215,
        sd: 28,
        paidPlaces: 100,
        paidCutoffScore: 180,
        podiumScore: 240,
        top1Score: 260,
        rewardTiers: tiers,
      });

      expect(strong.expectedCashUsd).toBeGreaterThan(weak.expectedCashUsd);
      expect(strong.expectedEssence).toBeGreaterThan(weak.expectedEssence);
      expect(strong.expectedCashUsd).toBeGreaterThan(0);
      expect(strong.expectedEssence).toBeGreaterThan(0);
    });

    it("returns zeros cleanly when mean or rewardTiers are missing", () => {
      const empty = estimateTierRewardEv({
        mean: null,
        sd: 25,
        paidPlaces: 50,
        paidCutoffScore: 170,
        rewardTiers: [],
      });
      expect(empty.expectedCashUsd).toBe(0);
      expect(empty.expectedEssence).toBe(0);
    });
  });

  describe("position-aware injury impact analyzer", () => {
    it("gives higher boost to exact-position healthy teammates than cross-position teammates", () => {
      const injuredStar = makeCard({
        slug: "star-g",
        playerSlug: "star-g",
        playerName: "Star Guard",
        positions: ["basketball_guard"],
        l10: 45,
      });
      const backupGuard = makeCard({
        slug: "backup-g",
        playerSlug: "backup-g",
        playerName: "Backup Guard",
        positions: ["basketball_guard"],
        l10: 22,
      });
      const center = makeCard({
        slug: "center-c",
        playerSlug: "center-c",
        playerName: "Team Center",
        positions: ["basketball_center"],
        l10: 24,
      });
      const injuries: Record<string, InjuryReportEntry> = {
        "star guard": {
          playerName: "Star Guard",
          normalizedName: "star guard",
          teamName: "Boston Celtics",
          status: "OUT",
          rawStatus: "Out",
          comment: "Ankle",
        },
      };

      const impacts = evaluateInjuryBeneficiaries(
        [injuredStar, backupGuard, center],
        injuries,
        { gamesPerTeam: { "boston-celtics": 2 } },
      );

      expect(impacts).toHaveLength(1);
      expect(impacts[0].beneficiaries[0].card.playerName).toBe("Backup Guard");
      expect(impacts[0].beneficiaries[0].positionMatch).toBe("EXACT");
      expect(impacts[0].beneficiaries[0].estimatedBoostPts).toBeGreaterThan(
        impacts[0].beneficiaries[1].estimatedBoostPts,
      );
    });
  });

  describe("Vault Unseal & Reseal Profit Detector", () => {
    const now = Date.parse("2026-11-22T12:00:00Z");
    const seenAt = now - 5 * 86_400_000;
    const open = (slug: string, sealingPoints: number) => makeCard({ slug, sealed: false, sealingPoints });
    const sealed = (slug: string, sealingPoints: number, extra: Partial<GalleryCard> = {}) =>
      makeCard({ slug, sealed: true, sealingPoints, sealedAt: new Date(seenAt + 3_600_000).toISOString(), ...extra });

    it("shows a gain only for cards whose points were seen just before sealing", () => {
      const before = mergeSealedBaselineSnapshots({}, [open("ready", 5), open("cool", 5), open("flat", 5)], seenAt);
      const cards = [
        sealed("ready", 20, { unsealableAt: "2026-11-20T00:00:00Z" }),
        sealed("cool", 20, { unsealableAt: "2026-11-27T12:00:00Z" }),
        sealed("flat", 5),
        sealed("never-seen-open", 50),
      ];
      const opps = evaluateUnsealResealOpportunities(cards, mergeSealedBaselineSnapshots(before, cards, now), now);
      expect(opps.map((o) => [o.cardSlug, o.status, o.netSpGain, o.cooldownDaysLeft])).toEqual([
        ["ready", "PROFIT_READY", 15, 0],
        ["cool", "PROFIT_COOLDOWN", 15, 5],
      ]);
    });

    it("drops old-style, outdated and resealed readings, and keeps cards missing from the load", () => {
      const oldStyle = { a: { sp: 5, recordedAt: seenAt } };
      expect(mergeSealedBaselineSnapshots(oldStyle, [sealed("a", 20)], now)).toEqual({});
      const longBefore = mergeSealedBaselineSnapshots({}, [open("b", 5)], seenAt - 3 * 86_400_000);
      expect(mergeSealedBaselineSnapshots(longBefore, [sealed("b", 20)], now)).toEqual({});
      const known = mergeSealedBaselineSnapshots(mergeSealedBaselineSnapshots({}, [open("c", 5)], seenAt), [sealed("c", 5)], now);
      expect(known.c.state).toBe("sealed");
      expect(mergeSealedBaselineSnapshots(known, [], now)).toEqual(known);
      const again = sealed("c", 20, { sealedAt: new Date(now).toISOString() });
      expect(mergeSealedBaselineSnapshots(known, [again], now)).toEqual({});
    });
  });
});
