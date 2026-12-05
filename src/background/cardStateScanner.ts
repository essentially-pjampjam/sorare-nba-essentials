import type { GalleryCard } from "../shared/types";

const SEALED_OVERRIDES_KEY = "card_sealed_overrides_v1";
const BOOST_COOLDOWNS_KEY = "jamassist_card_cooldowns_v1";

type SealedOverrides = Record<string, { sealed: boolean; at: number }>;
type BoostCooldownOverrides = Record<string, { label: string; expiresAtMs: number; at: number }>;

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
  const valid = entries.filter(
    (e) => e.cardSlug.trim().length > 0 && Number.isFinite(e.expiresAtMs) && e.expiresAtMs > now,
  );
  if (valid.length === 0) return 0;
  const stored = await chrome.storage.local.get(BOOST_COOLDOWNS_KEY);
  const existing = (stored[BOOST_COOLDOWNS_KEY] as BoostCooldownOverrides | undefined) ?? {};
  const next: BoostCooldownOverrides = {};
  for (const [k, v] of Object.entries(existing)) {
    if (v && typeof v.expiresAtMs === "number" && v.expiresAtMs > now) next[k] = v;
  }
  for (const item of valid) {
    const clean = item.cardSlug.trim().toLowerCase();
    next[clean] = {
      label: item.cooldownLabel.slice(0, 32),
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
  return cards.map((c) => {
    const o = overrides[c.slug];
    const cd = cooldowns[c.slug.toLowerCase()];
    const hasSealedOverride = o && o.at > fetchedAt && o.sealed !== Boolean(c.sealed);
    const hasActiveCooldown = cd && cd.expiresAtMs > now;
    if (!hasSealedOverride && !hasActiveCooldown) return c;
    return {
      ...c,
      ...(hasSealedOverride ? { sealed: o.sealed } : {}),
      ...(hasActiveCooldown
        ? { boostCooldownUntilMs: cd.expiresAtMs, boostCooldownLabel: cd.label }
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
