import { priceFor } from "./prices";
import type { DerivedRecord, PriceTable } from "./types";

/**
 * Carried cost of tool results, derived at read time. A result stays in context for every later assistant
 * turn of the run, so `carriedTokens = resultTokens x laterTurns`, where laterTurns is the run's usage-record
 * count minus the call's `turn` (usage records seen when it was made). Nothing is written back: a live
 * session is ingested in several passes and the later-turn count keeps growing, so stored values would go stale.
 * `carriedUsd` prices the tokens at the cache-read rate of the run's last usage model (absent when unpriced).
 * Returns new records; inputs are not mutated. Records without `resultTokens`/`turn` pass through.
 */
export function withCarried(records: readonly DerivedRecord[], prices?: PriceTable): DerivedRecord[] {
  let turns = 0;
  let model: string | undefined;
  for (const r of records) {
    if (r.type !== "usage") continue;
    turns++;
    if (typeof r.model === "string") model = r.model;
  }
  const price = priceFor(model, prices);
  return records.map((r) => {
    if ((r.type !== "tool_call" && r.type !== "file_read") || typeof r.resultTokens !== "number" || typeof r.turn !== "number") return r;
    const carriedTokens = r.resultTokens * Math.max(0, turns - r.turn);
    return { ...r, carriedTokens, ...(price ? { carriedUsd: (carriedTokens * price.cacheRead) / 1e6 } : {}) };
  });
}
