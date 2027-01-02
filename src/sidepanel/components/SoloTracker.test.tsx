import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { trackSoloTeam, type TrackedPlayer } from "../../calculators/soloTrackMath";
import { SoloTeamView, type SoloDesign } from "./SoloTracker";

const NOW = Date.parse("2027-01-02T12:00:00Z");
const p = (name: string, over: Partial<TrackedPlayer>): TrackedPlayer => ({ playerSlug: name, cardSlug: name, bonus: 1, name, expected: 45, score: 0, state: "pre", tipOffMs: NOW + 3_600_000, ...over });
const track = trackSoloTeam(
  [p("Tyrese Maxey", { bonus: 1.25, expected: 49, score: 65, plain: 52, state: "done" }), p("Santi Aldama", { expected: 43, score: 41, plain: 41, state: "done" }), p("Devin Booker", {}), p("LaMelo Ball", {}), p("Evan Mobley", {})],
  260,
  NOW,
);
const html = (design: SoloDesign) => renderToStaticMarkup(<SoloTeamView track={track} target={260} label="Team 1" cards={[]} design={design} />);

describe("Solo team designs", () => {
  it.each(["A", "B", "C"] as const)("design %s shows who is above and below the expectation", (design) => {
    expect(html(design)).toContain("+16");
    expect(html(design)).toContain("\u22122");
    // The same details for a screen reader and the keyboard as with the mouse.
    expect(html(design)).toContain('aria-label="Tyrese Maxey: 65 (52 +25% card bonus), expected 49.');
    expect(html(design)).toContain("Team 1: 106 / 260");
  });
});
