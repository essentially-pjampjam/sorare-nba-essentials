import { useCallback, useEffect, useRef, useState } from "react";
import { applyStorageChange, type SetShopData } from "../../calculators/packChoiceMath";
import { getSetShop } from "../api";

/** Shop packs with live balances: gems and Essence follow what the open Sorare page shows. */
export function useSetShop(): { shop: SetShopData | null; loading: boolean; error: string | null; reload: (refresh?: boolean) => Promise<void> } {
  const [shop, setShop] = useState<SetShopData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      setShop(await getSetShop(refresh));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local") setShop((s) => (s ? applyStorageChange(s, changes) : s));
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  // Gems change when a pack is bought: a limited pack may be used up then.
  const gems = shop?.gems ?? null;
  const loadedGems = useRef<number | null>(null);
  useEffect(() => {
    if (gems === null) return;
    const before = loadedGems.current;
    loadedGems.current = gems;
    if (before !== null && before !== gems) void reload();
  }, [gems, reload]);

  return { shop, loading, error, reload };
}
