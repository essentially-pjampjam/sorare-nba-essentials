/**
 * Lightweight content script on sorare.com:
 * 1. Detects the viewed/logged-in Sorare username and Craft pages across SPA navigations.
 * 2. Injects a Liquid Glass bottom-right launcher pill displaying the user's logo.png.
 * 3. Supports optional auto-open on Craft / Sorare pages on first user gesture.
 * Imports only ./sorareDomParser (inlined by Rollup into a classic zero-import/zero-export IIFE).
 */
import { setLiveGameRules, type GameRules } from "../shared/gameRules";
import {
  buildLiveCraftHudMetaView,
  CARD_OVERLAY_STYLES_CSS,
  classifySorareContext as classifyContextFromUrl,
  computeTopBarDockPlacement,
  detectAdventCooldownFromElements,
  detectPurchaseOrClaimConfirmationText,
  extractBoostBonusPctFromText,
  extractBoostPctFromPillText,
  extractBoostPctFromText,
  extractCardSamplePictureUuid,
  extractCardSlugFromTextOrHref,
  extractOpenLineupsFromDocument,
  extractPlayerSlugFromHref,
  extractScrapEssenceFromTileText,
  formatHudPostPickVerdictLine,
  isCardDetailLocation,
  isCraftRoute as isCraftRouteUrl,
  isGlobalSiteSearchInput,
  isNbaSorareUrl,
  isOwnCardsOrLineupsRoute,
  isPartialLineupPage,
  isPerCardScrapSelectButtonText,
  isSafeScrapTileMetadata,
  isScrapConfirmationButtonText,
  isScrapFooterEssenceButtonText,
  isScrapSelectionBarText,
  isTopLevelSiteHeaderElement,
  isValidContentCardSlug,
  normalizeNameForMatch,
  normalizeSkinEditionToken,
  parseCardPageBalanceText,
  parseCollectQuestRowText,
  parseEssenceDisplayText,
  parseStrictBoostCooldownLabel,
  parseWalletButtonText,
  parseXpOrEnergyDisplayText,
  pickCardClickTarget,
  rankLineupCardTileCandidates,
  shouldHideUnselectedScrapCards,
  shouldTreatAncestorAsScrapConfirmBar,
  type CardTileCandidateDescriptor,
  type DomDetectedLineup,
  type RectBoxLike,
} from "./sorareDomParser";
import {
  buildDailyChecklistItems,
  DAILY_MANUAL_STORAGE_KEY,
  lastDailyResetMs,
  toggleManualCompletion,
  type DailyManualCompletionState,
} from "../calculators/dailyChecklistMath";
import type {
  LiveCollectQuestProgress,
  LiveCraftOverlayPayload,
  LiveCraftSlotAnalysis,
  PickerMissionsByMode,
  Rarity,
  ScrapTargetPlayer,
  SetShopStatus,
} from "../shared/types";

(() => {
  const RESERVED_SEGMENTS = new Set([
    "nba",
    "football",
    "mlb",
    "baseball",
    "market",
    "cards",
    "club",
    "my-club",
    "play",
    "rewards",
    "lobby",
    "invite",
    "settings",
    "help",
    "terms",
    "privacy",
    "auth",
    "login",
    "signup",
    "craft",
    "card-factory",
    "essence",
    "collections",
    "common",
    "limited",
    "rare",
    "super-rare",
    "super_rare",
    "unique",
    "custom",
    "lineups",
    "pro",
    "set",
    "arcade",
    "series",
    "squad",
    "boards",
    "cash",
    "prev",
    "ongoing",
    "leaderboards",
    "gameplay",
    "daily",
    "following",
    "search",
    "my-cards",
    "my-sorare",
    "scores",
    "missions",
    "arena",
    "classic",
    "divination",
    "rookie",
    "special",
    "all",
    "packs",
    "vault",
    "shop",
    "notifications",
  ]);

  let lastSentUser = "";
  let lastCraftState: boolean | null = null;
  let lastSentEssenceSig = "";
  let lastSentCollectSig = "";
  let lastSentWalletSig = "";
  let lastSentCooldownSig = "";
  let lastSentLineupsSig = "";
  let lastPurchaseOrClaimSig = "";
  let lastPurchaseOrClaimAt = 0;
  let lastSentAdventSig = "";
  let followUpEssenceSyncTimer: number | null = null;
  let currentDetected: string | null = null;
  let currentRouteKind: "craft" | "quests" | "lineups" | "collections" | "market" | "general" = "general";
  let badgeSubEl: HTMLElement | null = null;
  let pillEl: HTMLButtonElement | null = null;
  let autoOpenedThisRoute = false;
  let decoratingBusy = false;
  let redecoratePending = false;
  let clearBeforeRedecorate = false;
  let publicGalleryTagsUser = "";
  let publicGalleryTagsMap: Record<string, string> = {};
  let lastHref = window.location.href;
  let lastPathname = window.location.pathname;
  let observerTimer: number | null = null;
  let essenceObserverTimer: number | null = null;
  let lastAccountStateSyncAt = 0;
  let activeHighlightedTile: HTMLElement | null = null;
  let activeHighlightTimer: number | null = null;
  let craftOverlayPayload: LiveCraftOverlayPayload | null = null;
  let craftOverlayCollapsed = false;
  let craftOverlayFocusedSlot: number | null = null;
  let craftOverlayPos: { left: number; top: number } | null = null;
  let craftOverlayDockedLeft = false;
  let craftOverlayPollInFlight = false;
  let lastCraftPollAt = 0;
  let lastCraftPayloadSig = "";
  let lastCraftOverlayRarity: Rarity | null = null;
  let craftBadgeRafId: number | null = null;
  let craftMoveAnnounceTimer: number | null = null;
  let craftCountdownTimer: number | null = null;
  let craftClickPollTimer: number | null = null;
  let craftHudHostEl: HTMLDivElement | null = null;
  let craftHudShadowRoot: ShadowRoot | null = null;
  let craftBadgeHostEl: HTMLDivElement | null = null;
  let craftBadgeShadowRoot: ShadowRoot | null = null;
  let craftOverlayDragging = false;
  let craftRenderDeferredDuringDrag = false;
  let craftRuledOutOpenPref: boolean | null = null;
  let craftCluesOpenPref = false;

  function isValidUserSlug(raw: string): boolean {
    const candidate = raw.trim().toLowerCase();
    return Boolean(
      candidate &&
      !RESERVED_SEGMENTS.has(candidate) &&
      /^[a-z0-9_-]{2,40}$/i.test(candidate),
    );
  }

  function isCraftRoute(href: string = window.location.href): boolean {
    return isCraftRouteUrl(href);
  }

  function hasCollectModalOpen(): boolean {
    const dialogs = document.querySelectorAll<HTMLElement>(
      '[role="dialog"], dialog[open], [aria-modal="true"], [data-radix-dialog-content]',
    );
    for (const dlg of dialogs) {
      const text = dlg.textContent || "";
      if (
        /\bcollect\b/i.test(text) &&
        (text.includes("Draft 26") ||
          text.includes("Full Collection") ||
          text.includes("Non Playoffs") ||
          text.includes("Conference Finals"))
      ) {
        return true;
      }
    }
    return false;
  }

  function detectCollectModalRarity(dlg: HTMLElement): Rarity {
    const routeRarity = detectRarityFromHrefOrRoute(null, window.location.href);
    if (
      routeRarity === "limited" ||
      routeRarity === "rare" ||
      routeRarity === "super_rare" ||
      routeRarity === "unique"
    ) {
      return routeRarity;
    }
    const sel = dlg
      .querySelector('[aria-selected="true"], [data-state="active"]')
      ?.textContent?.toLowerCase() ?? "";
    if (sel.includes("unique")) return "unique";
    if (sel.includes("super")) return "super_rare";
    if (sel.includes("rare")) return "rare";
    return "limited";
  }

  function detectCollectModalProgress(): LiveCollectQuestProgress | null {
    const dialogs = document.querySelectorAll<HTMLElement>(
      '[role="dialog"], dialog[open], [aria-modal="true"], [data-radix-dialog-content]',
    );
    for (const dlg of dialogs) {
      const text = dlg.textContent || "";
      if (!/\bcollect\b/i.test(text)) continue;
      if (
        !text.includes("Draft 26") &&
        !text.includes("Full Collection") &&
        !text.includes("Non Playoffs")
      ) {
        continue;
      }

      const quests: LiveCollectQuestProgress["quests"] = {};
      const rowNodes = dlg.querySelectorAll<HTMLElement>("button, a, li, div");
      for (const el of rowNodes) {
        const parsed = parseCollectQuestRowText(el.innerText || el.textContent || "");
        if (!parsed) continue;
        const prev = quests[parsed.questId];
        if (
          !prev ||
          parsed.current > prev.current ||
          (parsed.current === prev.current && parsed.target > (prev.target ?? 0))
        ) {
          quests[parsed.questId] = {
            current: parsed.current,
            target: parsed.target,
            ...(parsed.rewardEssence !== undefined ? { rewardEssence: parsed.rewardEssence } : {}),
            label: parsed.label,
          };
        }
      }

      if (Object.keys(quests).length > 0) {
        return {
          quests,
          rarity: detectCollectModalRarity(dlg),
          ...(currentDetected ? { username: currentDetected } : {}),
          syncedAt: Date.now(),
          source: "collect_modal",
        };
      }
    }
    return null;
  }

  function classifySorareContext(
    href: string = window.location.href,
  ): "craft" | "quests" | "lineups" | "collections" | "market" | "general" {
    return classifyContextFromUrl(href, hasCollectModalOpen());
  }

  function detectUsername(): string | null {
    // 1. Primary: Sorare top-right account profile button (`button[aria-haspopup="dialog"] [role="img"][aria-label]`)
    const profileImgs = document.querySelectorAll<HTMLElement>(
      'button[aria-haspopup="dialog"] [role="img"][aria-label], header [role="img"][aria-label]',
    );
    for (const img of profileImgs) {
      const label = (img.getAttribute("aria-label") || "").trim().toLowerCase();
      if (isValidUserSlug(label)) {
        return label;
      }
    }

    // 2. Fallback: explicit /club/<slug>, /u/<slug>, /gallery/<slug> URL path
    const parts = window.location.pathname
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);

    for (let i = 0; i < parts.length; i += 1) {
      const seg = parts[i].toLowerCase();
      if ((seg === "club" || seg === "u" || seg === "gallery") && parts[i + 1]) {
        const candidate = parts[i + 1].toLowerCase();
        if (isValidUserSlug(candidate)) {
          return candidate;
        }
      }
    }

    const links = document.querySelectorAll<HTMLAnchorElement>(
      'a[href*="/club/"], a[href*="/u/"], a[href*="/gallery/"]',
    );
    for (const link of links) {
      try {
        const url = new URL(link.href, window.location.origin);
        const segs = url.pathname.split("/").filter(Boolean);
        for (let i = 0; i < segs.length; i += 1) {
          const s = segs[i].toLowerCase();
          if ((s === "club" || s === "u" || s === "gallery") && segs[i + 1]) {
            const candidate = segs[i + 1].toLowerCase();
            if (isValidUserSlug(candidate)) {
              return candidate;
            }
          }
        }
      } catch {
        // Ignore malformed href
      }
    }

    return null;
  }

  /** Set (Common) pages live under /series/; there the sidebar Essence counter is Set Essence. */
  function isSetModePage(): boolean {
    return /\/series(\/|$)/i.test(location.pathname);
  }

  function detectEssenceBalances(): {
    balances: Record<string, number>;
    approximateKeys: string[];
  } | null {
    const out: Record<string, number> = {};
    const approx = new Set<string>();
    const setMode = isSetModePage();

    // 1. Live bottom-left nav / header collapsed Essence button (gradient SVG + integer / K-compact)
    const navButtons = document.querySelectorAll<HTMLElement>(
      "nav button, aside button, header button",
    );
    for (const btn of navButtons) {
      const hasEssenceIcon = Boolean(
        btn.querySelector('linearGradient[id*="essence" i], path[fill*="green-400" i]'),
      );
      if (!hasEssenceIcon) continue;
      const parsed = parseEssenceDisplayText(btn.textContent || "");
      // Sorare reuses the gradient id `essence-gradient-purple` on BOTH counters (checked live
      // 2026-11-21): the colors tell them apart. Limited Essence is filled with --c-green-400,
      // Set Essence with purple #8567C9. The URL is only a fallback when no color is readable.
      const fills = Array.from(btn.querySelectorAll("stop, path")).map((n) =>
        (n.getAttribute("stop-color") || n.getAttribute("fill") || "").toLowerCase(),
      );
      const green = fills.some((f) => f.includes("green"));
      const purple = fills.some((f) => f === "#8567c9" || f.includes("purple") || f.includes("violet"));
      if (parsed) {
        const key = green ? "limited" : purple ? "common" : setMode ? "common" : "limited";
        if (out[key] === undefined) {
          out[key] = parsed.value;
          if (parsed.isApproximate) approx.add(key);
        }
      }
    }

    // 2. Explicit craft/aria-labeled essence counters (sidebar expanded/collapsed, header, or testids)
    const candidates = document.querySelectorAll<HTMLElement>(
      'nav a[href*="/craft"], nav a[href*="/card-factory"], nav a[href*="/nba/essence"], aside a[href*="/craft"], aside a[href*="/nba/essence"], header a[href*="/craft"], header a[href*="/nba/essence"], header button, [aria-label*="essence" i], [data-testid*="essence" i], [title*="essence" i]',
    );
    for (const el of candidates) {
      const label = (
        el.getAttribute("aria-label") ||
        el.getAttribute("title") ||
        el.getAttribute("href") ||
        el.getAttribute("data-testid") ||
        ""
      ).toLowerCase();
      if (!label.includes("essence") && !label.includes("craft")) continue;
      const parsed = parseEssenceDisplayText(el.textContent || "");
      if (!parsed) continue;

      let targetKey: string | null = null;
      if (label.includes("unique")) {
        targetKey = "unique";
      } else if (label.includes("super")) {
        targetKey = "super_rare";
      } else if (label.includes("rare")) {
        targetKey = "rare";
      } else if (label.includes("limited")) {
        if (out.limited === undefined) targetKey = "limited";
      } else if (label.includes("essence") || label.includes("craft")) {
        const key = setMode ? "common" : "limited";
        if (out[key] === undefined) targetKey = key;
      }
      if (targetKey) {
        out[targetKey] = parsed.value;
        if (parsed.isApproximate) approx.add(targetKey);
        else approx.delete(targetKey);
      }
    }
    return Object.keys(out).length > 0
      ? { balances: out, approximateKeys: Array.from(approx) }
      : null;
  }

  function detectWalletBalances(): {
    cashAmount: number | null;
    cashSymbol: string | null;
    ethAmount: number | null;
    cluesCount: number | null;
    energyAmount: number | null;
    energyApproximate?: boolean;
    gemsAmount: number | null;
  } | null {
    let cashAmount: number | null = null;
    let cashSymbol: string | null = null;
    let ethAmount: number | null = null;
    let cluesCount: number | null = null;
    let energyAmount: number | null = null;
    let energyApproximate = false;
    let gemsAmount: number | null = null;

    const recordEnergyParsed = (parsed: { value: number; isApproximate: boolean } | null): void => {
      if (!parsed) return;
      if (energyAmount === null || (!parsed.isApproximate && energyApproximate)) {
        energyAmount = parsed.value;
        energyApproximate = parsed.isApproximate;
      }
    };

    const setMode = isSetModePage();
    let proEssenceBtn: HTMLElement | null = null;

    const buttons = document.querySelectorAll<HTMLElement>(
      "nav button, aside button, header button, nav a, aside a, header a",
    );
    for (const btn of buttons) {
      const text = (btn.textContent || "").replace(/[\u00a0\u202f]/g, " ").trim();
      if (!text) continue;

      if (btn.querySelector('linearGradient[id*="boost" i]')) {
        const clueMatch = text.replace(/[\s,]+/g, "").match(/^(\d{1,4})$/);
        if (clueMatch) {
          cluesCount = Number(clueMatch[1]);
        }
      }

      const isEssenceCounterBtn = Boolean(
        btn.querySelector('linearGradient[id*="essence" i], path[fill*="green-400" i]'),
      );
      if (isEssenceCounterBtn && !setMode && !proEssenceBtn) {
        proEssenceBtn = btn;
      }

      const hrefAttr = btn.getAttribute("href") || "";
      const ariaTitle = `${btn.getAttribute("aria-label") || ""} ${btn.getAttribute("title") || ""} ${btn.getAttribute("data-testid") || ""}`;
      const hasGemSvg = Boolean(
        btn.querySelector(
          'linearGradient[id*="gem" i], svg[class*="gem" i], path[fill*="#22c55e" i], path[fill*="#10b981" i], path[fill*="#34d399" i], path[fill*="#16a34a" i], path[fill*="#4ade80" i], path[fill*="#059669" i], path[fill*="#60a5fa" i]',
        ) ||
          /\bgems?\b/i.test(ariaTitle) ||
          /\/gems?\b/i.test(hrefAttr),
      );
      if (hasGemSvg && setMode) {
        const gemMatch = text.replace(/[\s,]+/g, "").match(/^(\d{1,6})(?:\s*gems?)?$/i);
        if (gemMatch) {
          const gVal = Number(gemMatch[1]);
          if (Number.isFinite(gVal) && gVal >= 0 && gVal <= 1_000_000) {
            gemsAmount = gVal;
          }
        }
      }
      const hasEnergySvg =
        !(setMode && hasGemSvg) &&
        !isEssenceCounterBtn &&
        Boolean(
          btn.querySelector(
            'linearGradient[id*="energy" i], linearGradient[id*="lightning" i], linearGradient[id*="bolt" i], linearGradient[id*="teal" i], linearGradient[id*="cyan" i], linearGradient[id*="xp" i], path[fill*="#22c55e" i], path[fill*="#10b981" i], path[fill*="#34d399" i], path[fill*="#06b6d4" i], path[fill*="#22d3ee" i], path[fill*="#2dd4bf" i], path[fill*="#14b8a6" i], path[fill*="teal" i], path[fill*="cyan" i], path[fill*="emerald" i], path[fill*="mint" i], path[stroke*="#22c55e" i], path[stroke*="#22d3ee" i], svg[class*="energy" i], svg[class*="xp" i], svg[data-icon*="bolt" i], svg[data-icon*="zap" i], svg[data-icon*="lightning" i]',
          ),
        );
      if (
        !isEssenceCounterBtn &&
        (hasEnergySvg ||
          /\/(energy|xp)\b/i.test(hrefAttr) ||
          /(energy|xp\s*reserve)/i.test(ariaTitle))
      ) {
        recordEnergyParsed(parseXpOrEnergyDisplayText(text));
      }

      const parsed = parseWalletButtonText(text);
      if (parsed?.cashAmount !== undefined && parsed.cashSymbol) {
        cashSymbol = parsed.cashSymbol;
        cashAmount = parsed.cashAmount;
        continue;
      }
      if (parsed?.ethAmount !== undefined) {
        ethAmount = parsed.ethAmount;
      }
    }

    // Pro sidebar paired counter fallback: bottom-left Sorare wallet pairs Essence + XP Reserve side-by-side
    if (energyAmount === null && !setMode && proEssenceBtn) {
      let rowContainer: HTMLElement | null = proEssenceBtn.parentElement;
      if (rowContainer && rowContainer.querySelectorAll("button, a").length <= 1) {
        rowContainer = rowContainer.parentElement;
      }
      if (rowContainer) {
        const siblings = Array.from(rowContainer.querySelectorAll<HTMLElement>("button, a"));
        if (siblings.length >= 2 && siblings.length <= 4) {
          for (const sib of siblings) {
            if (sib === proEssenceBtn) continue;
            if (sib.querySelector('linearGradient[id*="essence" i], path[fill*="green-400" i]')) {
              continue;
            }
            const sibText = (sib.textContent || "").replace(/[\u00a0\u202f]/g, " ").trim();
            if (!sibText || parseWalletButtonText(sibText)) continue;
            if (/\b(sol|eth|deposit|gem|gems|clue|clues)\b/i.test(sibText)) continue;
            const parsedXp = parseXpOrEnergyDisplayText(sibText);
            if (parsedXp) {
              recordEnergyParsed(parsedXp);
              break;
            }
          }
        }
      }
    }

    // Exact card-page XP reserve pill ("Balance: 1,097") overrides rounded sidebar displays like "1.1K".
    if (isCardDetailLocation(window.location.pathname, window.location.search)) {
      const balanceRoots = document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"], main');
      for (const root of balanceRoots) {
        const pills = root.querySelectorAll<HTMLElement>("button, div, span, p");
        for (const el of pills) {
          if (el.children.length > 2) continue;
          const raw = (el.textContent || "").replace(/[\u00a0\u202f\s]+/g, " ").trim();
          if (!raw || raw.length > 32) continue;
          const exactBalance = parseCardPageBalanceText(raw);
          if (exactBalance === null) continue;
          const ctxTxt = (
            el.parentElement?.parentElement?.textContent ||
            el.parentElement?.textContent ||
            ""
          ).toLowerCase();
          if (/(level|xp|boost|cooldown|balance)/i.test(ctxTxt)) {
            recordEnergyParsed({ value: exactBalance, isApproximate: false });
            break;
          }
        }
        if (energyAmount !== null && !energyApproximate) break;
      }
    }

    if (energyAmount === null || energyApproximate) {
      const energyNodes = document.querySelectorAll<HTMLElement>(
        'a[href*="/energy" i], a[href*="/xp" i], [aria-label*="energy" i], [aria-label*="xp" i], [data-testid*="energy" i], [data-testid*="xp" i], [title*="energy" i], [title*="xp" i]',
      );
      for (const el of energyNodes) {
        const raw = (el.textContent || "").replace(/[\u00a0\u202f]/g, " ").trim();
        const parsed = parseXpOrEnergyDisplayText(raw);
        if (parsed) {
          recordEnergyParsed(parsed);
          if (!energyApproximate) break;
        }
      }
    }

    if (energyAmount === null || energyApproximate) {
      const sideContainers = document.querySelectorAll<HTMLElement>('aside, nav, [role="dialog"], main');
      for (const sc of sideContainers) {
        const txt = (sc.textContent || "").replace(/[\u00a0\u202f]/g, " ");
        const m =
          txt.match(/(?:XP\s*RESERVE|AVAILABLE\s*XP|YOUR\s*XP)\s*:?\s*([\d.,]+\s*k?(?:\s*xp)?)/i) ??
          txt.match(/\b([\d.,]+\s*k?)\s*XP\s*available\b/i);
        if (m?.[1]) {
          const parsed = parseXpOrEnergyDisplayText(m[1]);
          if (parsed) {
            recordEnergyParsed(parsed);
            if (!energyApproximate) break;
          }
        }
      }
    }

    if (
      cashAmount === null &&
      ethAmount === null &&
      cluesCount === null &&
      energyAmount === null &&
      gemsAmount === null
    ) {
      return null;
    }
    return {
      cashAmount,
      cashSymbol,
      ethAmount,
      cluesCount,
      energyAmount,
      ...(energyAmount !== null ? { energyApproximate } : {}),
      gemsAmount,
    };
  }

  function detectCardBoostCooldownFromDom(): {
    cardSlug: string;
    cooldownLabel: string;
    expiresAtMs: number;
  } | null {
    const pathMatch = window.location.pathname.match(/\/(?:nba\/)?cards\/([a-z0-9_-]+)/i);
    let querySlug = "";
    try {
      querySlug = (new URLSearchParams(window.location.search).get("card") ?? "").trim().toLowerCase();
    } catch {
      querySlug = "";
    }
    const routeCardSlug = (pathMatch?.[1] ?? querySlug ?? "").toLowerCase();
    const roots = Array.from(
      document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"], main'),
    );
    const searchContainers = roots.length > 0 ? roots : [document.body];
    for (const root of searchContainers) {
      if (!root) continue;
      const candidates = root.querySelectorAll<HTMLElement>("span, div, p, button");
      for (const el of candidates) {
        // Only inspect leaf pills (or icon + text pills) so sibling "Balance: 1,097" never concatenates into the timer.
        if (el.children.length > 1) continue;
        if (el.children.length === 1 && !/^(svg|i|img)$/i.test(el.children[0].tagName)) continue;
        const txt = (el.textContent || "").replace(/[\u00a0\u202f\s]+/g, " ").trim();
        if (!txt || txt.length > 20 || txt.includes(",")) continue;
        const parsed = parseStrictBoostCooldownLabel(txt);
        if (!parsed) continue;
        const parentTxt = (
          el.parentElement?.parentElement?.textContent ||
          el.parentElement?.textContent ||
          ""
        ).toLowerCase();
        if (
          /\b(?:advent|holiday\s*calendar|gw\s*\d+|cutoff|daily\s*reset|starter\s*pack|bronze\s*pack|wntr\s*shuffle)\b/i.test(
            parentTxt,
          )
        ) {
          continue;
        }
        if (
          !parentTxt.includes("xp") &&
          !parentTxt.includes("level") &&
          !parentTxt.includes("boost") &&
          !parentTxt.includes("cooldown") &&
          !parentTxt.includes("balance")
        ) {
          continue;
        }
        const stampedParent = el.closest("[data-jamassist-card-slug], [data-card-slug]");
        const resolvedSlug =
          stampedParent?.getAttribute("data-jamassist-card-slug")?.trim().toLowerCase() ||
          stampedParent?.getAttribute("data-card-slug")?.trim().toLowerCase() ||
          routeCardSlug;
        if (!resolvedSlug) continue;
        return {
          cardSlug: resolvedSlug,
          cooldownLabel: parsed.label,
          expiresAtMs: Date.now() + parsed.durationMs,
        };
      }
    }
    return null;
  }

  function detectOpenLineupsFromDom(): DomDetectedLineup[] {
    return extractOpenLineupsFromDocument(document, window.location.href);
  }

  function isContextValid(): boolean {
    try {
      return Boolean(chrome.runtime?.id);
    } catch {
      return false;
    }
  }

  function updateOverlayUI(): void {
    if (!isContextValid()) {
      if (badgeSubEl) {
        badgeSubEl.textContent = "Updated • Click to refresh";
      }
      return;
    }
    currentRouteKind = classifySorareContext();
    const onCraft = currentRouteKind === "craft";
    if (pillEl) {
      pillEl.classList.toggle("craft-glow", onCraft);
    }
    if (badgeSubEl) {
      if (currentRouteKind === "craft") {
        badgeSubEl.textContent = "Craft Active • Analyze";
      } else if (currentRouteKind === "quests") {
        badgeSubEl.textContent = "Collect Quests • View Cheapest";
      } else if (currentRouteKind === "lineups") {
        badgeSubEl.textContent = currentDetected
          ? `@${currentDetected} • Lineup Helper`
          : "Lineup Helper • Open Wizard";
      } else if (currentRouteKind === "collections") {
        badgeSubEl.textContent = "Collection EV • View Floors";
      } else if (currentRouteKind === "market") {
        badgeSubEl.textContent = "Market Deals • $/L10 & 1ST";
      } else if (currentDetected) {
        badgeSubEl.textContent = `@${currentDetected}`;
      } else {
        badgeSubEl.textContent = "Open Helper";
      }
    }
  }

  function sendEssenceBalancesAndTriggerSync(): void {
    const essence = detectEssenceBalances();
    if (!essence) return;
    const sig = JSON.stringify(essence);
    if (sig === lastSentEssenceSig) return;
    lastSentEssenceSig = sig;
    try {
      chrome.runtime.sendMessage({
        type: "DETECTED_ESSENCE_FROM_CONTENT",
        balances: essence.balances,
        approximateKeys: essence.approximateKeys,
      });
    } catch {
      // Ignore
    }
    if (isNbaSorareUrl(window.location.href)) {
      lastAccountStateSyncAt = Date.now();
      try {
        chrome.runtime.sendMessage({ type: "SYNC_ACCOUNT_STATE_FROM_TABS" });
      } catch {
        // Ignore
      }
      if (followUpEssenceSyncTimer !== null) {
        window.clearTimeout(followUpEssenceSyncTimer);
      }
      followUpEssenceSyncTimer = window.setTimeout(() => {
        followUpEssenceSyncTimer = null;
        try {
          chrome.runtime.sendMessage({ type: "SYNC_ACCOUNT_STATE_FROM_TABS" });
        } catch {
          // Ignore
        }
      }, 950);
    }
  }

  function reportCollectProgressIfChanged(): void {
    const collectProgress = detectCollectModalProgress();
    if (!collectProgress) return;
    const collectSig = JSON.stringify({
      r: collectProgress.rarity,
      u: collectProgress.username ?? "",
      q: collectProgress.quests,
    });
    if (collectSig === lastSentCollectSig) return;
    lastSentCollectSig = collectSig;
    try {
      chrome.runtime.sendMessage({
        type: "DETECTED_COLLECT_QUESTS_FROM_CONTENT",
        progress: collectProgress,
      });
    } catch {
      // Ignore
    }
  }

  function checkPurchaseOrClaimFeedback(): void {
    if (!isNbaSorareUrl(window.location.href)) return;
    const nodes = document.querySelectorAll<HTMLElement>(
      '[role="dialog"], dialog[open], [aria-modal="true"], [role="status"], [role="alert"], [data-sonner-toast], [data-radix-toast-root]',
    );
    const now = Date.now();
    for (const node of nodes) {
      const text = (node.innerText || node.textContent || "").trim();
      if (!text) continue;
      const kind = detectPurchaseOrClaimConfirmationText(text);
      if (!kind) continue;
      const sig = `${kind}:${text.slice(0, 80)}`;
      if (sig === lastPurchaseOrClaimSig && now - lastPurchaseOrClaimAt < 4_000) return;
      if (now - lastPurchaseOrClaimAt < 1_500) return;
      lastPurchaseOrClaimSig = sig;
      lastPurchaseOrClaimAt = now;
      try {
        chrome.runtime.sendMessage({
          type: "SORARE_PURCHASE_OR_CLAIM_DETECTED",
          kind,
          sourceUrl: window.location.href,
        });
      } catch {
        // Ignore
      }
      return;
    }
  }

  function checkAdventCooldownDom(): void {
    if (!isNbaSorareUrl(window.location.href)) return;
    const els = document.querySelectorAll<HTMLElement>(
      'button, a, [role="dialog"] button, [role="dialog"] div, [data-testid*="advent" i], [href*="advent" i]',
    );
    const candidates: Array<{ text: string; ariaLabel?: string; href?: string; testId?: string }> = [];
    for (let i = 0; i < els.length && candidates.length < 160; i += 1) {
      const el = els[i];
      const text = (el.innerText || el.textContent || "").trim();
      if (!text || text.length > 260) continue;
      candidates.push({
        text,
        ariaLabel: el.getAttribute("aria-label") || undefined,
        href: el.getAttribute("href") || undefined,
        testId: el.getAttribute("data-testid") || undefined,
      });
    }
    const found = detectAdventCooldownFromElements(candidates);
    if (!found) return;
    const mode = isSetModePage() ? "set" : "pro";
    const sig = `${mode}:${found.cooldownLabel ?? "claimed"}`;
    if (sig === lastSentAdventSig) return;
    lastSentAdventSig = sig;
    try {
      chrome.runtime.sendMessage({
        type: "DETECTED_ADVENT_STATUS_FROM_CONTENT",
        mode,
        claimedToday: true,
        cooldownLabel: found.cooldownLabel,
      });
    } catch {
      // Ignore
    }
  }

  function reportContext(): void {
    const found = detectUsername();
    const onCraft = isCraftRoute();

    if (found) {
      currentDetected = found;
    }
    updateOverlayUI();

    if (found && found !== lastSentUser) {
      lastSentUser = found;
      try {
        chrome.runtime.sendMessage({
          type: "DETECTED_USERNAME_FROM_CONTENT",
          username: found,
          sourceUrl: window.location.href,
        });
      } catch {
        // Ignore if extension context reloaded
      }
    }

    if (lastCraftState !== onCraft) {
      lastCraftState = onCraft;
      try {
        chrome.runtime.sendMessage({
          type: "SORARE_PAGE_CONTEXT",
          url: window.location.href,
          isCraftPage: onCraft,
          username: found,
        });
      } catch {
        // Ignore
      }
    }

    sendEssenceBalancesAndTriggerSync();
    reportCollectProgressIfChanged();
    checkPurchaseOrClaimFeedback();
    checkAdventCooldownDom();

    const wallet = detectWalletBalances();
    if (wallet) {
      const wSig = JSON.stringify(wallet);
      if (wSig !== lastSentWalletSig) {
        lastSentWalletSig = wSig;
        const { energyApproximate, ...walletPayload } = wallet;
        try {
          chrome.runtime.sendMessage({
            type: "DETECTED_WALLET_FROM_CONTENT",
            wallet: walletPayload,
            ...(energyApproximate ? { energyApproximate: true } : {}),
          });
        } catch {
          // Ignore
        }
      }
    }

    const cooldown = detectCardBoostCooldownFromDom();
    if (cooldown) {
      const cSig = `${cooldown.cardSlug}:${cooldown.cooldownLabel}`;
      if (cSig !== lastSentCooldownSig) {
        lastSentCooldownSig = cSig;
        try {
          chrome.runtime.sendMessage({
            type: "DETECTED_BOOST_COOLDOWN_FROM_CONTENT",
            cardSlug: cooldown.cardSlug,
            cooldownLabel: cooldown.cooldownLabel,
            expiresAtMs: cooldown.expiresAtMs,
          });
        } catch {
          // Ignore
        }
      }
    }

    const domLineups = detectOpenLineupsFromDom();
    if (domLineups.length > 0) {
      const lSig = JSON.stringify(domLineups);
      if (lSig !== lastSentLineupsSig) {
        lastSentLineupsSig = lSig;
        try {
          chrome.runtime.sendMessage({
            type: "DETECTED_LINEUPS_FROM_CONTENT",
            lineups: domLineups,
            partial: isPartialLineupPage(window.location.href),
          });
        } catch {
          // Ignore
        }
      }
    }
  }

  type DockPos =
    | "bottom_left"
    | "bottom_center"
    | "bottom_right"
    | "top_center"
    | "top_bar"
    | "middle_left"
    | "middle_right";

  let autoOpenFlags: {
    autoOpenOnCraft: boolean;
    autoOpenOnSorare: boolean;
    autoShowInPageWizards: boolean;
    trackDailyTasks: boolean;
    launcherPosition: DockPos;
    showCardOverlays: boolean;
  } = {
    autoOpenOnCraft: true,
    autoOpenOnSorare: false,
    autoShowInPageWizards: true,
    trackDailyTasks: true,
    launcherPosition: "bottom_left",
    showCardOverlays: true,
  };

  interface RarityOverlaySet {
    ownedSet: Set<string>;
    firstOwnerSet: Set<string>;
    hotMap: Record<string, string>;
  }

  interface CardSlugOverlayMeta {
    rarity: string;
    isFirstOwner: boolean;
    sealed: boolean;
    hotLabel?: string;
  }

  interface OverlayLookup {
    ownedSet: Set<string>;
    firstOwnerSet: Set<string>;
    hotMap: Record<string, string>;
    byRarity: Record<string, RarityOverlaySet>;
    byCardSlug: Record<string, CardSlugOverlayMeta>;
    ownCardTags: Record<string, string>;
    ownUsername: string;
  }

  let overlayLookup: OverlayLookup = {
    ownedSet: new Set<string>(),
    firstOwnerSet: new Set<string>(),
    hotMap: {},
    byRarity: {},
    byCardSlug: {},
    ownCardTags: {},
    ownUsername: "",
  };

  let launcherWrapEl: HTMLDivElement | null = null;

  function computeLeftSidebarOffset(): number {
    let rightEdge = 18;
    const vw = window.innerWidth || 1280;
    const sidebars = document.querySelectorAll<HTMLElement>(
      'aside, nav, [data-testid*="sidebar" i]',
    );
    for (const el of sidebars) {
      if (typeof el.getBoundingClientRect !== "function") continue;
      const r = el.getBoundingClientRect();
      if (r.width >= 48 && r.width <= 360 && r.height >= 200 && r.left <= 24) {
        rightEdge = Math.max(rightEdge, Math.round(r.right + 14));
      }
    }
    return Math.min(rightEdge, Math.max(18, vw - 260));
  }

  function findTopHeaderElement(): HTMLElement | null {
    const vw = window.innerWidth || 1280;
    const candidates = document.querySelectorAll<HTMLElement>(
      'header, [role="banner"], nav',
    );
    let best: HTMLElement | null = null;
    let bestWidth = 0;
    for (const el of candidates) {
      if (typeof el.getBoundingClientRect !== "function") continue;
      if (el.closest("#jamassist-sorare-root")) continue;
      const r = el.getBoundingClientRect();
      if (r.top >= -4 && r.top <= 20 && r.height >= 40 && r.height <= 104 && r.width >= vw * 0.45) {
        if (r.width > bestWidth) {
          best = el;
          bestWidth = r.width;
        }
      }
    }
    return best ?? document.querySelector<HTMLElement>("header");
  }

  function computeTopBarOffset(): {
    top: number;
    right: number;
    popoverTop: number;
    popoverRight: number;
  } {
    const vw = window.innerWidth || 1280;
    const header = findTopHeaderElement();
    const headerRect =
      header && typeof header.getBoundingClientRect === "function"
        ? header.getBoundingClientRect()
        : null;
    const bandBottom =
      headerRect && headerRect.height >= 40 && headerRect.height <= 104
        ? Math.min(112, headerRect.bottom + 8)
        : 96;

    const launcherRect =
      launcherWrapEl && typeof launcherWrapEl.getBoundingClientRect === "function"
        ? launcherWrapEl.getBoundingClientRect()
        : null;
    const launcherWidth =
      launcherRect && launcherRect.width >= 36
        ? Math.ceil(launcherRect.width)
        : launcherMinimized
          ? 76
          : 290;
    const launcherHeight =
      launcherRect && launcherRect.height >= 24 ? Math.ceil(launcherRect.height) : 36;

    // Collect ALL visible interactive controls & top-bar SVG icons sitting in the top header band
    // (including shopping cart, notifications, wallet, profile avatar, search inputs, and nav buttons)
    // even when Sorare renders its top utility bar inside a plain <div> rather than <header>.
    const interactiveSelector =
      'a, button, [role="button"], input, [aria-haspopup], [tabindex="0"], [data-testid*="cart" i]';

    const seen = new Set<Element>();
    const obstacles: RectBoxLike[] = [];
    const nodes = document.querySelectorAll<HTMLElement>(interactiveSelector);
    for (const el of nodes) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (el.closest("#jamassist-sorare-root")) continue;
      if (typeof el.getBoundingClientRect !== "function") continue;
      const r = el.getBoundingClientRect();
      if (r.width < 14 || r.height < 14) continue;
      if (r.top < -4 || r.bottom > bandBottom || r.top > bandBottom - 12) continue;
      if (r.width > vw * 0.52) continue;
      const cs = window.getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none" || cs.opacity === "0") {
        continue;
      }
      obstacles.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    }

    // Also catch unlabeled clickable icon wrappers (e.g. <div onClick><svg/></div> shopping cart)
    // sitting in the top header band.
    const topSvgs = document.querySelectorAll<SVGElement>("svg");
    for (const svg of topSvgs) {
      if (svg.closest("#jamassist-sorare-root")) continue;
      if (typeof svg.getBoundingClientRect !== "function") continue;
      const r = svg.getBoundingClientRect();
      if (r.width < 12 || r.height < 12 || r.width > 48 || r.height > 48) continue;
      if (r.top < -4 || r.bottom > bandBottom || r.top > bandBottom - 12) continue;
      const cs = window.getComputedStyle(svg);
      if (cs.visibility === "hidden" || cs.display === "none" || cs.opacity === "0") {
        continue;
      }
      obstacles.push({
        left: Math.max(0, r.left - 8),
        right: Math.min(vw, r.right + 8),
        top: Math.max(0, r.top - 6),
        bottom: r.bottom + 6,
      });
    }

    return computeTopBarDockPlacement({
      viewportWidth: vw,
      headerRect: headerRect
        ? {
          left: headerRect.left,
          right: headerRect.right,
          top: headerRect.top,
          bottom: headerRect.bottom,
          height: headerRect.height,
        }
        : null,
      obstacles,
      launcherWidth,
      launcherHeight,
      gapPx: 14,
    });
  }

  function applyLauncherPositionStyles(): void {
    const pos = autoOpenFlags.launcherPosition || "bottom_left";
    const posClasses = [
      "pos-bottom_center",
      "pos-bottom_right",
      "pos-bottom_left",
      "pos-top_center",
      "pos-top_bar",
      "pos-middle_left",
      "pos-middle_right",
    ];
    if (launcherWrapEl) {
      launcherWrapEl.classList.remove(...posClasses);
      launcherWrapEl.classList.add(`pos-${pos}`);
    }
    if (dailyPopoverEl) {
      dailyPopoverEl.classList.remove(...posClasses);
      dailyPopoverEl.classList.add(`pos-${pos}`);
    }
    const leftOffset = `${computeLeftSidebarOffset()}px`;
    const topBar = pos === "top_bar" ? computeTopBarOffset() : null;
    if (launcherWrapEl) {
      launcherWrapEl.style.left = pos === "bottom_left" ? leftOffset : "";
      launcherWrapEl.style.top = topBar ? `${topBar.top}px` : "";
      launcherWrapEl.style.right = topBar ? `${topBar.right}px` : "";
    }
    if (dailyPopoverEl) {
      dailyPopoverEl.style.left = pos === "bottom_left" ? leftOffset : "";
      dailyPopoverEl.style.top = topBar ? `${topBar.popoverTop}px` : "";
      dailyPopoverEl.style.right = topBar ? `${topBar.popoverRight}px` : "";
    }
  }

  let storedPickerMissions: PickerMissionsByMode = {};
  let storedShopStatus: SetShopStatus | null = null;
  let storedManualDailyState: DailyManualCompletionState | null = null;
  let storedAdventStatus: import("../shared/types").AdventCalendarStatus | null = null;
  let storedPickerEligible: { resetMs: number; countsByKey: Record<string, number> } | null = null;
  let dailyPanelFilter: "all" | "set" | "pro" = "all";
  let dailyPanelOpen = false;
  let launcherMinimized = false;
  let dailyPillBtnEl: HTMLButtonElement | null = null;
  let dailyPopoverEl: HTMLDivElement | null = null;

  const DRAFT_26_SLUGS = new Set<string>([
    "ebuka-okorie-20070410",
    "karim-lopez-20070412",
    "zuby-ejiofor-20040420",
    "allen-graves-20060728",
    "christian-anderson-jr-20060402",
    "hannes-steinbach-20060501",
    "labaron-philon-jr-20051124",
    "chris-cenac-jr-20070201",
    "alex-karaban-20021111",
    "joshua-jefferson-20031121",
    "aday-mara-20050407",
    "aj-dybantsa-20070129",
    "bennett-stirtz-20031003",
    "brayden-burries-20050918",
    "caleb-wilson-20060718",
    "cameron-boozer-20070718",
    "cameron-carr-20041121",
    "dailyn-swain-20050715",
    "darius-acuff-20061116",
    "darryn-peterson-20070117",
    "jayden-quaintance-20070711",
    "keaton-wagler-20070203",
    "kingston-flemings-20070103",
    "koa-peat-20070120",
    "mikel-brown-20060403",
    "morez-johnson-20060125",
    "nate-ament-20061210",
    "sergio-de-larrea-20051104",
    "tarris-reed-jr-20030805",
    "yaxel-lendeborg-20020930",
  ]);

  function parseRarityOverlayBucket(rawBucket: unknown): RarityOverlaySet {
    if (!rawBucket || typeof rawBucket !== "object") {
      return { ownedSet: new Set(), firstOwnerSet: new Set(), hotMap: {} };
    }
    const b = rawBucket as {
      ownedPlayerSlugs?: unknown;
      firstOwnerPlayerSlugs?: unknown;
      hotByPlayerSlug?: unknown;
    };
    return {
      ownedSet: new Set(
        Array.isArray(b.ownedPlayerSlugs)
          ? b.ownedPlayerSlugs.filter((s): s is string => typeof s === "string")
          : [],
      ),
      firstOwnerSet: new Set(
        Array.isArray(b.firstOwnerPlayerSlugs)
          ? b.firstOwnerPlayerSlugs.filter((s): s is string => typeof s === "string")
          : [],
      ),
      hotMap:
        b.hotByPlayerSlug && typeof b.hotByPlayerSlug === "object"
          ? (b.hotByPlayerSlug as Record<string, string>)
          : {},
    };
  }

  let lastOverlayBaseSig = "";

  function computeOverlayBaseSignature(rawObj: unknown): string {
    if (!rawObj || typeof rawObj !== "object") return "";
    const rec = rawObj as {
      ownedPlayerSlugs?: unknown[];
      firstOwnerPlayerSlugs?: unknown[];
      byCardSlug?: Record<string, unknown>;
      byRarity?: Record<string, unknown>;
      ownUsername?: unknown;
    };
    const u = typeof rec.ownUsername === "string" ? rec.ownUsername.trim().toLowerCase() : "";
    const ownedLen = Array.isArray(rec.ownedPlayerSlugs) ? rec.ownedPlayerSlugs.length : 0;
    const firstLen = Array.isArray(rec.firstOwnerPlayerSlugs) ? rec.firstOwnerPlayerSlugs.length : 0;
    const cardKeys = rec.byCardSlug ? Object.keys(rec.byCardSlug).length : 0;
    const rarityKeys = rec.byRarity ? Object.keys(rec.byRarity).sort().join(",") : "";
    return `${u}|${ownedLen}|${firstLen}|${cardKeys}|${rarityKeys}`;
  }

  function applyRawOverlayLookup(rawObj: unknown): void {
    if (!rawObj || typeof rawObj !== "object") return;
    const rec = rawObj as {
      ownedPlayerSlugs?: unknown;
      firstOwnerPlayerSlugs?: unknown;
      hotByPlayerSlug?: unknown;
      byRarity?: Record<string, unknown>;
      byCardSlug?: Record<string, unknown>;
      ownCardTags?: Record<string, unknown>;
      ownUsername?: unknown;
    };
    const top = parseRarityOverlayBucket(rec);
    const byRarity: Record<string, RarityOverlaySet> = {};
    if (rec.byRarity && typeof rec.byRarity === "object") {
      for (const [rarityKey, val] of Object.entries(rec.byRarity)) {
        byRarity[rarityKey] = parseRarityOverlayBucket(val);
      }
    }
    const byCardSlug: Record<string, CardSlugOverlayMeta> = {};
    if (rec.byCardSlug && typeof rec.byCardSlug === "object") {
      for (const [slugKey, rawMeta] of Object.entries(rec.byCardSlug)) {
        if (!rawMeta || typeof rawMeta !== "object") continue;
        const m = rawMeta as Partial<CardSlugOverlayMeta>;
        if (typeof m.rarity === "string") {
          byCardSlug[slugKey.toLowerCase()] = {
            rarity: m.rarity,
            isFirstOwner: Boolean(m.isFirstOwner),
            sealed: Boolean(m.sealed),
            ...(typeof m.hotLabel === "string" ? { hotLabel: m.hotLabel } : {}),
          };
        }
      }
    }
    const ownCardTags: Record<string, string> = {};
    if (rec.ownCardTags && typeof rec.ownCardTags === "object") {
      for (const [k, v] of Object.entries(rec.ownCardTags)) {
        const cleanSlug = k.trim().toLowerCase();
        if (typeof v === "string" && v && isValidContentCardSlug(cleanSlug)) {
          ownCardTags[cleanSlug] = v;
        }
      }
    }
    lastOverlayBaseSig = computeOverlayBaseSignature(rawObj);
    overlayLookup = {
      ...top,
      byRarity,
      byCardSlug,
      ownCardTags,
      ownUsername: typeof rec.ownUsername === "string" ? rec.ownUsername.trim().toLowerCase() : "",
    };
  }

  function syncRenderedCardTagsInPlace(): void {
    document
      .querySelectorAll<HTMLButtonElement>(".jamassist-card-tag-btn[data-card-slug]")
      .forEach((btn) => {
        const slug = btn.dataset.cardSlug;
        if (!slug) return;
        const desired = overlayLookup.ownCardTags[slug] ?? null;
        const current = btn.dataset.activeTag || null;
        if (desired === current) return;
        const layout = btn.classList.contains("jamassist-detail-tag-btn") ? "inline" : "tile";
        applyCardTagButtonStyle(btn, desired, layout);
      });
  }

  function parseFlagsFromStorage(rawFlags: unknown): void {
    if (!rawFlags || typeof rawFlags !== "object") return;
    const f = rawFlags as {
      autoOpenOnCraft?: boolean;
      autoOpenOnSorare?: boolean;
      autoShowInPageWizards?: boolean;
      trackDailyTasks?: boolean;
      launcherPosition?: unknown;
      showCardOverlays?: boolean;
    };
    const validPositions = new Set<DockPos>([
      "bottom_left",
      "bottom_center",
      "bottom_right",
      "top_center",
      "top_bar",
      "middle_left",
      "middle_right",
    ]);
    autoOpenFlags = {
      autoOpenOnCraft: f.autoOpenOnCraft ?? true,
      autoOpenOnSorare: f.autoOpenOnSorare ?? false,
      autoShowInPageWizards: f.autoShowInPageWizards ?? true,
      trackDailyTasks: f.trackDailyTasks ?? true,
      launcherPosition:
        typeof f.launcherPosition === "string" && validPositions.has(f.launcherPosition as DockPos)
          ? (f.launcherPosition as DockPos)
          : "bottom_left",
      showCardOverlays: f.showCardOverlays ?? true,
    };
  }

  function clearDecoratedCardOverlays(): void {
    document
      .querySelectorAll<HTMLElement>(
        ".jamassist-card-overlay-pill, .jamassist-card-tag-btn, .jamassist-tag-popover, .jamassist-detail-tag-wrap",
      )
      .forEach((el) => el.remove());
    document
      .querySelectorAll<HTMLElement>("[data-jamassist-decorated]")
      .forEach((el) => delete el.dataset.jamassistDecorated);
  }

  function scheduleCardRedecoration(clearFirst = false): void {
    if (decoratingBusy) {
      redecoratePending = true;
      if (clearFirst) clearBeforeRedecorate = true;
      return;
    }
    if (clearFirst) clearDecoratedCardOverlays();
    void decorateSorareCardTiles();
  }

  try {
    // Only read non-secret auto-open flags, public slug lookup & cached daily missions/shop status; API keys stay isolated
    chrome.storage.local.get(
      [
        "jamassist_content_flags_v1",
        "jamassist_overlay_lookup_v1",
        "picker_missions_v1",
        "set_shop_status_v1",
        "jamassist_advent_status_v1",
        "jamassist_picker_eligible_v1",
        "jamassist_game_rules_v1",
        DAILY_MANUAL_STORAGE_KEY,
      ],
      (raw) => {
        setLiveGameRules((raw?.jamassist_game_rules_v1 as { rules?: GameRules } | undefined)?.rules);
        parseFlagsFromStorage(raw?.jamassist_content_flags_v1);
        applyRawOverlayLookup(raw?.jamassist_overlay_lookup_v1);
        if (raw?.picker_missions_v1 && typeof raw.picker_missions_v1 === "object") {
          storedPickerMissions = raw.picker_missions_v1 as PickerMissionsByMode;
        }
        if (raw?.set_shop_status_v1 && typeof raw.set_shop_status_v1 === "object") {
          storedShopStatus = raw.set_shop_status_v1 as SetShopStatus;
        }
        if (raw?.jamassist_advent_status_v1 && typeof raw.jamassist_advent_status_v1 === "object") {
          storedAdventStatus =
            raw.jamassist_advent_status_v1 as import("../shared/types").AdventCalendarStatus;
        }
        if (raw?.jamassist_picker_eligible_v1 && typeof raw.jamassist_picker_eligible_v1 === "object") {
          storedPickerEligible = raw.jamassist_picker_eligible_v1 as {
            resetMs: number;
            countsByKey: Record<string, number>;
          };
        }
        if (raw?.[DAILY_MANUAL_STORAGE_KEY] && typeof raw[DAILY_MANUAL_STORAGE_KEY] === "object") {
          storedManualDailyState = raw[DAILY_MANUAL_STORAGE_KEY] as DailyManualCompletionState;
        }
        renderDailyChecklistOverlay();
        applyLauncherPositionStyles();
        requestAnimationFrame(() => applyLauncherPositionStyles());
        window.setTimeout(() => {
          scheduleCardRedecoration(true);
        }, 50);
      },
    );
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.jamassist_content_flags_v1?.newValue) {
        parseFlagsFromStorage(changes.jamassist_content_flags_v1.newValue);
        renderDailyChecklistOverlay();
        applyLauncherPositionStyles();
        requestAnimationFrame(() => applyLauncherPositionStyles());
        scheduleCardRedecoration(true);
      }
      if (changes.picker_missions_v1?.newValue) {
        storedPickerMissions = changes.picker_missions_v1.newValue as PickerMissionsByMode;
        renderDailyChecklistOverlay();
      }
      if (changes.set_shop_status_v1?.newValue) {
        storedShopStatus = changes.set_shop_status_v1.newValue as SetShopStatus;
        renderDailyChecklistOverlay();
      }
      if (changes.jamassist_advent_status_v1?.newValue) {
        storedAdventStatus =
          changes.jamassist_advent_status_v1.newValue as import("../shared/types").AdventCalendarStatus;
        renderDailyChecklistOverlay();
      }
      if (changes.jamassist_picker_eligible_v1?.newValue) {
        storedPickerEligible = changes.jamassist_picker_eligible_v1.newValue as {
          resetMs: number;
          countsByKey: Record<string, number>;
        };
        renderDailyChecklistOverlay();
      }
      if (changes[DAILY_MANUAL_STORAGE_KEY]?.newValue) {
        storedManualDailyState = changes[DAILY_MANUAL_STORAGE_KEY].newValue as DailyManualCompletionState;
        renderDailyChecklistOverlay();
      }
      if (changes.jamassist_overlay_lookup_v1?.newValue) {
        const nextRaw = changes.jamassist_overlay_lookup_v1.newValue;
        const prevBase = lastOverlayBaseSig;
        const nextBase = computeOverlayBaseSignature(nextRaw);
        applyRawOverlayLookup(nextRaw);
        if (prevBase && prevBase === nextBase) {
          // Pure tag edit: update only changed card tag pills in-place without clearing/flickering any card.
          syncRenderedCardTagsInPlace();
        } else {
          scheduleCardRedecoration(true);
        }
      }
    });
  } catch {
    // Ignore if context invalid
  }

  function tryAutoOpenOnGesture(): void {
    if (autoOpenedThisRoute || !isNbaSorareUrl(window.location.href)) return;
    const onCraft = isCraftRoute();
    const shouldOpenCraft = onCraft && autoOpenFlags.autoOpenOnCraft;
    const shouldOpenAny = autoOpenFlags.autoOpenOnSorare;
    if (!shouldOpenCraft && !shouldOpenAny) return;
    autoOpenedThisRoute = true;
    try {
      chrome.runtime.sendMessage({
        type: "OPEN_SIDE_PANEL",
        targetTab: onCraft ? "craft" : undefined,
      });
    } catch {
      // Ignore
    }
  }

  function removeBottomLauncher(): void {
    const existing = document.getElementById("jamassist-sorare-root");
    if (existing) existing.remove();
    pillEl = null;
    badgeSubEl = null;
    launcherWrapEl = null;
    dailyPillBtnEl = null;
    dailyPopoverEl = null;
    dailyPanelOpen = false;
    launcherMinimized = false;
    const hud = document.getElementById("jamassist-lineup-hud");
    if (hud) {
      clearActiveTileHighlight();
      hud.remove();
    }
    clearDecoratedCardOverlays();
  }

  function renderDailyChecklistOverlay(): void {
    if (!dailyPillBtnEl || !dailyPopoverEl) return;
    if (
      !autoOpenFlags.trackDailyTasks ||
      launcherMinimized ||
      !isNbaSorareUrl(window.location.href)
    ) {
      dailyPillBtnEl.classList.add("hidden");
      dailyPopoverEl.classList.add("hidden");
      dailyPanelOpen = false;
      if (autoOpenFlags.launcherPosition === "top_bar") applyLauncherPositionStyles();
      return;
    }

    const freshEligibleMap =
      storedPickerEligible && storedPickerEligible.resetMs >= lastDailyResetMs()
        ? storedPickerEligible.countsByKey
        : undefined;
    const allItems = buildDailyChecklistItems({
      shopStatus: storedShopStatus,
      pickerMissions: storedPickerMissions,
      manualState: storedManualDailyState,
      adventStatus: storedAdventStatus,
      eligibleOwnedByTaskKey: freshEligibleMap,
    });
    const pendingItems = allItems.filter((it) => !it.done);

    // Auto-disappear once all daily tasks are completed today (zero screen clutter).
    if (pendingItems.length === 0) {
      dailyPillBtnEl.classList.add("hidden");
      dailyPopoverEl.classList.add("hidden");
      dailyPanelOpen = false;
      if (autoOpenFlags.launcherPosition === "top_bar") applyLauncherPositionStyles();
      return;
    }

    dailyPillBtnEl.classList.remove("hidden");
    dailyPillBtnEl.textContent = `Dailies • ${pendingItems.length} left`;
    dailyPillBtnEl.title = `${pendingItems.length} Sorare NBA daily task${pendingItems.length === 1 ? "" : "s"} left before 07:00 UTC reset`;
    if (autoOpenFlags.launcherPosition === "top_bar") applyLauncherPositionStyles();
    dailyPillBtnEl.classList.toggle("active", dailyPanelOpen);

    if (!dailyPanelOpen) {
      dailyPopoverEl.classList.add("hidden");
      return;
    }
    dailyPopoverEl.classList.remove("hidden");

    while (dailyPopoverEl.firstChild) {
      dailyPopoverEl.removeChild(dailyPopoverEl.firstChild);
    }

    const hdr = document.createElement("div");
    hdr.className = "daily-hdr";
    const hdrTitle = document.createElement("span");
    hdrTitle.className = "daily-title";
    hdrTitle.textContent = `Today's Dailies (${pendingItems.length} left)`;

    const filterRow = document.createElement("div");
    filterRow.className = "daily-filters";
    const filterModes: Array<{ id: "all" | "set" | "pro"; label: string }> = [
      { id: "all", label: "All" },
      { id: "set", label: "Set" },
      { id: "pro", label: "Pro" },
    ];
    for (const fm of filterModes) {
      const fBtn = document.createElement("button");
      fBtn.type = "button";
      fBtn.className = `daily-filter-btn${dailyPanelFilter === fm.id ? " active" : ""}`;
      fBtn.textContent = fm.label;
      fBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        dailyPanelFilter = fm.id;
        renderDailyChecklistOverlay();
      });
      filterRow.appendChild(fBtn);
    }

    const syncBtn = document.createElement("button");
    syncBtn.type = "button";
    syncBtn.className = "daily-sync-btn";
    syncBtn.textContent = "↻";
    syncBtn.title = "Re-sync daily status from open Sorare NBA tabs";
    syncBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      try {
        chrome.runtime.sendMessage({ type: "SYNC_DAILIES_FROM_OPEN_TABS" });
      } catch {
        // Ignore
      }
      schedulePageDailiesSync();
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "daily-close";
    closeBtn.textContent = "×";
    closeBtn.title = "Close Dailies checklist";
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      dailyPanelOpen = false;
      renderDailyChecklistOverlay();
    });

    const hdrRight = document.createElement("div");
    hdrRight.className = "daily-hdr-right";
    hdrRight.append(filterRow, syncBtn, closeBtn);
    hdr.append(hdrTitle, hdrRight);
    dailyPopoverEl.appendChild(hdr);

    const visibleItems = allItems.filter(
      (it) => dailyPanelFilter === "all" || it.mode === dailyPanelFilter,
    );

    const list = document.createElement("div");
    list.className = "daily-list";
    for (const item of visibleItems) {
      const row = document.createElement("div");
      row.className = `daily-row${item.done ? " done" : ""}`;

      const left = document.createElement("div");
      left.className = "daily-row-left";

      const checkBtn = document.createElement("button");
      checkBtn.type = "button";
      checkBtn.className = `daily-check-btn${item.done ? " checked" : ""}${item.autoDone ? " auto" : ""}`;
      checkBtn.textContent = item.done ? "✓" : "";
      checkBtn.title = item.autoDone
        ? "Confirmed automatically from Sorare"
        : item.manualDone
          ? "Marked done manually (click to undo)"
          : "Mark as done (e.g. completed on mobile)";
      checkBtn.setAttribute("aria-label", `${item.done ? "Completed" : "Mark done"}: ${item.title}`);
      checkBtn.disabled = item.autoDone;
      if (!item.autoDone) {
        checkBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const fallbackId = item.id.startsWith("set_task_")
            ? "set_daily_picker_default"
            : item.id.startsWith("pro_task_")
              ? "pro_daily_picker_default"
              : undefined;
          const next = toggleManualCompletion(
            storedManualDailyState,
            item.id,
            !item.manualDone,
            Date.now(),
            fallbackId,
          );
          storedManualDailyState = next;
          try {
            void chrome.storage.local.set({ [DAILY_MANUAL_STORAGE_KEY]: next });
          } catch {
            // Ignore
          }
          renderDailyChecklistOverlay();
        });
      }

      const badge = document.createElement("span");
      badge.className = `daily-mode-badge ${item.mode}`;
      badge.textContent = item.modeBadge;

      const textCol = document.createElement("div");
      textCol.className = "daily-row-text";
      const t = document.createElement("div");
      t.className = "daily-row-title";
      t.textContent = item.title;
      const s = document.createElement("div");
      s.className = "daily-row-sub";
      s.textContent = item.sub;
      textCol.append(t, s);

      left.append(checkBtn, badge, textCol);

      const actions = document.createElement("div");
      actions.className = "daily-row-actions";

      if (item.done) {
        const donePill = document.createElement("span");
        donePill.className = "daily-done-pill";
        donePill.textContent = item.autoDone ? "✓ Done" : "✓ Manual";
        actions.appendChild(donePill);
      } else {
        const picksBtn = document.createElement("button");
        picksBtn.type = "button";
        picksBtn.className = "daily-act-btn picks";
        picksBtn.textContent = item.panelBtnLabel;
        picksBtn.title = item.panelBtnTitle;
        picksBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          try {
            chrome.runtime.sendMessage({
              type: "OPEN_SIDE_PANEL",
              targetTab: item.tab,
              targetMode: item.mode,
              targetSubTab: item.subTab,
            });
          } catch {
            // Ignore
          }
        });

        const goBtn = document.createElement("button");
        goBtn.type = "button";
        goBtn.className = "daily-act-btn go";
        goBtn.textContent = "Go ↗";
        goBtn.title = `Open ${item.title} on Sorare`;
        goBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          window.location.assign(item.url);
        });

        actions.append(picksBtn, goBtn);
      }

      row.append(left, actions);
      list.appendChild(row);
    }

    const note = document.createElement("div");
    note.className = "daily-note";
    note.textContent = "0 extra API calls • Auto-syncs on Play/Missions, or check off if done on mobile.";
    dailyPopoverEl.append(list, note);
  }

  function syncBottomLauncherVisibility(refreshText = false): void {
    if (!isNbaSorareUrl(window.location.href)) {
      removeBottomLauncher();
      return;
    }
    if (!document.getElementById("jamassist-sorare-root")) {
      injectBottomLauncher();
    } else if (refreshText) {
      updateOverlayUI();
    }
  }

  function injectBottomLauncher(): void {
    if (
      !document.body ||
      !isNbaSorareUrl(window.location.href) ||
      document.getElementById("jamassist-sorare-root")
    ) {
      return;
    }

    const host = document.createElement("div");
    host.id = "jamassist-sorare-root";
    const shadow = host.attachShadow({ mode: "open" });

    let logoSrc = "";
    try {
      logoSrc = chrome.runtime.getURL("logo.png");
    } catch {
      logoSrc = "";
    }

    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
      }
      button,
      input {
        font-family: inherit;
      }
      .wrap {
        position: fixed;
        z-index: 2147483647;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px;
        border-radius: 18px;
        border: 1px solid rgba(255, 255, 255, 0.13);
        background: linear-gradient(180deg, rgba(26, 29, 35, 0.84) 0%, rgba(17, 19, 23, 0.89) 100%);
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.16),
          0 14px 32px -8px rgba(0, 0, 0, 0.72);
        backdrop-filter: blur(16px) saturate(150%);
        -webkit-backdrop-filter: blur(16px) saturate(150%);
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, ui-sans-serif, system-ui, sans-serif;
      }
      .wrap.pos-bottom_center { left: 50%; transform: translateX(-50%); bottom: 16px; }
      .wrap.pos-bottom_right { right: 18px; bottom: 18px; }
      .wrap.pos-bottom_left { left: var(--jam-left-offset, 18px); bottom: 18px; }
      .wrap.pos-top_center { left: 50%; transform: translateX(-50%); top: 14px; }
      .wrap.pos-top_bar { right: var(--jam-topbar-right, 210px); top: var(--jam-topbar-top, 10px); padding: 3px; border-radius: 14px; }
      .wrap.pos-middle_left { left: 14px; top: 50%; transform: translateY(-50%); }
      .wrap.pos-middle_right { right: 14px; top: 50%; transform: translateY(-50%); }
      .pill {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 4px 11px 4px 5px;
        border-radius: 13px;
        border: 1px solid rgba(255, 255, 255, 0.10);
        background: linear-gradient(180deg, rgba(255, 255, 255, 0.07) 0%, rgba(255, 255, 255, 0.02) 100%);
        color: #f8fafc;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.10);
        cursor: pointer;
        transition:
          border-color 160ms ease-out,
          background 160ms ease-out,
          box-shadow 160ms ease-out,
          scale 160ms ease-out,
          translate 160ms ease-out;
      }
      .pill:hover {
        border-color: rgba(56, 189, 248, 0.58);
        background: linear-gradient(180deg, rgba(56, 189, 248, 0.16) 0%, rgba(56, 189, 248, 0.06) 100%);
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.18),
          0 6px 18px -6px rgba(56, 189, 248, 0.42);
      }
      .pill.craft-glow {
        border-color: rgba(52, 211, 153, 0.68);
        background: linear-gradient(180deg, rgba(52, 211, 153, 0.16) 0%, rgba(16, 185, 129, 0.06) 100%);
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.22),
          0 0 0 2px rgba(52, 211, 153, 0.18),
          0 8px 20px -6px rgba(16, 185, 129, 0.45);
      }
      .pill.minimized {
        padding: 3px;
      }
      .logo-badge {
        width: 26px;
        height: 26px;
        padding: 0;
        box-sizing: border-box;
        border-radius: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        overflow: visible;
        background: transparent;
        filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.5));
        transition: scale 180ms ease-out;
      }
      .logo-img {
        width: 100%;
        height: 100%;
        object-fit: contain;
        display: block;
      }
      .logo-fallback {
        color: #b91c1c;
        font-size: 10.5px;
        font-weight: 900;
      }
      .text {
        display: flex;
        flex-direction: column;
        line-height: 1.18;
        text-align: left;
      }
      .title {
        font-size: 11.5px;
        font-weight: 700;
        letter-spacing: -0.01em;
        color: #f8fafc;
      }
      .sub {
        font-size: 10px;
        color: #7dd3fc;
        font-weight: 500;
      }
      .pill.craft-glow .sub {
        color: #6ee7b7;
      }
      .min-btn {
        width: 28px;
        height: 28px;
        border-radius: 10px;
        border: 1px solid rgba(255, 255, 255, 0.10);
        background: rgba(255, 255, 255, 0.04);
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.09);
        color: #cbd5e1;
        font-size: 13px;
        font-weight: 600;
        line-height: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition:
          color 150ms ease-out,
          border-color 150ms ease-out,
          background-color 150ms ease-out,
          box-shadow 150ms ease-out,
          scale 150ms ease-out,
          translate 150ms ease-out;
      }
      .min-btn:hover {
        color: #f8fafc;
        border-color: rgba(56, 189, 248, 0.52);
        background: rgba(56, 189, 248, 0.14);
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.14),
          0 4px 12px -4px rgba(0, 0, 0, 0.5);
      }
      .daily-pill {
        height: 28px;
        padding: 0 9px;
        border-radius: 10px;
        border: 1px solid rgba(251, 191, 36, 0.38);
        background: linear-gradient(180deg, rgba(251, 191, 36, 0.18) 0%, rgba(245, 158, 11, 0.08) 100%);
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
        color: #fde68a;
        font-size: 10.5px;
        font-weight: 700;
        letter-spacing: -0.01em;
        white-space: nowrap;
        display: inline-flex;
        align-items: center;
        cursor: pointer;
        transition:
          color 150ms ease-out,
          border-color 150ms ease-out,
          background 150ms ease-out,
          box-shadow 150ms ease-out,
          scale 150ms ease-out,
          translate 150ms ease-out;
      }
      .daily-pill:hover,
      .daily-pill.active {
        color: #fef3c7;
        border-color: rgba(251, 191, 36, 0.72);
        background: linear-gradient(180deg, rgba(251, 191, 36, 0.28) 0%, rgba(245, 158, 11, 0.14) 100%);
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.20),
          0 4px 14px -4px rgba(251, 191, 36, 0.35);
      }
      .daily-popover {
        position: fixed;
        width: 296px;
        z-index: 2147483647;
        border-radius: 16px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: linear-gradient(180deg, rgba(26, 29, 35, 0.92) 0%, rgba(15, 17, 21, 0.96) 100%);
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.16),
          0 20px 44px -10px rgba(0, 0, 0, 0.78);
        backdrop-filter: blur(16px) saturate(150%);
        -webkit-backdrop-filter: blur(16px) saturate(150%);
        padding: 11px 12px;
        color: #f1f5f9;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, ui-sans-serif, system-ui, sans-serif;
      }
      .daily-popover.pos-bottom_center { left: 50%; transform: translateX(-50%); bottom: 64px; }
      .daily-popover.pos-bottom_right { right: 18px; bottom: 66px; }
      .daily-popover.pos-bottom_left { left: var(--jam-left-offset, 18px); bottom: 66px; }
      .daily-popover.pos-top_center { left: 50%; transform: translateX(-50%); top: 62px; }
      .daily-popover.pos-top_bar { right: var(--jam-topbar-right, 210px); top: calc(var(--jam-topbar-top, 10px) + 46px); }
      .daily-popover.pos-middle_left { left: 14px; top: calc(50% + 34px); }
      .daily-popover.pos-middle_right { right: 14px; top: calc(50% + 34px); }
      .daily-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        margin-bottom: 8px;
      }
      .daily-title {
        font-size: 11.5px;
        font-weight: 700;
        color: #fbbf24;
      }
      .daily-hdr-right {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .daily-filters {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        padding: 2px;
        border-radius: 8px;
        background: rgba(11, 16, 27, 0.75);
        border: 1px solid rgba(255, 255, 255, 0.08);
      }
      .daily-filter-btn {
        background: transparent;
        border: none;
        border-radius: 6px;
        padding: 2px 6px;
        font-size: 9.5px;
        font-weight: 600;
        color: #94a3b8;
        cursor: pointer;
      }
      .daily-filter-btn:hover {
        color: #e2e8f0;
      }
      .daily-filter-btn.active {
        background: rgba(56, 189, 248, 0.20);
        color: #e0f2fe;
      }
      .daily-sync-btn {
        background: transparent;
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 6px;
        color: #94a3b8;
        font-size: 11px;
        line-height: 1;
        padding: 3px 5px;
        cursor: pointer;
      }
      .daily-sync-btn:hover {
        color: #e0f2fe;
        border-color: rgba(56, 189, 248, 0.45);
      }
      .daily-close {
        background: transparent;
        border: none;
        color: #94a3b8;
        font-size: 14px;
        line-height: 1;
        padding: 2px 4px;
        cursor: pointer;
      }
      .daily-close:hover {
        color: #ffffff;
      }
      .daily-check-btn {
        width: 16px;
        height: 16px;
        border-radius: 5px;
        border: 1px solid rgba(148, 163, 184, 0.45);
        background: rgba(15, 23, 42, 0.7);
        color: #34d399;
        font-size: 10px;
        font-weight: 800;
        line-height: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        flex-shrink: 0;
        cursor: pointer;
      }
      .daily-check-btn:hover:not(:disabled) {
        border-color: rgba(52, 211, 153, 0.75);
      }
      .daily-check-btn.checked {
        background: rgba(52, 211, 153, 0.22);
        border-color: rgba(52, 211, 153, 0.65);
      }
      .daily-check-btn.auto {
        cursor: default;
      }
      .daily-list {
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .daily-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 6px 8px;
        border-radius: 10px;
        background: rgba(17, 23, 38, 0.75);
        border: 1px solid rgba(255, 255, 255, 0.07);
      }
      .daily-row.done {
        opacity: 0.56;
      }
      .daily-row-left {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
        flex: 1;
      }
      .daily-mode-badge {
        font-size: 8.5px;
        font-weight: 800;
        padding: 2px 5px;
        border-radius: 5px;
        letter-spacing: 0.03em;
        flex-shrink: 0;
      }
      .daily-mode-badge.set {
        background: rgba(217, 217, 217, 0.16);
        color: #ececec;
        border: 1px solid rgba(217, 217, 217, 0.35);
      }
      .daily-mode-badge.pro {
        background: rgba(251, 191, 36, 0.16);
        color: #fde68a;
        border: 1px solid rgba(251, 191, 36, 0.38);
      }
      .daily-row-text {
        min-width: 0;
        flex: 1;
      }
      .daily-row-title {
        font-size: 10.5px;
        font-weight: 600;
        color: #f8fafc;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .daily-row-sub {
        font-size: 9.5px;
        color: #94a3b8;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .daily-row-actions {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .daily-act-btn {
        border-radius: 7px;
        padding: 3px 6px;
        font-size: 9.5px;
        font-weight: 600;
        cursor: pointer;
      }
      .daily-act-btn.picks {
        background: rgba(52, 211, 153, 0.16);
        border: 1px solid rgba(52, 211, 153, 0.38);
        color: #a7f3d0;
      }
      .daily-act-btn.picks:hover {
        background: rgba(52, 211, 153, 0.26);
      }
      .daily-act-btn.go {
        background: rgba(56, 189, 248, 0.16);
        border: 1px solid rgba(56, 189, 248, 0.38);
        color: #bae6fd;
      }
      .daily-act-btn.go:hover {
        background: rgba(56, 189, 248, 0.26);
      }
      .daily-done-pill {
        font-size: 9.5px;
        font-weight: 700;
        color: #34d399;
      }
      .daily-note {
        margin-top: 7px;
        padding-top: 6px;
        border-top: 1px solid rgba(255, 255, 255, 0.07);
        font-size: 9px;
        color: #94a3b8;
      }
      .pill:focus-visible,
      .daily-pill:focus-visible,
      .min-btn:focus-visible {
        outline: 2px solid #38bdf8;
        outline-offset: 2px;
      }
      .hidden {
        display: none;
      }
      @media (prefers-reduced-motion: no-preference) {
        .wrap {
          --jam-spring: linear(0, 0.25 14%, 0.72 32%, 1.04 54%, 0.99 78%, 1);
          animation: jam-dock-in 240ms var(--jam-spring) both;
        }
        .pill,
        .min-btn {
          transition-timing-function: var(--jam-spring);
        }
        .pill:hover {
          translate: 0 -1px;
        }
        .pill:hover .logo-badge {
          scale: 1.06;
        }
        .pill:active {
          scale: 0.97;
        }
        .min-btn:hover {
          translate: 0 -1px;
        }
        .min-btn:active {
          scale: 0.93;
        }
      }
      @keyframes jam-dock-in {
        from {
          opacity: 0;
          translate: 0 8px;
          scale: 0.96;
        }
        to {
          opacity: 1;
          translate: 0 0;
          scale: 1;
        }
      }
      @media (prefers-reduced-transparency: reduce) {
        .wrap {
          background: #14161a;
          backdrop-filter: none;
          -webkit-backdrop-filter: none;
        }
        .pill,
        .min-btn {
          background: #1a1d23;
        }
      }
    `;

    const wrap = document.createElement("div");
    wrap.className = "wrap";

    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = "pill";
    pill.title = "Open pjampjam's Sorare NBA Essentials";
    pillEl = pill;

    const logoBadge = document.createElement("span");
    logoBadge.className = "logo-badge";
    if (logoSrc) {
      const img = document.createElement("img");
      img.src = logoSrc;
      img.alt = "Sorare NBA Essentials";
      img.className = "logo-img";
      logoBadge.appendChild(img);
    } else {
      const fb = document.createElement("span");
      fb.className = "logo-fallback";
      fb.textContent = "PE";
      logoBadge.appendChild(fb);
    }

    const text = document.createElement("span");
    text.className = "text";

    const title = document.createElement("span");
    title.className = "title";
    title.textContent = "Sorare NBA Essentials";

    const sub = document.createElement("span");
    sub.className = "sub";
    badgeSubEl = sub;

    text.append(title, sub);
    pill.append(logoBadge, text);

    const minBtn = document.createElement("button");
    minBtn.type = "button";
    minBtn.className = "min-btn";
    minBtn.title = "Minimize / Expand";
    minBtn.textContent = "−";

    let minimized = false;
    minBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      minimized = !minimized;
      launcherMinimized = minimized;
      text.classList.toggle("hidden", minimized);
      pill.classList.toggle("minimized", minimized);
      if (minimized) {
        dailyPanelOpen = false;
      }
      renderDailyChecklistOverlay();
      minBtn.textContent = minimized ? "+" : "−";
      requestAnimationFrame(() => applyLauncherPositionStyles());
    });

    pill.addEventListener("click", () => {
      if (!isContextValid()) {
        window.location.reload();
        return;
      }
      const routeKind = classifySorareContext();
      const targetTab =
        routeKind === "craft"
          ? "craft"
          : routeKind === "quests" || routeKind === "collections"
            ? "collections"
            : routeKind === "lineups"
              ? "lineups"
              : routeKind === "market"
                ? "bargains"
                : undefined;
      try {
        chrome.runtime.sendMessage(
          {
            type: "OPEN_SIDE_PANEL",
            targetTab,
          },
          () => {
            if (chrome.runtime.lastError && badgeSubEl) {
              badgeSubEl.textContent = "Updated • Click to refresh";
            }
          },
        );
      } catch {
        window.location.reload();
      }
    });

    const dashBtn = document.createElement("button");
    dashBtn.type = "button";
    dashBtn.className = "min-btn";
    dashBtn.title = "Open Full Dashboard Website View";
    dashBtn.textContent = "⤢";
    dashBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!isContextValid()) {
        window.location.reload();
        return;
      }
      const routeKind = classifySorareContext();
      const targetTab =
        routeKind === "craft"
          ? "craft"
          : routeKind === "quests" || routeKind === "collections"
            ? "collections"
            : routeKind === "lineups"
              ? "lineups"
              : routeKind === "market"
                ? "bargains"
                : undefined;
      try {
        chrome.runtime.sendMessage({
          type: "OPEN_DASHBOARD_TAB",
          targetTab,
        });
      } catch {
        // Ignore
      }
    });

    const dailyBtn = document.createElement("button");
    dailyBtn.type = "button";
    dailyBtn.className = "daily-pill hidden";
    dailyPillBtnEl = dailyBtn;
    dailyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      // Auto-select context tab on first open based on current Sorare URL
      if (!dailyPanelOpen) {
        dailyPanelFilter = isSetModePage()
          ? "set"
          : /\/nba\/(play|lineups|pro)/i.test(window.location.pathname)
            ? "pro"
            : "all";
        if (autoOpenFlags.trackDailyTasks) {
          try {
            chrome.runtime.sendMessage({ type: "SYNC_DAILIES_FROM_OPEN_TABS" });
          } catch {
            // Ignore
          }
          schedulePageDailiesSync();
        }
      }
      dailyPanelOpen = !dailyPanelOpen;
      renderDailyChecklistOverlay();
    });

    const dailyPop = document.createElement("div");
    dailyPop.className = "daily-popover hidden";
    dailyPop.addEventListener("click", (e) => {
      e.stopPropagation();
    });
    dailyPopoverEl = dailyPop;

    wrap.append(pill, dailyBtn, dashBtn, minBtn);
    shadow.append(style, dailyPop, wrap);
    document.body.appendChild(host);
    launcherWrapEl = wrap;
    updateOverlayUI();
    renderDailyChecklistOverlay();
    applyLauncherPositionStyles();
    // Re-measure once Sorare finishes hydrating top-bar buttons (cart/wallet/profile) and launcher width settles.
    requestAnimationFrame(() => applyLauncherPositionStyles());
    window.setTimeout(() => applyLauncherPositionStyles(), 450);
    window.setTimeout(() => applyLauncherPositionStyles(), 1400);
  }

  function checkPendingLineupHud(): void {
    try {
      chrome.storage.local.get("jamassist_pending_lineup_hud", (raw) => {
        const pending = raw?.jamassist_pending_lineup_hud as
          | {
            playerNames?: string[];
            slots?: LineupHighlightSlot[];
            formatLabel?: string;
            projectedTotal?: number;
            autoHighlightFirst?: boolean;
            createdAt?: number;
          }
          | undefined;
        if (
          pending &&
          Array.isArray(pending.playerNames) &&
          pending.playerNames.length > 0 &&
          typeof pending.createdAt === "number" &&
          Date.now() - pending.createdAt < 120_000
        ) {
          void chrome.storage.local.remove("jamassist_pending_lineup_hud");
          showLineupChecklist(
            pending.playerNames,
            pending.formatLabel ?? "Lineup",
            pending.projectedTotal ?? 0,
            pending.slots,
            Boolean(pending.autoHighlightFirst),
          );
        }
      });
    } catch {
      // Ignore
    }
  }

  function checkPendingScrapHud(): void {
    try {
      chrome.storage.local.get("jamassist_pending_scrap_hud", (raw) => {
        const pending = raw?.jamassist_pending_scrap_hud as
          | {
            targets?: ScrapTargetPlayer[];
            totalCards?: number;
            totalEssence?: number;
            hasEstimates?: boolean;
            createdAt?: number;
          }
          | undefined;
        if (
          pending &&
          Array.isArray(pending.targets) &&
          pending.targets.length > 0 &&
          typeof pending.createdAt === "number" &&
          Date.now() - pending.createdAt < 120_000
        ) {
          void chrome.storage.local.remove("jamassist_pending_scrap_hud");
          showScrapHelperHud(
            pending.targets,
            pending.totalCards ?? pending.targets.reduce((s, t) => s + t.count, 0),
            pending.totalEssence ?? 0,
            Boolean(pending.hasEstimates),
          );
        }
      });
    } catch {
      // Ignore
    }
  }

  let lastScrapEssenceScanMs = 0;
  function scanVisibleScrapEssence(force = false): Record<string, number> {
    if (!/\/nba\/series\/my-cards\/cards\/common/i.test(window.location.href)) return {};
    const now = Date.now();
    if (!force && now - lastScrapEssenceScanMs < 1500) return {};
    lastScrapEssenceScanMs = now;
    try {
      stampVisibleCardSlugsFromLinks();
      const found: Record<string, number> = {};
      const seenCells = new Set<HTMLElement>();
      const nodes = document.querySelectorAll(
        '[data-jamassist-card-slug], video, [style*="--mask-shape"], a[href*="/nba/cards/"], a[href*="?card="], [data-card-slug], img[src*="assets.sorare.com"]',
      );
      for (const node of Array.from(nodes)) {
        if (!isElementVisible(node)) continue;
        const cell = findScrapCardCell(node) ?? pickClickableContainer(node) ?? node.parentElement;
        if (!cell || seenCells.has(cell)) continue;
        seenCells.add(cell);
        let ess = extractScrapEssenceFromTileText(cell.textContent ?? "");
        if (!ess) {
          // In active selection mode, Sorare shows the exact integer inside each card's fullWidth footer button (or "Undo (630)").
          const footerBtns = Array.from(cell.querySelectorAll("button")).filter(
            (b) => !b.closest("a[href]") && isElementVisible(b),
          );
          for (const b of footerBtns) {
            const rawTxt = (b.textContent ?? "").replace(/\s+/g, " ").trim();
            const undoMatch = rawTxt.match(/^undo\s*\(\s*([\d,\s]+)\s*\)$/i);
            const digitsOnly = undoMatch
              ? undoMatch[1].replace(/[\s,]+/g, "")
              : isScrapFooterEssenceButtonText(rawTxt)
                ? rawTxt.replace(/[\s,]+/g, "")
                : "";
            const hasFooterIcon =
              Array.from(b.querySelectorAll("svg")).some(
                (s) =>
                  s.getAttribute("viewBox") === "0 0 27 36" ||
                  s.getAttribute("data-icon") === "iconRotateLeft",
              ) || b.classList.contains("fullWidth");
            if (digitsOnly && hasFooterIcon) {
              const parsed = Number(digitsOnly);
              if (Number.isFinite(parsed) && parsed > 0 && parsed <= 25_000) {
                ess = parsed;
                break;
              }
            }
          }
        }
        if (!ess) continue;
        const slug =
          cell.getAttribute("data-jamassist-card-slug") ??
          extractCardSlugFromTextOrHref(
            node.getAttribute("data-card-slug") ??
            node.getAttribute("href") ??
            node.getAttribute("src") ??
            "",
          );
        if (slug && isValidContentCardSlug(slug)) {
          found[slug.toLowerCase()] = ess;
        }
      }
      if (Object.keys(found).length > 0 && isContextValid()) {
        chrome.runtime
          .sendMessage({ type: "DETECTED_SCRAP_ESSENCE_FROM_CONTENT", entries: found })
          .catch(() => { });
      }
      return found;
    } catch {
      return {};
    }
  }

  reportContext();
  syncBottomLauncherVisibility();
  if (isNbaSorareUrl(window.location.href)) {
    checkPendingLineupHud();
    checkPendingScrapHud();
    window.setTimeout(() => scanVisibleScrapEssence(), 1800);
    void decorateSorareCardTiles();
  }

  let dailiesSyncTimerA: number | null = null;
  let dailiesSyncTimerB: number | null = null;
  let dailiesSyncTimerC: number | null = null;
  function schedulePageDailiesSync(): void {
    if (!autoOpenFlags.trackDailyTasks) return;
    const href = window.location.href;
    if (!/\/nba\/(play|series)(\/|$|\?)/i.test(href)) return;
    const sendSync = () => {
      if (!isContextValid() || !autoOpenFlags.trackDailyTasks) return;
      try {
        chrome.runtime.sendMessage({
          type: "SORARE_PAGE_CONTEXT",
          url: window.location.href,
          isCraftPage: isCraftRoute(),
          username: detectUsername(),
          syncDailies: true,
        });
      } catch {
        // Ignore
      }
    };
    if (dailiesSyncTimerA !== null) window.clearTimeout(dailiesSyncTimerA);
    if (dailiesSyncTimerB !== null) window.clearTimeout(dailiesSyncTimerB);
    if (dailiesSyncTimerC !== null) window.clearTimeout(dailiesSyncTimerC);
    dailiesSyncTimerA = window.setTimeout(sendSync, 900);
    dailiesSyncTimerB = window.setTimeout(sendSync, 2500);
    dailiesSyncTimerC = window.setTimeout(sendSync, 5000);
  }
  schedulePageDailiesSync();

  let passiveScrapScanTimer: number | null = null;
  function schedulePassiveScrapEssenceScan(): void {
    if (!/\/nba\/series\/my-cards\/cards\/common/i.test(window.location.href)) return;
    if (passiveScrapScanTimer !== null) window.clearTimeout(passiveScrapScanTimer);
    passiveScrapScanTimer = window.setTimeout(() => {
      if (!isScrapSelectionModeActive()) return;
      void requestMainWorldScrapStamp().then(() => {
        scanVisibleScrapEssence(true);
      });
    }, 550);
  }

  // Trigger optional auto-open on user click when on craft / configured pages, light-dismiss popover, and re-sync dailies after in-page claims/submissions
  document.addEventListener(
    "click",
    (ev) => {
      tryAutoOpenOnGesture();
      schedulePageDailiesSync();
      schedulePassiveScrapEssenceScan();
      const target = (ev as { target?: unknown } | undefined)?.target;
      if (dailyPanelOpen) {
        const root = document.getElementById("jamassist-sorare-root");
        if (root && target !== root) {
          dailyPanelOpen = false;
          renderDailyChecklistOverlay();
        }
      }
      if (
        !(
          target instanceof Element &&
          target.closest(".jamassist-tag-popover, .jamassist-card-tag-btn")
        )
      ) {
        document
          .querySelectorAll<HTMLElement>(".jamassist-tag-popover")
          .forEach((p) => p.remove());
      }
    },
    { capture: true, passive: true },
  );

  window.addEventListener("keydown", (ev) => {
    const key = (ev as { key?: string } | undefined)?.key;
    if (key === "Escape") {
      if (dailyPanelOpen) {
        dailyPanelOpen = false;
        renderDailyChecklistOverlay();
      }
      document
        .querySelectorAll<HTMLElement>(".jamassist-tag-popover")
        .forEach((p) => p.remove());
    }
  });

  function extractCardSlugFromDom(
    href: string,
    link: HTMLElement,
    container: HTMLElement,
    playerSlug: string | null,
    rarity: string | null,
    ownedCardSlugs: string[],
  ): string | null {
    const dataCardSlug =
      link.getAttribute("data-card-slug") ??
      container.getAttribute("data-card-slug") ??
      link.closest<HTMLElement>("[data-card-slug]")?.getAttribute("data-card-slug") ??
      container.querySelector<HTMLElement>("[data-card-slug]")?.getAttribute("data-card-slug") ??
      null;
    const nestedHrefs: string[] = [];
    container
      .querySelectorAll<HTMLAnchorElement>('a[href*="card="], a[href*="/cards/"]')
      .forEach((a) => {
        const h = a.getAttribute("href");
        if (h) nestedHrefs.push(h);
      });
    const imgSrcs: string[] = [];
    container.querySelectorAll<HTMLImageElement>("img[src]").forEach((img) => {
      const s = img.getAttribute("src");
      if (s) imgSrcs.push(s);
    });
    const tileText = [
      container.textContent ?? "",
      ...Array.from(container.querySelectorAll<HTMLImageElement>("img[alt]")).map(
        (img) => img.getAttribute("alt") ?? "",
      ),
    ].join(" ");
    return extractCardSlugFromTextOrHref(href, {
      dataCardSlug,
      nestedHrefs,
      imgSrcs,
      tileText,
      playerSlug,
      rarity,
      ownedCardSlugs,
    });
  }

  function ensureCardOverlayStyles(): void {
    if (document.getElementById("jamassist-card-overlay-styles")) return;
    const style = document.createElement("style");
    style.id = "jamassist-card-overlay-styles";
    style.textContent = CARD_OVERLAY_STYLES_CSS;
    (document.head ?? document.documentElement).appendChild(style);
  }

  function extractVisitedClubUsername(href: string): string | null {
    try {
      const u = new URL(href);
      const m = u.pathname.match(
        /^(?:\/[a-z]{2}(?:-[a-z]{2,4})?)?\/(?:nba\/(?:my-club|club)|u)\/([a-z0-9_-]{2,40})(?:\/|$)/i,
      );
      const slug = m?.[1]?.toLowerCase() ?? null;
      return slug && isValidUserSlug(slug) ? slug : null;
    } catch {
      return null;
    }
  }

  async function ensurePublicGalleryTagsForRoute(): Promise<void> {
    const visitedUser = extractVisitedClubUsername(window.location.href);
    if (!visitedUser) {
      publicGalleryTagsUser = "";
      publicGalleryTagsMap = {};
      return;
    }
    if (visitedUser === publicGalleryTagsUser) return;
    publicGalleryTagsUser = visitedUser;
    publicGalleryTagsMap = {};
    try {
      const resp = (await chrome.runtime.sendMessage({
        type: "CLOUD_FETCH_PUBLIC_TAGS",
        username: visitedUser,
      })) as { ok?: boolean; data?: { tags?: Record<string, string> } } | undefined;
      if (resp?.ok && resp.data?.tags && publicGalleryTagsUser === visitedUser) {
        publicGalleryTagsMap = resp.data.tags;
      } else if (publicGalleryTagsUser === visitedUser) {
        publicGalleryTagsUser = "";
      }
    } catch {
      if (publicGalleryTagsUser === visitedUser) {
        publicGalleryTagsUser = "";
      }
    }
  }

  function detectRarityFromHrefOrRoute(cardSlug: string | null, href: string): string | null {
    const slugMatch = (cardSlug ?? href).match(
      /-\d{4}-(common|limited|rare|super_rare|unique)(?:-|$)/i,
    );
    if (slugMatch?.[1]) return slugMatch[1].toLowerCase();
    const urlText = `${href} ${window.location.href}`.toLowerCase();
    if (/\/super[_-]rare\b|rarity=super_rare/.test(urlText)) return "super_rare";
    if (/\/limited\b|rarity=limited/.test(urlText)) return "limited";
    if (/\/rare\b|rarity=rare/.test(urlText)) return "rare";
    if (/\/unique\b|rarity=unique/.test(urlText)) return "unique";
    if (/\/common\b|\/series\//.test(urlText)) return "common";
    return null;
  }

  function isOwnProGalleryRoute(): boolean {
    const p = window.location.pathname.toLowerCase();
    if (p.includes("/nba/series/")) return false;
    if (p.includes("/nba/my-cards")) return true;
    const visitedUser = extractVisitedClubUsername(window.location.href);
    return Boolean(visitedUser && overlayLookup.ownUsername && visitedUser === overlayLookup.ownUsername);
  }

  interface TagVisualSpec {
    value: "keep" | "sell" | "core" | "trade";
    label: string;
    shortLabel: string;
    dot: string;
    text: string;
    activeText: string;
    pillBg: string;
    pillBorder: string;
    activeBg: string;
    activeBorder: string;
  }

  // Matches GalleryTab's CARD_TAG_META palette while harmonizing with the frosted obsidian on-page overlay.
  const ON_PAGE_TAG_SPECS: readonly TagVisualSpec[] = [
    {
      value: "keep",
      label: "Keep",
      shortLabel: "KEEP",
      dot: "#34d399",
      text: "#a7f3d0",
      activeText: "#d1fae5",
      pillBg: "linear-gradient(180deg, rgba(16, 185, 129, 0.28), rgba(6, 78, 59, 0.45)), rgba(11, 16, 27, 0.94)",
      pillBorder: "rgba(52, 211, 153, 0.72)",
      activeBg: "rgba(16, 185, 129, 0.28)",
      activeBorder: "rgba(110, 231, 183, 0.85)",
    },
    {
      value: "sell",
      label: "Sell",
      shortLabel: "SELL",
      dot: "#fb7185",
      text: "#fecdd3",
      activeText: "#ffe4e6",
      pillBg: "linear-gradient(180deg, rgba(244, 63, 94, 0.28), rgba(136, 19, 55, 0.45)), rgba(11, 16, 27, 0.94)",
      pillBorder: "rgba(251, 113, 133, 0.72)",
      activeBg: "rgba(244, 63, 94, 0.28)",
      activeBorder: "rgba(253, 164, 175, 0.85)",
    },
    {
      value: "core",
      label: "Core",
      shortLabel: "CORE",
      dot: "#38bdf8",
      text: "#bae6fd",
      activeText: "#e0f2fe",
      pillBg: "linear-gradient(180deg, rgba(14, 165, 233, 0.28), rgba(12, 74, 110, 0.45)), rgba(11, 16, 27, 0.94)",
      pillBorder: "rgba(56, 189, 248, 0.72)",
      activeBg: "rgba(14, 165, 233, 0.28)",
      activeBorder: "rgba(125, 211, 252, 0.85)",
    },
    {
      value: "trade",
      label: "Trade",
      shortLabel: "TRADE",
      dot: "#fbbf24",
      text: "#fde68a",
      activeText: "#fef3c7",
      pillBg: "linear-gradient(180deg, rgba(245, 158, 11, 0.28), rgba(120, 53, 15, 0.45)), rgba(11, 16, 27, 0.94)",
      pillBorder: "rgba(251, 191, 36, 0.72)",
      activeBg: "rgba(245, 158, 11, 0.28)",
      activeBorder: "rgba(252, 211, 77, 0.85)",
    },
  ];

  function getTagVisualSpec(tag: string | null): TagVisualSpec | null {
    if (!tag) return null;
    return ON_PAGE_TAG_SPECS.find((s) => s.value === tag) ?? null;
  }

  function applyCardTagButtonStyle(
    btn: HTMLButtonElement,
    tag: string | null,
    layout: "tile" | "inline" = "tile",
  ): void {
    const spec = getTagVisualSpec(tag);
    btn.dataset.activeTag = tag ?? "";
    btn.replaceChildren();
    if (spec) {
      const dot = document.createElement("span");
      dot.style.width = layout === "inline" ? "7px" : "5.5px";
      dot.style.height = layout === "inline" ? "7px" : "5.5px";
      dot.style.borderRadius = "999px";
      dot.style.background = spec.dot;
      dot.style.boxShadow = `0 0 6px ${spec.dot}`;
      dot.style.flexShrink = "0";
      const txt = document.createElement("span");
      txt.textContent = spec.shortLabel;
      btn.append(dot, txt);
    } else {
      btn.textContent = "+ Tag";
    }
    if (layout === "inline") {
      btn.style.position = "relative";
      btn.style.bottom = "";
      btn.style.right = "";
      btn.style.left = "";
      btn.style.height = "34px";
      btn.style.padding = "0 12px";
      btn.style.fontSize = "11.5px";
    } else {
      btn.style.position = "absolute";
      btn.style.bottom = "7px";
      btn.style.right = "7px";
      btn.style.left = "";
      btn.style.height = "";
      btn.style.padding = spec ? "2.5px 7px" : "2.5px 7.5px";
      btn.style.fontSize = "9.5px";
    }
    btn.style.zIndex = "25";
    btn.style.pointerEvents = "auto";
    btn.style.borderRadius = "999px";
    btn.style.fontWeight = "700";
    btn.style.letterSpacing = "0.03em";
    btn.style.cursor = "pointer";
    btn.style.fontFamily =
      '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, ui-sans-serif, system-ui, sans-serif';
    btn.style.boxShadow =
      "inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 4px 10px rgba(0, 0, 0, 0.58)";
    if (spec) {
      btn.style.background = spec.pillBg;
      btn.style.border = `1px solid ${spec.pillBorder}`;
      btn.style.color = spec.text;
    } else {
      btn.style.background = "rgba(11, 16, 27, 0.92)";
      btn.style.border = "1px solid rgba(255, 255, 255, 0.22)";
      btn.style.color = "#cbd5e1";
    }
  }

  function openTagPopoverForButton(
    tagBtn: HTMLButtonElement,
    anchorEl: HTMLElement,
    cardSlug: string,
    placement: "above-right" | "below-right",
  ): void {
    const existingHere = anchorEl.querySelector<HTMLElement>(".jamassist-tag-popover");
    document
      .querySelectorAll<HTMLElement>(".jamassist-tag-popover")
      .forEach((p) => p.remove());
    if (existingHere) return;

    const layout: "tile" | "inline" =
      tagBtn.classList.contains("jamassist-detail-tag-btn") ? "inline" : "tile";
    const pop = document.createElement("div");
    pop.className = "jamassist-tag-popover";
    pop.setAttribute("role", "menu");
    pop.style.position = "absolute";
    if (placement === "below-right") {
      pop.style.top = "calc(100% + 6px)";
      pop.style.right = "0px";
    } else {
      pop.style.bottom = "30px";
      pop.style.right = "7px";
    }
    pop.style.zIndex = "42";
    pop.style.display = "flex";
    pop.style.flexDirection = "column";
    pop.style.gap = "2px";
    pop.style.minWidth = "112px";
    pop.style.padding = "5px";
    pop.style.borderRadius = "12px";
    pop.style.background = "rgba(11, 16, 27, 0.96)";
    pop.style.border = "1px solid rgba(255, 255, 255, 0.16)";
    pop.style.boxShadow =
      "inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 14px 28px rgba(0, 0, 0, 0.82)";
    pop.style.backdropFilter = "blur(14px) saturate(145%)";
    pop.style.fontFamily =
      '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, ui-sans-serif, system-ui, sans-serif';
    pop.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
    });

    const hdr = document.createElement("div");
    hdr.textContent = "CARD TAG";
    hdr.style.padding = "2px 6px 4px";
    hdr.style.fontSize = "8.5px";
    hdr.style.fontWeight = "800";
    hdr.style.letterSpacing = "0.08em";
    hdr.style.color = "#94a3b8";
    pop.appendChild(hdr);

    const curTag = overlayLookup.ownCardTags[cardSlug] ?? null;
    const commitTag = (nextVal: "keep" | "sell" | "core" | "trade" | null) => {
      if (nextVal) overlayLookup.ownCardTags[cardSlug] = nextVal;
      else delete overlayLookup.ownCardTags[cardSlug];
      applyCardTagButtonStyle(tagBtn, nextVal, layout);
      pop.remove();
      try {
        chrome.runtime.sendMessage({
          type: "SET_CARD_TAG_FROM_CONTENT",
          cardSlug,
          tag: nextVal,
        });
      } catch {
        // Ignore
      }
    };

    for (const opt of ON_PAGE_TAG_SPECS) {
      const itemBtn = document.createElement("button");
      itemBtn.type = "button";
      itemBtn.className = "jamassist-tag-opt";
      itemBtn.setAttribute("role", "menuitem");
      const active = curTag === opt.value;
      if (active) itemBtn.dataset.active = "true";

      const left = document.createElement("span");
      left.style.display = "inline-flex";
      left.style.alignItems = "center";
      left.style.gap = "6px";
      const dot = document.createElement("span");
      dot.style.width = "6.5px";
      dot.style.height = "6.5px";
      dot.style.borderRadius = "999px";
      dot.style.background = opt.dot;
      dot.style.boxShadow = active ? `0 0 7px ${opt.dot}` : "none";
      dot.style.flexShrink = "0";
      const lbl = document.createElement("span");
      lbl.textContent = opt.label;
      left.append(dot, lbl);
      itemBtn.appendChild(left);

      if (active) {
        const chk = document.createElement("span");
        chk.textContent = "✓";
        chk.style.fontSize = "9.5px";
        chk.style.fontWeight = "800";
        itemBtn.appendChild(chk);
        itemBtn.style.background = opt.activeBg;
        itemBtn.style.borderColor = opt.activeBorder;
        itemBtn.style.color = opt.activeText;
      } else {
        itemBtn.style.color = opt.text;
      }

      itemBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        commitTag(active ? null : opt.value);
      });
      pop.appendChild(itemBtn);
    }

    if (curTag) {
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "jamassist-tag-clear";
      clearBtn.setAttribute("role", "menuitem");
      clearBtn.textContent = "Clear Tag";
      clearBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        commitTag(null);
      });
      pop.appendChild(clearBtn);
    }

    anchorEl.appendChild(pop);
  }

  function injectCardDetailTagControl(): void {
    const rawSlug = extractCardSlugFromTextOrHref(window.location.href) ?? "";
    if (!rawSlug || !isValidContentCardSlug(rawSlug)) {
      document.querySelectorAll<HTMLElement>(".jamassist-detail-tag-wrap").forEach((el) => el.remove());
      return;
    }
    const rarity = detectRarityFromHrefOrRoute(rawSlug, window.location.href);
    if (rarity === "common") return;

    const existing = document.querySelector<HTMLElement>(
      `.jamassist-detail-tag-wrap[data-card-slug="${rawSlug}"]`,
    );
    if (existing) return;

    document.querySelectorAll<HTMLElement>(".jamassist-detail-tag-wrap").forEach((el) => el.remove());
    const visibleDialog = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).find((d) =>
      isElementVisible(d),
    );
    const searchRoot = visibleDialog ?? document.querySelector("main") ?? document.body;
    if (!searchRoot) return;

    const buttons = searchRoot.querySelectorAll<HTMLElement>("button, a");
    let listBtn: HTMLElement | null = null;
    for (const el of buttons) {
      const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (/^(?:list my card|edit listing|cancel listing|unlist)$/i.test(txt) && isElementVisible(el)) {
        listBtn = el;
        break;
      }
    }
    if (!listBtn || !listBtn.parentElement) return;

    const parent = listBtn.parentElement;
    const wrap = document.createElement("div");
    wrap.className = "jamassist-detail-tag-wrap";
    wrap.dataset.cardSlug = rawSlug;
    wrap.style.position = "relative";
    wrap.style.display = "inline-flex";
    wrap.style.alignItems = "center";
    wrap.style.flexShrink = "0";
    wrap.style.marginRight = "8px";
    try {
      const parentCs = window.getComputedStyle(parent);
      if (
        parentCs.display.includes("flex") &&
        parentCs.flexDirection !== "column" &&
        parentCs.justifyContent === "space-between" &&
        listBtn.previousElementSibling
      ) {
        wrap.style.marginLeft = "auto";
      }
    } catch {
      // Ignore style inspect errors in VM DOM
    }

    const tagBtn = document.createElement("button");
    tagBtn.type = "button";
    tagBtn.className = "jamassist-card-tag-btn jamassist-detail-tag-btn";
    tagBtn.dataset.cardSlug = rawSlug;
    applyCardTagButtonStyle(tagBtn, overlayLookup.ownCardTags[rawSlug] ?? null, "inline");
    tagBtn.title = "Choose card tag (Keep / Sell / Core / Trade)";
    tagBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openTagPopoverForButton(tagBtn, wrap, rawSlug, "below-right");
    });

    wrap.appendChild(tagBtn);
    parent.insertBefore(wrap, listBtn);
  }

  function detectRightTopOverlayGutter(host: HTMLElement, tileRect: DOMRect, compactTile: boolean): number {
    // Always reserve enough gutter on the right for Sorare's hover action buttons (Add to list)
    // and top-right OUT / GTD status badges inside the card host.
    let gutter = compactTile ? 38 : 60;
    const candidates = host.querySelectorAll<HTMLElement>(
      'button, [role="button"], [aria-label*="list" i], [aria-label*="out" i], [aria-label*="gtd" i], [aria-label*="menu" i], span, div, svg',
    );
    let checked = 0;
    for (const el of candidates) {
      if (checked >= 60) break;
      if (
        el.classList.contains("jamassist-card-overlay-pill") ||
        el.classList.contains("jamassist-card-tag-btn") ||
        el.closest(".jamassist-tag-popover")
      ) {
        continue;
      }
      checked += 1;
      const r = el.getBoundingClientRect();
      if (r.width < 12 || r.height < 12 || r.width > tileRect.width * 0.48 || r.height > 46) {
        continue;
      }
      const nearTop = r.top >= tileRect.top - 4 && r.bottom <= tileRect.top + 52;
      const nearRight = r.right >= tileRect.right - 26 && r.left >= tileRect.left + tileRect.width * 0.45;
      if (nearTop && nearRight) {
        const needed = Math.ceil(tileRect.right - r.left + 8);
        if (needed > gutter) gutter = needed;
      }
    }
    const maxGutter = Math.max(compactTile ? 38 : 60, Math.floor(tileRect.width * 0.46));
    return Math.min(gutter, maxGutter);
  }

  async function decorateSorareCardTiles(): Promise<void> {
    if (decoratingBusy) return;
    if (
      !autoOpenFlags.autoShowInPageWizards ||
      !autoOpenFlags.showCardOverlays ||
      !isNbaSorareUrl(window.location.href)
    ) {
      clearDecoratedCardOverlays();
      return;
    }
    decoratingBusy = true;
    let hasMoreAnchors = false;
    try {
      ensureCardOverlayStyles();
      injectCardDetailTagControl();
      await ensurePublicGalleryTagsForRoute();
      const anchors = Array.from(
        document.querySelectorAll<HTMLAnchorElement>(
          'a[href*="/nba/cards/"], a[href*="/cards/"], a[href*="/nba/players/"], a[href*="card="], a[href*="player="]',
        ),
      ).filter((a) => !a.dataset.jamassistDecorated && isElementVisible(a));

      if (anchors.length === 0) return;
      const targets = anchors.slice(0, 60);
      hasMoreAnchors = anchors.length > targets.length;
      const BATCH = 20;
      const canTagProCards = isOwnProGalleryRoute();
      const onOwnCardsOrLineups = isOwnCardsOrLineupsRoute(
        window.location.href,
        overlayLookup.ownUsername,
      );
      const ownedCardSlugs = Array.from(
        new Set([
          ...Object.keys(overlayLookup.byCardSlug),
          ...Object.keys(overlayLookup.ownCardTags),
        ]),
      );

      for (let i = 0; i < targets.length; i += BATCH) {
        const chunk = targets.slice(i, i + BATCH);
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            for (const link of chunk) {
              link.dataset.jamassistDecorated = "1";
              const hrefAttr = link.getAttribute("href") ?? "";

              const container =
                (link.closest("article, [data-testid*='card' i], li") as HTMLElement | null) ??
                link;
              // Attach overlay to the non-scaled outer wrapper when safe so Chromium hover transitions never blur pills.
              const parentEl = container.parentElement;
              const containerRect = container.getBoundingClientRect();
              const parentRect = parentEl?.getBoundingClientRect() ?? containerRect;
              const vw = window.innerWidth || 1280;
              const useOuterHost =
                Boolean(parentEl) &&
                parentEl !== document.body &&
                !/^(BODY|MAIN|SECTION|UL|HEADER|NAV|ASIDE|FOOTER)$/i.test(parentEl!.tagName) &&
                parentEl!.querySelectorAll(
                  'a[href*="/nba/cards/"], a[href*="/cards/"], a[href*="/nba/players/"], a[href*="card="], a[href*="player="]',
                ).length === 1 &&
                parentRect.width >= 56 &&
                parentRect.height >= 56 &&
                parentRect.width <= containerRect.width + 64 &&
                parentRect.height <= containerRect.height + 110 &&
                parentRect.width < vw * 0.55;
              const hostContainer = useOuterHost ? parentEl! : container;
              if (hostContainer.querySelector(".jamassist-card-overlay-pill")) continue;
              const rect =
                useOuterHost && parentRect.width >= 56 && parentRect.height >= 56
                  ? parentRect
                  : containerRect;
              if (rect.width < 56 || rect.height < 56 || rect.width > 420 || rect.height > 620) continue;

              const routeRarity = detectRarityFromHrefOrRoute(null, hrefAttr);
              let slug = extractPlayerSlugFromHref(hrefAttr);
              const cardSlug = extractCardSlugFromDom(
                hrefAttr,
                link,
                hostContainer,
                slug,
                routeRarity,
                ownedCardSlugs,
              );
              if (!slug && cardSlug) {
                slug = extractPlayerSlugFromHref(`/nba/cards/${cardSlug}`);
              }
              if (!slug) continue;

              const cardMeta = cardSlug ? overlayLookup.byCardSlug[cardSlug] : undefined;
              const rarity =
                cardMeta?.rarity ?? detectRarityFromHrefOrRoute(cardSlug, hrefAttr);
              const bucket = rarity ? overlayLookup.byRarity[rarity] : undefined;
              const isCommonCard = rarity === "common";
              const activeBucket =
                bucket ??
                (isCommonCard
                  ? { ownedSet: new Set<string>(), firstOwnerSet: new Set<string>(), hotMap: {} }
                  : overlayLookup);

              const tags: string[] = [];
              const publicTag = cardSlug ? publicGalleryTagsMap[cardSlug] : undefined;
              const ownTag =
                cardSlug && !isCommonCard ? overlayLookup.ownCardTags[cardSlug] : undefined;
              if (publicTag) {
                tags.push(`TAG: ${publicTag.toUpperCase()}`);
              } else if (!canTagProCards && ownTag) {
                tags.push(`TAG: ${ownTag.toUpperCase()}`);
              }
              if (cardMeta?.sealed) {
                tags.push("🔒 SEALED");
              }
              if (!onOwnCardsOrLineups) {
                if (cardMeta ? cardMeta.isFirstOwner : activeBucket.firstOwnerSet.has(slug)) {
                  tags.push("✅ 1ST");
                } else if (cardMeta || activeBucket.ownedSet.has(slug)) {
                  tags.push("✅ OWNED");
                }
                if (
                  !isCommonCard &&
                  DRAFT_26_SLUGS.has(slug) &&
                  !(cardMeta ? cardMeta.isFirstOwner : activeBucket.firstOwnerSet.has(slug))
                ) {
                  tags.push("🏆 Draft 26'");
                }
              }
              const hotLabel = cardMeta?.hotLabel ?? activeBucket.hotMap[slug];
              if (hotLabel) {
                const cleanHot = hotLabel.replace(/🔥/g, "").trim();
                if (cleanHot) tags.push(`🔥 ${cleanHot}`);
              }

              const cs = window.getComputedStyle(hostContainer);
              if (cs.position === "static") {
                hostContainer.style.position = "relative";
              }
              hostContainer.classList.add("jamassist-card-overlay-host");

              if (tags.length > 0) {
                const compactTile = rect.width < 115;
                const leftInset = compactTile ? 5 : 7;
                const pill = document.createElement("div");
                pill.className = "jamassist-card-overlay-pill";
                // Keep full tags string in textContent: CSS ellipsis caps at 1 line at rest,
                // and hover wraps cleanly downwards without shrinking font size or touching right-side buttons.
                pill.textContent = tags.join(" • ");
                pill.title = tags.join(" • ");
                pill.style.position = "absolute";
                pill.style.top = compactTile ? "5px" : "7px";
                pill.style.left = `${leftInset}px`;
                pill.style.zIndex = "20";
                pill.style.pointerEvents = "none";
                pill.style.padding = compactTile ? "1.5px 5.5px" : "2.5px 7.5px";
                pill.style.borderRadius = "10px";
                pill.style.fontSize = compactTile ? "9px" : "10px";
                pill.style.fontWeight = "700";
                pill.style.letterSpacing = "0.01em";
                pill.style.fontFamily =
                  '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, ui-sans-serif, system-ui, sans-serif';
                pill.style.background = "rgba(11, 16, 27, 0.94)";
                const isDraft = tags[0].includes("Draft");
                const isFirst = tags[0].includes("1ST");
                const isHot = tags[0].includes("🔥");
                const isSealed = tags[0].includes("SEALED");
                pill.style.color = isSealed
                  ? "#ddd6fe"
                  : isDraft
                    ? "#fde68a"
                    : isFirst
                      ? "#6ee7b7"
                      : isHot
                        ? "#7dd3fc"
                        : "#e2e8f0";
                pill.style.border = isSealed
                  ? "1px solid rgba(167, 139, 250, 0.55)"
                  : isDraft
                    ? "1px solid rgba(251, 191, 36, 0.55)"
                    : isFirst
                      ? "1px solid rgba(52, 211, 153, 0.52)"
                      : isHot
                        ? "1px solid rgba(56, 189, 248, 0.48)"
                        : "1px solid rgba(255, 255, 255, 0.22)";
                pill.style.boxShadow =
                  "inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 4px 10px rgba(0, 0, 0, 0.55)";
                hostContainer.appendChild(pill);

                // Measure safe zone left of Sorare's right-side hover buttons & OUT/GTD badge,
                // refreshing on mouseenter when Sorare mounts/shows hover-only Add-to-List buttons.
                const syncPillSafeWidth = () => {
                  const liveRect = hostContainer.getBoundingClientRect();
                  const effectiveRect = liveRect.width >= 56 ? liveRect : rect;
                  const liveRightGutter = detectRightTopOverlayGutter(
                    hostContainer,
                    effectiveRect,
                    compactTile,
                  );
                  pill.style.setProperty(
                    "--jam-safe-w",
                    `calc(100% - ${leftInset + liveRightGutter}px)`,
                  );
                };
                syncPillSafeWidth();
                if (!hostContainer.dataset.jamHoverScaleBound) {
                  hostContainer.dataset.jamHoverScaleBound = "1";
                  hostContainer.addEventListener(
                    "mouseenter",
                    () => {
                      const activePill = hostContainer.querySelector<HTMLElement>(
                        ".jamassist-card-overlay-pill",
                      );
                      if (!activePill) return;
                      const liveRect = hostContainer.getBoundingClientRect();
                      if (liveRect.width < 56) return;
                      const isCompact = liveRect.width < 115;
                      const lInset = isCompact ? 5 : 7;
                      const liveRightGutter = detectRightTopOverlayGutter(
                        hostContainer,
                        liveRect,
                        isCompact,
                      );
                      activePill.style.setProperty(
                        "--jam-safe-w",
                        `calc(100% - ${lInset + liveRightGutter}px)`,
                      );
                    },
                    { passive: true },
                  );
                }
              }

              // On the manager's own Pro gallery, provide a bottom-right Gallery-matched frosted popover Tag menu (non-Common cards only).
              if (
                canTagProCards &&
                cardSlug &&
                !isCommonCard &&
                rect.width >= 96 &&
                !hostContainer.querySelector(".jamassist-card-tag-btn")
              ) {
                const tagBtn = document.createElement("button");
                tagBtn.type = "button";
                tagBtn.className = "jamassist-card-tag-btn";
                tagBtn.setAttribute("data-jamassist-tag-btn", "1");
                tagBtn.dataset.cardSlug = cardSlug;
                applyCardTagButtonStyle(tagBtn, ownTag ?? null, "tile");
                tagBtn.title = "Choose card tag (Keep / Sell / Core / Trade)";
                tagBtn.addEventListener("click", (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openTagPopoverForButton(tagBtn, hostContainer, cardSlug, "above-right");
                });
                hostContainer.appendChild(tagBtn);
              }
            }
            resolve();
          });
        });
        const g = globalThis as { scheduler?: { yield?: () => Promise<void> } };
        if (g.scheduler?.yield) {
          await g.scheduler.yield();
        }
      }
    } finally {
      decoratingBusy = false;
      if (redecoratePending) {
        const shouldClear = clearBeforeRedecorate;
        redecoratePending = false;
        clearBeforeRedecorate = false;
        if (shouldClear) clearDecoratedCardOverlays();
        void decorateSorareCardTiles();
      } else if (hasMoreAnchors) {
        window.setTimeout(() => {
          void decorateSorareCardTiles();
        }, 80);
      }
    }
  }

  const handleSpaNavigation = () => {
    const pathnameChanged = window.location.pathname !== lastPathname;
    if (pathnameChanged) {
      lastPathname = window.location.pathname;
      clearDecoratedCardOverlays();
    }
    if (window.location.href !== lastHref) {
      lastHref = window.location.href;
      autoOpenedThisRoute = false;
    }
    if (isNbaSorareUrl(window.location.href)) {
      checkPendingLineupHud();
    }
    syncBottomLauncherVisibility(true);
    reportContext();
    schedulePageDailiesSync();
    renderDailyChecklistOverlay();
    applyLauncherPositionStyles();
    if (isNbaSorareUrl(window.location.href)) {
      injectCardDetailTagControl();
      void decorateSorareCardTiles();
    } else {
      document.querySelectorAll<HTMLElement>(".jamassist-detail-tag-wrap").forEach((el) => el.remove());
    }
    syncLiveCraftOverlayOnRoute();
  };

  function reportEssenceFast(): void {
    sendEssenceBalancesAndTriggerSync();
    reportCollectProgressIfChanged();
    checkPurchaseOrClaimFeedback();
    checkAdventCooldownDom();
    const wallet = detectWalletBalances();
    if (wallet) {
      const wSig = JSON.stringify(wallet);
      if (wSig !== lastSentWalletSig) {
        lastSentWalletSig = wSig;
        const { energyApproximate, ...walletPayload } = wallet;
        try {
          chrome.runtime.sendMessage({
            type: "DETECTED_WALLET_FROM_CONTENT",
            wallet: walletPayload,
            ...(energyApproximate ? { energyApproximate: true } : {}),
          });
        } catch {
          // Ignore
        }
      }
    }
    const cooldown = detectCardBoostCooldownFromDom();
    if (cooldown) {
      const cSig = `${cooldown.cardSlug}:${cooldown.cooldownLabel}`;
      if (cSig !== lastSentCooldownSig) {
        lastSentCooldownSig = cSig;
        try {
          chrome.runtime.sendMessage({
            type: "DETECTED_BOOST_COOLDOWN_FROM_CONTENT",
            cardSlug: cooldown.cardSlug,
            cooldownLabel: cooldown.cooldownLabel,
            expiresAtMs: cooldown.expiresAtMs,
          });
        } catch {
          // Ignore
        }
      }
    }
    const now = Date.now();
    if (now - lastAccountStateSyncAt >= 2000 && isNbaSorareUrl(window.location.href)) {
      lastAccountStateSyncAt = now;
      try {
        chrome.runtime.sendMessage({ type: "SYNC_ACCOUNT_STATE_FROM_TABS" });
      } catch {
        // Ignore
      }
    }
  }

  window.addEventListener("popstate", handleSpaNavigation);
  window.addEventListener("hashchange", handleSpaNavigation);
  window.addEventListener("focus", reportEssenceFast);
  if (typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) reportEssenceFast();
    });
    document.addEventListener(
      "click",
      () => {
        if (!isCraftRoute() || !isNbaSorareUrl(window.location.href)) return;
        if (craftClickPollTimer !== null) window.clearTimeout(craftClickPollTimer);
        craftClickPollTimer = window.setTimeout(() => {
          craftClickPollTimer = null;
          lastCraftPollAt = 0;
          pollLiveCraftAnalysis(false);
        }, 280);
      },
      true,
    );
  }
  if (typeof window.setInterval === "function") {
    window.setInterval(() => {
      if (!document.hidden) {
        reportEssenceFast();
        if (isCraftRoute() && isNbaSorareUrl(window.location.href)) {
          pollLiveCraftAnalysis(false);
        }
      }
    }, 1500);
  }
  window.addEventListener("resize", () => {
    applyLauncherPositionStyles();
    clampCraftOverlayPositionToViewport();
    scheduleCraftCardBadgePositionUpdate();
  });
  window.addEventListener(
    "scroll",
    () => {
      if (craftBadgeHostEl) scheduleCraftCardBadgePositionUpdate();
    },
    { passive: true },
  );
  const navApi = (
    window as Window & {
      navigation?: { addEventListener?: (type: string, listener: () => void) => void };
    }
  ).navigation;
  navApi?.addEventListener?.("currententrychange", handleSpaNavigation);

  const observer = new MutationObserver(() => {
    syncBottomLauncherVisibility(false);
    if (essenceObserverTimer === null) {
      essenceObserverTimer = window.setTimeout(() => {
        essenceObserverTimer = null;
        reportEssenceFast();
      }, 90);
    }
    if (observerTimer !== null) return;
    observerTimer = window.setTimeout(() => {
      observerTimer = null;
      handleSpaNavigation();
    }, 300);
  });

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  interface LineupHighlightSlot {
    slotLabel: string;
    cardSlug: string;
    playerName: string;
    rarity: string;
    seasonYear: number;
    isCaptain: boolean;
    pictureUrl?: string | null;
    starCost?: number | null;
    projectedPts?: number | null;
    teamSlug?: string | null;
    cardEdition?: string | null;
    powerMultiplier?: number | null;
    skin?: string | null;
    variantName?: string | null;
  }

  let lastDrawerStampAt = 0;
  let pendingDrawerStamp: Promise<number> | null = null;
  let activeHudCleanup: (() => void) | null = null;

  function requestDrawerCellStamp(force = false): Promise<number> {
    const now = Date.now();
    if (pendingDrawerStamp && !force) return pendingDrawerStamp;
    if (!force && now - lastDrawerStampAt < 350) return Promise.resolve(0);
    const runPromise = new Promise<number>((resolve) => {
      let settled = false;
      const done = (count: number, succeeded: boolean) => {
        if (settled) return;
        settled = true;
        if (pendingDrawerStamp === runPromise) pendingDrawerStamp = null;
        if (succeeded) lastDrawerStampAt = Date.now();
        resolve(count);
      };
      const timer = window.setTimeout(() => done(0, false), 700);
      try {
        chrome.runtime.sendMessage({ type: "STAMP_DRAWER_CARD_CELLS" }, (res) => {
          window.clearTimeout(timer);
          void chrome.runtime.lastError;
          const cnt =
            res && typeof res === "object" && typeof (res as { data?: unknown }).data === "number"
              ? ((res as { data: number }).data)
              : 0;
          done(cnt, cnt > 0 || Boolean(res));
        });
      } catch {
        window.clearTimeout(timer);
        done(0, false);
      }
    });
    pendingDrawerStamp = runPromise;
    return runPromise;
  }

  function clearActiveTileHighlight(): void {
    if (activeHighlightTimer !== null) {
      window.clearTimeout(activeHighlightTimer);
      activeHighlightTimer = null;
    }
    if (activeHighlightedTile) {
      activeHighlightedTile.style.outline = "";
      activeHighlightedTile.style.outlineOffset = "";
      activeHighlightedTile = null;
    }
  }

  function isElementVisible(el: Element): el is HTMLElement {
    if (!(el instanceof HTMLElement)) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isInsideExtensionOrNav(el: Element): boolean {
    if (el.closest("#jamassist-sorare-root, #jamassist-lineup-hud, nav")) return true;
    const hdr = el.closest("header");
    return Boolean(hdr && isTopLevelSiteHeaderElement(hdr));
  }

  function findDrawerSearchInput(): HTMLInputElement | null {
    const drawerRoots = getVisibleDrawerRoots();
    const mainEl = document.querySelector("main");
    const roots: HTMLElement[] = [...drawerRoots];
    if (mainEl instanceof HTMLElement && isElementVisible(mainEl) && !roots.includes(mainEl)) {
      roots.push(mainEl);
    }
    if (document.body && !roots.includes(document.body)) {
      roots.push(document.body);
    }
    for (const root of roots) {
      const inputs = Array.from(
        root.querySelectorAll('input[type="search"], input[type="text"], input:not([type])'),
      ).filter((el): el is HTMLInputElement => {
        if (!(el instanceof HTMLInputElement)) return false;
        if (!isElementVisible(el) || el.disabled || el.readOnly) return false;
        if (isInsideExtensionOrNav(el)) return false;
        if (el.closest('[data-field-card="true"]')) return false;
        const hint = `${el.placeholder} ${el.getAttribute("aria-label") ?? ""} ${el.name}`;
        return !isGlobalSiteSearchInput(false, hint);
      });
      const hinted = inputs.find((inp) => {
        const hint = `${inp.placeholder} ${inp.getAttribute("aria-label") ?? ""} ${inp.name}`.toLowerCase();
        return /search|player|filter|name|card/.test(hint);
      });
      if (hinted) return hinted;
      if (inputs.length > 0) return inputs[0];
    }
    return null;
  }

  function clickCardTileSafely(tile: HTMLElement): void {
    const tag = tile.tagName.toUpperCase();
    let clickTarget: HTMLElement = tile;
    if (tag !== "BUTTON") {
      const nested = Array.from(
        tile.querySelectorAll("button, a, [role='button']"),
      ).filter((el): el is HTMLElement => isElementVisible(el));
      if (nested.length > 0) {
        const idx = pickCardClickTarget(
          nested.map((el) => {
            const r = el.getBoundingClientRect();
            const elTag = el.tagName.toUpperCase();
            return {
              tagName: el.tagName,
              text: el.textContent ?? el.getAttribute("aria-label") ?? "",
              width: r.width,
              height: r.height,
              href: elTag === "A" ? el.getAttribute("href") : null,
              isDialogTrigger: el.getAttribute("aria-haspopup") === "dialog",
              isFooterStats: el.classList.contains("c3ijglzko"),
              hasCardMedia: Boolean(
                el.querySelector(
                  'img[src*="cardsamplepicture"], img[alt*="-"], video[poster], video[style*="cardsamplepicture"], [style*="--mask-shape"], svg',
                ),
              ),
              isJamAssist:
                el.hasAttribute("data-jamassist-tag-btn") ||
                Boolean(el.closest("#jamassist-sorare-root, #jamassist-lineup-hud")),
            };
          }),
        );
        if (idx >= 0) clickTarget = nested[idx];
      }
    }
    try {
      clickTarget.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
    } catch {
      // Fallback for synthetic environments without PointerEvent
    }
    clickTarget.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    try {
      clickTarget.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true }));
    } catch {
      // Fallback for synthetic environments without PointerEvent
    }
    clickTarget.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
    clickTarget.click();
  }

  function tryOpenEmptyLineupSlot(): boolean {
    const mainEl = document.querySelector("main") ?? document.body;
    if (!mainEl) return false;
    // Priority 1: Live Sorare field-card empty slot buttons (e.g. button[aria-label="Select "])
    const fieldEmptyBtns = Array.from(
      mainEl.querySelectorAll('[data-field-card="true"] button, [data-field-card="true"] [role="button"]'),
    ).filter((el): el is HTMLElement => {
      if (!(el instanceof HTMLElement) || !isElementVisible(el) || isInsideExtensionOrNav(el)) {
        return false;
      }
      if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") {
        return false;
      }
      const aria = (el.getAttribute("aria-label") ?? "").trim().toLowerCase();
      if (aria.startsWith("remove ")) return false;
      // Already filled slots have "Select Scottie Barnes", empty ones have "Select " or ""
      if (aria === "select" || aria === "") return true;
      return el.classList.contains("highlighted") && !aria.includes(" ");
    });
    if (fieldEmptyBtns.length > 0) {
      clickCardTileSafely(fieldEmptyBtns[0]);
      return true;
    }

    const candidates = Array.from(
      mainEl.querySelectorAll('button, [role="button"]'),
    ).filter((el): el is HTMLElement => {
      if (!(el instanceof HTMLElement) || !isElementVisible(el) || isInsideExtensionOrNav(el)) {
        return false;
      }
      if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") {
        return false;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 32 || r.height < 32 || r.width > 320 || r.height > 440) return false;
      const meta = `${el.textContent ?? ""} ${el.getAttribute("aria-label") ?? ""} ${el.getAttribute("data-testid") ?? ""}`
        .trim()
        .toLowerCase();
      return (
        meta === "+" ||
        meta === "select" ||
        meta === "empty" ||
        meta.includes("empty-slot") ||
        meta.includes("add player") ||
        meta.includes("select card") ||
        meta.includes("pick card") ||
        /^(?:pg|sg|sf|pf|c|g|f|util|mvp|guard|forward|center|flex|\+)$/i.test(meta) ||
        /\b(?:add card|select player|choose card)\b/i.test(meta)
      );
    });
    if (candidates.length === 0) return false;
    clickCardTileSafely(candidates[0]);
    return true;
  }

  function setReactInputValue(input: HTMLInputElement, value: string): void {
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )?.set;
    input.focus();
    if (setter) {
      setter.call(input, value);
    } else {
      input.value = value;
    }
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function pickClickableContainer(el: Element): HTMLElement | null {
    const candidate =
      el.closest('button, a, [role="button"], [data-testid*="card" i], article, li') ??
      el.parentElement;
    if (!(candidate instanceof HTMLElement)) return null;
    const rect = candidate.getBoundingClientRect();
    if (rect.width < 28 || rect.height < 28 || rect.height > 460) return null;
    return candidate;
  }

  function containsExactSlug(haystack: string, slug: string): boolean {
    let idx = haystack.indexOf(slug);
    while (idx !== -1) {
      const before = idx > 0 ? haystack[idx - 1] : "";
      const after = haystack[idx + slug.length] ?? "";
      const beforeOk = !before || !/[a-z0-9-]/i.test(before);
      const afterOk = !after || !/[a-z0-9-]/i.test(after);
      if (beforeOk && afterOk) return true;
      idx = haystack.indexOf(slug, idx + 1);
    }
    return false;
  }

  const PICKER_CARD_MEDIA_SELECTOR =
    'video[poster], video[src], video[style*="cardsamplepicture"], [style*="--mask-shape"], img[src*="cardsamplepicture"], img[src*="sorare"], img[src*="cloudinary"], [data-jamassist-card-slug], [data-card-slug], a[href*="/nba/cards/"]';

  function findSplitPanePickerRoots(): HTMLElement[] {
    if (!document.body) return [];
    const seen = new Set<HTMLElement>();
    const roots: HTMLElement[] = [];

    const walkUpPane = (startEl: Element): HTMLElement | null => {
      let cur: HTMLElement | null =
        startEl instanceof HTMLElement ? startEl.parentElement : startEl.parentElement;
      let best: HTMLElement | null = null;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (cur.querySelector('[data-field-card="true"]')) break;
        if (isInsideExtensionOrNav(cur)) {
          cur = cur.parentElement;
          continue;
        }
        const r = cur.getBoundingClientRect();
        if (r.width >= 200 && r.height >= 160) {
          best = cur;
        }
        cur = cur.parentElement;
      }
      return best;
    };

    const candidateInputs = Array.from(
      document.querySelectorAll('input[type="search"], input[type="text"], input:not([type])'),
    ).filter((el): el is HTMLInputElement => {
      if (!(el instanceof HTMLInputElement) || !isElementVisible(el) || el.disabled || el.readOnly) {
        return false;
      }
      if (isInsideExtensionOrNav(el) || el.closest('[data-field-card="true"]')) return false;
      const hint = `${el.placeholder} ${el.getAttribute("aria-label") ?? ""} ${el.name}`;
      return !isGlobalSiteSearchInput(false, hint);
    });

    for (const inp of candidateInputs) {
      const pane = walkUpPane(inp);
      if (pane && !seen.has(pane)) {
        seen.add(pane);
        roots.push(pane);
      }
    }
    if (roots.length > 0) return roots;

    if (document.querySelector('[data-field-card="true"]')) {
      const nonFieldMedia = document.querySelectorAll(
        'video, [style*="--mask-shape"], img[src*="cardsamplepicture"], [data-jamassist-card-slug], .c4aesdd50',
      );
      for (const m of Array.from(nonFieldMedia)) {
        if (!isElementVisible(m) || isInsideExtensionOrNav(m) || m.closest('[data-field-card="true"]')) {
          continue;
        }
        const pane = walkUpPane(m);
        if (pane && !seen.has(pane)) {
          seen.add(pane);
          roots.push(pane);
        }
      }
    }
    return roots;
  }

  function getVisibleDrawerRoots(): HTMLElement[] {
    const explicit = Array.from(
      document.querySelectorAll(
        '[role="dialog"], [aria-modal="true"], aside, [role="tabpanel"], [class*="drawer" i], [class*="modal" i]',
      ),
    ).filter((el): el is HTMLElement => {
      if (!isElementVisible(el) || isInsideExtensionOrNav(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 200 || r.height < 160) return false;
      return Boolean(
        el.querySelector(
          `${PICKER_CARD_MEDIA_SELECTOR}, input[type="search"], input[type="text"], input:not([type]), [aria-busy="true"]`,
        ),
      );
    });
    if (explicit.length > 0) return explicit;
    return findSplitPanePickerRoots();
  }

  function isDrawerLoadingCards(): boolean {
    const drawerRoots = getVisibleDrawerRoots();
    if (drawerRoots.length === 0) return false;
    const renderedCards = drawerRoots.flatMap((root) =>
      Array.from(root.querySelectorAll(PICKER_CARD_MEDIA_SELECTOR)).filter(
        (el) =>
          isElementVisible(el) &&
          !el.closest('[data-field-card="true"]') &&
          !el.closest('[aria-busy="true"]'),
      ),
    );
    if (renderedCards.length > 0) {
      // Rendered card tiles already exist in the picker; trailing [aria-busy="true"] /
      // [role="progressbar"] elements at the bottom are infinite-scroll pagination sentinels.
      return false;
    }
    for (const root of drawerRoots) {
      const hasBusy = Array.from(
        root.querySelectorAll(
          '[aria-busy="true"], [class*="skeleton" i], [class*="spinner" i]',
        ),
      ).some(isElementVisible);
      if (hasBusy) return true;
    }
    const searchInput = findDrawerSearchInput();
    const hasFilterText = Boolean(searchInput && searchInput.value.trim().length > 0);
    return !hasFilterText;
  }

  function countDistinctCardKeysInContainer(container: Element): number {
    const keys = new Set<string>();
    const addUuid = (raw: string | null | undefined) => {
      const u = extractCardSamplePictureUuid(raw);
      if (u) keys.add(`u:${u}`);
    };
    container.querySelectorAll("[data-jamassist-card-slug], [data-card-slug]").forEach((n) => {
      const s = (n.getAttribute("data-jamassist-card-slug") ?? n.getAttribute("data-card-slug") ?? "")
        .trim()
        .toLowerCase();
      if (s) keys.add(`s:${s}`);
    });
    container.querySelectorAll('a[href*="card="], a[href*="/nba/cards/"]').forEach((a) => {
      const h = (a.getAttribute("href") ?? "").trim().toLowerCase();
      if (h) keys.add(`h:${h}`);
    });
    container
      .querySelectorAll('video, img[src*="cardsamplepicture"], img[src*="/card/"], [style*="--mask-shape"]')
      .forEach((m) => {
        addUuid(m.getAttribute("src"));
        addUuid(m.getAttribute("poster"));
        addUuid(m.getAttribute("style"));
      });
    return keys.size;
  }

  function resolveCanonicalPickerTile(el: Element, root: HTMLElement): HTMLElement | null {
    const stampedAncestor = el.closest("[data-jamassist-card-slug]");
    if (stampedAncestor instanceof HTMLElement && isElementVisible(stampedAncestor)) {
      const r = stampedAncestor.getBoundingClientRect();
      if (r.width >= 30 && r.height >= 30 && r.height <= 760) return stampedAncestor;
    }
    let cur: HTMLElement | null = el instanceof HTMLElement ? el : el.parentElement;
    let best: HTMLElement | null = null;
    for (let depth = 0; depth < 12 && cur && cur !== root && cur !== document.body; depth += 1) {
      const tag = cur.tagName.toUpperCase();
      if (tag === "MAIN" || tag === "ASIDE") break;
      if (tag === "A") {
        cur = cur.parentElement;
        continue;
      }
      const r = cur.getBoundingClientRect();
      if (r.width > 560 || r.height > 760) break;
      if (countDistinctCardKeysInContainer(cur) > 1) break;
      if (r.width >= 30 && r.height >= 30) {
        best = cur;
      }
      cur = cur.parentElement;
    }
    if (best) return best;
    const candidate =
      el.closest('.c4aesdd50, button, [role="button"], [data-testid*="card" i], article, li') ??
      el.parentElement;
    if (!(candidate instanceof HTMLElement)) return null;
    const rect = candidate.getBoundingClientRect();
    if (rect.width < 28 || rect.height < 28 || rect.height > 760) return null;
    return candidate;
  }

  function readTilePictureUuids(tile: HTMLElement): string[] {
    const uuids = new Set<string>();
    const addFromRaw = (raw: string | null | undefined) => {
      const u = extractCardSamplePictureUuid(raw);
      if (u) uuids.add(u);
    };
    addFromRaw(tile.getAttribute("data-jamassist-card-uuid"));
    tile
      .querySelectorAll(
        "img[src], video[poster], video[src], source[src], video[style], [style*='--mask-shape'], svg image",
      )
      .forEach((el) => {
        addFromRaw(el.getAttribute("src"));
        addFromRaw(el.getAttribute("poster"));
        addFromRaw(el.getAttribute("style"));
        addFromRaw(el.getAttribute("href"));
        addFromRaw(el.getAttribute("xlink:href"));
      });
    return Array.from(uuids);
  }

  function readTileBoostPct(tile: HTMLElement): number | null {
    const pwrAttr =
      tile.getAttribute("data-jamassist-card-power") ??
      tile.closest("[data-jamassist-card-power]")?.getAttribute("data-jamassist-card-power");
    if (pwrAttr) {
      const p = Number(pwrAttr);
      if (Number.isFinite(p) && p >= 0.99) {
        return Math.round((p - 1) * 100);
      }
    }
    const badgeEl = tile.querySelector('.c60o4zufs, [class*="boost" i], [data-testid*="boost" i]');
    if (badgeEl) {
      const fromBadge = extractBoostPctFromText(badgeEl.textContent);
      if (fromBadge !== null) return fromBadge;
    }
    // Hash-free boost pill scan: inspect compact leaf pills like "+0", "+5", "+10", "+15", "+20", "+30"
    // so renamed Sorare CSS classes work and trailing "+4" matchup deltas never false-match.
    const leafCandidates = tile.querySelectorAll("span, div, p");
    for (const el of Array.from(leafCandidates)) {
      if (el.childElementCount > 1) continue;
      const fromPill = extractBoostPctFromPillText(el.textContent);
      if (fromPill !== null) return fromPill;
    }
    const rawFallback = extractBoostBonusPctFromText(tile.textContent ?? "");
    return rawFallback > 0 ? rawFallback : null;
  }

  function isTileDisabledOrSelected(tile: HTMLElement): boolean {
    if (
      tile.hasAttribute("disabled") ||
      tile.getAttribute("aria-disabled") === "true" ||
      tile.getAttribute("aria-selected") === "true" ||
      tile.getAttribute("data-selected") === "true" ||
      tile.getAttribute("data-jamassist-card-selected") === "true"
    ) {
      return true;
    }
    const primaryBtn = Array.from(tile.querySelectorAll("button")).find(
      (b) => !b.classList.contains("c3ijglzko") && b.getAttribute("aria-haspopup") !== "dialog",
    );
    if (
      primaryBtn &&
      (primaryBtn.disabled ||
        primaryBtn.getAttribute("aria-disabled") === "true" ||
        primaryBtn.getAttribute("aria-selected") === "true")
    ) {
      return true;
    }
    return false;
  }

  function buildTileDescriptor(
    tile: HTMLElement,
    index: number,
  ): CardTileCandidateDescriptor {
    const stampedOwner = tile.closest("[data-jamassist-card-slug]");
    const stampedSlug =
      (tile.getAttribute("data-jamassist-card-slug") ??
        stampedOwner?.getAttribute("data-jamassist-card-slug") ??
        tile.getAttribute("data-card-slug") ??
        tile.querySelector("[data-card-slug]")?.getAttribute("data-card-slug") ??
        "")
        .trim()
        .toLowerCase();
    const anchorHref =
      tile.tagName === "A"
        ? tile.getAttribute("href")
        : tile.querySelector("a[href]")?.getAttribute("href");
    const linkSlug = anchorHref ? (extractCardSlugFromTextOrHref(anchorHref) ?? "") : "";
    const cardSlug = stampedSlug || linkSlug || null;

    const stampedPlayer =
      tile.getAttribute("data-jamassist-card-player") ??
      stampedOwner?.getAttribute("data-jamassist-card-player") ??
      "";
    const imgAlts = Array.from(tile.querySelectorAll("img[alt]"))
      .map((im) => im.getAttribute("alt") ?? "")
      .filter(Boolean)
      .join(" ");
    const svgText = Array.from(tile.querySelectorAll("svg text"))
      .map((t) => t.textContent ?? "")
      .join(" ");
    const ariaLabels = [
      tile.getAttribute("aria-label") ?? "",
      ...Array.from(tile.querySelectorAll("[aria-label]")).map((n) => n.getAttribute("aria-label") ?? ""),
    ].join(" ");
    const nameText = `${stampedPlayer} ${imgAlts} ${svgText} ${ariaLabels} ${tile.textContent ?? ""}`.trim();

    const stampedEd =
      tile.getAttribute("data-jamassist-card-edition") ??
      stampedOwner?.getAttribute("data-jamassist-card-edition") ??
      null;
    const stampedSkin =
      tile.getAttribute("data-jamassist-card-skin") ??
      stampedOwner?.getAttribute("data-jamassist-card-skin") ??
      null;
    const stampedVariant =
      tile.getAttribute("data-jamassist-card-variant") ??
      stampedOwner?.getAttribute("data-jamassist-card-variant") ??
      null;
    const badgeClass =
      tile.querySelector('.c60o4zufs, [class*="boost" i]')?.className ?? "";
    const badgeClassMatch = badgeClass.match(
      /\b(legendary|mythic|full[_-]art|prophecy|eclipse|four[_-]suits|action[_-]shot|holo|shiny|standard)\b/i,
    );
    const skinFromClass = badgeClassMatch
      ? normalizeSkinEditionToken(badgeClassMatch[1])
      : null;
    const skin = stampedVariant || stampedSkin || skinFromClass;

    let seasonYear: number | null = null;
    const yearMatch = (cardSlug ?? "").match(/-(20\d{2})-(?:common|limited|rare|super_rare|unique)/i);
    if (yearMatch?.[1]) seasonYear = Number(yearMatch[1]);

    return {
      index,
      cardSlug,
      playerSlug: anchorHref ? extractPlayerSlugFromHref(anchorHref) : null,
      nameText,
      pictureUuids: readTilePictureUuids(tile),
      cardEdition: stampedEd,
      skin,
      boostPct: readTileBoostPct(tile),
      seasonYear,
      disabled: isTileDisabledOrSelected(tile),
      alreadySelected:
        tile.getAttribute("data-jamassist-card-selected") === "true" ||
        tile.getAttribute("aria-selected") === "true",
    };
  }

  function findCardTile(
    slot: LineupHighlightSlot,
    allowEditionFallback = false,
  ): HTMLElement | null {
    const drawerRoots = getVisibleDrawerRoots();
    const mainEl = document.querySelector("main");
    // Restrict search to open drawer/modal roots when visible, otherwise inline Set/Pro main picker.
    const searchRoots: HTMLElement[] =
      drawerRoots.length > 0
        ? drawerRoots
        : mainEl instanceof HTMLElement
          ? [mainEl]
          : [document.body];

    const tiles: HTMLElement[] = [];
    const seenTiles = new Set<HTMLElement>();
    for (const root of searchRoots) {
      const nodes = root.querySelectorAll(
        '.c4aesdd50, [data-jamassist-card-slug], video, [style*="--mask-shape"], img[src*="sorare"], img[alt], a[href*="card="], [data-card-slug], button[aria-label], [data-testid*="card" i]',
      );
      for (const node of Array.from(nodes)) {
        if (!isElementVisible(node) || isInsideExtensionOrNav(node)) continue;
        // Skip field lineup slots on the pitch when searching for picker cards
        if (node.closest('[data-field-card="true"], [data-testid*="field" i], [data-testid*="lineup-slot" i]')) {
          continue;
        }
        const tile = resolveCanonicalPickerTile(node, root);
        if (
          !tile ||
          isInsideExtensionOrNav(tile) ||
          tile.closest('[data-field-card="true"], [data-testid*="field" i], [data-testid*="lineup-slot" i]')
        ) {
          continue;
        }
        if (seenTiles.has(tile)) continue;
        seenTiles.add(tile);
        tiles.push(tile);
      }
    }
    if (tiles.length === 0) return null;

    const descriptors = tiles.map((tile, idx) => buildTileDescriptor(tile, idx));
    const picked = rankLineupCardTileCandidates(
      descriptors,
      {
        cardSlug: slot.cardSlug,
        playerName: slot.playerName,
        pictureUrl: slot.pictureUrl,
        cardEdition: slot.variantName ?? slot.skin ?? slot.cardEdition,
        powerMultiplier: slot.powerMultiplier,
        seasonYear: slot.seasonYear,
        rarity: slot.rarity,
      },
      { allowSamePlayerFallback: allowEditionFallback },
    );
    return picked ? tiles[picked.index] ?? null : null;
  }

  function highlightTile(tile: HTMLElement): void {
    clearActiveTileHighlight();
    tile.scrollIntoView({ behavior: "smooth", block: "center" });
    tile.style.outline = "3px solid #10b981";
    tile.style.outlineOffset = "2px";
    activeHighlightedTile = tile;
    activeHighlightTimer = window.setTimeout(() => {
      clearActiveTileHighlight();
    }, 6000);
  }

  function formatSlotEditionBadge(slot: LineupHighlightSlot): string | null {
    const pct =
      typeof slot.powerMultiplier === "number" && slot.powerMultiplier > 1.005
        ? Math.round((slot.powerMultiplier - 1) * 100)
        : null;
    const variantRaw = slot.variantName?.trim();
    if (variantRaw) {
      return pct ? `${variantRaw} +${pct}%` : variantRaw;
    }
    const ed = normalizeSkinEditionToken(slot.cardEdition);
    if (ed === "legendary") return pct ? `Legendary +${pct}%` : "Legendary";
    if (ed === "full_art") return pct ? `Full Art +${pct}%` : "Full Art";
    if (ed === "action_shot") return pct ? `Action Shot +${pct}%` : "Action Shot +20%";
    if (ed === "prophecy") return pct ? `Prophecy +${pct}%` : "Prophecy +20%";
    if (ed === "eclipse" || ed === "holo_variant") return pct ? `Eclipse +${pct}%` : "Eclipse +20%";
    if (ed === "four_suits" || ed === "shiny_variant") {
      return pct ? `Four Suits +${pct}%` : "Four Suits +15%";
    }
    if (ed === "holo") return pct ? `Holo +${pct}%` : "Holo +10%";
    if (ed === "shiny") return pct ? `Shiny +${pct}%` : "Shiny +5%";
    if (pct && pct >= 5) return `+${pct}% Boost`;
    return null;
  }

  function countFilledFieldSlots(): number {
    const fieldSlots = Array.from(document.querySelectorAll('[data-field-card="true"]')).filter((el) =>
      isElementVisible(el),
    );
    if (fieldSlots.length > 0) {
      return fieldSlots.filter((el) => {
        if (el.querySelector('button[aria-label^="Remove " i]')) return true;
        const selBtn = el.querySelector('button[aria-label^="Select " i]');
        const aria = (selBtn?.getAttribute("aria-label") ?? "").trim();
        return aria.length > "Select ".length;
      }).length;
    }
    return document.querySelectorAll('button[aria-label^="Remove " i]').length;
  }

  function isPlayerCurrentlyOnField(playerName: string): boolean {
    const norm = normalizeNameForMatch(playerName);
    if (!norm) return false;
    return Array.from(document.querySelectorAll('[data-field-card="true"] button[aria-label], button[aria-label^="Remove " i]'))
      .some((el) => {
        if (!isElementVisible(el)) return false;
        const lbl = normalizeNameForMatch(el.getAttribute("aria-label") ?? "");
        return lbl.includes(norm);
      });
  }

  function promoteHostToTopLayer(host: HTMLElement): void {
    host.setAttribute("popover", "manual");
    host.style.cssText =
      "margin:0;padding:0;border:0;background:transparent;overflow:visible;inset:auto;position:fixed;z-index:2147483647;";
    const h = host as HTMLElement & { showPopover?: () => void; hidePopover?: () => void };
    try {
      if (typeof h.showPopover === "function") {
        if (host.matches(":popover-open")) h.hidePopover?.();
        h.showPopover();
      }
    } catch {
      // Fallback to z-index positioning when Top-Layer Popover API is unavailable
    }
  }

  function showLineupChecklist(
    playerNames: string[],
    formatLabel: string,
    projectedTotal: number,
    incomingSlots?: LineupHighlightSlot[],
    autoHighlightFirst = false,
  ): void {
    activeHudCleanup?.();
    activeHudCleanup = null;
    clearActiveTileHighlight();
    dailyPanelOpen = false;
    renderDailyChecklistOverlay();
    const existing = document.getElementById("jamassist-lineup-hud");
    if (existing) existing.remove();
    const resolvedSlots: LineupHighlightSlot[] =
      incomingSlots && incomingSlots.length > 0
        ? incomingSlots
        : playerNames.map((name, idx) => ({
          slotLabel: `S${idx + 1}`,
          cardSlug: "",
          playerName: name,
          rarity: "",
          seasonYear: 0,
          isCaptain: false,
        }));
    if (!document.body || resolvedSlots.length === 0) return;

    const host = document.createElement("div");
    host.id = "jamassist-lineup-hud";
    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host { all: initial; }
      button, input { font-family: inherit; }
      .hud {
        position: fixed;
        right: 18px;
        bottom: 66px;
        width: 304px;
        z-index: 2147483647;
        border-radius: 16px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: linear-gradient(180deg, rgba(26, 29, 35, 0.92) 0%, rgba(16, 18, 22, 0.96) 100%);
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.16),
          0 20px 44px -10px rgba(0, 0, 0, 0.78);
        backdrop-filter: blur(16px) saturate(150%);
        -webkit-backdrop-filter: blur(16px) saturate(150%);
        padding: 11px 12px;
        color: #f4f4f5;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, ui-sans-serif, system-ui, sans-serif;
      }
      .hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 8px;
      }
      .title { font-size: 11.5px; font-weight: 700; color: #fbbf24; }
      .meta { font-size: 10px; color: #a1a1aa; }
      .close {
        background: transparent; border: none; color: #a1a1aa;
        cursor: pointer; font-size: 15px; line-height: 1; padding: 2px 4px;
      }
      .close:hover { color: #ffffff; }
      .list { display: flex; flex-direction: column; gap: 5px; }
      .row {
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        font-size: 11px; padding: 5px 7px; border-radius: 10px;
        background: rgba(17, 23, 38, 0.78); border: 1px solid rgba(255, 255, 255, 0.07);
        transition: border-color 150ms ease-out, background 150ms ease-out, opacity 150ms ease-out;
      }
      .row.active { border-color: rgba(16, 185, 129, 0.58); background: rgba(16, 185, 129, 0.12); }
      .row.done { opacity: 0.52; }
      .row-left { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1; cursor: pointer; }
      .row-left input { accent-color: #10b981; cursor: pointer; flex-shrink: 0; }
      .thumb {
        width: 24px; height: 24px; border-radius: 6px; overflow: hidden;
        background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.12);
        display: flex; align-items: center; justify-content: center; flex-shrink: 0;
        font-size: 8.5px; font-weight: 700; color: #94a3b8;
      }
      .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .slot-tag {
        font-size: 9px; font-weight: 700; color: #cbd5e1;
        background: rgba(255,255,255,0.08); border-radius: 5px; padding: 1px 4px; flex-shrink: 0;
      }
      .cap-tag { color: #fbbf24; font-weight: 800; font-size: 9px; flex-shrink: 0; }
      .name-wrap { display: flex; flex-direction: column; min-width: 0; flex: 1; line-height: 1.15; }
      .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: #f8fafc; }
      .sub-meta { font-size: 9px; color: #94a3b8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .row.done .name { text-decoration: line-through; color: #71717a; }
      .find-btn {
        background: rgba(56,189,248,0.16); color: #7dd3fc; border: 1px solid rgba(56,189,248,0.3);
        border-radius: 6px; font-size: 9.5px; font-weight: 600; padding: 2px 6px; cursor: pointer; flex-shrink: 0;
      }
      .find-btn:hover:not(:disabled) { background: rgba(56,189,248,0.28); }
      .find-btn:disabled { opacity: 0.45; cursor: default; }
      .footer {
        margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.08);
        display: flex; flex-direction: column; gap: 6px;
      }
      .footer-actions {
        display: flex; align-items: center; justify-content: flex-end; gap: 6px;
      }
      .status { font-size: 9.5px; color: #a1a1aa; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .fill-btn {
        background: linear-gradient(180deg, #34d399, #10b981); color: #052e16;
        border: none; border-radius: 8px; font-size: 10px; font-weight: 700;
        padding: 5px 8px; cursor: pointer; flex-shrink: 0;
      }
      .fill-btn:hover:not(:disabled) { filter: brightness(1.08); }
      .fill-btn:disabled { opacity: 0.45; cursor: default; filter: none; }
      .auto-btn {
        background: linear-gradient(180deg, #38bdf8, #0284c7); color: #f8fafc;
        border: none; border-radius: 8px; font-size: 10px; font-weight: 700;
        padding: 5px 8px; cursor: pointer; flex-shrink: 0;
      }
      .auto-btn.stop {
        background: linear-gradient(180deg, #fb7185, #e11d48); color: #fff1f2;
      }
      .auto-btn:hover:not(:disabled) { filter: brightness(1.08); }
      .auto-btn:disabled { opacity: 0.45; cursor: default; filter: none; }
    `;

    const hud = document.createElement("div");
    hud.className = "hud";

    const hdr = document.createElement("div");
    hdr.className = "hdr";
    const left = document.createElement("div");
    const t = document.createElement("div");
    t.className = "title";
    t.textContent = `Lineup Helper • ${formatLabel}`;
    const m = document.createElement("div");
    m.className = "meta";
    m.textContent = `Proj: ${projectedTotal.toFixed(1)} pts • Auto-Apply & Stepper`;
    left.append(t, m);

    let stepBusy = false;
    let autoFillActive = false;
    let pendingAutoResume = false;
    let runSeq = 0;
    let activeTimers: number[] = [];
    function clearStepTimers(): void {
      runSeq += 1;
      for (const timer of activeTimers) {
        window.clearTimeout(timer);
      }
      activeTimers = [];
    }

    function stopAutoFill(reason?: string): void {
      autoFillActive = false;
      pendingAutoResume = false;
      stepBusy = false;
      clearStepTimers();
      if (reason) statusEl.textContent = reason;
      syncActiveRow();
    }

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && (autoFillActive || stepBusy)) {
        stopAutoFill("Stopped (Esc). Review & Confirm manually on Sorare.");
      }
    };
    window.addEventListener("keydown", onKeyDown);

    let hudLayerTimer: number | null = null;
    let hudLayerObserver: MutationObserver | null = null;
    let hudDisposed = false;

    const teardownHud = () => {
      hudDisposed = true;
      autoFillActive = false;
      pendingAutoResume = false;
      stepBusy = false;
      clearStepTimers();
      clearActiveTileHighlight();
      if (hudLayerTimer !== null) {
        clearTimeout(hudLayerTimer);
        hudLayerTimer = null;
      }
      hudLayerObserver?.disconnect();
      hudLayerObserver = null;
      window.removeEventListener("keydown", onKeyDown);
      if (activeHudCleanup === teardownHud) activeHudCleanup = null;
    };
    activeHudCleanup = teardownHud;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "close";
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", () => {
      teardownHud();
      host.remove();
    });
    hdr.append(left, closeBtn);

    const list = document.createElement("div");
    list.className = "list";
    const statusEl = document.createElement("div");
    statusEl.className = "status";
    statusEl.textContent = "Open a Sorare slot drawer, then Fill Next or Auto-Fill All (never submits).";

    const fillNextBtn = document.createElement("button");
    fillNextBtn.type = "button";
    fillNextBtn.className = "fill-btn";
    fillNextBtn.textContent = "Fill Next";

    const autoFillBtn = document.createElement("button");
    autoFillBtn.type = "button";
    autoFillBtn.className = "auto-btn";
    autoFillBtn.textContent = "Auto-Fill All";

    const checkboxes: HTMLInputElement[] = [];
    const rows: HTMLDivElement[] = [];
    const findButtons: HTMLButtonElement[] = [];

    function syncActiveRow(): void {
      const nextIdx = checkboxes.findIndex((cb) => !cb.checked);
      rows.forEach((r, i) => r.classList.toggle("active", i === nextIdx));
      findButtons.forEach((fb) => {
        fb.disabled = stepBusy || autoFillActive;
      });
      if (autoFillActive) {
        autoFillBtn.disabled = false;
        autoFillBtn.classList.add("stop");
        autoFillBtn.textContent = "Stop (Esc)";
        fillNextBtn.disabled = true;
        return;
      }
      autoFillBtn.classList.remove("stop");
      if (nextIdx === -1) {
        fillNextBtn.disabled = true;
        fillNextBtn.textContent = "All Picked";
        autoFillBtn.disabled = true;
        autoFillBtn.textContent = "Done";
        statusEl.textContent = "All slots filled! Review & Confirm manually on Sorare.";
      } else if (stepBusy) {
        fillNextBtn.disabled = true;
        autoFillBtn.disabled = false;
        autoFillBtn.textContent = "Auto-Fill All";
      } else {
        fillNextBtn.disabled = false;
        const target = resolvedSlots[nextIdx];
        fillNextBtn.textContent = `Fill Next (${target.slotLabel})`;
        autoFillBtn.disabled = false;
        autoFillBtn.textContent = "Auto-Fill All";
      }
    }

    /**
     * Waits until Sorare's React drawer confirms placing the clicked card (comparing pre-click
     * tile identity + field slot count so React-recycled nodes or already-filled slots never
     * double-click or false-pass).
     */
    function waitForPlacementConfirm(
      clickedTile: HTMLElement,
      playerName: string,
      expectedSeq: number,
      onDone: () => void,
      onFail?: (msg: string) => void,
    ): void {
      const startMs = Date.now();
      const preDesc = buildTileDescriptor(clickedTile, 0);
      const preSlug = preDesc.cardSlug ?? "";
      const preUuidsSig = (preDesc.pictureUuids ?? []).join("|");
      const preFieldCount = countFilledFieldSlots();
      const preHadPlayerOnField = isPlayerCurrentlyOnField(playerName);

      let sawTilePlaced = false;
      let placedAtMs = 0;
      let retriedInnerClick = false;
      const poll = () => {
        if (runSeq !== expectedSeq || !document.body.contains(host)) {
          stepBusy = false;
          syncActiveRow();
          return;
        }
        const now = Date.now();
        const elapsed = now - startMs;
        if (!sawTilePlaced) {
          const curFieldCount = countFilledFieldSlots();
          const fieldGrew = curFieldCount > preFieldCount;
          const playerNowOnField = !preHadPlayerOnField && isPlayerCurrentlyOnField(playerName);

          let identityChanged = false;
          if (clickedTile.isConnected && isElementVisible(clickedTile)) {
            const curDesc = buildTileDescriptor(clickedTile, 0);
            const curSlug = curDesc.cardSlug ?? "";
            const curUuidsSig = (curDesc.pictureUuids ?? []).join("|");
            if (
              (preSlug && curSlug && curSlug !== preSlug) ||
              (preUuidsSig && curUuidsSig && curUuidsSig !== preUuidsSig)
            ) {
              identityChanged = true;
            }
          }

          const tilePlacedOrRemoved =
            fieldGrew ||
            playerNowOnField ||
            identityChanged ||
            !clickedTile.isConnected ||
            !isElementVisible(clickedTile) ||
            isTileDisabledOrSelected(clickedTile);

          if (tilePlacedOrRemoved) {
            sawTilePlaced = true;
            placedAtMs = now;
          } else {
            if (!retriedInnerClick && elapsed >= 550) {
              retriedInnerClick = true;
              clickCardTileSafely(clickedTile);
            }
            if (elapsed >= 1500) {
              stepBusy = false;
              const failMsg = `Card click for ${playerName} did not register on Sorare - open a lineup slot drawer first.`;
              statusEl.textContent = failMsg;
              onFail?.(failMsg);
              syncActiveRow();
              return;
            }
            fillNextBtn.textContent = "Placing...";
            statusEl.textContent = `Waiting for Sorare to place ${playerName}...`;
            const id = window.setTimeout(poll, 110);
            activeTimers.push(id);
            return;
          }
        }

        const sincePlaced = now - placedAtMs;
        if (isDrawerLoadingCards() && sincePlaced < 1100) {
          fillNextBtn.textContent = "Loading slot...";
          statusEl.textContent = `Placed ${playerName} - loading next slot cards...`;
          const id = window.setTimeout(poll, 120);
          activeTimers.push(id);
          return;
        }

        stepBusy = false;
        onDone();
        const allDone = checkboxes.every((cb) => cb.checked);
        statusEl.textContent = allDone
          ? "All slots filled! Review & Confirm manually on Sorare."
          : `Placed ${playerName} - ready for next slot.`;
      };
      const firstId = window.setTimeout(poll, 140);
      activeTimers.push(firstId);
    }

    /**
     * Searches and polls for the exact target card tile up to ~3.2s while Sorare's drawer loads
     * cards. Always verifies exact slug/UUID/edition/boost (fail-closed) so wrong copies are never picked.
     */
    function locateSlot(
      slot: LineupHighlightSlot,
      andClick: boolean,
      onSuccess?: () => void,
      onFail?: (msg: string) => void,
    ): void {
      if (stepBusy) {
        if (autoFillActive) pendingAutoResume = true;
        return;
      }
      clearStepTimers();
      const mySeq = runSeq;
      const editionHint = formatSlotEditionBadge(slot);
      const slotNotFoundMessage = (wasSearched: boolean) => {
        if (!wasSearched) {
          return `Open a Sorare slot drawer for ${slot.playerName} first.`;
        }
        return editionHint
          ? `Exact ${slot.playerName} (${editionHint}) card not found in this drawer.`
          : `Card "${slot.playerName}" not found in this drawer.`;
      };

      const scheduleRetryLoop = () => {
        if (runSeq !== mySeq || !document.body.contains(host)) {
          stepBusy = false;
          syncActiveRow();
          return;
        }
        let searchInput = findDrawerSearchInput();
        if (!searchInput && getVisibleDrawerRoots().length === 0) {
          if (tryOpenEmptyLineupSlot()) {
            statusEl.textContent = `Opening lineup slot for ${slot.playerName}...`;
          }
          searchInput = findDrawerSearchInput();
        }
        stepBusy = true;
        fillNextBtn.textContent = "Loading cards...";
        syncActiveRow();

        if (searchInput) {
          setReactInputValue(searchInput, slot.playerName);
          statusEl.textContent = `Searching "${slot.playerName}"...`;
        } else {
          statusEl.textContent = `Waiting for ${slot.playerName} card list...`;
        }

        let attempts = 0;
        const maxAttempts = 20; // ~4.0s total (20 * 200ms) for live GraphQL drawer search
        let typedInSearch = Boolean(searchInput);

        const retryFind = async () => {
          if (runSeq !== mySeq || !document.body.contains(host)) {
            stepBusy = false;
            syncActiveRow();
            return;
          }
          attempts += 1;
          if (!typedInSearch) {
            if (attempts === 2 && getVisibleDrawerRoots().length === 0) {
              tryOpenEmptyLineupSlot();
            }
            const lateInput = findDrawerSearchInput();
            if (lateInput) {
              setReactInputValue(lateInput, slot.playerName);
              typedInSearch = true;
              statusEl.textContent = `Searching "${slot.playerName}"...`;
            }
          }
          if (!isDrawerLoadingCards() || attempts >= 3) {
            await requestDrawerCellStamp(attempts <= 3 || typedInSearch);
            if (runSeq !== mySeq || !document.body.contains(host)) {
              stepBusy = false;
              syncActiveRow();
              return;
            }
            const delayedTile = findCardTile(slot, false);
            if (delayedTile) {
              highlightTile(delayedTile);
              if (andClick) {
                fillNextBtn.textContent = "Placing...";
                clickCardTileSafely(delayedTile);
                waitForPlacementConfirm(
                  delayedTile,
                  slot.playerName,
                  mySeq,
                  () => {
                    onSuccess?.();
                    syncActiveRow();
                    if (pendingAutoResume && autoFillActive && !stepBusy) {
                      pendingAutoResume = false;
                      runAutoFillStep();
                    }
                  },
                  onFail,
                );
              } else {
                stepBusy = false;
                syncActiveRow();
                statusEl.textContent = `Highlighted ${slot.playerName}${editionHint ? ` (${editionHint})` : ""}.`;
                if (pendingAutoResume && autoFillActive) {
                  pendingAutoResume = false;
                  runAutoFillStep();
                }
              }
              return;
            }
          }
          if (attempts < maxAttempts) {
            const tId = window.setTimeout(() => void retryFind(), 200);
            activeTimers.push(tId);
          } else {
            stepBusy = false;
            const failMsg = slotNotFoundMessage(typedInSearch);
            statusEl.textContent = failMsg;
            onFail?.(failMsg);
            syncActiveRow();
          }
        };

        const initId = window.setTimeout(() => void retryFind(), 220);
        activeTimers.push(initId);
      };

      const visibleDrawers = getVisibleDrawerRoots();
      const searchInput = findDrawerSearchInput();
      if (visibleDrawers.length === 0 && !searchInput) {
        // Ensure a lineup slot is opened before scanning <main> so we never click non-picker cards
        scheduleRetryLoop();
        return;
      }

      const targetNorm = normalizeNameForMatch(slot.playerName);
      const currentInputNorm = searchInput ? normalizeNameForMatch(searchInput.value) : "";
      const hasStaleFilter = Boolean(
        searchInput &&
        currentInputNorm.length > 0 &&
        currentInputNorm !== targetNorm &&
        !targetNorm.includes(currentInputNorm),
      );

      // Only accept an immediate match when the drawer is not actively loading and does not hold
      // a stale search filter from the previous slot. Wait for React-fiber edition stamping first.
      if (!hasStaleFilter && !isDrawerLoadingCards()) {
        stepBusy = true;
        syncActiveRow();
        void requestDrawerCellStamp(true).then(() => {
          if (runSeq !== mySeq || !document.body.contains(host)) {
            stepBusy = false;
            syncActiveRow();
            return;
          }
          stepBusy = false;
          if (pendingAutoResume && autoFillActive) {
            pendingAutoResume = false;
            syncActiveRow();
            runAutoFillStep();
            return;
          }
          const immediateTile = findCardTile(slot, false);
          if (immediateTile) {
            highlightTile(immediateTile);
            if (andClick) {
              stepBusy = true;
              fillNextBtn.textContent = "Placing...";
              syncActiveRow();
              clickCardTileSafely(immediateTile);
              waitForPlacementConfirm(
                immediateTile,
                slot.playerName,
                mySeq,
                () => {
                  onSuccess?.();
                  syncActiveRow();
                  if (pendingAutoResume && autoFillActive && !stepBusy) {
                    pendingAutoResume = false;
                    runAutoFillStep();
                  }
                },
                onFail,
              );
            } else {
              syncActiveRow();
              statusEl.textContent = `Highlighted ${slot.playerName}${editionHint ? ` (${editionHint})` : ""}.`;
            }
            return;
          }
          scheduleRetryLoop();
        });
        return;
      }

      scheduleRetryLoop();
    }

    resolvedSlots.forEach((slot) => {
      const row = document.createElement("div");
      row.className = "row";

      const label = document.createElement("label");
      label.className = "row-left";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.addEventListener("change", () => {
        row.classList.toggle("done", cb.checked);
        syncActiveRow();
      });

      const thumb = document.createElement("span");
      thumb.className = "thumb";
      if (slot.pictureUrl && /^https:\/\/assets\.sorare\.com\//i.test(slot.pictureUrl)) {
        const img = document.createElement("img");
        img.src = slot.pictureUrl;
        img.alt = slot.playerName;
        thumb.appendChild(img);
      } else {
        const initials = slot.playerName
          .split(/\s+/)
          .map((w) => w[0] ?? "")
          .join("")
          .slice(0, 2)
          .toUpperCase();
        thumb.textContent = initials || "•";
      }

      const slotTag = document.createElement("span");
      slotTag.className = "slot-tag";
      slotTag.textContent = slot.slotLabel;

      const nameWrap = document.createElement("span");
      nameWrap.className = "name-wrap";

      const nameSpan = document.createElement("span");
      nameSpan.className = "name";
      nameSpan.textContent = slot.playerName;
      nameWrap.appendChild(nameSpan);

      const metaParts: string[] = [];
      if (typeof slot.starCost === "number" && slot.starCost > 0) {
        metaParts.push(`${slot.starCost}★`);
      }
      if (typeof slot.projectedPts === "number" && slot.projectedPts > 0) {
        metaParts.push(`${slot.projectedPts.toFixed(1)} pts`);
      }
      const edBadge = formatSlotEditionBadge(slot);
      if (edBadge) {
        metaParts.push(edBadge);
      }
      if (slot.seasonYear > 0) {
        metaParts.push(String(slot.seasonYear));
      }
      if (metaParts.length > 0) {
        const subMeta = document.createElement("span");
        subMeta.className = "sub-meta";
        subMeta.textContent = metaParts.join(" • ");
        nameWrap.appendChild(subMeta);
      }

      label.append(cb, thumb, slotTag);
      if (slot.isCaptain) {
        const cap = document.createElement("span");
        cap.className = "cap-tag";
        cap.textContent = "MVP";
        label.append(cap);
      }
      label.append(nameWrap);

      const findBtn = document.createElement("button");
      findBtn.type = "button";
      findBtn.className = "find-btn";
      findBtn.textContent = "Find";
      findBtn.addEventListener("click", () => {
        locateSlot(slot, false);
      });

      row.append(label, findBtn);
      list.append(row);
      checkboxes.push(cb);
      rows.push(row);
      findButtons.push(findBtn);
    });

    function runAutoFillStep(): void {
      if (!autoFillActive) return;
      const nextIdx = checkboxes.findIndex((cb) => !cb.checked);
      if (nextIdx === -1) {
        autoFillActive = false;
        syncActiveRow();
        statusEl.textContent = "All slots filled! Review & Confirm manually on Sorare.";
        return;
      }
      const slot = resolvedSlots[nextIdx];
      const cb = checkboxes[nextIdx];
      const row = rows[nextIdx];
      statusEl.textContent = `Auto-filling ${slot.slotLabel}: ${slot.playerName}...`;
      locateSlot(
        slot,
        true,
        () => {
          cb.checked = true;
          row.classList.add("done");
          syncActiveRow();
          if (autoFillActive) {
            const nextTimer = window.setTimeout(() => runAutoFillStep(), 280);
            activeTimers.push(nextTimer);
          }
        },
        (failMsg) => {
          stopAutoFill(`Paused at ${slot.playerName}: ${failMsg}`);
        },
      );
    }

    autoFillBtn.addEventListener("click", () => {
      if (autoFillActive) {
        stopAutoFill("Stopped. Review & Confirm manually on Sorare.");
        return;
      }
      const nextIdx = checkboxes.findIndex((cb) => !cb.checked);
      if (nextIdx === -1) return;
      autoFillActive = true;
      syncActiveRow();
      if (stepBusy) {
        pendingAutoResume = true;
        statusEl.textContent = "Waiting for current step to finish before Auto-Fill...";
        return;
      }
      runAutoFillStep();
    });

    fillNextBtn.addEventListener("click", () => {
      if (autoFillActive) return;
      const nextIdx = checkboxes.findIndex((cb) => !cb.checked);
      if (nextIdx === -1) return;
      const slot = resolvedSlots[nextIdx];
      const cb = checkboxes[nextIdx];
      const row = rows[nextIdx];
      locateSlot(slot, true, () => {
        cb.checked = true;
        row.classList.add("done");
        syncActiveRow();
      });
    });

    syncActiveRow();

    const footer = document.createElement("div");
    footer.className = "footer";
    const footerActions = document.createElement("div");
    footerActions.className = "footer-actions";
    footerActions.append(fillNextBtn, autoFillBtn);
    footer.append(statusEl, footerActions);

    hud.append(hdr, list, footer);
    shadow.append(style, hud);
    document.body.appendChild(host);
    promoteHostToTopLayer(host);

    if (typeof MutationObserver === "function") {
      let lastDialogCount = document.querySelectorAll("dialog[open]").length;
      hudLayerObserver = new MutationObserver(() => {
        if (hudDisposed || hudLayerTimer !== null) return;
        hudLayerTimer = window.setTimeout(() => {
          hudLayerTimer = null;
          if (hudDisposed || !document.body) return;
          const dialogCount = document.querySelectorAll("dialog[open]").length;
          if (!host.isConnected) {
            document.body.appendChild(host);
            promoteHostToTopLayer(host);
          } else if (dialogCount > 0 && dialogCount !== lastDialogCount) {
            promoteHostToTopLayer(host);
          }
          lastDialogCount = dialogCount;
        }, 120);
      });
      hudLayerObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["open"],
      });
    }

    if (autoHighlightFirst && resolvedSlots[0]) {
      const firstSlot = resolvedSlots[0];
      const immediateTile = findCardTile(firstSlot);
      if (immediateTile) {
        highlightTile(immediateTile);
        statusEl.textContent = `Highlighted ${firstSlot.playerName}.`;
      } else {
        locateSlot(firstSlot, false);
        const autoHiTimer = window.setTimeout(() => {
          if (!document.body.contains(host)) return;
          if (!activeHighlightedTile) {
            const retryTile = findCardTile(firstSlot);
            if (retryTile) {
              highlightTile(retryTile);
              statusEl.textContent = `Highlighted ${firstSlot.playerName}.`;
            }
          }
        }, 350);
        activeTimers.push(autoHiTimer);
      }
    }
  }

  // -------------------------------------------------------------------------
  // M4: Safe Semi-Auto Set Duplicate Scrap Selector HUD
  // Hard safety rule: NEVER clicks Sorare's final Scrap confirmation button.
  // -------------------------------------------------------------------------
  function findSetScrapSearchInput(): HTMLInputElement | null {
    const inputs = Array.from(
      document.querySelectorAll('input[type="search"], input[type="text"], input:not([type])'),
    ).filter(
      (el): el is HTMLInputElement =>
        el instanceof HTMLInputElement &&
        isElementVisible(el) &&
        !el.disabled &&
        !el.readOnly &&
        !el.closest("#jamassist-scrap-hud, #jamassist-lineup-hud"),
    );
    const hinted = inputs.find((inp) => {
      const hint = `${inp.placeholder} ${inp.getAttribute("aria-label") ?? ""} ${inp.name}`.toLowerCase();
      return /search|player|filter|name|card/.test(hint);
    });
    return hinted ?? inputs[0] ?? null;
  }

  function countDistinctCardsInContainer(container: HTMLElement): number {
    const stampedSlugs = Array.from(container.querySelectorAll("[data-jamassist-card-slug]"))
      .map((el) => (el.getAttribute("data-jamassist-card-slug") ?? "").trim().toLowerCase())
      .filter(Boolean);
    const stampedCount = new Set(stampedSlugs).size;

    const anchors = Array.from(
      container.querySelectorAll('a[href*="/nba/cards/"], a[href*="?card="]'),
    );
    let anchorCount = 0;
    if (anchors.length > 0) {
      const distinctHrefs = new Set(
        anchors.map((a) => (a.getAttribute("href") ?? "").trim().toLowerCase()).filter(Boolean),
      );
      anchorCount = distinctHrefs.size;
    }

    const mediaNodes = Array.from(
      container.querySelectorAll('img[src*="assets.sorare.com"], video, [style*="--mask-shape"]'),
    );
    let largeCardMedia = 0;
    const distinctLargeSrcs = new Set<string>();
    for (const media of mediaNodes) {
      const r = media.getBoundingClientRect();
      // Ignore tiny team crests / badges / icons inside the same card cell; count only card-sized artwork.
      const isCardSized = (r.width === 0 && r.height === 0) || (r.width >= 60 && r.height >= 80);
      if (isCardSized) {
        const rawMedia =
          media.getAttribute("src") ??
          media.getAttribute("poster") ??
          media.getAttribute("style") ??
          "";
        const picUuid = extractCardSamplePictureUuid(rawMedia);
        const mediaKey = picUuid ? `uuid:${picUuid}` : rawMedia.trim().toLowerCase();
        if (mediaKey) distinctLargeSrcs.add(mediaKey);
        largeCardMedia += 1;
      }
    }
    const mediaFallback =
      distinctLargeSrcs.size > 0
        ? distinctLargeSrcs.size
        : largeCardMedia > 1 && anchors.length === 0
          ? 1
          : 0;
    return Math.max(stampedCount, anchorCount, mediaFallback);
  }

  /**
   * Walks up from a matched card image/link to the highest bounded single-card grid cell
   * (containing at most one distinct card) so BOTH hover overlay controls AND Sorare's big
   * per-card "Select to scrap" buttons rendered BELOW the card artwork live inside `cell`.
   */
  function findScrapCardCell(el: Element): HTMLElement | null {
    let start: HTMLElement | null =
      el instanceof HTMLElement && el.hasAttribute("data-jamassist-card-slug")
        ? el
        : pickClickableContainer(el) ?? (el instanceof HTMLElement ? el : el.parentElement);
    if (!start) return null;
    if (start.getBoundingClientRect().width > 500 || countDistinctCardsInContainer(start) > 1) {
      start = el instanceof HTMLElement ? el : el.parentElement;
      if (!start) return null;
    }
    let best: HTMLElement = start;
    let cur: HTMLElement | null = start;
    for (let depth = 0; depth < 8 && cur && cur.parentElement && cur.parentElement !== document.body; depth += 1) {
      const parent: HTMLElement = cur.parentElement;
      if (parent.closest("#jamassist-scrap-hud, #jamassist-lineup-hud")) break;
      const tag = parent.tagName.toLowerCase();
      if (tag === "main" || tag === "body" || tag === "html") break;
      const rect = parent.getBoundingClientRect();
      if (rect.width > 500 || rect.height > 760 || rect.width < 40 || rect.height < 40) break;
      // Stop as soon as the parent holds more than 1 distinct Sorare card.
      if (countDistinctCardsInContainer(parent) > 1) break;
      best = parent;
      cur = parent;
    }
    return best;
  }

  function stampVisibleCardSlugsFromLinks(): void {
    const anchors = document.querySelectorAll('main a[href*="card="], main a[href*="/nba/cards/"]');
    for (const a of Array.from(anchors)) {
      if (!(a instanceof HTMLElement)) continue;
      const slug = extractCardSlugFromTextOrHref(a.getAttribute("href") ?? "");
      if (!slug || !isValidContentCardSlug(slug)) continue;
      const cell = findScrapCardCell(a);
      if (cell && !cell.getAttribute("data-jamassist-card-slug")) {
        cell.setAttribute("data-jamassist-card-slug", slug);
      }
    }
  }

  async function requestMainWorldScrapStamp(): Promise<void> {
    if (!isContextValid()) return;
    try {
      await chrome.runtime.sendMessage({ type: "STAMP_SCRAP_GALLERY_CELLS" });
    } catch {
      // Non-fatal fallback
    }
  }

  /**
   * Hard safety guard: returns true if an element sits inside Sorare's floating bottom-middle
   * confirmation bar, a modal/dialog, footer, or any fixed/sticky bar. We NEVER click it.
   */
  function isInsideScrapConfirmBar(el: HTMLElement): boolean {
    if (el.closest('[role="dialog"], [aria-modal="true"], footer, [role="toolbar"]')) {
      return true;
    }
    const label = getScrapControlLabel(el);
    if (isScrapConfirmationButtonText(label)) {
      return true;
    }
    let cur: HTMLElement | null = el;
    for (let depth = 0; depth < 7 && cur && cur !== document.body; depth += 1) {
      const distinctCardsCount = countDistinctCardsInContainer(cur);
      const hasCardArtwork = Boolean(
        cur.querySelector(
          'img[src*="cardsamplepicture"], img[src*="assets.sorare.com"], video, [style*="--mask-shape"], a[href*="/nba/cards/"], a[href*="?card="]',
        ),
      );
      let pos = "";
      try {
        pos = window.getComputedStyle(cur).position;
      } catch {
        // Ignore computed style failure
      }
      const hasIconXAndScrapSubmit =
        Boolean(cur.querySelector('svg[data-icon="iconX"]')) &&
        Array.from(cur.querySelectorAll("button")).some((b) =>
          isScrapConfirmationButtonText(getScrapControlLabel(b as HTMLElement)),
        );
      const verdict = shouldTreatAncestorAsScrapConfirmBar({
        hasCardArtwork,
        distinctCardsCount,
        position: pos,
        hasIconXAndScrapSubmit,
        childElementCount: cur.childElementCount,
        text: (cur.textContent ?? "").replace(/\s+/g, " ").trim(),
      });
      if (verdict === "confirm_bar") return true;
      if (verdict === "stop_grid") return false;
      cur = cur.parentElement;
    }
    return false;
  }

  /** Final fail-closed safety barrier checked immediately before EVERY automated `.click()`. */
  function isForbiddenScrapClickTarget(btn: HTMLElement, cell: HTMLElement): boolean {
    if (!cell.contains(btn) || countDistinctCardsInContainer(cell) > 1) return true;
    if (btn.tagName.toLowerCase() === "a" || Boolean(btn.closest("a[href]"))) return true;
    if (isInsideScrapConfirmBar(btn)) return true;
    if (btn.querySelector('svg[data-icon="iconX"], svg[data-icon="iconRotateLeft"]')) return true;
    const rawTxt = (btn.textContent ?? "").replace(/\s+/g, " ").trim();
    if (isScrapConfirmationButtonText(rawTxt)) return true;
    if (/\b(?:scrap|confirm|cancel|undo|deselect|unselect|remove)\b/i.test(rawTxt) && !/^select\s+(?:to|for)\s+scrapp?(?:ing)?$/i.test(rawTxt)) {
      return true;
    }
    return false;
  }

  /** True when a button lives inside a single gallery card cell (never a page toolbar). */
  function isInsideGalleryCardCell(el: HTMLElement): boolean {
    if (isInsideScrapConfirmBar(el)) return false;
    if (el.closest('article, li, [role="listitem"], [data-testid*="card" i], [data-jamassist-card-slug], a[href*="/nba/cards/"], a[href*="?card="]')) {
      return true;
    }
    let cur: HTMLElement | null = el.parentElement;
    for (let depth = 0; depth < 6 && cur && cur !== document.body; depth += 1) {
      const rect = cur.getBoundingClientRect();
      const bounded = (rect.width === 0 && rect.height === 0) || (rect.width <= 500 && rect.height <= 760);
      if (!bounded) break;
      if (
        countDistinctCardsInContainer(cur) === 1 &&
        cur.querySelector('img[src*="assets.sorare.com"], video, [style*="--mask-shape"], a[href*="/nba/cards/"], a[href*="?card="]')
      ) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function isScrapSelectionModeActive(): boolean {
    if (/[?&]selectionMode=scrap\b/i.test(window.location.search)) return true;

    // Live Sorare DOM (verified): header text "Select Cards to scrap" above gallery
    const headers = document.querySelectorAll("div, h1, h2, h3, span");
    for (const h of Array.from(headers)) {
      if (!(h instanceof HTMLElement) || h.closest("#jamassist-scrap-hud, #jamassist-lineup-hud")) continue;
      if (h.childElementCount > 1) continue;
      if (/^select\s+cards\s+to\s+scrap$/i.test((h.textContent ?? "").replace(/\s+/g, " ").trim()) && isElementVisible(h)) {
        return true;
      }
    }

    // Live Sorare DOM (verified): bottom-middle sticky confirmation bar containing <button>Scrap</button> + red X (<svg data-icon="iconX">)
    const cancelIcons = document.querySelectorAll('svg[data-icon="iconX"]');
    for (const icon of Array.from(cancelIcons)) {
      const bar = icon.closest('div[class*="c63"], div[class*="portal"], div');
      const stickyBar = icon.closest("div")?.parentElement?.parentElement?.parentElement?.parentElement;
      for (const candidate of [bar, stickyBar, icon.closest("div")?.parentElement?.parentElement]) {
        if (!(candidate instanceof HTMLElement) || candidate.closest("#jamassist-scrap-hud")) continue;
        const hasScrapBtn = Array.from(candidate.querySelectorAll("button")).some((b) =>
          /^scrap$/i.test((b.textContent ?? "").replace(/\s+/g, " ").trim()),
        );
        if (hasScrapBtn && isElementVisible(candidate)) return true;
      }
    }

    // Live Sorare DOM (verified): selected card displays <svg data-icon="iconRotateLeft"> "Undo (630)"
    const undoBtn = Array.from(document.querySelectorAll("main button")).find((b) => {
      if (!(b instanceof HTMLElement) || b.closest("#jamassist-scrap-hud")) return false;
      const txt = (b.textContent ?? "").replace(/\s+/g, " ").trim();
      return (
        Boolean(b.querySelector('svg[data-icon="iconRotateLeft"]')) ||
        /^undo\s*\(\s*\d+\s*\)$/i.test(txt)
      ) && isElementVisible(b);
    });
    if (undoBtn) return true;

    // Live Sorare DOM (verified): >=2 fullWidth numeric Essence footer buttons inside card cells
    let numericEssenceButtons = 0;
    const allMainBtns = document.querySelectorAll('main button, main [role="button"]');
    for (const b of Array.from(allMainBtns)) {
      if (!(b instanceof HTMLElement)) continue;
      if (b.closest("#jamassist-scrap-hud, #jamassist-lineup-hud, .jamassist-card-tag-btn, .jamassist-card-overlay-pill")) continue;
      if (!isElementVisible(b) || isInsideScrapConfirmBar(b)) continue;
      const lbl = (b.textContent ?? "").replace(/\s+/g, " ").trim();
      const hasEssenceSvg = Array.from(b.querySelectorAll("svg")).some(
        (s) => s.getAttribute("viewBox") === "0 0 27 36",
      );
      if (
        isScrapFooterEssenceButtonText(lbl) &&
        (hasEssenceSvg || b.classList.contains("fullWidth")) &&
        isInsideGalleryCardCell(b)
      ) {
        numericEssenceButtons += 1;
        if (numericEssenceButtons >= 2) return true;
      }
    }

    const cardCheckboxes = document.querySelectorAll(
      'main input[type="checkbox"], main [role="checkbox"], [data-testid*="card" i] input[type="checkbox"]',
    );
    for (const cb of Array.from(cardCheckboxes)) {
      if (
        cb instanceof HTMLElement &&
        !cb.closest("#jamassist-scrap-hud, #jamassist-lineup-hud") &&
        isElementVisible(cb) &&
        isInsideGalleryCardCell(cb)
      ) {
        return true;
      }
    }
    const barCandidates = document.querySelectorAll('button, [role="button"], [role="status"], footer, aside, div');
    for (const el of Array.from(barCandidates)) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.closest("#jamassist-scrap-hud, #jamassist-lineup-hud")) continue;
      if (el.childElementCount > 10) continue;
      const txt = (el.textContent ?? "").replace(/\s+/g, " ").trim();
      if (txt.length >= 6 && txt.length <= 90 && isScrapSelectionBarText(txt) && isElementVisible(el)) {
        return true;
      }
    }
    return false;
  }

  /** Checks Sorare's own DOM attributes/buttons/checkboxes to tell if a card tile is selected for scrapping. */
  function isTileSelectedBySorareDom(cell: HTMLElement): boolean {
    if (
      cell.getAttribute("aria-checked") === "true" ||
      cell.getAttribute("aria-selected") === "true" ||
      cell.getAttribute("aria-pressed") === "true" ||
      cell.getAttribute("data-selected") === "true" ||
      cell.getAttribute("data-state") === "checked" ||
      cell.getAttribute("data-checked") === "true"
    ) {
      return true;
    }
    // Live Sorare DOM (verified): selected tile wraps artwork in .withGlow.active or swaps footer to Undo (N) + iconRotateLeft.
    if (cell.querySelector('.withGlow.active, [class*="withGlow"][class*="active"], svg[data-icon="iconRotateLeft"]')) {
      return true;
    }
    const checkedCb = cell.querySelector(
      'input[type="checkbox"]:checked, [role="checkbox"][aria-checked="true"], [data-state="checked"], [data-selected="true"]',
    );
    if (checkedCb) return true;
    const btns = Array.from(cell.querySelectorAll('button, [role="button"]'));
    for (const b of btns) {
      if (!(b instanceof HTMLElement) || b.closest(".jamassist-card-tag-btn, .jamassist-card-overlay-pill")) continue;
      const lbl = `${b.textContent ?? ""} ${b.getAttribute("aria-label") ?? ""}`.trim().toLowerCase();
      if (
        /^undo\s*\(\s*[\d,\s]+\s*\)$/i.test((b.textContent ?? "").trim()) ||
        /\b(?:selected|deselect|unselect|remove from scrap|cancel scrap)\b/.test(lbl) ||
        /^(?:remove|added|picked)$/.test(lbl)
      ) {
        return true;
      }
      if (
        b.getAttribute("aria-pressed") === "true" ||
        b.getAttribute("aria-checked") === "true" ||
        b.getAttribute("data-selected") === "true" ||
        b.getAttribute("data-state") === "checked"
      ) {
        return true;
      }
    }
    return false;
  }

  function isTileAlreadySelectedForScrap(cell: HTMLElement): boolean {
    if (cell.getAttribute("data-jamassist-scrap-picked") === "1") return true;
    if (cell.querySelector('[data-jamassist-scrap-picked="1"]')) return true;
    return isTileSelectedBySorareDom(cell);
  }

  function getScrapControlLabel(el: HTMLElement): string {
    return `${el.textContent ?? ""} ${el.getAttribute("aria-label") ?? ""} ${el.getAttribute("title") ?? ""}`
      .replace(/\s+/g, " ")
      .trim();
  }

  function revealCardScrapControls(cell: HTMLElement): void {
    const rect = cell.getBoundingClientRect();
    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + rect.height / 2);
    const targets: HTMLElement[] = [cell];
    const innerNodes = cell.querySelectorAll('a, img, video, [data-testid*="card" i]');
    for (const n of Array.from(innerNodes).slice(0, 3)) {
      if (n instanceof HTMLElement && !targets.includes(n)) targets.push(n);
    }
    for (const t of targets) {
      if (typeof PointerEvent === "function") {
        for (const pEvt of ["pointerover", "pointerenter", "pointermove"]) {
          try {
            t.dispatchEvent(
              new PointerEvent(pEvt, {
                bubbles: pEvt !== "pointerenter",
                cancelable: true,
                clientX: cx,
                clientY: cy,
                pointerType: "mouse",
                isPrimary: true,
              }),
            );
          } catch {
            // Non-fatal synthetic pointer hover
          }
        }
      }
      for (const mEvt of ["mouseover", "mouseenter", "mousemove"]) {
        try {
          t.dispatchEvent(
            new MouseEvent(mEvt, {
              bubbles: mEvt !== "mouseenter",
              cancelable: true,
              clientX: cx,
              clientY: cy,
              view: window,
            }),
          );
        } catch {
          // Non-fatal synthetic mouse hover
        }
      }
    }
  }

  /**
   * Finds the exact per-card "Select to scrap" hover button, big button below the card,
   * or checkbox INSIDE a single gallery card cell.
   * Hard safety rules:
   * - Never returns an <a href> card link (never opens the card detail page).
   * - Never returns a confirmation button ("Scrap 5 cards", "Confirm", bottom-middle bar, etc.).
   * - Never clicks extension-injected tag/overlay buttons.
   */
  function findPerCardScrapControl(
    cell: HTMLElement,
    inMultiSelectMode: boolean,
  ): HTMLElement | null {
    // Verify cell strictly scopes to 1 card so we never grab a page-level bar button.
    if (countDistinctCardsInContainer(cell) > 1) return null;
    if (isTileSelectedBySorareDom(cell)) return null;

    const allCellButtons = Array.from(cell.querySelectorAll('button, [role="button"]')).filter(
      (b): b is HTMLElement =>
        b instanceof HTMLElement &&
        !(b as HTMLButtonElement).disabled &&
        b.getAttribute("aria-disabled") !== "true" &&
        !b.closest(".jamassist-card-tag-btn, .jamassist-card-overlay-pill, #jamassist-scrap-hud") &&
        !isForbiddenScrapClickTarget(b, cell),
    );
    const buttons = allCellButtons.filter((b) => !b.closest("a[href]"));
    const sortedButtons = [...buttons].sort(
      (a, b) => Number(isElementVisible(b)) - Number(isElementVisible(a)),
    );

    if (inMultiSelectMode) {
      // Live Sorare DOM (verified): in selection mode, each unselected card renders a big fullWidth footer
      // <button> below the card showing purely the Essence integer (e.g. "630") + <svg viewBox="0 0 27 36">.
      const numericFooterBtn = sortedButtons.find((btn) => {
        if (!isElementVisible(btn)) return false;
        const txt = (btn.textContent ?? "").replace(/\s+/g, " ").trim();
        if (!isScrapFooterEssenceButtonText(txt)) return false;
        const hasEssenceSvg = Array.from(btn.querySelectorAll("svg")).some(
          (s) => s.getAttribute("viewBox") === "0 0 27 36",
        );
        return hasEssenceSvg || btn.classList.contains("fullWidth");
      });
      if (numericFooterBtn) return numericFooterBtn;
    } else {
      // Live Sorare DOM (verified): before selection mode, each card already mounts a top-right hover icon
      // <button> inside div.cvn0ezlzo with empty textContent and <svg viewBox="0 0 17 16">.
      const hoverScrapBtn = buttons.find((btn) => {
        if (btn.tagName.toLowerCase() !== "button") return false;
        if (btn.querySelector("a, img, video")) return false;
        if ((btn.textContent ?? "").replace(/\s+/g, "").trim() !== "") return false;
        return Array.from(btn.querySelectorAll("svg")).some(
          (s) => s.getAttribute("viewBox") === "0 0 17 16",
        );
      });
      if (hoverScrapBtn) return hoverScrapBtn;
    }

    // Fallback: explicit per-card "Select to scrap" text / aria-label / title controls.
    for (const btn of sortedButtons) {
      const textOnly = (btn.textContent ?? "").replace(/\s+/g, " ").trim();
      const ariaOnly = (btn.getAttribute("aria-label") ?? "").replace(/\s+/g, " ").trim();
      const titleOnly = (btn.getAttribute("title") ?? "").replace(/\s+/g, " ").trim();
      if (
        isPerCardScrapSelectButtonText(textOnly, inMultiSelectMode) ||
        isPerCardScrapSelectButtonText(ariaOnly, inMultiSelectMode) ||
        isPerCardScrapSelectButtonText(titleOnly, inMultiSelectMode) ||
        isPerCardScrapSelectButtonText(getScrapControlLabel(btn), inMultiSelectMode)
      ) {
        return btn;
      }
    }

    const cb = cell.querySelector(
      'input[type="checkbox"]:not(:checked):not(:disabled), [role="checkbox"][aria-checked="false"]',
    );
    if (cb instanceof HTMLElement && !isForbiddenScrapClickTarget(cb, cell)) {
      return cb;
    }

    return null;
  }

  /** Opens a card action menu trigger, including Radix UI menus that listen to pointerdown. */
  function openMenuTrigger(btn: HTMLElement): void {
    const rect = btn.getBoundingClientRect();
    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + rect.height / 2);
    if (typeof PointerEvent === "function") {
      try {
        btn.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: cx,
            clientY: cy,
            pointerType: "mouse",
            isPrimary: true,
          }),
        );
      } catch {
        // Non-fatal synthetic pointerdown
      }
    }
    try {
      btn.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: cx,
          clientY: cy,
          view: window,
        }),
      );
    } catch {
      // Non-fatal synthetic mousedown
    }
    btn.click();
  }

  function findCardActionMenuButton(cell: HTMLElement): HTMLElement | null {
    const buttons = Array.from(cell.querySelectorAll('button, [role="button"]')).filter(
      (b): b is HTMLElement =>
        b instanceof HTMLElement &&
        isElementVisible(b) &&
        !b.closest(".jamassist-card-tag-btn, .jamassist-card-overlay-pill, #jamassist-scrap-hud") &&
        !(b as HTMLButtonElement).disabled,
    );
    return (
      buttons.find((b) => {
        if (b.getAttribute("aria-haspopup") === "menu") return true;
        const lbl = getScrapControlLabel(b).toLowerCase();
        return /\b(?:more|actions?|options?|menu)\b/.test(lbl);
      }) ?? null
    );
  }

  function findOpenScrapMenuItem(inMultiSelectMode: boolean): HTMLElement | null {
    const items = Array.from(
      document.querySelectorAll('[role="menuitem"], [role="menu"] button, [data-radix-popper-content-wrapper] button'),
    ).filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement &&
        isElementVisible(el) &&
        !el.closest("#jamassist-scrap-hud, #jamassist-lineup-hud, .jamassist-tag-popover"),
    );
    for (const item of items) {
      const txt = (item.textContent ?? "").replace(/\s+/g, " ").trim();
      const aria = (item.getAttribute("aria-label") ?? "").replace(/\s+/g, " ").trim();
      if (
        isPerCardScrapSelectButtonText(txt, inMultiSelectMode) ||
        isPerCardScrapSelectButtonText(aria, inMultiSelectMode)
      ) {
        return item;
      }
    }
    return null;
  }

  function tryCloseOpenCardDetailDrawer(): boolean {
    if (!isCardDetailLocation(window.location.pathname, window.location.search)) return false;
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"]')).filter(
      (d): d is HTMLElement => d instanceof HTMLElement && isElementVisible(d) && !d.closest("#jamassist-scrap-hud"),
    );
    for (const dlg of dialogs) {
      const closeBtn = Array.from(dlg.querySelectorAll('button, [role="button"]')).find((b) => {
        if (!(b instanceof HTMLElement) || !isElementVisible(b)) return false;
        const lbl = `${b.textContent ?? ""} ${b.getAttribute("aria-label") ?? ""} ${b.getAttribute("title") ?? ""}`
          .trim()
          .toLowerCase();
        return /^(?:close|dismiss|back|×|✕|x)$/.test(lbl) || lbl.includes("close");
      });
      if (closeBtn instanceof HTMLElement) {
        closeBtn.click();
        return true;
      }
    }
    return false;
  }

  function findEligibleScrapTilesForTarget(target: ScrapTargetPlayer): HTMLElement[] {
    stampVisibleCardSlugsFromLinks();
    const normName = normalizeNameForMatch(target.playerName);
    const slugLower = target.playerSlug.trim().toLowerCase();
    const targetCardSlugs = new Set(target.cardSlugs.map((s) => s.toLowerCase()));
    const targetPicUuids = new Set((target.pictureUuids ?? []).map((u) => u.toLowerCase()));
    const matches: Array<{ cell: HTMLElement; exactSlug: boolean }> = [];
    const seen = new Set<HTMLElement>();

    const nodes = document.querySelectorAll(
      '[data-jamassist-card-slug], video, [style*="--mask-shape"], img[src*="assets.sorare.com"], img[alt], a[href*="/nba/cards/"], a[href*="?card="], [data-card-slug], [data-testid*="card" i]',
    );
    for (const node of Array.from(nodes)) {
      if (!isElementVisible(node)) continue;
      if (node.closest('[role="dialog"], [aria-modal="true"], #jamassist-scrap-hud')) continue;
      const cell = findScrapCardCell(node);
      if (!cell || seen.has(cell)) continue;
      if (cell.closest('[role="dialog"], [aria-modal="true"], #jamassist-scrap-hud')) continue;
      if (isTileAlreadySelectedForScrap(cell)) continue;
      if (cell.getAttribute("data-jamassist-card-sealed") === "1") continue;

      const stampedEdition = (cell.getAttribute("data-jamassist-card-edition") ?? "").toLowerCase();
      const stampedSkin = (cell.getAttribute("data-jamassist-card-skin") ?? "").toLowerCase();
      const stampedVariant = (cell.getAttribute("data-jamassist-card-variant") ?? "").toLowerCase();
      const stampedPower = Number(cell.getAttribute("data-jamassist-card-power") ?? "");
      const scrapBoostPct =
        Number.isFinite(stampedPower) && stampedPower >= 0.99
          ? Math.round((stampedPower - 1) * 100)
          : readTileBoostPct(cell);
      const scrapSkinTok = normalizeSkinEditionToken(
        stampedVariant ||
          stampedSkin ||
          stampedEdition ||
          (cell.querySelector('.c60o4zufs, [class*="boost" i]')?.className.match(
            /\b(legendary|mythic|full[_-]art|prophecy|eclipse|four[_-]suits|action[_-]shot|holo|shiny|standard)\b/i,
          )?.[1] ??
            ""),
      );

      const anchor = cell.querySelector('a[href*="/nba/cards/"], a[href*="?card="]');
      const img = cell.querySelector('img[src*="assets.sorare.com"], img[alt]');
      const cellUuids = readTilePictureUuids(cell);
      const video = cell.querySelector("video");
      const src = `${node.getAttribute("src") ?? ""} ${img?.getAttribute("src") ?? ""} ${video?.getAttribute("poster") ?? ""} ${video?.getAttribute("src") ?? ""} ${video?.getAttribute("style") ?? ""}`.toLowerCase();
      const href = `${node.getAttribute("href") ?? ""} ${anchor?.getAttribute("href") ?? ""}`.toLowerCase();
      const stampedSlug = (cell.getAttribute("data-jamassist-card-slug") ?? "").toLowerCase();
      const dataSlug = (
        stampedSlug ||
        node.getAttribute("data-card-slug") ||
        cell.getAttribute("data-card-slug") ||
        cell.querySelector("[data-card-slug]")?.getAttribute("data-card-slug") ||
        ""
      ).toLowerCase();
      const alt = `${node.getAttribute("alt") ?? ""} ${img?.getAttribute("alt") ?? ""}`;
      const aria = `${node.getAttribute("aria-label") ?? ""} ${cell.getAttribute("aria-label") ?? ""}`;
      const stampedPlayer = cell.getAttribute("data-jamassist-card-player") ?? "";
      const text = `${stampedPlayer} ${cell.textContent ?? ""}`;

      // When the cell's exact slug is stamped and we know which duplicate copies to scrap, enforce exact slug match
      // so we never click a protected/keeper copy of the same player.
      if (dataSlug && targetCardSlugs.size > 0 && !targetCardSlugs.has(dataSlug)) {
        continue;
      }

      const uuidMatched =
        targetPicUuids.size > 0 && cellUuids.some((u) => targetPicUuids.has(u));
      const exactSlug =
        (dataSlug && targetCardSlugs.has(dataSlug)) ||
        Array.from(targetCardSlugs).some(
          (s) => containsExactSlug(src, s) || containsExactSlug(href, s),
        );

      // Never scrap lazy unverified <svg> loading placeholders before card media/slug resolves.
      if (!dataSlug && cellUuids.length === 0 && cell.querySelector("svg")) {
        continue;
      }
      // Unconditional hard safety guards (NEVER bypassed even when exactSlug matches!):
      // Standard cards never render <video>; block all <video>, >= +10%, variants, Holo, and Legendary cards.
      if (cell.querySelector("video")) continue;
      if (scrapBoostPct !== null && scrapBoostPct >= 10) continue;
      if (stampedVariant && stampedVariant !== "base") continue;
      if (
        /\bvariant(?:_\d+)?\b|four[_-]suits|eclipse|prophecy|action[_-]shot|full[_-]art/.test(
          `${stampedEdition} ${stampedSkin}`,
        )
      ) {
        continue;
      }
      if (
        scrapSkinTok &&
        scrapSkinTok !== "standard" &&
        scrapSkinTok !== "shiny"
      ) {
        continue;
      }
      if (
        !target.allowExcessShiny &&
        ((scrapBoostPct !== null && scrapBoostPct >= 5) ||
          scrapSkinTok === "shiny" ||
          (!stampedEdition && !stampedSkin && cell.querySelector('[style*="mask-foil"], [style*="front_foil"]')))
      ) {
        continue;
      }
      const playerMatch =
        exactSlug ||
        uuidMatched ||
        (slugLower && (dataSlug.includes(slugLower) || src.includes(slugLower) || href.includes(slugLower))) ||
        (normName &&
          (normalizeNameForMatch(alt).includes(normName) ||
            normalizeNameForMatch(aria).includes(normName) ||
            normalizeNameForMatch(text).includes(normName)));
      if (!playerMatch) continue;

      if (
        !isSafeScrapTileMetadata({
          text,
          alt: `${alt} ${stampedEdition} ${stampedSkin} ${stampedVariant}`,
          ariaLabel: aria,
          src,
          href,
          allowExcessShiny: target.allowExcessShiny,
        })
      ) {
        continue;
      }

      seen.add(cell);
      matches.push({ cell, exactSlug: exactSlug || uuidMatched });
    }

    // Prefer exact slug matches first.
    matches.sort((a, b) => Number(b.exactSlug) - Number(a.exactSlug));
    return matches.map((m) => m.cell);
  }

  function showScrapHelperHud(
    targets: ScrapTargetPlayer[],
    totalCards: number,
    totalEssence: number,
    hasEstimates: boolean,
  ): void {
    const existing = document.getElementById("jamassist-scrap-hud");
    if (existing) existing.remove();
    if (!document.body || targets.length === 0) return;

    // Restore any prior hide-unselected filter.
    document.querySelectorAll("[data-jamassist-scrap-hidden]").forEach((el) => {
      if (el instanceof HTMLElement) {
        el.style.display = "";
        el.removeAttribute("data-jamassist-scrap-hidden");
      }
    });

    const host = document.createElement("div");
    host.id = "jamassist-scrap-hud";
    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host { all: initial; }
      button, input { font-family: inherit; }
      .hud {
        position: fixed; right: 18px; bottom: 66px; width: 320px; max-height: 70vh;
        display: flex; flex-direction: column; z-index: 2147483647;
        border-radius: 16px; border: 1px solid rgba(192, 132, 252, 0.35);
        background: linear-gradient(180deg, rgba(26, 20, 38, 0.94) 0%, rgba(14, 16, 24, 0.97) 100%);
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 20px 44px -10px rgba(0, 0, 0, 0.82);
        backdrop-filter: blur(16px) saturate(150%);
        padding: 11px 12px; color: #f4f4f5;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, ui-sans-serif, system-ui, sans-serif;
      }
      .hdr { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
      .title { font-size: 11.5px; font-weight: 700; color: #d8b4fe; }
      .meta { font-size: 9.5px; color: #a1a1aa; }
      .close { background: transparent; border: none; color: #a1a1aa; cursor: pointer; font-size: 15px; padding: 2px 4px; }
      .close:hover { color: #ffffff; }
      .safety {
        font-size: 9px; color: #86efac; background: rgba(16, 185, 129, 0.12);
        border: 1px solid rgba(16, 185, 129, 0.28); border-radius: 8px;
        padding: 4px 7px; margin-bottom: 7px;
      }
      .step-prompt {
        display: none; font-size: 9.5px; line-height: 1.35; color: #fde68a;
        background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(251, 191, 36, 0.45);
        border-radius: 9px; padding: 6px 8px; margin-bottom: 7px; font-weight: 600;
      }
      .step-prompt.show { display: block; }
      .list { display: flex; flex-direction: column; gap: 4px; overflow-y: auto; max-height: 220px; padding-right: 2px; }
      .row {
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        font-size: 10.5px; padding: 4px 7px; border-radius: 9px;
        background: rgba(17, 23, 38, 0.78); border: 1px solid rgba(255, 255, 255, 0.07);
      }
      .row.active { border-color: rgba(192, 132, 252, 0.65); background: rgba(168, 85, 247, 0.16); }
      .row.done { opacity: 0.55; }
      .row.done .name { text-decoration: line-through; color: #94a3b8; }
      .name { font-weight: 600; color: #f8fafc; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
      .badge { font-size: 9.5px; color: #e9d5ff; flex-shrink: 0; }
      .footer {
        margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.08);
        display: flex; flex-direction: column; gap: 6px;
      }
      .status { font-size: 9.5px; color: #cbd5e1; line-height: 1.3; }
      .actions { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
      .btn {
        border: none; border-radius: 8px; font-size: 10px; font-weight: 700;
        padding: 5px 8px; cursor: pointer;
      }
      .btn-primary { background: linear-gradient(180deg, #c084fc, #9333ea); color: #ffffff; }
      .btn-stop { background: linear-gradient(180deg, #fb7185, #e11d48); color: #fff1f2; }
      .btn-sec { background: rgba(255,255,255,0.09); color: #e2e8f0; border: 1px solid rgba(255,255,255,0.14); }
      .btn:disabled { opacity: 0.45; cursor: default; }
      .hide-toggle { display: flex; align-items: center; gap: 5px; font-size: 9.5px; color: #cbd5e1; cursor: pointer; }
    `;

    const hud = document.createElement("div");
    hud.className = "hud";

    const hdr = document.createElement("div");
    hdr.className = "hdr";
    const left = document.createElement("div");
    const titleEl = document.createElement("div");
    titleEl.className = "title";
    titleEl.textContent = `Set Scrap Helper • ${totalCards} cards (${hasEstimates ? "~" : ""}${totalEssence}E)`;
    const metaEl = document.createElement("div");
    metaEl.className = "meta";
    metaEl.textContent = `${targets.length} player${targets.length === 1 ? "" : "s"} • Standard copies only`;
    left.append(titleEl, metaEl);

    let running = false;
    let aborted = false;
    let waitingForFirstCard = false;
    let currentIndex = 0;
    let totalPicked = 0;
    let timers: number[] = [];
    let unlockWatcherObserver: MutationObserver | null = null;
    let unlockWatcherInterval: number | null = null;
    let pendingFirstCell: HTMLElement | null = null;
    let scrapConfirmRecorded = false;
    const liveEssenceBySlug: Record<string, number> = {};

    function mergeLiveEssence(entries: Record<string, number>): void {
      for (const [slug, val] of Object.entries(entries)) {
        if (slug && typeof val === "number" && val > 0) {
          liveEssenceBySlug[slug.toLowerCase()] = Math.round(val);
        }
      }
    }

    function resolveTargetEssence(t: ScrapTargetPlayer): { essence: number; estimated: boolean } {
      const matched = t.cardSlugs
        .map((s) => liveEssenceBySlug[s.toLowerCase()])
        .filter((v): v is number => typeof v === "number" && v > 0);
      if (matched.length === 0) {
        return { essence: t.estimatedEssence, estimated: t.hasEstimates };
      }
      if (matched.length >= t.count) {
        return {
          essence: matched.slice(0, t.count).reduce((s, n) => s + n, 0),
          estimated: false,
        };
      }
      const perCard = matched[0];
      return {
        essence:
          matched.reduce((s, n) => s + n, 0) + (t.count - matched.length) * perCard,
        estimated: true,
      };
    }

    function resolveCurrentTotalEssence(): { essence: number; estimated: boolean } {
      let sum = 0;
      let est = false;
      for (const t of targets) {
        const info = resolveTargetEssence(t);
        sum += info.essence;
        if (info.estimated) est = true;
      }
      return { essence: sum, estimated: est };
    }

    function clearTimers(): void {
      for (const id of timers) window.clearTimeout(id);
      timers = [];
    }

    function stopFirstCardUnlockWatcher(): void {
      waitingForFirstCard = false;
      pendingFirstCell = null;
      if (unlockWatcherObserver) {
        try {
          unlockWatcherObserver.disconnect();
        } catch {
          // Ignore disconnect error
        }
        unlockWatcherObserver = null;
      }
      if (unlockWatcherInterval !== null) {
        window.clearInterval(unlockWatcherInterval);
        unlockWatcherInterval = null;
      }
      stepPromptEl.classList.remove("show");
    }

    function applyHideUnselected(enable: boolean): void {
      // Always restore any previously hidden elements directly by attribute (never depend on 0x0 rects).
      document.querySelectorAll("[data-jamassist-scrap-hidden]").forEach((el) => {
        if (el instanceof HTMLElement) {
          el.style.display = "";
          el.removeAttribute("data-jamassist-scrap-hidden");
        }
      });
      if (!enable) return;

      const nodes = document.querySelectorAll(
        'main [data-jamassist-card-slug], main video, main [style*="--mask-shape"], main img[src*="assets.sorare.com"], main a[href*="/nba/cards/"], main a[href*="?card="]',
      );
      const seenCells = new Set<HTMLElement>();
      const selectedCells: HTMLElement[] = [];
      const unselectedCells: HTMLElement[] = [];
      for (const node of Array.from(nodes)) {
        const cell = findScrapCardCell(node);
        if (!cell || seenCells.has(cell)) continue;
        if (!cell.closest("main") || cell.closest("#jamassist-scrap-hud, #jamassist-lineup-hud")) continue;
        if (countDistinctCardsInContainer(cell) > 1) continue;
        seenCells.add(cell);
        if (isTileAlreadySelectedForScrap(cell)) {
          selectedCells.push(cell);
        } else {
          unselectedCells.push(cell);
        }
      }
      if (!shouldHideUnselectedScrapCards(selectedCells.length, unselectedCells.length)) {
        hideCb.checked = false;
        statusEl.textContent =
          selectedCells.length === 0
            ? "No selected cards are visible on this page yet. Scroll/browse to a page with selected cards before hiding unselected."
            : "All visible cards on this page are already selected.";
        return;
      }
      for (const cell of unselectedCells) {
        cell.style.display = "none";
        cell.setAttribute("data-jamassist-scrap-hidden", "1");
      }
      statusEl.textContent = `Showing ${selectedCells.length} selected card${selectedCells.length === 1 ? "" : "s"} on this page (hid ${unselectedCells.length} unselected).`;
    }

    function clearSearchInputSafely(): void {
      const inp = findSetScrapSearchInput();
      if (inp && inp.value) {
        setReactInputValue(inp, "");
      }
    }

    // Passive listener: if the USER themselves clicks Sorare's bottom-middle Scrap confirmation button,
    // log the scrapped card count & Essence to Wrapped history (never auto-clicked).
    const onTrustedUserScrapConfirm = (ev: MouseEvent) => {
      if (!ev.isTrusted || scrapConfirmRecorded || totalPicked <= 0) return;
      const targetEl = ev.target instanceof Element ? ev.target.closest('button, [role="button"]') : null;
      if (!(targetEl instanceof HTMLElement) || targetEl.closest("#jamassist-scrap-hud")) return;
      const label = getScrapControlLabel(targetEl);
      if (!isScrapConfirmationButtonText(label)) return;
      // Ignore any stray card-level clicks; only count genuine bottom sticky bar confirmation clicks.
      if (isInsideGalleryCardCell(targetEl)) return;
      scrapConfirmRecorded = true;
      const liveSummary = resolveCurrentTotalEssence();
      const estimatedEssence = Math.round(
        liveSummary.essence * (totalPicked / Math.max(1, totalCards)),
      );
      try {
        chrome.runtime.sendMessage({
          type: "RECORD_WRAPPED_SCRAP_EVENT",
          count: totalPicked,
          essence: Math.max(0, estimatedEssence),
        });
      } catch {
        // Ignore if extension context reloaded
      }
    };
    document.addEventListener("click", onTrustedUserScrapConfirm, true);

    function cleanupAndClose(): void {
      running = false;
      aborted = true;
      stopFirstCardUnlockWatcher();
      clearTimers();
      applyHideUnselected(false);
      window.removeEventListener("keydown", onEsc);
      document.removeEventListener("click", onTrustedUserScrapConfirm, true);
      host.remove();
    }

    const onEsc = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && (running || waitingForFirstCard)) {
        running = false;
        aborted = true;
        stopFirstCardUnlockWatcher();
        clearTimers();
        clearSearchInputSafely();
        statusEl.textContent = `Stopped (Esc). Selected ${totalPicked}/${totalCards} cards. Review & click Scrap on Sorare.`;
        syncUi();
      }
    };
    window.addEventListener("keydown", onEsc);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "close";
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", cleanupAndClose);
    hdr.append(left, closeBtn);

    const safetyBanner = document.createElement("div");
    safetyBanner.className = "safety";
    safetyBanner.textContent =
      "Safe mode: skips Holo/Legendary, Sealed & In-Lineup cards. Never clicks final Scrap confirmation.";

    const stepPromptEl = document.createElement("div");
    stepPromptEl.className = "step-prompt";
    stepPromptEl.textContent =
      "Step 1: Hover & click 'Select to scrap' on the highlighted card (or any 1 card) to unlock Sorare's big buttons below each card. Auto-Select resumes automatically.";

    const list = document.createElement("div");
    list.className = "list";
    const rowEls: HTMLDivElement[] = [];
    const pickedCounts: number[] = targets.map(() => 0);

    targets.forEach((t, idx) => {
      const r = document.createElement("div");
      r.className = "row";
      const n = document.createElement("span");
      n.className = "name";
      n.textContent = t.playerName;
      const b = document.createElement("span");
      b.className = "badge";
      b.textContent = `0/${t.count} • ${t.hasEstimates ? "~" : ""}${t.estimatedEssence}E`;
      r.append(n, b);
      list.append(r);
      rowEls.push(r);
      void idx;
    });

    const statusEl = document.createElement("div");
    statusEl.className = "status";
    statusEl.textContent = "Click Auto-Select All (or Select Next). Press Esc or Stop anytime.";

    const autoBtn = document.createElement("button");
    autoBtn.type = "button";
    autoBtn.className = "btn btn-primary";
    autoBtn.textContent = "Auto-Select All";

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "btn btn-sec";
    nextBtn.textContent = "Select Next";

    const hideLabel = document.createElement("label");
    hideLabel.className = "hide-toggle";
    const hideCb = document.createElement("input");
    hideCb.type = "checkbox";
    hideCb.addEventListener("change", () => {
      applyHideUnselected(hideCb.checked);
    });
    hideLabel.append(hideCb, document.createTextNode("Hide unselected on screen"));

    function startFirstCardUnlockWatcher(
      cellToWatch: HTMLElement,
      idx: number,
      playerName: string,
      autoResumeLoop: boolean,
    ): void {
      stopFirstCardUnlockWatcher();
      waitingForFirstCard = true;
      pendingFirstCell = cellToWatch;
      running = false;
      stepPromptEl.textContent =
        `Step 1: Hover & click "Select to scrap" on ${playerName} (highlighted) to unlock Sorare's big buttons below each card. Auto-Select will resume automatically!`;
      stepPromptEl.classList.add("show");
      statusEl.textContent = `Waiting for 1st card selection on ${playerName}... (Esc to cancel)`;
      syncUi();

      const checkUnlocked = () => {
        if (!waitingForFirstCard || aborted) return;
        const target = targets[idx];
        let matchedSelectedCell: HTMLElement | null =
          pendingFirstCell && document.contains(pendingFirstCell) && isTileSelectedBySorareDom(pendingFirstCell)
            ? pendingFirstCell
            : null;
        const modeActive = isScrapSelectionModeActive();
        if (!modeActive && !matchedSelectedCell) return;

        // If React remounted the card wrapper on entering scrap mode, find the selected tile for targets[idx].
        if (!matchedSelectedCell && target) {
          const normName = normalizeNameForMatch(target.playerName);
          const slugLower = target.playerSlug.trim().toLowerCase();
          const candidates = document.querySelectorAll(
            'video, [style*="--mask-shape"], img[src*="assets.sorare.com"], img[alt], a[href*="/nba/cards/"], a[href*="?card="], [data-card-slug], [data-testid*="card" i]',
          );
          for (const node of Array.from(candidates)) {
            const c = findScrapCardCell(node);
            if (!c || c.closest("#jamassist-scrap-hud") || !isTileSelectedBySorareDom(c)) continue;
            const hay = `${c.textContent ?? ""} ${node.getAttribute("alt") ?? ""} ${node.getAttribute("src") ?? ""} ${node.getAttribute("href") ?? ""}`;
            if (
              (slugLower && hay.toLowerCase().includes(slugLower)) ||
              (normName && normalizeNameForMatch(hay).includes(normName))
            ) {
              matchedSelectedCell = c;
              break;
            }
          }
        }

        // Reconcile if the user selected the highlighted target card so we never click/deselect it.
        if (matchedSelectedCell && target && pickedCounts[idx] < target.count) {
          matchedSelectedCell.setAttribute("data-jamassist-scrap-picked", "1");
          pickedCounts[idx] += 1;
          totalPicked += 1;
          if (pickedCounts[idx] >= target.count) {
            currentIndex = idx + 1;
          }
        }
        stopFirstCardUnlockWatcher();
        if (autoResumeLoop) {
          statusEl.textContent = "Multi-select unlocked! Selecting remaining cards via per-card buttons...";
          aborted = false;
          running = true;
          syncUi();
          timers.push(window.setTimeout(runAllLoop, 260));
        } else {
          statusEl.textContent = "Multi-select unlocked! Click Select Next or Resume Auto-Select to continue.";
          syncUi();
        }
      };

      try {
        unlockWatcherObserver = new MutationObserver(checkUnlocked);
        unlockWatcherObserver.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["aria-checked", "aria-selected", "aria-pressed", "class"],
        });
      } catch {
        // Fallback to interval only
      }
      unlockWatcherInterval = window.setInterval(checkUnlocked, 350);
    }

    function syncUi(): void {
      const liveSummary = resolveCurrentTotalEssence();
      titleEl.textContent = `Set Scrap Helper • ${totalCards} cards (${liveSummary.estimated ? "~" : ""}${liveSummary.essence.toLocaleString()}E)`;
      rowEls.forEach((r, idx) => {
        const t = targets[idx];
        const rowInfo = resolveTargetEssence(t);
        const done = pickedCounts[idx] >= t.count;
        r.classList.toggle("done", done);
        r.classList.toggle("active", !done && idx === currentIndex);
        const badge = r.querySelector(".badge");
        if (badge) {
          badge.textContent = `${pickedCounts[idx]}/${t.count} • ${rowInfo.estimated ? "~" : ""}${rowInfo.essence.toLocaleString()}E`;
        }
      });
      if (running) {
        autoBtn.className = "btn btn-stop";
        autoBtn.textContent = "Stop (Esc)";
        autoBtn.disabled = false;
        nextBtn.disabled = true;
      } else {
        const allDone = currentIndex >= targets.length;
        autoBtn.className = "btn btn-primary";
        autoBtn.textContent = allDone
          ? "Completed"
          : waitingForFirstCard || currentIndex > 0 || totalPicked > 0
            ? "Resume Auto-Select"
            : "Auto-Select All";
        autoBtn.disabled = allDone;
        nextBtn.disabled = allDone;
      }
    }

    function processSingleTarget(idx: number, onComplete: () => void, fromAutoLoop = false): void {
      if (aborted || idx >= targets.length) {
        onComplete();
        return;
      }
      const target = targets[idx];
      currentIndex = idx;
      syncUi();

      // Never run inside an individual card detail page/drawer: Sorare only exposes "Select to scrap" in the gallery.
      if (isCardDetailLocation(window.location.pathname, window.location.search)) {
        const closed = tryCloseOpenCardDetailDrawer();
        if (!closed) {
          running = false;
          statusEl.textContent =
            "You are viewing a single card. Return to the Set Common gallery so 'Select to scrap' controls are visible, then click Resume.";
          syncUi();
          return;
        }
      }

      // Never click any page-level or bottom-bar "Scrap" button: selection enters ONLY via a single card.
      stampVisibleCardSlugsFromLinks();
      void requestMainWorldScrapStamp();
      mergeLiveEssence(scanVisibleScrapEssence(true));

      const searchInput = findSetScrapSearchInput();
      if (searchInput) {
        setReactInputValue(searchInput, target.playerName);
        statusEl.textContent = `Searching "${target.playerName}" (${idx + 1}/${targets.length})...`;
      } else {
        statusEl.textContent = `Scanning "${target.playerName}" in Set gallery...`;
      }

      let attempts = 0;
      let clickFailures = 0;
      let pollInFlight = false;
      let missingControlCell: HTMLElement | null = null;

      const clickScrapControlOnCell = (
        cell: HTMLElement,
        wasFirstSelection: boolean,
        done: (picked: boolean, openedCardDetail: boolean) => void,
      ): void => {
        const inMulti = isScrapSelectionModeActive();
        revealCardScrapControls(cell);

        const verifySelectionAfterClick = (clickedBtn?: HTMLElement | null, clickedInMulti?: boolean) => {
          if (isCardDetailLocation(window.location.pathname, window.location.search)) {
            tryCloseOpenCardDetailDrawer();
            done(false, true);
            return;
          }
          // On the 1st card, confirm Sorare actually entered scrap selection mode or selected the card
          // so we never falsely report a pick when CSS :hover blocked synthetic selection.
          if (wasFirstSelection && !isScrapSelectionModeActive() && !isTileSelectedBySorareDom(cell)) {
            done(false, false);
            return;
          }
          // On Cards #2+, verify Sorare actually swapped/selected the footer control so we never report a false positive.
          if (
            !wasFirstSelection &&
            clickedInMulti &&
            clickedBtn &&
            isScrapFooterEssenceButtonText((clickedBtn.textContent ?? "").replace(/\s+/g, " ").trim())
          ) {
            if (!isTileSelectedBySorareDom(cell) && document.contains(clickedBtn)) {
              done(false, false);
              return;
            }
          }
          cell.setAttribute("data-jamassist-scrap-picked", "1");
          done(true, false);
        };

        const tryDirectOrMenu = () => {
          if (aborted) {
            done(false, false);
            return;
          }
          const activeMulti = inMulti || isScrapSelectionModeActive();
          const directControl = findPerCardScrapControl(cell, activeMulti);
          if (directControl && !isForbiddenScrapClickTarget(directControl, cell)) {
            highlightTile(cell);
            directControl.click();
            // Verify after a short tick that Sorare stayed in the gallery and activated selection.
            timers.push(
              window.setTimeout(
                () => verifySelectionAfterClick(directControl, activeMulti),
                wasFirstSelection ? 260 : 200,
              ),
            );
            return;
          }

          // Fallback: check if the card cell has a kebab/more-actions menu button containing "Select to scrap".
          const menuBtn = findCardActionMenuButton(cell);
          if (menuBtn && !isForbiddenScrapClickTarget(menuBtn, cell)) {
            openMenuTrigger(menuBtn);
            timers.push(
              window.setTimeout(() => {
                if (aborted) {
                  done(false, false);
                  return;
                }
                const menuItem = findOpenScrapMenuItem(inMulti || isScrapSelectionModeActive());
                if (menuItem && !isInsideScrapConfirmBar(menuItem) && !isScrapConfirmationButtonText(getScrapControlLabel(menuItem))) {
                  highlightTile(cell);
                  menuItem.click();
                  timers.push(
                    window.setTimeout(
                      () => verifySelectionAfterClick(menuItem, inMulti || isScrapSelectionModeActive()),
                      wasFirstSelection ? 260 : 200,
                    ),
                  );
                } else {
                  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
                  done(false, false);
                }
              }, 140),
            );
            return;
          }

          // Hard safety rule: NEVER fall back to clicking the <a href> card tile or bottom Scrap bar.
          done(false, false);
        };

        timers.push(window.setTimeout(tryDirectOrMenu, 110));
      };

      const hasVisibleUnstampedCells = (): boolean => {
        const imgs = document.querySelectorAll(
          'main img[src*="assets.sorare.com"], main video, main [style*="--mask-shape"]',
        );
        for (const node of Array.from(imgs)) {
          if (!isElementVisible(node)) continue;
          const c = findScrapCardCell(node);
          if (c && !c.getAttribute("data-jamassist-card-slug")) return true;
        }
        return false;
      };

      const pollSelect = async () => {
        if (aborted || pollInFlight) return;
        if (isCardDetailLocation(window.location.pathname, window.location.search)) {
          running = false;
          statusEl.textContent =
            "Paused: a card detail view opened. Close it back to the gallery, then click Resume.";
          syncUi();
          return;
        }
        pollInFlight = true;
        try {
          attempts += 1;
          stampVisibleCardSlugsFromLinks();
          if (attempts === 1 || (isScrapSelectionModeActive() && hasVisibleUnstampedCells())) {
            await requestMainWorldScrapStamp();
            if (aborted) return;
          }
          mergeLiveEssence(scanVisibleScrapEssence(true));
          const cells = findEligibleScrapTilesForTarget(target);
          const remaining = target.count - pickedCounts[idx];
          if (cells.length > 0 && remaining > 0) {
            const nextCell = cells[0];
            const wasFirstSelection = totalPicked === 0 && !isScrapSelectionModeActive();
            clickScrapControlOnCell(nextCell, wasFirstSelection, (picked, openedDetail) => {
              if (aborted) return;
              if (openedDetail) {
                running = false;
                statusEl.textContent =
                  `Stopped to avoid opening card details for ${target.playerName}. Hover & click "Select to scrap" on one card first, then Resume.`;
                syncUi();
                return;
              }
              if (picked) {
                missingControlCell = null;
                clickFailures = 0;
                pickedCounts[idx] += 1;
                totalPicked += 1;
                syncUi();
                if (pickedCounts[idx] >= target.count) {
                  statusEl.textContent = `Selected ${pickedCounts[idx]}/${target.count} ${target.playerName}.`;
                  currentIndex = idx + 1;
                  syncUi();
                  // After the 1st pick, wait slightly longer so Sorare activates big per-card buttons on all other cards.
                  timers.push(window.setTimeout(onComplete, wasFirstSelection ? 460 : 180));
                  return;
                }
                // Still need more copies of this same player: wait for Sorare's multi-select UI to settle before next pick.
                timers.push(window.setTimeout(pollSelect, wasFirstSelection ? 460 : 220));
                return;
              }

              // Card was found in gallery, but its hover/footer control didn't register a pick.
              missingControlCell = nextCell;
              clickFailures += 1;
              if (clickFailures < 3) {
                timers.push(window.setTimeout(pollSelect, 240));
              } else {
                highlightTile(nextCell);
                nextCell.scrollIntoView({ behavior: "smooth", block: "center" });
                if (!isScrapSelectionModeActive()) {
                  startFirstCardUnlockWatcher(nextCell, idx, target.playerName, fromAutoLoop);
                } else {
                  statusEl.textContent = `Skipped ${target.playerName} (${pickedCounts[idx]}/${target.count} selectable).`;
                  currentIndex = idx + 1;
                  syncUi();
                  onComplete();
                }
              }
            });
            return;
          }
          if (attempts < 10) {
            timers.push(window.setTimeout(pollSelect, 260));
          } else {
            if (missingControlCell && !isScrapSelectionModeActive()) {
              highlightTile(missingControlCell);
              startFirstCardUnlockWatcher(missingControlCell, idx, target.playerName, fromAutoLoop);
              return;
            }
            statusEl.textContent = `Selected ${pickedCounts[idx]}/${target.count} ${target.playerName} (moving on).`;
            currentIndex = idx + 1;
            syncUi();
            onComplete();
          }
        } finally {
          pollInFlight = false;
        }
      };

      timers.push(window.setTimeout(pollSelect, 340));
    }

    function runAllLoop(): void {
      if (!running || aborted) return;
      if (currentIndex >= targets.length) {
        running = false;
        clearSearchInputSafely();
        const liveSummary = resolveCurrentTotalEssence();
        statusEl.textContent = `Review Selected: ${totalPicked}/${totalCards} cards (${liveSummary.estimated ? "~" : ""}${liveSummary.essence.toLocaleString()}E). Review on Sorare and click the bottom-middle Scrap button yourself.`;
        syncUi();
        return;
      }
      processSingleTarget(
        currentIndex,
        () => {
          if (running && !aborted) {
            timers.push(window.setTimeout(runAllLoop, 260));
          }
        },
        true,
      );
    }

    autoBtn.addEventListener("click", () => {
      if (running) {
        running = false;
        aborted = true;
        stopFirstCardUnlockWatcher();
        clearTimers();
        clearSearchInputSafely();
        statusEl.textContent = `Stopped. Selected ${totalPicked}/${totalCards} cards. Review & click Scrap on Sorare.`;
        syncUi();
        return;
      }
      stopFirstCardUnlockWatcher();
      aborted = false;
      running = true;
      syncUi();
      runAllLoop();
    });

    nextBtn.addEventListener("click", () => {
      if (running || currentIndex >= targets.length) return;
      stopFirstCardUnlockWatcher();
      aborted = false;
      nextBtn.disabled = true;
      autoBtn.disabled = true;
      processSingleTarget(
        currentIndex,
        () => {
          if (currentIndex >= targets.length) {
            clearSearchInputSafely();
            const liveSummary = resolveCurrentTotalEssence();
            statusEl.textContent = `Review Selected: ${totalPicked}/${totalCards} cards (${liveSummary.estimated ? "~" : ""}${liveSummary.essence.toLocaleString()}E). Review on Sorare and click the bottom-middle Scrap button yourself.`;
          }
          syncUi();
        },
        false,
      );
    });

    const footer = document.createElement("div");
    footer.className = "footer";
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(nextBtn, autoBtn);
    footer.append(statusEl, hideLabel, actions);

    hud.append(hdr, safetyBanner, stepPromptEl, list, footer);
    shadow.append(style, hud);
    document.body.appendChild(host);
    promoteHostToTopLayer(host);
    syncUi();
  }

  // ---------------------------------------------------------------------------
  // Live NBA Craft Advisor Overlay HUD & Read-Only Per-Card Badges (v3.1.1-exp5)
  // Strictly read-only: zero automated clicks or mutations of Sorare controls.
  // ---------------------------------------------------------------------------

  const CRAFT_POS_SHORT: Record<string, string> = {
    basketball_guard: "G",
    basketball_forward: "F",
    basketball_center: "C",
  };

  const CRAFT_DIV_SHORT: Record<string, string> = {
    ATLANTIC: "ATL",
    CENTRAL: "CEN",
    SOUTHEAST: "SE",
    NORTHWEST: "NW",
    PACIFIC: "PAC",
    SOUTHWEST: "SW",
  };

  const CRAFT_TIER_SHORT: Record<string, string> = {
    GOAT: "5.0★",
    STAR_PLUS: "4.5★",
    STAR: "4.0★",
    IMPACT_PLUS: "3.5★",
    IMPACT: "3.0★",
    ROSTER_PLUS: "2.5★",
    ROSTER: "2.0★",
    DNP_PLUS: "1.5★",
    DNP: "1.0★",
  };

  const CRAFT_CLUE_SHORT: Record<string, string> = {
    DIVISION: "Div",
    POSITION: "Pos",
    FIFTY_FIFTY: "50/50",
    BEST_STAR_RANK: "Best ★",
    RESHUFFLE: "Shuffle",
  };

  function formatCraftMoney(cents: number | null, currency: "USD" | "EUR"): string {
    if (cents === null || !Number.isFinite(cents)) return "--";
    const sym = currency === "EUR" ? "€" : "$";
    const sign = cents < 0 ? "-" : "";
    const abs = Math.abs(cents) / 100;
    return `${sign}${sym}${abs >= 100 ? abs.toFixed(0) : abs.toFixed(2)}`;
  }

  function detectCraftRarityFromUrl(): Rarity {
    const m = window.location.pathname.match(/\/nba\/essence\/(limited|rare|super[_-]rare|unique)\b/i);
    if (!m?.[1]) return "limited";
    const norm = m[1].toLowerCase().replace(/-/g, "_");
    if (norm === "rare" || norm === "super_rare" || norm === "unique") return norm;
    return "limited";
  }

  function teardownLiveCraftOverlay(): void {
    if (craftBadgeRafId !== null) {
      cancelAnimationFrame(craftBadgeRafId);
      craftBadgeRafId = null;
    }
    if (craftMoveAnnounceTimer !== null) {
      clearTimeout(craftMoveAnnounceTimer);
      craftMoveAnnounceTimer = null;
    }
    if (craftCountdownTimer !== null) {
      clearInterval(craftCountdownTimer);
      craftCountdownTimer = null;
    }
    craftHudHostEl?.remove();
    craftHudHostEl = null;
    craftHudShadowRoot = null;
    craftBadgeHostEl?.remove();
    craftBadgeHostEl = null;
    craftBadgeShadowRoot = null;
  }

  function clampCraftOverlayPositionToViewport(): void {
    if (!craftHudShadowRoot || !craftOverlayPos) return;
    const panel = craftHudShadowRoot.querySelector<HTMLElement>(".craft-hud");
    if (!panel) return;
    const width = panel.offsetWidth || 332;
    const height = panel.offsetHeight || 220;
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const maxTop = Math.max(8, window.innerHeight - Math.min(height, window.innerHeight - 16) - 8);
    craftOverlayPos = {
      left: Math.max(8, Math.min(craftOverlayPos.left, maxLeft)),
      top: Math.max(8, Math.min(craftOverlayPos.top, maxTop)),
    };
    panel.style.left = `${craftOverlayPos.left}px`;
    panel.style.top = `${craftOverlayPos.top}px`;
    panel.style.right = "auto";
  }

  function pollLiveCraftAnalysis(forceRefreshPool: boolean): void {
    if (!isContextValid() || !isCraftRoute() || !isNbaSorareUrl(window.location.href)) return;
    const now = Date.now();
    if (craftOverlayPollInFlight && now - lastCraftPollAt > 6000) {
      craftOverlayPollInFlight = false;
    }
    if (!forceRefreshPool && (craftOverlayPollInFlight || now - lastCraftPollAt < 900)) return;
    craftOverlayPollInFlight = true;
    lastCraftPollAt = now;
    const rarity = detectCraftRarityFromUrl();
    try {
      chrome.runtime.sendMessage(
        {
          type: "GET_LIVE_CRAFT_ANALYSIS",
          rarity,
          loadPoolIfMissing: true,
          forceRefreshPool,
        },
        (resp: { ok?: boolean; data?: LiveCraftOverlayPayload } | undefined) => {
          craftOverlayPollInFlight = false;
          if (chrome.runtime.lastError || !resp?.ok || !resp.data) return;
          applyLiveCraftPayload(resp.data);
        },
      );
    } catch {
      craftOverlayPollInFlight = false;
    }
  }

  function applyLiveCraftPayload(payload: LiveCraftOverlayPayload): void {
    const sig = JSON.stringify({
      pid: payload.snapshot?.activePull?.id ?? null,
      cur: payload.currency,
      m: payload.analysis?.mode,
      r: payload.analysis?.rarity,
      d: payload.analysis?.drawType,
      c: payload.analysis?.activeClueLabels,
      b: payload.analysis?.bestSlotIndex,
      ps: payload.poolStatus,
      pc: payload.poolCount,
      pr: payload.pricedCount,
      ro: payload.analysis?.ruledOutTeams.length,
      cb: payload.snapshot?.clueBalances,
      ec: payload.snapshot?.extraClues,
      pe: payload.snapshot?.promoEvents ?? payload.snapshot?.promoEvent,
      ch: payload.snapshot?.chestsByRarity,
      es: payload.snapshot?.essenceBalance,
      pp: payload.analysis?.postPick
        ? `${payload.analysis.postPick.primaryAction ?? ""}:${payload.analysis.postPick.refundVerdict}:${payload.analysis.postPick.refundPct}:${payload.analysis.postPick.refundEssence}:${payload.analysis.postPick.reshuffleVerdict}:${payload.analysis.postPick.snowglobeUpgradeChancePct ?? ""}:${payload.analysis.postPick.snowglobeAlreadyUsed ? 1 : 0}:${payload.analysis.postPick.snowglobePoolCount ?? 0}:${payload.analysis.postPick.pickedPlayerName}:${payload.analysis.postPick.pickedFloorCents ?? ""}`
        : null,
      err: payload.error,
      slots: payload.analysis?.slots.map(
        (s) =>
          `${s.index}:${s.status}:${s.division}:${s.position}:${s.countryCode}:${s.gameplayTier}:${s.goatPct}:${s.starPlusPct}:${s.revealedCard?.playerSlug ?? ""}`,
      ),
    });
    craftOverlayPayload = payload;
    if (
      craftOverlayFocusedSlot !== null &&
      (!payload.analysis ||
        !payload.analysis.slots.some(
          (s) => s.index === craftOverlayFocusedSlot && s.status === "selectable",
        ))
    ) {
      craftOverlayFocusedSlot = null;
    }
    if (sig !== lastCraftPayloadSig || !craftHudHostEl || !craftHudHostEl.isConnected) {
      lastCraftPayloadSig = sig;
      if (craftOverlayDragging) {
        craftRenderDeferredDuringDrag = true;
      } else {
        renderLiveCraftOverlay();
      }
    }
    scheduleCraftCardBadgePositionUpdate();
  }

  function syncLiveCraftOverlayOnRoute(): void {
    const onNbaCraft = isCraftRoute() && isNbaSorareUrl(window.location.href);
    if (!onNbaCraft) {
      lastCraftOverlayRarity = null;
      teardownLiveCraftOverlay();
      return;
    }
    const routeRarity = detectCraftRarityFromUrl();
    if (lastCraftOverlayRarity !== null && lastCraftOverlayRarity !== routeRarity) {
      craftOverlayFocusedSlot = null;
      lastCraftPollAt = 0;
      lastCraftPayloadSig = "";
      craftOverlayPayload = null;
    }
    lastCraftOverlayRarity = routeRarity;
    if (!craftHudHostEl || !craftHudHostEl.isConnected || craftOverlayPayload === null) {
      renderLiveCraftOverlay();
    }
    pollLiveCraftAnalysis(false);
  }

  function scheduleCraftCardBadgePositionUpdate(): void {
    if (!isCraftRoute() || !isNbaSorareUrl(window.location.href)) return;
    if (craftBadgeRafId !== null) return;
    craftBadgeRafId = requestAnimationFrame(() => {
      craftBadgeRafId = null;
      renderCraftCardBadges();
    });
  }

  function renderCraftCardBadges(): void {
    const analysis = craftOverlayPayload?.analysis;
    if (
      !document.body ||
      !analysis ||
      analysis.mode !== "active_draw" ||
      analysis.slots.length === 0 ||
      (!analysis.slotsDifferentiated && !analysis.fiftyFiftyActive && analysis.activeClueLabels.length === 0)
    ) {
      craftBadgeHostEl?.remove();
      craftBadgeHostEl = null;
      craftBadgeShadowRoot = null;
      return;
    }

    const buttons = Array.from(
      document.querySelectorAll<HTMLElement>('button[data-revealing-card="true"]'),
    ).filter((btn) => {
      const r = btn.getBoundingClientRect();
      return r.width > 24 && r.height > 24;
    });
    if (buttons.length === 0) {
      craftBadgeHostEl?.remove();
      craftBadgeHostEl = null;
      craftBadgeShadowRoot = null;
      return;
    }

    const selectableSlots = analysis.slots.filter((s) => s.status === "selectable");
    let mappedSlots: LiveCraftSlotAnalysis[] | null = null;
    if (buttons.length === analysis.slots.length) {
      mappedSlots = analysis.slots;
      // Guard against visual card reordering after 50/50: if Sorare disables the 5 eliminated
      // buttons and their DOM disabled flags conflict with analysis.slots order, skip badges.
      if (analysis.fiftyFiftyActive) {
        const disabledFlags = buttons.map(
          (b) =>
            (b as HTMLButtonElement).disabled === true ||
            b.getAttribute("aria-disabled") === "true",
        );
        const disabledCount = disabledFlags.filter(Boolean).length;
        const eliminatedCount = analysis.slots.filter(
          (s) => s.status === "eliminated_5050",
        ).length;
        if (disabledCount === eliminatedCount && disabledCount > 0) {
          const orderMatches = analysis.slots.every(
            (s, i) => disabledFlags[i] === (s.status === "eliminated_5050"),
          );
          if (!orderMatches) mappedSlots = null;
        }
      }
    } else if (buttons.length === selectableSlots.length) {
      mappedSlots = selectableSlots;
    }
    if (!mappedSlots) {
      craftBadgeHostEl?.remove();
      craftBadgeHostEl = null;
      craftBadgeShadowRoot = null;
      return;
    }

    if (!craftBadgeHostEl || !craftBadgeShadowRoot) {
      const host = document.createElement("div");
      host.id = "jamassist-craft-card-badges";
      host.style.cssText =
        "position:fixed;inset:0;pointer-events:none;z-index:2147483645;";
      const shadow = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = `
        :host { all: initial; }
        .layer { position: fixed; inset: 0; pointer-events: none; }
        .pill {
          position: fixed;
          transform: translate(-50%, -100%);
          pointer-events: none;
          border-radius: 999px;
          padding: 2px 7px;
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, ui-sans-serif, system-ui, sans-serif;
          font-size: 9.5px;
          font-weight: 700;
          letter-spacing: 0.01em;
          white-space: nowrap;
          border: 1px solid rgba(255,255,255,0.2);
          background: rgba(14, 17, 24, 0.9);
          color: #e2e8f0;
          box-shadow: 0 4px 12px rgba(0,0,0,0.55);
        }
        .pill.best {
          border-color: rgba(251, 191, 36, 0.85);
          background: linear-gradient(180deg, rgba(245, 158, 11, 0.96), rgba(217, 119, 6, 0.96));
          color: #0b0d12;
        }
        .pill.cut {
          border-color: rgba(148, 163, 184, 0.25);
          background: rgba(15, 23, 42, 0.72);
          color: #94a3b8;
          font-weight: 600;
        }
      `;
      const layer = document.createElement("div");
      layer.className = "layer";
      shadow.append(style, layer);
      document.body.appendChild(host);
      craftBadgeHostEl = host;
      craftBadgeShadowRoot = shadow;
    }

    const layer = craftBadgeShadowRoot.querySelector<HTMLElement>(".layer");
    if (!layer) return;
    layer.replaceChildren();

    buttons.forEach((btn, idx) => {
      const slot = mappedSlots?.[idx];
      if (!slot) return;
      const rect = btn.getBoundingClientRect();
      if (
        rect.bottom < 0 ||
        rect.top > window.innerHeight ||
        rect.right < 0 ||
        rect.left > window.innerWidth
      ) {
        return;
      }

      const parts: string[] = [];
      if (slot.status === "revealed" || slot.status === "picked") {
        return;
      }
      if (slot.status === "eliminated_5050") {
        parts.push("50/50 Cut");
      } else {
        if (slot.isBestSlot && analysis.slotsDifferentiated) parts.push("BEST");
        if (slot.division) parts.push(CRAFT_DIV_SHORT[slot.division] ?? slot.division);
        if (slot.position) parts.push(CRAFT_POS_SHORT[slot.position] ?? "");
        if (slot.goatPct >= 5) {
          parts.push(`5★ ${slot.goatPct.toFixed(0)}%`);
        } else {
          parts.push(`4★+ ${slot.starPlusPct.toFixed(1)}%`);
        }
      }
      if (parts.length === 0) return;

      const pill = document.createElement("div");
      pill.className =
        slot.status === "eliminated_5050"
          ? "pill cut"
          : slot.isBestSlot && analysis.slotsDifferentiated
            ? "pill best"
            : "pill";
      pill.textContent = parts.filter(Boolean).join(" • ");
      pill.style.left = `${Math.round(rect.left + rect.width / 2)}px`;
      pill.style.top = `${Math.max(24, Math.round(rect.top - 4))}px`;
      layer.appendChild(pill);
    });
  }

  function renderLiveCraftOverlay(): void {
    if (!document.body || !isCraftRoute() || !isNbaSorareUrl(window.location.href)) return;

    if (craftHudHostEl && !craftHudHostEl.isConnected) {
      craftHudHostEl = null;
      craftHudShadowRoot = null;
    }

    if (!craftHudHostEl || !craftHudShadowRoot) {
      const host = document.createElement("div");
      host.id = "jamassist-craft-hud";
      host.setAttribute("popover", "manual");
      host.style.cssText =
        "margin:0;padding:0;border:0;background:transparent;overflow:visible;inset:auto;position:fixed;z-index:2147483647;";
      const shadow = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = `
        :host { all: initial; }
        *, *::before, *::after { box-sizing: border-box; }
        button { font-family: inherit; }
        .sr-only {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip: rect(0, 0, 0, 0);
          white-space: nowrap;
          border: 0;
        }
        .craft-hud {
          position: fixed;
          top: 68px;
          right: 14px;
          width: 296px;
          max-width: calc(100vw - 24px);
          max-height: calc(100vh - 88px);
          z-index: 2147483647;
          display: flex;
          flex-direction: column;
          border-radius: 14px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: linear-gradient(180deg, rgba(18, 22, 31, 0.94) 0%, rgba(10, 13, 20, 0.97) 100%);
          box-shadow:
            inset 0 1px 0 rgba(255, 255, 255, 0.14),
            0 18px 42px -12px rgba(0, 0, 0, 0.85);
          backdrop-filter: blur(18px) saturate(145%);
          -webkit-backdrop-filter: blur(18px) saturate(145%);
          color: #f1f5f9;
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, ui-sans-serif, system-ui, sans-serif;
          font-size: 10.5px;
          overflow: hidden;
        }
        .craft-hud.collapsed {
          width: auto;
          max-width: 256px;
          border-radius: 999px;
        }
        .hdr {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          padding: 7px 9px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
          background: rgba(255, 255, 255, 0.025);
        }
        .craft-hud.collapsed .hdr {
          border-bottom: none;
          padding: 7px 11px;
        }
        .hdr-left {
          display: flex;
          align-items: center;
          gap: 6px;
          min-width: 0;
        }
        .drag-handle {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 22px;
          height: 22px;
          border-radius: 6px;
          border: 1px solid rgba(255, 255, 255, 0.1);
          background: rgba(255, 255, 255, 0.04);
          color: #94a3b8;
          font-size: 11px;
          cursor: grab;
          touch-action: none;
          -webkit-user-select: none;
          user-select: none;
          flex-shrink: 0;
        }
        .drag-handle:hover, .drag-handle:focus-visible {
          color: #f8fafc;
          border-color: rgba(251, 191, 36, 0.55);
          outline: none;
        }
        .drag-handle.dragging { cursor: grabbing; color: #fbbf24; }
        .title-wrap { min-width: 0; }
        .title {
          font-size: 11.5px;
          font-weight: 700;
          color: #fbbf24;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .sub {
          font-size: 9.5px;
          color: #94a3b8;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .hdr-btns { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
        .icon-btn {
          border: 1px solid rgba(255, 255, 255, 0.1);
          background: rgba(255, 255, 255, 0.05);
          color: #cbd5e1;
          border-radius: 6px;
          font-size: 9.5px;
          font-weight: 600;
          padding: 3px 6px;
          cursor: pointer;
        }
        .icon-btn:hover { background: rgba(255, 255, 255, 0.12); color: #ffffff; }
        .body {
          overflow-y: auto;
          padding: 8px 9px;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .pill-row { display: flex; flex-wrap: wrap; gap: 4px; }
        .chip {
          display: inline-flex;
          align-items: center;
          gap: 3px;
          border-radius: 6px;
          padding: 2px 6px;
          font-size: 9.5px;
          font-weight: 600;
          border: 1px solid rgba(255, 255, 255, 0.1);
          background: rgba(15, 23, 42, 0.72);
          color: #cbd5e1;
        }
        .chip.amber { border-color: rgba(251, 191, 36, 0.45); background: rgba(245, 158, 11, 0.16); color: #fde68a; }
        .chip.emerald { border-color: rgba(52, 211, 153, 0.45); background: rgba(16, 185, 129, 0.16); color: #a7f3d0; }
        .chip.sky { border-color: rgba(56, 189, 248, 0.45); background: rgba(14, 165, 233, 0.15); color: #bae6fd; }
        .chip.rose { border-color: rgba(251, 113, 133, 0.4); background: rgba(244, 63, 94, 0.14); color: #fecdd3; }
        .kpi-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 5px;
        }
        .kpi {
          border-radius: 9px;
          border: 1px solid rgba(255, 255, 255, 0.08);
          background: rgba(15, 23, 42, 0.65);
          padding: 5px 7px;
        }
        .kpi-lbl { font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.04em; color: #94a3b8; }
        .kpi-val { font-size: 12.5px; font-weight: 700; color: #f8fafc; margin-top: 1px; font-variant-numeric: tabular-nums; }
        .kpi-val.gold { color: #fbbf24; }
        .kpi-val.green { color: #34d399; }
        .kpi-val.red { color: #fb7185; }
        .callout {
          border-radius: 10px;
          border: 1px solid rgba(251, 191, 36, 0.45);
          background: rgba(245, 158, 11, 0.12);
          padding: 7px 8px;
          display: flex;
          flex-direction: column;
          gap: 3px;
        }
        .callout.post {
          border-color: rgba(52, 211, 153, 0.45);
          background: rgba(16, 185, 129, 0.12);
        }
        .callout.globe {
          border-color: rgba(167, 139, 250, 0.55);
          background: linear-gradient(135deg, rgba(139, 92, 246, 0.2), rgba(245, 158, 11, 0.14));
        }
        .callout.refund {
          border-color: rgba(56, 189, 248, 0.5);
          background: rgba(14, 165, 233, 0.14);
        }
        .callout-title { font-size: 10.5px; font-weight: 700; color: #fde68a; }
        .callout.post .callout-title { color: #a7f3d0; }
        .callout.globe .callout-title { color: #ede9fe; }
        .callout.refund .callout-title { color: #bae6fd; }
        .callout-sub { font-size: 9.5px; color: #e2e8f0; line-height: 1.3; }
        .slot-bar {
          display: flex;
          flex-wrap: wrap;
          gap: 3px;
        }
        .slot-btn {
          border: 1px solid rgba(255, 255, 255, 0.1);
          background: rgba(15, 23, 42, 0.72);
          color: #cbd5e1;
          border-radius: 6px;
          padding: 2px 6px;
          font-size: 9.5px;
          font-weight: 600;
          cursor: pointer;
        }
        .slot-btn.active { border-color: #38bdf8; background: rgba(56, 189, 248, 0.22); color: #e0f2fe; }
        .slot-btn.best { border-color: rgba(251, 191, 36, 0.7); color: #fde68a; }
        .slot-btn.cut { opacity: 0.42; cursor: default; text-decoration: line-through; }
        .sec {
          border-radius: 10px;
          border: 1px solid rgba(255, 255, 255, 0.08);
          background: rgba(15, 23, 42, 0.56);
          padding: 7px 8px;
        }
        .sec-hdr {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 5px;
          font-size: 9.5px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: #94a3b8;
        }
        .row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          padding: 3.5px 0;
          border-top: 1px solid rgba(255, 255, 255, 0.05);
        }
        .row:first-of-type { border-top: none; padding-top: 0; }
        .row-left { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1; }
        .dot { width: 7px; height: 7px; border-radius: 999px; flex-shrink: 0; }
        .name-col { min-width: 0; flex: 1; }
        .name {
          font-size: 10.5px;
          font-weight: 600;
          color: #f8fafc;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .meta {
          font-size: 9px;
          color: #94a3b8;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .pct {
          font-size: 10.5px;
          font-weight: 700;
          color: #fbbf24;
          font-variant-numeric: tabular-nums;
          flex-shrink: 0;
        }
        .pct.green { color: #34d399; }
        details.sec summary {
          cursor: pointer;
          list-style: none;
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 9.5px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: #fda4af;
        }
        details.sec.clues summary { color: #7dd3fc; }
        details.sec[open] summary { margin-bottom: 6px; }
        .out-grid {
          display: flex;
          flex-wrap: wrap;
          gap: 3px;
        }
        .out-tag {
          border-radius: 5px;
          padding: 1.5px 5px;
          font-size: 9px;
          font-weight: 700;
          border: 1px solid rgba(244, 63, 94, 0.35);
          background: rgba(244, 63, 94, 0.12);
          color: #fecdd3;
        }
        .clue-item {
          padding: 4px 0;
          border-top: 1px solid rgba(255, 255, 255, 0.05);
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .clue-item:first-of-type { border-top: none; padding-top: 0; }
        .clue-top { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
        .clue-name { font-size: 10px; font-weight: 700; color: #e2e8f0; }
        .clue-desc { font-size: 9px; color: #94a3b8; line-height: 1.3; }
        .footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          padding: 7px 10px;
          border-top: 1px solid rgba(255, 255, 255, 0.08);
          background: rgba(0, 0, 0, 0.25);
          font-size: 9px;
          color: #94a3b8;
        }
        .footer-btns { display: flex; align-items: center; gap: 5px; }
      `;
      const container = document.createElement("div");
      container.className = "craft-hud";
      const liveRegion = document.createElement("div");
      liveRegion.className = "sr-only";
      liveRegion.setAttribute("aria-live", "polite");
      shadow.append(style, liveRegion, container);
      document.body.appendChild(host);
      craftHudHostEl = host;
      craftHudShadowRoot = shadow;
    }

    // Re-promote above any newly opened Sorare modal dialog (Top Layer) without losing state
    if (craftHudHostEl) {
      const hostWithPopover = craftHudHostEl as HTMLDivElement & {
        showPopover?: () => void;
        hidePopover?: () => void;
      };
      try {
        if (typeof hostWithPopover.showPopover === "function") {
          if (craftHudHostEl.matches(":popover-open")) {
            hostWithPopover.hidePopover?.();
          }
          hostWithPopover.showPopover();
        }
      } catch {
        // Fallback z-index positioning when top-layer Popover API is unavailable
      }
    }

    const panel = craftHudShadowRoot.querySelector<HTMLElement>(".craft-hud");
    const liveRegion = craftHudShadowRoot.querySelector<HTMLElement>(".sr-only");
    if (!panel) return;

    const announceMove = (msg: string) => {
      if (!liveRegion) return;
      liveRegion.textContent = msg;
      if (craftMoveAnnounceTimer !== null) clearTimeout(craftMoveAnnounceTimer);
      craftMoveAnnounceTimer = window.setTimeout(() => {
        if (liveRegion) liveRegion.textContent = "";
      }, 1200);
    };

    const movePanelTo = (left: number, top: number) => {
      const width = panel.offsetWidth || 332;
      const height = panel.offsetHeight || 220;
      const maxLeft = Math.max(8, window.innerWidth - width - 8);
      const maxTop = Math.max(8, window.innerHeight - Math.min(height, window.innerHeight - 16) - 8);
      craftOverlayPos = {
        left: Math.max(8, Math.min(left, maxLeft)),
        top: Math.max(8, Math.min(top, maxTop)),
      };
      panel.style.left = `${craftOverlayPos.left}px`;
      panel.style.top = `${craftOverlayPos.top}px`;
      panel.style.right = "auto";
    };

    const prevBodyScrollTop = panel.querySelector<HTMLElement>(".body")?.scrollTop ?? 0;

    panel.classList.toggle("collapsed", craftOverlayCollapsed);
    if (craftOverlayPos) {
      panel.style.left = `${craftOverlayPos.left}px`;
      panel.style.top = `${craftOverlayPos.top}px`;
      panel.style.right = "auto";
    } else if (craftOverlayDockedLeft) {
      panel.style.left = "16px";
      panel.style.top = "72px";
      panel.style.right = "auto";
    } else {
      panel.style.left = "auto";
      panel.style.top = "72px";
      panel.style.right = "16px";
    }

    panel.replaceChildren();

    const payload = craftOverlayPayload;
    const analysis = payload?.analysis ?? null;
    const snapshot = payload?.snapshot ?? null;
    const currency = payload?.currency ?? "USD";

    // Header
    const hdr = document.createElement("div");
    hdr.className = "hdr";

    const hdrLeft = document.createElement("div");
    hdrLeft.className = "hdr-left";

    const dragBtn = document.createElement("button");
    dragBtn.type = "button";
    dragBtn.className = "drag-handle";
    dragBtn.textContent = "⋮⋮";
    dragBtn.title = "Drag to move (or focus and use Arrow keys)";
    dragBtn.setAttribute(
      "aria-label",
      "Drag Live Craft Advisor overlay. Use arrow keys to move.",
    );

    let dragOffsetX = 0;
    let dragOffsetY = 0;
    let dragMoved = false;
    dragBtn.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      const rect = panel.getBoundingClientRect();
      dragOffsetX = ev.clientX - rect.left;
      dragOffsetY = ev.clientY - rect.top;
      dragMoved = false;
      craftOverlayDragging = true;
      dragBtn.setPointerCapture(ev.pointerId);
    });
    dragBtn.addEventListener("pointermove", (ev) => {
      if (!dragBtn.hasPointerCapture(ev.pointerId)) return;
      if (!dragMoved) {
        dragMoved = true;
        dragBtn.classList.add("dragging");
      }
      movePanelTo(ev.clientX - dragOffsetX, ev.clientY - dragOffsetY);
    });
    dragBtn.addEventListener("lostpointercapture", () => {
      dragBtn.classList.remove("dragging");
      craftOverlayDragging = false;
      if (dragMoved) announceMove("Live Craft Advisor moved.");
      if (craftRenderDeferredDuringDrag) {
        craftRenderDeferredDuringDrag = false;
        renderLiveCraftOverlay();
      }
    });
    dragBtn.addEventListener("keydown", (ev) => {
      const step = 15;
      const rect = panel.getBoundingClientRect();
      if (ev.key === "ArrowLeft") {
        ev.preventDefault();
        movePanelTo(rect.left - step, rect.top);
        announceMove("Live Craft Advisor moved left.");
      } else if (ev.key === "ArrowRight") {
        ev.preventDefault();
        movePanelTo(rect.left + step, rect.top);
        announceMove("Live Craft Advisor moved right.");
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        movePanelTo(rect.left, rect.top - step);
        announceMove("Live Craft Advisor moved up.");
      } else if (ev.key === "ArrowDown") {
        ev.preventDefault();
        movePanelTo(rect.left, rect.top + step);
        announceMove("Live Craft Advisor moved down.");
      }
    });

    const titleWrap = document.createElement("div");
    titleWrap.className = "title-wrap";
    const title = document.createElement("div");
    title.className = "title";
    const rarityLabel = (analysis?.rarity ?? detectCraftRarityFromUrl()).replace("_", " ").toUpperCase();
    title.textContent = craftOverlayCollapsed
      ? `Live Craft • ${analysis ? `4★+ ${analysis.boardStarPlusPct.toFixed(1)}%` : rarityLabel}`
      : `Live Craft Advisor • ${rarityLabel}`;

    const sub = document.createElement("div");
    sub.className = "sub";
    if (!payload || payload.poolStatus === "loading") {
      sub.textContent = "Loading live NBA crafting pool...";
    } else if (payload.poolStatus === "error") {
      sub.textContent = payload.error ?? "Pool load paused (rate limit)";
    } else if (analysis) {
      const modeText =
        analysis.mode === "post_pick"
          ? "Post-Pick Verdict"
          : analysis.mode === "active_draw"
            ? `${analysis.drawName} • ${analysis.selectableSlotCount} left`
            : `Pre-Craft • ${analysis.totalPoolCount} players`;
      sub.textContent = modeText;
    } else {
      sub.textContent = "Waiting for Sorare craft state...";
    }
    titleWrap.append(title);
    if (!craftOverlayCollapsed) titleWrap.append(sub);
    hdrLeft.append(dragBtn, titleWrap);

    const hdrBtns = document.createElement("div");
    hdrBtns.className = "hdr-btns";
    if (!craftOverlayCollapsed) {
      const dockBtn = document.createElement("button");
      dockBtn.type = "button";
      dockBtn.className = "icon-btn";
      dockBtn.textContent = craftOverlayDockedLeft ? "Right" : "Left";
      dockBtn.title = "Dock overlay to opposite side";
      dockBtn.addEventListener("click", () => {
        craftOverlayPos = null;
        craftOverlayDockedLeft = !craftOverlayDockedLeft;
        renderLiveCraftOverlay();
        announceMove(
          craftOverlayDockedLeft
            ? "Live Craft Advisor docked left."
            : "Live Craft Advisor docked right.",
        );
      });
      hdrBtns.appendChild(dockBtn);
    }

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "icon-btn";
    toggleBtn.textContent = craftOverlayCollapsed ? "Expand" : "Hide";
    toggleBtn.setAttribute("aria-expanded", String(!craftOverlayCollapsed));
    toggleBtn.addEventListener("click", () => {
      craftOverlayCollapsed = !craftOverlayCollapsed;
      renderLiveCraftOverlay();
    });
    hdrBtns.appendChild(toggleBtn);
    hdr.append(hdrLeft, hdrBtns);
    panel.appendChild(hdr);

    if (craftOverlayCollapsed) {
      if (craftCountdownTimer !== null) {
        clearInterval(craftCountdownTimer);
        craftCountdownTimer = null;
      }
      return;
    }

    const body = document.createElement("div");
    body.className = "body";

    const activeRarity: Rarity = analysis?.rarity ?? detectCraftRarityFromUrl();
    const nowMs = Date.now();
    const hudMeta = buildLiveCraftHudMetaView(snapshot, activeRarity, nowMs);
    const {
      displayEssenceBalance,
      activeChestThresholdCount,
      matchingEvents,
      otherHighlights,
      rarityExtraClues,
      hasLiveTimer,
      reshuffleEventLabel,
    } = hudMeta;

    if (hasLiveTimer && craftCountdownTimer === null) {
      craftCountdownTimer = window.setInterval(() => {
        if (!craftHudHostEl || craftOverlayCollapsed || craftOverlayDragging) return;
        renderLiveCraftOverlay();
      }, 30_000);
    } else if (!hasLiveTimer && craftCountdownTimer !== null) {
      clearInterval(craftCountdownTimer);
      craftCountdownTimer = null;
    }

    // Active Clues & Live Balances Strip
    const pillRow = document.createElement("div");
    pillRow.className = "pill-row";
    if (displayEssenceBalance !== null && displayEssenceBalance !== undefined) {
      const essChip = document.createElement("span");
      essChip.className = "chip emerald";
      essChip.textContent = `${displayEssenceBalance.toLocaleString()}E`;
      if (activeChestThresholdCount) {
        essChip.title = `${activeChestThresholdCount} craft draw config${activeChestThresholdCount === 1 ? "" : "s"} detected`;
      }
      pillRow.appendChild(essChip);
    }
    if (analysis && analysis.activeClueLabels.length > 0) {
      for (const lbl of analysis.activeClueLabels) {
        const c = document.createElement("span");
        c.className = "chip amber";
        c.textContent = lbl;
        pillRow.appendChild(c);
      }
    }
    const rarityClues = (snapshot?.clueBalances ?? []).filter(
      (b) => b.rarity === activeRarity,
    );
    for (const b of rarityClues) {
      const c = document.createElement("span");
      c.className = "chip sky";
      c.textContent = `${CRAFT_CLUE_SHORT[b.clueType] ?? b.clueType} ${b.amount}`;
      if (b.cap) c.title = `${b.amount}/${b.cap} (${b.currencyKey})`;
      pillRow.appendChild(c);
    }
    for (const ec of rarityExtraClues) {
      const c = document.createElement("span");
      c.className = "chip sky";
      c.textContent =
        ec.amount !== null
          ? `${ec.label} ${ec.amount}`
          : ec.essenceCost !== null
            ? `${ec.label} (${ec.essenceCost}E)`
            : ec.label;
      const tipParts = [
        ec.amount !== null ? `Balance: ${ec.amount}${ec.cap ? `/${ec.cap}` : ""}` : null,
        ec.clueCost !== null ? `Cost: ${ec.clueCost} clues` : null,
        ec.essenceCost !== null ? `${ec.essenceCost}E` : null,
      ].filter(Boolean);
      if (tipParts.length > 0) c.title = tipParts.join(" • ");
      pillRow.appendChild(c);
    }
    for (const ev of matchingEvents) {
      const promo = document.createElement("span");
      promo.className = "chip amber";
      promo.textContent = ev.label;
      if (ev.description) promo.title = ev.description;
      pillRow.appendChild(promo);
    }
    if (pillRow.childElementCount > 0) {
      body.appendChild(pillRow);
    }

    if (otherHighlights.length > 0) {
      const otherRow = document.createElement("div");
      otherRow.className = "pill-row";
      for (const h of otherHighlights) {
        const chip = document.createElement("span");
        chip.className = `chip${h.eventLabel || h.countdownLabel ? " amber" : ""}`;
        const parts = [
          h.label,
          h.balance !== null ? `${h.balance.toLocaleString()}E` : null,
          h.eventLabel,
          h.countdownLabel,
        ].filter(Boolean);
        chip.textContent = parts.join(" • ");
        otherRow.appendChild(chip);
      }
      body.appendChild(otherRow);
    }

    if (analysis) {
      // Post-pick verdict banner & Snowglobe Decision Matrix
      if (analysis.mode === "post_pick" && analysis.postPick) {
        const pp = analysis.postPick;
        const box = document.createElement("div");
        box.className =
          pp.primaryAction === "USE_SNOWGLOBE"
            ? "callout globe"
            : pp.primaryAction === "REFUND_ESSENCE"
              ? "callout refund"
              : "callout post";
        const ct = document.createElement("div");
        ct.className = "callout-title";
        const actionHeadline =
          pp.primaryActionLabel ??
          `Picked: ${pp.pickedPlayerName}${pp.pickedTeamName ? ` (${pp.pickedTeamName})` : ""}`;
        const pickedMetaParts = [
          pp.pickedStars ? `${pp.pickedStars}★` : null,
          pp.pickedL10 !== null ? `L10 ${pp.pickedL10}` : null,
          pp.pickedFloorCents !== null ? formatCraftMoney(pp.pickedFloorCents, currency) : null,
        ].filter(Boolean);
        ct.textContent = `${actionHeadline}${pickedMetaParts.length > 0 ? ` · ${pickedMetaParts.join(" · ")}` : ""}`;
        const cs = document.createElement("div");
        cs.className = "callout-sub";
        cs.textContent = pp.primaryActionReason ?? formatHudPostPickVerdictLine(pp, currency, reshuffleEventLabel);
        box.append(ct, cs);
        body.appendChild(box);

        if ((pp.snowglobePoolCount ?? 0) > 0) {
          const sgKpis = document.createElement("div");
          sgKpis.className = "kpi-grid";
          const addSgKpi = (lbl: string, val: string, cls = "") => {
            const k = document.createElement("div");
            k.className = "kpi";
            const l = document.createElement("div");
            l.className = "kpi-lbl";
            l.textContent = lbl;
            const v = document.createElement("div");
            v.className = `kpi-val${cls ? ` ${cls}` : ""}`;
            v.textContent = val;
            k.append(l, v);
            sgKpis.appendChild(k);
          };
          addSgKpi(
            pp.snowglobeAlreadyUsed ? "Used" : "Upgrade",
            pp.snowglobeAlreadyUsed
              ? "Shuffled"
              : `${(pp.snowglobeUpgradeChancePct ?? 0).toFixed(0)}%`,
            pp.snowglobeAlreadyUsed
              ? ""
              : (pp.snowglobeUpgradeChancePct ?? 0) >= 50
                ? "green"
                : "gold",
          );
          const avgTxt = [
            pp.snowglobeAvgStars !== null && pp.snowglobeAvgStars !== undefined
              ? `${pp.snowglobeAvgStars.toFixed(1)}★`
              : null,
            pp.snowglobeAvgL10 !== null && pp.snowglobeAvgL10 !== undefined
              ? `L${Math.round(pp.snowglobeAvgL10)}`
              : null,
          ]
            .filter(Boolean)
            .join(" ");
          addSgKpi("Globe Avg", avgTxt || "--");
          const bestHit = pp.snowglobeBestTarget;
          addSgKpi(
            "Best Hit",
            bestHit
              ? `${bestHit.playerName.split(" ").slice(-1)[0]} ${(bestHit.hitChancePct).toFixed(0)}%`
              : "--",
            "gold",
          );
          body.appendChild(sgKpis);
        }

        // Remaining snowglobe board targets (sorted best -> worst) + picked status
        const topTargets = pp.snowglobeTopTargets ?? [];
        if (topTargets.length > 0) {
          const revSec = document.createElement("div");
          revSec.className = "sec";
          const revHdr = document.createElement("div");
          revHdr.className = "sec-hdr";
          const rLeft = document.createElement("span");
          rLeft.textContent = pp.snowglobeAlreadyUsed
            ? "Missed Board Cards"
            : `Snowglobe Targets (${pp.snowglobePoolCount ?? topTargets.length})`;
          const rRight = document.createElement("span");
          rRight.textContent = `${(pp.snowglobePerCardChancePct ?? 0).toFixed(1)}% each`;
          revHdr.append(rLeft, rRight);
          revSec.appendChild(revHdr);

          for (const t of topTargets.slice(0, 5)) {
            const r = document.createElement("div");
            r.className = "row";
            const rl = document.createElement("div");
            rl.className = "row-left";
            const dot = document.createElement("span");
            dot.className = "dot";
            dot.style.backgroundColor = t.betterThanPicked ? "#34d399" : "#64748b";
            const nc = document.createElement("div");
            nc.className = "name-col";
            const nm = document.createElement("div");
            nm.className = "name";
            nm.textContent = `${t.starCost}★ ${t.playerName}`;
            const mt = document.createElement("div");
            mt.className = "meta";
            mt.textContent = [
              t.teamAbbr ?? "",
              t.l10 !== null ? `L10 ${t.l10}` : "",
              t.floorCents !== null ? formatCraftMoney(t.floorCents, currency) : "",
            ]
              .filter(Boolean)
              .join(" • ");
            nc.append(nm, mt);
            rl.append(dot, nc);
            const tag = document.createElement("span");
            tag.className = `pct${t.betterThanPicked ? " green" : ""}`;
            tag.textContent = `${t.hitChancePct.toFixed(1)}%`;
            r.append(rl, tag);
            revSec.appendChild(r);
          }
          body.appendChild(revSec);
        } else {
          const revealedSlots = analysis.slots
            .filter((s) => s.revealedCard !== null)
            .sort((a, b) => {
              if (a.status === "picked" && b.status !== "picked") return -1;
              if (b.status === "picked" && a.status !== "picked") return 1;
              return (b.revealedCard?.averageScore ?? -1) - (a.revealedCard?.averageScore ?? -1);
            });
          if (revealedSlots.length > 0) {
            const revSec = document.createElement("div");
            revSec.className = "sec";
            const revHdr = document.createElement("div");
            revHdr.className = "sec-hdr";
            const rLeft = document.createElement("span");
            rLeft.textContent = "Revealed Board";
            const rRight = document.createElement("span");
            rRight.textContent = `${revealedSlots.length} cards`;
            revHdr.append(rLeft, rRight);
            revSec.appendChild(revHdr);

            for (const s of revealedSlots.slice(0, 5)) {
              const rc = s.revealedCard;
              if (!rc) continue;
              const r = document.createElement("div");
              r.className = "row";
              const rl = document.createElement("div");
              rl.className = "row-left";
              const nc = document.createElement("div");
              nc.className = "name-col";
              const nm = document.createElement("div");
              nm.className = "name";
              const tierPrefix = s.gameplayTier ? `${CRAFT_TIER_SHORT[s.gameplayTier] ?? ""} ` : "";
              nm.textContent = `${tierPrefix}${rc.playerName}${s.status === "picked" ? " (Picked)" : ""}`;
              const mt = document.createElement("div");
              mt.className = "meta";
              mt.textContent = [
                rc.teamName ?? "",
                rc.averageScore !== null ? `L10 ${rc.averageScore}` : "",
              ]
                .filter(Boolean)
                .join(" • ");
              nc.append(nm, mt);
              rl.appendChild(nc);
              const tag = document.createElement("span");
              tag.className = `pct${s.status === "picked" ? " green" : ""}`;
              tag.textContent = s.status === "picked" ? "PICKED" : `#${s.index + 1}`;
              r.append(rl, tag);
              revSec.appendChild(r);
            }
            body.appendChild(revSec);
          }
        }
      }

      if (analysis.mode !== "post_pick") {
        // Focused slot vs Board view
        const focusedSlot =
          craftOverlayFocusedSlot !== null
            ? analysis.slots.find((s) => s.index === craftOverlayFocusedSlot && s.status === "selectable") ?? null
            : null;

        // Compact 1-line Recommended Action Callout (Best Card or Next Best Clue)
        const recClue = analysis.clueAdvice.find((c) => !c.used && c.verdict === "RECOMMENDED");
        if (
          analysis.mode === "active_draw" &&
          analysis.slotsDifferentiated &&
          analysis.bestSlotIndex !== null
        ) {
          const bestSlot = analysis.slots.find((s) => s.index === analysis.bestSlotIndex);
          if (bestSlot) {
            const box = document.createElement("div");
            box.className = "callout";
            const ct = document.createElement("div");
            ct.className = "callout-title";
            const tagParts = [
              `Pick Card #${bestSlot.index + 1}`,
              bestSlot.divisionLabel ?? bestSlot.division ?? "",
              bestSlot.position ? CRAFT_POS_SHORT[bestSlot.position] ?? "" : "",
            ].filter(Boolean);
            ct.textContent = tagParts.join(" • ");
            const cs = document.createElement("div");
            cs.className = "callout-sub";
            const topHit = bestSlot.topPlayers[0]
              ? `Top: ${bestSlot.topPlayers[0].playerName} (${bestSlot.topPlayers[0].probabilityPct.toFixed(1)}%)`
              : "";
            cs.textContent = `5★ ${bestSlot.goatPct.toFixed(1)}% • 4★+ ${bestSlot.starPlusPct.toFixed(1)}%${topHit ? ` • ${topHit}` : ""}`;
            box.append(ct, cs);
            body.appendChild(box);
          }
        } else if (recClue) {
          const box = document.createElement("div");
          box.className = "callout";
          const ct = document.createElement("div");
          ct.className = "callout-title";
          ct.textContent = `Suggested Clue: ${recClue.label}${recClue.canUseFreeClues ? ` (${recClue.clueBalance}/${recClue.clueCost} free)` : ""}`;
          const cs = document.createElement("div");
          cs.className = "callout-sub";
          cs.textContent = recClue.reason;
          box.append(ct, cs);
          body.appendChild(box);
        }

        // Card Slot Selector Chips (during active draw)
        if (analysis.mode === "active_draw" && analysis.slots.length > 0) {
          const slotBar = document.createElement("div");
          slotBar.className = "slot-bar";

          const allBtn = document.createElement("button");
          allBtn.type = "button";
          allBtn.className = `slot-btn${craftOverlayFocusedSlot === null ? " active" : ""}`;
          allBtn.textContent = "All";
          allBtn.addEventListener("click", () => {
            craftOverlayFocusedSlot = null;
            renderLiveCraftOverlay();
          });
          slotBar.appendChild(allBtn);

          for (const s of analysis.slots) {
            const btn = document.createElement("button");
            btn.type = "button";
            const isCut = s.status === "eliminated_5050";
            const isNonSelectable = s.status !== "selectable";
            const isActive = craftOverlayFocusedSlot === s.index;
            btn.className = `slot-btn${isActive ? " active" : ""}${s.isBestSlot && analysis.slotsDifferentiated ? " best" : ""}${isNonSelectable ? " cut" : ""}`;
            btn.disabled = isNonSelectable;
            const divPart = s.division ? ` ${CRAFT_DIV_SHORT[s.division] ?? ""}` : "";
            const posPart = s.position ? `/${CRAFT_POS_SHORT[s.position] ?? ""}` : "";
            btn.textContent = `#${s.index + 1}${divPart}${posPart}`;
            btn.title = isCut
              ? "Eliminated by 50/50 Keep Best 5"
              : isNonSelectable
                ? `Card #${s.index + 1}: ${s.revealedCard?.playerName ?? "Revealed"}`
                : `Card #${s.index + 1}: 5★ ${s.goatPct.toFixed(1)}%, 4★+ ${s.starPlusPct.toFixed(1)}%, ${s.ruledOutTeamCount}/30 teams ruled out`;
            btn.addEventListener("click", () => {
              craftOverlayFocusedSlot = s.index;
              renderLiveCraftOverlay();
            });
            slotBar.appendChild(btn);
          }
          body.appendChild(slotBar);
        }

        const activeGoatPct = focusedSlot ? focusedSlot.goatPct : analysis.boardGoatPct;
        const activeStarPlusPct = focusedSlot ? focusedSlot.starPlusPct : analysis.boardStarPlusPct;
        const activeTeams = focusedSlot ? focusedSlot.topTeams : analysis.topTeams;
        const activePlayers = focusedSlot ? focusedSlot.topPlayers : analysis.topBestPlayers;
        const activeRuledOut = focusedSlot ? focusedSlot.ruledOutTeams : analysis.ruledOutTeams;

        // KPI Strip
        const kpis = document.createElement("div");
        kpis.className = "kpi-grid";
        const addKpi = (lbl: string, val: string, valCls = "") => {
          const k = document.createElement("div");
          k.className = "kpi";
          const l = document.createElement("div");
          l.className = "kpi-lbl";
          l.textContent = lbl;
          const v = document.createElement("div");
          v.className = `kpi-val${valCls ? ` ${valCls}` : ""}`;
          v.textContent = val;
          k.append(l, v);
          kpis.appendChild(k);
        };
        addKpi("5★ GOAT", `${activeGoatPct.toFixed(1)}%`, "gold");
        addKpi("4★+ Star", `${activeStarPlusPct.toFixed(1)}%`, "green");
        addKpi("Ruled Out", `${activeRuledOut.length}/30`, activeRuledOut.length > 0 ? "red" : "");
        body.appendChild(kpis);

        // Best Team Odds Section
        const teamSec = document.createElement("div");
        teamSec.className = "sec";
        const teamHdr = document.createElement("div");
        teamHdr.className = "sec-hdr";
        const tLeft = document.createElement("span");
        tLeft.textContent = focusedSlot
          ? `Card #${focusedSlot.index + 1} Best Team Odds`
          : "Best Team Odds";
        const tRight = document.createElement("span");
        tRight.textContent = `${activeTeams.length} possible`;
        teamHdr.append(tLeft, tRight);
        teamSec.appendChild(teamHdr);

        if (activeTeams.length === 0) {
          const empty = document.createElement("div");
          empty.className = "meta";
          empty.textContent =
            payload?.poolStatus === "loading"
              ? "Loading live crafting pool..."
              : "No matching teams in pool.";
          teamSec.appendChild(empty);
        } else {
          for (const t of activeTeams.slice(0, 3)) {
            const r = document.createElement("div");
            r.className = "row";
            const rl = document.createElement("div");
            rl.className = "row-left";
            const dot = document.createElement("span");
            dot.className = "dot";
            dot.style.backgroundColor = t.color;
            const nc = document.createElement("div");
            nc.className = "name-col";
            const nm = document.createElement("div");
            nm.className = "name";
            nm.textContent = `${t.abbr} • ${t.teamName}`;
            const mt = document.createElement("div");
            mt.className = "meta";
            mt.textContent = `${t.eligiblePlayerCount} elig${t.topPlayers.length > 0 ? ` • ${t.topPlayers.join(", ")}` : ""}`;
            nc.append(nm, mt);
            rl.append(dot, nc);
            const pct = document.createElement("span");
            pct.className = "pct";
            pct.textContent = `${t.probabilityPct.toFixed(1)}%`;
            r.append(rl, pct);
            teamSec.appendChild(r);
          }
        }
        body.appendChild(teamSec);

        // Top Best Players Section
        const playerSec = document.createElement("div");
        playerSec.className = "sec";
        const playerHdr = document.createElement("div");
        playerHdr.className = "sec-hdr";
        const pLeft = document.createElement("span");
        pLeft.textContent = focusedSlot
          ? `Card #${focusedSlot.index + 1} Top Best Players`
          : "Top Best Players";
        const pRight = document.createElement("span");
        pRight.textContent = "Tier • Odds";
        playerHdr.append(pLeft, pRight);
        playerSec.appendChild(playerHdr);

        if (activePlayers.length === 0) {
          const empty = document.createElement("div");
          empty.className = "meta";
          empty.textContent =
            payload?.poolStatus === "loading"
              ? "Loading top players..."
              : "No matching players.";
          playerSec.appendChild(empty);
        } else {
          for (const p of activePlayers.slice(0, 3)) {
            const r = document.createElement("div");
            r.className = "row";
            const rl = document.createElement("div");
            rl.className = "row-left";
            const nc = document.createElement("div");
            nc.className = "name-col";
            const nm = document.createElement("div");
            nm.className = "name";
            nm.textContent = `${CRAFT_TIER_SHORT[p.gameplayTier] ?? `${p.starCost}★`} ${p.playerName}`;
            const mt = document.createElement("div");
            mt.className = "meta";
            const floorPart = p.floorCents !== null ? ` • ${formatCraftMoney(p.floorCents, currency)}` : "";
            const l10Part = p.averageL10 !== null ? `L10 ${p.averageL10}` : "";
            const slotHint =
              !focusedSlot && analysis.slotsDifferentiated && p.bestSlotIndex !== null
                ? ` • Best #${p.bestSlotIndex + 1}`
                : "";
            mt.textContent = [p.teamAbbr ?? "", l10Part].filter(Boolean).join(" • ") + floorPart + slotHint;
            nc.append(nm, mt);
            rl.appendChild(nc);
            const pct = document.createElement("span");
            pct.className = "pct green";
            pct.textContent = `${p.probabilityPct.toFixed(2)}%`;
            r.append(rl, pct);
            playerSec.appendChild(r);
          }
        }
        body.appendChild(playerSec);

        // Teams Ruled Out (0% - Won't Be For Sure)
        const outDetails = document.createElement("details");
        outDetails.className = "sec";
        const defaultOutOpen = activeRuledOut.length > 0 && activeRuledOut.length < 30;
        outDetails.open = craftRuledOutOpenPref !== null ? craftRuledOutOpenPref : defaultOutOpen;
        outDetails.addEventListener("toggle", () => {
          craftRuledOutOpenPref = outDetails.open;
        });
        const outSummary = document.createElement("summary");
        const osLeft = document.createElement("span");
        osLeft.textContent = `Won't Be For Sure (0%): ${activeRuledOut.length} / 30 Teams`;
        const osRight = document.createElement("span");
        osRight.textContent = activeRuledOut.length > 0 ? "Toggle" : "None yet";
        outSummary.append(osLeft, osRight);
        outDetails.appendChild(outSummary);

        if (activeRuledOut.length === 0) {
          const none = document.createElement("div");
          none.className = "meta";
          none.textContent = "All 30 NBA teams still possible. Use Division / Best Rank / 50/50 to rule teams out.";
          outDetails.appendChild(none);
        } else {
          const grid = document.createElement("div");
          grid.className = "out-grid";
          for (const rt of activeRuledOut) {
            const tag = document.createElement("span");
            tag.className = "out-tag";
            tag.textContent = rt.abbr;
            tag.title = `${rt.teamName} (${rt.reason})`;
            grid.appendChild(tag);
          }
          outDetails.appendChild(grid);
        }
        body.appendChild(outDetails);
      }

      // Next Clue Advisor (collapsible)
      if (analysis.clueAdvice.length > 0) {
        const clueDetails = document.createElement("details");
        clueDetails.className = "sec clues";
        clueDetails.open = craftCluesOpenPref;
        clueDetails.addEventListener("toggle", () => {
          craftCluesOpenPref = clueDetails.open;
        });
        const cSum = document.createElement("summary");
        const bestRec = analysis.clueAdvice.find((c) => !c.used && c.verdict === "RECOMMENDED");
        const csLeft = document.createElement("span");
        csLeft.textContent = bestRec
          ? `Next Clue: ${bestRec.label}`
          : "Clue Strategy & Balances";
        const csRight = document.createElement("span");
        csRight.textContent = "Details";
        cSum.append(csLeft, csRight);
        clueDetails.appendChild(cSum);

        for (const ca of analysis.clueAdvice) {
          const item = document.createElement("div");
          item.className = "clue-item";
          const top = document.createElement("div");
          top.className = "clue-top";
          const nm = document.createElement("span");
          nm.className = "clue-name";
          nm.textContent = ca.label;
          const badge = document.createElement("span");
          badge.className = `chip ${
            ca.used
              ? ""
              : ca.verdict === "RECOMMENDED"
                ? "emerald"
                : ca.verdict === "CAUTION"
                  ? "rose"
                  : "sky"
          }`;
          badge.textContent = ca.used
            ? "Active"
            : ca.canUseFreeClues
              ? `${ca.clueBalance}/${ca.clueCost} free`
              : `${ca.essenceCost}E`;
          top.append(nm, badge);
          const desc = document.createElement("div");
          desc.className = "clue-desc";
          desc.textContent = ca.reason;
          item.append(top, desc);
          clueDetails.appendChild(item);
        }
        for (const ec of rarityExtraClues) {
          const item = document.createElement("div");
          item.className = "clue-item";
          const top = document.createElement("div");
          top.className = "clue-top";
          const nm = document.createElement("span");
          nm.className = "clue-name";
          nm.textContent = `${ec.label} (New)`;
          const badge = document.createElement("span");
          const canFree =
            ec.amount !== null && ec.clueCost !== null && ec.amount >= ec.clueCost;
          badge.className = `chip ${canFree ? "emerald" : "sky"}`;
          badge.textContent =
            ec.amount !== null && ec.clueCost !== null
              ? `${ec.amount}/${ec.clueCost} clues`
              : ec.amount !== null
                ? `${ec.amount}${ec.cap ? `/${ec.cap}` : ""} clues`
                : ec.essenceCost !== null
                  ? `${ec.essenceCost}E`
                  : "Detected";
          top.append(nm, badge);
          const desc = document.createElement("div");
          desc.className = "clue-desc";
          const descParts = [
            ec.clueCost !== null ? `${ec.clueCost} clues` : null,
            ec.essenceCost !== null ? `${ec.essenceCost}E` : null,
            ec.currencyKey ? `(${ec.currencyKey})` : null,
          ].filter(Boolean);
          desc.textContent =
            descParts.length > 0
              ? `Auto-detected Sorare crafting clue: ${descParts.join(" or ")}.`
              : "Auto-detected Sorare crafting clue.";
          item.append(top, desc);
          clueDetails.appendChild(item);
        }
        body.appendChild(clueDetails);
      }
    }

    panel.appendChild(body);
    if (prevBodyScrollTop > 0) {
      body.scrollTop = prevBodyScrollTop;
    }

    // Footer
    const footer = document.createElement("div");
    footer.className = "footer";
    const note = document.createElement("span");
    note.textContent = "Read-only advisor • zero auto-clicks";
    const fBtns = document.createElement("div");
    fBtns.className = "footer-btns";

    const syncBtn = document.createElement("button");
    syncBtn.type = "button";
    syncBtn.className = "icon-btn";
    syncBtn.textContent = "Sync";
    syncBtn.addEventListener("click", () => {
      lastCraftPollAt = 0;
      pollLiveCraftAnalysis(payload?.poolStatus === "error");
    });

    const openPanelBtn = document.createElement("button");
    openPanelBtn.type = "button";
    openPanelBtn.className = "icon-btn";
    openPanelBtn.textContent = "Full Advisor";
    openPanelBtn.addEventListener("click", () => {
      try {
        chrome.runtime.sendMessage({ type: "OPEN_SIDE_PANEL", targetTab: "craft" });
      } catch {
        // Ignore
      }
    });

    fBtns.append(syncBtn, openPanelBtn);
    footer.append(note, fBtns);
    panel.appendChild(footer);
    if (craftOverlayPos) {
      clampCraftOverlayPositionToViewport();
    }
  }

  // Initial attach when landing directly on a Sorare NBA Craft URL
  if (isCraftRoute() && isNbaSorareUrl(window.location.href)) {
    syncLiveCraftOverlayOnRoute();
    window.setTimeout(() => {
      if (isCraftRoute() && isNbaSorareUrl(window.location.href)) {
        lastCraftPollAt = 0;
        pollLiveCraftAnalysis(false);
      }
    }, 800);
  }

  try {
    chrome.runtime.onMessage.addListener((msg: {
      type?: string;
      payload?: LiveCraftOverlayPayload;
      playerNames?: string[];
      formatLabel?: string;
      projectedTotal?: number;
      slots?: unknown[];
      autoHighlightFirst?: boolean;
      targets?: ScrapTargetPlayer[];
      totalCards?: number;
      totalEssence?: number;
      hasEstimates?: boolean;
    }) => {
      if (
        msg.type === "SHOW_LINEUP_CHECKLIST" &&
        Array.isArray(msg.playerNames)
      ) {
        const safeNames = msg.playerNames.filter(
          (n): n is string => typeof n === "string" && n.trim().length > 0,
        );
        const safeSlots: LineupHighlightSlot[] = Array.isArray(msg.slots)
          ? msg.slots.filter((item): item is LineupHighlightSlot => {
            if (!item || typeof item !== "object") return false;
            const rec = item as Record<string, unknown>;
            return (
              typeof rec.playerName === "string" &&
              typeof rec.slotLabel === "string" &&
              typeof rec.cardSlug === "string"
            );
          })
          : [];
        const safeTotal =
          typeof msg.projectedTotal === "number" &&
            Number.isFinite(msg.projectedTotal)
            ? msg.projectedTotal
            : 0;
        showLineupChecklist(
          safeNames,
          typeof msg.formatLabel === "string" ? msg.formatLabel : "Lineup",
          safeTotal,
          safeSlots,
          Boolean(msg.autoHighlightFirst),
        );
      } else if (msg.type === "SHOW_SCRAP_HELPER" && Array.isArray(msg.targets)) {
        const safeTargets = msg.targets.filter(
          (t): t is ScrapTargetPlayer =>
            Boolean(t) &&
            typeof t.playerName === "string" &&
            typeof t.count === "number" &&
            t.count >= 1,
        );
        if (safeTargets.length > 0) {
          showScrapHelperHud(
            safeTargets,
            typeof msg.totalCards === "number"
              ? msg.totalCards
              : safeTargets.reduce((s, t) => s + t.count, 0),
            typeof msg.totalEssence === "number" ? msg.totalEssence : 0,
            Boolean(msg.hasEstimates),
          );
        }
      } else if (msg.type === "LIVE_CRAFT_ANALYSIS_UPDATED" && msg.payload) {
        if (isCraftRoute() && isNbaSorareUrl(window.location.href)) {
          const pageRarity = detectCraftRarityFromUrl();
          const payloadRarity =
            msg.payload.snapshot?.activePull?.rarity ??
            msg.payload.analysis?.rarity ??
            msg.payload.snapshot?.rarity;
          if (!payloadRarity || payloadRarity === pageRarity) {
            applyLiveCraftPayload(msg.payload);
          }
        }
      }
    });
  } catch {
    // Ignore if context invalid
  }
})();
