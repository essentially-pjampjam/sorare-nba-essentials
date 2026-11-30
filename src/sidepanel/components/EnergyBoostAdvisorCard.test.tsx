import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EnergyBoostLineupContext } from "../../calculators/energyBoostMath";
import type { GalleryCard } from "../../shared/types";
import { EnergyBoostAdvisorCard } from "./EnergyBoostAdvisorCard";

function makeTestCard(overrides: Partial<GalleryCard> = {}): GalleryCard {
  return {
    slug: "shai-2026-limited-1",
    rarity: "limited",
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 0,
    powerMultiplier: 1.05,
    teamName: "Oklahoma City Thunder",
    teamSlug: "oklahoma-city-thunder",
    playerSlug: "shai-gilgeous-alexander",
    playerName: "Shai Gilgeous-Alexander",
    positions: ["basketball_guard"],
    l10: 50,
    l5: 52,
    sorareClassicProjected: 51,
    sorareDailyProjected: 51,
    starCost: 5,
    ...overrides,
  };
}

describe("EnergyBoostAdvisorCard", () => {
  it("renders empty guidance when no Pro lineups are loaded yet", () => {
    const html = renderToStaticMarkup(
      <EnergyBoostAdvisorCard
        openLineupContexts={[]}
        generatedLineupContexts={[]}
        savedEnergyBalance={null}
      />,
    );
    expect(html).toContain("XP Reserve &amp; Level-Up Boost Advisor");
    expect(html).toContain("Build a Pro lineup or sync your Open Lineups");
  });

  it("renders ranked starter boost opportunities and optimal Energy allocation plan", () => {
    const openCtx: EnergyBoostLineupContext = {
      lineupId: "open-1",
      lineupName: "In-Season Contender",
      sourceKind: "open",
      format: "contender_11",
      seasonScope: "in_season",
      totalScore: 104.2,
      stdDev: 16,
      slots: [
        {
          slotLabel: "G",
          card: makeTestCard({ grade: 0, powerMultiplier: 1.05 }),
          slotScore: 48,
          gamesInSlate: 2,
          injuryStatus: "ACTIVE",
        },
        {
          slotLabel: "F",
          card: makeTestCard({
            slug: "chet-2026-limited-2",
            playerSlug: "chet-holmgren",
            playerName: "Chet Holmgren",
            grade: 2,
            powerMultiplier: 1.06,
          }),
          slotScore: 36,
          gamesInSlate: 2,
          injuryStatus: "ACTIVE",
        },
      ],
    };

    const html = renderToStaticMarkup(
      <EnergyBoostAdvisorCard
        openLineupContexts={[openCtx]}
        generatedLineupContexts={[]}
        savedEnergyBalance={300}
        detectedEnergyAmount={450}
      />,
    );

    expect(html).toContain("Shai Gilgeous-Alexander");
    expect(html).toContain("Chet Holmgren");
    expect(html).toContain("Optimal 300 XP Allocation Plan");
    expect(html).toContain("Synced (450 XP)");
    expect(html).toContain("Boost Mode");
    expect(html).toContain("High Impact");
  });
});
