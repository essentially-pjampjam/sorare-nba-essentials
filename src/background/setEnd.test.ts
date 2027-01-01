import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadSetEnd, readSetCollectFromPage, SET_COLLECT_KEY } from "./setEnd";
import { fetchActiveSets } from "./setPlayCalls";

const NOW = Date.parse("2027-01-01T08:00:00Z");
const END = "2027-01-07T03:00:00Z";
let store: Record<string, unknown>;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  store = {};
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: async (k: string) => (k in store ? { [k]: store[k] } : {}),
        set: async (v: Record<string, unknown>) => void Object.assign(store, v),
        remove: async (k: string) => void delete store[k],
      },
    },
  });
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ events: [] })));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ref = (id: string) => ({ __ref: id });
const task = (over: Record<string, unknown>) => ({
  __typename: "CardsCountTargetTask",
  taskConfigSlug: "nba-no_periodic-collection-x",
  aasmState: "READY",
  cardSet: ref("Set"),
  ...over,
});
function page(extra: Record<string, unknown> = {}) {
  vi.stubGlobal("window", {
    __APOLLO_CLIENT__: {
      cache: {
        extract: () => ({
          Me: { __typename: "CurrentUser", slug: "Tester" },
          Set: { __typename: "CardSet", slug: "next-set", endDate: "2027-01-07T15:00:00Z" },
          Gem: { __typename: "InGameCurrencyRewardConfig", currency: "COMMON_GEM", amount: 25 },
          Pack: { __typename: "CardPacksRewardConfig" },
          Shards: { __typename: "CardShardRewardConfig", quantity: 2500, cardSet: null },
          CardA: { anyTeam: ref("Spurs") },
          CardB: { anyTeam: ref("Spurs") },
          Spurs: { slug: "san-antonio-spurs" },
          West: task({
            title: "Collect Top 4 West Conf",
            progress: 58,
            target: 60,
            rewardConfigs: [ref("Gem")],
            'myRelatedCards({"first":10})': { nodes: [ref("CardA"), ref("CardB")] },
          }),
          Teams: task({ __typename: "CompleteCollectionsCountTargetTask", title: "Complete Collections", progress: 13, target: 18, rewardConfigs: [ref("Pack")] }),
          Legend: task({ title: "Collect Legendary Cards", progress: 0, target: 1, rewardConfigs: [ref("Shards")] }),
          Claimed: task({ title: "Collect Players", aasmState: "CLAIMED", progress: 402, target: 402 }),
          Step: task({ title: "", progress: 18, target: 18 }),
          Football: task({ title: "Collect Goalkeepers", taskConfigSlug: "football-x", progress: 1, target: 2 }),
          ...extra,
        }),
      },
    },
  });
}

describe("Collect missions on Sorare's page", () => {
  it("reads open NBA missions with reward and teams", () => {
    page();
    const read = readSetCollectFromPage();
    expect(read).toMatchObject({ user: "tester", setSlug: "next-set", closesAt: "2027-01-07T15:00:00Z" });
    expect(read?.tasks).toEqual([
      { title: "Collect Top 4 West Conf", counts: "cards", progress: 58, target: 60, reward: { kind: "gems", amount: 25 }, sampleTeams: ["san-antonio-spurs"] },
      { title: "Complete Collections", counts: "teams", progress: 13, target: 18, reward: { kind: "pack", amount: 1 }, sampleTeams: [] },
      { title: "Collect Legendary Cards", counts: "cards", progress: 0, target: 1, reward: { kind: "limited_essence", amount: 2500 }, sampleTeams: [] },
    ]);
  });
});

describe("End of the running Set", () => {
  const client = (sets: Array<{ slug: string; lastGameDate: string | null }>) =>
    ({ postGraphQL: async () => ({ cardSets: { nodes: sets } }) }) as unknown as Parameters<typeof loadSetEnd>[0];

  it("has a plan for a Set of any name, with the missions of this manager only", async () => {
    store[SET_COLLECT_KEY] = { user: "tester", setSlug: "next-set", closesAt: null, tasks: [], readAt: NOW };
    const sets = [{ slug: "next-set", lastGameDate: END }];
    expect(await loadSetEnd(client(sets), "Tester")).toMatchObject({ setSlug: "next-set", tasks: [] });
    expect((await loadSetEnd(client(sets), "someone"))?.tasks).toBeNull();
  });

  it("drops the missions of the old Set and shows nothing early or between Sets", async () => {
    store[SET_COLLECT_KEY] = { user: "tester", setSlug: "old-set", closesAt: null, tasks: [], readAt: NOW };
    expect((await loadSetEnd(client([{ slug: "next-set", lastGameDate: END }]), "tester"))?.tasks).toBeNull();
    store = {};
    expect(await loadSetEnd(client([{ slug: "next-set", lastGameDate: "2027-03-07T03:00:00Z" }]), "tester")).toBeNull();
    store = {};
    expect(await loadSetEnd(client([]), "tester")).toBeNull();
  });

  it("is gone once Sorare has closed the Set", async () => {
    const sets = [{ slug: "next-set", lastGameDate: END }];
    const collect = (closesAt: string | null) => ({ user: "tester", setSlug: "next-set", closesAt, tasks: [], readAt: NOW });
    const hoursAfter = (h: number) => Date.parse(END) + h * 3_600_000;
    vi.setSystemTime(hoursAfter(11));
    store = { [SET_COLLECT_KEY]: collect(null) };
    expect(await loadSetEnd(client(sets), "tester")).not.toBeNull();
    store = { [SET_COLLECT_KEY]: collect(new Date(hoursAfter(10)).toISOString()) };
    expect(await loadSetEnd(client(sets), "tester")).toBeNull();
    vi.setSystemTime(hoursAfter(13));
    store = {};
    expect(await loadSetEnd(client(sets), "tester")).toBeNull();
  });

  it("asks for the running Set again soon after the old one ended", async () => {
    const answers = [
      [{ slug: "old-set", lastGameDate: "2027-01-01T03:00:00Z" }],
      [{ slug: "next-set", lastGameDate: null }],
    ];
    const ask = async () => ({ cardSets: { nodes: answers.shift()! } });
    expect((await fetchActiveSets(ask))[0].slug).toBe("old-set");
    vi.setSystemTime(NOW + 11 * 60_000);
    expect((await fetchActiveSets(ask))[0].slug).toBe("next-set");
  });
});
