import {
  MAX_SAVED_ROSTERS,
  normalizeCloudWorkerUrl,
  sanitizeCardTagsMap,
} from "../calculators/cardTagsMath";
import {
  DEFAULT_CLOUD_SYNC_WORKER_URL,
  SORARE_OAUTH_AUTHORIZE_URL,
  SORARE_OAUTH_CALLBACK_PATH,
  SORARE_OAUTH_CLIENT_ID,
} from "../shared/constants";
import { MAX_CLOUD_HISTORY } from "./cloudSyncMerge";
import type {
  CloudAuthChallenge,
  CloudAuthVerifyResult,
  CloudOAuthLoginResult,
  CloudSyncPreferences,
  CloudSyncStatePayload,
  UserSettings,
} from "../shared/types";
import { decryptSecret, isEncryptedSecret, sealForStorage } from "./secretStore";

const CLOUD_JWT_STORAGE_KEY = "jamassist_cloud_jwt_v1";
const SORARE_OAUTH_TOKENS_STORAGE_KEY = "jamassist_sorare_oauth_v1";

export interface StoredSorareOAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAtMs?: number;
}

let inFlightOAuthLogin: Promise<CloudOAuthLoginResult> | null = null;
let inFlightSorareRefresh: Promise<OAuthRefreshResult> | null = null;
/** After a failed refresh, no new try until this time (ms). */
let refreshPausedUntil = 0;

export type OAuthRefreshResult =
  | { status: "ok"; accessToken: string }
  /** This session is over: the stored tokens are deleted and a new sign-in is needed. */
  | { status: "rejected" }
  /** Timeout, rate limit or server fault: the stored tokens stay for a later try. */
  | { status: "temporary" };

const REFRESH_RETRY_PAUSE_MS = 60_000;
/** Longest time an action waits for a token refresh. The refresh itself runs on. */
const REFRESH_MAX_WAIT_MS = 5_000;
/** The sync server refuses more than 65,536 characters. */
const MAX_STATE_BODY_CHARS = 65_000;

export function extractSyncablePreferences(settings: UserSettings): CloudSyncPreferences {
  return {
    theme: settings.theme,
    density: settings.density,
    currency: settings.currency,
    starDisplayMode: settings.starDisplayMode,
    launcherPosition: settings.launcherPosition,
    showCardOverlays: settings.showCardOverlays,
    showEssenceMilestones: settings.showEssenceMilestones,
    trackDailyTasks: settings.trackDailyTasks,
    autoOpenOnCraft: settings.autoOpenOnCraft,
    autoOpenOnSorare: settings.autoOpenOnSorare,
    cutoffReminderEnabled: settings.cutoffReminderEnabled,
    cutoffReminderMinutesBefore: settings.cutoffReminderMinutesBefore,
    alertsEnabled: settings.alertsEnabled,
  };
}

function randomOAuthStateHex(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function loginWithSorareOAuth(
  workerUrlRaw: string,
): Promise<CloudOAuthLoginResult> {
  if (inFlightOAuthLogin) {
    return inFlightOAuthLogin;
  }
  const run = (async (): Promise<CloudOAuthLoginResult> => {
    const baseUrl = normalizeCloudWorkerUrl(workerUrlRaw);
    if (!baseUrl) {
      throw new Error("Configure your HTTPS Cloudflare Worker URL first before signing in with Sorare.");
    }
    if (!isBuiltInServer(baseUrl)) {
      throw new Error("Sign in with Sorare only works with the built-in server. Clear the custom address in Settings first.");
    }
    if (!chrome.identity?.launchWebAuthFlow || !chrome.identity?.getRedirectURL) {
      throw new Error("Chrome identity API is unavailable in this browser context.");
    }

    const state = randomOAuthStateHex();
    const redirectUri = chrome.identity.getRedirectURL(SORARE_OAUTH_CALLBACK_PATH);
    const authUrl = new URL(SORARE_OAUTH_AUTHORIZE_URL);
    authUrl.searchParams.set("client_id", SORARE_OAUTH_CLIENT_ID);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "");
    authUrl.searchParams.set("state", state);

    const callbackUrlStr = await chrome.identity.launchWebAuthFlow({
      url: authUrl.toString(),
      interactive: true,
    });
    if (!callbackUrlStr) {
      throw new Error("Sorare login was cancelled.");
    }

    const parsed = new URL(callbackUrlStr);
    const oauthError = parsed.searchParams.get("error");
    if (oauthError) {
      throw new Error(`Sorare OAuth denied: ${oauthError}`);
    }
    const returnedState = parsed.searchParams.get("state");
    if (!returnedState || returnedState !== state) {
      throw new Error("Sorare OAuth state mismatch. Please retry sign-in.");
    }
    const code = parsed.searchParams.get("code")?.trim();
    if (!code) {
      throw new Error("Missing authorization code from Sorare callback.");
    }

    const res = await fetch(`${baseUrl}/api/auth/oauth/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, redirectUri }),
      signal: AbortSignal.timeout(18_000),
    });
    const payload = (await res.json().catch(() => ({}))) as {
      token?: string;
      username?: string;
      userId?: string;
      nickname?: string;
      sorareAccessToken?: string;
      sorareRefreshToken?: string;
      sorareExpiresIn?: number;
      retryAfterSeconds?: number;
      error?: string;
    };
    if (res.status === 429) {
      const waitSec =
        typeof payload.retryAfterSeconds === "number" && payload.retryAfterSeconds > 0
          ? payload.retryAfterSeconds
          : Number(res.headers.get("Retry-After")) || 30;
      throw new Error(
        payload.error ||
          `Sorare OAuth is temporarily rate-limiting sign-in attempts (429). Wait ~${Math.ceil(waitSec)}s and click Sign in again.`,
      );
    }
    if (!res.ok || !payload.token || !payload.username) {
      throw new Error(
        payload.error || `Sorare OAuth exchange failed (${res.status}).`,
      );
    }

    await saveCloudJwt(payload.token);
    if (typeof payload.sorareAccessToken === "string" && payload.sorareAccessToken.trim()) {
      const expiresAtMs =
        typeof payload.sorareExpiresIn === "number" && payload.sorareExpiresIn > 0
          ? Date.now() + payload.sorareExpiresIn * 1000
          : undefined;
      await saveSorareOAuthTokens({
        accessToken: payload.sorareAccessToken.trim(),
        ...(payload.sorareRefreshToken?.trim()
          ? { refreshToken: payload.sorareRefreshToken.trim() }
          : {}),
        ...(expiresAtMs ? { expiresAtMs } : {}),
      });
    }
    return {
      username: payload.username.trim().toLowerCase(),
      userId: payload.userId ?? payload.username.trim().toLowerCase(),
      nickname: payload.nickname,
      verified: true,
    };
  })();

  inFlightOAuthLogin = run;
  try {
    return await run;
  } finally {
    if (inFlightOAuthLogin === run) {
      inFlightOAuthLogin = null;
    }
  }
}

export async function saveSorareOAuthTokens(
  tokens: StoredSorareOAuthTokens | null,
): Promise<void> {
  refreshPausedUntil = 0;
  if (!tokens || !tokens.accessToken) {
    await chrome.storage.local.remove(SORARE_OAUTH_TOKENS_STORAGE_KEY);
    return;
  }
  const sealed = await sealForStorage(JSON.stringify(tokens));
  await chrome.storage.local.set({ [SORARE_OAUTH_TOKENS_STORAGE_KEY]: sealed });
}

export async function loadSorareOAuthTokens(): Promise<StoredSorareOAuthTokens | null> {
  try {
    const res = await chrome.storage.local.get(SORARE_OAUTH_TOKENS_STORAGE_KEY);
    const raw = res[SORARE_OAUTH_TOKENS_STORAGE_KEY];
    if (!raw) return null;
    let jsonStr: string | null = null;
    if (isEncryptedSecret(raw)) {
      jsonStr = await decryptSecret(raw);
    } else if (typeof raw === "string") {
      jsonStr = raw;
    }
    if (!jsonStr) return null;
    const parsed = JSON.parse(jsonStr) as Partial<StoredSorareOAuthTokens>;
    if (typeof parsed.accessToken !== "string" || !parsed.accessToken.trim()) return null;
    return {
      accessToken: parsed.accessToken.trim(),
      ...(typeof parsed.refreshToken === "string" && parsed.refreshToken.trim()
        ? { refreshToken: parsed.refreshToken.trim() }
        : {}),
      ...(typeof parsed.expiresAtMs === "number" && Number.isFinite(parsed.expiresAtMs)
        ? { expiresAtMs: parsed.expiresAtMs }
        : {}),
    };
  } catch {
    return null;
  }
}

/** Another server must never receive a Sorare login, whoever put its address into the settings. */
const isBuiltInServer = (url: string) => url.toLowerCase() === DEFAULT_CLOUD_SYNC_WORKER_URL.toLowerCase();

export async function refreshSorareOAuthAccessToken(
  workerUrlRaw: string | undefined,
): Promise<OAuthRefreshResult> {
  if (inFlightSorareRefresh) return inFlightSorareRefresh;
  if (Date.now() < refreshPausedUntil) return { status: "temporary" };
  const temporary = (): OAuthRefreshResult => {
    refreshPausedUntil = Date.now() + REFRESH_RETRY_PAUSE_MS;
    return { status: "temporary" };
  };
  const rejected = async (): Promise<OAuthRefreshResult> => {
    await saveSorareOAuthTokens(null);
    return { status: "rejected" };
  };
  const run = (async (): Promise<OAuthRefreshResult> => {
    const baseUrl = normalizeCloudWorkerUrl(workerUrlRaw ?? "");
    const jwt = await loadCloudJwt();
    const existing = await loadSorareOAuthTokens();
    if (!baseUrl || !isBuiltInServer(baseUrl) || !jwt || !existing?.refreshToken) return rejected();
    try {
      const res = await fetch(`${baseUrl}/api/auth/oauth/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${jwt}`,
        },
        body: JSON.stringify({ refreshToken: existing.refreshToken }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        if (res.status !== 401) return temporary();
        // The sync server answers 401 for every failure at Sorare and names Sorare's own status.
        const { error } = (await res.json().catch(() => ({}))) as { error?: string };
        return /\(5\d\d\)/.test(error ?? "") ? temporary() : rejected();
      }
      const payload = (await res.json().catch(() => ({}))) as {
        sorareAccessToken?: string;
        sorareRefreshToken?: string;
        sorareExpiresIn?: number;
      };
      if (!payload.sorareAccessToken?.trim()) return temporary();
      const expiresAtMs =
        typeof payload.sorareExpiresIn === "number" && payload.sorareExpiresIn > 0
          ? Date.now() + payload.sorareExpiresIn * 1000
          : undefined;
      await saveSorareOAuthTokens({
        accessToken: payload.sorareAccessToken.trim(),
        refreshToken: payload.sorareRefreshToken?.trim() || existing.refreshToken,
        ...(expiresAtMs ? { expiresAtMs } : {}),
      });
      return { status: "ok", accessToken: payload.sorareAccessToken.trim() };
    } catch {
      return temporary();
    }
  })();

  inFlightSorareRefresh = run;
  try {
    return await run;
  } finally {
    if (inFlightSorareRefresh === run) {
      inFlightSorareRefresh = null;
    }
  }
}

export async function loadSorareOAuthAccessToken(
  workerUrlRaw?: string,
  onRejected?: () => void,
): Promise<string | null> {
  const stored = await loadSorareOAuthTokens();
  if (!stored) return null;
  // Refresh proactively if within 2 minutes of expiry; keep still-valid token if refresh transiently fails.
  if (stored.expiresAtMs && stored.expiresAtMs - Date.now() < 120_000) {
    if (stored.refreshToken && workerUrlRaw && Date.now() >= refreshPausedUntil) {
      const refresh = refreshSorareOAuthAccessToken(workerUrlRaw).then((result) => {
        if (result.status === "rejected") onRejected?.();
        return result;
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<OAuthRefreshResult>((resolve) => {
        timer = setTimeout(() => {
          refreshPausedUntil = Date.now() + REFRESH_RETRY_PAUSE_MS;
          resolve({ status: "temporary" });
        }, REFRESH_MAX_WAIT_MS);
      });
      const result = await Promise.race([refresh, timeout]);
      clearTimeout(timer);
      if (result.status === "ok") return result.accessToken;
      if (result.status === "rejected") return null;
    }
    if (stored.expiresAtMs <= Date.now()) {
      return null;
    }
  }
  return stored.accessToken;
}

export async function loadCloudJwt(): Promise<string | null> {
  try {
    const res = await chrome.storage.local.get(CLOUD_JWT_STORAGE_KEY);
    const raw = res[CLOUD_JWT_STORAGE_KEY];
    if (!raw) return null;
    if (isEncryptedSecret(raw)) {
      const dec = await decryptSecret(raw);
      return dec || null;
    }
    return typeof raw === "string" ? raw : null;
  } catch {
    return null;
  }
}

export async function saveCloudJwt(token: string | null): Promise<void> {
  if (!token) {
    await chrome.storage.local.remove(CLOUD_JWT_STORAGE_KEY);
    return;
  }
  const sealed = await sealForStorage(token);
  await chrome.storage.local.set({ [CLOUD_JWT_STORAGE_KEY]: sealed });
}

export async function clearCloudSession(): Promise<boolean> {
  await saveCloudJwt(null);
  await saveSorareOAuthTokens(null);
  return true;
}

export async function startCloudBioAuth(
  workerUrlRaw: string,
  username: string,
): Promise<CloudAuthChallenge> {
  const baseUrl = normalizeCloudWorkerUrl(workerUrlRaw);
  if (!baseUrl) {
    throw new Error("Enter a valid HTTPS Cloudflare Worker URL first.");
  }
  const cleanUser = username.trim().toLowerCase().replace(/^@/, "");
  if (!cleanUser) {
    throw new Error("Enter your Sorare username first.");
  }

  const res = await fetch(`${baseUrl}/api/auth/challenge`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: cleanUser }),
    signal: AbortSignal.timeout(12_000),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    username?: string;
    challengeCode?: string;
    expiresAtIso?: string;
    error?: string;
  };
  if (!res.ok || !payload.challengeCode) {
    throw new Error(payload.error || `Challenge request failed (${res.status}).`);
  }

  return {
    username: payload.username ?? cleanUser,
    challengeCode: payload.challengeCode,
    expiresAtIso: payload.expiresAtIso ?? new Date(Date.now() + 15 * 60_000).toISOString(),
  };
}

export async function verifyCloudBioAuth(
  workerUrlRaw: string,
  username: string,
  challengeCode: string,
): Promise<CloudAuthVerifyResult> {
  const baseUrl = normalizeCloudWorkerUrl(workerUrlRaw);
  if (!baseUrl) {
    throw new Error("Enter a valid HTTPS Cloudflare Worker URL first.");
  }
  const cleanUser = username.trim().toLowerCase().replace(/^@/, "");
  const cleanCode = challengeCode.trim();
  if (!cleanUser || !cleanCode) {
    throw new Error("Username and challenge code are required.");
  }

  const res = await fetch(`${baseUrl}/api/auth/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: cleanUser, challengeCode: cleanCode }),
    signal: AbortSignal.timeout(15_000),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    token?: string;
    username?: string;
    error?: string;
  };
  if (!res.ok || !payload.token) {
    throw new Error(
      payload.error ||
        `Profile verification failed (${res.status}). Make sure the code is saved in your Sorare profile status, club name, or nickname.`,
    );
  }

  await saveCloudJwt(payload.token);
  return {
    username: payload.username ?? cleanUser,
    verified: true,
  };
}

/** Deletes everything the sync server stores for this manager, then signs out here. */
export async function deleteCloudAccount(workerUrlRaw: string | undefined): Promise<boolean> {
  const baseUrl = normalizeCloudWorkerUrl(workerUrlRaw);
  const token = await loadCloudJwt();
  if (!baseUrl || !token) {
    throw new Error("Sign in with Sorare first to delete your cloud data.");
  }
  const res = await fetch(`${baseUrl}/api/account`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12_000),
  });
  if (res.status === 401) {
    await clearCloudSession();
    throw new Error("Cloud session expired. Sign in again, then delete your cloud data.");
  }
  if (!res.ok) {
    throw new Error(`The sync server did not delete your data (${res.status}). Nothing was changed.`);
  }
  await clearCloudSession();
  return true;
}

/** The upload, with as much of the newest lineup history as fits in the server's size limit. */
function buildStateBody(state: Omit<CloudSyncStatePayload, "username" | "updatedAtIso">): string {
  let proProgressHistory = (state.proProgressHistory ?? []).slice(0, MAX_CLOUD_HISTORY);
  for (;;) {
    const body = JSON.stringify({
      tags: state.tags,
      preferences: state.preferences ?? {},
      savedRosters: (state.savedRosters ?? []).slice(0, MAX_SAVED_ROSTERS),
      proProgressHistory,
    });
    if (body.length <= MAX_STATE_BODY_CHARS) return body;
    if (proProgressHistory.length === 0) {
      throw new Error("Too many card tags and saved lineups to sync. Remove some and try again.");
    }
    proProgressHistory = proProgressHistory.slice(0, Math.floor(proProgressHistory.length * 0.8));
  }
}

export async function pushCloudSyncState(
  workerUrlRaw: string,
  state: Omit<CloudSyncStatePayload, "username" | "updatedAtIso">,
): Promise<CloudSyncStatePayload> {
  const baseUrl = normalizeCloudWorkerUrl(workerUrlRaw);
  if (!baseUrl) {
    throw new Error("Configure a valid HTTPS Cloudflare Worker URL first.");
  }
  const token = await loadCloudJwt();
  if (!token) {
    throw new Error("Not authenticated. Sign in with Sorare first.");
  }

  const sanitizedTags = sanitizeCardTagsMap(state.tags);
  const body = buildStateBody({ ...state, tags: sanitizedTags });
  const res = await fetch(`${baseUrl}/api/state`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body,
    signal: AbortSignal.timeout(15_000),
  });

  const payload = (await res.json().catch(() => ({}))) as Partial<CloudSyncStatePayload> & {
    error?: string;
  };
  if (res.status === 401) {
    await clearCloudSession();
    throw new Error("Cloud session expired. Click Sign in to reconnect with Sorare.");
  }
  if (!res.ok) {
    throw new Error(payload.error || `Failed to push cloud state (${res.status}).`);
  }

  return {
    username: payload.username ?? "",
    userId: payload.userId,
    tags: sanitizeCardTagsMap(payload.tags ?? sanitizedTags),
    preferences: payload.preferences ?? state.preferences ?? {},
    savedRosters: Array.isArray(payload.savedRosters) ? payload.savedRosters : state.savedRosters,
    proProgressHistory: Array.isArray(payload.proProgressHistory)
      ? payload.proProgressHistory
      : state.proProgressHistory,
    updatedAtIso: payload.updatedAtIso ?? new Date().toISOString(),
  };
}

export async function pullCloudSyncState(
  workerUrlRaw: string,
): Promise<CloudSyncStatePayload> {
  const baseUrl = normalizeCloudWorkerUrl(workerUrlRaw);
  if (!baseUrl) {
    throw new Error("Configure a valid HTTPS Cloudflare Worker URL first.");
  }
  const token = await loadCloudJwt();
  if (!token) {
    throw new Error("Not authenticated. Sign in with Sorare first.");
  }

  const res = await fetch(`${baseUrl}/api/state`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(15_000),
  });
  const payload = (await res.json().catch(() => ({}))) as Partial<CloudSyncStatePayload> & {
    error?: string;
  };
  if (res.status === 401) {
    await clearCloudSession();
    throw new Error("Cloud session expired. Click Sign in to reconnect with Sorare.");
  }
  if (!res.ok) {
    throw new Error(payload.error || `Failed to pull cloud state (${res.status}).`);
  }
  // Without this, an unreadable answer looks like an empty cloud and the upload would replace it.
  if (typeof payload.username !== "string" || !payload.tags || typeof payload.tags !== "object") {
    throw new Error("The sync server sent an unreadable answer. Nothing was changed.");
  }

  return {
    username: payload.username ?? "",
    userId: payload.userId,
    tags: sanitizeCardTagsMap(payload.tags ?? {}),
    preferences: payload.preferences ?? {},
    savedRosters: Array.isArray(payload.savedRosters) ? payload.savedRosters : [],
    proProgressHistory: Array.isArray(payload.proProgressHistory)
      ? payload.proProgressHistory
      : [],
    updatedAtIso: payload.updatedAtIso ?? null,
  };
}
