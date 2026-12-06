import { ItemView, type WorkspaceLeaf } from "obsidian";
import type { Hub } from "../../core";
import { accountsOf } from "../../core/accounts";
import type { InsightsResult } from "../../core/logs/insights";
import type { RunIndexEntry } from "../../core/logs/types";
import { vaultProfileOf } from "../../core/profile";
import { createInsightsRefresh, formatAgo, type InsightsRefresh } from "./insightsRefresh";
import {
  COLUMNS,
  applyRefresh,
  RANGES,
  TABS,
  TAB_LABELS,
  cellText,
  filterOptions,
  formatTokens,
  formatUsd,
  formatWhen,
  initialState,
  isTableTab,
  rowKey,
  sessionsFor,
  setFilter,
  setScroll,
  setTab,
  sortOf,
  tabRows,
  toInsightsFilter,
  toggleExpanded,
  toggleSort,
  type InsightsViewState,
  type Row,
  type TableTab,
} from "./insightsModel";

export const INSIGHTS_VIEW_TYPE = "kh-insights";

interface Loaded {
  result: InsightsResult;
  runs: RunIndexEntry[];
  scope: RunIndexEntry[];
}

interface RowEls {
  tr: HTMLElement;
  detail?: HTMLElement;
}

/** Agent insights (28.1): tables over the `insights` service. State lives in `insightsModel`; rows are keyed so a refresh patches them. */
export class InsightsView extends ItemView {
  private state: InsightsViewState = initialState();
  private result: InsightsResult | undefined;
  private runs = new Map<string, RunIndexEntry>();
  private options = { repos: [] as string[], accounts: [] as string[] };
  private ctl: InsightsRefresh | undefined;
  private statusEl!: HTMLElement;
  private errorEl!: HTMLElement;
  private agoTimer: number | undefined;
  private io: IntersectionObserver | undefined;
  private flashTimers = new Set<number>();
  private restoring = false;
  private lastError: string | undefined;
  private offs: (() => void)[] = [];
  private totalsEl!: HTMLElement;
  private repoSel!: HTMLSelectElement;
  private accountSel!: HTMLSelectElement;
  private rangeBtns = new Map<string, HTMLElement>();
  private tabBtns = new Map<string, HTMLElement>();
  private bodyEl!: HTMLElement;
  private tableKey = "";
  private thead: HTMLElement | undefined;
  private tbody: HTMLElement | undefined;
  private rows = new Map<string, RowEls>();

  constructor(leaf: WorkspaceLeaf, private readonly hub: Hub) {
    super(leaf);
  }

  getViewType(): string { return INSIGHTS_VIEW_TYPE; }
  getDisplayText(): string { return "Agent insights"; }
  override getIcon(): string { return "bar-chart-3"; }

  override async onOpen(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass("kh-cc-insights");
    const head = root.createDiv({ cls: "kh-cc-insights-head" });
    this.totalsEl = head.createDiv({ cls: "kh-cc-insights-totals" });
    this.statusEl = head.createDiv({ cls: "kh-cc-insights-status" });
    this.errorEl = root.createDiv({ cls: "kh-cc-insights-error" });
    const bar = root.createDiv({ cls: "kh-cc-insights-filters" });
    this.repoSel = bar.createEl("select", { cls: "dropdown" });
    this.repoSel.onchange = () => this.change(setFilter(this.state, { repo: this.repoSel.value || undefined }));
    this.accountSel = bar.createEl("select", { cls: "dropdown" });
    this.accountSel.onchange = () => this.change(setFilter(this.state, { accountId: this.accountSel.value || undefined }));
    const ranges = bar.createDiv({ cls: "kh-cc-insights-ranges" });
    for (const r of RANGES) {
      const b = ranges.createEl("button", { text: r, cls: "kh-cc-insights-range" });
      b.onclick = () => this.change(setFilter(this.state, { range: r }));
      this.rangeBtns.set(r, b);
    }
    const tabs = root.createDiv({ cls: "kh-cc-insights-tabs" });
    for (const t of TABS) {
      const b = tabs.createEl("button", { text: TAB_LABELS[t], cls: "kh-cc-insights-tab" });
      b.onclick = () => {
        this.state = setTab(this.state, t);
        this.render();
      };
      this.tabBtns.set(t, b);
    }
    this.bodyEl = root.createDiv({ cls: "kh-cc-insights-body" });
    this.bodyEl.addEventListener("scroll", () => {
      if (!this.restoring) this.state = setScroll(this.state, this.bodyEl.scrollTop);
    });
    const { events, services } = this.hub;
    this.ctl = createInsightsRefresh<Loaded | undefined>({
      now: () => Date.now(),
      timers: { setTimeout: (fn, ms) => window.setTimeout(fn, ms), clearTimeout: (h) => window.clearTimeout(h), setInterval: (fn, ms) => window.setInterval(fn, ms), clearInterval: (h) => window.clearInterval(h) },
      fetch: () => this.loadData(),
      apply: (v) => this.applyLoaded(v),
      onError: (e) => {
        console.error("kyle-hub: insights refresh failed", e);
        this.lastError = e instanceof Error ? e.message : String(e);
        this.paintStatus();
      },
      onBusy: (busy) => this.statusEl.toggleClass("is-busy", busy),
      invalidate: () => services.get("insights")?.invalidate(),
      indexStamp: () => services.get("logs")?.indexMtimeMs?.() ?? 0,
      liveSessions: () =>
        (services.get("sessions")?.list() ?? []).flatMap((x) => (x.kind === "claude" && x.state !== "exited" && x.state !== "finished" && x.claudeSessionId ? [x.claudeSessionId] : [])),
      ingest: (id) => services.get("logs")?.ingest({ sessionId: id }) ?? Promise.resolve(),
      ingestBusy: () => services.get("logs")?.ingestBusy?.() ?? false,
    });
    const poke = (): void => this.ctl?.trigger();
    this.offs.push(events.on("insights:changed", poke), events.on("retro:completed", poke));
    // A session ending ingests (which announces run:ingested); the extra nudge covers sessions that end without new data.
    this.offs.push(events.on("session:ended", poke));
    this.io = new IntersectionObserver(() => this.syncVisible());
    this.io.observe(this.containerEl);
    const onDoc = (): void => this.syncVisible();
    document.addEventListener("visibilitychange", onDoc);
    this.offs.push(() => document.removeEventListener("visibilitychange", onDoc));
    this.render();
    this.syncVisible();
    this.ctl.refreshNow();
  }

  override async onClose(): Promise<void> {
    this.ctl?.dispose();
    this.ctl = undefined;
    this.io?.disconnect();
    this.io = undefined;
    this.stopAgo();
    this.flashTimers.forEach((t) => window.clearTimeout(t));
    this.flashTimers.clear();
    this.offs.forEach((o) => o());
    this.offs = [];
  }

  private syncVisible(): void {
    const shown = !document.hidden && this.containerEl.isShown();
    this.ctl?.setVisible(shown);
    if (shown) {
      this.paintStatus();
      this.agoTimer ??= window.setInterval(() => this.paintStatus(), 1000);
    } else this.stopAgo();
  }

  private stopAgo(): void {
    if (this.agoTimer !== undefined) window.clearInterval(this.agoTimer);
    this.agoTimer = undefined;
  }

  private paintStatus(): void {
    const at = this.ctl?.lastUpdated();
    this.statusEl.setText(at === undefined ? "" : `Updated ${formatAgo(Date.now() - at)}`);
    this.errorEl.setText(this.lastError ? `Refresh failed (${this.lastError}); showing the last data.` : "");
  }

  private change(next: InsightsViewState): void {
    this.state = next;
    this.render();
    this.ctl?.refreshNow();
  }

  /** Loads insights and runs for the current filter (the `since` bound is minute-aligned so the service cache can hit). */
  private async loadData(): Promise<Loaded | undefined> {
    const svc = this.hub.services.get("insights");
    const logs = this.hub.services.get("logs");
    if (!svc || !logs) return undefined;
    const profile = vaultProfileOf(this.hub.settings.module("core"));
    const f = toInsightsFilter(this.state.filter, Math.floor(Date.now() / 60_000) * 60_000, profile);
    const [result, runs, scope] = await Promise.all([svc.get(f), logs.runs({ profile, ...(f.since ? { since: f.since } : {}), ...(f.repo ? { repo: f.repo } : {}), ...(f.accountId ? { accountId: f.accountId } : {}) }), logs.runs({ profile, ...(f.since ? { since: f.since } : {}) })]);
    return { result, runs, scope };
  }

  private applyLoaded(v: Loaded | undefined): void {
    this.lastError = undefined;
    if (v) {
      this.result = v.result;
      this.runs = new Map(v.runs.map((r) => [r.runId, r]));
      this.options = filterOptions(v.scope);
      this.state = applyRefresh(this.state, v.result);
    } else this.result = undefined;
    this.render();
    this.paintStatus();
  }

  private flash(td: HTMLElement): void {
    td.classList.remove("is-flash");
    void td.offsetWidth;
    td.classList.add("is-flash");
    const t = window.setTimeout(() => {
      td.classList.remove("is-flash");
      this.flashTimers.delete(t);
    }, 1000);
    this.flashTimers.add(t);
  }

  private render(): void {
    this.restoring = true;
    try {
      this.draw();
    } finally {
      // Layout-driven scroll events arrive after this frame; ignore them so they cannot overwrite the saved position.
      requestAnimationFrame(() => requestAnimationFrame(() => (this.restoring = false)));
    }
  }

  private draw(): void {
    const { state, result } = this;
    const t = result?.totals;
    this.totalsEl.setText(t ? `${t.runs} runs · ${formatUsd(t.costUsd)} cost · ${formatUsd(t.carriedUsd)} carried` : "");
    this.fillSelect(this.repoSel, "All repos", this.options.repos.map((r) => [r, r]), state.filter.repo);
    const labels = new Map(accountsOf(this.hub.settings.module("core")).list.map((a) => [a.id, a.label]));
    this.fillSelect(this.accountSel, "All accounts", this.options.accounts.map((a) => [a, labels.get(a) ?? a]), state.filter.accountId);
    this.rangeBtns.forEach((b, r) => b.toggleClass("is-active", r === state.filter.range));
    this.tabBtns.forEach((b, id) => b.toggleClass("is-active", id === state.tab));
    if (!isTableTab(state.tab)) {
      this.dropTable();
      this.bodyEl.empty();
      this.bodyEl.createDiv({ cls: "kh-cc-insights-empty", text: "Coming in retro v2" });
      return;
    }
    if (!result) {
      this.dropTable();
      this.bodyEl.empty();
      const off = !this.hub.services.get("insights");
      this.bodyEl.createDiv({ cls: "kh-cc-insights-empty", text: off ? "The logs are off, so there are no insights." : "Loading…" });
      return;
    }
    this.renderTable(state.tab, result);
    this.bodyEl.scrollTop = state.scroll;
  }

  private fillSelect(sel: HTMLSelectElement, all: string, opts: [string, string][], value: string | undefined): void {
    const want = ["", ...opts.map((o) => o[0])];
    if (want.join("\n") !== Array.from(sel.options, (o) => o.value).join("\n")) {
      sel.empty();
      sel.createEl("option", { value: "", text: all });
      for (const [v, l] of opts) sel.createEl("option", { value: v, text: l });
    }
    sel.value = value ?? "";
  }

  private dropTable(): void {
    this.tableKey = "";
    this.thead = this.tbody = undefined;
    this.rows.clear();
  }

  private renderTable(tab: TableTab, result: InsightsResult): void {
    const cols = COLUMNS[tab];
    const sort = sortOf(this.state, tab);
    if (this.tableKey !== tab || !this.tbody) {
      this.bodyEl.empty();
      this.rows.clear();
      const table = this.bodyEl.createEl("table", { cls: "kh-cc-insights-table" });
      this.thead = table.createEl("thead");
      this.tbody = table.createEl("tbody");
      this.tableKey = tab;
    }
    const head = this.thead!;
    head.empty();
    const hr = head.createEl("tr");
    hr.createEl("th", { cls: "kh-cc-insights-twisty" });
    for (const c of cols) {
      const th = hr.createEl("th", { text: c.label + (sort.key === c.key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""), cls: `kh-cc-insights-th${c.numeric ? " is-num" : ""}` });
      th.onclick = () => {
        this.state = toggleSort(this.state, tab, c.key);
        this.render();
      };
    }
    const sorted = tabRows(result, tab, sort);
    if (sorted.length === 0) {
      this.tbody!.empty();
      this.rows.clear();
      this.tbody!.createEl("tr").createEl("td", { cls: "kh-cc-insights-empty", text: "No data in this range.", attr: { colspan: String(cols.length + 1) } });
      return;
    }
    this.reconcile(tab, sorted);
  }

  /** Patches the keyed rows in place: reuse, update text, reorder, drop the rest. */
  private reconcile(tab: TableTab, sorted: Row[]): void {
    const tbody = this.tbody!;
    if (this.rows.size === 0) tbody.empty();
    const cols = COLUMNS[tab];
    const keep = new Set<string>();
    let anchor: Element | null = tbody.firstElementChild;
    for (const row of sorted) {
      const key = rowKey(tab, row);
      keep.add(key);
      let els = this.rows.get(key);
      const fresh = !els;
      if (!els) {
        const tr = document.createElement("tr");
        tr.className = "kh-cc-insights-row";
        tr.appendChild(document.createElement("td")).className = "kh-cc-insights-twisty";
        for (const c of cols) tr.appendChild(document.createElement("td")).className = `kh-cc-insights-td${c.numeric ? " is-num" : ""}${c.key === cols[0]!.key ? " is-key" : ""}`;
        tr.onclick = () => {
          this.state = toggleExpanded(this.state, key);
          this.render();
        };
        els = { tr };
        this.rows.set(key, els);
      }
      const cells = els.tr.children;
      const open = this.state.expanded.includes(key);
      els.tr.classList.toggle("is-open", open);
      (cells[0] as HTMLElement).textContent = open ? "▾" : "▸";
      cols.forEach((c, i) => {
        const td = cells[i + 1] as HTMLElement;
        const text = cellText(c, row);
        if (c.tag) {
          if (td.firstChild === null || (td.firstChild as HTMLElement).textContent !== text) {
            td.textContent = "";
            td.createSpan({ cls: `kh-cc-insights-tag is-${text}`, text });
          }
        } else if (td.textContent !== text) {
          const had = td.textContent !== "";
          td.textContent = text;
          if (!fresh && had && c.numeric) this.flash(td);
          td.title = i === 0 ? text : "";
        }
      });
      if (open) {
        const d = els.detail ?? (els.detail = document.createElement("tr"));
        d.className = "kh-cc-insights-detail";
        this.fillDetail(d, row, cols.length + 1);
      } else if (els.detail) {
        els.detail.remove();
        els.detail = undefined;
      }
      for (const el of els.detail ? [els.tr, els.detail] : [els.tr]) {
        if (el === anchor) anchor = anchor.nextElementSibling;
        else tbody.insertBefore(el, anchor);
      }
    }
    for (const [key, els] of this.rows) {
      if (keep.has(key)) continue;
      els.tr.remove();
      els.detail?.remove();
      this.rows.delete(key);
    }
  }

  private fillDetail(d: HTMLElement, row: Row, span: number): void {
    d.empty();
    const td = d.createEl("td", { attr: { colspan: String(span) } });
    const list = sessionsFor(row, this.runs);
    if (list.length === 0) {
      td.createDiv({ cls: "kh-cc-insights-sess", text: "No session details available." });
      return;
    }
    for (const r of list) {
      const line = td.createDiv({ cls: "kh-cc-insights-sess" });
      line.createSpan({ text: formatWhen(r.start), cls: "kh-cc-insights-sess-when" });
      line.createSpan({ text: r.repo ?? "(no repo)" });
      line.createSpan({ text: formatUsd(r.costUsd), cls: "is-num" });
      line.createSpan({ text: r.ticketId ?? "", cls: "kh-cc-insights-sess-ticket" });
      line.createSpan({ text: `${formatTokens(r.toolCalls)} calls`, cls: "kh-cc-insights-sess-calls" });
    }
  }
}
