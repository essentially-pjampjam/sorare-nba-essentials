import { AlertTriangle, RefreshCw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

interface ChunkErrorBoundaryProps {
  children: ReactNode;
}

interface ChunkErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  errorMessage: string | null;
}

function detectChunkError(msg: string): boolean {
  return /dynamically imported module|Importing a module script failed|Failed to fetch|Loading chunk/i.test(
    msg,
  );
}

export class ChunkErrorBoundary extends Component<
  ChunkErrorBoundaryProps,
  ChunkErrorBoundaryState
> {
  state: ChunkErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
    errorMessage: null,
  };

  static getDerivedStateFromError(error: unknown): ChunkErrorBoundaryState {
    const msg = error instanceof Error ? error.message : String(error ?? "");
    const isChunkError = detectChunkError(msg);
    return {
      hasError: true,
      isChunkError,
      errorMessage:
        msg ||
        (isChunkError
          ? "A view module failed to load after an extension rebuild."
          : "An unexpected UI error occurred."),
    };
  }

  componentDidCatch(error: unknown, _info: ErrorInfo): void {
    const msg = error instanceof Error ? error.message : String(error ?? "");
    if (detectChunkError(msg)) {
      try {
        const key = "jamassist_chunk_reload_ts";
        const last = Number(window.sessionStorage.getItem(key) || "0");
        if (Date.now() - last > 10_000) {
          window.sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
        }
      } catch {
        // Fallback to manual reload button below
      }
    }
  }

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (!this.state.isChunkError) {
      return (
        <div className="my-3 rounded-2xl border border-rose-400/35 bg-[#111726] p-4 text-center text-xs text-slate-200">
          <div className="inline-flex items-center gap-1.5 font-semibold text-rose-200">
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
            Something went wrong in this view
          </div>
          {this.state.errorMessage && (
            <p className="mt-1.5 break-words rounded-lg bg-[#0b101b] px-2.5 py-1.5 font-mono text-[10px] text-slate-400">
              {this.state.errorMessage.slice(0, 220)}
            </p>
          )}
          <div className="mt-3 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() =>
                this.setState({
                  hasError: false,
                  isChunkError: false,
                  errorMessage: null,
                })
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl jam-btn-primary px-3.5 py-1.5 text-xs font-semibold text-slate-950 shadow-sm"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reload Side Panel
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="my-3 rounded-2xl border border-amber-400/35 bg-[#111726] p-4 text-center text-xs text-slate-200">
        <div className="font-semibold text-amber-200">
          Extension build updated
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
          A new build was written to disk while this panel was open. Reload the
          panel to load the updated tab bundle.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl jam-btn-primary px-3.5 py-1.5 text-xs font-semibold text-slate-950 shadow-sm"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Reload Side Panel
        </button>
      </div>
    );
  }
}
