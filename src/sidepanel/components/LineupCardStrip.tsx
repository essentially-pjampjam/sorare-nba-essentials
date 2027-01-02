import type { ReactNode } from "react";
import { NBA_TEAM_META } from "../../shared/constants";
import type { CardRarity, StarDisplayMode } from "../../shared/types";
import { StarRatingBadge } from "./StarRatingBadge";

export interface LineupCardPreviewItem {
  key: string;
  playerName: string;
  teamSlug?: string | null;
  rarity: CardRarity;
  pictureUrl?: string | null;
  starCost?: number | null;
  projectedPts?: number | null;
  avgMinutes?: number | null;
  l10?: number | null;
  l5?: number | null;
  gamesInSlate?: number | null;
  powerMultiplier?: number | null;
  badge?: string | null;
  isCaptain?: boolean;
  /** Shown instead of the projection, for a team that is already entered. */
  status?: { text: string; tone: "score" | "live" | "wait"; title: string; /** Small coloured number after it. */ delta?: number | null };
  /** Under the picture. */
  below?: ReactNode;
}

export const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : "0");
export const deltaColor = (n: number): string => (n > 0 ? "text-emerald-300" : n < 0 ? "text-rose-300" : "text-slate-300");

const STATUS_COLOR = { score: "text-white", live: "text-sky-200", wait: "text-slate-300" } as const;

function buildCardTooltip(card: LineupCardPreviewItem): string {
  const parts: string[] = [card.playerName];
  if (typeof card.starCost === "number" && card.starCost > 0) parts.push(`${card.starCost}★`);
  if (typeof card.projectedPts === "number") parts.push(`${card.projectedPts.toFixed(1)} pts`);
  if (typeof card.l10 === "number") parts.push(`L10 ${card.l10.toFixed(1)}`);
  if (typeof card.l5 === "number") parts.push(`L5 ${card.l5.toFixed(1)}`);
  if (typeof card.gamesInSlate === "number") parts.push(`${card.gamesInSlate}G`);
  if (typeof card.powerMultiplier === "number" && card.powerMultiplier > 1.005) {
    parts.push(`+${Math.round((card.powerMultiplier - 1) * 100)}% boost`);
  }
  if (typeof card.avgMinutes === "number" && card.avgMinutes > 0) {
    parts.push(`${Math.round(card.avgMinutes)} min`);
  }
  return parts.join(" • ");
}

interface LineupCardStripProps {
  cards: LineupCardPreviewItem[];
  compact?: boolean;
  starDisplayMode?: StarDisplayMode;
  /** The card pointed at, tabbed to or tapped; null when it is left. The caller shows the details. */
  onPoint?: (key: string | null) => void;
}

function rarityFrameClass(rarity: CardRarity): string {
  switch (rarity) {
    case "limited":
      return "border-amber-400/45 bg-gradient-to-b from-amber-500/15 to-black/60";
    case "rare":
      return "border-rose-400/45 bg-gradient-to-b from-rose-500/15 to-black/60";
    case "super_rare":
      return "border-sky-400/45 bg-gradient-to-b from-sky-500/15 to-black/60";
    case "unique":
      return "border-violet-400/45 bg-gradient-to-b from-violet-500/15 to-black/60";
    case "common":
    default:
      return "border-set-400/35 bg-gradient-to-b from-white/10 to-black/60";
  }
}

function badgeColorClass(badge?: string | null): string {
  const clean = (badge ?? "").trim().toUpperCase();
  if (clean === "LEG" || clean === "LEGENDARY" || clean === "MYTHIC") {
    return "bg-violet-400/90 text-slate-950";
  }
  if (
    clean === "HOLO" ||
    clean === "ECLIPSE" ||
    clean === "ACTION" ||
    clean === "ACTION SHOT" ||
    clean === "PROPHECY" ||
    clean === "FULL ART" ||
    clean === "SPECIAL"
  ) {
    return "bg-amber-400/90 text-slate-950";
  }
  if (clean === "SHINY" || clean === "4 SUITS" || clean === "FOUR SUITS") {
    return "bg-cyan-300/90 text-slate-950";
  }
  if (clean === "TODAY" || clean === "TMRW" || clean === "GW") {
    return "border border-emerald-400/40 bg-slate-950/90 text-emerald-300";
  }
  if (/^\+\d+%$/.test(clean)) return "bg-slate-950/80 text-slate-100";
  return "bg-sky-500/85 text-slate-950";
}

const NAME_SUFFIXES = new Set(["jr.", "jr", "sr.", "sr", "ii", "iii", "iv", "v"]);

function shortLastName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length <= 1) return name.slice(0, 12);
  const last = parts[parts.length - 1];
  if (parts.length >= 2 && NAME_SUFFIXES.has(last.toLowerCase())) {
    const combo = `${parts[parts.length - 2]} ${last}`;
    return combo.length > 13 ? `${combo.slice(0, 12)}.` : combo;
  }
  return last.length > 11 ? `${last.slice(0, 10)}.` : last;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

/**
 * Compact 5-card Sorare lineup preview deck displaying live Sorare card artwork,
 * rarity frame accents, star rating, and projected points with zero layout shift.
 */
export function LineupCardStrip({
  cards,
  compact = false,
  starDisplayMode = "vertical",
  onPoint,
}: LineupCardStripProps) {
  if (cards.length === 0) return null;

  return (
    <div
      className="grid grid-cols-5 gap-1.5"
      role="list"
      aria-label="Lineup card previews"
    >
      {cards.slice(0, 5).map((card) => {
        const meta = card.teamSlug ? NBA_TEAM_META[card.teamSlug] : undefined;
        return (
          <div
            key={card.key}
            role="listitem"
            title={onPoint ? undefined : (card.status?.title ?? buildCardTooltip(card))}
            className={`jam-card-preview relative overflow-hidden rounded-lg border ${rarityFrameClass(card.rarity)} shadow-sm`}
          >
            {/* Card artwork container with fixed 5:7 aspect ratio to prevent CLS */}
            <div
              className={`relative w-full overflow-hidden bg-zinc-950/80 ${
                compact ? "aspect-[4/5]" : "aspect-[5/7]"
              }`}
            >
              {card.pictureUrl ? (
                <img
                  src={card.pictureUrl}
                  alt={card.playerName}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover object-top"
                />
              ) : (
                <div
                  className="flex h-full w-full flex-col items-center justify-center gap-0.5 text-[11px] font-bold text-slate-300"
                  style={{
                    background: meta?.color
                      ? `radial-gradient(circle at 50% 35%, ${meta.color}40, #090b10 80%)`
                      : undefined,
                  }}
                >
                  <span>{meta?.abbr ?? initialsOf(card.playerName)}</span>
                </div>
              )}

              {/* Subtle bottom gradient for legibility */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

              {/* Top-left MVP / C / edition badge */}
              {(card.isCaptain || card.badge) && (
                <span
                  className={`absolute left-1 top-1 rounded px-1 py-0.5 text-[11px] font-bold leading-none ${badgeColorClass(card.badge)}`}
                >
                  {card.badge ?? "C"}
                </span>
              )}

              {/* Top-right locked star display */}
              {typeof card.starCost === "number" && card.starCost > 0 && (
                <span className="absolute right-1 top-1">
                  <StarRatingBadge
                    stars={card.starCost}
                    mode={starDisplayMode}
                    variant="card_corner"
                  />
                </span>
              )}

              {/* Bottom overlay: name + projected score */}
              <div className="absolute inset-x-0 bottom-0 px-1 pb-1 pt-0.5 text-center leading-tight">
                <div className="truncate text-[11px] font-semibold text-white">
                  {shortLastName(card.playerName)}
                </div>
                {card.status && (
                  <div className={`truncate text-[11px] font-bold tabular-nums ${STATUS_COLOR[card.status.tone]}`}>
                    {card.status.tone === "live" && <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-rose-400 align-middle" />}
                    {card.status.text}
                    {typeof card.status.delta === "number" && <span className={`ml-1 font-semibold ${deltaColor(card.status.delta)}`}>{signed(card.status.delta)}</span>}
                  </div>
                )}
                {!card.status && typeof card.projectedPts === "number" && (
                  <div className="flex items-center justify-center gap-1 text-[11px] font-bold tabular-nums">
                    <span className="text-emerald-300">{card.projectedPts.toFixed(1)}</span>
                    {typeof card.avgMinutes === "number" && card.avgMinutes > 0 && (
                      <span
                        className={
                          card.avgMinutes < 20
                            ? "rounded bg-amber-500/30 px-0.5 text-[11px] font-semibold text-amber-200"
                            : "text-[11px] font-medium text-slate-300"
                        }
                        title={
                          card.avgMinutes < 20
                            ? `Bench role: about ${Math.round(card.avgMinutes)} minutes expected`
                            : `About ${Math.round(card.avgMinutes)} minutes expected (last 3 games and season average)`
                        }
                      >
                        {card.avgMinutes < 20 ? "Bench" : `${Math.round(card.avgMinutes)}m`}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
            {card.below}
            {onPoint && (
              <button
                type="button"
                aria-label={card.status?.title ?? buildCardTooltip(card)}
                className="absolute inset-0 cursor-pointer rounded-lg hover:bg-white/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-300"
                onMouseEnter={() => onPoint(card.key)}
                onMouseLeave={() => onPoint(null)}
                onFocus={() => onPoint(card.key)}
                onBlur={() => onPoint(null)}
                onClick={() => onPoint(card.key)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
