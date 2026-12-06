import type { EventBus } from "../events";
import type { IngestOptions, IngestResult, LogService } from "./types";

/**
 * Wraps a log service so every ingest in the plugin is serialized (no two overlap) and announces the runs it touched
 * as `run:ingested`. The service itself stays bus-free so the CLI can share it.
 */
export function withIngestEvents<T extends LogService>(logs: T, events: Pick<EventBus, "emit">): T {
  let tail: Promise<unknown> = Promise.resolve();
  let pending = 0;
  const wrapped = Object.create(logs) as T;
  wrapped.ingestBusy = () => pending > 0;
  wrapped.ingest = (opts?: IngestOptions): Promise<IngestResult> => {
    pending++;
    const run = tail.then(async () => {
      const result = await logs.ingest(opts);
      for (const runId of result.runIds ?? []) events.emit("run:ingested", { runId });
      return result;
    });
    tail = run.catch(() => undefined);
    return run.finally(() => {
      pending--;
    });
  };
  return wrapped;
}
