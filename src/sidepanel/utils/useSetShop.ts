import { useCallback, useEffect, useState } from "react";
import type { SetShopData } from "../../calculators/packChoiceMath";
import type { SetShopStatus, UserSettings } from "../../shared/types";
import { getSetShop } from "../api";

const SETTINGS_KEY = "jamassist_settings_v2";
const SHOP_STATUS_KEY = "set_shop_status_v1";

/** New balances and shop progress from storage, put into shop data that is already on screen. */
export function applyStorageChange(shop: SetShopData, changes: Record<string, { newValue?: unknown }>): SetShopData {
  const settings = changes[SETTINGS_KEY]?.newValue as Partial<UserSettings> | undefined;
  const status = changes[SHOP_STATUS_KEY]?.newValue as SetShopStatus | undefined;
  return {
    ...shop,
    gems: settings?.walletBalance?.gemsAmount ?? shop.gems,
    essence: settings?.commonEssence ?? shop.essence,
    shopStatus: status ?? shop.shopStatus,
  };
}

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

  return { shop, loading, error, reload };
}
