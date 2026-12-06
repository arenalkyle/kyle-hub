import type { EventBus } from "../events";
import { aggregateInsights, type InsightsFilter, type InsightsResult } from "./insights";
import type { DerivedRecord, LogService, PriceTable } from "./types";

/** Cross-module insights over the derived logs: cached per filter, invalidated when a run is ingested. */
export interface InsightsService {
  get(filter?: InsightsFilter): Promise<InsightsResult>;
  /** Fires (after the cache is dropped) whenever new log data may change the tables; returns an unsubscribe function. */
  onChange(cb: () => void): () => void;
  /** Drops the cache and notifies like a `run:ingested` would; for changes the plugin cannot see (ingest by another process). */
  invalidate(): void;
}

const filterKey = (f: InsightsFilter): string => JSON.stringify([f.repo ?? null, f.accountId ?? null, f.profile ?? null, f.since ?? null]);

/** Reads the filtered runs and their records, then aggregates; shared by the service and the CLI. */
export async function collectInsights(svc: Pick<LogService, "runs" | "records">, filter: InsightsFilter, prices?: PriceTable): Promise<InsightsResult> {
  const runs = await svc.runs({ repo: filter.repo, accountId: filter.accountId, profile: filter.profile, since: filter.since });
  const records = new Map<string, DerivedRecord[]>();
  for (const run of runs) {
    const list: DerivedRecord[] = [];
    for await (const rec of svc.records(run.runId)) list.push(rec);
    records.set(run.runId, list);
  }
  return aggregateInsights(runs, records, filter, prices);
}

export function createInsightsService(logs: () => Pick<LogService, "runs" | "records">, events: Pick<EventBus, "on" | "emit">, prices: () => PriceTable | undefined = () => undefined): InsightsService & { dispose(): void } {
  const cache = new Map<string, Promise<InsightsResult>>();
  const listeners = new Set<() => void>();
  const invalidate = (): void => {
    cache.clear();
    for (const cb of [...listeners]) {
      try {
        cb();
      } catch (e) {
        console.error("kyle-hub: insights listener failed", e);
      }
    }
    events.emit("insights:changed", {});
  };
  const off = events.on("run:ingested", invalidate);
  return {
    invalidate,
    get(filter = {}) {
      const key = filterKey(filter);
      let hit = cache.get(key);
      if (!hit) {
        hit = collectInsights(logs(), filter, prices());
        cache.set(key, hit);
        hit.catch(() => cache.delete(key));
      }
      return hit;
    },
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    dispose: () => off(),
  };
}
