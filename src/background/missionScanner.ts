import type {
  LiveCollectQuestProgress,
  PickerMissionsByMode,
  PickerMissionsSnapshot,
  Rarity,
  RawDailyMissionSnapshot,
  RawPickerTaskSnapshot,
} from "../shared/types";
import { recordSoloProgressToLedger } from "./wrappedHistoryStore";

const PICKER_MISSIONS_KEY = "picker_missions_v1";
const CONTENT_FLAGS_KEY = "jamassist_content_flags_v1";
const COLLECT_QUEST_PROGRESS_KEY = "jamassist_collect_quest_progress_v1";

function lastDailyResetMs(nowMs = Date.now()): number {
  const d = new Date(nowMs);
  d.setUTCHours(7, 0, 0, 0);
  if (d.getTime() > nowMs) d.setUTCDate(d.getUTCDate() - 1);
  return d.getTime();
}

export interface PageMissionsReadResult {
  mode: "pro" | "set";
  tasks: RawPickerTaskSnapshot[];
  dailyMissions: RawDailyMissionSnapshot[];
  setSoloSubmitted: boolean | null;
  userSlug?: string;
  soloProgress?: {
    highestLevel: number;
    highestTarget: number;
    stagesWon: number;
  } | null;
  collectProgress?: LiveCollectQuestProgress | null;
}

/**
 * Runs in a sorare.com missions / Play page (MAIN world): reads live daily picker tasks
 * (`DecisivePlayerPickerTask`), non-picker daily missions, and Set Daily Solo status
 * from Sorare's Apollo cache. Private, logged-in data. Must be 100% self-contained.
 */
export function readPickerTasksFromPage(): PageMissionsReadResult | { error: string } {
  type Entity = Record<string, unknown>;
  const client = (window as unknown as { __APOLLO_CLIENT__?: { cache: { extract: () => Record<string, Entity> } } })
    .__APOLLO_CLIENT__;
  if (!client) return { error: "Sorare page data not ready yet." };
  const ex = client.cache.extract();
  const pageMode: "pro" | "set" = /\/series(\/|$)/.test(location.pathname) ? "set" : "pro";

  const deref = (r: unknown): Entity | null => {
    if (!r || typeof r !== "object") return null;
    const ref = (r as { __ref?: unknown }).__ref;
    if (typeof ref === "string") return ex[ref] ?? null;
    return r as Entity;
  };

  const COMPLETED_STATES = new Set<string>([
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

  const isCompletedState = (raw: unknown): boolean => {
    const s = String(raw ?? "").trim().toUpperCase();
    return s.length > 0 && COMPLETED_STATES.has(s);
  };

  const countCollection = (val: unknown): number => {
    if (Array.isArray(val)) return val.filter((x) => x !== null && x !== undefined).length;
    if (val && typeof val === "object") {
      const obj = val as Record<string, unknown>;
      if (Array.isArray(obj.nodes)) return obj.nodes.filter((x) => x !== null && x !== undefined).length;
      if (Array.isArray(obj.edges)) return obj.edges.filter((x) => x !== null && x !== undefined).length;
      if (typeof obj.totalCount === "number" && Number.isFinite(obj.totalCount)) return obj.totalCount;
    }
    return 0;
  };

  const PICKED_ARRAY_KEY_RE =
    /^(?:so5|task|picker|selected|picked|chosen|my|submitted|user|currentuser|lineup)?(?:appearances|picks|cards|anycards|selections|entries|players|answers|predictions|submissions|participations)(?:\(|$)/i;
  const SINGLE_PICK_KEY_RE =
    /^(?:selected|picked|chosen|my|user|submitted)(?:player|card|anycard|appearance|pick|choice|answer|prediction|entry|submission)(?:\(|$)/i;
  const EXCLUDED_ARRAY_KEY_RE =
    /^(?:pickable|available|eligible|recommended|reward|possible|candidate|all|other)/i;

  const inspectLineupPicks = (
    lineup: Entity | null,
  ): { count: number; submitted: boolean; explicitlySubmitted: boolean } => {
    if (!lineup) return { count: 0, submitted: false, explicitlySubmitted: false };
    if (lineup.cancelledAt || lineup.draft === true || lineup.deleted === true) {
      return { count: 0, submitted: false, explicitlySubmitted: false };
    }
    let count = 0;
    for (const [k, v] of Object.entries(lineup)) {
      if (EXCLUDED_ARRAY_KEY_RE.test(k)) continue;
      if (PICKED_ARRAY_KEY_RE.test(k)) {
        count = Math.max(count, countCollection(v));
      } else if (SINGLE_PICK_KEY_RE.test(k) && v && typeof v === "object") {
        count = Math.max(count, 1);
      }
    }
    const explicitlySubmitted =
      Boolean(lineup.submittedAt || lineup.confirmedAt || lineup.completedAt || lineup.locked === true) ||
      isCompletedState(lineup.aasmState);
    const submitted = explicitlySubmitted || count > 0;
    return { count, submitted, explicitlySubmitted };
  };

  // Pre-index reverse-linked task lineups in Apollo cache
  const lineupsByTaskRef = new Map<string, Entity[]>();
  const lineupsByTaskId = new Map<string, Entity[]>();
  for (const [k, entity] of Object.entries(ex)) {
    if (!entity || typeof entity !== "object") continue;
    const tn = String(entity.__typename ?? "");
    if (!/lineup/i.test(tn) && !/lineup/i.test(k)) continue;
    if (entity.cancelledAt || entity.draft === true) continue;
    for (const field of ["task", "pickerTask", "missionTask", "decisivePlayerPickerTask"]) {
      const refObj = entity[field] as { __ref?: string } | undefined;
      if (refObj && typeof refObj.__ref === "string") {
        const list = lineupsByTaskRef.get(refObj.__ref) ?? [];
        list.push(entity);
        lineupsByTaskRef.set(refObj.__ref, list);
      }
    }
    if (typeof entity.taskId === "string" && entity.taskId) {
      const list = lineupsByTaskId.get(entity.taskId) ?? [];
      list.push(entity);
      lineupsByTaskId.set(entity.taskId, list);
    }
  }

  const isProTask = (t: { title: string; description: string; slug: string; mode: string; picks: number }): boolean => {
    const mode = t.mode.trim().toLowerCase();
    if (/^(common|set|arcade|series)$/.test(mode)) return false;
    if (/^(limited|rare|super_rare|unique|pro|classic|in_season)$/.test(mode)) return true;
    const desc = t.description.trim();
    const slug = t.slug.toLowerCase();
    const title = t.title.toLowerCase();
    return (
      /^(classic|in-season):/i.test(desc) ||
      /\b(xp|limited|rare|super\s*rare|unique)\b/i.test(desc) ||
      /\b(classic|pro|limited|rare|playmaker|rebound|double|triple|sharpshooter|three|3pt|3pm|scorer|steal|block|stock|defender|lockdown|rim|glass|dimer|free.?throw)\b/.test(slug) ||
      /\b(playmaker|rebound|double[- ]double|triple[- ]double|sharpshooter|three[- ]pointer|scorer|defender|lockdown|rim\s*protector|pickpocket|thief|glass|dimer|stocks)\b/.test(title) ||
      t.picks > 1
    );
  };

  const normPickerTitle = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, " ");
  const seenPickersByTitle = new Map<string, { idx: number; endMs: number }>();
  const tasks: RawPickerTaskSnapshot[] = [];
  const taskNowMs = Date.now();

  for (const [key, t] of Object.entries(ex)) {
    if (!t || typeof t !== "object") continue;
    if (t.__typename !== "DecisivePlayerPickerTask" || t.expired === true) continue;
    const endRaw =
      typeof t.endDate === "string"
        ? t.endDate
        : typeof t.expiresAt === "string"
          ? t.expiresAt
          : typeof t.endsAt === "string"
            ? t.endsAt
            : null;
    const taskEndMs = endRaw ? Date.parse(endRaw) : NaN;
    if (Number.isFinite(taskEndMs) && taskEndMs < taskNowMs - 60_000) continue;

    const title = String(t.title ?? "");
    if (!title) continue;
    const description = String(t.description ?? "");
    const mode = String(t.mode ?? "");
    const slug = String(t.taskConfigSlug ?? t.slug ?? "");
    const picks = Number(t.maxAppearancesCount ?? t.target ?? 1) || 1;
    const state = String(t.aasmState ?? "");

    const proTask = isProTask({ title, description, slug, mode, picks });
    if (pageMode === "pro" ? !proTask : proTask) continue;

    let pickedCount = 0;
    for (const numKey of ["appearancesCount", "pickedCount", "picksCount", "selectedCardsCount", "entriesCount", "progress"]) {
      const n = t[numKey];
      if (typeof n === "number" && Number.isFinite(n) && n > pickedCount) {
        pickedCount = Math.floor(n);
      }
    }

    let lineupSubmitted = false;
    let lineupExplicitlySubmitted = false;
    for (const [k, v] of Object.entries(t)) {
      if (EXCLUDED_ARRAY_KEY_RE.test(k)) continue;
      if (PICKED_ARRAY_KEY_RE.test(k)) {
        pickedCount = Math.max(pickedCount, countCollection(v));
      } else if (SINGLE_PICK_KEY_RE.test(k) && v && typeof v === "object") {
        pickedCount = Math.max(pickedCount, 1);
      } else if (/lineup/i.test(k) && v && typeof v === "object") {
        if (Array.isArray(v)) {
          for (const item of v) {
            const res = inspectLineupPicks(deref(item));
            pickedCount = Math.max(pickedCount, res.count);
            if (res.submitted) lineupSubmitted = true;
            if (res.explicitlySubmitted) lineupExplicitlySubmitted = true;
          }
        } else {
          const res = inspectLineupPicks(deref(v));
          pickedCount = Math.max(pickedCount, res.count);
          if (res.submitted) lineupSubmitted = true;
          if (res.explicitlySubmitted) lineupExplicitlySubmitted = true;
        }
      }
    }

    const revLineups = [
      ...(lineupsByTaskRef.get(key) ?? []),
      ...(typeof t.id === "string" ? (lineupsByTaskId.get(t.id) ?? []) : []),
    ];
    for (const rl of revLineups) {
      const res = inspectLineupPicks(rl);
      pickedCount = Math.max(pickedCount, res.count);
      if (res.submitted) lineupSubmitted = true;
      if (res.explicitlySubmitted) lineupExplicitlySubmitted = true;
    }

    const boolDone =
      t.completed === true ||
      t.isCompleted === true ||
      t.submitted === true ||
      t.isSubmitted === true ||
      t.claimed === true ||
      t.isClaimed === true ||
      t.done === true ||
      t.locked === true ||
      Boolean(
        t.submittedAt ||
          t.completedAt ||
          t.claimedAt ||
          t.fulfilledAt ||
          t.answeredAt ||
          t.pickedAt ||
          t.selectedAt,
      );

    const target = typeof t.target === "number" && Number.isFinite(t.target) ? t.target : null;
    const progress = typeof t.progress === "number" && Number.isFinite(t.progress) ? t.progress : null;

    const submitted =
      boolDone ||
      isCompletedState(state) ||
      pickedCount >= picks ||
      lineupExplicitlySubmitted ||
      (lineupSubmitted && picks <= 1) ||
      (target !== null && target > 0 && progress !== null && progress >= target);

    const rawDecisive = Array.isArray(t.decisiveActions)
      ? t.decisiveActions.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : [];
    const statTarget =
      typeof t.target === "number" &&
      Number.isFinite(t.target) &&
      t.target > 0 &&
      (mode.toUpperCase() === "DECISIVE" || rawDecisive.length > 0 || t.maxAppearancesCount !== undefined)
        ? t.target
        : undefined;
    const overperformObj = deref(t.overperform);
    const overperformBy =
      overperformObj && typeof overperformObj.by === "number" && Number.isFinite(overperformObj.by)
        ? overperformObj.by
        : undefined;

    let eligibleOwnedCount: number | undefined;
    for (const field of [
      "pickableCards",
      "eligibleCards",
      "pickablePlayers",
      "eligiblePlayers",
      "selectableCards",
      "availableCards",
    ]) {
      const val = t[field];
      if (val !== undefined) {
        const cnt = countCollection(val);
        eligibleOwnedCount = eligibleOwnedCount === undefined ? cnt : Math.max(eligibleOwnedCount, cnt);
      }
    }

    const nextTask: RawPickerTaskSnapshot = {
      title,
      description,
      mode,
      slug,
      picks,
      state,
      ...(rawDecisive.length > 0 ? { decisiveActions: rawDecisive } : {}),
      ...(statTarget !== undefined ? { statTarget } : {}),
      ...(overperformBy !== undefined ? { overperformBy } : {}),
      ...(pickedCount > 0 ? { pickedCount } : {}),
      ...(eligibleOwnedCount !== undefined ? { eligibleOwnedCount } : {}),
      ...(submitted ? { submitted: true } : {}),
    };
    const titleKey = normPickerTitle(title);
    const existingMeta = seenPickersByTitle.get(titleKey);
    if (!existingMeta) {
      seenPickersByTitle.set(titleKey, {
        idx: tasks.length,
        endMs: Number.isFinite(taskEndMs) ? taskEndMs : 0,
      });
      tasks.push(nextTask);
    } else {
      const prevTask = tasks[existingMeta.idx];
      const mergedPicked = Math.max(prevTask.pickedCount ?? 0, pickedCount);
      const mergedSubmitted = Boolean(prevTask.submitted || submitted);
      const preferNew =
        (Number.isFinite(taskEndMs) && taskEndMs > existingMeta.endMs) ||
        (!prevTask.submitted && submitted) ||
        pickedCount > (prevTask.pickedCount ?? 0);
      const base = preferNew ? nextTask : prevTask;
      tasks[existingMeta.idx] = {
        ...base,
        ...(mergedPicked > 0 ? { pickedCount: mergedPicked } : {}),
        ...(mergedSubmitted ? { submitted: true } : {}),
      };
      if (preferNew && Number.isFinite(taskEndMs)) {
        existingMeta.endMs = taskEndMs;
      }
    }
  }

  // Extract non-picker daily missions (e.g. Set/Pro daily quests)
  const nowMs = Date.now();
  const seenMissions = new Set<string>();
  const dailyMissions: RawDailyMissionSnapshot[] = [];

  for (const [, t] of Object.entries(ex)) {
    if (!t || typeof t !== "object") continue;
    const tn = String(t.__typename ?? "");
    if (!/(?:Task|Mission|Quest|Objective)$/.test(tn) || tn === "DecisivePlayerPickerTask" || tn === "CommonDailyClaimTask") continue;
    if (t.expired === true) continue;
    const title = String(t.title ?? "").trim();
    if (!title) continue;
    const description = String(t.description ?? "").trim();
    const slug = String(t.taskConfigSlug ?? t.slug ?? "").trim();
    const combined = `${slug} ${title} ${description}`.toLowerCase();

    // Exclude weekly/shop bronze+ counters, non-existent Daily Boost prompts, and season-long collection tracks
    if (
      /bought.?packs|bronze\+|league.?collect|full.?collection|draft\s*26|non.?playoff|conference\s*final/i.test(combined) ||
      /\b(?:daily[\s_-]*boost|card[\s_-]*boost|xp[\s_-]*boost|boost[\s_-]*(?:a[\s_-]*)?card|use[\s_-]*boost)\b/i.test(combined)
    ) {
      continue;
    }

    const period = String(t.period ?? t.frequency ?? t.cadence ?? t.resetFrequency ?? "").toUpperCase();
    const endDateRaw = typeof t.endDate === "string" ? t.endDate : typeof t.expiresAt === "string" ? t.expiresAt : null;
    const endMs = endDateRaw ? Date.parse(endDateRaw) : NaN;
    const expiresSoon = Number.isFinite(endMs) && endMs > nowMs && endMs - nowMs <= 36 * 3600_000;
    const looksDaily =
      period.includes("DAILY") ||
      expiresSoon ||
      (/\b(daily|today|solo)\b/i.test(combined) && !/\b(weekly|season|monthly)\b/i.test(combined));
    if (!looksDaily) continue;

    // Filter by current page mode
    const looksPro = /\b(limited|rare|super\s*rare|unique|classic|in-season|pro|arena|xp)\b/i.test(combined);
    const looksSet = /\b(common|set|solo|squad|arcade|series|pack|scrap)\b/i.test(combined);
    if (pageMode === "pro" && looksSet && !looksPro) continue;
    if (pageMode === "set" && looksPro && !looksSet) continue;

    const dedupeKey = (slug || title).toLowerCase();
    if (seenMissions.has(dedupeKey)) continue;
    seenMissions.add(dedupeKey);

    const state = String(t.aasmState ?? "");
    const progress = typeof t.progress === "number" && Number.isFinite(t.progress) ? t.progress : null;
    const target = typeof t.target === "number" && Number.isFinite(t.target) ? t.target : null;
    const completed =
      t.completed === true ||
      t.claimed === true ||
      t.done === true ||
      Boolean(t.completedAt || t.claimedAt || t.fulfilledAt) ||
      isCompletedState(state) ||
      (progress !== null && target !== null && target > 0 && progress >= target);

    dailyMissions.push({
      title,
      description,
      slug,
      state,
      progress,
      target,
      completed,
    });
  }

  // Detect active Set Daily Solo / Hot Streak lineup and cleared CareerStep levels on Set pages
  let setSoloSubmitted: boolean | null = null;
  let soloProgress: { highestLevel: number; highestTarget: number; stagesWon: number } | null = null;
  const meEntity = Object.entries(ex).find(([k]) => k.startsWith("CurrentUser"))?.[1];
  const myUserSlug = typeof meEntity?.slug === "string" ? meEntity.slug : "";
  if (pageMode === "set" && /\/series(\/|$)/i.test(location.pathname)) {
    const mySlug = myUserSlug;
    // Read CareerStep nodes from Sorare's Set Solo ladder to capture highest cleared level & target
    const careerSteps: Array<{ target: number; state: string; rankIdx: number }> = [];
    for (const [key, entity] of Object.entries(ex)) {
      if (!entity || typeof entity !== "object") continue;
      const tn = String(entity.__typename ?? "");
      if (tn !== "CareerStep" && !key.startsWith("CareerStep:")) continue;
      const target = typeof entity.target === "number" && Number.isFinite(entity.target) ? entity.target : 0;
      const state = String(entity.state ?? entity.aasmState ?? "").toUpperCase();
      const stepNum =
        typeof entity.step === "number" && Number.isFinite(entity.step)
          ? entity.step
          : typeof entity.level === "number" && Number.isFinite(entity.level)
            ? entity.level
            : 0;
      if (target > 0) {
        careerSteps.push({ target, state, rankIdx: stepNum });
      }
    }
    if (careerSteps.length > 0) {
      careerSteps.sort((a, b) => a.target - b.target);
      let highestLevel = 0;
      let highestTarget = 0;
      let stagesWon = 0;
      careerSteps.forEach((step, i) => {
        const cleared = /^(?:CLAIMED|COMPLETED|WON|FINISHED|SETTLED|ACHIEVED)$/.test(step.state);
        if (cleared) {
          stagesWon += 1;
          highestLevel = Math.max(highestLevel, step.rankIdx > 0 ? step.rankIdx : i + 1);
          highestTarget = Math.max(highestTarget, step.target);
        }
      });
      if (stagesWon > 0) {
        soloProgress = { highestLevel, highestTarget, stagesWon };
      }
    }
    for (const [key, entity] of Object.entries(ex)) {
      if (!entity || typeof entity !== "object") continue;
      const tn = String(entity.__typename ?? "");
      if (!/lineup/i.test(tn) && !key.startsWith("TaskLineup:")) continue;
      if (/so5/i.test(tn)) continue;
      if (entity.cancelledAt || entity.draft === true || entity.hidden === true) continue;
      const owner = deref(entity.user);
      if (mySlug && owner && typeof owner.slug === "string" && owner.slug !== mySlug) continue;
      // Exclude Squad lineups (those belong to SquadStep)
      const lb =
        deref(entity.leaderboard) ??
        deref(entity.so5Leaderboard) ??
        deref(entity.task) ??
        deref(entity.step) ??
        deref(entity.careerStep);
      const lbText = `${String(lb?.slug ?? "")} ${String(lb?.displayName ?? "")} ${String(lb?.title ?? "")} ${String(entity.name ?? "")} ${tn}`.toLowerCase();
      if (/squad/.test(lbText)) continue;
      const slotsCount = Array.isArray(entity.slots) ? entity.slots.length : 0;
      const res = inspectLineupPicks(entity);
      const effectiveCount = Math.max(res.count, slotsCount);
      if (effectiveCount >= 5 || (res.submitted && /solo|arcade|daily|hot[\s_-]*streak/.test(lbText))) {
        setSoloSubmitted = true;
        break;
      }
    }
    // Lightweight DOM fallback for Set Hot Streak / Daily Solo cards rendered on screen
    if (
      setSoloSubmitted !== true &&
      typeof document !== "undefined" &&
      document.body &&
      /\/series\/(play|[0-9a-f-]{8,}\/lineups)/i.test(location.pathname)
    ) {
      const bodyText = document.body.innerText || "";
      if (
        (/\bHOT\s+STREAK\b/i.test(bodyText) || /\bSOLO\b/i.test(bodyText)) &&
        /\b(IN\s+PROGRESS|WAITING)\b/.test(bodyText) &&
        (/\bEdit\s+Lineup\b/i.test(bodyText) || /\bClear\s+Team\b/i.test(bodyText))
      ) {
        setSoloSubmitted = true;
      }
    }
  }

  // Extract NBA League Collect track progress from Apollo entities (TasksTrack / TasksStep) if present
  const collectQuests: LiveCollectQuestProgress["quests"] = {};
  let collectRarity: Rarity = /super[_-]rare/i.test(location.href)
    ? "super_rare"
    : /unique/i.test(location.href)
      ? "unique"
      : /rare/i.test(location.href)
        ? "rare"
        : "limited";

  for (const [, entity] of Object.entries(ex)) {
    if (!entity || typeof entity !== "object") continue;
    const tn = String(entity.__typename ?? "");
    if (!/TasksTrack|Task/i.test(tn)) continue;
    const rawSlug = String(entity.slug ?? entity.taskConfigSlug ?? "").toLowerCase();
    const rawTitle = String(entity.title ?? entity.name ?? "").replace(/[\u00a0\s]+/g, " ").trim();
    const combinedTrack = `${rawSlug} ${rawTitle}`.toLowerCase();
    const cleanedHeading = combinedTrack
      .replace(/\([^)]*excl\.?[^)]*\)/gi, " ")
      .replace(/did not qualify for[^.]*\./gi, " ");
    let qId: string | null = null;
    if (/draft[\s_-]*26/.test(cleanedHeading)) qId = "draft-26";
    else if (/non[\s_-]*playoffs?/.test(cleanedHeading)) qId = "non-playoffs-26";
    else if (/conf(?:erence)?[\s_-]*finals?/.test(cleanedHeading)) qId = "conf-finals-26";
    else if (/26['’]?\s*playoffs|playoffs[\s_-]*26/.test(cleanedHeading)) qId = "playoffs-26";
    else if (/full[\s_-]*collection/.test(cleanedHeading)) qId = "full-collection";
    if (!qId) continue;

    const rRaw = String(entity.rarity ?? "").toLowerCase();
    if (rRaw === "limited" || rRaw === "rare" || rRaw === "super_rare" || rRaw === "unique") {
      collectRarity = rRaw;
    }
    const curRaw =
      typeof entity.progress === "number"
        ? entity.progress
        : typeof entity.currentScore === "number"
          ? entity.currentScore
          : typeof entity.score === "number"
            ? entity.score
            : null;
    const stepsRaw = Array.isArray(entity.steps) ? (entity.steps as unknown[]) : null;
    let tgtRaw =
      typeof entity.target === "number"
        ? entity.target
        : typeof entity.currentStepTarget === "number"
          ? entity.currentStepTarget
          : null;
    if (tgtRaw === null && curRaw !== null && stepsRaw) {
      const numericTargets = stepsRaw
        .map((s) => {
          const obj = deref(s);
          const n = obj && typeof obj.target === "number" ? obj.target : NaN;
          return Number.isFinite(n) ? n : NaN;
        })
        .filter((n) => Number.isFinite(n) && n > 0)
        .sort((a, b) => a - b);
      if (numericTargets.length > 0) {
        tgtRaw = numericTargets.find((n) => n > curRaw) ?? numericTargets[numericTargets.length - 1];
      }
    }
    if (curRaw !== null && Number.isFinite(curRaw) && curRaw >= 0) {
      const prev = collectQuests[qId];
      if (!prev || curRaw > prev.current) {
        collectQuests[qId] = {
          current: curRaw,
          ...(tgtRaw !== null && Number.isFinite(tgtRaw) && tgtRaw > 0 ? { target: tgtRaw } : {}),
          ...(rawTitle ? { label: rawTitle } : {}),
        };
      }
    }
  }
  const collectProgress: LiveCollectQuestProgress | null =
    Object.keys(collectQuests).length > 0
      ? {
          quests: collectQuests,
          rarity: collectRarity,
          ...(myUserSlug ? { username: myUserSlug } : {}),
          syncedAt: Date.now(),
          source: "apollo",
        }
      : null;

  if (
    tasks.length === 0 &&
    dailyMissions.length === 0 &&
    setSoloSubmitted === null &&
    !soloProgress &&
    !collectProgress
  ) {
    return { error: "No daily pickers or missions on this page. Open Sorare's Play missions." };
  }
  return {
    mode: pageMode,
    tasks,
    dailyMissions,
    setSoloSubmitted,
    ...(myUserSlug ? { userSlug: myUserSlug } : {}),
    ...(soloProgress ? { soloProgress } : {}),
    ...(collectProgress ? { collectProgress } : {}),
  };
}

export async function getSavedPickerMissions(): Promise<PickerMissionsByMode> {
  const stored = await chrome.storage.local.get(PICKER_MISSIONS_KEY);
  return (stored[PICKER_MISSIONS_KEY] as PickerMissionsByMode | undefined) ?? {};
}

async function isDailyTrackingEnabled(): Promise<boolean> {
  try {
    const stored = await chrome.storage.local.get(CONTENT_FLAGS_KEY);
    const flags = stored[CONTENT_FLAGS_KEY] as { trackDailyTasks?: boolean } | undefined;
    return flags?.trackDailyTasks !== false;
  } catch {
    return true;
  }
}

export function mergeMissionSnapshots(
  prev: PickerMissionsSnapshot | undefined,
  data: PageMissionsReadResult,
  nowMs = Date.now(),
): PickerMissionsSnapshot {
  const resetMs = lastDailyResetMs(nowMs);
  const prevFresh = Boolean(prev && prev.scannedAt >= resetMs);

  const pickerKey = (t: RawPickerTaskSnapshot): string => {
    const normTitle = t.title.trim().toLowerCase().replace(/\s+/g, " ");
    return `${t.mode.trim().toLowerCase()}::${normTitle || t.slug.toLowerCase()}`;
  };
  const taskByKey = new Map<string, RawPickerTaskSnapshot>();
  if (prevFresh && prev) {
    for (const t of prev.tasks) {
      taskByKey.set(pickerKey(t), t);
    }
  }
  for (const t of data.tasks) {
    const k = pickerKey(t);
    const existing = taskByKey.get(k);
    if (!existing) {
      taskByKey.set(k, t);
    } else {
      const pickedCount = Math.max(existing.pickedCount ?? 0, t.pickedCount ?? 0);
      const submitted = Boolean(existing.submitted || t.submitted);
      taskByKey.set(k, {
        ...existing,
        ...t,
        ...(pickedCount > 0 ? { pickedCount } : {}),
        ...(submitted ? { submitted: true } : {}),
      });
    }
  }
  const mergedTasks = Array.from(taskByKey.values());

  const missionByKey = new Map<string, RawDailyMissionSnapshot>();
  if (prevFresh && prev?.dailyMissions) {
    for (const m of prev.dailyMissions) {
      const k = (m.slug || m.title).toLowerCase();
      missionByKey.set(k, m);
    }
  }
  for (const m of data.dailyMissions) {
    const k = (m.slug || m.title).toLowerCase();
    const existing = missionByKey.get(k);
    if (!existing) {
      missionByKey.set(k, m);
    } else {
      const progress =
        typeof existing.progress === "number" && typeof m.progress === "number"
          ? Math.max(existing.progress, m.progress)
          : (m.progress ?? existing.progress);
      const target = m.target ?? existing.target;
      const completed = Boolean(existing.completed || m.completed);
      missionByKey.set(k, {
        ...existing,
        ...m,
        progress,
        target,
        completed,
      });
    }
  }
  const mergedMissions = Array.from(missionByKey.values());

  const prevSolo = prevFresh && typeof prev?.setSoloSubmitted === "boolean" ? prev.setSoloSubmitted : null;
  const mergedSolo =
    data.setSoloSubmitted === true || prevSolo === true
      ? true
      : (data.setSoloSubmitted ?? prevSolo);

  return {
    mode: data.mode,
    tasks: mergedTasks,
    ...(mergedMissions.length > 0 ? { dailyMissions: mergedMissions } : {}),
    ...(mergedSolo !== null ? { setSoloSubmitted: mergedSolo } : {}),
    scannedAt: nowMs,
  };
}

async function readTab(tabId: number): Promise<PickerMissionsSnapshot | null> {
  const [result] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: readPickerTasksFromPage });
  const data = result?.result as PageMissionsReadResult | { error: string } | undefined;
  if (!data || "error" in data) return null;

  const now = Date.now();
  const all = await getSavedPickerMissions();
  const snapshot = mergeMissionSnapshots(all[data.mode], data, now);
  await chrome.storage.local.set({ [PICKER_MISSIONS_KEY]: { ...all, [data.mode]: snapshot } });

  if (data.collectProgress && Object.keys(data.collectProgress.quests).length > 0) {
    const cleanUser = (data.collectProgress.username ?? data.userSlug ?? "").trim().toLowerCase();
    if (cleanUser) {
      try {
        const stored = await chrome.storage.local.get(COLLECT_QUEST_PROGRESS_KEY);
        const map =
          (stored[COLLECT_QUEST_PROGRESS_KEY] as Record<string, LiveCollectQuestProgress> | undefined) ??
          {};
        const key = `${cleanUser}:${data.collectProgress.rarity}`;
        const prev = map[key];
        const mergedQuests: LiveCollectQuestProgress["quests"] = { ...(prev?.quests ?? {}) };
        for (const [qId, entry] of Object.entries(data.collectProgress.quests)) {
          const oldEntry = mergedQuests[qId];
          if (!oldEntry || entry.current >= oldEntry.current) {
            mergedQuests[qId] = entry;
          }
        }
        map[key] = {
          quests: mergedQuests,
          rarity: data.collectProgress.rarity,
          username: cleanUser,
          syncedAt: now,
          source: data.collectProgress.source,
        };
        await chrome.storage.local.set({ [COLLECT_QUEST_PROGRESS_KEY]: map });
      } catch {
        // Ignore Collect quest persistence errors
      }
    }
  }
  if (data.soloProgress && data.soloProgress.stagesWon > 0) {
    let targetUser = (data.userSlug ?? "").trim();
    if (!targetUser) {
      try {
        const rawSettings = await chrome.storage.local.get([
          "jamassist_settings_v2",
          "jamassist_settings_v1",
        ]);
        const s2 = rawSettings?.jamassist_settings_v2 as { username?: string } | undefined;
        const s1 = rawSettings?.jamassist_settings_v1 as { username?: string } | undefined;
        targetUser = String(s2?.username ?? s1?.username ?? "").trim();
      } catch {
        // Ignore storage read error
      }
    }
    if (targetUser) {
      await recordSoloProgressToLedger(
        targetUser,
        data.soloProgress.highestLevel,
        data.soloProgress.highestTarget,
        data.soloProgress.stagesWon,
        now,
      ).catch(() => {});
    }
  }
  return snapshot;
}

const MISSION_PAGE = /^https:\/\/sorare\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?nba\/(play|series)(\/|$|\?)/i;

/** Reads the pickers & daily missions from any open Sorare missions / Play tab (button in the panel). */
export async function scanPickerMissionsFromOpenTabs(): Promise<PickerMissionsByMode> {
  if (!chrome.scripting) throw new Error("Reload the extension to grant the page-reading permission.");
  const tabs = (
    await chrome.tabs.query({ url: ["https://sorare.com/nba/*", "https://sorare.com/*/nba/*"] })
  ).filter((t) => t.url && MISSION_PAGE.test(t.url));
  if (tabs.length === 0) throw new Error("Open Sorare's Play missions (the Go button) in a tab, then scan again.");
  let found = 0;
  for (const tab of tabs) {
    if (tab.id && (await readTab(tab.id).catch(() => null))) found += 1;
  }
  if (found === 0) throw new Error("No daily pickers found yet: wait for the Sorare page to load, then scan again.");
  return getSavedPickerMissions();
}

/** Silently reads picker tasks & daily missions from all open Sorare NBA Play/Series tabs sequentially (no storage race). */
export async function syncAllMissionTabs(): Promise<void> {
  if (!chrome.scripting || !chrome.tabs?.query) return;
  const tabs = (
    await chrome.tabs.query({ url: ["https://sorare.com/nba/*", "https://sorare.com/*/nba/*"] }).catch(() => [])
  ).filter((t) => t.url && MISSION_PAGE.test(t.url));
  for (const t of tabs) {
    if (t.id) {
      await readTab(t.id).catch(() => null);
    }
  }
}

/** Silently reads picker tasks from a Sorare tab (used on page load and after in-page submissions). */
export async function syncMissionTab(tabId: number): Promise<PickerMissionsSnapshot | null> {
  if (!chrome.scripting?.executeScript) return null;
  return readTab(tabId).catch(() => null);
}

/** Auto-sync: when a Sorare missions/play page finishes loading, read its pickers & daily missions. */
export function watchMissionPages(): void {
  if (!chrome.tabs?.onUpdated || !chrome.scripting) return;
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    if ((info.status !== "complete" && !info.url) || !tab.url || !MISSION_PAGE.test(tab.url)) return;
    void isDailyTrackingEnabled().then((enabled) => {
      if (!enabled) return;
      let tries = 0;
      const attempt = () => {
        tries += 1;
        readTab(tabId)
          .then((snap) => {
            if (!snap && tries < 4) setTimeout(attempt, 2500);
          })
          .catch(() => {});
      };
      setTimeout(attempt, 1800);
      setTimeout(() => void readTab(tabId).catch(() => null), 6000);
    });
  });
}
