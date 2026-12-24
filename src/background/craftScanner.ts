import type {
  CardQualityTier,
  CraftChestRarity,
  CraftDrawOdds,
  LiveCraftCard,
  LiveCraftClueBalance,
  LiveCraftClueType,
  LiveCraftDrawType,
  LiveCraftEssenceChest,
  LiveCraftExtraClue,
  LiveCraftLogEntry,
  LiveCraftPromoEvent,
  LiveCraftPull,
  LiveCraftRevealCost,
  LiveCraftRevealedCard,
  LiveCraftSnapshot,
  NbaDivision,
  NbaGameplayTier,
  NbaPosition,
  Rarity,
} from "../shared/types";

const LIVE_CRAFT_STORAGE_KEY = "jamassist_live_craft_v1";

/**
 * Runs inside an open sorare.com tab (MAIN world) and extracts live Pro Crafting state
 * (`CardPull`, `activePulledCards`, `inGameCurrencyBalances`, Snowglobe promo event,
 * and Essence balance) directly from Apollo's in-memory cache with zero network calls
 * and strictly read-only inspection (zero DOM clicks or mutations).
 * Must remain 100% self-contained because chrome.scripting.executeScript serializes it.
 */
export function readLiveCraftStateFromPage(): LiveCraftSnapshot | { error: string } {
  type Entity = Record<string, unknown>;
  const client = (
    window as unknown as {
      __APOLLO_CLIENT__?: { cache: { extract: () => Record<string, Entity> } };
    }
  ).__APOLLO_CLIENT__;
  if (!client) return { error: "Sorare page data not ready yet." };

  const ex = client.cache.extract();
  const now = Date.now();

  const deref = (r: unknown): Entity | null => {
    if (!r || typeof r !== "object") return null;
    const ref = (r as { __ref?: unknown }).__ref;
    if (typeof ref === "string") return ex[ref] ?? null;
    return r as Entity;
  };
  const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
  const num = (v: unknown): number | null => {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && /^-?\d+(?:\.\d+)?$/.test(v.trim())) {
      const parsed = Number(v.trim());
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  };
  const normRarity = (raw: string): Rarity | null => {
    const clean = raw.trim().toLowerCase().replace(/-/g, "_");
    if (clean === "super_rare" || clean.includes("super_rare") || /\bsuper\s+rare\b/.test(clean)) {
      return "super_rare";
    }
    if (clean === "unique" || /(?:^|[\s:_-])unique(?:$|[\s:_-])/.test(clean)) return "unique";
    if (clean === "rare" || /(?:^|[\s:_-])rare(?:$|[\s:_-])/.test(clean)) return "rare";
    if (clean === "limited" || /(?:^|[\s:_-])limited(?:$|[\s:_-])/.test(clean)) return "limited";
    return null;
  };
  const normChestRarity = (raw: string): CraftChestRarity | null => {
    const pro = normRarity(raw);
    if (pro) return pro;
    const clean = raw.trim().toLowerCase().replace(/-/g, "_");
    if (
      clean === "common" ||
      clean === "custom_series" ||
      /(?:^|[\s:_-])(?:common|custom_series)(?:$|[\s:_-])/.test(clean)
    ) {
      return "common";
    }
    return null;
  };
  const ACRONYM_WORDS = new Set(["NBA", "WNTR", "USA", "L10", "MVP", "GOAT", "XP", "DNP"]);
  const formatIdentifierLabel = (raw: string): string => {
    const stripped = raw
      .trim()
      .replace(/^[A-Za-z0-9_]+:/, "")
      .replace(/[^A-Za-z0-9]+/g, " ")
      .trim();
    if (!stripped) return "";
    return stripped
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => {
        const up = w.toUpperCase();
        if (ACRONYM_WORDS.has(up)) return up;
        return up.charAt(0) + up.slice(1).toLowerCase();
      })
      .join(" ");
  };
  const normalizeExtraClueKey = (raw: string): string => {
    const clean = raw
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^(?:SUPER_RARE|LIMITED|RARE|UNIQUE)_/, "")
      .replace(/(?:_CRAFT_CLUE|_CLUE)$/, "")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "");
    return clean;
  };
  const extractRaritiesFromText = (raw: string): CraftChestRarity[] => {
    const out: CraftChestRarity[] = [];
    if (!raw) return out;
    let clean = raw
      .toLowerCase()
      .replace(/\blimited[\s_-]+(?:time|edition|offer|run)\b/g, " ")
      .replace(/[/-]+/g, "_")
      .replace(/[,;|()]+/g, " ");
    if (clean.includes("super_rare") || /\bsuper\s+rare\b/.test(clean)) {
      out.push("super_rare");
      clean = clean.replace(/super_rare|super\s+rare/g, " ");
    }
    if (/(?:^|[\s:_-])unique(?:$|[\s:_-])/.test(clean)) out.push("unique");
    if (/(?:^|[\s:_-])rare(?:$|[\s:_-])/.test(clean)) out.push("rare");
    if (/(?:^|[\s:_-])limited(?:$|[\s:_-])/.test(clean)) out.push("limited");
    if (/(?:^|[\s:_-])(?:common|custom_series)(?:$|[\s:_-])/.test(clean)) out.push("common");
    return out;
  };
  const ELIGIBILITY_SKIP_KEYS = new Set([
    "__typename",
    "description",
    "sport",
    "id",
    "url",
    "imageUrl",
    "pictureUrl",
    "startDate",
    "endDate",
    "startsAt",
    "endsAt",
    "expiresAt",
  ]);
  const extractRaritiesFromEligibility = (val: unknown, depth = 0): CraftChestRarity[] => {
    if (!val || depth > 5) return [];
    const found = new Set<CraftChestRarity>();
    const addList = (list: CraftChestRarity[]) => {
      for (const r of list) found.add(r);
    };
    if (typeof val === "string") {
      addList(extractRaritiesFromText(val));
      return Array.from(found);
    }
    if (Array.isArray(val)) {
      for (const item of val) {
        addList(extractRaritiesFromEligibility(item, depth + 1));
      }
      return Array.from(found);
    }
    if (typeof val === "object") {
      const obj = deref(val) ?? (val as Entity);
      for (const [ik, iv] of Object.entries(obj)) {
        if (ELIGIBILITY_SKIP_KEYS.has(ik) || iv === undefined || iv === null) continue;
        addList(extractRaritiesFromEligibility(iv, depth + 1));
      }
    }
    return Array.from(found);
  };
  const normQuality = (raw: string): CardQualityTier | null => {
    const clean = raw.trim().toUpperCase();
    if (
      clean === "TIER_0" ||
      clean === "TIER_1" ||
      clean === "TIER_2" ||
      clean === "TIER_3" ||
      clean === "TIER_4" ||
      clean === "TIER_5"
    ) {
      return clean;
    }
    return null;
  };
  const normGameplayTier = (raw: string): NbaGameplayTier | null => {
    const clean = raw
      .trim()
      .toUpperCase()
      .replace(/\+/g, "_PLUS")
      .replace(/[\s-]+/g, "_")
      .replace(/_+/g, "_");
    if (clean === "GOAT" || clean === "ICON") return "GOAT";
    if (clean === "STAR_PLUS") return "STAR_PLUS";
    if (clean === "STAR") return "STAR";
    if (clean === "IMPACT_PLUS" || clean === "KEY_PLUS") return "IMPACT_PLUS";
    if (clean === "IMPACT" || clean === "KEY") return "IMPACT";
    if (clean === "ROSTER_PLUS") return "ROSTER_PLUS";
    if (clean === "ROSTER") return "ROSTER";
    if (clean === "DNP_PLUS" || clean === "RESERVE_PLUS") return "DNP_PLUS";
    if (clean === "DNP" || clean === "RESERVE") return "DNP";
    return null;
  };
  const normDivision = (raw: string): NbaDivision | null => {
    const clean = raw.trim().toUpperCase().replace(/\s+DIVISION$/i, "").replace(/[\s_-]+/g, "");
    if (clean === "ATLANTIC") return "ATLANTIC";
    if (clean === "CENTRAL") return "CENTRAL";
    if (clean === "SOUTHEAST") return "SOUTHEAST";
    if (clean === "NORTHWEST") return "NORTHWEST";
    if (clean === "PACIFIC") return "PACIFIC";
    if (clean === "SOUTHWEST") return "SOUTHWEST";
    return null;
  };
  const normPosition = (raw: string): NbaPosition | null => {
    const clean = raw.trim().toLowerCase();
    if (clean === "basketball_guard" || clean === "guard" || clean === "g" || clean === "pg" || clean === "sg") {
      return "basketball_guard";
    }
    if (clean === "basketball_forward" || clean === "forward" || clean === "f" || clean === "sf" || clean === "pf") {
      return "basketball_forward";
    }
    if (clean === "basketball_center" || clean === "center" || clean === "c") {
      return "basketball_center";
    }
    return null;
  };
  const normClueType = (raw: string): LiveCraftClueType | null => {
    const token = normalizeExtraClueKey(raw);
    if (!token) return null;
    if (token === "DIVISION") return "DIVISION";
    if (token === "POSITION") return "POSITION";
    if (
      token === "FIFTY_FIFTY" ||
      token === "50_50" ||
      token === "KEEP_BEST_5" ||
      token === "KEEP_BEST"
    ) {
      return "FIFTY_FIFTY";
    }
    if (
      token === "BEST_STAR_RANK" ||
      token === "BEST_STAR" ||
      token === "STAR_RANK" ||
      token === "HIGHEST_RANK"
    ) {
      return "BEST_STAR_RANK";
    }
    if (
      token === "RESHUFFLE" ||
      token === "SHUFFLE" ||
      token === "SNOWGLOBE" ||
      token === "SNOWGLOBE_RESHUFFLE" ||
      token === "SPECIAL_EVENT" ||
      token === "WNTR_SHUFFLE"
    ) {
      return "RESHUFFLE";
    }
    return null;
  };
  const classifyDrawType = (name: string, desc: string): LiveCraftDrawType => {
    const combined = `${name} ${desc}`.toLowerCase();
    if (/special[\s_-]?star|guaranteed[\s_-]?star|aim[\s_-]?for[\s_-]?(?:the[\s_-]?)?star/.test(combined)) {
      return "special_star";
    }
    if (/full[\s_-]?key|impact[\s_-]?or[\s_-]?better|all[\s_-]?key/.test(combined)) {
      return "full_key";
    }
    if (/full[\s_-]?roster|no[\s_-]?dnp|roster[\s_-]?or[\s_-]?better/.test(combined)) {
      return "full_roster";
    }
    if (/\bstar\b/.test(combined) && !/\bstandard\b/.test(combined)) {
      return "special_star";
    }
    return "standard";
  };

  const pageUrl = typeof location !== "undefined" ? String(location.href || "") : "";
  const path = typeof location !== "undefined" ? String(location.pathname || "") : "";
  const pathRarityMatch = path.match(/\/nba\/essence\/(limited|rare|super[_-]rare|unique)\b/i);
  const hasExplicitUrlRarity = Boolean(pathRarityMatch?.[1]);
  const urlRarity: Rarity = (pathRarityMatch?.[1] ? normRarity(pathRarityMatch[1]) : null) ?? "limited";

  const meEntry = Object.entries(ex).find(([k]) => k.startsWith("CurrentUser"));
  const me = meEntry?.[1] ?? null;
  const userSlug = str(me?.slug).toLowerCase() || null;

  // 1. Locate active NBA CardPull on CurrentUser (or fallback to cache entities if key absent)
  const isExpiredPull = (entity: Entity): boolean => {
    const exp = str(entity.expiresAt);
    if (!exp) return false;
    const expMs = Date.parse(exp);
    return Number.isFinite(expMs) && expMs <= now;
  };
  let rawPull: Entity | null = null;
  let sawExplicitNullPull = false;
  if (me) {
    const pullKeys = Object.keys(me).filter((k) => /^cardPull(?:\(|$)/i.test(k));
    const nbaKeys = pullKeys.filter((k) => k.toUpperCase().includes("NBA"));
    const candidates = nbaKeys.length > 0 ? nbaKeys : pullKeys;
    let fallbackPull: Entity | null = null;
    for (const k of candidates) {
      const val = me[k];
      if (val === null) {
        sawExplicitNullPull = true;
        continue;
      }
      const resolved = deref(val);
      if (!resolved) continue;
      const sport = str(resolved.sport).toUpperCase();
      if (sport && sport !== "NBA") continue;
      if (isExpiredPull(resolved)) continue;
      const resolvedRarity = normRarity(str(resolved.rarity));
      if (resolvedRarity === urlRarity) {
        rawPull = resolved;
        break;
      }
      if (!hasExplicitUrlRarity || !resolvedRarity) {
        if (!fallbackPull) fallbackPull = resolved;
      }
    }
    if (!rawPull && fallbackPull) {
      rawPull = fallbackPull;
    }
  }
  if (!rawPull && !sawExplicitNullPull) {
    for (const [k, entity] of Object.entries(ex)) {
      if (!entity || typeof entity !== "object") continue;
      if (str(entity.__typename) !== "CardPull" && !/^CardPull:/i.test(k)) continue;
      const sport = str(entity.sport).toUpperCase();
      if (sport && sport !== "NBA") continue;
      if (isExpiredPull(entity)) continue;
      const entityRarity = normRarity(str(entity.rarity));
      if (hasExplicitUrlRarity && entityRarity && entityRarity !== urlRarity) continue;
      rawPull = entity;
      if (entityRarity === urlRarity) break;
    }
  }

  const extraClueMap = new Map<string, LiveCraftExtraClue>();
  const upsertExtraClue = (entry: {
    key: string;
    label: string;
    currencyKey?: string | null;
    rarity: Rarity;
    amount?: number | null;
    cap?: number | null;
    clueCost?: number | null;
    essenceCost?: number | null;
    overwriteAmount?: boolean;
  }): void => {
    if (!entry.key) return;
    const mapKey = `${entry.rarity}:${entry.key}`;
    let existing = extraClueMap.get(mapKey);
    if (!existing && entry.currencyKey) {
      const targetCur = entry.currencyKey.toUpperCase();
      for (const candidate of extraClueMap.values()) {
        if (
          candidate.rarity === entry.rarity &&
          candidate.currencyKey &&
          candidate.currencyKey.toUpperCase() === targetCur
        ) {
          existing = candidate;
          break;
        }
      }
    }
    if (!existing) {
      extraClueMap.set(mapKey, {
        key: entry.key,
        label: entry.label || formatIdentifierLabel(entry.key) || entry.key,
        currencyKey: entry.currencyKey ?? null,
        rarity: entry.rarity,
        amount: entry.amount ?? null,
        cap: entry.cap ?? null,
        clueCost: entry.clueCost ?? null,
        essenceCost: entry.essenceCost ?? null,
      });
      return;
    }
    if (entry.currencyKey && !existing.currencyKey) existing.currencyKey = entry.currencyKey;
    if (entry.amount !== undefined && entry.amount !== null) {
      if (entry.overwriteAmount || existing.amount === null) {
        existing.amount = entry.amount;
      }
    }
    if (entry.cap !== undefined && entry.cap !== null) {
      if (entry.overwriteAmount || existing.cap === null) {
        existing.cap = entry.cap;
      }
    }
    if (entry.clueCost !== undefined && entry.clueCost !== null) {
      existing.clueCost = entry.clueCost;
    }
    if (entry.essenceCost !== undefined && entry.essenceCost !== null) {
      existing.essenceCost = entry.essenceCost;
    }
  };

  let activePull: LiveCraftPull | null = null;
  if (rawPull) {
    const pullId = str(rawPull.id) || "active-pull";
    const pullRarity = normRarity(str(rawPull.rarity)) ?? urlRarity;
    const pullConfig = deref(rawPull.pullConfig) ?? (rawPull.pullConfig as Entity | null);
    const drawName = str(pullConfig?.name) || "Standard Draw";
    const drawDescription = str(pullConfig?.description) || null;
    const drawType = classifyDrawType(drawName, drawDescription ?? "");

    const revealCosts: Partial<Record<LiveCraftClueType, LiveCraftRevealCost>> = {};
    const extractCostPair = (rec: Entity): LiveCraftRevealCost => {
      const nested =
        deref(rec.cost) ??
        deref(rec.price) ??
        (rec.cost && typeof rec.cost === "object" ? (rec.cost as Entity) : null) ??
        (rec.price && typeof rec.price === "object" ? (rec.price as Entity) : null);
      const essenceCost =
        num(rec.amountInShards) ??
        num(rec.shardsCost) ??
        num(rec.shardsAmount) ??
        num(rec.essenceCost) ??
        num(rec.essenceAmount) ??
        num(rec.shards) ??
        num(rec.cardShardsAmount) ??
        num(rec.amount) ??
        (nested
          ? num(nested.amountInShards) ??
            num(nested.shardsCost) ??
            num(nested.shardsAmount) ??
            num(nested.essenceCost) ??
            num(nested.shards) ??
            num(nested.amount)
          : null);
      const clueCost =
        num(rec.amountInCurrency) ??
        num(rec.cluesCost) ??
        num(rec.clueCost) ??
        num(rec.clueAmount) ??
        num(rec.inGameCurrencyCost) ??
        num(rec.inGameCurrencyAmount) ??
        num(rec.currencyAmount) ??
        (nested
          ? num(nested.amountInCurrency) ??
            num(nested.cluesCost) ??
            num(nested.clueCost) ??
            num(nested.clues) ??
            num(nested.inGameCurrencyAmount)
          : null);
      return {
        essenceCost: essenceCost !== null ? Math.round(essenceCost) : null,
        clueCost: clueCost !== null ? Math.round(clueCost) : null,
      };
    };
    const rawCosts = pullConfig?.revealCosts;
    if (Array.isArray(rawCosts)) {
      for (const item of rawCosts) {
        const rec = deref(item) ?? (item && typeof item === "object" ? (item as Entity) : null);
        if (!rec) continue;
        const clueKey =
          str(rec.propertyName) ||
          str(rec.revealType) ||
          str(rec.clueType) ||
          str(rec.type) ||
          str(rec.name) ||
          str(rec.currency);
        const currencyKey = str(rec.currency) || null;
        const clueType =
          normClueType(clueKey) ?? (currencyKey ? normClueType(currencyKey) : null);
        const costPair = extractCostPair(rec);
        if (clueType) {
          revealCosts[clueType] = costPair;
        } else if (clueKey || currencyKey) {
          const normKey = normalizeExtraClueKey(clueKey || currencyKey || "");
          if (normKey) {
            const costRarity = (currencyKey ? normRarity(currencyKey) : null) ?? pullRarity;
            upsertExtraClue({
              key: normKey,
              label: formatIdentifierLabel(normKey),
              currencyKey,
              rarity: costRarity,
              clueCost: costPair.clueCost,
              essenceCost: costPair.essenceCost,
            });
          }
        }
      }
    } else if (rawCosts && typeof rawCosts === "object") {
      for (const [k, v] of Object.entries(rawCosts as Entity)) {
        if (k === "__typename") continue;
        const clueType = normClueType(k);
        const rec = deref(v) ?? (v && typeof v === "object" ? (v as Entity) : null);
        const directNum = num(v);
        const costPair: LiveCraftRevealCost | null =
          directNum !== null
            ? { essenceCost: Math.round(directNum), clueCost: null }
            : rec
              ? extractCostPair(rec)
              : null;
        if (!costPair) continue;
        if (clueType) {
          revealCosts[clueType] = costPair;
        } else {
          const normKey = normalizeExtraClueKey(k);
          if (normKey) {
            const currencyKey = rec ? str(rec.currency) || null : null;
            const costRarity = (currencyKey ? normRarity(currencyKey) : null) ?? pullRarity;
            upsertExtraClue({
              key: normKey,
              label: formatIdentifierLabel(normKey),
              currencyKey,
              rarity: costRarity,
              clueCost: costPair.clueCost,
              essenceCost: costPair.essenceCost,
            });
          }
        }
      }
    }

    const cardArrayCandidates = [
      rawPull.activePulledCards,
      rawPull.reshuffledPulledCards,
      rawPull.pulledCards,
      rawPull.cards,
    ].filter((arr): arr is unknown[] => Array.isArray(arr) && arr.length > 0);
    const scoreCardArray = (arr: unknown[]): number => {
      let score = arr.length;
      for (const item of arr) {
        const rec = deref(item) ?? (item && typeof item === "object" ? (item as Entity) : null);
        if (!rec) continue;
        if (rec.revealedCard || rec.card || rec.mintedCard || rec.nbaCard) score += 20;
        if (rec.picked === true || rec.selected === true || rec.isPicked === true || rec.claimed === true) {
          score += 50;
        }
      }
      return score;
    };
    const rawCards: unknown[] =
      cardArrayCandidates.length > 0
        ? [...cardArrayCandidates].sort((a, b) => scoreCardArray(b) - scoreCardArray(a))[0]
        : [];
    const topPickedRef =
      deref(rawPull.pickedCard) ??
      deref(rawPull.selectedCard) ??
      deref(rawPull.claimedCard) ??
      (rawPull.pickedCard && typeof rawPull.pickedCard === "object" ? (rawPull.pickedCard as Entity) : null);
    const topPickedId = str(topPickedRef?.id);
    const topPickedSlug = str(topPickedRef?.slug);

    const cards: LiveCraftCard[] = [];
    rawCards.forEach((entry, idx) => {
      const c = deref(entry) ?? (entry && typeof entry === "object" ? (entry as Entity) : null);
      if (!c) return;
      const divObj = deref(c.division) ?? (c.division && typeof c.division === "object" ? (c.division as Entity) : null);
      const rawDivName = str(divObj?.name) || str(c.division);
      const division = rawDivName ? normDivision(rawDivName) : null;
      const position = str(c.position) ? normPosition(str(c.position)) : null;
      const countryObj = deref(c.country) ?? (c.country && typeof c.country === "object" ? (c.country as Entity) : null);
      const countryCode =
        str(countryObj?.code).toUpperCase() ||
        (str(countryObj?.slug).length === 2 ? str(countryObj?.slug).toUpperCase() : "") ||
        null;
      const countryName = str(countryObj?.name) || null;
      const quality = str(c.quality) ? normQuality(str(c.quality)) : null;
      const gameplayTier = str(c.gameplayTier) ? normGameplayTier(str(c.gameplayTier)) : null;

      let revealedCard: LiveCraftRevealedCard | null = null;
      const revRaw =
        deref(c.revealedCard) ??
        deref(c.card) ??
        deref(c.mintedCard) ??
        deref(c.nbaCard) ??
        deref(c.selectedCard) ??
        (c.revealedCard && typeof c.revealedCard === "object" ? (c.revealedCard as Entity) : null) ??
        (c.card && typeof c.card === "object" ? (c.card as Entity) : null) ??
        (c.mintedCard && typeof c.mintedCard === "object" ? (c.mintedCard as Entity) : null);
      if (revRaw) {
        const teamObj =
          deref(revRaw.anyTeam) ??
          deref(revRaw.team) ??
          (revRaw.anyTeam && typeof revRaw.anyTeam === "object" ? (revRaw.anyTeam as Entity) : null);
        const playerObj =
          deref(revRaw.anyPlayer) ??
          deref(revRaw.player) ??
          (revRaw.anyPlayer && typeof revRaw.anyPlayer === "object" ? (revRaw.anyPlayer as Entity) : null);
        let avgScore = num(playerObj?.averageScore);
        if (avgScore === null && playerObj) {
          for (const [pk, pv] of Object.entries(playerObj)) {
            if (pk.startsWith("averageScore")) {
              const parsed = num(pv);
              if (parsed !== null) {
                avgScore = Math.round(parsed * 10) / 10;
                break;
              }
            }
          }
        }
        const rawPosArr = Array.isArray(revRaw.anyPositions)
          ? revRaw.anyPositions
          : Array.isArray(playerObj?.anyPositions)
            ? (playerObj.anyPositions as unknown[])
            : [];
        const positions: NbaPosition[] = [];
        for (const p of rawPosArr) {
          const np = normPosition(str(p));
          if (np && !positions.includes(np)) positions.push(np);
        }
        const playerSlug = str(playerObj?.slug);
        const playerName = str(playerObj?.displayName) || str(playerObj?.name) || playerSlug;
        if (playerSlug || str(revRaw.slug)) {
          revealedCard = {
            slug: str(revRaw.slug),
            playerSlug,
            playerName,
            teamSlug: str(teamObj?.slug).toLowerCase() || null,
            teamName: str(teamObj?.name) || null,
            positions,
            seasonYear: num(revRaw.seasonYear),
            serialNumber: num(revRaw.serialNumber),
            supply: num(revRaw.supply),
            averageScore: avgScore,
          };
        }
      }

      const cardStatus = str(c.status).toUpperCase();
      const isPickedCard =
        c.picked === true ||
        c.selected === true ||
        c.isPicked === true ||
        c.chosen === true ||
        c.claimed === true ||
        cardStatus === "PICKED" ||
        cardStatus === "SELECTED" ||
        cardStatus === "CHOSEN" ||
        (Boolean(topPickedId) && str(c.id) === topPickedId) ||
        (Boolean(topPickedSlug) &&
          Boolean(revealedCard) &&
          (revealedCard!.slug === topPickedSlug || revealedCard!.playerSlug === topPickedSlug));

      cards.push({
        index: idx,
        id: str(c.id) || `card-${idx}`,
        picked: isPickedCard,
        fiftyFiftySelected:
          typeof c.fiftyFiftySelected === "boolean" ? c.fiftyFiftySelected : null,
        division,
        divisionLabel: rawDivName || null,
        position,
        countryCode,
        countryName,
        quality,
        gameplayTier,
        revealedCard,
      });
    });

    const bestQuality = str(rawPull.bestQuality) ? normQuality(str(rawPull.bestQuality)) : null;
    const bestGameplayTier = str(rawPull.bestGameplayTier)
      ? normGameplayTier(str(rawPull.bestGameplayTier))
      : null;
    const isReshuffledPull =
      rawPull.reshuffled === true ||
      rawPull.snowglobeUsed === true ||
      rawPull.hasReshuffled === true ||
      rawPull.shuffled === true ||
      (typeof rawPull.reshuffleCount === "number" && rawPull.reshuffleCount > 0);
    const explicitCanReshuffle =
      typeof rawPull.canReshuffle === "boolean"
        ? rawPull.canReshuffle
        : typeof rawPull.reshuffleAvailable === "boolean"
          ? rawPull.reshuffleAvailable
          : typeof rawPull.snowglobeAvailable === "boolean"
            ? rawPull.snowglobeAvailable
            : null;

    activePull = {
      id: pullId,
      rarity: pullRarity,
      drawType,
      drawName,
      drawDescription,
      expiresAt: str(rawPull.expiresAt) || null,
      refundAmountInShards: num(rawPull.refundAmountInShards),
      bestQuality,
      bestGameplayTier,
      reshuffled: isReshuffledPull,
      canReshuffle: isReshuffledPull ? false : explicitCanReshuffle,
      revealCosts,
      cards,
    };
  }

  // 1b. DOM fallback for Post-Pick / Snowglobe revealed screen when Apollo lacks picked/revealedCard fields
  if (typeof document !== "undefined") {
    const rootEl = document.querySelector("main") ?? document.body;
    const bodyText = (rootEl?.textContent || "").replace(/[\u00a0\s]+/g, " ");
    const refundMatch = bodyText.match(/Return\s*&\s*Get\s*(\d[\d,]{0,5})/i);
    const hasClaimBtn = Array.from(document.querySelectorAll("button, a")).some((el) =>
      /^\s*Claim\b/i.test((el.textContent || "").trim()),
    );
    const domPostPickVisible = Boolean(refundMatch && hasClaimBtn);
    const domReshuffled =
      /Fresh from the snowglobe|Cards have been shuffled/i.test(bodyText);
    const domRefundShards = refundMatch?.[1]
      ? Number(refundMatch[1].replace(/,/g, ""))
      : null;
    const globeBtn = Array.from(document.querySelectorAll<HTMLElement>("button")).find((btn) => {
      const lbl = `${btn.textContent || ""} ${btn.getAttribute("aria-label") || ""} ${btn.getAttribute("title") || ""}`.toLowerCase();
      if (!/snowglobe|reshuffle|\bshuffle\b/.test(lbl)) return false;
      if ((btn as HTMLButtonElement).disabled || btn.getAttribute("aria-disabled") === "true") {
        return false;
      }
      return true;
    });
    const domSnowglobeAvailable = Boolean(globeBtn) && !domReshuffled;

    if (domPostPickVisible) {
      const existingHasRev = Boolean(
        activePull && activePull.cards.some((c) => c.revealedCard !== null),
      );
      if (!existingHasRev) {
        const candidates = Array.from(
          (rootEl ?? document).querySelectorAll<HTMLElement>(
            'button, [role="button"], a[href*="/cards/"], div[class*="card" i]',
          ),
        );
        const seenNames = new Set<string>();
        const parsedCards: LiveCraftCard[] = [];
        for (const el of candidates) {
          if (parsedCards.length >= 10) break;
          const txt = (el.innerText || el.textContent || "").replace(/\u00a0/g, " ").trim();
          if (!txt || txt.length > 260) continue;
          if (/Return\s*&\s*Get|My Essence|Rules\s*&\s*Eligibility/i.test(txt)) continue;
          const serialMatch = txt.match(/(\d{1,5})\s*\/\s*(\d{1,5})/);
          if (!serialMatch) continue;
          const lines = txt
            .split(/\r?\n+/)
            .map((l) => l.trim())
            .filter(
              (l) =>
                l.length >= 3 &&
                !/^\d+$/.test(l) &&
                !/^(ROOKIE|NEW|PICKED|G|F|C|L10)$/i.test(l) &&
                !/^\d+\s*\/\s*\d+$/.test(l) &&
                !/^\d{4}$/.test(l),
            );
          const nameLine = lines.find((l) => /[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(l));
          if (!nameLine) continue;
          const normKey = nameLine.toLowerCase();
          if (seenNames.has(normKey)) continue;
          seenNames.add(normKey);

          const cleanName = nameLine
            .split(/\s+/)
            .map((w) =>
              /^(JR\.?|SR\.?|II|III|IV)$/i.test(w)
                ? w.toUpperCase()
                : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(),
            )
            .join(" ");
          const l10Match = txt.match(/\bL10\s*[:\s]*(\d{1,3})\b/i);
          const avgScore = l10Match?.[1] ? Number(l10Match[1]) : null;
          const styleAttr = (el.getAttribute("style") || "").toLowerCase();
          const clsAttr = (el.className && typeof el.className === "string" ? el.className : "").toLowerCase();
          const isDimmed =
            styleAttr.includes("grayscale") ||
            clsAttr.includes("grayscale") ||
            styleAttr.includes("opacity: 0.") ||
            clsAttr.includes("opacity-");
          const isGold =
            !isDimmed &&
            (clsAttr.includes("gold") ||
              clsAttr.includes("amber") ||
              clsAttr.includes("selected") ||
              clsAttr.includes("picked") ||
              el.getAttribute("data-picked") === "true");

          const slugGuess = cleanName
            .toLowerCase()
            .replace(/[^a-z0-9\s-]/g, "")
            .trim()
            .replace(/\s+/g, "-");

          parsedCards.push({
            index: parsedCards.length,
            id: `dom-card-${parsedCards.length}`,
            picked: isGold,
            fiftyFiftySelected: null,
            division: null,
            divisionLabel: null,
            position: null,
            countryCode: null,
            countryName: null,
            quality: null,
            gameplayTier: null,
            revealedCard: {
              slug: slugGuess,
              playerSlug: slugGuess,
              playerName: cleanName,
              teamSlug: null,
              teamName: null,
              positions: [],
              seasonYear: null,
              serialNumber: Number(serialMatch[1]),
              supply: Number(serialMatch[2]),
              averageScore: avgScore,
            },
          });
        }
        if (parsedCards.length >= 2) {
          if (!parsedCards.some((pc) => pc.picked)) {
            parsedCards[0].picked = true;
          }
          if (activePull) {
            activePull = {
              ...activePull,
              cards: parsedCards,
              reshuffled: activePull.reshuffled || domReshuffled,
              canReshuffle: activePull.reshuffled || domReshuffled ? false : domSnowglobeAvailable,
              refundAmountInShards: activePull.refundAmountInShards ?? domRefundShards,
            };
          } else {
            activePull = {
              id: "dom-post-pick",
              rarity: urlRarity,
              drawType: "standard",
              drawName: "Standard",
              drawDescription: null,
              expiresAt: null,
              refundAmountInShards: domRefundShards,
              bestQuality: null,
              bestGameplayTier: null,
              reshuffled: domReshuffled,
              canReshuffle: domReshuffled ? false : domSnowglobeAvailable,
              revealCosts: {},
              cards: parsedCards,
            };
          }
        }
      } else if (activePull) {
        if (activePull.refundAmountInShards === null && domRefundShards !== null) {
          activePull.refundAmountInShards = domRefundShards;
        }
        if (domReshuffled && !activePull.reshuffled) {
          activePull.reshuffled = true;
          activePull.canReshuffle = false;
        } else if (activePull.canReshuffle == null && domSnowglobeAvailable) {
          activePull.canReshuffle = true;
        }
      }
    }
  }

  // 2. Extract live Clue Balances from CurrentUser.inGameCurrencyBalances({"sport":"NBA"})
  //    (and preserve any newly released / unknown *CRAFT_CLUE* currencies in extraClueMap)
  const clueMap = new Map<string, LiveCraftClueBalance>();
  const recordClueBalance = (raw: Entity | null, overwrite: boolean): void => {
    if (!raw) return;
    const sport = str(raw.sport).toUpperCase();
    if (sport && sport !== "NBA") return;
    const key = str(raw.currency) || str(raw.type) || str(raw.name) || str(raw.slug);
    if (!key || !/CRAFT_CLUE|CLUE/i.test(key)) return;
    const keyLower = `${key} ${str(raw.rarity)}`.toLowerCase();
    if (/(?:^|[\s:_-])(?:common|custom_series)(?:$|[\s:_-])/.test(keyLower)) return;
    const balRarity = normRarity(key) ?? normRarity(str(raw.rarity)) ?? urlRarity;
    const amount = num(raw.amount) ?? num(raw.balance) ?? num(raw.quantity) ?? num(raw.value);
    if (amount === null || amount < 0) return;
    const cap = num(raw.cap) ?? num(raw.maxAmount) ?? num(raw.limit) ?? null;
    const clueType = normClueType(key);
    if (!clueType) {
      const normKey = normalizeExtraClueKey(key);
      if (normKey) {
        upsertExtraClue({
          key: normKey,
          label: formatIdentifierLabel(normKey),
          currencyKey: key,
          rarity: balRarity,
          amount: Math.round(amount),
          cap: cap !== null ? Math.round(cap) : null,
          overwriteAmount: overwrite,
        });
      }
      return;
    }
    const mapKey = `${balRarity}:${clueType}`;
    if (!overwrite && clueMap.has(mapKey)) return;
    clueMap.set(mapKey, {
      clueType,
      currencyKey: key,
      rarity: balRarity,
      amount: Math.round(amount),
      cap: cap !== null ? Math.round(cap) : null,
    });
  };

  if (me) {
    const balanceKeys = Object.keys(me).filter((k) => /^inGameCurrencyBalances/i.test(k));
    const nbaBalKeys = balanceKeys.filter((k) => k.toUpperCase().includes("NBA"));
    const targetBalKeys =
      nbaBalKeys.length > 0
        ? nbaBalKeys
        : balanceKeys.filter((k) => !/FOOTBALL|BASEBALL|MLB/i.test(k));
    for (const k of targetBalKeys) {
      const val = me[k];
      if (Array.isArray(val)) {
        for (const item of val) {
          recordClueBalance(
            deref(item) ?? (item && typeof item === "object" ? (item as Entity) : null),
            true,
          );
        }
      }
    }
  }
  for (const [k, entity] of Object.entries(ex)) {
    if (!entity || typeof entity !== "object") continue;
    if (/football|baseball|mlb/i.test(k)) continue;
    const tn = str(entity.__typename).toLowerCase();
    if (tn.includes("currencybalance") || k.toLowerCase().includes("craft_clue")) {
      recordClueBalance(entity, false);
    }
  }

  const targetRarity: Rarity = activePull?.rarity ?? urlRarity;

  // 3. Auto-detect ALL active/upcoming NBA Promotional Events (CardShardThresholdsPromotionalEvent)
  const promoMap = new Map<string, LiveCraftPromoEvent>();
  for (const [k, entity] of Object.entries(ex)) {
    if (!entity || typeof entity !== "object") continue;
    const tn = str(entity.__typename);
    const tnLower = tn.toLowerCase();
    const slugRaw =
      str(entity.slug) || k.replace(/^CardShardThresholdsPromotionalEvent:/i, "");
    const slugLower = slugRaw.toLowerCase();
    const hasEventDate = Boolean(
      str(entity.startDate) ||
        str(entity.startsAt) ||
        str(entity.endDate) ||
        str(entity.endsAt) ||
        str(entity.expiresAt),
    );
    const isPromoEntity =
      tn === "CardShardThresholdsPromotionalEvent" ||
      k.startsWith("CardShardThresholdsPromotionalEvent:") ||
      tnLower.includes("promotionalevent") ||
      (tnLower.includes("cardshard") && tnLower.includes("event")) ||
      (!tn && slugLower.includes("shuffle") && hasEventDate);
    if (isPromoEntity) {
      const sport = str(entity.sport).toUpperCase();
      if (sport && sport !== "NBA") continue;
      if (/(?:football|baseball|mlb|soccer)/i.test(slugLower) && !slugLower.includes("nba")) continue;
      const startDate = str(entity.startDate) || str(entity.startsAt) || null;
      const endDate = str(entity.endDate) || str(entity.endsAt) || str(entity.expiresAt) || null;
      if (endDate) {
        const endMs = Date.parse(endDate);
        if (Number.isFinite(endMs) && endMs <= now) continue;
      }
      const title = str(entity.title) || null;
      const rawName = str(entity.name) || null;
      const description = str(entity.description) || null;
      const displayName = rawName || title || formatIdentifierLabel(slugRaw) || slugRaw;

      const foundRarities = new Set<CraftChestRarity>();
      for (const r of extractRaritiesFromEligibility(entity.rarities)) foundRarities.add(r);
      for (const r of extractRaritiesFromEligibility(entity.rarity)) foundRarities.add(r);
      for (const r of extractRaritiesFromEligibility(entity.eligibilityRules)) foundRarities.add(r);
      for (const r of extractRaritiesFromText(
        `${slugRaw} ${rawName ?? ""} ${title ?? ""}`,
      )) {
        foundRarities.add(r);
      }
      if (entity.cardSet) foundRarities.add("common");
      const rarities: CraftChestRarity[] | "all" =
        foundRarities.size > 0 ? Array.from(foundRarities) : "all";

      const dedupeKey = slugLower || k.toLowerCase();
      const prev = promoMap.get(dedupeKey);
      if (!prev) {
        promoMap.set(dedupeKey, {
          slug: slugRaw,
          name: displayName,
          title,
          description,
          startDate,
          endDate,
          rarities,
        });
      } else {
        if (!prev.title && title) prev.title = title;
        if (!prev.description && description) prev.description = description;
        if (!prev.startDate && startDate) prev.startDate = startDate;
        if (!prev.endDate && endDate) prev.endDate = endDate;
        if (prev.rarities === "all" && rarities !== "all") prev.rarities = rarities;
      }
    }
  }

  const promoEvents = Array.from(promoMap.values()).sort((a, b) => {
    const aStart = a.startDate ? Date.parse(a.startDate) : NaN;
    const bStart = b.startDate ? Date.parse(b.startDate) : NaN;
    const aUpcoming = Number.isFinite(aStart) && aStart > now;
    const bUpcoming = Number.isFinite(bStart) && bStart > now;
    if (aUpcoming !== bUpcoming) return aUpcoming ? 1 : -1;
    const aTarget = aUpcoming ? aStart : a.endDate ? Date.parse(a.endDate) : Number.MAX_SAFE_INTEGER;
    const bTarget = bUpcoming ? bStart : b.endDate ? Date.parse(b.endDate) : Number.MAX_SAFE_INTEGER;
    return (Number.isFinite(aTarget) ? aTarget : Number.MAX_SAFE_INTEGER) -
      (Number.isFinite(bTarget) ? bTarget : Number.MAX_SAFE_INTEGER);
  });

  const promoEvent: LiveCraftPromoEvent | null =
    promoEvents.find((ev) => Array.isArray(ev.rarities) && ev.rarities.includes(targetRarity)) ??
    promoEvents.find((ev) => !ev.rarities || ev.rarities === "all") ??
    null;

  // 4. Auto-detect ALL per-rarity Essence chests (Limited, Rare, Super Rare, Unique, Common/Set)
  //    and read real Apollo `cardShardsCount` first.
  const chestsByRarity: Partial<Record<CraftChestRarity, LiveCraftEssenceChest>> = {};
  interface ChestMeta {
    fromCurrentUser: boolean;
    isPrimaryChest: boolean;
    isExpiredSet: boolean;
    cardSetEndMs: number;
  }
  const chestMetaByRarity: Partial<Record<CraftChestRarity, ChestMeta>> = {};

  const scoreChestCandidate = (
    chest: LiveCraftEssenceChest,
    meta: ChestMeta,
  ): number => {
    let score = 0;
    if (!meta.isExpiredSet) score += 10_000;
    if (meta.fromCurrentUser) score += 2_000;
    if (meta.isPrimaryChest) score += 1_000;
    if (chest.balance !== null) {
      score += 200;
      if (chest.balance > 0) score += 100;
    }
    if (chest.cardSetName) score += 50;
    if (chest.cardSetEndDate && !meta.isExpiredSet) score += 40;
    if (chest.thresholdCount != null && chest.thresholdCount > 0) score += 10;
    return score;
  };

  const recordEssenceChest = (
    entity: Entity | null,
    cacheKey: string,
    fromCurrentUser = false,
  ): void => {
    if (!entity || typeof entity !== "object") return;
    const tn = str(entity.__typename).toLowerCase();
    const kl = cacheKey.toLowerCase();
    const cur = str(entity.currency).toLowerCase();
    if (
      cur.includes("clue") ||
      kl.includes("clue") ||
      tn.includes("event") ||
      kl.includes("promotionalevent") ||
      tn === "cardshardthreshold"
    ) {
      return;
    }
    const isPrimaryChest = tn.includes("cardshardschest") || kl.includes("cardshardschest");
    if (
      !isPrimaryChest &&
      !tn.includes("cardshards") &&
      !tn.includes("essence") &&
      !kl.includes("cardshards") &&
      !cur.includes("card_shards") &&
      !cur.includes("essence")
    ) {
      return;
    }
    const sport = str(entity.sport).toUpperCase();
    if (sport && sport !== "NBA") return;
    if (/(?:football|baseball|mlb|soccer)/i.test(kl) && !kl.includes("nba")) return;

    const cardSetObj =
      deref(entity.cardSet) ??
      (entity.cardSet && typeof entity.cardSet === "object" ? (entity.cardSet as Entity) : null);
    const chestRarity =
      normChestRarity(str(entity.rarity) || str(entity.cardRarity) || str(entity.scarcity)) ??
      normChestRarity(`${str(entity.type)} ${str(entity.currency)} ${cacheKey}`) ??
      (cardSetObj ? "common" : null);
    if (!chestRarity) return;

    const amt =
      num(entity.cardShardsCount) ??
      num(entity.shardsCount) ??
      num(entity.amount) ??
      num(entity.balance) ??
      num(entity.shards) ??
      num(entity.value);
    const balance = amt !== null && amt >= 0 && amt <= 1_000_000 ? Math.round(amt) : null;

    const rawThresholds =
      (Array.isArray(entity.thresholds) ? entity.thresholds : null) ??
      (Array.isArray(entity.cardShardThresholds) ? entity.cardShardThresholds : null) ??
      (Array.isArray(entity.pullConfigs) ? entity.pullConfigs : null) ??
      (Array.isArray(entity.cardPullConfigs) ? entity.cardPullConfigs : null);
    const thresholdCount = rawThresholds ? rawThresholds.length : null;
    const drawNames: string[] = [];
    const mix: Record<LiveCraftDrawType, number> = { standard: 0, full_roster: 0, full_key: 0, special_star: 0 };
    if (rawThresholds) {
      for (const t of rawThresholds) {
        const td = deref(t) ?? (t && typeof t === "object" ? (t as Entity) : null);
        // `probability` is in basis points and adds up to 10,000 over the draw types.
        const known = str(td?.name).toLowerCase();
        if (known in mix) mix[known as LiveCraftDrawType] = (num(td?.probability) ?? 0) / 10_000;
        const nm = str(td?.name) || str(td?.title);
        if (nm && !drawNames.includes(nm)) drawNames.push(nm);
      }
    }

    const mixTotal = mix.standard + mix.full_roster + mix.full_key + mix.special_star;
    const hasMix = Math.abs(mixTotal - 1) < 0.01;

    const cardSetName = str(cardSetObj?.name) || str(cardSetObj?.displayName) || null;
    const cardSetSlug = str(cardSetObj?.slug) || null;
    const cardSetEndDate =
      str(cardSetObj?.endDate) || str(cardSetObj?.endsAt) || str(cardSetObj?.expiresAt) || null;
    const cardSetEndMs = cardSetEndDate ? Date.parse(cardSetEndDate) : NaN;
    const isExpiredSet = Number.isFinite(cardSetEndMs) && cardSetEndMs <= now;

    if (balance === null && thresholdCount === null && !cardSetName && !cardSetEndDate) return;

    const candidate: LiveCraftEssenceChest = {
      rarity: chestRarity,
      balance,
      ...(thresholdCount !== null ? { thresholdCount } : {}),
      ...(drawNames.length > 0 ? { drawNames } : {}),
      ...(hasMix ? { drawMix: mix } : {}),
      ...(cardSetName ? { cardSetName } : {}),
      ...(cardSetSlug ? { cardSetSlug } : {}),
      ...(cardSetEndDate ? { cardSetEndDate } : {}),
    };
    const candMeta: ChestMeta = {
      fromCurrentUser,
      isPrimaryChest,
      isExpiredSet,
      cardSetEndMs: Number.isFinite(cardSetEndMs) ? cardSetEndMs : 0,
    };

    const existing = chestsByRarity[chestRarity];
    const existingMeta = chestMetaByRarity[chestRarity];
    if (!existing || !existingMeta) {
      chestsByRarity[chestRarity] = candidate;
      chestMetaByRarity[chestRarity] = candMeta;
      return;
    }

    // Distinct Common/Set chests (e.g. an expired Set vs an active Set):
    // NEVER mix balance from one Set with name/endDate from another Set.
    const distinctSets =
      Boolean(cardSetSlug && existing.cardSetSlug && cardSetSlug !== existing.cardSetSlug) ||
      Boolean(cardSetName && existing.cardSetName && cardSetName !== existing.cardSetName);
    if (distinctSets) {
      const candScore = scoreChestCandidate(candidate, candMeta);
      const prevScore = scoreChestCandidate(existing, existingMeta);
      if (
        candScore > prevScore ||
        (candScore === prevScore && candMeta.cardSetEndMs > existingMeta.cardSetEndMs)
      ) {
        chestsByRarity[chestRarity] = candidate;
        chestMetaByRarity[chestRarity] = candMeta;
      }
      return;
    }

    // Same rarity chest (or primary + secondary record for the same chest):
    if (candMeta.isExpiredSet && !existingMeta.isExpiredSet) return;
    if (!candMeta.isExpiredSet && existingMeta.isExpiredSet) {
      chestsByRarity[chestRarity] = candidate;
      chestMetaByRarity[chestRarity] = candMeta;
      return;
    }

    const candPriority = (candMeta.fromCurrentUser ? 2 : 0) + (candMeta.isPrimaryChest ? 1 : 0);
    const prevPriority =
      (existingMeta.fromCurrentUser ? 2 : 0) + (existingMeta.isPrimaryChest ? 1 : 0);

    if (
      balance !== null &&
      (existing.balance === null ||
        candPriority > prevPriority ||
        (candPriority === prevPriority && existing.balance === 0 && balance > 0))
    ) {
      existing.balance = balance;
      existingMeta.fromCurrentUser = existingMeta.fromCurrentUser || candMeta.fromCurrentUser;
      existingMeta.isPrimaryChest = existingMeta.isPrimaryChest || candMeta.isPrimaryChest;
    }
    if (thresholdCount !== null && (existing.thresholdCount == null || candPriority >= prevPriority)) {
      existing.thresholdCount = thresholdCount;
    }
    if (drawNames.length > 0 && (!existing.drawNames || existing.drawNames.length === 0 || candPriority >= prevPriority)) {
      existing.drawNames = drawNames;
    }
    if (hasMix && !existing.drawMix) existing.drawMix = mix;
    if (cardSetName && !existing.cardSetName) existing.cardSetName = cardSetName;
    if (cardSetSlug && !existing.cardSetSlug) existing.cardSetSlug = cardSetSlug;
    if (cardSetEndDate && !existing.cardSetEndDate) existing.cardSetEndDate = cardSetEndDate;
  };

  if (me) {
    for (const [k, val] of Object.entries(me)) {
      if (!/cardShardsChest/i.test(k)) continue;
      if (/(?:football|baseball|mlb|soccer)/i.test(k) && !/nba/i.test(k)) continue;
      if (Array.isArray(val)) {
        for (const item of val) {
          recordEssenceChest(
            deref(item) ?? (item && typeof item === "object" ? (item as Entity) : null),
            k,
            true,
          );
        }
      } else if (val && typeof val === "object") {
        recordEssenceChest(deref(val) ?? (val as Entity), k, true);
      }
    }
  }
  for (const [k, entity] of Object.entries(ex)) {
    if (!entity || typeof entity !== "object") continue;
    recordEssenceChest(entity, k, false);
  }

  // 5. Odds per star tier, in the cache after "Draw and odds" was opened once.
  let drawOdds: CraftDrawOdds | null = null;
  // Football and MLB chests use the same rarities: skip every chest the user's cache lists under another sport.
  const otherSportRefs = Object.entries(me ?? {})
    .filter(([k]) => /football|baseball|mlb|soccer/i.test(k) && !/nba/i.test(k))
    .map(([, val]) => JSON.stringify(val) ?? "")
    .join(" ");
  for (const [k, entity] of Object.entries(ex)) {
    const sport = str(entity?.sport).toUpperCase();
    if ((sport && sport !== "NBA") || otherSportRefs.includes(JSON.stringify(k))) continue;
    if (!k.startsWith("CardShardsChest:") || normRarity(str(entity?.rarity)) !== targetRarity || !Array.isArray(entity.thresholds)) continue;
    const table: Partial<CraftDrawOdds> = {};
    for (const raw of entity.thresholds as unknown[]) {
      const t = deref(raw);
      const name = str(t?.name).toLowerCase();
      if (name !== "standard" && name !== "full_roster" && name !== "full_key" && name !== "special_star") continue;
      const read = (draw: Entity | null): Partial<Record<NbaGameplayTier, number>> => {
        const odds: Partial<Record<NbaGameplayTier, number>> = {};
        for (const p of Array.isArray(draw?.drawProbabilities) ? (draw.drawProbabilities as unknown[]) : []) {
          const rec = deref(p);
          const tier = normGameplayTier(str(rec?.quality));
          if (tier) odds[tier] = (num(rec?.basisPoints) ?? 0) / 100;
        }
        return odds;
      };
      const draws = (Array.isArray(t?.draws) ? (t.draws as unknown[]) : []).map(deref);
      const sure = draws.length > 1 ? draws.find((d) => num(d?.nbCards) === 1) ?? null : null;
      const rest = draws.find((d) => d !== sure) ?? null;
      const tierOddsPct = read(rest);
      const total = Object.values(tierOddsPct).reduce((s, v) => s + v, 0);
      if (Math.abs(total - 100) > 1) continue;
      table[name] = { tierOddsPct, ...(sure ? { guaranteedSlotOddsPct: read(sure) } : {}) };
    }
    if (table.standard && table.full_roster && table.full_key && table.special_star) drawOdds = table as CraftDrawOdds;
  }

  let essenceBalance: number | null = chestsByRarity[targetRarity]?.balance ?? null;
  if (essenceBalance === null && me) {
    for (const [k, val] of Object.entries(me)) {
      const kl = k.toLowerCase();
      if ((!kl.includes("essence") && !kl.includes("cardshards")) || kl.includes("clue") || typeof val === "object") {
        continue;
      }
      if (normRarity(kl) === targetRarity) {
        const amt = num(val);
        if (amt !== null && amt >= 0 && amt <= 1_000_000) {
          essenceBalance = Math.round(amt);
          if (!chestsByRarity[targetRarity]) {
            chestsByRarity[targetRarity] = { rarity: targetRarity, balance: essenceBalance };
          } else if (chestsByRarity[targetRarity]!.balance === null) {
            chestsByRarity[targetRarity]!.balance = essenceBalance;
          }
          break;
        }
      }
    }
  }

  return {
    rarity: targetRarity,
    pageUrl,
    userSlug,
    essenceBalance,
    activePull,
    clueBalances: Array.from(clueMap.values()),
    extraClues: Array.from(extraClueMap.values()),
    promoEvent,
    promoEvents,
    chestsByRarity,
    drawOdds,
    scannedAt: now,
  };
}

export async function getSavedLiveCraftSnapshot(): Promise<LiveCraftSnapshot | null> {
  if (!chrome.storage?.local) return null;
  const stored = await chrome.storage.local.get(LIVE_CRAFT_STORAGE_KEY);
  const saved = (stored[LIVE_CRAFT_STORAGE_KEY] as LiveCraftSnapshot | undefined) ?? null;
  // The page checks this too, but a saved draw can close after its tab was closed.
  const closesMs = saved?.activePull?.expiresAt ? Date.parse(saved.activePull.expiresAt) : NaN;
  return saved && closesMs <= Date.now() ? { ...saved, activePull: null } : saved;
}

/** The last 50 crafts seen on the page; a second pick after a shuffle replaces the first one. */
export function updateRecentCrafts(previous: LiveCraftLogEntry[], pull: LiveCraftPull | null, nowMs: number): LiveCraftLogEntry[] {
  const picked = pull?.cards.find((c) => c.picked && c.revealedCard);
  // Without Sorare's own id ("dom-post-pick") two crafts cannot be told apart.
  if (!pull || !picked?.revealedCard || !picked.gameplayTier || pull.id === "dom-post-pick") return previous;
  const entry: LiveCraftLogEntry = {
    id: pull.id,
    seenAt: previous.find((c) => c.id === pull.id)?.seenAt ?? nowMs,
    rarity: pull.rarity,
    drawType: pull.drawType,
    playerName: picked.revealedCard.playerName,
    gameplayTier: picked.gameplayTier,
  };
  return [entry, ...previous.filter((c) => c.id !== pull.id)].slice(0, 50);
}

export async function saveLiveCraftSnapshot(snapshot: LiveCraftSnapshot): Promise<void> {
  if (!chrome.storage?.local) return;
  await chrome.storage.local.set({ [LIVE_CRAFT_STORAGE_KEY]: snapshot });
}

export async function scanLiveCraftFromTab(
  tabId: number,
): Promise<LiveCraftSnapshot | null> {
  if (!chrome.scripting?.executeScript) return null;
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: readLiveCraftStateFromPage,
    });
    const data = res?.result as LiveCraftSnapshot | { error: string } | undefined;
    if (!data || "error" in data) return null;
    const last = await getSavedLiveCraftSnapshot();
    // The odds table is only on the page after its tab was opened: keep the last one read for this rarity.
    if (!data.drawOdds && last?.rarity === data.rarity) data.drawOdds = last.drawOdds ?? null;
    data.recentCrafts = updateRecentCrafts(last?.recentCrafts ?? [], data.activePull, Date.now());
    await saveLiveCraftSnapshot(data);
    return data;
  } catch {
    return null;
  }
}

export async function scanLiveCraftFromOpenTabs(): Promise<LiveCraftSnapshot | null> {
  if (!chrome.scripting?.executeScript || !chrome.tabs?.query) return null;
  const tabs = await chrome.tabs
    .query({
      url: [
        "https://sorare.com/nba/essence*",
        "https://sorare.com/*/nba/essence*",
        "https://sorare.com/nba/craft*",
        "https://sorare.com/nba/card-factory*",
      ],
    })
    .catch(() => []);
  if (tabs.length === 0) return null;

  // Prefer active tab first
  const ordered = [...tabs].sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0));
  for (const tab of ordered) {
    if (tab.id === undefined) continue;
    const snap = await scanLiveCraftFromTab(tab.id);
    if (snap) return snap;
  }
  return null;
}
