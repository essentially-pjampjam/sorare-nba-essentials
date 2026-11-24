import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GalleryCard, ProProgressRecord } from "../../shared/types";
import { WrappedModal } from "./WrappedModal";

function makeCard(overrides: Partial<GalleryCard> = {}): GalleryCard {
  return {
    slug: "nikola-jokic-2026-limited-12",
    rarity: "limited",
    seasonYear: 2026,
    inSeasonEligible: true,
    grade: 4,
    powerMultiplier: 1.07,
    teamName: "Denver Nuggets",
    teamSlug: "denver-nuggets",
    playerSlug: "nikola-jokic",
    playerName: "Nikola Jokic",
    pictureUrl: "https://assets.sorare.com/jokic.png",
    positions: ["basketball_center"],
    l10: 54.2,
    l5: 57.1,
    sorareClassicProjected: 55,
    sorareDailyProjected: 55,
    starCost: 5,
    ...overrides,
  };
}

describe("WrappedModal", () => {
  it("renders nothing when closed", () => {
    const html = renderToStaticMarkup(
      <WrappedModal
        open={false}
        onClose={() => {}}
        username="pjampjam"
        progressHistory={[]}
        galleryCards={[]}
      />,
    );
    expect(html).toBe("");
  });

  it("renders native light-dismiss dialog, electric Wrapped poster, hit-rate meter, and bento stats", () => {
    const history: ProProgressRecord[] = [
      {
        lineupId: "lineup-1",
        fixtureSlug: "nba-21-23-nov-2026",
        leaderboardSlug: "nba_limited_in_season_contender",
        leaderboardName: "In-Season Contender",
        rank: 120,
        score: 188.4,
        totalEntries: 2000,
        paidPlaces: 600,
        cashPlaces: 200,
        updatedAt: 1795400000000,
      },
    ];
    const html = renderToStaticMarkup(
      <WrappedModal
        open
        onClose={() => {}}
        username="pjampjam"
        progressHistory={history}
        galleryCards={[makeCard()]}
        commonEssence={420}
      />,
    );
    expect(html).toContain('closedby="any"');
    expect(html).toContain('aria-labelledby="wrapped-modal-title"');
    expect(html).toContain('<h1 id="wrapped-modal-title"');
    expect(html).toContain("jam-wrapped-tab");
    expect(html).toContain("Sorare NBA Wrapped");
    expect(html).toContain("@pjampjam");
    expect(html).toContain("Reward Hit Rate");
    expect(html).toContain("100% (1/1)");
    expect(html).toContain("Share 16:9 PNG");
    expect(html).toContain("54.2");
    expect(html).toContain("Denver Nuggets");
    expect(html).toContain("2026 WRAPPED");
    expect(html).not.toContain("Vice City");
    expect(html).not.toContain("VICE CITY");
    expect(html).toContain("Sync History");
    expect(html).toContain("Play story auto-play");
    expect(html).toContain("First up: let&#x27;s see how often you stepped onto the hardwood");
  });

  it("renders 0% width hit-rate meter when there are no tracked lineups", () => {
    const html = renderToStaticMarkup(
      <WrappedModal
        open
        onClose={() => {}}
        username="pjampjam"
        progressHistory={[]}
        galleryCards={[makeCard()]}
      />,
    );
    expect(html).toContain("0% (0/0)");
    expect(html).toContain("width:0%");
  });
});
