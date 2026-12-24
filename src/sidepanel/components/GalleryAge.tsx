import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import type { GalleryLiveStatus, GalleryPool, GalleryResult } from "../../shared/types";

function ago(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`;
}

/** One quiet line: how old the shown cards are, or that Sorare already has newer ones. */
export function GalleryAge({
  gallery,
  pool,
  status,
}: {
  gallery: GalleryResult;
  pool: GalleryPool;
  status: GalleryLiveStatus | null;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [gallery]);

  const live = status?.username === gallery.username.toLowerCase() ? status : null;
  if (live?.changed[pool] !== undefined) {
    return (
      <p role="status" className="-mt-1 mb-1.5 flex items-center justify-end gap-1 text-[11px] leading-4 text-amber-200">
        <RefreshCw className="h-3 w-3" aria-hidden="true" />
        {live.updating ? "Changed on Sorare, updating" : "Changed on Sorare. Press Refresh"}
      </p>
    );
  }
  return (
    <p className="-mt-1 mb-1.5 text-right text-[11px] leading-4 text-slate-400">
      Updated {ago(nowMs - (gallery.poolFetchedAt?.[pool] ?? gallery.fetchedAt))}
    </p>
  );
}
