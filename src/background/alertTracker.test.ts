import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../shared/constants";
import type { BargainListing, CurrentLineupEntry, GalleryCard, InjuryReportEntry, UserSettings } from "../shared/types";
import {
  buildTrackerConfig,
  DEFAULT_ALERT_PREFERENCES,
  runAlertTracker,
  saveAlertSnapshot,
  saveWatchlistMatches,
  wantsFreshInjuries,
} from "./alertTracker";

const injury = (name: string, status: InjuryReportEntry["status"]): InjuryReportEntry => ({
  playerName: name,
  normalizedName: name.toLowerCase(),
  teamName: "BOS",
  status,
  rawStatus: status,
  comment: "",
});
const report = (names: string[], status: InjuryReportEntry["status"] = "OUT") =>
  Object.fromEntries(names.map((n) => [n.toLowerCase(), injury(n, status)]));
const card = (name: string, cents: number | null = null) =>
  ({
    slug: name.toLowerCase().replace(" ", "-"),
    playerSlug: name.toLowerCase(),
    playerName: name,
    rarity: "limited",
    lowestAskCents: cents,
    lowestAskCurrency: "EUR",
  }) as GalleryCard;

describe("alert tracker", () => {
  const store: Record<string, unknown> = {};
  const origChrome = (globalThis as { chrome?: unknown }).chrome;
  const create = vi.fn();
  const NAMES = ["Ann One", "Bob Two", "Cid Three", "Dan Four", "Eve Five"];
  const settings: UserSettings = {
    ...DEFAULT_SETTINGS,
    alertsEnabled: true,
    cutoffReminderEnabled: false,
    alertPreferences: { ...DEFAULT_ALERT_PREFERENCES, dailyResetAlertEnabled: false },
  };
  const day = 86_400_000;
  const t0 = Date.parse("2026-12-20T12:00:00Z");

  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k];
    create.mockClear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(t0);
    (globalThis as { chrome?: unknown }).chrome = {
      storage: {
        local: {
          get: async (keys: string | string[]) =>
            Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map((k) => [k, store[k]])),
          set: async (patch: Record<string, unknown>) => void Object.assign(store, structuredClone(patch)),
        },
      },
      notifications: { create },
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    (globalThis as { chrome?: unknown }).chrome = origChrome;
  });

  const load = (cards: GalleryCard[]) =>
    saveAlertSnapshot({ cards, currentLineups: [], fixtures: [], currency: "EUR" });

  it("does not ask to swap a player who is back during the Game Week of the lineup", async () => {
    const week = { slug: "nba-gw", displayName: "GW", aasmState: "opened", cutOffDate: "2026-12-21T22:00:00Z", endDate: "2026-12-25T05:00:00Z" };
    const lineup = { id: "l1", leaderboardSlug: "nba-gw-nba_limited_contender", cardSlugs: ["ann-one", "bob-two"], playerNames: ["Ann One", "Bob Two"] } as unknown as CurrentLineupEntry;
    const cards = [card("Ann One"), card("Bob Two"), card("Cid Three")].map((c) => ({ ...c, sorareClassicProjected: c.playerName === "Bob Two" ? 0 : 30 }));
    await saveAlertSnapshot({ cards, currentLineups: [lineup], fixtures: [week], currency: "EUR" });
    await runAlertTracker(settings, report(["Cid Three"]));
    const out = Object.fromEntries(
      Object.entries(report(["Ann One", "Bob Two", "Cid Three"])).map(([k, e]) => [k, { ...e, returnDate: "2026-12-22" }]),
    );
    const text = Object.fromEntries((await runAlertTracker(settings, out)).map((e) => [e.playerName, e.message]));
    expect(text["Ann One"]).toContain("a return is expected during that Game Week");
    expect(text["Bob Two"]).toContain("consider a swap");
  });

  it("sends nothing for players who were already injured when alerts start", async () => {
    await load(NAMES.map((n) => card(n)));
    expect(await runAlertTracker(settings, report(NAMES.slice(0, 4)))).toEqual([]);
    const next = await runAlertTracker(settings, report(NAMES));
    expect(next.map((e) => e.playerName)).toEqual(["Eve Five"]);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("puts more than 3 injuries of one check in one notification", async () => {
    await load(NAMES.map((n) => card(n)));
    await runAlertTracker(settings, report(["Someone Else"]));
    const events = await runAlertTracker(settings, report(NAMES));
    expect(events).toHaveLength(5);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][1].title).toBe("Injury news for 5 of your players");
    expect(create.mock.calls[0][1].message).toContain("Ann One (out)");
  });

  it("uses the last list when ESPN gave no answer, so nobody turns healthy and injured again", async () => {
    await load(NAMES.map((n) => card(n)));
    await runAlertTracker(settings, report(["Ann One"]));
    expect(await runAlertTracker(settings, null)).toEqual([]);
    expect(await runAlertTracker(settings, report(["Ann One"]))).toEqual([]);
  });

  it("asks ESPN only when an alert could use it", async () => {
    expect(await wantsFreshInjuries(settings)).toBe(false);
    await load([card("Ann One")]);
    expect(await wantsFreshInjuries(settings)).toBe(true);
    expect(await wantsFreshInjuries({ ...settings, alertsEnabled: false })).toBe(false);
    // Reminder or lineup-only alerts without an open lineup have nothing to check.
    expect(await wantsFreshInjuries({ ...settings, alertsEnabled: false, cutoffReminderEnabled: true })).toBe(false);
  });

  it("compares prices with the lowest of the last 7 days and names the period", async () => {
    await load([card("Ann One", 1000)]);
    await runAlertTracker(settings);
    vi.setSystemTime(t0 + 3 * day);
    await load([card("Ann One", 800)]);
    await runAlertTracker(settings);
    vi.setSystemTime(t0 + 6 * day);
    await load([card("Ann One", 1100)]);
    const [event] = await runAlertTracker(settings);
    expect(event.title).toBe("Ann One +38% in 7 days");
    expect(event.baselineCents).toBe(800);
    // Reported once: the next alert needs a new rise.
    vi.setSystemTime(t0 + 6 * day + 7_200_000);
    expect(await runAlertTracker(settings)).toEqual([]);
  });

  it("forgets a price that is older than 7 days, and ignores a change of currency or of a few cents", async () => {
    await load([card("Ann One", 1000), card("Bob Two", 100), card("Cid Three", 1000)]);
    await runAlertTracker(settings);
    vi.setSystemTime(t0 + day);
    await load([
      card("Ann One", 1000),
      card("Bob Two", 140),
      { ...card("Cid Three", 1300), lowestAskCurrency: "USD" },
    ]);
    expect(await runAlertTracker(settings)).toEqual([]);
    vi.setSystemTime(t0 + 20 * day);
    await load([card("Ann One", 2000)]);
    expect(await runAlertTracker(settings)).toEqual([]);
  });

  it("reports an Instant Buy that matches the watchlist once a day, and no old match", async () => {
    const withRule: UserSettings = {
      ...settings,
      watchlist: [
        { id: "r", kind: "player", label: "Ann", playerSlug: "ann one", rarity: "limited", maxPriceCents: 500 } as NonNullable<UserSettings["watchlist"]>[number],
      ],
    };
    const listing = {
      cardSlug: "ann-9",
      playerSlug: "ann one",
      playerName: "Ann One",
      rarity: "limited",
      priceCents: 400,
      currency: "EUR",
      saleType: "instant_buy",
      marketUrl: "https://sorare.com/nba/cards/ann-9",
    } as BargainListing;
    await saveWatchlistMatches([listing]);
    expect((await runAlertTracker(withRule)).map((e) => e.kind)).toEqual(["bargain_match"]);
    vi.setSystemTime(t0 + 2 * 3_600_000);
    await saveWatchlistMatches([listing]);
    expect(await runAlertTracker(withRule)).toEqual([]);
    vi.setSystemTime(t0 + 2 * day);
    expect(await runAlertTracker(withRule)).toEqual([]);
  });

  it("follows the reminder switch, also when the old stored preference says otherwise", () => {
    const off = buildTrackerConfig({ ...settings, cutoffReminderEnabled: false });
    expect(off.cutoffReminderEnabled).toBe(false);
    expect(off.alertPreferences.cutoffAlertEnabled).toBe(false);
    const on = buildTrackerConfig({
      ...settings,
      cutoffReminderEnabled: true,
      alertPreferences: { ...DEFAULT_ALERT_PREFERENCES, cutoffAlertEnabled: false },
    });
    expect(on.alertPreferences.cutoffAlertEnabled).toBe(true);
  });
});
