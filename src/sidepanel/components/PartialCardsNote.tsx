import { IS_WEB } from "../../shared/platform";
import type { GalleryResult } from "../../shared/types";

/** Says so when not every owned card is in the list. */
export function PartialCardsNote({ gallery, pool }: { gallery: GalleryResult; pool: "pro" | "common" }) {
  const total = gallery.partialOf?.[pool];
  const loaded = (pool === "pro" ? gallery.cards : gallery.commonCards).length;
  if (!total || total <= loaded) return null;
  return (
    <p className="text-[11px] text-amber-200">
      Only {loaded.toLocaleString("en-US")} of your {total.toLocaleString("en-US")} {pool === "pro" ? "Pro" : "Set"} cards
      are loaded. {IS_WEB ? "Sign in at the top to load all." : "Sign in and press Refresh to load all."}
    </p>
  );
}
