import { describe, expect, it } from "vitest";
import {
  detectAdventCooldownFromElements,
  detectPurchaseOrClaimConfirmationText,
  extractBoostPctFromPillText,
  extractBoostPctFromText,
  extractCardSamplePictureUuid,
  isNbaSorareUrl,
  isOwnCardsOrLineupsRoute,
  isTopLevelSiteHeaderElement,
  normalizeSkinEditionToken,
  parseCardPageBalanceText,
  parseCollectQuestRowText,
  parseEssenceDisplayText,
  parseStrictBoostCooldownLabel,
  parseWalletAmount,
  parseWalletButtonText,
  parseXpOrEnergyDisplayText,
  pickCardClickTarget,
  rankLineupCardTileCandidates,
  type CardTileCandidateDescriptor,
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

describe("extractCardSamplePictureUuid & CardTile Identity Resolver", () => {
  it("extracts canonical cardsamplepicture UUID across img src, video poster, and CSS mask-shape", () => {
    const u1 = "https://assets.sorare.com/cardsamplepicture/5b6da080-f83f-4ee9-a424-32b1c87a1787/picture/tinified-e0616e5bf54c506917245e5887474a89.png";
    const u2 = "https://assets.sorare.com/image-resize/cardsamplepicture/6d0bb6de-f278-4450-bb78-d674d43f6c03/picture/tinified-e7ce701a52e48fd9ba9bbb6e1abde1ac.png?width=320";
    const mask = "--mask-shape: url(https://assets.sorare.com/image-resize/cardsamplepicture/67572e89-d10e-4920-89a3-41c1c1ced5e0/picture/tinified-e66a819c6e2896328eb506f8a264eeaf.png?width=320);";

    expect(extractCardSamplePictureUuid(u1)).toBe("5b6da080-f83f-4ee9-a424-32b1c87a1787");
    expect(extractCardSamplePictureUuid(u2)).toBe("6d0bb6de-f278-4450-bb78-d674d43f6c03");
    expect(extractCardSamplePictureUuid(mask)).toBe("67572e89-d10e-4920-89a3-41c1c1ced5e0");
    expect(extractCardSamplePictureUuid("not-a-card-url")).toBeNull();

    expect(extractBoostPctFromText("29\n+10\nGSW\nMEM")).toBe(10);
    expect(extractBoostPctFromText("+20%")).toBe(20);
    expect(extractBoostPctFromText("+0")).toBe(0);

    expect(normalizeSkinEditionToken("FULL_ART")).toBe("full_art");
    expect(normalizeSkinEditionToken("divination_shiny_four_suits")).toBe("four_suits");
    expect(normalizeSkinEditionToken("divination_holo_eclipse")).toBe("eclipse");
  });

  it("matches <video> Holo (Brandin Podziemski), +20% Franz Wagner Prophecy, Four Suits, Full Art & Legendary while rejecting wrong copies fail-closed", () => {
    const tiles: CardTileCandidateDescriptor[] = [
      {
        index: 0,
        nameText: "Brandon Miller - common",
        pictureUuids: ["afdf4731-5e16-4ed9-b14c-689a8b09afd4"],
        skin: "shiny",
        boostPct: 5,
      },
      {
        // Live bug: Holo video tile has NO player name in DOM at all, only cardsamplepicture UUID!
        index: 1,
        nameText: "29 +10 GSW MEM Tue 03:00 29 +4",
        pictureUuids: ["5b6da080-f83f-4ee9-a424-32b1c87a1787"],
        skin: "holo",
        boostPct: 10,
      },
      {
        index: 2,
        cardSlug: "tyrese-maxey-20001104-2026-common-std",
        nameText: "Tyrese Maxey - common +0",
        pictureUuids: ["92eb365a-1111-4444-8888-111111111111"],
        skin: "standard",
        boostPct: 0,
      },
      {
        index: 3,
        nameText: "Tyrese Maxey +10",
        pictureUuids: ["67572e89-d10e-4920-89a3-41c1c1ced5e0"],
        skin: "holo",
        boostPct: 10,
      },
      {
        // Franz Wagner Prophecy Fulfilled (+20%, video poster UUID only)
        index: 4,
        nameText: "38 +20 ORL DAL +2",
        pictureUuids: ["6d0bb6de-f278-4450-bb78-d674d43f6c03"],
        skin: "holo",
        boostPct: 20,
      },
    ];

    // 1. Brandin Podziemski Holo <video> matched by UUID even with zero DOM player name
    const podz = rankLineupCardTileCandidates(tiles, {
      cardSlug: "brandin-podziemski-20030225-2026-common-holo",
      playerName: "Brandin Podziemski",
      pictureUrl: "https://assets.sorare.com/cardsamplepicture/5b6da080-f83f-4ee9-a424-32b1c87a1787/picture/tinified-e0616e5bf54c506917245e5887474a89.png",
      cardEdition: "divination_holo_base",
      powerMultiplier: 1.1,
      rarity: "common",
    });
    expect(podz?.index).toBe(1);

    // 2. Tyrese Maxey Holo +10% picks idx 3, NEVER idx 2 Standard +0%
    const maxeyHolo = rankLineupCardTileCandidates(tiles, {
      cardSlug: "tyrese-maxey-20001104-2026-common-11c75af7",
      playerName: "Tyrese Maxey",
      pictureUrl: "https://assets.sorare.com/cardsamplepicture/67572e89-d10e-4920-89a3-41c1c1ced5e0/picture/tinified-e66a819c6e2896328eb506f8a264eeaf.png",
      cardEdition: "divination_holo_base",
      powerMultiplier: 1.1,
      rarity: "common",
    });
    expect(maxeyHolo?.index).toBe(3);

    // 3. Even if Holo tile is missing, fail-closed NEVER picks Standard +0% when Holo +10% was asked!
    const missingHolo = rankLineupCardTileCandidates([tiles[2]], {
      cardSlug: "tyrese-maxey-20001104-2026-common-11c75af7",
      playerName: "Tyrese Maxey",
      cardEdition: "divination_holo_base",
      powerMultiplier: 1.1,
      rarity: "common",
    });
    expect(missingHolo).toBeNull();

    // 4. Franz Wagner +20% Prophecy card matched cleanly by UUID
    const franz = rankLineupCardTileCandidates(tiles, {
      cardSlug: "franz-wagner-20010827-2026-common-7bf713ae",
      playerName: "Franz Wagner",
      pictureUrl: "https://assets.sorare.com/cardsamplepicture/6d0bb6de-f278-4450-bb78-d674d43f6c03/picture/tinified-e7ce701a52e48fd9ba9bbb6e1abde1ac.png",
      cardEdition: null,
      powerMultiplier: 1.2,
      rarity: "common",
    });
    expect(franz?.index).toBe(4);

    // 5. Four Suits (+15%), Full Art, and Legendary (+30%) + disabled exclusion + wrong-slug rejection
    const specialTiles: CardTileCandidateDescriptor[] = [
      { index: 0, cardSlug: "p-disabled", nameText: "Aaron Gordon", boostPct: 15, skin: "four_suits", disabled: true },
      { index: 1, cardSlug: "p-four-suits", nameText: "Aaron Gordon", boostPct: 15, skin: "four_suits" },
      { index: 2, cardSlug: "p-full-art", nameText: "Aaron Gordon", boostPct: 20, skin: "full_art" },
      { index: 3, cardSlug: "p-legendary", nameText: "Aaron Gordon", boostPct: 30, skin: "legendary" },
    ];
    expect(
      rankLineupCardTileCandidates(specialTiles, {
        cardSlug: "aaron-gordon-wrong-slug",
        playerName: "Aaron Gordon",
        cardEdition: "divination_shiny_four_suits",
        powerMultiplier: 1.15,
      }),
    ).toBeNull();
    expect(
      rankLineupCardTileCandidates(specialTiles, {
        playerName: "Aaron Gordon",
        cardEdition: "divination_shiny_four_suits",
        powerMultiplier: 1.15,
      })?.index,
    ).toBe(1);
    expect(
      rankLineupCardTileCandidates(specialTiles, {
        playerName: "Aaron Gordon",
        cardEdition: "FULL_ART",
        powerMultiplier: 1.2,
      })?.index,
    ).toBe(2);
    expect(
      rankLineupCardTileCandidates(specialTiles, {
        playerName: "Aaron Gordon",
        cardEdition: "divination_legendary_base",
        powerMultiplier: 1.3,
      })?.index,
    ).toBe(3);

    // 6. pickCardClickTarget skips <a> card links, footer stats & Rotowire dialogs
    expect(
      pickCardClickTarget([
        { tagName: "A", text: "View", width: 130, height: 210, href: "/nba/cards/abc", isJamAssist: false },
        { tagName: "BUTTON", text: "29 +10 GSW", width: 120, height: 45, isFooterStats: true, isJamAssist: false },
        { tagName: "BUTTON", text: "29 +4", width: 55, height: 20, isDialogTrigger: true, isJamAssist: false },
        { tagName: "BUTTON", text: "", width: 129, height: 209, hasCardMedia: true, isJamAssist: false },
      ]),
    ).toBe(3);

    // 7. exp8: Punctuated initials ("P.J. Washington"), stacked interchangeable Common UUIDs,
    //    strict boost pill parser (+4 delta rejection), & split-pane /compose-team header allowance
    expect(extractCardSamplePictureUuid("https://assets.sorare.com/card/12345678-abcd-ef01-2345-6789abcdef01/picture/tinified.png")).toBe(
      "12345678-abcd-ef01-2345-6789abcdef01",
    );
    expect(
      rankLineupCardTileCandidates(
        [
          { index: 0, cardSlug: "pj-washington-2025-limited-1", nameText: "P.J. Washington", seasonYear: 2025 },
        ],
        { playerName: "P.J. Washington", cardSlug: "pj-washington-2025-limited-1", seasonYear: 2025 },
      )?.index,
    ).toBe(0);
    // Stacked Common copies (different serial slug, exact same artwork UUID & boost) match cleanly
    expect(
      rankLineupCardTileCandidates(
        [
          {
            index: 0,
            cardSlug: "brandin-podziemski-2025-common-999",
            pictureUuids: ["99887766-1111-4111-8111-222233334444"],
            boostPct: 10,
            skin: "holo",
          },
        ],
        {
          cardSlug: "brandin-podziemski-2025-common-111",
          playerName: "Brandin Podziemski",
          rarity: "common",
          pictureUrl: "https://assets.sorare.com/cardsamplepicture/99887766-1111-4111-8111-222233334444/picture.png",
          cardEdition: "divination_holo_base",
          powerMultiplier: 1.1,
        },
      )?.index,
    ).toBe(0);

    expect(extractBoostPctFromPillText("+0")).toBe(0);
    expect(extractBoostPctFromPillText("+15%")).toBe(15);
    expect(extractBoostPctFromPillText("+20")).toBe(20);
    expect(extractBoostPctFromPillText("+4")).toBeNull();
    expect(extractBoostPctFromPillText("29 +4")).toBeNull();

    expect(
      isTopLevelSiteHeaderElement(
        {
          closest: () => null,
          querySelector: (sel) => (sel.includes("nav") ? ({} as Element) : null),
          getBoundingClientRect: () => ({ top: 0, width: 1200, height: 64 }),
        },
        1200,
      ),
    ).toBe(true);
    // Right-pane sticky picker header inside /compose-team must NOT be treated as global site nav
    expect(
      isTopLevelSiteHeaderElement(
        {
          closest: () => null,
          querySelector: () => null,
          getBoundingClientRect: () => ({ top: 64, width: 620, height: 72 }),
        },
        1200,
      ),
    ).toBe(false);
  });

  it("parses exact and compact Essence displays, purchase/claim toasts, and Advent cooldowns", () => {
    expect(parseEssenceDisplayText("937")).toEqual({ value: 937, isApproximate: false });
    expect(parseEssenceDisplayText("1,147")).toEqual({ value: 1147, isApproximate: false });
    expect(parseEssenceDisplayText("1.1K")).toEqual({ value: 1100, isApproximate: true });
    expect(parseEssenceDisplayText("1.15K")).toEqual({ value: 1150, isApproximate: true });
    expect(parseEssenceDisplayText("2k")).toEqual({ value: 2000, isApproximate: true });
    expect(parseEssenceDisplayText("18/20")).toBeNull();
    expect(parseEssenceDisplayText("€12")).toBeNull();
    expect(parseEssenceDisplayText("0.05 ETH")).toBeNull();

    expect(parseXpOrEnergyDisplayText("125")).toEqual({ value: 125, isApproximate: false });
    expect(parseXpOrEnergyDisplayText("1,250 XP")).toEqual({ value: 1250, isApproximate: false });
    expect(parseXpOrEnergyDisplayText("1.2K")).toEqual({ value: 1200, isApproximate: true });
    expect(parseXpOrEnergyDisplayText("€0.07")).toBeNull();
    expect(parseXpOrEnergyDisplayText("0 SOL")).toBeNull();
    expect(parseXpOrEnergyDisplayText("18h 4m")).toBeNull();

    expect(detectPurchaseOrClaimConfirmationText("Purchase successful! Card added to your gallery.")).toBe("purchase");
    expect(detectPurchaseOrClaimConfirmationText("Milestone completed - you earned +500 Essence!")).toBe("claim");
    expect(detectPurchaseOrClaimConfirmationText("Boost applied - level up!")).toBe("claim");
    expect(detectPurchaseOrClaimConfirmationText("Next Game Week starts in 1d 12h")).toBeNull();

    expect(
      detectAdventCooldownFromElements([
        { text: "GW17 cutoff 1d 12h", ariaLabel: "GW cutoff" },
        { text: "Advent Calendar · 18H 04M", href: "/nba/advent" },
      ]),
    ).toEqual({ claimedToday: true, cooldownLabel: "18h 04m" });

    expect(
      detectAdventCooldownFromElements([
        { text: "December Calendar · Come back tomorrow", testId: "advent-card" },
      ]),
    ).toEqual({ claimedToday: true, cooldownLabel: null });

    expect(
      detectAdventCooldownFromElements([
        { text: "Daily reset 19h 51m", ariaLabel: "Daily reset" },
      ]),
    ).toBeNull();
  });

  it("strictly parses standalone boost cooldown labels and rejects concatenated balance strings", () => {
    expect(parseStrictBoostCooldownLabel("23h 59m")).toEqual({
      label: "23h 59m",
      durationMs: (23 * 60 + 59) * 60_000,
    });
    expect(parseStrictBoostCooldownLabel("6d 23h")).toEqual({
      label: "6d 23h",
      durationMs: (6 * 24 + 23) * 3_600_000,
    });
    expect(parseStrictBoostCooldownLabel("14d")).toEqual({
      label: "14d",
      durationMs: 14 * 86_400_000,
    });
    expect(parseStrictBoostCooldownLabel("45m")).toEqual({
      label: "45m",
      durationMs: 45 * 60_000,
    });

    // Reject corrupted strings seen on live Sorare card pages
    expect(parseStrictBoostCooldownLabel("Balance: 1,09723h 59m")).toBeNull();
    expect(parseStrictBoostCooldownLabel("09723h 59m")).toBeNull();
    expect(parseStrictBoostCooldownLabel("3826d 23h")).toBeNull();
    expect(parseStrictBoostCooldownLabel("6432d 20h")).toBeNull();
    expect(parseStrictBoostCooldownLabel("12523h 59m")).toBeNull();
    expect(parseStrictBoostCooldownLabel("40d")).toBeNull();

    // Exact card-page XP balance parser
    expect(parseCardPageBalanceText("Balance: 1,097")).toBe(1097);
    expect(parseCardPageBalanceText("Balance: 420")).toBe(420);
    expect(parseCardPageBalanceText("Balance: 1,097 23h 59m")).toBeNull();
    expect(parseCardPageBalanceText("1.1K")).toBeNull();
  });
});
