import { describe, expect, it } from "vitest";
import { withIngestEvents } from "./emitting";
import type { LogService } from "./types";

describe("withIngestEvents", () => {
  it("serializes ingests, reports busy and emits run:ingested per touched run", async () => {
    const emitted: string[] = [];
    let running = 0;
    let maxRunning = 0;
    const inner = {
      ingest: async () => {
        running++;
        maxRunning = Math.max(maxRunning, running);
        await new Promise((r) => setTimeout(r, 5));
        running--;
        return { runsUpdated: 2, records: 1, skipped: 0, runIds: ["a", "b"] };
      },
    } as unknown as LogService;
    const logs = withIngestEvents(inner, { emit: ((e: string, p: { runId: string }) => void emitted.push(`${e}:${p.runId}`)) as never });
    const p = Promise.all([logs.ingest(), logs.ingest({ sessionId: "x" })]);
    expect(logs.ingestBusy?.()).toBe(true);
    await p;
    expect(maxRunning).toBe(1);
    expect(logs.ingestBusy?.()).toBe(false);
    expect(emitted).toEqual(["run:ingested:a", "run:ingested:b", "run:ingested:a", "run:ingested:b"]);
  });
});
