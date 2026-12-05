import type { BackdropScene, BackdropService } from "../../core";

export interface BackdropRegistryOptions {
  /** Every scene, available or not, in cycle order. */
  all: BackdropScene[];
  /** The stored choice (may name a scene that is unavailable right now). */
  choice(): string;
  /** Persists the choice. */
  store(id: string): Promise<void>;
}

/** The service plus `notify`, for changes that do not go through `select` (e.g. a scene option). */
export type BackdropRegistry = BackdropService & { notify(): void };

/** Pure scene registry (ADR-0015): availability is checked on every call; selection falls back to the first available scene. */
export function createBackdropRegistry(opts: BackdropRegistryOptions): BackdropRegistry {
  const listeners = new Set<() => void>();
  const available = (): BackdropScene[] => opts.all.filter((s) => s.available());
  const selected = (): string => {
    const avail = available();
    const want = opts.choice();
    return avail.some((s) => s.id === want) ? want : (avail[0]?.id ?? "");
  };
  const notify = (): void => {
    for (const cb of [...listeners]) cb();
  };
  const select = async (id: string): Promise<void> => {
    if (id === selected() || !available().some((s) => s.id === id)) return;
    await opts.store(id);
    notify();
  };
  return {
    scenes: available,
    selected,
    select,
    async cycle(): Promise<void> {
      const avail = available();
      if (avail.length === 0) return;
      const i = avail.findIndex((s) => s.id === selected());
      const next = avail[(i + 1) % avail.length];
      if (next) await select(next.id);
    },
    onChange(cb: () => void): () => void {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    notify,
  };
}
