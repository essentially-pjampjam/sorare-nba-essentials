import type {
  AdventCalendarStatus,
  PickerMissionsByMode,
  RawDailyMissionSnapshot,
  RawPickerTaskSnapshot,
  SetShopStatus,
} from "../shared/types";

export const DAILY_MANUAL_STORAGE_KEY = "jamassist_daily_manual_v1";

export interface DailyManualCompletionState {
  resetMs: number;
  completedIds: Record<string, boolean>;
}

export interface DailyChecklistItem {
  id: string;
  mode: "set" | "pro";
  modeBadge: string;
  title: string;
  sub: string;
  done: boolean;
  autoDone: boolean;
  manualDone: boolean;
  known: boolean;
  url: string;
  tab: "lineups";
  subTab: "daily" | "solo_squad" | "packs" | "overview";
  panelBtnLabel: string;
  panelBtnTitle: string;
}

/** Last 07:00 UTC daily reset timestamp at or before `nowMs`. */
export function lastDailyResetMs(nowMs = Date.now()): number {
  const d = new Date(nowMs);
  d.setUTCHours(7, 0, 0, 0);
  if (d.getTime() > nowMs) {
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return d.getTime();
}

const COMPLETED_TASK_STATES = new Set<string>([
  "COMPLETED",
  "CLAIMED",
  "FULFILLED",
  "DONE",
  "SUBMITTED",
  "LOCKED",
  "PLAYED",
  "AWAITING_RESULTS",
  "PENDING_RESULT",
  "PENDING_RESULTS",
  "SCORING",
  "LIVE",
  "IN_PLAY",
  "FINISHED",
  "SETTLED",
  "CLAIMABLE",
  "REWARD_AVAILABLE",
  "WON",
  "LOST",
]);

/** True when Sorare's task `aasmState` indicates picks/submission/completion for today. */
export function isTaskCompletedState(rawState: string): boolean {
  const normalized = rawState.trim().toUpperCase();
  if (!normalized) return false;
  return COMPLETED_TASK_STATES.has(normalized);
}

/** True when a Daily Picker task has been submitted or all eligible owned cards have been placed. */
export function isPickerTaskDone(
  task: RawPickerTaskSnapshot,
  eligibleOwnedCountOverride?: number | null,
): boolean {
  if (task.submitted === true) return true;
  if (isTaskCompletedState(task.state)) return true;
  const requiredPicks = Math.max(1, Number(task.picks) || 1);
  const pickedCount = typeof task.pickedCount === "number" && Number.isFinite(task.pickedCount) ? task.pickedCount : 0;
  if (pickedCount >= requiredPicks) {
    return true;
  }
  const eligible =
    typeof eligibleOwnedCountOverride === "number" && Number.isFinite(eligibleOwnedCountOverride)
      ? eligibleOwnedCountOverride
      : typeof task.eligibleOwnedCount === "number" && Number.isFinite(task.eligibleOwnedCount)
        ? task.eligibleOwnedCount
        : null;
  if (eligible !== null && (eligible <= 0 || (pickedCount > 0 && pickedCount >= eligible))) {
    return true;
  }
  return false;
}

/** True when a non-picker Daily Mission is completed or claimed for today. */
export function isDailyMissionDone(mission: RawDailyMissionSnapshot): boolean {
  if (mission.completed === true) return true;
  if (isTaskCompletedState(mission.state)) return true;
  if (
    typeof mission.progress === "number" &&
    typeof mission.target === "number" &&
    Number.isFinite(mission.progress) &&
    Number.isFinite(mission.target) &&
    mission.target > 0 &&
    mission.progress >= mission.target
  ) {
    return true;
  }
  return false;
}

const UNSUPPORTED_BOOST_MISSION_RE =
  /\b(?:daily[\s_-]*boost|card[\s_-]*boost|xp[\s_-]*boost|boost[\s_-]*(?:a[\s_-]*)?card|use[\s_-]*boost)\b/i;

/** Sorare NBA has no Daily Boost quest for Limited or Set; suppress any stray boost task nodes. */
export function isUnsupportedDailyBoostMission(
  m: Pick<RawDailyMissionSnapshot, "slug" | "title" | "description">,
): boolean {
  return UNSUPPORTED_BOOST_MISSION_RE.test(`${m.slug} ${m.title} ${m.description}`);
}

/** Extracts today's manual completion overrides, automatically dropping stale pre-reset entries. */
export function resolveManualCompletions(
  raw: unknown,
  resetMs: number,
): Record<string, boolean> {
  if (!raw || typeof raw !== "object") return {};
  const rec = raw as { resetMs?: unknown; completedIds?: unknown };
  if (typeof rec.resetMs !== "number" || rec.resetMs < resetMs) return {};
  if (!rec.completedIds || typeof rec.completedIds !== "object") return {};
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(rec.completedIds as Record<string, unknown>)) {
    if (typeof v === "boolean") out[k] = v;
  }
  return out;
}

/** Returns updated manual completion state for today's reset period. */
export function toggleManualCompletion(
  current: DailyManualCompletionState | null,
  itemId: string,
  done: boolean,
  nowMs = Date.now(),
  fallbackPlaceholderId?: string,
): DailyManualCompletionState {
  const resetMs = lastDailyResetMs(nowMs);
  const existing = resolveManualCompletions(current, resetMs);
  const nextIds: Record<string, boolean> = { ...existing };
  if (done) {
    nextIds[itemId] = true;
  } else if (fallbackPlaceholderId && existing[fallbackPlaceholderId] === true) {
    // Explicitly override an inherited placeholder check-off for this specific real task.
    nextIds[itemId] = false;
  } else {
    delete nextIds[itemId];
  }
  return { resetMs, completedIds: nextIds };
}

function isDailyPackMission(m: RawDailyMissionSnapshot): boolean {
  const text = `${m.slug} ${m.title} ${m.description}`.toLowerCase();
  return /daily\s*(free\s*)?pack|common.*daily.*claim|free\s*pack/.test(text);
}

function isSetSoloMission(m: RawDailyMissionSnapshot): boolean {
  const text = `${m.slug} ${m.title} ${m.description}`.toLowerCase();
  return /daily\s*solo|solo\s*(lineup|team|entry|mode)|play\s*solo/.test(text);
}

function isDailyPickerMission(m: RawDailyMissionSnapshot): boolean {
  const text = `${m.slug} ${m.title} ${m.description}`.toLowerCase();
  return /daily\s*picker|play\s+the\s+daily\s+picker/.test(text);
}

function dedupePickerTasks(tasks: RawPickerTaskSnapshot[]): RawPickerTaskSnapshot[] {
  const byKey = new Map<string, RawPickerTaskSnapshot>();
  for (const t of tasks) {
    const normTitle = t.title.trim().toLowerCase().replace(/\s+/g, " ");
    const k = `${t.mode.trim().toLowerCase()}::${normTitle || t.slug.toLowerCase()}`;
    const existing = byKey.get(k);
    if (!existing) {
      byKey.set(k, t);
    } else {
      const pickedCount = Math.max(existing.pickedCount ?? 0, t.pickedCount ?? 0);
      const submitted = Boolean(existing.submitted || t.submitted);
      const base = (!existing.submitted && t.submitted) || (t.pickedCount ?? 0) > (existing.pickedCount ?? 0) ? t : existing;
      byKey.set(k, {
        ...base,
        ...(pickedCount > 0 ? { pickedCount } : {}),
        ...(submitted ? { submitted: true } : {}),
      });
    }
  }
  return Array.from(byKey.values());
}

function formatPickerSubtitle(
  task: RawPickerTaskSnapshot,
  done: boolean,
  defaultSub: string,
  eligibleOwnedOverride?: number | null,
): string {
  const required = Math.max(1, Number(task.picks) || 1);
  const eligible =
    typeof eligibleOwnedOverride === "number" && Number.isFinite(eligibleOwnedOverride)
      ? eligibleOwnedOverride
      : typeof task.eligibleOwnedCount === "number" && Number.isFinite(task.eligibleOwnedCount)
        ? task.eligibleOwnedCount
        : null;
  const picked = typeof task.pickedCount === "number" ? task.pickedCount : 0;
  if (done) {
    if (eligible === 0 && picked === 0) {
      return "Done (0 eligible cards today)";
    }
    if (eligible !== null && picked > 0 && picked < required && picked >= eligible) {
      return `Done (${picked}/${eligible} max owned placed)`;
    }
    return `Picked today (${required}/${required})`;
  }
  if (picked > 0 && picked < required) {
    return eligible !== null && eligible < required
      ? `${picked}/${eligible} eligible owned picked today`
      : `${picked}/${required} picked today`;
  }
  return defaultSub;
}

function formatMissionSubtitle(m: RawDailyMissionSnapshot, done: boolean): string {
  if (done) {
    if (typeof m.target === "number" && m.target > 0) {
      return `Completed today (${m.target}/${m.target})`;
    }
    return "Completed today";
  }
  if (typeof m.progress === "number" && typeof m.target === "number" && m.target > 0) {
    const desc = m.description.trim();
    return desc ? `${m.progress}/${m.target} • ${desc}` : `Progress ${m.progress}/${m.target}`;
  }
  return m.description.trim() || "Daily mission";
}

function applyManualOverride(
  item: Omit<DailyChecklistItem, "done" | "manualDone">,
  manualMap: Record<string, boolean>,
  fallbackPlaceholderId?: string,
): DailyChecklistItem {
  const direct = manualMap[item.id];
  const manualDone =
    direct === false
      ? false
      : direct === true || Boolean(fallbackPlaceholderId && manualMap[fallbackPlaceholderId] === true);
  const done = item.autoDone || manualDone;
  const sub = !item.autoDone && manualDone ? "Marked done (manual)" : item.sub;
  return {
    ...item,
    done,
    manualDone,
    sub,
  };
}

/**
 * Builds the unified today's dailies checklist (Set Free Daily Pack in Daily Solo,
 * Set Daily Solo Lineup, Set Daily Pickers & Missions, Pro Daily Pickers & Missions),
 * merging live Apollo sync with today's optional manual mobile check-offs.
 */
export function buildDailyChecklistItems(args: {
  shopStatus: SetShopStatus | null;
  pickerMissions: PickerMissionsByMode;
  manualState?: DailyManualCompletionState | null;
  adventStatus?: AdventCalendarStatus | null;
  eligibleOwnedByTaskKey?: Record<string, number>;
  nowMs?: number;
}): DailyChecklistItem[] {
  const nowMs = args.nowMs ?? Date.now();
  const resetMs = lastDailyResetMs(nowMs);
  const manualMap = resolveManualCompletions(args.manualState, resetMs);
  const items: DailyChecklistItem[] = [];
  const nowDate = new Date(nowMs);
  const inDecWindow =
    (nowDate.getUTCMonth() === 11 && nowDate.getUTCDate() >= 1 && nowDate.getUTCDate() <= 24) ||
    Boolean(args.adventStatus?.activeInDecember);
  const adventFresh = Boolean(args.adventStatus && args.adventStatus.scannedAt >= resetMs);

  if (inDecWindow) {
    const setAdvDone = adventFresh && args.adventStatus?.setClaimedToday === true;
    const setAdvKnown = adventFresh && typeof args.adventStatus?.setClaimedToday === "boolean";
    items.push(
      applyManualOverride(
        {
          id: "set_advent_calendar",
          mode: "set",
          modeBadge: "SET",
          title: "Set Advent Calendar",
          sub: setAdvDone
            ? args.adventStatus?.setCooldownLabel
              ? `Door opened today · Next in ${args.adventStatus.setCooldownLabel}`
              : "Door opened today"
            : args.adventStatus?.setDayLabel
              ? `${args.adventStatus.setDayLabel} • Open before midnight`
              : "Claim today's Set Packs / Essence / Gems door (future days locked by Sorare)",
          autoDone: setAdvDone,
          known: setAdvKnown,
          url: "https://sorare.com/nba/series/play",
          tab: "lineups",
          subTab: "daily",
          panelBtnLabel: "Advent",
          panelBtnTitle: "Open Set Daily Play & Advent reminder",
        },
        manualMap,
      ),
    );
  }

  const setSnap = args.pickerMissions.set;
  const setFresh = Boolean(setSnap && setSnap.scannedAt >= resetMs);
  const setDailyMissions = (setFresh && Array.isArray(setSnap?.dailyMissions) ? setSnap.dailyMissions : []).filter(
    (m) => !isUnsupportedDailyBoostMission(m),
  );

  // 1. Set Free Daily Pack (inside Play -> Daily Solo on Sorare, not Shop/Packs)
  const shopFresh = Boolean(args.shopStatus && args.shopStatus.scannedAt >= resetMs);
  const dailyPackMission = setDailyMissions.find(isDailyPackMission);
  const packClaimed =
    (shopFresh && args.shopStatus?.dailyPackClaimed === true) ||
    Boolean(dailyPackMission && isDailyMissionDone(dailyPackMission));
  const packKnown =
    (shopFresh && args.shopStatus?.dailyPackClaimed !== null) || Boolean(dailyPackMission);

  items.push(
    applyManualOverride(
      {
        id: "set_daily_pack",
        mode: "set",
        modeBadge: "SET",
        title: "Free Daily Pack",
        sub: packClaimed
          ? "Claimed today"
          : packKnown
            ? "Ready to claim in Daily Solo"
            : "Open Daily Solo to check",
        autoDone: packClaimed,
        known: packKnown,
        url: "https://sorare.com/nba/series/play",
        tab: "lineups",
        subTab: "solo_squad",
        panelBtnLabel: "Solo",
        panelBtnTitle: "Open Set Daily Solo in the Side Panel",
      },
      manualMap,
    ),
  );

  // 2. Set Daily Solo Lineup
  const soloMission = setDailyMissions.find(isSetSoloMission);
  const soloSubmitted =
    (setFresh && setSnap?.setSoloSubmitted === true) ||
    Boolean(soloMission && isDailyMissionDone(soloMission));
  const soloKnown =
    (setFresh && typeof setSnap?.setSoloSubmitted === "boolean") || Boolean(soloMission);

  items.push(
    applyManualOverride(
      {
        id: "set_daily_solo",
        mode: "set",
        modeBadge: "SET",
        title: "Set Daily Solo Lineup",
        sub: soloSubmitted
          ? "Lineup set today"
          : soloKnown
            ? "Set your 5-card Daily Solo lineup"
            : "Open Daily Solo to sync or check off",
        autoDone: soloSubmitted,
        known: soloKnown,
        url: "https://sorare.com/nba/series/play",
        tab: "lineups",
        subTab: "solo_squad",
        panelBtnLabel: "Solo",
        panelBtnTitle: "Open Set Daily Solo builder in the Side Panel",
      },
      manualMap,
    ),
  );

  // 3. Set Daily Pickers (deduplicated + backed up by non-picker Daily Picker mission if present)
  const setPickers = dedupePickerTasks(setFresh && Array.isArray(setSnap?.tasks) ? setSnap.tasks : []).filter(
    (t) => !isUnsupportedDailyBoostMission({ slug: t.slug, title: t.title, description: "" }),
  );
  const setPickerBackupMission = setDailyMissions.find(isDailyPickerMission);
  const setPickerBackupDone = Boolean(setPickerBackupMission && isDailyMissionDone(setPickerBackupMission));
  if (setPickers.length > 0) {
    for (const t of setPickers) {
      const eligOverride = args.eligibleOwnedByTaskKey?.[t.slug] ?? args.eligibleOwnedByTaskKey?.[t.title];
      const done = isPickerTaskDone(t, eligOverride) || setPickerBackupDone;
      const id = `set_task_${t.slug || t.title}`;
      items.push(
        applyManualOverride(
          {
            id,
            mode: "set",
            modeBadge: "SET",
            title: t.title || "Set Daily Picker",
            sub: formatPickerSubtitle(
              t,
              done,
              `${t.picks || 1} pick • Beat L10 + 7 & 20+ pts`,
              eligOverride,
            ),
            autoDone: done,
            known: Boolean(
              t.state ||
                typeof t.pickedCount === "number" ||
                typeof t.submitted === "boolean" ||
                typeof eligOverride === "number" ||
                setPickerBackupMission,
            ),
            url: "https://sorare.com/nba/series/play?missions=play",
            tab: "lineups",
            subTab: "daily",
            panelBtnLabel: "Picks",
            panelBtnTitle: "Open Set Daily Play suggestions in the Side Panel",
          },
          manualMap,
          "set_daily_picker_default",
        ),
      );
    }
  } else {
    items.push(
      applyManualOverride(
        {
          id: "set_daily_picker_default",
          mode: "set",
          modeBadge: "SET",
          title: "Set Daily Picker",
          sub: setPickerBackupDone ? "Picked today (1/1)" : "1 Common pick • Beat L10 + 7 & 20+ pts",
          autoDone: setPickerBackupDone,
          known: Boolean(setPickerBackupMission),
          url: "https://sorare.com/nba/series/play?missions=play",
          tab: "lineups",
          subTab: "daily",
          panelBtnLabel: "Picks",
          panelBtnTitle: "Open Set Daily Play suggestions in the Side Panel",
        },
        manualMap,
      ),
    );
  }

  // 4. Other Set Daily Missions (non-picker, deduplicated against Daily Pack, Daily Solo & Daily Picker)
  for (const m of setDailyMissions) {
    if (isDailyPackMission(m) || isSetSoloMission(m) || isDailyPickerMission(m)) continue;
    const done = isDailyMissionDone(m);
    items.push(
      applyManualOverride(
        {
          id: `set_mission_${m.slug || m.title}`,
          mode: "set",
          modeBadge: "SET",
          title: m.title,
          sub: formatMissionSubtitle(m, done),
          autoDone: done,
          known: true,
          url: "https://sorare.com/nba/series/play?missions=play",
          tab: "lineups",
          subTab: "daily",
          panelBtnLabel: "Daily",
          panelBtnTitle: "Open Set Daily Play in the Side Panel",
        },
        manualMap,
      ),
    );
  }

  if (inDecWindow) {
    const proAdvDone = adventFresh && args.adventStatus?.proClaimedToday === true;
    const proAdvKnown = adventFresh && typeof args.adventStatus?.proClaimedToday === "boolean";
    items.push(
      applyManualOverride(
        {
          id: "pro_advent_calendar",
          mode: "pro",
          modeBadge: "PRO",
          title: "Pro Advent Calendar",
          sub: proAdvDone
            ? args.adventStatus?.proCooldownLabel
              ? `Door opened today · Next in ${args.adventStatus.proCooldownLabel}`
              : "Door opened today"
            : args.adventStatus?.proDayLabel
              ? `${args.adventStatus.proDayLabel} • Open before midnight`
              : "Claim today's Pro Essence / XP / Clue / Credit door (future days locked by Sorare)",
          autoDone: proAdvDone,
          known: proAdvKnown,
          url: "https://sorare.com/nba/play",
          tab: "lineups",
          subTab: "daily",
          panelBtnLabel: "Advent",
          panelBtnTitle: "Open Pro Daily Play & Advent reminder",
        },
        manualMap,
      ),
    );
  }

  // 5. Pro Daily Pickers (Limited+)
  const proSnap = args.pickerMissions.pro;
  const proFresh = Boolean(proSnap && proSnap.scannedAt >= resetMs);
  const proPickers = dedupePickerTasks(proFresh && Array.isArray(proSnap?.tasks) ? proSnap.tasks : []).filter(
    (t) => !isUnsupportedDailyBoostMission({ slug: t.slug, title: t.title, description: "" }),
  );
  if (proPickers.length > 0) {
    for (const t of proPickers) {
      const eligOverride = args.eligibleOwnedByTaskKey?.[t.slug] ?? args.eligibleOwnedByTaskKey?.[t.title];
      const done = isPickerTaskDone(t, eligOverride);
      items.push(
        applyManualOverride(
          {
            id: `pro_task_${t.slug || t.title}`,
            mode: "pro",
            modeBadge: "PRO",
            title: t.title || "Pro Daily Picker",
            sub: formatPickerSubtitle(t, done, `${t.picks || 3} picks • Limited`, eligOverride),
            autoDone: done,
            known: Boolean(
              t.state ||
                typeof t.pickedCount === "number" ||
                typeof t.submitted === "boolean" ||
                typeof eligOverride === "number",
            ),
            url: "https://sorare.com/nba/play/missions/play/limited",
            tab: "lineups",
            subTab: "daily",
            panelBtnLabel: "Picks",
            panelBtnTitle: "Open Pro Daily Play suggestions in the Side Panel",
          },
          manualMap,
          "pro_daily_picker_default",
        ),
      );
    }
  } else {
    items.push(
      applyManualOverride(
        {
          id: "pro_daily_picker_default",
          mode: "pro",
          modeBadge: "PRO",
          title: "Pro Daily Pickers",
          sub: "Daily Picker & stat missions • 3 picks",
          autoDone: false,
          known: false,
          url: "https://sorare.com/nba/play/missions/play/limited",
          tab: "lineups",
          subTab: "daily",
          panelBtnLabel: "Picks",
          panelBtnTitle: "Open Pro Daily Play suggestions in the Side Panel",
        },
        manualMap,
      ),
    );
  }

  // 6. Pro Daily Missions (non-picker)
  const proDailyMissions = (proFresh && Array.isArray(proSnap?.dailyMissions) ? proSnap.dailyMissions : []).filter(
    (m) => !isUnsupportedDailyBoostMission(m),
  );
  for (const m of proDailyMissions) {
    const done = isDailyMissionDone(m);
    items.push(
      applyManualOverride(
        {
          id: `pro_mission_${m.slug || m.title}`,
          mode: "pro",
          modeBadge: "PRO",
          title: m.title,
          sub: formatMissionSubtitle(m, done),
          autoDone: done,
          known: true,
          url: "https://sorare.com/nba/play/missions/play/limited",
          tab: "lineups",
          subTab: "daily",
          panelBtnLabel: "Pro",
          panelBtnTitle: "Open Pro Lineups & Daily Play in the Side Panel",
        },
        manualMap,
      ),
    );
  }

  return items;
}
