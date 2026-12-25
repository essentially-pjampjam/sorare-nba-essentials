import { evaluateAlertEvents, groupNotifications, updatePriceBaseline } from "../calculators/alertTrackerMath";
import { selectOpenGameWeek } from "../calculators/countdownMath";
import { editableLineups } from "../calculators/editableLineups";
import { mergeApiAndDomLineups } from "../shared/domLineupMerge";
import type {
  AlertPreferences,
  AlertTrackerConfig,
  BargainListing,
  CurrentLineupEntry,
  GalleryCard,
  InjuryReportEntry,
  PriceBaselineRecord,
  So5FixtureSummary,
  TrackedAlertEvent,
  UserSettings,
} from "../shared/types";
import { clearAlarm, ensureAlarm } from "./alarms";
import { getSavedPageLineups, openPageLineupsAsEntries } from "./lineupScanner";
import { createSerialQueue } from "./serialQueue";

/** Alarm that runs the alert & price tracker (cutoff / daily reset reminders, surges, injuries). */
export const ALERT_TRACKER_ALARM_NAME = "jamassist-alert-tracker";
/** Used instead of the tracker alarm when only the GW cutoff reminder is on. */
export const CUTOFF_REMINDER_ALARM_NAME = "jamassist-cutoff-reminder";
const ALERT_TRACKER_PERIOD_MINUTES = 15;
const STATE_KEY = "jamassist_alert_tracker_state_v1";
const SNAPSHOT_KEY = "jamassist_alert_tracker_snapshot_v1";
const WATCHLIST_MATCHES_KEY = "jamassist_watchlist_matches_v1";
/** Older watchlist matches may be sold by now (the check runs every 10 minutes). */
const WATCHLIST_MATCH_MAX_AGE_MS = 30 * 60_000;
const STATE_MAX_AGE_MS = 7 * 86_400_000;
const FEED_LIMIT = 50;

export const DEFAULT_ALERT_PREFERENCES: AlertPreferences = {
  priceSurgeEnabled: true,
  priceSurgePctThreshold: 25,
  injuryRiskEnabled: true,
  injuryLineupsOnly: false,
  bargainAlertEnabled: true,
  cutoffAlertEnabled: true,
  dailyResetAlertEnabled: true,
  browserNotificationsEnabled: true,
  cooldownMinutes: 60,
};

interface TrackerState {
  baselines: Record<string, PriceBaselineRecord>;
  lastAlertAtByKey: Record<string, number>;
  previousInjuriesByName: Record<string, InjuryReportEntry>;
  feed: TrackedAlertEvent[];
  /** notificationId -> URL opened on click. */
  clickTargets: Record<string, string>;
}

interface TrackerSnapshot {
  cards: GalleryCard[];
  currentLineups: CurrentLineupEntry[];
  fixtures: So5FixtureSummary[];
  currency: "EUR" | "USD";
  /** ESPN injuries from the same gallery load. */
  injuriesByName?: Record<string, InjuryReportEntry>;
  /** Team slug -> games count in the active Game Week slate. */
  gamesPerTeam?: Record<string, number>;
  /** When these cards and prices were loaded. */
  savedAtMs?: number;
}

/** The tracker state is read, changed and written back: one run at a time. */
const enqueueTracker = createSerialQueue();

function emptyState(): TrackerState {
  return { baselines: {}, lastAlertAtByKey: {}, previousInjuriesByName: {}, feed: [], clickTargets: {} };
}

async function readState(): Promise<TrackerState> {
  const raw = await chrome.storage.local.get(STATE_KEY);
  const s = raw[STATE_KEY] as Partial<TrackerState> | undefined;
  return { ...emptyState(), ...(s ?? {}) };
}

async function writeState(state: TrackerState): Promise<void> {
  await chrome.storage.local.set({ [STATE_KEY]: state });
}

/** Called after every gallery load so the alarm never needs its own Sorare API calls. */
export async function saveAlertSnapshot(snapshot: TrackerSnapshot): Promise<void> {
  await chrome.storage.local.set({ [SNAPSHOT_KEY]: { ...snapshot, savedAtMs: Date.now() } });
}

/** Instant Buy listings the last watchlist check found, for the next tracker run. */
export async function saveWatchlistMatches(listings: BargainListing[]): Promise<void> {
  await chrome.storage.local.set({ [WATCHLIST_MATCHES_KEY]: { listings, savedAtMs: Date.now() } });
}

async function readWatchlistMatches(nowMs: number): Promise<BargainListing[]> {
  const raw = await chrome.storage.local.get(WATCHLIST_MATCHES_KEY);
  const saved = raw[WATCHLIST_MATCHES_KEY] as { listings: BargainListing[]; savedAtMs: number } | undefined;
  return saved && nowMs - saved.savedAtMs <= WATCHLIST_MATCH_MAX_AGE_MS ? saved.listings : [];
}

/** True when injury news can change an alert, so the alarm should ask ESPN for the current list. */
export async function wantsFreshInjuries(settings: UserSettings): Promise<boolean> {
  const { alertsEnabled, alertPreferences: prefs } = buildTrackerConfig(settings);
  if (!alertsEnabled || (!prefs.injuryRiskEnabled && !prefs.cutoffAlertEnabled)) return false;
  const snapshot = await readSnapshot(settings.username, settings.currency);
  if (!snapshot) return false;
  if (snapshot.currentLineups.length > 0) return true;
  return prefs.injuryRiskEnabled && !prefs.injuryLineupsOnly && snapshot.cards.length > 0;
}

/** Keeps the newest injury list, so a later run without ESPN does not fall back to older news. */
async function saveSnapshotInjuries(injuriesByName: Record<string, InjuryReportEntry>): Promise<void> {
  const raw = await chrome.storage.local.get(SNAPSHOT_KEY);
  const snapshot = raw[SNAPSHOT_KEY] as TrackerSnapshot | undefined;
  if (snapshot) await chrome.storage.local.set({ [SNAPSHOT_KEY]: { ...snapshot, injuriesByName } });
}

interface CachedGalleryLike {
  cards?: GalleryCard[];
  currentLineups?: CurrentLineupEntry[];
  fixtures?: So5FixtureSummary[];
  injuriesByName?: Record<string, InjuryReportEntry>;
  gamesPerTeam?: Record<string, number>;
}

/** Last snapshot, else the last cached gallery for the user (expired TTL is fine here), merged with live page-synced lineups. */
async function readSnapshot(username: string, currency: "EUR" | "USD"): Promise<TrackerSnapshot | null> {
  const galleryKeys = username
    ? [
        `jamassist_cache:gallery_v9:${username}`,
        `gallery_v9:${username}`,
        `jamassist_cache:gallery_v8:${username}`,
        `gallery_v8:${username}`,
        `jamassist_cache:gallery_v7:${username}`,
        `gallery_v7:${username}`,
      ]
    : [];
  const [raw, pageSnap] = await Promise.all([
    chrome.storage.local.get([SNAPSHOT_KEY, ...galleryKeys]),
    getSavedPageLineups(username || undefined),
  ]);
  const pageEntries = openPageLineupsAsEntries(pageSnap);
  const pageFixtures: So5FixtureSummary[] = [];
  if (pageSnap) {
    const seenFixtures = new Set<string>();
    for (const l of pageSnap.lineups) {
      if (l.fixtureState === "opened" && l.cutOffDate) {
        const fSlug = l.fixtureSlug || "page-open-gw";
        if (seenFixtures.has(fSlug)) continue;
        seenFixtures.add(fSlug);
        pageFixtures.push({
          slug: fSlug,
          displayName: l.fixtureName || "Open Game Week",
          aasmState: "opened",
          cutOffDate: l.cutOffDate,
          endDate: l.endDate ?? l.cutOffDate,
        });
      }
    }
  }

  let base: TrackerSnapshot | null = (raw[SNAPSHOT_KEY] as TrackerSnapshot | undefined) ?? null;
  if (!base) {
    for (const key of galleryKeys) {
      const envelope = raw[key] as { value?: CachedGalleryLike } | undefined;
      const g = envelope?.value;
      if (g?.cards) {
        base = {
          cards: g.cards,
          currentLineups: g.currentLineups ?? [],
          fixtures: g.fixtures ?? [],
          currency,
          injuriesByName: g.injuriesByName,
          gamesPerTeam: g.gamesPerTeam,
        };
        break;
      }
    }
  }

  if (base) {
    // A saved Game Week that has locked since gives way to the open one seen on sorare.com.
    const nowMs = Date.now();
    const useSaved =
      pageFixtures.length === 0 || (base.fixtures.length > 0 && selectOpenGameWeek(base.fixtures, nowMs) !== null);
    const fixtures = useSaved ? base.fixtures : pageFixtures;
    const merged =
      pageEntries.length > 0
        ? mergeApiAndDomLineups(base.currentLineups, pageEntries, "live")
        : base.currentLineups;
    // Alerts suggest swaps, so lineups of a running Game Week (locked) are left out.
    return { ...base, currentLineups: editableLineups(merged, pageSnap, fixtures, nowMs), fixtures };
  }

  if (pageEntries.length > 0 || pageFixtures.length > 0) {
    return {
      cards: [],
      currentLineups: pageEntries,
      fixtures: pageFixtures,
      currency,
    };
  }

  return null;
}

/** Effective config: the cutoff reminder works even with the full tracker switched off. */
export function buildTrackerConfig(settings: UserSettings): AlertTrackerConfig {
  const prefs = { ...DEFAULT_ALERT_PREFERENCES, ...(settings.alertPreferences ?? {}) };
  const alertsOn = settings.alertsEnabled === true;
  // The reminder has its own switch, so an old stored `cutoffAlertEnabled` must not overrule it.
  const reminderOn = settings.cutoffReminderEnabled === true;
  if (!alertsOn && !reminderOn) {
    return { alertsEnabled: false, alertPreferences: prefs };
  }
  return {
    alertsEnabled: true,
    cutoffReminderEnabled: reminderOn,
    cutoffReminderMinutesBefore: settings.cutoffReminderMinutesBefore ?? 60,
    alertPreferences: alertsOn
      ? { ...prefs, cutoffAlertEnabled: reminderOn }
      : {
          ...prefs,
          priceSurgeEnabled: false,
          injuryRiskEnabled: false,
          bargainAlertEnabled: false,
          dailyResetAlertEnabled: false,
          cutoffAlertEnabled: true,
        },
  };
}

/** Creates or clears the tracker alarm to match the settings. */
export async function syncAlertTrackerAlarm(settings: UserSettings): Promise<void> {
  // One periodic alarm: the full tracker when Alerts are on, else a cutoff-reminder-only alarm.
  const active = !buildTrackerConfig(settings).alertsEnabled
    ? null
    : settings.alertsEnabled === true
      ? ALERT_TRACKER_ALARM_NAME
      : CUTOFF_REMINDER_ALARM_NAME;
  await Promise.all(
    [ALERT_TRACKER_ALARM_NAME, CUTOFF_REMINDER_ALARM_NAME].map((name) =>
      name === active ? ensureAlarm(name, ALERT_TRACKER_PERIOD_MINUTES) : clearAlarm(name),
    ),
  );
}

function notify(id: string, title: string, message: string): void {
  if (!chrome.notifications?.create) return;
  try {
    chrome.notifications.create(id, {
      type: "basic",
      iconUrl: "icons/icon128.png",
      title,
      message,
      priority: 1,
    });
  } catch {
    // notifications unavailable
  }
}

/**
 * One tracker pass: evaluates alerts from the last gallery snapshot plus fresh ESPN injuries,
 * dispatches browser notifications (when enabled) and appends to the in-panel feed.
 * `freshInjuries` null = ESPN was not asked or did not answer: the last known list is used.
 */
export function runAlertTracker(
  settings: UserSettings,
  freshInjuries: Record<string, InjuryReportEntry> | null = null,
  nowMs: number = Date.now(),
): Promise<TrackedAlertEvent[]> {
  return enqueueTracker(() => runTrackerPass(settings, freshInjuries, nowMs));
}

async function runTrackerPass(
  settings: UserSettings,
  freshInjuries: Record<string, InjuryReportEntry> | null,
  nowMs: number,
): Promise<TrackedAlertEvent[]> {
  const config = buildTrackerConfig(settings);
  if (!config.alertsEnabled) return [];
  const [state, snapshot, bargainListings] = await Promise.all([
    readState(),
    readSnapshot(settings.username, settings.currency),
    readWatchlistMatches(nowMs),
  ]);
  if (freshInjuries) await saveSnapshotInjuries(freshInjuries);
  const cards = snapshot?.cards ?? [];
  const currentInjuriesByName = freshInjuries ?? snapshot?.injuriesByName ?? {};
  // The first run only learns who is already injured. All of that is old news.
  const isFirstRun = Object.keys(state.previousInjuriesByName).length === 0;

  // Prices are as old as the last panel load, so they are dated to it, not to this run.
  const pricedAtMs = snapshot?.savedAtMs ?? nowMs;
  for (const c of cards) {
    const next = updatePriceBaseline(state.baselines[c.slug], c, snapshot?.currency ?? "EUR", pricedAtMs);
    if (next) state.baselines[c.slug] = next;
  }

  const events = evaluateAlertEvents(
    {
      cards,
      currentLineups: snapshot?.currentLineups ?? [],
      previousInjuriesByName: isFirstRun ? currentInjuriesByName : state.previousInjuriesByName,
      currentInjuriesByName,
      gamesPerTeam: snapshot?.gamesPerTeam,
      bargainListings,
      watchlist: settings.watchlist ?? [],
      fixtures: snapshot?.fixtures ?? [],
      lastAlertAtByKey: state.lastAlertAtByKey,
    },
    state.baselines,
    config,
    nowMs,
  );

  for (const e of events) {
    state.lastAlertAtByKey[e.dedupeKey] = nowMs;
    if (e.kind === "price_surge" && e.cardSlug && typeof e.currentCents === "number") {
      // The next alert for this card needs a new rise from today's price.
      const b = state.baselines[e.cardSlug];
      if (b) {
        const date = b.dailyLows?.[b.dailyLows.length - 1]?.date ?? "";
        state.baselines[e.cardSlug] = {
          ...b,
          baselineFloorCents: e.currentCents,
          dailyLows: [{ date, cents: e.currentCents }],
          updatedAtMs: pricedAtMs,
        };
      }
    }
  }
  for (const n of groupNotifications(events.filter((e) => e.notifyBrowser))) {
    notify(n.id, n.title, n.message);
    if (n.targetUrl) state.clickTargets[n.id] = n.targetUrl;
  }
  const isRecent = (ms: number) => nowMs - ms < STATE_MAX_AGE_MS;
  state.baselines = Object.fromEntries(
    Object.entries(state.baselines).filter(([, b]) => isRecent(b.updatedAtMs)),
  );
  state.lastAlertAtByKey = Object.fromEntries(
    Object.entries(state.lastAlertAtByKey).filter(([, ms]) => isRecent(ms)),
  );
  if (Object.keys(currentInjuriesByName).length > 0) {
    state.previousInjuriesByName = currentInjuriesByName;
  }
  state.feed = [...events, ...state.feed].slice(0, FEED_LIMIT);
  await writeState(state);
  return events;
}

/** Sends one test notification when alerts and browser notifications are on. */
export async function sendTestAlertNotification(settings: UserSettings): Promise<boolean> {
  const config = buildTrackerConfig(settings);
  if (!config.alertsEnabled || !config.alertPreferences.browserNotificationsEnabled) {
    return false;
  }
  notify(
    `jamassist-test-${Date.now()}`,
    "Sorare NBA Essentials",
    "Test alert: browser notifications are working.",
  );
  return true;
}

export async function getAlertFeed(): Promise<TrackedAlertEvent[]> {
  return (await readState()).feed;
}

/** Returns (and forgets) the URL a clicked notification should open. */
export function takeNotificationTarget(id: string): Promise<string | null> {
  return enqueueTracker(async () => {
    const state = await readState();
    const url = state.clickTargets[id] ?? null;
    if (url) {
      delete state.clickTargets[id];
      await writeState(state);
    }
    return url;
  });
}
