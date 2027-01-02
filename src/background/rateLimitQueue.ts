export interface RateLimitQueueOptions {
  /** Maximum requests allowed within the 60-second sliding window */
  maxPerMinute: number;
  /** Maximum concurrent in-flight requests */
  concurrency?: number;
  /** Minimum delay between request dispatches in ms */
  minSpacingMs?: number;
  /** Base delay in ms for HTTP 429 exponential backoff */
  baseRetryDelayMs?: number;
  /** Maximum retries on 429 (default 0: stop immediately to protect Sorare session) */
  maxRetries?: number;
  /** Optional hook notified when queue pauses for rate limit / cooldown */
  onWait?: (waitMs: number, reason: "cooldown" | "window") => void;
  /** Injectable clock for deterministic tests */
  now?: () => number;
  /** Injectable sleep for deterministic tests */
  sleep?: (ms: number) => Promise<void>;
}

export class RateLimitedError extends Error {
  readonly status: number;
  readonly retryAfterMs?: number;

  constructor(message: string, status: number, retryAfterMs?: number) {
    super(message);
    this.name = "RateLimitedError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export class ScanCancelledError extends Error {
  constructor(message = "Scan cancelled") {
    super(message);
    this.name = "ScanCancelledError";
  }
}

/** Places in a minute that background requests leave free, so what the player opens next can load at once. */
const RESERVED_PER_MINUTE = 25;

interface QueueItem<T> {
  key?: string;
  /** Extras that may come later: they go behind everything else and keep `RESERVED_PER_MINUTE` free. */
  background: boolean;
  signal?: AbortSignal;
  task: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Sliding-window rate-limited queue with dynamic limits, minimum spacing,
 * global 429 cooldown circuit breaker, AbortSignal cancellation, and deduplication.
 */
export class RateLimitQueue {
  private maxPerMinute: number;
  private concurrency: number;
  private minSpacingMs: number;
  private readonly baseRetryDelayMs: number;
  private readonly maxRetries: number;
  private readonly onWait?: (waitMs: number, reason: "cooldown" | "window") => void;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  private readonly queue: Array<QueueItem<unknown>> = [];
  private readonly timestamps: number[] = [];
  private readonly inFlightByKey = new Map<string, Promise<unknown>>();
  private activeCount = 0;
  private draining = false;
  private lastDispatchAt = 0;
  private cooldownUntil = 0;

  constructor(options: RateLimitQueueOptions) {
    this.maxPerMinute = Math.max(1, options.maxPerMinute);
    this.concurrency = Math.max(1, options.concurrency ?? 1);
    this.minSpacingMs = Math.max(0, options.minSpacingMs ?? 0);
    this.baseRetryDelayMs = options.baseRetryDelayMs ?? 4000;
    this.maxRetries = options.maxRetries ?? 0;
    this.onWait = options.onWait;
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? defaultSleep;
  }

  setLimits(maxPerMinute: number, minSpacingMs: number, concurrency?: number): void {
    this.maxPerMinute = Math.max(1, maxPerMinute);
    this.minSpacingMs = Math.max(0, minSpacingMs);
    if (typeof concurrency === "number" && Number.isFinite(concurrency)) {
      this.concurrency = Math.max(1, Math.floor(concurrency));
    }
  }

  setCooldown(untilMs: number): void {
    this.cooldownUntil = Math.max(this.cooldownUntil, untilMs);
  }

  getCooldownRemainingMs(): number {
    return Math.max(0, this.cooldownUntil - this.now());
  }

  enqueue<T>(
    task: () => Promise<T>,
    dedupeKey?: string,
    signal?: AbortSignal,
    background = false,
  ): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(new ScanCancelledError());
    }

    if (dedupeKey) {
      const existing = this.inFlightByKey.get(dedupeKey);
      if (existing) {
        if (!background) this.promote(dedupeKey);
        return existing as Promise<T>;
      }
    }

    const promise = new Promise<T>((resolve, reject) => {
      this.insert({ key: dedupeKey, background, signal, task, resolve: resolve as (value: unknown) => void, reject });
      void this.drain();
    });

    if (dedupeKey) {
      this.inFlightByKey.set(dedupeKey, promise);
      const cleanup = () => {
        if (this.inFlightByKey.get(dedupeKey) === promise) {
          this.inFlightByKey.delete(dedupeKey);
        }
      };
      // Attach both handlers with .then(cleanup, cleanup) so rejections never spawn an uncaught derived promise
      promise.then(cleanup, cleanup);
    }

    return promise;
  }

  private insert(item: QueueItem<unknown>): void {
    const firstBackground = item.background ? -1 : this.queue.findIndex((q) => q.background);
    if (firstBackground < 0) this.queue.push(item);
    else this.queue.splice(firstBackground, 0, item);
  }

  /** Somebody now waits for a request that was queued as an extra: it no longer comes last. */
  private promote(key: string): void {
    const at = this.queue.findIndex((q) => q.key === key && q.background);
    if (at < 0) return;
    const [item] = this.queue.splice(at, 1);
    this.insert({ ...item, background: false });
  }

  clearPending(reason = "Scan cancelled"): void {
    while (this.queue.length > 0) {
      const item = this.queue.shift();
      item?.reject(new ScanCancelledError(reason));
    }
  }

  /** Rejects only queued tasks whose AbortSignal is already aborted, leaving other domains untouched. */
  pruneAborted(reason = "Scan cancelled"): void {
    if (this.queue.length === 0) return;
    const keep: QueueItem<unknown>[] = [];
    while (this.queue.length > 0) {
      const item = this.queue.shift()!;
      if (item.signal?.aborted) {
        item.reject(new ScanCancelledError(reason));
      } else {
        keep.push(item);
      }
    }
    this.queue.push(...keep);
  }

  /**
   * Resolves when background work may use the queue: nothing waiting, no request in the last
   * moments (a page-by-page load leaves short gaps), and half of the minute's budget still free.
   */
  async whenQuiet(pollMs = 1000): Promise<void> {
    const gapMs = this.maxPerMinute <= 20 ? 4000 : 1500;
    for (;;) {
      const { pending, active, windowCount } = this.getStats();
      if (
        pending === 0 &&
        active === 0 &&
        this.now() - this.lastDispatchAt >= gapMs &&
        windowCount <= this.maxPerMinute / 2 &&
        this.getCooldownRemainingMs() === 0
      ) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }

  getStats(): { pending: number; active: number; windowCount: number } {
    this.pruneWindow();
    return {
      pending: this.queue.length,
      active: this.activeCount,
      windowCount: this.timestamps.length,
    };
  }

  private pruneWindow(): void {
    const cutoff = this.now() - 60_000;
    while (this.timestamps.length > 0 && this.timestamps[0] <= cutoff) {
      this.timestamps.shift();
    }
  }

  private getWaitInfo(background: boolean): { waitMs: number; reason: "cooldown" | "window" | null } {
    const now = this.now();
    if (this.cooldownUntil > now) {
      return { waitMs: this.cooldownUntil - now, reason: "cooldown" };
    }

    let waitMs = 0;
    let reason: "cooldown" | "window" | null = null;

    if (this.minSpacingMs > 0 && this.lastDispatchAt > 0) {
      const elapsed = now - this.lastDispatchAt;
      if (elapsed < this.minSpacingMs) {
        waitMs = this.minSpacingMs - elapsed;
      }
    }

    this.pruneWindow();
    // A small allowance (no login) has nothing to reserve: there the order alone has to do.
    const limit = background && this.maxPerMinute > 40 ? this.maxPerMinute - RESERVED_PER_MINUTE : this.maxPerMinute;
    if (this.timestamps.length >= limit) {
      const oldest = this.timestamps[this.timestamps.length - limit];
      const windowWait = oldest + 60_000 - now + 25;
      if (windowWait > waitMs) {
        waitMs = windowWait;
        reason = "window";
      }
    }

    return { waitMs, reason };
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;

    try {
      while (this.queue.length > 0) {
        const next = this.queue[0];
        if (next?.signal?.aborted) {
          this.queue.shift();
          next.reject(new ScanCancelledError());
          continue;
        }

        if (this.activeCount >= this.concurrency) {
          await this.sleep(25);
          continue;
        }

        const { waitMs, reason } = this.getWaitInfo(next.background);
        if (waitMs > 0) {
          // Nobody waits for background work, so it is not announced.
          if (reason && waitMs >= 1000 && !next.background) {
            this.onWait?.(waitMs, reason);
          }
          // Something the player opens can arrive at any moment while an extra waits.
          await this.sleep(Math.min(waitMs, next.background ? 50 : 1000));
          continue;
        }

        const item = this.queue.shift();
        if (!item) continue;
        if (item.signal?.aborted) {
          item.reject(new ScanCancelledError());
          continue;
        }

        const ts = this.now();
        this.timestamps.push(ts);
        this.lastDispatchAt = ts;
        this.activeCount += 1;
        void this.executeWithRetry(item)
          .finally(() => {
            this.activeCount -= 1;
          })
          .catch(() => {});
      }
    } finally {
      this.draining = false;
      if (this.queue.length > 0) {
        void this.drain();
      }
    }
  }

  /** Cancel ends the wait at once, so the place in the queue is free again. */
  private async sleepUnlessCancelled(ms: number, signal?: AbortSignal): Promise<void> {
    if (!signal) return this.sleep(ms);
    let wake = () => {};
    const cancelled = new Promise<void>((resolve) => (wake = resolve));
    signal.addEventListener("abort", wake, { once: true });
    await Promise.race([this.sleep(ms), cancelled]);
    signal.removeEventListener("abort", wake);
  }

  private async executeWithRetry<T>(item: QueueItem<T>): Promise<void> {
    let attempt = 0;
    while (true) {
      if (item.signal?.aborted) {
        item.reject(new ScanCancelledError());
        return;
      }
      try {
        const result = await item.task();
        item.resolve(result);
        return;
      } catch (err) {
        const isRateLimit = err instanceof RateLimitedError && err.status === 429;
        if (isRateLimit) {
          const cooldown = err.retryAfterMs ?? 65_000;
          this.cooldownUntil = Math.max(this.cooldownUntil, this.now() + cooldown);
        }
        if (!isRateLimit || attempt >= this.maxRetries) {
          item.reject(err);
          return;
        }
        attempt += 1;
        const backoff =
          err.retryAfterMs ?? this.baseRetryDelayMs * Math.pow(2, attempt - 1);
        await this.sleepUnlessCancelled(backoff, item.signal);
      }
    }
  }
}
