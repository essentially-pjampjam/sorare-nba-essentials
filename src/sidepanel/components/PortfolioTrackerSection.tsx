import { ChevronDown, LineChart } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { convertCardPriceCents, DEFAULT_EUR_TO_USD } from "../../calculators/portfolioMath";
import type {
  Currency,
  GalleryCard,
  GalleryResult,
  PortfolioPnlResult,
  PortfolioRarityScope,
  PortfolioSnapshot,
  Rarity,
  SeasonEligibility,
} from "../../shared/types";
import { connectProgressPort, fetchPortfolioPnl, getPortfolioSnapshots } from "../api";
import { PortfolioView } from "./portfolio/PortfolioView";
import type { PlayerSalesTarget } from "./portfolio/PlayerSales";

interface PortfolioTrackerSectionProps {
  username: string;
  rarity: Rarity;
  currency: Currency;
  cards: GalleryCard[];
  floorsCurrency?: Currency;
  fxEurToUsd?: number;
  selectedPricePlayer?: { playerSlug: string; playerName: string } | null;
  onPnlLoaded?: (pnl: PortfolioPnlResult) => void;
  onGalleryUpdated?: (gallery: GalleryResult) => void;
}

function downloadCsv(csv: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Loads and syncs the portfolio data; `PortfolioView` shows it. */
export function PortfolioTrackerSection({
  username,
  rarity,
  currency,
  cards,
  floorsCurrency,
  fxEurToUsd,
  selectedPricePlayer,
  onPnlLoaded,
  onGalleryUpdated,
}: PortfolioTrackerSectionProps) {
  const [open, setOpen] = useState(true);
  const [snapshots, setSnapshots] = useState<PortfolioSnapshot[]>([]);
  const [pnl, setPnl] = useState<PortfolioPnlResult | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [player, setPlayer] = useState<PlayerSalesTarget | null>(null);
  const user = username.trim().toLowerCase();

  // An answer for another manager or currency must never land on this screen.
  const shownFor = `${user}|${currency}`;
  const shownForRef = useRef(shownFor);
  shownForRef.current = shownFor;

  const eurToUsd = pnl?.fxEurToUsd ?? fxEurToUsd ?? DEFAULT_EUR_TO_USD;
  const convertedCards = useMemo(
    () =>
      cards.map((c) => {
        const from = c.lowestAskCurrency ?? floorsCurrency;
        if (!from || from === currency) return c;
        return {
          ...c,
          lowestAskCents: convertCardPriceCents(c.lowestAskCents, from, currency, eurToUsd),
          lowestAskCurrency: currency,
        };
      }),
    [cards, floorsCurrency, currency, eurToUsd],
  );
  // Ages are counted from the moment the data changed.
  const nowMs = useMemo(() => Date.now(), [convertedCards, snapshots, pnl]);

  const acceptPnl = useCallback(
    (result: PortfolioPnlResult) => {
      setPnl(result);
      onPnlLoaded?.(result);
    },
    [onPnlLoaded],
  );

  useEffect(() => {
    setSnapshots([]);
    setPnl(null);
    setError(null);
    setPlayer(null);
  }, [user]);

  // Saved data shows at once, without any request to Sorare. New prices bring a new dot.
  useEffect(() => {
    if (!user) return;
    getPortfolioSnapshots(user)
      .then((list) => {
        if (shownForRef.current === shownFor) setSnapshots(list);
      })
      .catch(() => {});
  }, [user, shownFor, cards]);

  useEffect(() => {
    if (!user) return;
    fetchPortfolioPnl(user, "all", currency, false, { cacheOnly: true })
      .then((result) => {
        if (shownForRef.current === shownFor && result.lastSyncedAtMs) acceptPnl(result);
      })
      .catch(() => {});
  }, [user, currency]);

  useEffect(() => {
    if (!syncing) return;
    setSyncMessage(null);
    return connectProgressPort((progress) => setSyncMessage(progress.message ?? null));
  }, [syncing]);

  const showPlayer = useCallback(
    (target: { playerSlug: string; playerName: string; rarity: Rarity } | null) => {
      if (!target) {
        setPlayer(null);
        return;
      }
      const owned = cards.filter(
        (c) => c.playerSlug === target.playerSlug && c.rarity === target.rarity,
      );
      const seasons: SeasonEligibility[] = [];
      if (owned.length === 0 || owned.some((c) => c.inSeasonEligible)) seasons.push("IN_SEASON");
      if (owned.some((c) => !c.inSeasonEligible)) seasons.push("CLASSIC");
      setPlayer({ ...target, seasons });
    },
    [cards],
  );

  useEffect(() => {
    if (!selectedPricePlayer) return;
    showPlayer({ ...selectedPricePlayer, rarity });
    setOpen(true);
    // Only a new click on a card opens the sales, not a reload of the cards.
  }, [selectedPricePlayer]);

  const handleSync = async () => {
    if (!user || syncing) return;
    setSyncing(true);
    setError(null);
    try {
      const result = await fetchPortfolioPnl(user, "all", currency, true, { priceAllFloors: true });
      if (shownForRef.current !== shownFor) return;
      acceptPnl(result);
      if (result.updatedGallery) onGalleryUpdated?.(result.updatedGallery);
      setSnapshots(await getPortfolioSnapshots(user));
    } catch (err) {
      if (shownForRef.current === shownFor) {
        setError(err instanceof Error ? err.message : "Could not reach Sorare.");
      }
    } finally {
      setSyncing(false);
    }
  };

  return (
    <section className="rounded-2xl border border-white/8 bg-card p-3">
      <h3>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-h-6 w-full items-center gap-1.5 text-left text-xs font-semibold text-slate-100"
        >
          <LineChart className="h-3.5 w-3.5 text-slate-400" aria-hidden />
          <span className="flex-1">Portfolio</span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-slate-400 transition ${open ? "rotate-180" : ""}`}
            aria-hidden
          />
        </button>
      </h3>
      {open && (
        <PortfolioView
          key={user}
          cards={convertedCards}
          currency={currency}
          eurToUsd={eurToUsd}
          snapshots={snapshots}
          pnl={pnl?.currency === currency ? pnl : null}
          nowMs={nowMs}
          syncing={syncing}
          syncMessage={syncMessage}
          error={error}
          onSync={() => void handleSync()}
          onExport={(csv: string, scope: PortfolioRarityScope) =>
            downloadCsv(csv, `sorare-portfolio-${user}-${scope}.csv`)
          }
          player={player}
          onPlayer={showPlayer}
        />
      )}
    </section>
  );
}
