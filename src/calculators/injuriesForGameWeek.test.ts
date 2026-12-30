import { describe, expect, it } from "vitest";
import type { DailyPickerPool, GalleryCard, InjuryReportEntry } from "../shared/types";
import { rankDailyPickerCandidates, withGameProjections } from "./commonSetMath";
import { injuriesForGameWeek } from "./injuryImpactMath";

const NOW = Date.parse("2026-12-30T21:00:00Z");
const WEEK = { startMs: Date.parse("2027-01-01T22:00:00Z"), endMs: Date.parse("2027-01-04T05:22:46Z") };
const out = (playerName: string, returnDate: string, comment: string): InjuryReportEntry =>
  ({ playerName, normalizedName: playerName.toLowerCase(), teamName: "T", status: "OUT", rawStatus: "Out", comment, returnDate }) as InjuryReportEntry;
const report = {
  "joel embiid": out("Joel Embiid", "2027-01-01", "Embiid (ankle) is out for Wednesday's game against Phoenix."),
  "stephen curry": out("Stephen Curry", "2027-01-02", "Curry (knee) has been ruled out for Wednesday's game against Houston."),
  "dillon brooks": out("Dillon Brooks", "2027-01-02", "Brooks remains week-to-week."),
  "chet holmgren": out("Chet Holmgren", "2027-02-01", "Holmgren will miss at least a month."),
};
const players = [
  { playerName: "Joel Embiid", sorareClassicProjected: 36.4 },
  { playerName: "Stephen Curry", sorareClassicProjected: 42.1 },
  { playerName: "Dillon Brooks", sorareClassicProjected: 0 },
  { playerName: "Chet Holmgren", sorareClassicProjected: 20 },
];
const status = (week: typeof WEEK | null, now = NOW) =>
  Object.values(injuriesForGameWeek(report, week, players, now)).map((e) => e.status);

describe("injuries for the coming Game Week", () => {
  it("keeps a player who only misses tonight, and leaves out who misses the week", () => {
    expect(status(WEEK)).toEqual(["QUESTIONABLE", "QUESTIONABLE", "OUT", "OUT"]);
  });
  it("changes nothing once the week runs or when it is not known", () => {
    expect(status(WEEK, WEEK.startMs + 1)).toEqual(["OUT", "OUT", "OUT", "OUT"]);
    expect(status(null)).toEqual(["OUT", "OUT", "OUT", "OUT"]);
  });
});

describe("Daily Picker", () => {
  const card = (name: string, l10: number, starCost: number): GalleryCard =>
    ({
      slug: name, playerSlug: name, playerName: name, rarity: "common", teamSlug: "phi", positions: ["basketball_guard"], l10, l5: l10,
      sorareClassicProjected: l10, sorareDailyProjected: null, starCost, powerMultiplier: 1, seasonGamesPlayed: 20,
    }) as unknown as GalleryCard;
  const rank = (cards: GalleryCard[], injuries: Record<string, InjuryReportEntry> = {}) =>
    rankDailyPickerCandidates(cards, injuries, {}, 5, { allowedTeamSlugs: ["phi"] satisfies DailyPickerPool["window"]["teamSlugs"] });
  const projections = { guard: { points: 30, day: "2026-12-30" }, "joel embiid": { points: 33, day: "2026-12-30" } };

  it("uses the projection for tonight's game and raises it when a star out tonight is still projected", () => {
    const cards = [card("guard", 25, 2.5), card("joel embiid", 36, 4)];
    const tonight = withGameProjections(cards, projections, "2026-12-30");
    expect(rank(tonight).find((c) => c.card.slug === "guard")!.projectedScore).toBe(30);
    const withoutStar = rank(tonight, report);
    expect(withoutStar.map((c) => c.card.slug)).toEqual(["guard"]);
    expect(withoutStar[0].projectedScore).toBe(31.5);
    // Another day's projection is not used.
    expect(rank(withGameProjections(cards, projections, "2026-12-31")).find((c) => c.card.slug === "guard")!.projectedScore).not.toBe(30);
  });
});
