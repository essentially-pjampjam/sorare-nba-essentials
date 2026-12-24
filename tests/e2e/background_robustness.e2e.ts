import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  type ChromeMockHandle,
  createDefaultFetchHandler,
  installChromeAndFetchMock,
} from "./helpers/chromeMock.ts";
import { closeContractLoader, requireContractModule } from "./helpers/contractLoader.ts";

const WORKER_URL = "https://sorare-nba-essentials-tags.pps-essentials.workers.dev";
const SETTINGS_KEY = "jamassist_settings_v2";

interface CloudState {
  username: string;
  tags: Record<string, string>;
  preferences: Record<string, unknown>;
  savedRosters: unknown[];
  proProgressHistory: unknown[];
  updatedAtIso: string | null;
}

let mock: ChromeMockHandle;
let cloud: CloudState;
let cloudStatus = 200;
let cloudUnreadable = false;
let uploads = 0;
let sorareDown = false;
let questCardsDown = false;
let questCardReads = 0;
let galleryCards: unknown[] = [];

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const send = (message: unknown) =>
  mock.triggerRuntimeMessage(message) as Promise<{ ok: boolean; data?: unknown; error?: string }>;
const settings = () => mock.storageData[SETTINGS_KEY] as Record<string, unknown>;

beforeAll(async () => {
  const fallback = createDefaultFetchHandler();
  mock = installChromeAndFetchMock({
    fetchHandler: (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === `${WORKER_URL}/api/state`) {
        if (cloudStatus !== 200) return json({ error: "Sync server problem." }, cloudStatus);
        if (cloudUnreadable && init?.method !== "PUT") return new Response("<html>Sign in to Wi-Fi</html>");
        if (init?.method === "PUT") {
          uploads += 1;
          cloud = { ...cloud, ...(JSON.parse(String(init.body)) as object), updatedAtIso: new Date().toISOString() };
        }
        return json(cloud);
      }
      if (galleryCards.length > 0 && String(init?.body).includes("GalleryAndFixtures")) {
        const nodes = String(init?.body).includes("rarities: [common]") ? [] : galleryCards;
        const cards = { pageInfo: { hasNextPage: false, endCursor: null }, nodes };
        return json({ data: { user: { cards }, so5: { featuredSo5Fixtures: [] } } });
      }
      if (questCardsDown && String(init?.body).includes("UserQuestCards")) {
        questCardReads += 1;
        return json({}, 500);
      }
      if (sorareDown && url.includes("api.sorare.com/graphql")) return json({}, 500);
      return fallback(input, init);
    },
  });
  await requireContractModule("src/background/index.ts");
});

afterAll(async () => {
  mock.restore();
  await closeContractLoader();
});

beforeEach(() => {
  for (const key of Object.keys(mock.storageData)) delete mock.storageData[key];
  cloud = { username: "pjampjam", tags: {}, preferences: {}, savedRosters: [], proProgressHistory: [], updatedAtIso: "2026-12-24T00:00:00Z" };
  cloudStatus = 200;
  cloudUnreadable = false;
  uploads = 0;
  sorareDown = false;
  questCardsDown = false;
  questCardReads = 0;
  galleryCards = [];
  mock.storageData.jamassist_cloud_jwt_v1 = "jwt";
});

describe("background robustness", () => {
  it("keeps every tag when several are set at the same moment", async () => {
    const slugs = ["a-2026-limited-1", "b-2026-limited-2", "c-2026-limited-3"];
    await Promise.all([
      ...slugs.map((cardSlug) => send({ type: "SET_CARD_TAG_FROM_CONTENT", cardSlug, tag: "keep" })),
      send({ type: "SAVE_SETTINGS", settings: { commonEssence: 70_000 } }),
    ]);
    expect(Object.keys(settings().cardTags as object).sort()).toEqual(slugs);
    expect(settings().commonEssence).toBe(70_000);
  });

  it("does not write the API key back when a save does not contain it", async () => {
    await send({ type: "SAVE_SETTINGS", settings: { sorareApiKey: "k1" } });
    const before = mock.storageData.jamassist_api_key_v1;
    delete mock.storageData.jamassist_api_key_v1;
    await send({ type: "SAVE_SETTINGS", settings: { theme: "court_emerald" } });
    expect(before).toBeTruthy();
    expect(mock.storageData.jamassist_api_key_v1).toBeUndefined();
  });

  it("does not lose the tags another PC added, and syncs removals both ways", async () => {
    mock.storageData[SETTINGS_KEY] = {
      cloudSyncWorkerUrl: WORKER_URL,
      cloudSyncUsername: "pjampjam",
      cardTags: { "a-2026-limited-1": "keep", "b-2026-limited-2": "sell" },
    };
    expect((await send({ type: "CLOUD_SYNC_NOW" })).ok).toBe(true);
    expect(Object.keys(cloud.tags)).toHaveLength(2);

    // Another PC removes a and adds c. This PC removes b.
    cloud.tags = { "b-2026-limited-2": "sell", "c-2026-limited-3": "core" };
    await send({ type: "SET_CARD_TAG_FROM_CONTENT", cardSlug: "b-2026-limited-2", tag: null });
    await send({ type: "CLOUD_SYNC_NOW" });
    expect(cloud.tags).toEqual({ "c-2026-limited-3": "core" });
    expect(settings().cardTags).toEqual({ "c-2026-limited-3": "core" });

    // Nothing changed: no second upload of the same data.
    const count = uploads;
    await send({ type: "CLOUD_SYNC_NOW" });
    expect(uploads).toBe(count);
  });

  it("keeps all local tags when the cloud copy was deleted", async () => {
    mock.storageData[SETTINGS_KEY] = {
      cloudSyncWorkerUrl: WORKER_URL,
      cloudSyncUsername: "pjampjam",
      cardTags: { "a-2026-limited-1": "keep" },
    };
    await send({ type: "CLOUD_SYNC_NOW" });
    cloud = { ...cloud, tags: {}, preferences: {}, updatedAtIso: null };
    await send({ type: "CLOUD_SYNC_NOW" });
    expect(settings().cardTags).toEqual({ "a-2026-limited-1": "keep" });
  });

  it("uploads nothing when the cloud copy could not be read", async () => {
    mock.storageData[SETTINGS_KEY] = {
      cloudSyncWorkerUrl: WORKER_URL,
      cloudSyncUsername: "pjampjam",
      cardTags: { "a-2026-limited-1": "keep" },
    };
    cloudUnreadable = true;
    expect((await send({ type: "CLOUD_SYNC_NOW" })).ok).toBe(false);
    expect(uploads).toBe(0);
    expect(settings().cardTags).toEqual({ "a-2026-limited-1": "keep" });
  });

  it("removes tags of sold cards, but never because another manager's gallery is open", async () => {
    const tags = { "not-in-this-gallery-2026-limited-1": "keep" };
    galleryCards = [
      {
        slug: "owned-2026-limited-2",
        rarityTyped: "limited",
        seasonYear: 2026,
        serialNumber: 2,
        anyPlayer: { slug: "owned", displayName: "Owned Player" },
        anyTeam: { slug: "team", name: "Team" },
      },
    ];
    const load = (cloudSyncUsername: string) => {
      mock.storageData[SETTINGS_KEY] = { username: "friend", cloudSyncUsername, cardTags: tags };
      return send({ type: "FETCH_GALLERY_FOR_LINEUPS", username: "friend", forceRefresh: true });
    };
    const res = await load("pjampjam");
    expect((res.data as { cards: unknown[] }).cards.length).toBeGreaterThan(0);
    expect(settings().cardTags).toEqual(tags);
    await load("friend");
    expect(settings().cardTags).toEqual({});
  }, 30_000);

  it("does not bring a reset lineup history back from the cloud", async () => {
    mock.storageData[SETTINGS_KEY] = { cloudSyncWorkerUrl: WORKER_URL, cloudSyncUsername: "pjampjam" };
    cloud.proProgressHistory = [{ lineupId: "x", fixtureSlug: "gw", rank: 1, updatedAt: Date.now() - 1000 }];
    await send({ type: "CLOUD_SYNC_NOW" });
    expect(mock.storageData.pro_progress_history_v1).toHaveLength(1);
    await send({ type: "RESET_LOCAL_HISTORY" });
    await send({ type: "CLOUD_SYNC_NOW" });
    expect(mock.storageData.pro_progress_history_v1 ?? []).toHaveLength(0);
    expect(cloud.proProgressHistory).toHaveLength(0);
  });

  it("saves why an automatic sync failed, and clears it after a good one", async () => {
    mock.storageData[SETTINGS_KEY] = { cloudSyncWorkerUrl: WORKER_URL, cloudSyncUsername: "pjampjam" };
    cloudStatus = 413;
    await send({ type: "SET_CARD_TAG_FROM_CONTENT", cardSlug: "a-2026-limited-1", tag: "keep" });
    await expect.poll(() => settings().cloudSyncError, { timeout: 6000 }).toBe("Sync server problem.");
    cloudStatus = 200;
    await send({ type: "CLOUD_SYNC_NOW" });
    expect(settings().cloudSyncError).toBe("");
    expect(cloud.tags).toEqual({ "a-2026-limited-1": "keep" });
  }, 15_000);

  it("reports a failed watchlist check instead of 'no deals', and keeps the found deals", async () => {
    const found = [{ id: "old", cardSlug: "x" }];
    mock.storageData[SETTINGS_KEY] = {
      watchlist: [{ id: "r", kind: "any_first_owner", label: "Any", rarity: "limited", maxPriceCents: 500 }],
      watchlistAlerts: found,
    };
    sorareDown = true;
    const res = await send({ type: "RUN_WATCHLIST_CHECK" });
    expect(res.ok).toBe(false);
    expect(settings().watchlistAlerts).toEqual(found);
  }, 15_000);

  it("marks a scan without quest cards and tries again on the next load", async () => {
    questCardsDown = true;
    const scan = { type: "SCAN_COLLECTIONS", username: "pjampjam", rarity: "limited", currency: "EUR", inSeasonOnly: true };
    expect((await send(scan)).data).toMatchObject({ questCardsFailed: true });
    const reads = questCardReads;
    questCardsDown = false;
    expect((await send(scan)).data).not.toHaveProperty("questCardsFailed");
    expect(reads).toBeGreaterThan(0);
  }, 30_000);

  it("keeps the cutoff reminder for users whose Alerts included it before", async () => {
    mock.storageData[SETTINGS_KEY] = { alertsEnabled: true };
    expect((await send({ type: "GET_SETTINGS" })).data).toMatchObject({ cutoffReminderEnabled: true });
    await send({ type: "SAVE_SETTINGS", settings: { cutoffReminderEnabled: false } });
    expect((await send({ type: "GET_SETTINGS" })).data).toMatchObject({ cutoffReminderEnabled: false });
  });
});
