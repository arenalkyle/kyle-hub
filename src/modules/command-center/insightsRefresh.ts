// Scheduling for the Agent insights view (28.2): pure over injected clock and timers so it is unit-tested.
// Triggers coalesce (debounce, trailing edge), one fetch is in flight at a time for triggers, a request sequence number
// drops stale responses, timers run only while visible, and hidden changes are remembered (dirty) until shown.

export interface Timers {
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(h: number): void;
  setInterval(fn: () => void, ms: number): number;
  clearInterval(h: number): void;
}

export interface RefreshDeps<T> {
  now(): number;
  timers: Timers;
  /** Loads the data for the view's current filter. */
  fetch(): Promise<T>;
  /** Applies the newest response (never a stale one). */
  apply(value: T): void;
  onError(e: unknown): void;
  onBusy(busy: boolean): void;
  /** Drops the service cache (the run index changed behind our back). */
  invalidate(): void;
  /** Mtime of the run index files; 0 when none. */
  indexStamp(): number;
  /** Claude conversation ids of sessions running now. */
  liveSessions(): string[];
  ingest(sessionId: string): Promise<unknown>;
  /** An ingest is running somewhere else in the plugin. */
  ingestBusy?(): boolean;
  debounceMs?: number;
  /** Longest a steady burst of triggers can delay a refresh. */
  maxWaitMs?: number;
  pollMs?: number;
  liveMs?: number;
}

export interface InsightsRefresh {
  /** Something changed: refresh after the debounce (or when shown, if hidden). */
  trigger(): void;
  /** Refresh immediately and supersede any fetch in flight (filter changes, first load). */
  refreshNow(): void;
  setVisible(visible: boolean): void;
  /** Epoch ms of the last applied response, undefined before the first. */
  lastUpdated(): number | undefined;
  /** Stops everything; later calls are no-ops. */
  dispose(): void;
}

export function createInsightsRefresh<T>(d: RefreshDeps<T>): InsightsRefresh {
  const debounceMs = d.debounceMs ?? 1500;
  const maxWaitMs = d.maxWaitMs ?? 6000;
  const pollMs = d.pollMs ?? 15_000;
  const liveMs = d.liveMs ?? 30_000;
  let visible = false;
  let disposed = false;
  let dirty = true;
  let seq = 0;
  let flights = 0;
  let followUp = false;
  let updated: number | undefined;
  let debounce: number | undefined;
  let firstTrigger = 0;
  let pollH: number | undefined;
  let liveH: number | undefined;
  let stamp: number | undefined;
  let liveBusy = false;

  const clearDebounce = (): void => {
    if (debounce !== undefined) d.timers.clearTimeout(debounce);
    debounce = undefined;
  };

  const start = (): void => {
    dirty = false;
    const mine = ++seq;
    flights++;
    if (flights === 1) d.onBusy(true);
    d.fetch().then(
      (v) => {
        if (disposed || mine !== seq) return;
        updated = d.now();
        d.apply(v);
      },
      (e) => {
        if (disposed || mine !== seq) return;
        d.onError(e);
      },
    ).finally(() => {
      flights--;
      if (disposed) return;
      if (flights === 0) {
        d.onBusy(false);
        if (followUp) {
          followUp = false;
          if (visible) start();
        }
      }
    });
  };

  const fire = (): void => {
    debounce = undefined;
    if (disposed || !visible) return;
    if (flights > 0) followUp = true;
    else start();
  };

  const poll = (): void => {
    const s = d.indexStamp();
    if (stamp !== undefined && s !== stamp) {
      stamp = s;
      d.invalidate();
      api.trigger();
    }
    stamp = s;
  };

  const live = (): void => {
    if (liveBusy || d.ingestBusy?.()) return;
    const ids = d.liveSessions();
    if (ids.length === 0) return;
    liveBusy = true;
    void (async () => {
      try {
        for (const id of ids) {
          if (disposed || !visible) break;
          await d.ingest(id).catch(() => undefined);
        }
      } finally {
        liveBusy = false;
        // Our own ingest moved the index; do not report that as an outside change.
        if (!disposed) stamp = d.indexStamp();
      }
    })();
  };

  const stopTimers = (): void => {
    if (pollH !== undefined) d.timers.clearInterval(pollH);
    if (liveH !== undefined) d.timers.clearInterval(liveH);
    pollH = liveH = undefined;
  };

  const api: InsightsRefresh = {
    trigger() {
      if (disposed) return;
      dirty = true;
      if (!visible) return;
      const t = d.now();
      if (debounce === undefined) firstTrigger = t;
      else d.timers.clearTimeout(debounce);
      debounce = d.timers.setTimeout(fire, Math.max(0, Math.min(debounceMs, firstTrigger + maxWaitMs - t)));
    },
    refreshNow() {
      if (disposed) return;
      clearDebounce();
      followUp = false;
      start();
    },
    setVisible(v) {
      if (disposed || v === visible) return;
      visible = v;
      if (!v) {
        clearDebounce();
        stopTimers();
        return;
      }
      stamp = d.indexStamp();
      pollH = d.timers.setInterval(poll, pollMs);
      liveH = d.timers.setInterval(live, liveMs);
      if (dirty) api.refreshNow();
    },
    lastUpdated: () => updated,
    dispose() {
      if (disposed) return;
      clearDebounce();
      stopTimers();
      disposed = true;
      seq++;
    },
  };
  return api;
}

/** "just now", "12s ago", "3 min ago", "2 h ago". */
export function formatAgo(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}
