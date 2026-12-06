import { describe, expect, it } from "vitest";
import { createInsightsRefresh, formatAgo, type RefreshDeps, type Timers } from "./insightsRefresh";

function fake() {
  let t = 0;
  let id = 0;
  const timeouts = new Map<number, { at: number; fn: () => void }>();
  const intervals = new Map<number, { every: number; next: number; fn: () => void }>();
  const timers: Timers = {
    setTimeout: (fn, ms) => (timeouts.set(++id, { at: t + ms, fn }), id),
    clearTimeout: (h) => void timeouts.delete(h),
    setInterval: (fn, ms) => (intervals.set(++id, { every: ms, next: t + ms, fn }), id),
    clearInterval: (h) => void intervals.delete(h),
  };
  const advance = (ms: number): void => {
    const end = t + ms;
    for (;;) {
      const cands = [...[...timeouts].map(([k, v]) => ({ k, at: v.at, kind: "t" as const })), ...[...intervals].map(([k, v]) => ({ k, at: v.next, kind: "i" as const }))].filter((c) => c.at <= end).sort((a, b) => a.at - b.at);
      const c = cands[0];
      if (!c) break;
      t = c.at;
      if (c.kind === "t") {
        const x = timeouts.get(c.k)!;
        timeouts.delete(c.k);
        x.fn();
      } else {
        const x = intervals.get(c.k)!;
        x.next += x.every;
        x.fn();
      }
    }
    t = end;
  };
  return { now: () => t, timers, advance, pending: () => timeouts.size + intervals.size };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function setup(over: Partial<RefreshDeps<number>> = {}) {
  const f = fake();
  const fetches: { resolve(v: number): void; reject(e: unknown): void }[] = [];
  const log = { applied: [] as number[], errors: 0, busy: [] as boolean[], invalidated: 0, ingested: [] as string[] };
  let stamp = 100;
  let live: string[] = [];
  const ctl = createInsightsRefresh<number>({
    now: f.now,
    timers: f.timers,
    fetch: () => new Promise<number>((resolve, reject) => fetches.push({ resolve, reject })),
    apply: (v) => log.applied.push(v),
    onError: () => log.errors++,
    onBusy: (b) => log.busy.push(b),
    invalidate: () => log.invalidated++,
    indexStamp: () => stamp,
    liveSessions: () => live,
    ingest: async (id) => void log.ingested.push(id),
    ...over,
  });
  return { f, ctl, fetches, log, setStamp: (n: number) => (stamp = n), setLive: (l: string[]) => (live = l) };
}

describe("insights refresh controller", () => {
  it("coalesces a burst of triggers into one refresh after the debounce", async () => {
    const s = setup();
    s.ctl.setVisible(true);
    s.fetches[0]!.resolve(0);
    await flush();
    const before = s.fetches.length;
    for (let i = 0; i < 5; i++) {
      s.ctl.trigger();
      s.f.advance(300);
    }
    expect(s.fetches.length).toBe(before);
    s.f.advance(1500);
    expect(s.fetches.length).toBe(before + 1);
  });

  it("a steady burst cannot postpone the refresh past the max wait", async () => {
    const s = setup({ maxWaitMs: 4000 });
    s.ctl.setVisible(true);
    s.fetches[0]!.resolve(0);
    await flush();
    const before = s.fetches.length;
    for (let i = 0; i < 20; i++) {
      s.ctl.trigger();
      s.f.advance(1000);
    }
    expect(s.fetches.length).toBeGreaterThan(before);
  });

  it("a trigger during a fetch gives exactly one follow-up", async () => {
    const s = setup();
    s.ctl.setVisible(true);
    expect(s.fetches.length).toBe(1);
    s.ctl.trigger();
    s.f.advance(1500);
    s.ctl.trigger();
    s.f.advance(1500);
    expect(s.fetches.length).toBe(1);
    s.fetches[0]!.resolve(1);
    await flush();
    expect(s.fetches.length).toBe(2);
    s.fetches[1]!.resolve(2);
    await flush();
    expect(s.fetches.length).toBe(2);
    expect(s.log.applied).toEqual([1, 2]);
    expect(s.log.busy).toEqual([true, false, true, false]);
  });

  it("drops a stale response that arrives after a newer one", async () => {
    const s = setup();
    s.ctl.setVisible(true);
    s.ctl.refreshNow();
    expect(s.fetches.length).toBe(2);
    s.fetches[1]!.resolve(2);
    await flush();
    s.fetches[0]!.resolve(1);
    await flush();
    expect(s.log.applied).toEqual([2]);
    expect(s.log.busy).toEqual([true, false]);
  });

  it("keeps the last data and reports an error when a fetch fails", async () => {
    const s = setup();
    s.ctl.setVisible(true);
    s.fetches[0]!.resolve(1);
    await flush();
    s.ctl.refreshNow();
    s.fetches[1]!.reject(new Error("boom"));
    await flush();
    expect(s.log.errors).toBe(1);
    expect(s.log.applied).toEqual([1]);
  });

  it("hidden then dirty then shown refreshes once, immediately", async () => {
    const s = setup();
    s.ctl.setVisible(true);
    s.fetches[0]!.resolve(1);
    await flush();
    s.ctl.setVisible(false);
    s.ctl.trigger();
    s.ctl.trigger();
    s.f.advance(60_000);
    expect(s.fetches.length).toBe(1);
    expect(s.f.pending()).toBe(0);
    s.ctl.setVisible(true);
    expect(s.fetches.length).toBe(2);
  });

  it("shown again with nothing changed does not refresh", async () => {
    const s = setup();
    s.ctl.setVisible(true);
    s.fetches[0]!.resolve(1);
    await flush();
    s.ctl.setVisible(false);
    s.ctl.setVisible(true);
    expect(s.fetches.length).toBe(1);
  });

  it("an index mtime change invalidates the service and refreshes", async () => {
    const s = setup();
    s.ctl.setVisible(true);
    s.fetches[0]!.resolve(1);
    await flush();
    s.f.advance(15_000);
    expect(s.log.invalidated).toBe(0);
    s.setStamp(200);
    s.f.advance(15_000);
    expect(s.log.invalidated).toBe(1);
    s.f.advance(1500);
    expect(s.fetches.length).toBe(2);
    s.f.advance(15_000);
    expect(s.log.invalidated).toBe(1);
  });

  it("ingests live sessions every 30 s, single-flight, and not while another ingest runs", async () => {
    let release!: () => void;
    let busy = false;
    const calls: string[] = [];
    const s = setup({
      ingest: (id) => {
        calls.push(id);
        return new Promise<void>((r) => (release = r));
      },
      ingestBusy: () => busy,
    });
    s.ctl.setVisible(true);
    s.setLive(["a"]);
    s.f.advance(30_000);
    expect(calls).toEqual(["a"]);
    s.f.advance(60_000);
    expect(calls).toEqual(["a"]);
    release();
    await flush();
    busy = true;
    s.f.advance(30_000);
    expect(calls).toEqual(["a"]);
    busy = false;
    s.f.advance(30_000);
    expect(calls).toEqual(["a", "a"]);
  });

  it("does not ingest with no live session or while hidden", async () => {
    const s = setup();
    s.ctl.setVisible(true);
    s.f.advance(30_000);
    expect(s.log.ingested).toEqual([]);
    s.setLive(["a"]);
    s.ctl.setVisible(false);
    s.f.advance(120_000);
    expect(s.log.ingested).toEqual([]);
  });

  it("dispose clears every timer and ignores late responses", async () => {
    const s = setup();
    s.ctl.setVisible(true);
    s.ctl.trigger();
    s.ctl.dispose();
    expect(s.f.pending()).toBe(0);
    s.fetches[0]!.resolve(9);
    await flush();
    expect(s.log.applied).toEqual([]);
    s.ctl.trigger();
    s.ctl.setVisible(true);
    expect(s.f.pending()).toBe(0);
  });
});

describe("formatAgo", () => {
  it("reads naturally", () => {
    expect(formatAgo(2000)).toBe("just now");
    expect(formatAgo(12_000)).toBe("12s ago");
    expect(formatAgo(180_000)).toBe("3 min ago");
    expect(formatAgo(7_300_000)).toBe("2 h ago");
  });
});
