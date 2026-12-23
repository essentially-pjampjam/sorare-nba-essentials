import { boardKindFromSlug, findCompetitionRuleByKind } from "../shared/gameRules";
import { QUEST_LABEL } from "../shared/seasonData";
import type {
  CraftChestRarity,
  CurrentLineupEntry,
  LiveCraftExtraClue,
  LiveCraftPostPickSummary,
  LiveCraftPromoEvent,
  LiveCraftSnapshot,
  Rarity,
} from "../shared/types";

export type SorareRouteKind =
  | "craft"
  | "quests"
  | "lineups"
  | "collections"
  | "market"
  | "general";

export interface DomNodeLike {
  nodeType: number;
  nodeName?: string;
  textContent: string | null;
}

export interface DomElementLike extends DomNodeLike {
  tagName: string;
  innerText?: string;
  children: ArrayLike<DomElementLike>;
  childNodes?: ArrayLike<DomNodeLike>;
  parentElement: DomElementLike | null;
  getAttribute(name: string): string | null;
  querySelectorAll(selector: string): ArrayLike<DomElementLike>;
  querySelector(selector: string): DomElementLike | null;
}

export interface DomDocumentLike {
  body: DomElementLike | null;
  querySelectorAll(selector: string): ArrayLike<DomElementLike>;
  querySelector(selector: string): DomElementLike | null;
}

export interface DomDetectedLineup extends CurrentLineupEntry {
  contestKind?: "arena" | "pro";
  seasonScope?: "in_season" | "classic";
  starCap?: number | null;
  fixtureSlug?: string | null;
  lineupIndex?: number;
  expectedCardCount?: number;
}

interface SorareLineupRef {
  fixtureSlug: string;
  leaderboardSlug: string;
  /** Sorare lineup UUID; null when only the competition is known (board URL). */
  lineupId: string | null;
}

/** Board lineup pages: /nba/play/boards/arena/<kind>/<gw>/<gw>-nba_limited_contender/lineups */
const BOARD_LINEUPS_PATH_RE = /\/nba\/play\/boards\/[^?#]*?\/(nba-[a-z0-9-]+?)-(nba_[a-z0-9_]+)\/lineups\/?$/i;

function sorareRefFromBoardUrl(pathLower: string): SorareLineupRef | null {
  const m = pathLower.match(BOARD_LINEUPS_PATH_RE);
  if (!m?.[1] || !m[2]) return null;
  return { fixtureSlug: m[1], leaderboardSlug: m[2], lineupId: null };
}

/** True for Sorare pages that show only some of the manager's lineups (board pages). */
export function isPartialLineupPage(url: string): boolean {
  return getPathname(url).toLowerCase().includes("/nba/play/boards");
}

/** `nba-21-23-nov-2026-nba_limited_contender~so5-lineup~<uuid>` (element id or link href). */
const SORARE_LINEUP_REF_RE =
  /(nba-[a-z0-9-]+?)-(nba_[a-z0-9_]+)~so5-lineup~([0-9a-f]{8}-[0-9a-f-]{27,})/i;

function matchSorareLineupRef(raw: string | null | undefined): SorareLineupRef | null {
  const m = (raw ?? "").match(SORARE_LINEUP_REF_RE);
  if (!m?.[1] || !m[2] || !m[3]) return null;
  return {
    fixtureSlug: m[1].toLowerCase(),
    leaderboardSlug: m[2].toLowerCase(),
    lineupId: m[3].toLowerCase(),
  };
}

/** Finds Sorare's lineup reference on the box, its link descendants, or a close ancestor id. */
function findSorareLineupRef(box: DomElementLike): SorareLineupRef | null {
  const links = box.querySelectorAll("a[href]");
  for (let i = 0; i < links.length; i += 1) {
    const ref = matchSorareLineupRef(links[i]?.getAttribute("href"));
    if (ref) return ref;
  }
  const withIds = box.querySelectorAll("[id]");
  for (let i = 0; i < withIds.length; i += 1) {
    const ref = matchSorareLineupRef(withIds[i]?.getAttribute("id"));
    if (ref) return ref;
  }
  let cur: DomElementLike | null = box;
  for (let depth = 0; depth < 5 && cur; depth += 1) {
    const ref = matchSorareLineupRef(cur.getAttribute("id"));
    if (ref) return ref;
    cur = cur.parentElement;
  }
  return null;
}

const RARITY_LABELS: Record<string, string> = {
  limited: "Limited",
  rare: "Rare",
  super_rare: "Super Rare",
  unique: "Unique",
  common: "Common",
};

/**
 * Turns a Sorare leaderboard slug into display info. The star cap comes from
 * the shared rules (shared/gameRules.ts).
 */
function describeSorareLeaderboardSlug(slug: string): {
  label: string;
  seasonScope?: "in_season" | "classic";
  starCap: number | null;
  isRoom: boolean;
} {
  const s = slug.toLowerCase();
  const rarityKey = Object.keys(RARITY_LABELS)
    .sort((a, b) => b.length - a.length)
    .find((k) => s.includes(`_${k}_`) || s.endsWith(`_${k}`));
  const tier = /uncapped/.test(s)
    ? "Uncapped"
    : /u23|under_twenty/.test(s)
      ? "U23"
      : /veteran/.test(s)
        ? "Veterans"
        : /champion/.test(s)
          ? "Champion"
          : /contender/.test(s)
            ? "Contender"
            : "";
  const isRoom = /arena|room|uncapped|u23|veteran/.test(s);
  const seasonScope = /in_season/.test(s) ? "in_season" : isRoom ? undefined : "classic";
  const starCap = findCompetitionRuleByKind(boardKindFromSlug(s))?.starCap ?? null;
  const parts = [
    isRoom ? "Arena Room" : seasonScope === "in_season" ? "In-Season" : "Classic",
    rarityKey ? RARITY_LABELS[rarityKey] : "",
    tier,
  ].filter(Boolean);
  return { label: parts.join(" "), seasonScope, starCap, isRoom };
}

const ACTION_BUTTON_RE =
  /^(edit lineup|clear team|view lineup|delete lineup|modify lineup)$/i;
const PRIMARY_ACTION_RE =
  /^(edit lineup|clear team|delete lineup|modify lineup)$/i;

const GENERIC_ALT_RE =
  /\b(sorare|logo|badge|crest|icon|trophy|team|nba|avatar|shield|jersey|card\s*back|background|banner|coin|essence)\b/i;

const POSITION_CODE_RE = /^(?:g|f|c|pg|sg|sf|pf|g\/f|f\/c|c\/f|f\/g)$/i;

const SUFFIX_WORDS = new Set(["jr", "jr.", "sr", "sr.", "ii", "iii", "iv"]);

const NBA_TEAM_ABBRS = new Set([
  "ATL",
  "BOS",
  "BKN",
  "CHA",
  "CHI",
  "CLE",
  "DAL",
  "DEN",
  "DET",
  "GSW",
  "HOU",
  "IND",
  "LAC",
  "LAL",
  "MEM",
  "MIA",
  "MIL",
  "MIN",
  "NOP",
  "NYK",
  "OKC",
  "ORL",
  "PHI",
  "PHX",
  "POR",
  "SAC",
  "SAS",
  "TOR",
  "UTA",
  "WAS",
]);

const CARD_NOISE_WORDS = new Set([
  "rookie",
  "rc",
  "gtd",
  "out",
  "dbt",
  "dtd",
  "inj",
  "questionable",
  "doubtful",
  "probable",
  "active",
  "healthy",
  "available",
  "inactive",
  "dnp",
  "sus",
  "suspended",
  "limited",
  "rare",
  "super rare",
  "super_rare",
  "unique",
  "common",
  "classic",
  "in-season",
  "in season",
  "inseason",
  "contender",
  "champion",
  "arena",
  "uncapped",
  "veterans",
  "veteran",
  "daily",
  "pickup",
  "pro",
  "set",
  "arcade",
  "squad",
  "hot streak",
  "live",
  "upcoming",
  "completed",
  "finished",
  "final",
  "draft",
  "empty",
  "locked",
  "listed",
  "sealed",
  "mvp",
  "captain",
  "cap",
  "starter",
  "bench",
  "bonus",
  "boost",
  "level",
  "lvl",
  "xp",
  "new",
  "hot",
  "cold",
  "best",
  "confirm",
  "submit",
  "shortcuts",
  "cancel",
  "save",
  "close",
  "select",
  "pick",
  "open",
  "slot",
  "slots",
  "guard",
  "forward",
  "center",
  "flex",
  "utility",
  "util",
  "my",
  "team",
  "roster",
  "lineup",
  "lineups",
  "choose",
  "tap",
  "click",
  "enter",
  "reset",
  "player",
  "card",
  "cards",
  "add",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
  "am",
  "pm",
  "vs",
  "vs.",
  "at",
  "et",
  "est",
  "pt",
  "pst",
  "utc",
  "cet",
]);

const DOTTED_INITIAL_RE = /^(?:\p{L}\.){1,3}$/u;

/**
 * Sorare renders lineup names in ALL CAPS; plain title-casing loses inner capitals.
 * Known NBA name parts with an inner capital are restored from this lookup.
 */
const MIXED_CASE_NAME_PARTS: Record<string, string> = {
  deandre: "DeAndre",
  deanthony: "DeAnthony",
  dejon: "DeJon",
  demar: "DeMar",
  demarcus: "DeMarcus",
  derozan: "DeRozan",
  devonte: "DeVonte",
  javale: "JaVale",
  jamychal: "JaMychal",
  lamarcus: "LaMarcus",
  lamelo: "LaMelo",
  liangelo: "LiAngelo",
  lavine: "LaVine",
  lebron: "LeBron",
};

const TWO_LETTER_INITIALS = new Set([
  "AJ",
  "BJ",
  "CJ",
  "DJ",
  "GG",
  "JJ",
  "KJ",
  "LJ",
  "MJ",
  "OG",
  "OJ",
  "PJ",
  "RJ",
  "TJ",
]);

const PHRASE_NOISE_RE =
  /^(?:level up|clear team|edit lineup|view lineup|modify lineup|delete lineup|view all lineups|add card|select player|pick player|(?:select|pick|choose|open|empty|add)\s+(?:guard|forward|center|flex|utility|util|slot|player|card)|my\s+(?:team|lineup|roster)|classic contender|classic champion|arena classic|arena contender|arena champion|arena classic contender|arena in-season|in-season contender|in-season champion|sorare pro|sorare nba|hot streak|set arcade|daily pickup|early tip|prize pool|pod of \d+|no game|bye week|(?:vs\.?|at|@)\s+[a-z]{2,4}|[a-z]{2,4}\s+(?:vs\.?|v\.?|at|@)\s+[a-z]{2,4}|[a-z]{2,4}\s+[-–]\s+[a-z]{2,4})$/i;

const NON_SLOT_INLINE_TAGS = new Set([
  "SPAN",
  "SMALL",
  "STRONG",
  "B",
  "EM",
  "I",
  "LABEL",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "P",
]);

const CONTEST_HEADER_RE =
  /\b(?:contender|champion|uncapped|prize\s*pool|early\s*tip|gw\s*\d+|pod\s+of|starts?\s+in)\b/i;

const BLOCK_TAGS = new Set([
  "DIV",
  "P",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "LI",
  "ARTICLE",
  "SECTION",
  "HEADER",
  "FOOTER",
  "TR",
  "BR",
  "HR",
  "BUTTON",
  "A",
]);

const CARD_ASSET_SLUG_RE =
  /([a-z0-9-]+-\d{4}-(?:limited|rare|super_rare|unique|common)-\d+)/i;

export function normalizeNameForMatch(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[.'’`-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * True only when the Sorare URL belongs to the NBA section (e.g. /nba, /nba/play, /en/nba/market).
 * Keeps floating NBA launcher buttons off Football, MLB, and top-level non-NBA pages.
 */
export function isNbaSorareUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, "https://sorare.com");
    const host = parsed.hostname.toLowerCase();
    if (host !== "sorare.com" && !host.endsWith(".sorare.com")) {
      return false;
    }
    const path = parsed.pathname.toLowerCase();
    return /^(?:\/[a-z]{2}(?:-[a-z]{2,4})?)?\/nba(?:\/|$)/i.test(path);
  } catch {
    return false;
  }
}

export function isCraftRoute(href: string): boolean {
  const lower = href.toLowerCase();
  if (lower.includes("/boards/") || lower.includes("/arena/")) {
    return false;
  }
  return (
    lower.includes("/craft") ||
    lower.includes("/card-factory") ||
    /\/(?:nba|football|mlb)\/essence(?:[/?#]|$)/.test(lower)
  );
}

export function classifySorareContext(
  url: string,
  hasCollectModal = false,
): SorareRouteKind {
  if (isCraftRoute(url)) return "craft";
  if (hasCollectModal) return "quests";
  const lower = url.toLowerCase();
  if (
    lower.includes("/nba/play") ||
    lower.includes("/nba/lineups") ||
    lower.includes("/nba/pro") ||
    lower.includes("/nba/series") ||
    lower.includes("/nba/set") ||
    lower.includes("/nba/arcade") ||
    lower.includes("/nba/arena")
  ) {
    return "lineups";
  }
  if (lower.includes("/collections")) return "collections";
  if (lower.includes("/market") || lower.includes("/nba/cards")) return "market";
  return "general";
}

function getPathname(url: string): string {
  try {
    return new URL(url, "https://sorare.com").pathname;
  } catch {
    return url.split(/[?#]/)[0] ?? "";
  }
}

export function isProOrArenaLineupUrl(url: string): boolean {
  const path = getPathname(url).toLowerCase().replace(/\/+$/, "");
  if (!path) return false;
  if (
    path.includes("/nba/series") ||
    path.includes("/nba/set") ||
    path.includes("/nba/arcade") ||
    path.includes("/nba/lineups/prev") ||
    path.includes("/nba/play/boards")
  ) {
    return false;
  }
  if (path === "/nba/lineups/arena/ongoing") {
    return false;
  }
  return (
    path.includes("/nba/lineups") ||
    path.includes("/nba/play") ||
    path.includes("/nba/pro")
  );
}

function extractArenaFixtureSlug(url: string): string | null {
  const path = getPathname(url);
  const m = path.match(/\/nba\/lineups\/arena\/([^/?#]+)/i);
  if (!m?.[1]) return null;
  const slug = m[1].trim();
  if (!slug || slug.toLowerCase() === "ongoing") return null;
  return slug;
}

export function extractElementLines(
  root: DomElementLike,
  skipElements?: Set<DomElementLike>,
): string[] {
  const lines: string[] = [];
  let current = "";

  const flush = () => {
    const trimmed = current.replace(/\s+/g, " ").trim();
    if (trimmed.length > 0) {
      if (trimmed.length < 240) {
        lines.push(trimmed);
      } else {
        const segments = trimmed
          .split(/\s*[•|]\s*/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (segments.length > 1) {
          for (const seg of segments) {
            if (seg.length < 240) {
              lines.push(seg);
            } else {
              let rest = seg;
              while (rest.length >= 240) {
                const cut = rest.lastIndexOf(" ", 239);
                const idx = cut > 40 ? cut : 239;
                lines.push(rest.slice(0, idx).trim());
                rest = rest.slice(idx).trim();
              }
              if (rest) lines.push(rest);
            }
          }
        } else {
          let rest = trimmed;
          while (rest.length >= 240) {
            const cut = rest.lastIndexOf(" ", 239);
            const idx = cut > 40 ? cut : 239;
            lines.push(rest.slice(0, idx).trim());
            rest = rest.slice(idx).trim();
          }
          if (rest) lines.push(rest);
        }
      }
    }
    current = "";
  };

  const walk = (node: DomElementLike) => {
    if (skipElements?.has(node)) return;
    const tag = (node.tagName || "").toUpperCase();
    if (tag === "SVG" || tag === "STYLE" || tag === "SCRIPT" || tag === "NOSCRIPT") {
      return;
    }
    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) flush();

    const childNodes = node.childNodes;
    if (childNodes && childNodes.length > 0) {
      for (let i = 0; i < childNodes.length; i += 1) {
        const child = childNodes[i];
        if (!child) continue;
        if (child.nodeType === 3) {
          const txt = (child.textContent ?? "").replace(/\s+/g, " ").trim();
          if (txt) {
            current = current ? `${current} ${txt}` : txt;
          }
        } else if (child.nodeType === 1 && "tagName" in child) {
          const childEl = child as DomElementLike;
          if (!skipElements?.has(childEl)) {
            const childTag = (childEl.tagName || "").toUpperCase();
            if (!BLOCK_TAGS.has(childTag) && current) {
              const childLen = (childEl.textContent ?? "")
                .replace(/\s+/g, " ")
                .trim().length;
              if (current.length + 1 + childLen >= 180) {
                flush();
              }
            }
            walk(childEl);
          }
        }
      }
    } else if (node.children.length > 0) {
      for (let i = 0; i < node.children.length; i += 1) {
        const child = node.children[i];
        if (child && !skipElements?.has(child)) {
          const childTag = (child.tagName || "").toUpperCase();
          if (!BLOCK_TAGS.has(childTag) && current) {
            const childLen = (child.textContent ?? "")
              .replace(/\s+/g, " ")
              .trim().length;
            if (current.length + 1 + childLen >= 180) {
              flush();
            }
          }
          walk(child);
        }
      }
    } else {
      const raw = (node.textContent ?? "").trim();
      if (raw) {
        const parts = raw.split(/\r?\n/);
        for (let p = 0; p < parts.length; p += 1) {
          if (p > 0) flush();
          const seg = parts[p].replace(/\s+/g, " ").trim();
          if (seg) {
            current = current ? `${current} ${seg}` : seg;
          }
        }
      }
    }

    if (isBlock) flush();
  };

  walk(root);
  flush();
  return lines;
}

function isSuffixWord(raw: string): boolean {
  return SUFFIX_WORDS.has(raw.trim().toLowerCase());
}

function isMatchupPhrase(raw: string): boolean {
  const trimmed = raw.replace(/\s+/g, " ").trim();
  if (!trimmed) return false;
  if (/^(?:vs\.?|at|@)\s+[a-z]{2,4}$/i.test(trimmed)) return true;
  if (/^v\s+[A-Z]{2,4}$/.test(trimmed)) return true;
  if (/^[a-z]{2,4}\s+(?:vs\.?|v\.?|at|@)\s+[a-z]{2,4}$/i.test(trimmed)) return true;
  if (/^[a-z]{2,4}\s+[-–]\s+[a-z]{2,4}$/i.test(trimmed)) return true;
  const hyphenMatch = trimmed.match(/^([a-z]{2,4})\s*[-–]\s*([a-z]{2,4})$/i);
  if (
    hyphenMatch &&
    NBA_TEAM_ABBRS.has(hyphenMatch[1].toUpperCase()) &&
    NBA_TEAM_ABBRS.has(hyphenMatch[2].toUpperCase())
  ) {
    return true;
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  const hasTeamCode = words.some((w) => NBA_TEAM_ABBRS.has(w.toUpperCase()));
  if (
    words.length >= 2 &&
    words.some(
      (w) => /^(?:vs\.?|at|@)$/i.test(w) || (hasTeamCode && /^v\.?$/i.test(w)),
    ) &&
    words.every(
      (w) =>
        /^(?:vs\.?|v\.?|at|@|-|–)$/i.test(w) ||
        NBA_TEAM_ABBRS.has(w.toUpperCase()) ||
        CARD_NOISE_WORDS.has(w.toLowerCase()),
    )
  ) {
    return true;
  }
  return false;
}

function isNoiseWordOrToken(raw: string): boolean {
  const trimmed = raw.replace(/\s+/g, " ").trim();
  if (!trimmed) return true;
  if (/\d/.test(trimmed)) return true;
  if (trimmed.length < 2 || trimmed.length > 34) return true;
  if (POSITION_CODE_RE.test(trimmed)) return true;
  if (isMatchupPhrase(trimmed)) return true;

  const isDottedInitial = DOTTED_INITIAL_RE.test(trimmed);
  const letterCount = (trimmed.match(/\p{L}/gu) ?? []).length;
  if (letterCount < 2 && !isDottedInitial) return true;
  if (!/^[\p{L}'’.\-\s]+$/u.test(trimmed)) return true;

  const upper = trimmed.toUpperCase();
  if (NBA_TEAM_ABBRS.has(upper)) return true;

  const lower = trimmed.toLowerCase();
  if (CARD_NOISE_WORDS.has(lower)) return true;
  if (PHRASE_NOISE_RE.test(lower)) return true;

  const words = lower.split(/\s+/).filter(Boolean);
  if (
    words.length >= 2 &&
    words.every((w) => CARD_NOISE_WORDS.has(w) || NBA_TEAM_ABBRS.has(w.toUpperCase()))
  ) {
    return true;
  }
  return false;
}

function isNoisePhrase(raw: string): boolean {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return true;
  if (isMatchupPhrase(cleaned)) return true;
  if (PHRASE_NOISE_RE.test(cleaned)) return true;
  if (CARD_NOISE_WORDS.has(cleaned.toLowerCase())) return true;
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 2) return true;
  if (
    words.every(
      (w) =>
        CARD_NOISE_WORDS.has(w.toLowerCase()) ||
        isSuffixWord(w) ||
        NBA_TEAM_ABBRS.has(w.toUpperCase()),
    )
  ) {
    return true;
  }
  return false;
}

function capitalizeWordPart(part: string): string {
  if (!part) return part;
  if (DOTTED_INITIAL_RE.test(part)) {
    return part.toUpperCase();
  }
  const lower = part.toLowerCase();
  if (lower === "jr." || lower === "jr") return "Jr.";
  if (lower === "sr." || lower === "sr") return "Sr.";
  if (lower === "ii" || lower === "iii" || lower === "iv") {
    return lower.toUpperCase();
  }
  const knownMixed = MIXED_CASE_NAME_PARTS[lower];
  if (knownMixed) return knownMixed;
  const upper = part.toUpperCase();
  if (TWO_LETTER_INITIALS.has(upper)) {
    return upper;
  }
  if (/^mc[a-z]{2,}/i.test(lower)) {
    return `Mc${lower.charAt(2).toUpperCase()}${lower.slice(3)}`;
  }
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function titleCaseToken(word: string): string {
  if (DOTTED_INITIAL_RE.test(word)) {
    return word.toUpperCase();
  }
  if (word.includes("-")) {
    return word
      .split("-")
      .map((seg) => titleCaseToken(seg))
      .join("-");
  }
  if (word.includes("'") || word.includes("’")) {
    const sep = word.includes("’") ? "’" : "'";
    const parts = word.split(sep);
    return parts
      .map((seg, i) => {
        if (i === 0) return capitalizeWordPart(seg);
        return seg.length > 1
          ? seg.charAt(0).toUpperCase() + seg.slice(1).toLowerCase()
          : seg.toLowerCase();
      })
      .join(sep);
  }
  return capitalizeWordPart(word);
}

export function formatDisplayPlayerName(raw: string): string {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  if (!collapsed) return collapsed;
  const hasLower = /\p{Ll}/u.test(collapsed);
  const hasUpper = /\p{Lu}/u.test(collapsed);
  if (hasLower && hasUpper) {
    return collapsed;
  }
  return collapsed
    .split(" ")
    .filter(Boolean)
    .map((w) => titleCaseToken(w))
    .join(" ");
}

function playerNameFromSlug(slug: string): string | null {
  const withoutCard = slug
    .trim()
    .replace(/-\d{4}-(?:limited|rare|super_rare|unique|common)(?:-\d+)?$/i, "")
    .replace(/-\d{8}$/, "");
  if (!withoutCard || !withoutCard.includes("-")) return null;
  const words = withoutCard
    .split("-")
    .map((w) => w.trim())
    .filter(Boolean);
  if (words.length < 2) return null;
  const candidate = words.map((w) => titleCaseToken(w)).join(" ");
  return isNoisePhrase(candidate) ? null : candidate;
}

function cleanAltOrAriaPlayerName(raw: string): string | null {
  const trimmed = raw.replace(/\s+/g, " ").trim();
  if (!trimmed || GENERIC_ALT_RE.test(trimmed)) return null;
  const stripped = trimmed
    .replace(/\s*\(?(?:20\d{2}(?:-\d{2})?|\d{2}-\d{2})\)?\s*(?:limited|rare|super[\s_]?rare|unique|common)?\s*(?:#\d+)?$/i, "")
    .replace(/\s*(?:limited|rare|super[\s_]?rare|unique|common)\s*(?:#\d+)?$/i, "")
    .replace(/\s*#\d+$/i, "")
    // Live Sorare alts read "DeMar DeRozan - limited": drop the dangling separator.
    .replace(/\s*[-\u2013\u2014|·•:]+$/, "")
    .trim();
  if (!stripped || isNoiseWordOrToken(stripped) || isNoisePhrase(stripped)) {
    return null;
  }
  return formatDisplayPlayerName(stripped);
}

function isInsideActionControl(node: DomElementLike): boolean {
  const tag = (node.tagName || "").toUpperCase();
  if (tag === "BUTTON" || tag === "A") {
    const txt = (node.textContent ?? "").replace(/\s+/g, " ").trim();
    if (ACTION_BUTTON_RE.test(txt)) return true;
  }
  return false;
}

function collectLeafTokens(root: DomElementLike): string[] {
  const tokens: string[] = [];

  const pushLines = (raw: string) => {
    const parts = raw.split(/\r?\n/);
    for (const part of parts) {
      const cleaned = part.replace(/\s+/g, " ").trim();
      if (cleaned) tokens.push(cleaned);
    }
  };

  const walk = (el: DomElementLike) => {
    const tag = (el.tagName || "").toUpperCase();
    if (tag === "SVG" || tag === "STYLE" || tag === "SCRIPT" || tag === "NOSCRIPT") {
      return;
    }
    if (isInsideActionControl(el)) return;

    const childNodes = el.childNodes;
    if (childNodes && childNodes.length > 0) {
      let hasElementChild = false;
      for (let i = 0; i < childNodes.length; i += 1) {
        const cn = childNodes[i];
        if (cn && cn.nodeType === 1 && (cn.nodeName || "").toUpperCase() !== "BR") {
          hasElementChild = true;
          break;
        }
      }
      if (!hasElementChild) {
        for (let i = 0; i < childNodes.length; i += 1) {
          const cn = childNodes[i];
          if (cn && cn.nodeType === 3) {
            pushLines(cn.textContent ?? "");
          }
        }
        return;
      }
      for (let i = 0; i < childNodes.length; i += 1) {
        const cn = childNodes[i];
        if (!cn) continue;
        if (cn.nodeType === 3) {
          pushLines(cn.textContent ?? "");
        } else if (cn.nodeType === 1 && "tagName" in cn) {
          walk(cn as DomElementLike);
        }
      }
      return;
    }

    if (el.children.length === 0) {
      pushLines(el.textContent ?? "");
      return;
    }

    let onlyBr = true;
    for (let i = 0; i < el.children.length; i += 1) {
      if ((el.children[i]?.tagName || "").toUpperCase() !== "BR") {
        onlyBr = false;
        break;
      }
    }
    if (onlyBr) {
      pushLines(el.textContent ?? "");
      return;
    }

    for (let i = 0; i < el.children.length; i += 1) {
      const child = el.children[i];
      if (child) walk(child);
    }
  };

  walk(root);
  return tokens;
}

function pairStackedNameTokens(rawTokens: string[]): string[] {
  const withoutSplitMatchups: string[] = [];
  for (let i = 0; i < rawTokens.length; i += 1) {
    const t0 = rawTokens[i]?.trim() ?? "";
    const t1 = rawTokens[i + 1]?.trim() ?? "";
    const t2 = rawTokens[i + 2]?.trim() ?? "";
    if (
      i + 2 < rawTokens.length &&
      /^[A-Z]{2,4}$/.test(t0) &&
      /^(?:vs\.?|v\.?|at|@|-|\u2013|\u2014)$/i.test(t1) &&
      /^[A-Z]{2,4}$/.test(t2)
    ) {
      i += 2;
      continue;
    }
    if (
      i + 1 < rawTokens.length &&
      /^(?:vs\.?|at|@)$/i.test(t0) &&
      /^[A-Z]{2,4}$/.test(t1)
    ) {
      i += 1;
      continue;
    }
    withoutSplitMatchups.push(rawTokens[i]);
  }
  const candidates = withoutSplitMatchups.filter((t) => !isNoiseWordOrToken(t));
  const out: string[] = [];

  for (let i = 0; i < candidates.length; i += 1) {
    const tok = candidates[i];
    const words = tok.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    if (words.length >= 2 && !(words.length === 2 && isSuffixWord(words[1]))) {
      let full = tok;
      if (i + 1 < candidates.length && isSuffixWord(candidates[i + 1])) {
        full = `${full} ${candidates[i + 1]}`;
        i += 1;
      }
      if (!isNoisePhrase(full)) {
        out.push(formatDisplayPlayerName(full));
      }
      continue;
    }

    if (words.length === 1 && isSuffixWord(words[0])) {
      continue;
    }

    if (words.length === 1 && i + 1 < candidates.length) {
      const next = candidates[i + 1];
      const nextWords = next.split(/\s+/).filter(Boolean);

      if (nextWords.length === 1 && !isSuffixWord(nextWords[0])) {
        let full = `${tok} ${next}`;
        let consumed = 2;
        if (i + 2 < candidates.length && isSuffixWord(candidates[i + 2])) {
          full = `${full} ${candidates[i + 2]}`;
          consumed = 3;
        }
        if (!isNoisePhrase(full)) {
          out.push(formatDisplayPlayerName(full));
          i += consumed - 1;
        }
        continue;
      }

      if (nextWords.length === 2 && isSuffixWord(nextWords[1])) {
        const full = `${tok} ${next}`;
        if (!isNoisePhrase(full)) {
          out.push(formatDisplayPlayerName(full));
          i += 1;
        }
      }
    }
  }

  return out;
}

function elementContainsActionButton(el: DomElementLike): boolean {
  const tag = (el.tagName || "").toUpperCase();
  if (tag === "BUTTON" || tag === "A") {
    const txt = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (ACTION_BUTTON_RE.test(txt)) return true;
  }
  const btns = el.querySelectorAll("button, a");
  for (let i = 0; i < btns.length; i += 1) {
    const txt = (btns[i]?.textContent ?? "").replace(/\s+/g, " ").trim();
    if (ACTION_BUTTON_RE.test(txt)) return true;
  }
  return false;
}

function isPortraitImage(img: DomElementLike): boolean {
  const alt = (img.getAttribute("alt") ?? "").trim();
  const src = (img.getAttribute("src") ?? "").trim();
  if (GENERIC_ALT_RE.test(alt)) return false;
  if (/(?:logo|icon|badge|crest|trophy|svg)/i.test(src) && !CARD_ASSET_SLUG_RE.test(src)) {
    return false;
  }
  return true;
}

function extractSlotNames(slot: DomElementLike): string[] {
  const results: string[] = [];
  const seen = new Set<string>();
  const push = (name: string | null | undefined) => {
    if (!name) return;
    const key = normalizeNameForMatch(name);
    if (!key || seen.has(key)) return;
    seen.add(key);
    results.push(name);
  };

  const pLinks = slot.querySelectorAll('a[href*="/players/"]');
  for (let i = 0; i < pLinks.length; i += 1) {
    const link = pLinks[i];
    if (!link) continue;
    const text = (link.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!isNoiseWordOrToken(text) && !isNoisePhrase(text)) {
      push(formatDisplayPlayerName(text));
    } else {
      const href = link.getAttribute("href") ?? "";
      const m = href.match(/\/players\/([^/?#]+)/i);
      if (m?.[1]) push(playerNameFromSlug(m[1]));
    }
  }

  const imgs = slot.querySelectorAll('img[alt], [role="img"][aria-label]');
  for (let i = 0; i < imgs.length; i += 1) {
    const el = imgs[i];
    if (!el) continue;
    const raw = el.getAttribute("alt") ?? el.getAttribute("aria-label") ?? "";
    push(cleanAltOrAriaPlayerName(raw));
  }

  if (results.length === 0) {
    const paired = pairStackedNameTokens(collectLeafTokens(slot));
    for (const p of paired) push(p);
  }

  return results;
}

function collectCardSlugsInElement(el: DomElementLike): string[] {
  const slugs: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string | null | undefined) => {
    if (!raw) return;
    const clean = raw.trim().toLowerCase();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    slugs.push(clean);
  };
  const links = el.querySelectorAll('a[href*="/cards/"]');
  for (let i = 0; i < links.length; i += 1) {
    const m = (links[i]?.getAttribute("href") ?? "").match(/\/cards\/([^/?#]+)/i);
    if (m?.[1]) add(m[1]);
  }
  const dataEls = el.querySelectorAll("[data-card-slug]");
  for (let i = 0; i < dataEls.length; i += 1) {
    add(dataEls[i]?.getAttribute("data-card-slug"));
  }
  const imgs = el.querySelectorAll("img[src]");
  for (let i = 0; i < imgs.length; i += 1) {
    const m = (imgs[i]?.getAttribute("src") ?? "").match(CARD_ASSET_SLUG_RE);
    if (m?.[1]) add(m[1]);
  }
  return slugs;
}

function isNonSlotInlineBadge(el: DomElementLike): boolean {
  const tag = (el.tagName || "").toUpperCase();
  if (!NON_SLOT_INLINE_TAGS.has(tag)) return false;
  if (collectCardSlugsInElement(el).length > 0) return false;
  return el.querySelector('img, a[href*="/cards/"], a[href*="/players/"]') === null;
}

function hasCardIdentityMedia(el: DomElementLike): boolean {
  if (collectCardSlugsInElement(el).length > 0) return true;
  if (el.querySelector('a[href*="/cards/"], a[href*="/players/"]') !== null) {
    return true;
  }
  const imgs = el.querySelectorAll("img");
  for (let i = 0; i < imgs.length; i += 1) {
    const img = imgs[i];
    if (img && isPortraitImage(img)) return true;
  }
  return false;
}

function isHeaderOrFooterContainer(el: DomElementLike): boolean {
  const tag = (el.tagName || "").toUpperCase();
  if (tag === "HEADER" || tag === "FOOTER" || tag === "NAV") return true;
  const role = (el.getAttribute("role") ?? "").trim().toLowerCase();
  if (role === "banner" || role === "contentinfo" || role === "navigation") {
    return true;
  }
  const cls = el.getAttribute("class") ?? "";
  return /(?:^|\s)[a-z0-9_-]*(?:header|footer|toolbar|banner)(?:\s|$)/i.test(cls);
}

function extractSpacedText(root: DomElementLike): string {
  const parts: string[] = [];
  const walk = (node: DomElementLike) => {
    const tag = (node.tagName || "").toUpperCase();
    if (tag === "SVG" || tag === "STYLE" || tag === "SCRIPT" || tag === "NOSCRIPT") {
      return;
    }
    const childNodes = node.childNodes;
    if (childNodes && childNodes.length > 0) {
      for (let i = 0; i < childNodes.length; i += 1) {
        const cn = childNodes[i];
        if (!cn) continue;
        if (cn.nodeType === 3) {
          const txt = (cn.textContent ?? "").replace(/\s+/g, " ").trim();
          if (txt) parts.push(txt);
        } else if (cn.nodeType === 1 && "tagName" in cn) {
          walk(cn as DomElementLike);
        }
      }
      return;
    }
    if (node.children.length > 0) {
      for (let i = 0; i < node.children.length; i += 1) {
        const child = node.children[i];
        if (child) walk(child);
      }
      return;
    }
    const txt = (node.textContent ?? "").replace(/\s+/g, " ").trim();
    if (txt) parts.push(txt);
  };
  walk(root);
  return parts.join(" ");
}

function hasContestHeaderSignal(el: DomElementLike): boolean {
  if (el.querySelector("h1, h2, h3, h4, h5, h6") !== null) return true;
  const text = extractSpacedText(el);
  if (CONTEST_HEADER_RE.test(text)) return true;
  if (/\d{1,2}\s*(?:★|stars?)?\s*\/\s*\d{1,2}\s*(?:★|stars?)/i.test(text)) {
    return true;
  }
  const hasScopeOrFormat =
    /\b(?:in[\s-]*season|classic|arena|daily\s*pickup|hot\s*streak|set\s*arcade)\b/i.test(
      text,
    );
  const hasContestMeta =
    /(?:★|\bstars?\b|\b(?:limited|rare|super[\s_]*rare|unique|common)\b|\b\d+\s*\/\s*\d+\b)/i.test(
      text,
    );
  return hasScopeOrFormat && hasContestMeta;
}

/** Lineup lock-progress badges such as "4/5 Locked" never describe a card slot. */
const LINEUP_STATUS_BADGE_RE = /\b\d\s*\/\s*\d\s*locked\b/i;

function isCardSlotCandidate(el: DomElementLike): boolean {
  if (elementContainsActionButton(el)) return false;
  if (isNonSlotInlineBadge(el)) return false;
  if (hasContestHeaderSignal(el)) return false;
  if (!hasCardIdentityMedia(el) && isHeaderOrFooterContainer(el)) return false;
  if (!hasCardIdentityMedia(el) && LINEUP_STATUS_BADGE_RE.test(extractSpacedText(el))) {
    return false;
  }
  if (collectCardSlugsInElement(el).length > 0) return true;
  const names = extractSlotNames(el);
  if (names.length === 1) return true;
  if (names.length > 1) return isMultiCardContainer(el);
  return false;
}

function isMultiCardContainer(el: DomElementLike): boolean {
  if (el.children.length < 2 || elementContainsActionButton(el)) return false;
  if (hasContestHeaderSignal(el)) return false;
  const distinctNames = new Set<string>();
  const distinctSlugs = new Set<string>();
  let childrenWithNames = 0;
  let childrenWithSlugs = 0;

  for (let i = 0; i < el.children.length; i += 1) {
    const child = el.children[i];
    if (
      !child ||
      elementContainsActionButton(child) ||
      isNonSlotInlineBadge(child) ||
      hasContestHeaderSignal(child) ||
      (!hasCardIdentityMedia(child) && isHeaderOrFooterContainer(child))
    ) {
      continue;
    }
    const names = extractSlotNames(child);
    if (names.length > 0) {
      childrenWithNames += 1;
      for (const n of names) {
        const k = normalizeNameForMatch(n);
        if (k) distinctNames.add(k);
      }
    }
    const slugs = collectCardSlugsInElement(child);
    if (slugs.length > 0) {
      childrenWithSlugs += 1;
      for (const s of slugs) distinctSlugs.add(s);
    }
  }

  if (childrenWithNames >= 2 && distinctNames.size >= 2) return true;
  if (childrenWithSlugs >= 2 && distinctSlugs.size >= 2) return true;
  return false;
}

function expandToCardSlots(el: DomElementLike, depth = 0): DomElementLike[] {
  if (depth > 4) return [el];
  if (isMultiCardContainer(el)) {
    const expanded: DomElementLike[] = [];
    for (let i = 0; i < el.children.length; i += 1) {
      const child = el.children[i];
      if (!child || elementContainsActionButton(child)) continue;
      if (isCardSlotCandidate(child)) {
        expanded.push(...expandToCardSlots(child, depth + 1));
      }
    }
    if (expanded.length >= 2) return expanded;
  }
  return [el];
}

function countDistinctSlotIdentities(slots: DomElementLike[]): {
  names: number;
  slugs: number;
} {
  const distinctNames = new Set<string>();
  const distinctSlugs = new Set<string>();
  for (const s of slots) {
    for (const n of extractSlotNames(s)) {
      const k = normalizeNameForMatch(n);
      if (k) distinctNames.add(k);
    }
    for (const slug of collectCardSlugsInElement(s)) {
      distinctSlugs.add(slug);
    }
  }
  return { names: distinctNames.size, slugs: distinctSlugs.size };
}

function isolateCardSlots(box: DomElementLike): DomElementLike[] {
  const candidates: DomElementLike[] = [box];
  const allEls = box.querySelectorAll("*");
  for (let i = 0; i < allEls.length; i += 1) {
    const el = allEls[i];
    if (el) candidates.push(el);
  }

  let bestSlots: DomElementLike[] = [];
  let bestScore = 0;
  let bestIsDedicated = false;

  for (const parent of candidates) {
    if (parent.children.length < 2 || parent.children.length > 8) continue;
    const flattenedSlots: DomElementLike[] = [];
    for (let i = 0; i < parent.children.length; i += 1) {
      const child = parent.children[i];
      if (!child || elementContainsActionButton(child)) continue;
      if (isCardSlotCandidate(child)) {
        flattenedSlots.push(...expandToCardSlots(child));
      }
    }
    // When a parent holds >= 2 media-backed card tiles (portrait / card link / card slug),
    // media-free text siblings are metadata badges ("Late Swap", "4/5 Locked"), not cards.
    const mediaSlots = flattenedSlots.filter((s) => hasCardIdentityMedia(s));
    if (mediaSlots.length >= 2 && mediaSlots.length < flattenedSlots.length) {
      flattenedSlots.splice(0, flattenedSlots.length, ...mediaSlots);
    }
    if (flattenedSlots.length >= 2 && flattenedSlots.length <= 6) {
      const distinct = countDistinctSlotIdentities(flattenedSlots);
      if (distinct.names < 2 && distinct.slugs < 2) continue;

      const leafCount = flattenedSlots.filter((s) => !isMultiCardContainer(s)).length;
      const isDedicatedSlotWrapper =
        parent !== box && !elementContainsActionButton(parent);
      const score =
        (flattenedSlots.length === 5 ? 20 : flattenedSlots.length) +
        (leafCount === flattenedSlots.length ? 10 : 0) +
        (isDedicatedSlotWrapper ? 1 : 0);
      const winsTie =
        score === bestScore &&
        isDedicatedSlotWrapper &&
        !bestIsDedicated &&
        flattenedSlots.length < bestSlots.length;
      if (score > bestScore || winsTie) {
        bestScore = score;
        bestSlots = flattenedSlots;
        bestIsDedicated = isDedicatedSlotWrapper;
        if (flattenedSlots.length === 5 && leafCount === 5 && isDedicatedSlotWrapper) {
          break;
        }
      }
    }
  }

  if (bestSlots.length >= 2) {
    return bestSlots;
  }

  const imgs = box.querySelectorAll("img");
  const portraitImgs: DomElementLike[] = [];
  for (let i = 0; i < imgs.length; i += 1) {
    const img = imgs[i];
    if (img && isPortraitImage(img)) portraitImgs.push(img);
  }

  if (portraitImgs.length >= 2) {
    const slotSet = new Set<DomElementLike>();
    for (const img of portraitImgs) {
      let cur: DomElementLike = img;
      let chosen: DomElementLike = img;
      while (cur.parentElement && cur.parentElement !== box) {
        const parent: DomElementLike = cur.parentElement;
        if (elementContainsActionButton(parent)) break;
        const parentImgs = parent.querySelectorAll("img");
        let count = 0;
        for (let k = 0; k < parentImgs.length; k += 1) {
          const pImg = parentImgs[k];
          if (pImg && isPortraitImage(pImg)) count += 1;
        }
        if (count > 1) break;
        chosen = parent;
        cur = parent;
      }
      slotSet.add(chosen);
    }
    const climbed = Array.from(slotSet);
    if (climbed.length >= 2) {
      const distinct = countDistinctSlotIdentities(climbed);
      if (climbed.length >= 3 || distinct.names >= 2 || distinct.slugs >= 2) {
        return climbed;
      }
    }
  }

  return [];
}

type ActionButtonKind = "edit" | "clear" | "view";

function classifyActionButton(el: DomElementLike): ActionButtonKind | null {
  const txt = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  if (/^(edit lineup|modify lineup)$/i.test(txt)) return "edit";
  if (/^(clear team|delete lineup)$/i.test(txt)) return "clear";
  if (/^view lineup$/i.test(txt)) return "view";
  return null;
}

function elementHasCardContent(el: DomElementLike): boolean {
  if (el.querySelector('a[href*="/cards/"], a[href*="/players/"], [data-card-slug]') !== null) {
    return true;
  }
  const imgs = el.querySelectorAll("img");
  for (let i = 0; i < imgs.length; i += 1) {
    const img = imgs[i];
    if (img && isPortraitImage(img)) return true;
  }
  return extractSlotNames(el).length > 0;
}

function findLcaBranches(
  root: DomElementLike,
  a: DomElementLike,
  b: DomElementLike,
): { branchA: DomElementLike; branchB: DomElementLike } | null {
  const ancestorsA: DomElementLike[] = [];
  let cur: DomElementLike | null = a;
  while (cur) {
    ancestorsA.push(cur);
    if (cur === root) break;
    cur = cur.parentElement;
  }
  const setA = new Set(ancestorsA);
  let curB: DomElementLike | null = b;
  let prevB: DomElementLike | null = null;
  while (curB) {
    if (setA.has(curB)) {
      const idxA = ancestorsA.indexOf(curB);
      const branchA = idxA > 0 ? ancestorsA[idxA - 1] : null;
      if (branchA && prevB && branchA !== prevB) {
        return { branchA, branchB: prevB };
      }
      return null;
    }
    prevB = curB;
    if (curB === root) break;
    curB = curB.parentElement;
  }
  return null;
}

function countLineupBoxes(root: DomElementLike): number {
  const buttons = root.querySelectorAll("button, a");
  const found: Array<{ el: DomElementLike; kind: ActionButtonKind }> = [];

  for (let i = 0; i < buttons.length; i += 1) {
    const b = buttons[i];
    if (!b) continue;
    const kind = classifyActionButton(b);
    if (kind) found.push({ el: b, kind });
  }

  if (found.length <= 1) return found.length;

  const clusters: Array<Array<{ el: DomElementLike; kind: ActionButtonKind }>> = [];
  for (const item of found) {
    let placed = false;
    for (const cluster of clusters) {
      const canMerge = cluster.every((existing) => {
        if (existing.kind === item.kind) return false;
        if (existing.kind === "view" || item.kind === "view") return false;
        const branches = findLcaBranches(root, existing.el, item.el);
        if (!branches) return false;
        return (
          !elementHasCardContent(branches.branchA) &&
          !elementHasCardContent(branches.branchB)
        );
      });
      if (canMerge) {
        cluster.push(item);
        placed = true;
        break;
      }
    }
    if (!placed) {
      clusters.push([item]);
    }
  }

  return clusters.length;
}

function isDescendant(ancestor: DomElementLike, node: DomElementLike): boolean {
  let cur = node.parentElement;
  while (cur) {
    if (cur === ancestor) return true;
    cur = cur.parentElement;
  }
  return false;
}

const POPUP_ROLES = new Set(["menu", "menuitem", "listbox", "option", "tooltip"]);

/** True when the element sits inside a dropdown / popup menu (portal) rather than a lineup card. */
function isInsidePopupMenu(el: DomElementLike): boolean {
  let cur: DomElementLike | null = el;
  for (let depth = 0; depth < 8 && cur; depth += 1) {
    const role = (cur.getAttribute("role") ?? "").toLowerCase();
    if (POPUP_ROLES.has(role)) return true;
    if (cur.getAttribute("data-radix-popper-content-wrapper") !== null) return true;
    const cls = (cur.getAttribute("class") ?? "").toLowerCase();
    if (/(dropdown|popover|menu-?list|contextmenu)/.test(cls)) return true;
    cur = cur.parentElement;
  }
  return false;
}

export function extractOpenLineupsFromDocument(
  doc: DomDocumentLike,
  url: string,
): DomDetectedLineup[] {
  const pathLower = getPathname(url).toLowerCase();
  // Board lineup pages (/nba/play/boards/.../<gw>-<leaderboard>/lineups) show the manager's own
  // lineups for that competition (with Edit / Clear buttons). Other board views stay ignored.
  const isBoardPage = pathLower.includes("/nba/play/boards");
  const boardRef = isBoardPage ? sorareRefFromBoardUrl(pathLower) : null;
  if (!isProOrArenaLineupUrl(url) && !boardRef) return [];

  const fixtureSlug = extractArenaFixtureSlug(url);
  const allButtons = doc.querySelectorAll("button, a");
  const actionEls: DomElementLike[] = [];
  for (let i = 0; i < allButtons.length; i += 1) {
    const el = allButtons[i];
    if (!el) continue;
    const txt = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    const allowView = !isBoardPage && !pathLower.includes("/ongoing");
    // Sorare's "..." menu also has an "Edit Lineup" item; it is not a lineup card.
    if (isInsidePopupMenu(el)) continue;
    if (PRIMARY_ACTION_RE.test(txt) || (allowView && /^view lineup$/i.test(txt))) {
      actionEls.push(el);
    }
  }

  if (actionEls.length === 0) return [];

  const containers: DomElementLike[] = [];
  const seenContainers = new Set<DomElementLike>();

  for (const btn of actionEls) {
    let cur: DomElementLike | null = btn.parentElement;
    let best: DomElementLike | null = null;
    for (let depth = 0; depth < 10 && cur && cur !== doc.body; depth += 1) {
      if (countLineupBoxes(cur) > 1) break;
      const textLen = (cur.textContent ?? "").trim().length;
      if (textLen >= 20 && textLen <= 4500) {
        best = cur;
      }
      cur = cur.parentElement;
    }
    if (best && !seenContainers.has(best)) {
      const overlaps = containers.some(
        (existing) => isDescendant(existing, best) || isDescendant(best, existing),
      );
      if (!overlaps) {
        seenContainers.add(best);
        containers.push(best);
      }
    }
  }

  const out: DomDetectedLineup[] = [];
  const urlArena = pathLower.includes("/arena");

  for (const box of containers) {
    const sorareRef = findSorareLineupRef(box) ?? boardRef;
    const cardSlugs: string[] = [];
    const seenSlugs = new Set<string>();
    const slugFallbackNames: string[] = [];

    const addSlug = (rawSlug: string | null | undefined) => {
      if (!rawSlug) return;
      const clean = rawSlug.trim();
      if (!clean || seenSlugs.has(clean)) return;
      seenSlugs.add(clean);
      cardSlugs.push(clean);
      const derived = playerNameFromSlug(clean);
      if (derived) slugFallbackNames.push(derived);
    };

    const cardLinks = box.querySelectorAll('a[href*="/cards/"]');
    for (let i = 0; i < cardLinks.length; i += 1) {
      const href = cardLinks[i]?.getAttribute("href") ?? "";
      const m = href.match(/\/cards\/([^/?#]+)/i);
      if (m?.[1]) addSlug(m[1]);
    }

    const dataSlugEls = box.querySelectorAll("[data-card-slug]");
    for (let i = 0; i < dataSlugEls.length; i += 1) {
      addSlug(dataSlugEls[i]?.getAttribute("data-card-slug"));
    }

    const imgEls = box.querySelectorAll("img[src]");
    for (let i = 0; i < imgEls.length; i += 1) {
      const src = imgEls[i]?.getAttribute("src") ?? "";
      const m = src.match(CARD_ASSET_SLUG_RE);
      if (m?.[1]) addSlug(m[1]);
    }

    const playerNames: string[] = [];
    const seenNameKeys = new Set<string>();
    const pushPlayerName = (raw: string | null | undefined) => {
      if (!raw) return;
      const cleaned = raw.replace(/\s+/g, " ").trim();
      if (!cleaned || isNoisePhrase(cleaned)) return;
      const formatted = formatDisplayPlayerName(cleaned);
      const key = normalizeNameForMatch(formatted);
      if (!key || seenNameKeys.has(key)) return;
      seenNameKeys.add(key);
      playerNames.push(formatted);
    };

    const slots = isolateCardSlots(box);
    if (slots.length > 0) {
      for (const slot of slots) {
        const slotNames = extractSlotNames(slot);
        if (slotNames.length === 1) {
          pushPlayerName(slotNames[0]);
        } else if (slotNames.length > 1) {
          if (slots.length < 5 || isMultiCardContainer(slot)) {
            for (const name of slotNames) {
              if (playerNames.length >= 5) break;
              pushPlayerName(name);
            }
          } else {
            pushPlayerName(slotNames[0]);
          }
        }
      }
    }

    if (playerNames.length < 5) {
      const boxLinks = box.querySelectorAll('a[href*="/players/"]');
      for (let i = 0; i < boxLinks.length; i += 1) {
        const txt = (boxLinks[i]?.textContent ?? "").replace(/\s+/g, " ").trim();
        if (!isNoiseWordOrToken(txt) && !isNoisePhrase(txt)) {
          pushPlayerName(txt);
        }
      }
    }

    if (playerNames.length < 5) {
      const boxImgs = box.querySelectorAll('img[alt], [role="img"][aria-label]');
      for (let i = 0; i < boxImgs.length; i += 1) {
        const el = boxImgs[i];
        if (!el) continue;
        const raw = el.getAttribute("alt") ?? el.getAttribute("aria-label") ?? "";
        pushPlayerName(cleanAltOrAriaPlayerName(raw));
      }
    }

    if (playerNames.length === 0 && slots.length === 0) {
      const paired = pairStackedNameTokens(collectLeafTokens(box));
      for (const name of paired) {
        pushPlayerName(name);
      }
    }

    for (const fallback of slugFallbackNames) {
      if (playerNames.length >= 5) break;
      pushPlayerName(fallback);
    }

    // A real lineup shows at least 2 players; fewer means a menu, toast or empty shell.
    if (Math.max(cardSlugs.length, playerNames.length) < 2) {
      continue;
    }

    const slotSet = new Set<DomElementLike>(slots);
    const headerLines =
      slotSet.size > 0
        ? extractElementLines(box, slotSet).slice(0, 24)
        : extractElementLines(box).slice(0, 20);
    const headerTokens = headerLines.join(" ");
    const lowerHeader = headerTokens.toLowerCase();

    const contestKind: "arena" | "pro" =
      urlArena || /\barena\b/i.test(lowerHeader) ? "arena" : "pro";

    let seasonScope: "in_season" | "classic" | undefined;
    if (/\bin[\s-]*season\b/i.test(lowerHeader)) {
      seasonScope = "in_season";
    } else if (/\bclassic\b/i.test(lowerHeader)) {
      seasonScope = "classic";
    }

    let tier = "";
    if (/\bcontender\b/i.test(lowerHeader)) {
      tier = "Contender";
    } else if (/\bchampion\b/i.test(lowerHeader)) {
      tier = "Champion";
    } else if (/\buncapped\b/i.test(lowerHeader)) {
      tier = "Uncapped";
    } else if (/\bveterans?\b/i.test(lowerHeader)) {
      tier = "Veterans";
    } else if (/\bu23\b|under\s*23/i.test(lowerHeader)) {
      tier = "U23";
    } else if (/\bdaily\b/i.test(lowerHeader)) {
      tier = "Daily";
    }

    const slashStarMatch = headerTokens.match(
      /(?:\d{1,2}\s*(?:★|stars?)?\s*\/\s*)(\d{1,2})\s*(?:★|stars?)/i,
    );
    const starMatch =
      slashStarMatch ?? headerTokens.match(/(\d{1,2})\s*(?:★|stars?)/i);
    const starCap = starMatch ? Number(starMatch[1]) : null;

    const compParts: string[] = [];
    if (contestKind === "arena") compParts.push("Arena");
    if (seasonScope === "in_season") compParts.push("In-Season");
    else if (seasonScope === "classic") compParts.push("Classic");
    if (tier) compParts.push(tier);

    let leaderboardName =
      compParts.length > 0 ? compParts.join(" ") : "Sorare Pro Lineup";
    let leaderboardSlug = leaderboardName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
    let finalContestKind = contestKind;
    let finalSeasonScope = seasonScope;
    let finalStarCap = starCap;

    // Sorare's own leaderboard slug (e.g. nba_limited_in_season_contender) beats page heuristics:
    // the /nba/lineups/arena/<gw> page also lists Pro Classic & In-Season lineups.
    if (sorareRef) {
      const info = describeSorareLeaderboardSlug(sorareRef.leaderboardSlug);
      leaderboardSlug = sorareRef.leaderboardSlug;
      leaderboardName = info.label;
      finalContestKind = info.isRoom ? "arena" : "pro";
      finalSeasonScope = info.seasonScope ?? seasonScope;
      finalStarCap = starCap ?? info.starCap;
    }

    const lineupIndex = out.length + 1;
    const nameSig = [...cardSlugs, ...playerNames.slice(0, 5)].join("|").slice(0, 80);

    out.push({
      id: sorareRef?.lineupId
        ? `dom-${sorareRef.lineupId}`
        : `dom-${leaderboardSlug}-${lineupIndex}-${nameSig.length}`,
      name: `${leaderboardName} #${lineupIndex}`,
      leaderboardSlug,
      leaderboardName,
      draft: false,
      cardSlugs: cardSlugs.slice(0, 5),
      playerNames: playerNames.slice(0, 5),
      captainCardSlug: null,
      source: "dom",
      contestKind: finalContestKind,
      seasonScope: finalSeasonScope,
      starCap: finalStarCap,
      fixtureSlug: sorareRef?.fixtureSlug ?? fixtureSlug,
      lineupIndex,
      expectedCardCount: 5,
      sorareLineupId: sorareRef?.lineupId ?? null,
    });
  }

  return out;
}

/**
 * Parses locale-formatted fiat / ETH numbers (e.g. "1,234.56", "1.234,56", "1 234,56", "1,200", "0.005").
 */
export function parseWalletAmount(raw: string): number | null {
  const compact = raw.replace(/[\s\u00a0\u202f]+/g, "");
  if (!compact || !/^[\d.,]+$/.test(compact)) return null;

  const hasComma = compact.includes(",");
  const hasDot = compact.includes(".");
  let normalized = compact;

  if (hasComma && hasDot) {
    // Whichever separator appears last is the decimal point; the other is thousands grouping.
    const lastComma = compact.lastIndexOf(",");
    const lastDot = compact.lastIndexOf(".");
    normalized =
      lastComma > lastDot
        ? compact.replace(/\./g, "").replace(",", ".")
        : compact.replace(/,/g, "");
  } else if (hasComma) {
    const parts = compact.split(",");
    const isThousands =
      parts.length > 2
        ? parts.slice(1).every((p) => p.length === 3)
        : parts[0].length >= 1 && parts[0].length <= 3 && parts[1].length === 3;
    normalized = isThousands ? compact.replace(/,/g, "") : compact.replace(",", ".");
  } else if (hasDot) {
    const parts = compact.split(".");
    if (parts.length > 2 && parts.slice(1).every((p) => p.length === 3)) {
      normalized = compact.replace(/\./g, "");
    }
  }

  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Parses a Sorare sidebar wallet button's text into fiat cash or ETH balance. */
export function parseWalletButtonText(text: string): {
  cashAmount?: number;
  cashSymbol?: string;
  ethAmount?: number;
} | null {
  const clean = text.replace(/[\u00a0\u202f]/g, " ").trim();
  if (!clean) return null;

  const prefixFiat = clean.match(/^([€$£])\s*([\d\s.,]+)$/);
  if (prefixFiat) {
    const amt = parseWalletAmount(prefixFiat[2]);
    if (amt !== null) return { cashSymbol: prefixFiat[1], cashAmount: amt };
  }

  const suffixFiat = clean.match(/^([\d\s.,]+)\s*([€$£])$/);
  if (suffixFiat) {
    const amt = parseWalletAmount(suffixFiat[1]);
    if (amt !== null) return { cashSymbol: suffixFiat[2], cashAmount: amt };
  }

  const ethMatch = clean.match(/^([\d\s.,]+)\s*ETH$/i);
  if (ethMatch) {
    const amt = parseWalletAmount(ethMatch[1]);
    if (amt !== null) return { ethAmount: amt };
  }

  return null;
}

const RESERVED_CARD_ROUTE_SEGMENTS = new Set([
  "common",
  "limited",
  "rare",
  "super_rare",
  "super-rare",
  "unique",
  "all",
  "pro",
  "custom",
  "sets",
  "boost",
  "new",
  "sealed",
  "vault",
  "gallery",
  "cards",
  "players",
  "market",
  "auctions",
  "offers",
  "collection",
  "collections",
]);

export function isReservedCardRouteSegment(seg: string): boolean {
  return RESERVED_CARD_ROUTE_SEGMENTS.has(seg.trim().toLowerCase());
}

export function isValidContentCardSlug(slug: string): boolean {
  const clean = slug.trim().toLowerCase();
  if (!clean || clean.length > 140) return false;
  if (RESERVED_CARD_ROUTE_SEGMENTS.has(clean)) return false;
  return /^[a-z0-9][a-z0-9_-]*$/i.test(clean);
}

function isLikelyIndividualCardSlug(raw: string | null | undefined): string | null {
  const clean = (raw ?? "").trim().toLowerCase();
  if (!clean || clean.length > 140) return null;
  if (RESERVED_CARD_ROUTE_SEGMENTS.has(clean)) return null;
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(clean)) return null;
  // Real Sorare card slugs always contain a hyphen and at least one digit (e.g. player-2026-limited-42).
  if (!clean.includes("-") || !/\d/.test(clean)) return null;
  return clean;
}

/**
 * Extracts a player slug from a Sorare card/player href while ignoring bare rarity route
 * segments like `/nba/my-cards/cards/limited`.
 */
export function extractPlayerSlugFromHref(href: string): string | null {
  const queryMatch = href.match(
    /[?&](?:card|player)=([a-z0-9-]+?)(?:-\d{4}-(?:common|limited|rare|super_rare|unique)(?:-\d+)?)?(?:[&#]|$)/i,
  );
  if (queryMatch?.[1]) {
    const candidate = queryMatch[1].toLowerCase();
    if (!RESERVED_CARD_ROUTE_SEGMENTS.has(candidate)) return candidate;
  }
  const cardPathMatch = href.match(
    /\/(?:nba\/)?cards\/(?:(?:common|limited|rare|super[_-]rare|unique|pro|all)\/)?([a-z0-9-]+?)(?:-\d{4}-(?:common|limited|rare|super_rare|unique)(?:-\d+)?)?(?:[/?#]|$)/i,
  );
  if (cardPathMatch?.[1]) {
    const candidate = cardPathMatch[1].toLowerCase();
    if (!RESERVED_CARD_ROUTE_SEGMENTS.has(candidate)) return candidate;
  }
  const playerPathMatch = href.match(/\/(?:nba\/)?players\/([a-z0-9-]+)(?:[/?#]|$)/i);
  if (playerPathMatch?.[1]) {
    const candidate = playerPathMatch[1].toLowerCase();
    if (!RESERVED_CARD_ROUTE_SEGMENTS.has(candidate)) return candidate;
  }
  return null;
}

function extractCardSlugFromSingleHref(rawHref: string): string | null {
  // Always inspect explicit ?card=<slug> query parameter BEFORE /cards/<seg> path segments
  // because Sorare gallery URLs use `/nba/my-cards/cards/limited?card=<card-slug>`.
  const queryMatch = rawHref.match(/[?&]card=([^&#]+)/i);
  if (queryMatch?.[1]) {
    let decoded = queryMatch[1];
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // Keep raw value if malformed percent-encoding
    }
    const fromQuery = isLikelyIndividualCardSlug(decoded);
    if (fromQuery) return fromQuery;
  }

  const pathMatch = rawHref.match(
    /\/(?:nba\/)?cards\/(?:(?:common|limited|rare|super[_-]rare|unique|pro|all)\/)?([a-z0-9_-]+)/i,
  );
  const fromPath = isLikelyIndividualCardSlug(pathMatch?.[1]);
  if (fromPath) return fromPath;

  return null;
}

export interface CardSlugExtractionCandidates {
  dataCardSlug?: string | null;
  nestedHrefs?: string[];
  imgSrcs?: string[];
  tileText?: string | null;
  playerSlug?: string | null;
  rarity?: string | null;
  ownedCardSlugs?: string[];
}

/**
 * Extracts an individual Sorare card slug for a gallery/market tile, never returning bare
 * route keywords such as `"limited"` or `"rare"`.
 */
export function extractCardSlugFromTextOrHref(
  href: string,
  candidates?: CardSlugExtractionCandidates,
): string | null {
  const direct = extractCardSlugFromSingleHref(href);
  if (direct) return direct;

  const fromDataAttr = isLikelyIndividualCardSlug(candidates?.dataCardSlug);
  if (fromDataAttr) return fromDataAttr;

  if (candidates?.nestedHrefs) {
    for (const nh of candidates.nestedHrefs) {
      const matched = extractCardSlugFromSingleHref(nh);
      if (matched) return matched;
    }
  }

  if (candidates?.imgSrcs) {
    for (const src of candidates.imgSrcs) {
      const im = src.match(
        /([a-z0-9-]+-\d{4}-(?:common|limited|rare|super_rare|unique)-\d+)/i,
      );
      const fromImg = isLikelyIndividualCardSlug(im?.[1]);
      if (fromImg) return fromImg;
    }
  }

  // Last-resort disambiguation from the manager's known owned slugs when the tile only links to a player.
  const playerSlug = candidates?.playerSlug?.trim().toLowerCase();
  const rarity = candidates?.rarity?.trim().toLowerCase();
  const owned = candidates?.ownedCardSlugs;
  if (playerSlug && owned && owned.length > 0) {
    const prefix = `${playerSlug}-`;
    const matches = owned
      .map((s) => s.trim().toLowerCase())
      .filter((s) => {
        if (!s.startsWith(prefix)) return false;
        if (rarity && !s.includes(`-${rarity}-`)) return false;
        return Boolean(isLikelyIndividualCardSlug(s));
      });
    if (matches.length === 1) return matches[0];
    if (matches.length > 1 && candidates?.tileText) {
      const serialMatch =
        candidates.tileText.match(/#\s*(\d{1,5})\b/) ??
        candidates.tileText.match(/\b(\d{1,5})\s*\/\s*\d{2,5}\b/);
      if (serialMatch?.[1]) {
        const serialMatches = matches.filter((s) => s.endsWith(`-${serialMatch[1]}`));
        if (serialMatches.length === 1) return serialMatches[0];
      }
    }
  }

  return null;
}

export interface RectBoxLike {
  left: number;
  right: number;
  top: number;
  bottom: number;
  height?: number;
}

export interface TopBarDockPlacement {
  top: number;
  right: number;
  popoverTop: number;
  popoverRight: number;
  belowHeader?: boolean;
}

/**
 * Finds a clean, non-overlapping top-bar slot for the quick launcher to the left of Sorare's
 * top-right utility buttons (shopping cart, notifications, wallet, avatar) while maintaining
 * breathing space from left/center navigation items. When a narrow viewport leaves no gap in
 * the header bar itself, drops cleanly below the header so it never overlaps the cart or nav.
 */
export function computeTopBarDockPlacement(params: {
  viewportWidth: number;
  headerRect: RectBoxLike | null;
  obstacles: RectBoxLike[];
  launcherWidth: number;
  launcherHeight: number;
  gapPx?: number;
}): TopBarDockPlacement {
  const vw = Math.max(320, Math.round(params.viewportWidth || 1280));
  const w = Math.max(40, Math.round(params.launcherWidth || 148));
  const h = Math.max(28, Math.round(params.launcherHeight || 38));
  const gap = Math.max(8, Math.round(params.gapPx ?? 14));
  const edgePad = 12;

  const validObstacles = params.obstacles
    .filter((o) => {
      const ow = o.right - o.left;
      const oh = o.bottom - o.top;
      return (
        Number.isFinite(o.left) &&
        Number.isFinite(o.right) &&
        ow >= 12 &&
        ow <= vw * 0.52 &&
        oh >= 12 &&
        oh <= 84 &&
        o.right > 0 &&
        o.left < vw
      );
    })
    .map((o) => ({
      left: Math.max(0, o.left),
      right: Math.min(vw, o.right),
      top: o.top,
      bottom: o.bottom,
      centerY: (o.top + o.bottom) / 2,
    }));

  // Vertically center with actual top-bar buttons when available, else header box.
  let centerY = 28;
  let headerBottom = 64;
  if (
    params.headerRect &&
    params.headerRect.bottom > params.headerRect.top &&
    params.headerRect.bottom - params.headerRect.top <= 104
  ) {
    centerY = (params.headerRect.top + params.headerRect.bottom) / 2;
    headerBottom = Math.round(params.headerRect.bottom);
  }
  if (validObstacles.length > 0) {
    const ys = validObstacles.map((o) => o.centerY).sort((a, b) => a - b);
    centerY = ys[Math.floor(ys.length / 2)];
    const maxObsBottom = Math.max(...validObstacles.map((o) => o.bottom));
    headerBottom = Math.max(headerBottom, Math.round(maxObsBottom + 6));
  }
  let top = Math.max(4, Math.round(centerY - h / 2));
  let belowHeader = false;

  // Merge overlapping or tightly grouped horizontal controls (flex gaps up to 24px keep
  // Cart + Notifications + Wallet + Profile in one unified right-side utility cluster).
  const sorted = [...validObstacles].sort((a, b) => a.left - b.left);
  const clusters: Array<{ left: number; right: number }> = [];
  for (const o of sorted) {
    const prev = clusters[clusters.length - 1];
    if (prev && o.left <= prev.right + 24) {
      prev.right = Math.max(prev.right, o.right);
    } else {
      clusters.push({ left: o.left, right: o.right });
    }
  }

  let right: number;
  if (clusters.length === 0) {
    // Fallback well clear of typical profile + wallet + bell + shopping cart width (~260px).
    right = Math.min(Math.max(edgePad, vw - w - edgePad), 270);
  } else {
    // Build all free horizontal gaps between clusters within [edgePad, vw - edgePad].
    const freeGaps: Array<{ start: number; end: number; boundedRightByObstacle: boolean }> = [];
    let cursor = edgePad;
    for (const c of clusters) {
      if (c.left > cursor) {
        freeGaps.push({
          start: cursor,
          end: c.left,
          boundedRightByObstacle: true,
        });
      }
      cursor = Math.max(cursor, c.right);
    }
    if (vw - edgePad > cursor) {
      freeGaps.push({
        start: cursor,
        end: vw - edgePad,
        boundedRightByObstacle: false,
      });
    }

    // Prefer the rightmost free gap directly to the left of a right-side cluster that fits w + 2*gap.
    const idealGap = [...freeGaps]
      .reverse()
      .find((g) => g.boundedRightByObstacle && g.end - g.start >= w + gap * 2);

    if (idealGap) {
      const desiredRightEdge = idealGap.end - gap;
      right = Math.round(vw - desiredRightEdge);
    } else {
      // Next best: any free gap (with >= 4px clearance on both sides) to the left of the right cluster, widest first.
      const leftSideGaps = freeGaps
        .filter((g) => g.boundedRightByObstacle && g.end - g.start >= w + 8)
        .sort((a, b) => b.end - b.start - (a.end - a.start));
      if (leftSideGaps.length > 0) {
        const chosen = leftSideGaps[0];
        const pad = Math.min(gap, Math.floor((chosen.end - chosen.start - w) / 2));
        right = Math.round(vw - (chosen.end - pad));
      } else {
        // Header is packed at this viewport width: drop cleanly just below the header bar
        // so the launcher NEVER sits on top of the shopping cart or navigation buttons.
        belowHeader = true;
        top = Math.min(120, Math.max(headerBottom + 6, top + h + 8));
        right = edgePad;
      }
    }

    const maxRight = Math.max(edgePad, vw - w - edgePad);
    right = Math.max(edgePad, Math.min(right, maxRight));
  }

  const popoverTop = top + h + 8;
  const popoverRight = Math.max(edgePad, Math.min(right, Math.max(edgePad, vw - 310)));
  return { top, right, popoverTop, popoverRight, belowHeader };
}

/**
 * Computes the single-line hover scale factor so an overflowing card overlay pill scales
 * down cleanly inside its safe left zone without ever crossing into right-side hover buttons
 * or OUT/GTD badges.
 */
export function computeOverlayPillFitScale(
  naturalWidth: number,
  safeWidth: number,
  minScale = 0.74,
): number {
  if (
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(safeWidth) ||
    naturalWidth <= 0 ||
    safeWidth <= 0 ||
    naturalWidth <= safeWidth
  ) {
    return 1;
  }
  const raw = safeWidth / naturalWidth;
  return Math.max(minScale, Math.min(1, Math.round(raw * 1000) / 1000));
}

/** Shared CSS rules for gallery overlay pills (downward multi-line wrap on hover, never shrinking) and tag popovers. */
export const CARD_OVERLAY_STYLES_CSS = `
      .jamassist-card-overlay-pill {
        white-space: nowrap !important;
        overflow: hidden;
        text-overflow: ellipsis;
        border-radius: 10px;
        max-width: var(--jam-safe-w, calc(100% - 62px));
        will-change: max-height, padding;
      }
      .jamassist-card-overlay-host:hover > .jamassist-card-overlay-pill,
      .jamassist-card-overlay-pill:hover {
        white-space: normal !important;
        overflow: visible !important;
        text-overflow: clip !important;
        word-break: break-word;
        overflow-wrap: anywhere;
        line-height: 1.28 !important;
        padding: 3.5px 7.5px !important;
        max-width: var(--jam-safe-w, calc(100% - 62px)) !important;
        transform: none !important;
        z-index: 34 !important;
      }
      .jamassist-card-tag-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;
        backdrop-filter: blur(10px) saturate(140%);
        -webkit-backdrop-filter: blur(10px) saturate(140%);
      }
      .jamassist-card-tag-btn:hover {
        filter: brightness(1.14);
      }
      .jamassist-card-tag-btn:focus-visible,
      .jamassist-tag-opt:focus-visible,
      .jamassist-tag-clear:focus-visible {
        outline: 2px solid #38bdf8;
        outline-offset: 1px;
      }
      .jamassist-tag-opt {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        width: 100%;
        padding: 4px 8px;
        border-radius: 7px;
        border: 1px solid transparent;
        background: transparent;
        font-size: 10.5px;
        font-weight: 600;
        cursor: pointer;
        text-align: left;
        transition: background-color 130ms ease, border-color 130ms ease, color 130ms ease;
      }
      .jamassist-tag-opt:hover:not([data-active="true"]) {
        background: rgba(255, 255, 255, 0.09);
        color: #ffffff !important;
      }
      .jamassist-tag-clear {
        width: 100%;
        margin-top: 3px;
        padding: 4px 8px;
        border: none;
        border-top: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 0 0 6px 6px;
        background: transparent;
        color: #fda4af;
        font-size: 10px;
        font-weight: 600;
        text-align: left;
        cursor: pointer;
        transition: background-color 130ms ease;
      }
      .jamassist-tag-clear:hover {
        background: rgba(244, 63, 94, 0.16);
      }
      @media (prefers-reduced-motion: no-preference) {
        .jamassist-card-overlay-pill {
          transition:
            padding 160ms ease,
            box-shadow 160ms ease;
        }
        .jamassist-card-tag-btn {
          transition: filter 150ms ease, transform 150ms ease, border-color 150ms ease;
        }
        .jamassist-card-tag-btn:hover {
          transform: translateY(-1px);
        }
      }
    `;

/**
 * Pure safety gate for Set Semi-Auto Scrap selection:
 * Rejects Holo, Legendary, Mythic, Sealed, Vault, In-Lineup, and Locked tiles.
 * Rejects Shiny tiles unless `allowExcessShiny` is explicitly true.
 */
export function isSafeScrapTileMetadata(meta: {
  text: string;
  alt?: string;
  ariaLabel?: string;
  src?: string;
  href?: string;
  allowExcessShiny?: boolean;
}): boolean {
  const combined = `${meta.text} ${meta.alt ?? ""} ${meta.ariaLabel ?? ""} ${meta.src ?? ""} ${meta.href ?? ""}`.toLowerCase();
  if (
    /(?:^|[\s_-])(?:holo|holographic|legendary|mythic|full[\s_-]?art|prophecy|eclipse|four[\s_-]?suits|action[\s_-]?shot|variant(?:_\d+)?|special|foil|prism|sealed|vault|in[\s_-]?lineup|lineup|locked|submitted|confirm|cancel)(?:$|[\s_-])/.test(
      combined,
    ) ||
    /\+(?:1\d|2\d|3\d)\s*%/.test(combined)
  ) {
    return false;
  }
  if (!meta.allowExcessShiny && /\bshiny\b|_shiny_/.test(combined)) {
    return false;
  }
  return true;
}

/**
 * Strictly identifies a Set gallery toolbar "enter scrap selection mode" button label.
 * NEVER matches per-card "Select to scrap" buttons (which select a specific card!)
 * or confirmation buttons (e.g. "Confirm", "Scrap 5 cards", "Scrap for 250 Essence", "Yes").
 */
export function isScrapModeEntryButtonText(rawText: string): boolean {
  const clean = rawText.replace(/\s+/g, " ").trim().toLowerCase();
  if (!clean || clean.length > 26) return false;
  if (/\d/.test(clean)) return false;
  if (/\b(?:confirm|yes|submit|proceed|continue|essence|delete|burn|selected|ok|select)\b/.test(clean)) {
    return false;
  }
  return /^(?:scrap cards|scrap duplicates)$/.test(clean);
}

/**
 * Strictly identifies Sorare's batch/final Scrap confirmation button labels
 * (e.g. "Scrap", "Scrap 5 cards", "Scrap (3)", "Scrap for 250 Essence", "Confirm Scrap", "Scrap all").
 * Hard safety rule: our automation must NEVER click any element matching this predicate.
 */
export function isScrapConfirmationButtonText(rawText: string): boolean {
  const clean = rawText.replace(/\s+/g, " ").trim().toLowerCase();
  if (!clean || clean.length > 90) return false;
  if (clean === "scrap") return true;
  if (/\b(?:confirm|yes|submit|proceed|continue|delete|burn)\b/.test(clean)) return true;
  if (/\bscrap\s+(?:all|selected)\b/.test(clean)) return true;
  if (/\bscrap\s*\(\s*\d+\s*\)/.test(clean)) return true;
  if (/\bscrap\s+\d+\s+cards?\b/.test(clean)) return true;
  if (/\bscrap\s+(?:\d+\s+cards?\s+)?for\s+\+?\d+/.test(clean)) return true;
  if (/^scrap\s+\+?\d+(?:\s*(?:set\s+)?(?:essence|e))?$/.test(clean)) return true;
  return false;
}

/**
 * Strictly identifies a per-card button/menuitem label that selects ONE gallery card for scrapping.
 * NEVER matches bare "Scrap" or confirmation buttons (e.g. "Scrap 5 cards", "Confirm", "Scrap for 250 Essence")
 * or deselection/sell/list actions.
 */
export function isPerCardScrapSelectButtonText(
  rawText: string,
  inMultiSelectMode: boolean,
): boolean {
  const clean = rawText.replace(/\s+/g, " ").trim().toLowerCase();
  if (!clean || clean.length > 42) return false;
  if (isScrapConfirmationButtonText(clean)) return false;
  if (
    /\b(?:confirm|yes|submit|proceed|continue|delete|burn|selected|unselect|deselect|remove|cancel|clear|undo|list|sell|buy|trade|seal|boost|info|detail|view|open)\b/.test(
      clean,
    )
  ) {
    return false;
  }
  // Allow optional single-card "+45E" / "(+45 Essence)" suffix ONLY after an explicit select-to-scrap verb,
  // while still rejecting "Scrap for 250 Essence" or any multi-card count.
  const withoutPlusEssence = clean
    .replace(/\s*[•·|/-]?\s*\(?\s*\+\s*\d{1,4}\s*(?:set\s+)?(?:essence|e)\s*\)?$/, "")
    .trim();
  if (/\d/.test(withoutPlusEssence) || /\bessence\b/.test(withoutPlusEssence)) {
    return false;
  }
  if (
    /^(?:select to scrap|select for scrap|select for scrapping|add to scrap|scrap card|scrap this card)$/.test(
      withoutPlusEssence,
    )
  ) {
    return true;
  }
  if (inMultiSelectMode && /^(?:select|select card|pick|add)$/.test(withoutPlusEssence)) {
    return true;
  }
  return false;
}

/**
 * Detects Sorare's active multi-select scrap bar text (e.g. "Select Cards to scrap",
 * "1 selected", "3 cards selected", "Scrap (2)", "Scrap 2 cards", "Scrap for 45 Essence",
 * "Deselect all") proving the gallery is currently in scrap selection mode.
 */
export function isScrapSelectionBarText(rawText: string): boolean {
  const clean = rawText.replace(/\s+/g, " ").trim().toLowerCase();
  if (!clean || clean.length > 90) return false;
  return (
    clean === "select cards to scrap" ||
    /\b\d+\s+(?:cards?\s+)?selected\b/.test(clean) ||
    /\bscrap\s*\(\s*\d+\s*\)/.test(clean) ||
    /\bscrap\s+\d+\s+cards?\b/.test(clean) ||
    /\bscrap\s+(?:\d+\s+cards?\s+)?for\s+\+?\d+(?:\s*(?:set\s+)?(?:essence|e))?\b/.test(clean) ||
    /^scrap\s+\+?\d+(?:\s*(?:set\s+)?(?:essence|e))?$/.test(clean) ||
    /\b(?:deselect|unselect)\s+all\b/.test(clean) ||
    /\bclear\s+selection\b/.test(clean)
  );
}

/**
 * Matches Sorare's live Set selection-mode per-card footer button label: a purely numeric
 * Essence integer up to 5 digits (e.g. "5", "250", "790", "1,200") mapped to 1..20000.
 */
export function isScrapFooterEssenceButtonText(rawText: string): boolean {
  const clean = rawText.replace(/\s+/g, " ").trim();
  if (!/^[\d,\s]+$/.test(clean)) return false;
  const digits = clean.replace(/[\s,]+/g, "");
  if (!digits || digits.length > 5) return false;
  const n = Number(digits);
  return Number.isFinite(n) && n >= 1 && n <= 25_000;
}

/**
 * Classifies an ancestor container visited while checking whether a button sits inside
 * Sorare's floating bottom-middle Scrap confirmation bar:
 * - `"stop_grid"`: we exited the single card cell into a multi-card gallery/column wrapper.
 * - `"continue"`: this ancestor still wraps gallery card artwork (or isn't the sticky bar).
 * - `"confirm_bar"`: genuine sticky/fixed bar or iconX+Scrap bar with zero gallery cards inside.
 */
export function shouldTreatAncestorAsScrapConfirmBar(info: {
  hasCardArtwork: boolean;
  distinctCardsCount: number;
  position: string;
  hasIconXAndScrapSubmit: boolean;
  childElementCount: number;
  text: string;
}): "confirm_bar" | "stop_grid" | "continue" {
  if (info.distinctCardsCount > 1) return "stop_grid";
  if (info.hasCardArtwork) return "continue";
  if (info.position === "fixed" || info.position === "sticky") return "confirm_bar";
  if (info.hasIconXAndScrapSubmit) return "confirm_bar";
  if (
    info.childElementCount <= 8 &&
    info.text.length >= 6 &&
    info.text.length <= 90 &&
    isScrapSelectionBarText(info.text)
  ) {
    return "confirm_bar";
  }
  return "continue";
}

/**
 * Only hides unselected Set cards when at least 1 selected card and 1 unselected card
 * are visible on the current page, preventing a blank gallery when 0 selected cards match.
 */
export function shouldHideUnselectedScrapCards(
  selectedCount: number,
  unselectedCount: number,
): boolean {
  return selectedCount > 0 && unselectedCount > 0;
}

/**
 * True when the current Sorare URL is viewing an individual card detail page or `?card=` drawer,
 * where gallery-level "Select to scrap" controls do not exist.
 */
export function isCardDetailLocation(pathname: string, search: string): boolean {
  if (/\/nba\/cards\/[^/?#]+/i.test(pathname)) return true;
  if (/[?&]card=[^&]+/i.test(search)) return true;
  return false;
}

/**
 * Extracts a positive per-card Set Scrap Essence value from a card tile's text
 * (e.g. "+45 Essence", "70 Essence", "+110 E", "45E"). Returns null when none found.
 */
export function extractScrapEssenceFromTileText(text: string): number | null {
  if (!text) return null;
  const match =
    text.match(/\+?\s*(\d{1,4})\s*(?:set\s+)?essence\b/i) ??
    text.match(/\+\s*(\d{1,4})\s*e\b/i);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n >= 5 && n <= 5000 ? Math.round(n) : null;
}

/**
 * Extracts the highest positive percentage boost badge on a card tile (e.g. "+15%", "+12.5%")
 * so Lineup Auto-Apply prefers the highest-boost owned copy when multiple copies match.
 */
export function extractBoostBonusPctFromText(text: string): number {
  if (!text) return 0;
  let best = 0;
  const re = /\+\s*(\d{1,2}(?:\.\d)?)\s*%/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val > best && val <= 60) {
      best = val;
    }
  }
  return best;
}

/**
 * Returns true on Sorare routes showing the manager's OWN cards or lineups
 * (`/nba/my-cards`, `/nba/series/my-cards`, `/nba/play`, `/nba/series/play`, `/club/<own>`),
 * where a redundant "OWNED" pill obscures card art/stars and adds no new signal.
 * Market, Auctions, Collections, Craft, and other managers' clubs return false.
 */
export function isOwnCardsOrLineupsRoute(
  urlHref: string,
  ownUsername: string | null,
): boolean {
  const path = getPathname(urlHref).toLowerCase().replace(/\/+$/, "");
  if (!path) return false;
  if (
    path.includes("/market") ||
    path.includes("/auctions") ||
    path.includes("/collections") ||
    isCraftRoute(urlHref)
  ) {
    return false;
  }
  if (
    path.includes("/nba/my-cards") ||
    path.includes("/nba/series/my-cards") ||
    path.includes("/nba/series/cards") ||
    path === "/nba/play" ||
    path.startsWith("/nba/play/") ||
    path === "/nba/series/play" ||
    path.startsWith("/nba/series/play/") ||
    path.includes("/lineups") ||
    path.includes("/compose") ||
    path.includes("/training")
  ) {
    return true;
  }
  const visited = extractVisitedClubUsernameFromUrl(urlHref);
  if (visited && ownUsername && visited.toLowerCase() === ownUsername.trim().toLowerCase()) {
    return true;
  }
  return false;
}

function extractVisitedClubUsernameFromUrl(urlHref: string): string | null {
  const segs = getPathname(urlHref)
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
  for (let i = 0; i < segs.length; i += 1) {
    const s = segs[i]?.toLowerCase();
    if ((s === "club" || s === "u" || s === "gallery") && segs[i + 1]) {
      return segs[i + 1].toLowerCase();
    }
  }
  return null;
}

export interface ParsedCollectModalRow {
  questId: "draft-26" | "non-playoffs-26" | "playoffs-26" | "conf-finals-26" | "full-collection";
  label: string;
  current: number;
  target: number;
  rewardEssence?: number;
}

/**
 * Classifies one NBA League Collect modal row/card into its canonical quest id + progress.
 * Careful with descriptions that mention other quests (e.g. "did not qualify for the 26' NBA
 * Playoffs" in Non-Playoffs, and "(26' Conference Finals: excl.)" in 26' Playoffs).
 */
export function parseCollectQuestRowText(rawText: string): ParsedCollectModalRow | null {
  const clean = rawText.replace(/[\u00a0\s]+/g, " ").trim();
  if (!clean || clean.length > 320) return null;

  // Strip explanatory parentheticals/clauses that mention another tier's name.
  const headingWindow = clean
    .replace(/\([^)]*excl\.?[^)]*\)/gi, " ")
    .replace(/did not qualify for[^.]*\./gi, " ")
    .trim();

  let questId: ParsedCollectModalRow["questId"] | null = null;
  let label = "";
  if (/\bdraft\s*\d{2}['’]?\b/i.test(headingWindow)) {
    questId = "draft-26";
    label = QUEST_LABEL.draft;
  } else if (/\b(?:\d{2}['’]?\s*)?non[\s-]*playoffs(?:\s*teams)?\b/i.test(headingWindow)) {
    questId = "non-playoffs-26";
    label = QUEST_LABEL.nonPlayoffs;
  } else if (/\b(?:\d{2}['’]?\s*)?conf(?:erence)?\s*finals\b/i.test(headingWindow)) {
    questId = "conf-finals-26";
    label = QUEST_LABEL.confFinals;
  } else if (/\b\d{2}['’]?\s*playoffs\b/i.test(headingWindow)) {
    questId = "playoffs-26";
    label = QUEST_LABEL.playoffs;
  } else if (/\bfull\s*collection\b/i.test(headingWindow)) {
    questId = "full-collection";
    label = "Full Collection";
  }
  if (!questId) return null;

  // Match progress fraction `16 / 18` or `20/35`, avoiding false date/year tokens.
  const fracMatch = clean.match(/\b(\d{1,3})\s*\/\s*(\d{1,3})\b/);
  if (!fracMatch) return null;
  const current = Number(fracMatch[1]);
  const target = Number(fracMatch[2]);
  if (!Number.isFinite(current) || !Number.isFinite(target) || target <= 0 || current < 0 || current > 500) {
    return null;
  }

  // Optional trailing Essence reward badge (e.g. `500`, `1,000`, `2,000`).
  const afterFrac = clean.slice((fracMatch.index ?? 0) + fracMatch[0].length);
  const rewardMatch = afterFrac.match(/\b(\d{1,2},?\d{3}|\d{3})\b/);
  const rewardRaw = rewardMatch ? Number(rewardMatch[1].replace(/,/g, "")) : NaN;
  const rewardEssence =
    Number.isFinite(rewardRaw) && rewardRaw >= 100 && rewardRaw <= 25_000
      ? rewardRaw
      : undefined;

  return {
    questId,
    label,
    current,
    target,
    ...(rewardEssence !== undefined ? { rewardEssence } : {}),
  };
}

/** Normalizes a card edition label or slug into Sorare's edition tier token. */
export function extractEditionTierFromString(
  raw?: string | null,
): "legendary" | "holo" | "shiny" | "standard" | "" {
  const clean = (raw ?? "").trim().toLowerCase();
  if (!clean) return "";
  if (clean.includes("legendary") || clean.includes("mythic")) return "legendary";
  if (clean.includes("holo")) return "holo";
  if (clean.includes("shiny")) return "shiny";
  if (clean.includes("standard")) return "standard";
  return "";
}

/** True when an input belongs to global site search/header nav rather than a lineup picker drawer. */
export function isGlobalSiteSearchInput(
  inHeaderOrNav: boolean,
  ariaOrPlaceholder: string,
): boolean {
  if (inHeaderOrNav) return true;
  const clean = ariaOrPlaceholder.trim().toLowerCase();
  return /search sorare|search managers|search market|global search/.test(clean);
}

/**
 * Picks the best clickable inner button/element inside a matched card tile wrapper,
 * preferring Sorare's artwork <button> and avoiding navigation links (<a>),
 * footer stats triggers, Rotowire dialogs, and small info/tag/favorite icons.
 */
export function pickCardClickTarget(
  candidates: ReadonlyArray<{
    tagName: string;
    text: string;
    width: number;
    height: number;
    isJamAssist: boolean;
    href?: string | null;
    isDialogTrigger?: boolean;
    isFooterStats?: boolean;
    hasCardMedia?: boolean;
  }>,
): number {
  let bestIdx = -1;
  let bestScore = -1;
  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    if (c.isJamAssist) continue;
    if (c.isDialogTrigger || c.isFooterStats) continue;
    const tag = c.tagName.toUpperCase();
    // Never follow card detail links (<a href="/nba/cards/...">) when selecting a lineup card.
    if (tag === "A" && c.href && /\/cards\//i.test(c.href)) continue;
    if (c.width < 32 || c.height < 28) continue;
    const txt = c.text.trim().toLowerCase();
    if (/^(?:info|details|close|favorite|heart|bookmark|tag|keep|sell|core|trade|×|x)$/.test(txt)) {
      continue;
    }
    const isButton = tag === "BUTTON" || tag === "DIV" || tag === "SPAN";
    const selectBoost = /\b(?:select|pick|choose|add|place)\b/.test(txt) ? 50_000 : 0;
    const mediaBoost = c.hasCardMedia && tag === "BUTTON" ? 60_000 : 0;
    const tagBonus = tag === "BUTTON" ? 20_000 : isButton ? 10_000 : 0;
    const score = tagBonus + selectBoost + mediaBoost + c.width * c.height;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

const HUD_CRAFT_CHEST_LABELS: Record<CraftChestRarity, string> = {
  limited: "Limited",
  rare: "Rare",
  super_rare: "Super Rare",
  unique: "Unique",
  common: "Set",
};

const HUD_CRAFT_CHEST_ORDER: readonly CraftChestRarity[] = [
  "limited",
  "rare",
  "super_rare",
  "unique",
  "common",
];

/** Formats remaining duration cleanly for the on-page Live Craft HUD ("2d 4h", "3h 05m", "25m 10s", "45s"). */
export function formatHudCraftDuration(ms: number): string {
  const safe = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const days = Math.floor(safe / 86_400);
  const hours = Math.floor((safe % 86_400) / 3_600);
  const minutes = Math.floor((safe % 3_600) / 60);
  const seconds = safe % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

/** Formats a promotional craft event or CardSet expiry into a live HUD countdown status + label. */
export function formatHudCraftEventCountdown(
  event: Pick<LiveCraftPromoEvent, "startDate" | "endDate">,
  nowMs: number,
): {
  status: "upcoming" | "active" | "ended" | "ongoing";
  label: string | null;
  remainingMs: number | null;
} {
  const startMs = event.startDate ? Date.parse(event.startDate) : NaN;
  const endMs = event.endDate ? Date.parse(event.endDate) : NaN;
  if (Number.isFinite(endMs) && endMs <= nowMs) {
    return { status: "ended", label: null, remainingMs: 0 };
  }
  if (Number.isFinite(startMs) && startMs > nowMs) {
    const rem = startMs - nowMs;
    return { status: "upcoming", label: `Starts in ${formatHudCraftDuration(rem)}`, remainingMs: rem };
  }
  if (Number.isFinite(endMs) && endMs > nowMs) {
    const rem = endMs - nowMs;
    return { status: "active", label: `${formatHudCraftDuration(rem)} left`, remainingMs: rem };
  }
  return { status: "ongoing", label: "Active", remainingMs: null };
}

/** Splits promo events into matching events for `rarity` vs rarity-specific events on other rarities. */
export function getHudCraftEventsForRarity(
  snapshot: LiveCraftSnapshot | null,
  rarity: CraftChestRarity,
  nowMs: number,
): {
  matchingEvents: LiveCraftPromoEvent[];
  otherRarityEvents: Array<{ event: LiveCraftPromoEvent; rarities: CraftChestRarity[] }>;
} {
  const rawList: LiveCraftPromoEvent[] =
    snapshot?.promoEvents && snapshot.promoEvents.length > 0
      ? snapshot.promoEvents
      : snapshot?.promoEvent
        ? [snapshot.promoEvent]
        : [];
  const matchingEvents: LiveCraftPromoEvent[] = [];
  const otherRarityEvents: Array<{ event: LiveCraftPromoEvent; rarities: CraftChestRarity[] }> = [];
  for (const ev of rawList) {
    if (formatHudCraftEventCountdown(ev, nowMs).status === "ended") continue;
    if (!ev.rarities || ev.rarities === "all" || ev.rarities.includes(rarity)) {
      matchingEvents.push(ev);
    } else if (ev.rarities.length > 0) {
      otherRarityEvents.push({ event: ev, rarities: ev.rarities });
    }
  }
  const sortEvents = (a: LiveCraftPromoEvent, b: LiveCraftPromoEvent): number => {
    const ca = formatHudCraftEventCountdown(a, nowMs);
    const cb = formatHudCraftEventCountdown(b, nowMs);
    const aUp = ca.status === "upcoming";
    const bUp = cb.status === "upcoming";
    if (aUp !== bUp) return aUp ? 1 : -1;
    return (ca.remainingMs ?? Number.MAX_SAFE_INTEGER) - (cb.remainingMs ?? Number.MAX_SAFE_INTEGER);
  };
  matchingEvents.sort(sortEvents);
  otherRarityEvents.sort((a, b) => sortEvents(a.event, b.event));
  return { matchingEvents, otherRarityEvents };
}

export interface HudOtherRarityHighlight {
  rarity: CraftChestRarity;
  label: string;
  balance: number | null;
  eventLabel: string | null;
  countdownLabel: string | null;
}

/** Builds compact other-Essence highlights (balances, rarity-specific events, Set expiry timers) for the HUD. */
export function getHudOtherRarityHighlights(
  snapshot: LiveCraftSnapshot | null,
  activeRarity: Rarity,
  nowMs: number,
): HudOtherRarityHighlight[] {
  if (!snapshot) return [];
  const chests = snapshot.chestsByRarity ?? {};
  const { otherRarityEvents } = getHudCraftEventsForRarity(snapshot, activeRarity, nowMs);
  const out: HudOtherRarityHighlight[] = [];
  for (const r of HUD_CRAFT_CHEST_ORDER) {
    if (r === activeRarity) continue;
    const chest = chests[r] ?? null;
    const rarityEvent = otherRarityEvents.find((e) => e.rarities.includes(r))?.event ?? null;
    const setCd = chest?.cardSetEndDate
      ? formatHudCraftEventCountdown({ endDate: chest.cardSetEndDate }, nowMs)
      : null;
    const activeSetTimer = setCd && setCd.status === "active" ? setCd.label : null;
    const eventCd = rarityEvent ? formatHudCraftEventCountdown(rarityEvent, nowMs) : null;
    const balance = chest?.balance ?? null;
    if (!rarityEvent && !activeSetTimer && (balance === null || balance <= 0)) continue;
    out.push({
      rarity: r,
      label:
        r === "common" && chest?.cardSetName
          ? `Set (${chest.cardSetName})`
          : HUD_CRAFT_CHEST_LABELS[r],
      balance,
      eventLabel: rarityEvent ? (rarityEvent.name || rarityEvent.title || rarityEvent.slug) : null,
      countdownLabel: eventCd?.label ?? activeSetTimer ?? null,
    });
  }
  return out;
}

export interface LiveCraftHudMetaView {
  displayEssenceBalance: number | null;
  activeChestThresholdCount: number | null;
  matchingEvents: Array<{
    slug: string;
    label: string;
    description: string | null;
    hasTimer: boolean;
  }>;
  otherHighlights: HudOtherRarityHighlight[];
  rarityExtraClues: LiveCraftExtraClue[];
  hasLiveTimer: boolean;
  reshuffleEventLabel: string;
}

/** Pure view-model builder for the on-page Live Craft Advisor HUD meta strip & event copy. */
export function buildLiveCraftHudMetaView(
  snapshot: LiveCraftSnapshot | null,
  activeRarity: Rarity,
  nowMs: number,
): LiveCraftHudMetaView {
  const activeChest = snapshot?.chestsByRarity?.[activeRarity] ?? null;
  const displayEssenceBalance =
    activeChest?.balance ??
    (snapshot && snapshot.rarity === activeRarity ? snapshot.essenceBalance : null);
  const { matchingEvents: rawEvents } = getHudCraftEventsForRarity(snapshot, activeRarity, nowMs);
  const matchingEvents = rawEvents.map((ev) => {
    const cd = formatHudCraftEventCountdown(ev, nowMs);
    const evName = ev.name || ev.title || ev.slug;
    return {
      slug: ev.slug,
      label: cd.label ? `${evName} • ${cd.label}` : evName,
      description: ev.description ?? null,
      hasTimer: Boolean(ev.endDate || ev.startDate),
    };
  });
  const otherHighlights = getHudOtherRarityHighlights(snapshot, activeRarity, nowMs);
  const rarityExtraClues = (snapshot?.extraClues ?? []).filter((ec) => ec.rarity === activeRarity);
  const hasLiveTimer =
    matchingEvents.some((ev) => ev.hasTimer) ||
    otherHighlights.some((h) => Boolean(h.countdownLabel));

  const primaryEv = rawEvents[0];
  const primaryName = primaryEv ? (primaryEv.name || primaryEv.title || "").trim() : "";
  const reshuffleEventLabel = primaryName
    ? /shuffle/i.test(primaryName)
      ? primaryName
      : `${primaryName} Reshuffle`
    : "Reshuffle";

  return {
    displayEssenceBalance,
    activeChestThresholdCount: activeChest?.thresholdCount ?? null,
    matchingEvents,
    otherHighlights,
    rarityExtraClues,
    hasLiveTimer,
    reshuffleEventLabel,
  };
}

/** Formats the post-pick Refund + Event Reshuffle summary line for the Live Craft HUD. */
export function formatHudPostPickVerdictLine(
  pp: LiveCraftPostPickSummary,
  currency: "USD" | "EUR",
  reshuffleEventLabel: string,
): string {
  const fmtMoney = (cents: number | null): string => {
    if (cents === null || !Number.isFinite(cents)) return "--";
    const sym = currency === "EUR" ? "€" : "$";
    const sign = cents < 0 ? "-" : "";
    const abs = Math.abs(cents) / 100;
    return `${sign}${sym}${abs >= 100 ? abs.toFixed(0) : abs.toFixed(2)}`;
  };
  const refundPrefix = `${pp.refundPct}% Refund (+${pp.refundEssence}E)`;
  if (pp.primaryActionLabel && pp.primaryActionReason) {
    return `${pp.primaryActionLabel} (${refundPrefix}): ${pp.primaryActionReason}`;
  }
  const refundTxt =
    pp.refundVerdict === "REFUND"
      ? `${refundPrefix}: REFUND (floor ${fmtMoney(pp.pickedFloorCents)} < ${fmtMoney(pp.refundBreakEvenCents)})`
      : pp.refundVerdict === "KEEP"
        ? `${refundPrefix}: KEEP (floor ${fmtMoney(pp.pickedFloorCents)} >= ${fmtMoney(pp.refundBreakEvenCents)})`
        : `${refundPrefix}: Price cards in Side Panel for exact break-even.`;
  const shufTxt =
    pp.reshuffleVerdict === "SHUFFLE"
      ? `${reshuffleEventLabel}: SHUFFLE (+${fmtMoney(pp.reshuffleNetGainCents)} EV, ${pp.reshuffleBetterChancePct ?? 0}% beat)`
      : pp.reshuffleVerdict === "KEEP"
        ? `${reshuffleEventLabel}: KEEP (${fmtMoney(pp.reshuffleNetGainCents)} net vs ${pp.boardCount}-card avg ${fmtMoney(pp.boardAvgFloorCents)})`
        : pp.reshuffleVerdict === "UNAVAILABLE"
          ? `${reshuffleEventLabel}: Already used on this draw.`
          : `${reshuffleEventLabel}: Price board cards in Side Panel for Shuffle EV.`;
  return `${refundTxt} | ${shufTxt}`;
}

/**
 * Extracts Sorare's canonical `cardsamplepicture/<UUID>` (or fallback `tinified-<hash>`)
 * from any `img[src]`, `video[poster]`, `video.style.mask`, CSS `--mask-shape`, or API `pictureUrl`.
 */
export function extractCardSamplePictureUuid(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const picMatch = raw.match(/cardsamplepicture\/([0-9a-f-]{8,})/i);
  if (picMatch?.[1]) return picMatch[1].toLowerCase();
  const cardMatch = raw.match(/\/card\/([0-9a-f-]{8,})/i);
  if (cardMatch?.[1]) return cardMatch[1].toLowerCase();
  const tinifiedMatch = raw.match(/\/picture\/(tinified-[0-9a-f]{8,})/i);
  if (tinifiedMatch?.[1]) return tinifiedMatch[1].toLowerCase();
  return null;
}

/** Parses an exact boost badge pill string (`"+20"`, `"+15%"`, `"+10"`, `"+5"`, `"+0"`), ignoring score deltas like `"+4"` or `"29 +4"`. */
export function extractBoostPctFromPillText(raw?: string | null): number | null {
  if (!raw || typeof raw !== "string") return null;
  const clean = raw.replace(/\s+/g, " ").trim();
  const explicitPct = clean.match(/^\+\s*(\d{1,3})\s*%$/);
  if (explicitPct?.[1]) {
    const num = Number(explicitPct[1]);
    return Number.isFinite(num) && num <= 150 ? num : null;
  }
  const m = clean.match(/^\+\s*(0|5|10|15|20|25|30|40|50)$/);
  if (!m?.[1]) return null;
  const num = Number(m[1]);
  return Number.isFinite(num) ? num : null;
}

/**
 * Identifies top-level Sorare site navigation `<header>` chrome while allowing panel-local
 * sticky `<header>` bars inside dialogs, asides, tabpanels, and `/compose-team` pickers.
 */
export function isTopLevelSiteHeaderElement(
  header: {
    closest?: (selector: string) => Element | null;
    querySelector?: (selector: string) => Element | null;
    getBoundingClientRect?: () => { top: number; width: number; height: number };
  },
  viewportWidth = typeof window !== "undefined" ? window.innerWidth : 0,
): boolean {
  if (header.closest?.('[role="dialog"], [aria-modal="true"], aside, [role="tabpanel"]')) {
    return false;
  }
  if (
    header.querySelector?.(
      'nav, a[href="/"], a[href="/nba"], a[href*="/deposit"], button[aria-label*="Deposit" i]',
    )
  ) {
    return true;
  }
  const rect = header.getBoundingClientRect?.();
  if (
    rect &&
    viewportWidth >= 700 &&
    rect.width >= viewportWidth * 0.82 &&
    rect.top <= 12 &&
    rect.height <= 96
  ) {
    return true;
  }
  return false;
}

/** Parses boost badge strings such as `"+20"`, `"+15%"`, `"+10"`, `"+5"`, `"+0"`. */
export function extractBoostPctFromText(raw?: string | null): number | null {
  if (!raw || typeof raw !== "string") return null;
  const clean = raw.replace(/\s+/g, " ").trim();
  const matches = clean.match(/\+(\d{1,3})\s*%?/g);
  if (!matches) return null;
  for (const m of matches) {
    const num = Number(m.replace(/[^\d]/g, ""));
    if (Number.isFinite(num) && num >= 0 && num <= 150) {
      return num;
    }
  }
  return null;
}

/** Normalizes Sorare Set/Pro skin or edition names into canonical tokens without dropping live variants or future names. */
export function normalizeSkinEditionToken(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const clean = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!clean) return null;
  if (clean.includes("legendary") || clean.includes("mythic")) return "legendary";
  if (clean.includes("full_art")) return "full_art";
  if (clean.includes("action_shot") || clean.includes("holo_variant_2")) return "action_shot";
  if (clean.includes("prophecy")) return "prophecy";
  if (clean.includes("eclipse") || clean.includes("holo_variant_1")) return "eclipse";
  if (clean.includes("four_suits") || clean.includes("shiny_variant_1")) return "four_suits";
  if (clean.includes("holo") && clean.includes("variant")) return "holo_variant";
  if (clean.includes("shiny") && clean.includes("variant")) return "shiny_variant";
  if (clean.includes("holo")) return "holo";
  if (clean.includes("shiny")) return "shiny";
  if (clean.includes("standard") || clean === "base") return "standard";
  return clean;
}

export interface CardTileCandidateDescriptor {
  index: number;
  cardSlug?: string | null;
  playerSlug?: string | null;
  nameText?: string | null;
  pictureUuids?: string[];
  cardEdition?: string | null;
  skin?: string | null;
  boostPct?: number | null;
  seasonYear?: number | null;
  disabled?: boolean;
  alreadySelected?: boolean;
}

export interface LineupCardTileTarget {
  cardSlug?: string | null;
  playerName: string;
  pictureUrl?: string | null;
  cardEdition?: string | null;
  powerMultiplier?: number | null;
  seasonYear?: number | null;
  rarity?: string | null;
}

function normalizeMatchTokens(raw: string): string[] {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function inferWantBoostPct(target: LineupCardTileTarget, wantSkin: string | null): number | null {
  if (
    typeof target.powerMultiplier === "number" &&
    Number.isFinite(target.powerMultiplier) &&
    target.powerMultiplier > 1.001
  ) {
    return Math.round((target.powerMultiplier - 1) * 100);
  }
  if (!wantSkin) return target.rarity === "common" ? 0 : null;
  if (wantSkin === "legendary") return 30;
  if (
    wantSkin === "full_art" ||
    wantSkin === "eclipse" ||
    wantSkin === "prophecy" ||
    wantSkin === "action_shot" ||
    wantSkin === "holo_variant"
  ) {
    return 20;
  }
  if (wantSkin === "four_suits" || wantSkin === "shiny_variant") return 15;
  if (wantSkin === "holo") return 10;
  if (wantSkin === "shiny") return 5;
  if (wantSkin === "standard") return 0;
  return null;
}

function skinsCompatible(wantSkin: string | null, candSkin: string | null): boolean {
  if (!wantSkin || !candSkin) return true;
  if (wantSkin === candSkin) return true;
  const holoFamily = new Set(["holo", "holo_variant", "eclipse", "prophecy", "action_shot", "full_art"]);
  const shinyFamily = new Set(["shiny", "shiny_variant", "four_suits"]);
  if (holoFamily.has(wantSkin) && holoFamily.has(candSkin)) return true;
  if (shinyFamily.has(wantSkin) && shinyFamily.has(candSkin)) return true;
  // Four Suits / future variant can appear on either Shiny or Holo skins depending on edition string.
  if (wantSkin === "four_suits" && candSkin === "holo") return true;
  return false;
}

/**
 * Unified pure ranker for Auto-Fill lineup tile matching.
 * Supports `<video>` Holo / Action Shot / Eclipse (`cardsamplepicture/<UUID>`), stamped `cardSlug`,
 * stacked interchangeable Set copies, and fail-closed edition + numeric boost matching.
 */
export function rankLineupCardTileCandidates<T extends CardTileCandidateDescriptor>(
  candidates: readonly T[],
  target: LineupCardTileTarget,
  options: { allowSamePlayerFallback?: boolean } = {},
): T | null {
  const allowFallback = options.allowSamePlayerFallback === true;
  const targetSlugLower = target.cardSlug?.trim().toLowerCase() || "";
  const targetPicUuid = extractCardSamplePictureUuid(target.pictureUrl);
  const slugGuesses = Array.from(
    new Set(
      [
        normalizeMatchTokens(target.playerName).join("-"),
        normalizeMatchTokens(target.playerName.replace(/\./g, "")).join("-"),
      ].filter(Boolean),
    ),
  );
  const nameTokens = normalizeMatchTokens(target.playerName);
  const lastName = nameTokens[nameTokens.length - 1] ?? "";
  const firstName = nameTokens[0] ?? "";
  const fullPhrase = nameTokens.join(" ");

  const wantSkin = normalizeSkinEditionToken(target.cardEdition);
  const wantBoostPct = inferWantBoostPct(target, wantSkin);
  const wantsBoostedOrSpecial =
    (wantBoostPct !== null && wantBoostPct >= 5) ||
    (wantSkin !== null && wantSkin !== "standard");
  const wantsExplicitStandard =
    wantSkin === "standard" ||
    (target.rarity === "common" &&
      !wantsBoostedOrSpecial &&
      (target.powerMultiplier === undefined ||
        target.powerMultiplier === null ||
        target.powerMultiplier <= 1.001));

  let best: { cand: T; score: number } | null = null;

  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    if (c.disabled || c.alreadySelected) continue;

    const candSlug = c.cardSlug?.trim().toLowerCase() || "";
    const candUuids = (c.pictureUuids ?? []).map((u) => u.toLowerCase());
    const candBoost =
      typeof c.boostPct === "number" && Number.isFinite(c.boostPct) ? c.boostPct : null;
    const candSkin = normalizeSkinEditionToken(c.skin ?? c.cardEdition);

    const exactCommonUuidMatch =
      target.rarity === "common" &&
      targetPicUuid !== null &&
      candUuids.includes(targetPicUuid) &&
      (wantBoostPct === null || candBoost === null || Math.abs(candBoost - wantBoostPct) <= 1);

    // Hard rejection whenever a tile's explicit cardSlug disagrees with target.cardSlug
    // (except stacked identical Common copies sharing the exact artwork/edition UUID).
    if (
      targetSlugLower &&
      candSlug &&
      candSlug !== targetSlugLower &&
      !allowFallback &&
      !exactCommonUuidMatch
    ) {
      continue;
    }

    // Tier 1: Exact cardSlug match
    if (targetSlugLower && candSlug === targetSlugLower) {
      return c;
    }

    // Tier 2: Exact cardsamplepicture/<UUID> match (works for <video> Holo/Action Shot & stacked Set tiles!)
    if (targetPicUuid && candUuids.includes(targetPicUuid)) {
      if (
        allowFallback ||
        wantBoostPct === null ||
        candBoost === null ||
        Math.abs(candBoost - wantBoostPct) <= 1
      ) {
        const score = 90_000;
        if (!best || score > best.score) {
          best = { cand: c, score };
        }
        continue;
      }
    }

    // Tier 3: Player slug / name match with strict Edition & Numeric Boost verification
    const candPlayerSlug = c.playerSlug?.trim().toLowerCase() || "";
    const candTokens = normalizeMatchTokens(c.nameText ?? "");
    const candJoined = candTokens.join(" ");
    const slugMatches = slugGuesses.some(
      (g) =>
        Boolean(candPlayerSlug && candPlayerSlug.startsWith(g)) ||
        Boolean(candSlug && candSlug.startsWith(`${g}-`)),
    );
    const fullNameMatches = Boolean(fullPhrase && candJoined.includes(fullPhrase));
    const tokenMatches =
      nameTokens.length >= 2 &&
      candTokens.includes(firstName) &&
      candTokens.includes(lastName);

    if (!slugMatches && !fullNameMatches && !tokenMatches) continue;

    if (!allowFallback) {
      if (wantsBoostedOrSpecial) {
        if (!skinsCompatible(wantSkin, candSkin)) continue;
        if (wantBoostPct !== null && candBoost !== null && Math.abs(candBoost - wantBoostPct) > 1) {
          continue;
        }
        // Fail closed on unverified tiles lacking both boost badge and skin/edition metadata
        if (candBoost === null && !candSkin && !candSlug) continue;
      } else if (wantsExplicitStandard) {
        if (candBoost !== null && candBoost >= 5) continue;
        if (candSkin && candSkin !== "standard") continue;
      }
    }

    let score = fullNameMatches ? 5_000 : slugMatches ? 4_500 : 3_000;
    if (wantBoostPct !== null && candBoost !== null) {
      const diff = Math.abs(candBoost - wantBoostPct);
      if (diff <= 1) score += 2_500;
      else score -= diff * 25;
    } else if (wantsExplicitStandard && candBoost === 0) {
      score += 1_500;
    }
    if (wantSkin && candSkin === wantSkin) score += 1_500;
    else if (wantSkin && skinsCompatible(wantSkin, candSkin)) score += 600;
    if (target.seasonYear && c.seasonYear) {
      score += c.seasonYear === target.seasonYear ? 800 : -400;
    }

    if (!best || score > best.score) {
      best = { cand: c, score };
    }
  }

  return best ? best.cand : null;
}

/**
 * Parses an Essence counter display string from Sorare navigation/headers
 * (e.g. "937", "1,147", "1.1K", "1.15K") while rejecting progress fractions ("18/20")
 * and currency amounts ("€12", "$5", "0.05 ETH").
 */
export function parseEssenceDisplayText(
  raw: string,
): { value: number; isApproximate: boolean } | null {
  if (!raw || /[/\$€£]|\b(?:eth|sol)\b/i.test(raw)) return null;
  const clean = raw
    .replace(/\b(?:set\s+)?essence\b/gi, "")
    .replace(/[\s,\u00a0]+/g, "")
    .trim();
  if (!clean || clean.length > 24) return null;

  const exactMatch = clean.match(/^(\d{1,6})e?$/i);
  if (exactMatch) {
    const val = Number(exactMatch[1]);
    if (Number.isFinite(val) && val >= 0 && val <= 1_000_000) {
      return { value: val, isApproximate: false };
    }
    return null;
  }

  const compactMatch = clean.match(/^(\d{1,3}(?:\.\d{1,2})?)ke?$/i);
  if (compactMatch) {
    const val = Math.round(Number(compactMatch[1]) * 1000);
    if (Number.isFinite(val) && val >= 0 && val <= 1_000_000) {
      return { value: val, isApproximate: true };
    }
  }

  return null;
}

/**
 * Parses an XP Reserve / Energy counter display string from Sorare sidebars, headers,
 * or card modals (e.g. "125", "1,250 XP", "4 500 E", "1.2K") while rejecting fiat/crypto
 * balances, percentages, progress fractions ("18/20"), and countdown timers ("18h 4m").
 */
export function parseXpOrEnergyDisplayText(
  raw: string,
): { value: number; isApproximate: boolean } | null {
  if (!raw || /[/\$€£%]|\b(?:eth|sol|usd|eur|gbp)\b/i.test(raw)) return null;
  if (/\b\d+\s*[dhm]\b|\b\d{1,2}:\d{2}\b/i.test(raw)) return null;
  const clean = raw
    .replace(/\b(?:xp\s*reserve|available\s*xp|xp\s*available|energy)\b/gi, "")
    .replace(/[\s,\u00a0]+/g, "")
    .trim();
  if (!clean || clean.length > 24) return null;

  const exactMatch = clean.match(/^(\d{1,6})(?:xp|e)?$/i);
  if (exactMatch) {
    const val = Number(exactMatch[1]);
    if (Number.isFinite(val) && val >= 0 && val <= 250_000) {
      return { value: val, isApproximate: false };
    }
    return null;
  }

  const compactMatch = clean.match(/^(\d{1,3}(?:\.\d{1,2})?)k(?:xp|e)?$/i);
  if (compactMatch) {
    const val = Math.round(Number(compactMatch[1]) * 1000);
    if (Number.isFinite(val) && val >= 0 && val <= 250_000) {
      return { value: val, isApproximate: true };
    }
  }

  return null;
}

/**
 * Detects purchase, auction-win, or milestone/reward claim confirmation copy inside
 * Sorare dialogs or toasts so collection/gallery caches can refresh automatically.
 */
export function detectPurchaseOrClaimConfirmationText(
  raw: string,
): "purchase" | "claim" | null {
  const clean = raw.replace(/[\u00a0\s]+/g, " ").trim();
  if (!clean || clean.length > 600) return null;

  if (
    /\b(?:you bought|purchase confirmed|purchase successful|card added to your|new card in your gallery|offer accepted|you won the auction|order confirmed|congratulations.*(?:card|purchased|bought|gallery))\b/i.test(
      clean,
    )
  ) {
    return "purchase";
  }

  if (
    /\b(?:milestone completed|milestone reached|reward claimed|essence claimed|xp claimed|energy claimed|xp added|level up|boost applied|claimed your reward|you earned\s+\+?\d[\d,\s]*(?:e|essence|xp|energy))\b/i.test(
      clean,
    )
  ) {
    return "claim";
  }

  return null;
}

function normalizeAdventCooldownLabel(raw: string): string | null {
  const clean = raw.replace(/[\u00a0\s]+/g, " ").trim();
  const hmsMatch = clean.match(/\b(\d{1,2}):(\d{2}):(\d{2})\b/);
  if (hmsMatch) {
    const h = Number(hmsMatch[1]);
    const m = Number(hmsMatch[2]);
    if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
    if (m > 0) return `${m}m`;
    return `${Number(hmsMatch[3])}s`;
  }
  const hmMatch = clean.match(
    /\b(\d{1,2}\s*h(?:\s*\d{1,2}\s*m)?|\d{1,2}\s*m(?:\s*\d{1,2}\s*s)?)\b/i,
  );
  if (hmMatch) {
    return hmMatch[1].replace(/\s+/g, " ").toLowerCase();
  }
  return null;
}

/**
 * Detects an already-opened Advent Calendar door from visible cooldown timers or
 * "come back tomorrow / claimed" copy while ignoring GW cutoff / Daily Reset timers.
 */
export function detectAdventCooldownFromElements(
  candidates: ReadonlyArray<{
    text: string;
    ariaLabel?: string;
    href?: string;
    testId?: string;
  }>,
): { claimedToday: true; cooldownLabel: string | null } | null {
  for (const cand of candidates) {
    const text = (cand.text || "").replace(/[\u00a0\s]+/g, " ").trim();
    const meta = `${cand.ariaLabel || ""} ${cand.href || ""} ${cand.testId || ""} ${text}`.trim();
    if (!meta || meta.length > 400) continue;
    if (!/\badvent\b|holiday\s*calendar|december\s*calendar|\/advent\b|daily\s*gift/i.test(meta)) {
      continue;
    }
    if (/\bgw\s*\d+|cutoff|daily\s*reset|starter\s*pack|bronze\s*pack|promo\s*event|wntr\s*shuffle\b/i.test(meta)) {
      continue;
    }
    const cooldownLabel = normalizeAdventCooldownLabel(text || meta);
    const hasOpenedCopy =
      /\b(?:come back tomorrow|next door in|opens in|already opened|door opened|claimed|on cooldown)\b/i.test(
        meta,
      );
    if (cooldownLabel || hasOpenedCopy) {
      return { claimedToday: true, cooldownLabel };
    }
  }
  return null;
}

export const MAX_BOOST_COOLDOWN_MS = 35 * 24 * 3_600_000;

/**
 * Strictly parses a standalone Sorare NBA XP boost cooldown label such as "23h 59m",
 * "6d 23h", "14d", or "45m". Rejects concatenated balance strings like "09723h 59m"
 * or "Balance: 1,09723h 59m" and out-of-range durations (>35 days).
 */
export function parseStrictBoostCooldownLabel(
  raw: string,
): { label: string; durationMs: number } | null {
  if (!raw || typeof raw !== "string") return null;
  const clean = raw.replace(/[\u00a0\u202f\s]+/g, " ").trim();
  if (!clean || clean.length > 20 || clean.includes(",")) return null;
  const m = clean.match(
    /^(?:(\d{1,2})\s*d(?:\s+(\d{1,2})\s*h)?(?:\s+(\d{1,2})\s*m)?|(\d{1,2})\s*h(?:\s+(\d{1,2})\s*m)?|(\d{1,2})\s*m(?:\s+(\d{1,2})\s*s)?)$/i,
  );
  if (!m) return null;

  let days = 0;
  let hours = 0;
  let mins = 0;
  let secs = 0;
  if (m[1] !== undefined) {
    days = Number(m[1]);
    hours = m[2] !== undefined ? Number(m[2]) : 0;
    mins = m[3] !== undefined ? Number(m[3]) : 0;
    if (days > 35 || hours > 23 || mins > 59) return null;
  } else if (m[4] !== undefined) {
    hours = Number(m[4]);
    mins = m[5] !== undefined ? Number(m[5]) : 0;
    if (hours > 72 || mins > 59) return null;
  } else if (m[6] !== undefined) {
    mins = Number(m[6]);
    secs = m[7] !== undefined ? Number(m[7]) : 0;
    if (mins > 59 || secs > 59) return null;
  }

  const durationMs =
    days * 86_400_000 + hours * 3_600_000 + mins * 60_000 + secs * 1000;
  if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > MAX_BOOST_COOLDOWN_MS) {
    return null;
  }

  let label: string;
  if (days > 0) label = hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  else if (hours > 0) label = mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  else label = `${mins}m`;

  return { label, durationMs };
}

/**
 * Extracts an exact XP Reserve integer from a card-page pill like "Balance: 1,097"
 * (beats rounded sidebar displays like "1.1K").
 */
export function parseCardPageBalanceText(raw: string): number | null {
  if (!raw || typeof raw !== "string") return null;
  const clean = raw.replace(/[\u00a0\u202f\s]+/g, " ").trim();
  const match = clean.match(/^balance\s*:\s*([\d,]+)$/i);
  if (!match) return null;
  const digits = match[1].replace(/,/g, "");
  if (!/^\d{1,6}$/.test(digits)) return null;
  const val = Number(digits);
  return Number.isFinite(val) && val >= 0 && val <= 250_000 ? Math.round(val) : null;
}
