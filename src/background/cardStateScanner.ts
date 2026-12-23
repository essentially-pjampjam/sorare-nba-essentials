import type { GalleryCard } from "../shared/types";
import {
  formatBoostCooldownRemaining,
  isValidBoostCooldownExpiry,
  MAX_BOOST_COOLDOWN_MS,
} from "../calculators/energyBoostMath";

const SEALED_OVERRIDES_KEY = "card_sealed_overrides_v1";
const BOOST_COOLDOWNS_KEY = "jamassist_card_cooldowns_v1";
const STRICT_COOLDOWN_LABEL_RE =
  /^(?:\d{1,2}d(?:\s+\d{1,2}h)?|\d{1,2}h(?:\s+\d{1,2}m)?|\d{1,2}m)$/i;

type SealedOverrides = Record<string, { sealed: boolean; at: number }>;
type BoostCooldownOverrides = Record<string, { label: string; expiresAtMs: number; at: number }>;

function isCleanCooldownLabel(label: string): boolean {
  const clean = label.trim();
  if (!clean || clean.length > 20 || !STRICT_COOLDOWN_LABEL_RE.test(clean)) return false;
  const m = clean.match(
    /^(?:(\d{1,2})d(?:\s+(\d{1,2})h)?|(\d{1,2})h(?:\s+(\d{1,2})m)?|(\d{1,2})m)$/i,
  );
  if (!m) return false;
  if (m[1] !== undefined) {
    return Number(m[1]) <= 35 && (m[2] === undefined || Number(m[2]) <= 23);
  }
  if (m[3] !== undefined) {
    return Number(m[3]) <= 72 && (m[4] === undefined || Number(m[4]) <= 59);
  }
  return Number(m[5]) <= 59;
}

function isCleanCooldownEntry(
  entry: { label?: unknown; expiresAtMs?: unknown } | undefined,
  nowMs: number,
): entry is { label: string; expiresAtMs: number; at: number } {
  if (!entry || typeof entry.expiresAtMs !== "number") return false;
  if (!isValidBoostCooldownExpiry(entry.expiresAtMs, nowMs)) return false;
  if (typeof entry.label !== "string") return false;
  return isCleanCooldownLabel(entry.label);
}

export async function saveBoostCooldownOverride(
  cardSlug: string,
  cooldownLabel: string,
  expiresAtMs: number,
): Promise<void> {
  await saveBoostCooldownOverridesBatch([{ cardSlug, cooldownLabel, expiresAtMs }]);
}

export async function saveBoostCooldownOverridesBatch(
  entries: Array<{ cardSlug: string; cooldownLabel: string; expiresAtMs: number }>,
): Promise<number> {
  const now = Date.now();
  const valid = entries.filter((e) => {
    if (!e.cardSlug.trim()) return false;
    if (!isValidBoostCooldownExpiry(e.expiresAtMs, now)) return false;
    if (e.expiresAtMs - now > MAX_BOOST_COOLDOWN_MS) return false;
    return isCleanCooldownLabel(e.cooldownLabel);
  });
  const stored = await chrome.storage.local.get(BOOST_COOLDOWNS_KEY);
  const existing = (stored[BOOST_COOLDOWNS_KEY] as BoostCooldownOverrides | undefined) ?? {};
  const next: BoostCooldownOverrides = {};
  let prunedAny = false;
  for (const [k, v] of Object.entries(existing)) {
    if (isCleanCooldownEntry(v, now)) {
      next[k] = v;
    } else {
      prunedAny = true;
    }
  }
  if (valid.length === 0) {
    if (prunedAny) {
      await chrome.storage.local.set({ [BOOST_COOLDOWNS_KEY]: next });
    }
    return 0;
  }
  for (const item of valid) {
    const clean = item.cardSlug.trim().toLowerCase();
    const formatted = formatBoostCooldownRemaining(item.expiresAtMs, now) ?? item.cooldownLabel.trim();
    next[clean] = {
      label: formatted.slice(0, 32),
      expiresAtMs: item.expiresAtMs,
      at: now,
    };
  }
  await chrome.storage.local.set({ [BOOST_COOLDOWNS_KEY]: next });
  return valid.length;
}

/** Runs in a sorare.com page (MAIN world): card slug -> sealed, for the NBA cards Sorare loaded. Self-contained. */
function readSealedStatesFromPage(): Record<string, boolean> {
  const client = (window as unknown as { __APOLLO_CLIENT__?: { cache: { extract: () => Record<string, Record<string, unknown>> } } })
    .__APOLLO_CLIENT__;
  if (!client) return {};
  const out: Record<string, boolean> = {};
  for (const card of Object.values(client.cache.extract())) {
    if (card && typeof card.slug === "string" && typeof card.sealed === "boolean" && String(card.__typename ?? "").endsWith("Card")) {
      out[card.slug] = card.sealed;
    }
  }
  return out;
}

async function loadOverrides(): Promise<SealedOverrides> {
  const stored = await chrome.storage.local.get(SEALED_OVERRIDES_KEY);
  return (stored[SEALED_OVERRIDES_KEY] as SealedOverrides | undefined) ?? {};
}

async function readTab(tabId: number): Promise<void> {
  const [result] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: readSealedStatesFromPage });
  const states = (result?.result as Record<string, boolean> | undefined) ?? {};
  const slugs = Object.keys(states);
  if (slugs.length === 0) return;
  const overrides = await loadOverrides();
  const now = Date.now();
  for (const slug of slugs) overrides[slug] = { sealed: states[slug], at: now };
  // Keep the newest 2,000 entries.
  const trimmed = Object.fromEntries(
    Object.entries(overrides)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 2000),
  );
  await chrome.storage.local.set({ [SEALED_OVERRIDES_KEY]: trimmed });
}

/** Reads sealed states from every open sorare.com NBA tab (before serving cached gallery data). */
export async function syncSealedStatesFromOpenTabs(): Promise<void> {
  if (!chrome.scripting || !chrome.tabs?.query) return;
  const tabs = await chrome.tabs.query({ url: ["https://sorare.com/nba/*"] }).catch(() => []);
  await Promise.all(tabs.map((t) => (t.id ? readTab(t.id).catch(() => undefined) : undefined)));
}

/** Cards sealed / unsealed or put on XP boost cooldown on sorare.com get their live state. */
export async function applySealedOverrides(cards: GalleryCard[], fetchedAt: number): Promise<GalleryCard[]> {
  const raw = await chrome.storage.local.get([SEALED_OVERRIDES_KEY, BOOST_COOLDOWNS_KEY]);
  const overrides = (raw[SEALED_OVERRIDES_KEY] as SealedOverrides | undefined) ?? {};
  const cooldowns = (raw[BOOST_COOLDOWNS_KEY] as BoostCooldownOverrides | undefined) ?? {};
  const now = Date.now();
  const cleanCooldowns: BoostCooldownOverrides = {};
  let prunedAny = false;
  for (const [k, v] of Object.entries(cooldowns)) {
    if (isCleanCooldownEntry(v, now)) {
      cleanCooldowns[k] = v;
    } else {
      prunedAny = true;
    }
  }
  if (prunedAny) {
    void chrome.storage.local.set({ [BOOST_COOLDOWNS_KEY]: cleanCooldowns }).catch(() => {});
  }
  return cards.map((c) => {
    const o = overrides[c.slug];
    const cd = cleanCooldowns[c.slug.toLowerCase()];
    const hasSealedOverride = o && o.at > fetchedAt && o.sealed !== Boolean(c.sealed);
    const hasActiveCooldown = cd && isValidBoostCooldownExpiry(cd.expiresAtMs, now);
    const liveLabel = hasActiveCooldown
      ? (formatBoostCooldownRemaining(cd.expiresAtMs, now) ?? cd.label)
      : undefined;
    if (!hasSealedOverride && !hasActiveCooldown) {
      if (c.boostCooldownUntilMs !== undefined || c.boostCooldownLabel !== undefined) {
        return {
          ...c,
          boostCooldownUntilMs: undefined,
          boostCooldownLabel: undefined,
        };
      }
      return c;
    }
    return {
      ...c,
      ...(hasSealedOverride ? { sealed: o.sealed } : {}),
      ...(hasActiveCooldown
        ? { boostCooldownUntilMs: cd.expiresAtMs, boostCooldownLabel: liveLabel }
        : {}),
    };
  });
}

/** Re-reads sealed states whenever a Sorare NBA page loads or navigates. */
export function watchSealedStates(): void {
  if (!chrome.tabs?.onUpdated || !chrome.scripting) return;
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (!tab.url || !tab.url.startsWith("https://sorare.com/nba")) return;
    if (info.status !== "complete" && !info.url) return;
    setTimeout(() => void readTab(tabId).catch(() => undefined), 3000);
  });
}
