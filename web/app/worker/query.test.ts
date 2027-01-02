import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SOLO_BOARD_QUERY } from "../../../src/shared/soloBoardQuery";
import { ALLOWED_QUERIES, checkSorareRequest, SIGNED_IN_ONLY } from "./query";

const ask = (query: string, variables?: unknown) => checkSorareRequest(JSON.stringify({ query, variables }));

describe("questions the website may send to Sorare", () => {
  it("knows every named query of the tool", () => {
    const dir = join(import.meta.dirname, "../../../src/background");
    const names = new Set(
      readdirSync(dir)
        .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
        .flatMap((f) => [...readFileSync(join(dir, f), "utf8").matchAll(/\bquery ([A-Z]\w+)\s*[({]/g)].map((m) => m[1])),
    );
    expect(names.size).toBeGreaterThan(35);
    expect([...names].filter((n) => !ALLOWED_QUERIES.has(n) && !SIGNED_IN_ONLY.includes(n))).toEqual([]);
    expect([...ALLOWED_QUERIES].filter((n) => !names.has(n))).toEqual([]);
  });

  it("passes the tool's own forms on", () => {
    expect(ask("query ExchangeRates { config { exchangeRate { rates } } }")).toMatchObject({ variables: {} });
    expect(ask("\n  query UserCreatedAt($slug: String!) { user(slug: $slug) { createdAt } }", { slug: "a" })?.variables).toEqual({ slug: "a" });
    expect(ask(`query SetGame { anyGame(id: "Game:1 } mutation") { date } }`)).not.toBeNull();
    expect(ask("query RecentFixtures($first: Int!) { so5 { ...F } } fragment F on So5Root { id }")).not.toBeNull();
  });

  it.each([
    ["an unknown name", "query Other { a }"],
    ["a name from Object itself", "query constructor { a }"],
    ["no name", "{ config { id } }"],
    ["a write", "mutation ExchangeRates { a }"],
    ["a write behind a read", "query ExchangeRates { a } mutation X { b }"],
    ["a write behind a comment", "query ExchangeRates { a } # x\nmutation X { b }"],
    ["a second read", "query ExchangeRates { a } query B { b }"],
    ["a second read without a name", "query ExchangeRates { a } { b }"],
    ["an account", "query ExchangeRates { currentUser { slug } }"],
    ["the schema", "query ExchangeRates { __schema { types { name } } }"],
    ["open brackets", "query ExchangeRates { a "],
    ["too many closing brackets", "query ExchangeRates { a } } { b"],
    ["an endless text", 'query ExchangeRates { a(b: "c) { d } }'],
    ["block text", 'query ExchangeRates { a(b: """ " """) { d } }'],
  ])("refuses %s", (_, query) => {
    expect(ask(query)).toBeNull();
  });

  it("lets the own Solo teams through, and only in exactly that text", () => {
    expect(ask(SOLO_BOARD_QUERY, { extra: 1 })).toEqual({ query: SOLO_BOARD_QUERY, variables: {}, own: true });
    expect(ask(`${SOLO_BOARD_QUERY} `)).toBeNull();
    expect(ask(SOLO_BOARD_QUERY.replace("steps {", "steps { rewardConfigs { __typename }"))).toBeNull();
    expect(ask("query SetSoloBoard { currentUser { accountEntries { nodes { id } } } }")).toBeNull();
  });

  it("refuses broken requests", () => {
    for (const body of ["", "[]", "null", "{", '{"query":1}', '{"query":"query ExchangeRates { a }","variables":[1]}']) {
      expect(checkSorareRequest(body)).toBeNull();
    }
  });
});
