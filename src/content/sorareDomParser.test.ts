import { describe, expect, it } from "vitest";
import {
  isNbaSorareUrl,
  isOwnCardsOrLineupsRoute,
  parseCollectQuestRowText,
  parseWalletAmount,
  parseWalletButtonText,
} from "./sorareDomParser";

describe("parseWalletAmount", () => {
  it("parses standard US and EU decimal formats", () => {
    expect(parseWalletAmount("12.50")).toBe(12.5);
    expect(parseWalletAmount("12,50")).toBe(12.5);
    expect(parseWalletAmount("0.005")).toBe(0.005);
    expect(parseWalletAmount("0")).toBe(0);
  });

  it("parses thousands separators without misreading them as decimals", () => {
    expect(parseWalletAmount("1,234.56")).toBe(1234.56);
    expect(parseWalletAmount("1.234,56")).toBe(1234.56);
    expect(parseWalletAmount("1 234,56")).toBe(1234.56);
    expect(parseWalletAmount("1\u00a0234.56")).toBe(1234.56);
    expect(parseWalletAmount("1,200")).toBe(1200);
    expect(parseWalletAmount("1,200,000")).toBe(1200000);
  });

  it("rejects non-numeric text", () => {
    expect(parseWalletAmount("")).toBeNull();
    expect(parseWalletAmount("abc")).toBeNull();
    expect(parseWalletAmount("12..50")).toBeNull();
  });
});

describe("parseWalletButtonText", () => {
  it("parses prefix and suffix fiat balances", () => {
    expect(parseWalletButtonText("€1,234.56")).toEqual({
      cashSymbol: "€",
      cashAmount: 1234.56,
    });
    expect(parseWalletButtonText("$1,200")).toEqual({
      cashSymbol: "$",
      cashAmount: 1200,
    });
    expect(parseWalletButtonText("12,50 €")).toEqual({
      cashSymbol: "€",
      cashAmount: 12.5,
    });
    expect(parseWalletButtonText("£ 45.00")).toEqual({
      cashSymbol: "£",
      cashAmount: 45,
    });
  });

  it("parses ETH balances", () => {
    expect(parseWalletButtonText("0.045 ETH")).toEqual({ ethAmount: 0.045 });
    expect(parseWalletButtonText("1,250.5 ETH")).toEqual({ ethAmount: 1250.5 });
  });

  it("returns null for unrelated button text", () => {
    expect(parseWalletButtonText("Market")).toBeNull();
    expect(parseWalletButtonText("785")).toBeNull();
  });
});

describe("isNbaSorareUrl", () => {
  it("accepts NBA section URLs including localized prefixes", () => {
    expect(isNbaSorareUrl("https://sorare.com/nba")).toBe(true);
    expect(isNbaSorareUrl("https://sorare.com/nba/")).toBe(true);
    expect(isNbaSorareUrl("https://sorare.com/nba/play/boards/arena")).toBe(true);
    expect(isNbaSorareUrl("https://sorare.com/nba/market?rarity=limited")).toBe(true);
    expect(isNbaSorareUrl("https://sorare.com/en/nba/series")).toBe(true);
    expect(isNbaSorareUrl("https://sorare.com/fr-fr/nba/craft")).toBe(true);
    expect(isNbaSorareUrl("https://sorare.com/zh-hans/nba/play")).toBe(true);
    expect(isNbaSorareUrl("/nba/market")).toBe(true);
  });

  it("rejects non-NBA Sorare sections, non-Sorare hosts, and unrelated paths", () => {
    expect(isNbaSorareUrl("https://sorare.com/")).toBe(false);
    expect(isNbaSorareUrl("https://sorare.com/football")).toBe(false);
    expect(isNbaSorareUrl("https://sorare.com/football/play")).toBe(false);
    expect(isNbaSorareUrl("https://sorare.com/mlb/market")).toBe(false);
    expect(isNbaSorareUrl("https://sorare.com/en/football/craft")).toBe(false);
    expect(isNbaSorareUrl("https://sorare.com/nba-promo")).toBe(false);
    expect(isNbaSorareUrl("https://sorare.com/club/nba")).toBe(false);
    expect(isNbaSorareUrl("https://example.com/nba/play")).toBe(false);
    expect(isNbaSorareUrl("")).toBe(false);
  });

  it("identifies own gallery and own lineup routes to suppress redundant OWNED overlays", () => {
    expect(isOwnCardsOrLineupsRoute("https://sorare.com/nba/my-cards", "pjampjam")).toBe(true);
    expect(isOwnCardsOrLineupsRoute("https://sorare.com/nba/series/my-cards", "pjampjam")).toBe(true);
    expect(isOwnCardsOrLineupsRoute("https://sorare.com/nba/play", "pjampjam")).toBe(true);
    expect(isOwnCardsOrLineupsRoute("https://sorare.com/nba/series/play", "pjampjam")).toBe(true);
    expect(isOwnCardsOrLineupsRoute("https://sorare.com/nba/club/pjampjam", "pjampjam")).toBe(true);
    expect(isOwnCardsOrLineupsRoute("https://sorare.com/nba/club/otheruser", "pjampjam")).toBe(false);
    expect(isOwnCardsOrLineupsRoute("https://sorare.com/nba/market", "pjampjam")).toBe(false);
    expect(isOwnCardsOrLineupsRoute("https://sorare.com/nba/collections", "pjampjam")).toBe(false);
  });

  it("parses Collect modal rows without confusing Non Playoffs / Playoffs / Conference Finals descriptions", () => {
    const draft = parseCollectQuestRowText("NBA Draft 26' Collect the top 30 from this season's draft. 16 / 18 500");
    const nonPlay = parseCollectQuestRowText(
      "NBA 26' Non Playoffs teams Collect players from teams who did not qualify for the 26' NBA Playoffs. 20 / 35 1,000",
    );
    const play = parseCollectQuestRowText(
      "NBA 26' Playoffs Collect from teams of the 26' Playoffs (26' Conference Finals: excl.) 15 / 25 500",
    );
    const conf = parseCollectQuestRowText(
      "NBA 26' Conference Finals Collect players from OKC, SAS, CLE & NYK. 2 / 10 500",
    );

    expect(draft).toMatchObject({ questId: "draft-26", current: 16, target: 18, rewardEssence: 500 });
    expect(nonPlay).toMatchObject({ questId: "non-playoffs-26", current: 20, target: 35, rewardEssence: 1000 });
    expect(play).toMatchObject({ questId: "playoffs-26", current: 15, target: 25, rewardEssence: 500 });
    expect(conf).toMatchObject({ questId: "conf-finals-26", current: 2, target: 10, rewardEssence: 500 });
  });
});
