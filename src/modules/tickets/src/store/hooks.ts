import { useCallback, useMemo, useSyncExternalStore } from "react";
import { parsePrUrl, type PrInfo } from "../../../../core/domain/pr";
import type { Issue, Project, Settings } from "../../../../core/domain/types";
import { usePlugin } from "../views/PluginContext";
import type { IssueStore } from "./IssueStore";

function useStoreSelector<T>(select: (s: IssueStore) => T): T {
  const { store } = usePlugin();
  const subscribe = useCallback((cb: () => void) => store.on("change", cb), [store]);
  return useSyncExternalStore(subscribe, () => select(store));
}

export const useIssues = (): readonly Issue[] => useStoreSelector((s) => s.getIssues());
export const useProjects = (): readonly Project[] => useStoreSelector((s) => s.getProjects());
export const useIssue = (id: string): Issue | undefined => useStoreSelector((s) => s.getIssue(id));

/** Current settings object; changes identity whenever `plugin.updateSettings` runs. */
export function useSettings(): Settings {
  const plugin = usePlugin();
  const subscribe = useCallback((cb: () => void) => plugin.onSettingsChange(cb), [plugin]);
  return useSyncExternalStore(subscribe, () => plugin.data.settings);
}

export const useStoreReady = (): boolean => useStoreSelector((s) => s.isReady());

export interface PrEntry {
  url: string;
  /** Canonical github.com URL, or null when the stored text is not a PR URL. */
  canonical: string | null;
  /** Live info once fetched; undefined means show a plain link. */
  info?: PrInfo;
}

/** Stored PR urls joined with cached live state; re-renders when the PR cache changes. */
export function usePrs(urls: readonly string[]): PrEntry[] {
  const { prs } = usePlugin();
  const subscribe = useCallback((cb: () => void) => prs.subscribe(cb), [prs]);
  const version = useSyncExternalStore(subscribe, () => prs.getVersion());
  const key = urls.join("\n");
  return useMemo(() => urls.map((url) => {
    const canonical = parsePrUrl(url)?.url ?? null;
    return { url, canonical, info: canonical ? prs.get(canonical) : undefined };
    // Keyed on the joined urls (`key`), not the array identity, which changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [prs, key, version]);
}

/** Why the ticket's launched run needs a human (permission prompt, stalled, no summary), or undefined. Transient; from the term module. */
export function useAttention(id: string): string | undefined {
  const { hub } = usePlugin();
  const svc = hub.services.get("attention");
  const subscribe = useCallback((cb: () => void) => (svc ? svc.subscribe(cb) : () => undefined), [svc]);
  return useSyncExternalStore(subscribe, () => svc?.get(id)?.reason);
}

/** Reveals the session of the ticket's run, when one needs attention. */
export function useFocusRun(id: string): () => void {
  const { hub } = usePlugin();
  return useCallback(() => void hub.services.get("attention")?.focus(id), [hub, id]);
}
