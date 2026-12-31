import { Package, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { packNumbers, packPaneView, pctText, priceText } from "../../calculators/packChoiceMath";
import { IS_WEB } from "../../shared/platform";
import { scanSetShopStatus } from "../api";
import { useSetShop } from "../utils/useSetShop";
import { GoButton } from "./GoButton";
import { PackChoiceCard } from "./PackChoiceCard";

/** Special packs the extension first saw in the last 48 hours. */
const isNewPack = (firstSeen: number | null | undefined) => typeof firstSeen === "number" && Date.now() - firstSeen < 48 * 3600_000;

const SHOP_URL = "https://sorare.com/nba/series/market";

/** Set packs: what to open now, then all packs and their odds folded. */
export function PackAdvisorCard({ commonEssence: commonEssenceProp }: { commonEssence?: number } = {}) {
  const { shop: loaded, loading, error, reload } = useSetShop();
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  // A balance typed in the header counts right away.
  const shop = loaded && typeof commonEssenceProp === "number" ? { ...loaded, essence: commonEssenceProp } : loaded;
  const busy = loading || scanning;

  useEffect(() => void reload(), [reload]);

  const scanShop = () => {
    setScanning(true);
    setScanError(null);
    // The packs are loaded again too, so a new special offer on the open Shop page shows up right away.
    scanSetShopStatus()
      .catch((e: unknown) => setScanError(e instanceof Error ? e.message : String(e)))
      .then(() => reload())
      .finally(() => setScanning(false));
  };

  const packs = shop?.packs ?? [];
  const now = Date.now();

  return (
    <div className="rounded-2xl border border-white/8 jam-attn-set bg-card p-3">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Package className="h-3.5 w-3.5 text-set-300" />
          <span className="text-xs font-semibold text-slate-100">Which pack to open</span>
        </div>
        <div className="flex items-center gap-1">
          <button data-extension-only
            type="button"
            disabled={busy}
            onClick={scanShop}
            title="Reads your Daily Pack (from Daily Solo) and Bronze+ progress (from Set Shop) from your open Sorare Set tab"
            className="jam-btn-secondary inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${busy ? "animate-spin" : ""}`} />
            Scan shop
          </button>
          <GoButton url={SHOP_URL} title="Open the Set Shop on Sorare" />
        </div>
      </div>
      {scanError && <div className="mb-1 text-[11px] text-rose-300">{scanError}</div>}
      {(shop?.error ?? error) && (
        <div className="mb-1 text-[11px] text-rose-300">Packs failed to load: {(shop?.error ?? error ?? "").slice(0, 120)}</div>
      )}

      {!shop && busy && <div className="text-[11px] text-slate-400">Loading packs...</div>}
      {shop && packs.length > 0 && <PackChoiceCard shop={shop} />}
      {shop && !shop.shopStatus && !IS_WEB && (
        <div className="mt-1.5 text-[11px] text-slate-400">
          Open Set Daily Solo or Set Shop on Sorare and press Scan shop to sync your Daily Pack and Bronze+ progress.
        </div>
      )}

      {shop && packs.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer py-1 text-[11px] font-semibold text-sky-300">All packs and odds per card</summary>
          <table className="w-full text-[11px] tabular-nums">
            <thead>
              <tr className="text-left text-slate-400">
                <th className="font-medium">Pack</th>
                <th className="font-medium">Price</th>
                <th className="font-medium">3★ or better</th>
                <th className="font-medium">4★ or better</th>
              </tr>
            </thead>
            {packs.map((p) => {
              const n = packNumbers(p);
              const view = packPaneView(p, shop, now);
              return (
                <tbody key={p.slug} className="border-t border-white/8 text-slate-400">
                  <tr className="font-semibold text-slate-100">
                    <th scope="rowgroup" className="py-1 text-left">
                      {view.title}
                      {p.special && (
                        <span className="ml-1 rounded border border-set-400/40 bg-set-500/15 px-1 text-[11px] font-bold text-set-200">
                          {isNewPack(p.firstSeen) ? "NEW" : "SPECIAL"}
                        </span>
                      )}
                    </th>
                    <td>{priceText(p.price, p.currency)}</td>
                    <td>{n ? pctText(n.chance3) : "--"}</td>
                    <td>{n ? pctText(n.chance4) : "--"}</td>
                  </tr>
                  {view.slots.map((s) => (
                    <tr key={s.name}>
                      <td className="pl-2">{s.name}</td>
                      <td>usually {s.likely}</td>
                      <td>{s.chance3}</td>
                      <td>{s.chance4}</td>
                    </tr>
                  ))}
                  {view.oddsNote && p.slots.length > 0 && (
                    <tr>
                      <td colSpan={4} className="pl-2">
                        {view.oddsNote}
                      </td>
                    </tr>
                  )}
                </tbody>
              );
            })}
          </table>
        </details>
      )}
      {shop && !shop.signedIn && packs.length > 0 && (
        <div className="mt-1 text-[11px] text-slate-400">Sorare only gives the odds to signed-in managers. Use Sign in at the top.</div>
      )}
    </div>
  );
}
