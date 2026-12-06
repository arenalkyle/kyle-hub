import { ItemView, Notice, type WorkspaceLeaf } from "obsidian";
import type { BackdropService, BrainAccessEvent, BrainHandle, Hub, RetroStatus, SceneHandle } from "../../core";
import type { BrainInventory } from "../../core/brain/inventory";
import { DEFAULT_GAPS_CUTOFF, noteName, worstFirst } from "../../core/domain/gapsRank";
import { METRICS, SensorSampler, sparkPoints } from "./sensors";
import {
  activeAgentCount,
  activeSeries,
  buildCommandCenterModel,
  bucketCounts,
  visibleCards,
  formatRate,
  humanOpenCount,
  loadCommandCenterData,
  mergeVitalsSamples,
  noteReadCount,
  normalizeRateUnit,
  SPARKLINE_HEIGHT,
  SPARKLINE_WIDTH,
  sparklinePath,
  retroSummaryText,
  type CommandCenterModel,
  type CommandCenterReader,
  type Part,
  type Tile,
  type VitalsSample,
} from "./model";

import { BrainPopover, brainIconButton } from "./brainPopover";
import { ccBrain, ccQueue, ccRetro, ccSpend, ccSystem, type CcDataStore } from "./ccData";

export const COMMAND_CENTER_VIEW_TYPE = "kh-command-center-view";
/** View type of the removed Brain tab; saved workspaces still reference it until migrated (LOCK-79). */
export const LEGACY_BRAIN_VIEW_TYPE = "kh-brain-view";
const REFRESH_MS = 60_000;
const SENSOR_HISTORY = 90;

/** A scene handle from the brain scene is a BrainHandle (the brain adapter returns the 3D brain handle). */
function isBrainHandle(h: SceneHandle): h is BrainHandle {
  return typeof (h as Partial<BrainHandle>).focusFolder === "function";
}

const BUMP_DEBOUNCE_MS = 300;

const BUS_EVENTS = [
  "ticket:created",
  "ticket:status-changed",
  "ticket:label-changed",
  "session:started",
  "session:ended",
  "session:needs-attention",
  "session:attention-cleared",
  "run:finished",
  "run:ingested",
  "retro:completed",
  "brain:health-changed",
  "usage:threshold",
] as const;

/** Read-only dashboard. Reads services through `reader()` (resolved per refresh, so a module switched off shows as disabled). */
export class CommandCenterView extends ItemView {
  private offs: (() => void)[] = [];
  private timer: number | null = null;
  /** Trailing debounce for bus events: an ingest emits one `run:ingested` per run, and each would start a full load. */
  private bumpTimer: number | null = null;
  private isOpen = false;
  private seq = 0;
  private sysEl: HTMLElement | null = null;
  private brainEl: HTMLElement | null = null;
  private brainState: { bt?: Tile; inv?: BrainInventory } = {};
  /** Vault samples in the last hour: refreshed history merged with live `brain:access` / `brain:human-open` events. */
  private live: VitalsSample[] = [];
  /** The 3D brain lives in a persistent element that is re-attached on every repaint, so its WebGL context survives. */
  private brainHost: HTMLElement | undefined;
  /** Scrolling layer above the brain backdrop; repainted on every refresh (the backdrop is not). */
  private scroller: HTMLElement | undefined;
  private brainHandle: BrainHandle | undefined;
  /** The mounted backdrop scene (the brain handle when it is the brain); disposed on remount and close. */
  private sceneHandle: SceneHandle | undefined;
  /** Id of the mounted backdrop scene; a change of selection, not of options, is what remounts it. */
  private mountedSceneId: string | undefined;
  private backdropOff: (() => void) | undefined;
  /** Brain Vitals menu; lives on the view root so the card repaints don't close it. */
  private menu: BrainPopover | undefined;
  private sensors = new SensorSampler(SENSOR_HISTORY, () => {
    this.paintSystem();
    this.store?.publish({ system: ccSystem(this.sensors.history) });
  });
  /** Latest retro status read on refresh; the Retro card paints from it. */
  private retro: Part<RetroStatus> | undefined;
  /** Perform Retro progress shown in the card; kept across repaints. */
  private retroRun: { state: "running" | "done" | "error"; text: string } | undefined;
  /** Office HUD: index of the last needs-attention session focused by the chip. */
  private needsIdx = -1;
  /** Office HUD: whether the Spend chip's detail popover is open. */
  private hudSpend = false;

  constructor(
    leaf: WorkspaceLeaf,
    private hub: Hub,
    private reader: () => CommandCenterReader,
    private focusTicket: (ticketId: string) => Promise<void>,
    private store?: CcDataStore,
  ) {
    super(leaf);
  }

  getViewType(): string { return COMMAND_CENTER_VIEW_TYPE; }
  getDisplayText(): string { return "Command Center"; }
  override getIcon(): string { return "layout-dashboard"; }

  override async onOpen(): Promise<void> {
    this.isOpen = true;
    this.contentEl.addClass("kh-command-center");
    this.mountBrainBackdrop();
    this.menu = new BrainPopover({
      host: this.contentEl,
      brain: () => this.hub.settings.module("brain"),
      rateUnit: () => normalizeRateUnit(this.hub.settings.module("commandCenter").rateUnit),
      setRateUnit: (unit) => {
        this.hub.settings.module("commandCenter").rateUnit = unit;
        void this.hub.save();
        this.paintBrain();
      },
      saveBrain: (patch) => {
        Object.assign(this.hub.settings.module("brain"), patch);
        void this.hub.save();
      },
      handle: () => this.brainHandle,
    });
    this.scroller =this.contentEl.createDiv({ cls: "kh-command-center-scroll" });
    this.scroller.createEl("h3", { text: "Command Center", cls: "kh-command-center-title" });
    this.scroller.createDiv({ text: "Loading…" });
    const bump = (): void => {
      if (this.bumpTimer !== null) window.clearTimeout(this.bumpTimer);
      this.bumpTimer = window.setTimeout(() => {
        this.bumpTimer = null;
        void this.refresh();
      }, BUMP_DEBOUNCE_MS);
    };
    for (const ev of BUS_EVENTS) this.offs.push(this.hub.events.on(ev, bump));
    const gaps = this.hub.services.get("gaps");
    if (gaps) this.offs.push(gaps.onChange(bump));
    this.offs.push(this.hub.events.on("brain:access", (e) => this.onAccess(e)));
    this.offs.push(this.hub.events.on("brain:human-open", (e) => this.addLive({ at: Date.parse(e.t), kind: "human", path: e.path })));
    this.timer = window.setInterval(bump, REFRESH_MS);
    this.store?.setRetroRunner(() => this.runRetro());
    this.sensors.start();
    await this.refresh();
  }

  override async onClose(): Promise<void> {
    this.isOpen = false;
    this.menu?.dispose();
    this.menu = undefined;
    this.backdropOff?.();
    this.backdropOff = undefined;
    this.sceneHandle?.dispose();
    this.sceneHandle = undefined;
    this.mountedSceneId = undefined;
    this.brainHandle = undefined;
    this.brainHost?.remove();
    this.brainHost = undefined;
    this.scroller?.remove();
    this.scroller = undefined;
    this.store?.setRetroRunner(undefined);
    this.sensors.stop();
    this.offs.forEach((o) => o());
    this.offs = [];
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    if (this.bumpTimer !== null) window.clearTimeout(this.bumpTimer);
    this.bumpTimer = null;
  }

  private async refresh(): Promise<void> {
    const seq = ++this.seq;
    const now = new Date();
    try {
      const data = await loadCommandCenterData(this.reader(), now);
      if (!this.isOpen || seq !== this.seq) return;
      this.retro = data.retro;
      if (data.vitals.state === "ok") this.live = mergeVitalsSamples(this.live, data.vitals.value, now.getTime());
      let inv: BrainInventory | undefined;
      try {
        inv = this.reader().brain?.inventory();
      } catch {
        inv = undefined;
      }
      const model = buildCommandCenterModel(data, now);
      this.brainState = { bt: model.tiles.find((t) => t.id === "brain"), inv };
      this.publishData(model, data.logs.state === "ok" ? data.logs.value.spend : undefined, now, data.usage.state === "ok" ? model.usage : undefined);
      this.paint(model, inv);
    } catch (e) {
      console.error("kyle-hub: command center refresh failed", e);
      if (!this.isOpen || seq !== this.seq) return;
      const el = this.scroller;
      if (!el) return;
      el.empty();
      el.createEl("h3", { text: "Command Center", cls: "kh-command-center-title" });
      el.createDiv({ cls: "kh-command-center-card", text: `Failed to load: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  private paint(m: CommandCenterModel, inv: BrainInventory | undefined): void {
    const el = this.scroller;
    if (!el) return;
    el.empty();
    if (visibleCards(this.hub.services.get("backdrop")?.selected()).length === 0) {
      this.paintHud(el, m);
      return;
    }
    el.createEl("h3", { text: "Command Center", cls: "kh-command-center-title" });
    const layout = el.createDiv({ cls: "kh-command-center-layout" });
    const left = layout.createDiv({ cls: "kh-command-center-pane" });
    const center = layout.createDiv({ cls: "kh-command-center-pane kh-command-center-pane-main" });
    const right = layout.createDiv({ cls: "kh-command-center-pane" });
    const tile = (id: string): Tile | undefined => m.tiles.find((t) => t.id === id);

    // Left: work state
    const stats = left.createDiv({ cls: "kh-command-center-tiles" });
    for (const id of ["triage", "running", "needs-attention", "queue"]) {
      const t = tile(id);
      if (t) this.paintTile(stats, t);
    }
    this.paintSection(left, "Needs attention", m.attention, (list, rows) => {
      if (rows.length === 0) list.createEl("li", { text: "None" });
      for (const r of rows) {
        const li = list.createEl("li", { cls: "kh-command-center-row", text: `${r.ticketId} · ${r.reason}` });
        li.addEventListener("click", () => void this.focusTicket(r.ticketId));
      }
    });
    this.paintRetro(left);
    // Center: a slim Spend strip on top; the rest of the column shows the brain backdrop.
    const spend = center.createDiv({ cls: "kh-command-center-spend kh-command-center-card" });
    spend.createEl("h4", { text: "Spend" });
    const st = tile("spend");
    if (m.sparkline.state !== "ok" || !st || st.state !== "ok") spend.createDiv({ cls: "kh-command-center-empty", text: degradedText(m.sparkline) });
    else {
      spend.createDiv({ cls: "kh-command-center-spend-total", text: `$${m.sparkline.value.total.toFixed(2)}` });
      spend.createDiv({ cls: "kh-command-center-empty", text: `last 30 days · ${st.value} · ${st.detail ?? ""}` });
      if (m.sparkline.value.path) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", `0 0 ${SPARKLINE_WIDTH} ${SPARKLINE_HEIGHT}`);
        svg.setAttribute("class", "kh-command-center-sparkline");
        svg.setAttribute("preserveAspectRatio", "none");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", m.sparkline.value.path);
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", "var(--interactive-accent)");
        path.setAttribute("stroke-width", "2");
        path.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(path);
        spend.appendChild(svg);
      }
    }
    // Right: brain vitals and system
    this.brainEl = right.createDiv({ cls: "kh-command-center-card kh-command-center-vitals-card" });
    this.brainState = { bt: tile("brain"), inv };
    this.paintBrain();
    this.sysEl = right.createDiv({ cls: "kh-command-center-card kh-command-center-system" });
    this.paintSystem();
  }

  /** The 3D brain fills the whole view behind the cards; mounted once per open, never repainted. */
  private mountBrainBackdrop(): void {
    const host = (this.brainHost ??= this.contentEl.createDiv());
    host.className = "kh-brain-host kh-brain-host-backdrop";
    if (this.sceneHandle) return;
    const backdrop = this.hub.services.get("backdrop");
    if (backdrop) {
      this.mountScene(backdrop, host);
      this.backdropOff = backdrop.onChange(() => {
        if (backdrop.selected() === this.mountedSceneId) return;
        this.remountScene(backdrop, host);
        void this.refresh();
      });
      return;
    }
    const svc = this.hub.services.get("brainView");
    // Brain module off: the backdrop stays a plain flat surface.
    if (svc) this.brainHandle = this.sceneHandle = svc.mount(host);
  }

  /** Mounts the selected backdrop scene; the brain controls only act while the brain itself is mounted. */
  private mountScene(backdrop: BackdropService, host: HTMLElement): void {
    const id = backdrop.selected();
    const scene = backdrop.scenes().find((s) => s.id === id);
    if (!scene) return;
    const handle = scene.mount(host);
    this.sceneHandle = handle;
    this.mountedSceneId = scene.id;
    this.brainHandle = scene.id === "brain" && isBrainHandle(handle) ? handle : undefined;
  }

  private remountScene(backdrop: BackdropService, host: HTMLElement): void {
    this.sceneHandle?.dispose();
    this.sceneHandle = undefined;
    this.mountedSceneId = undefined;
    this.brainHandle = undefined;
    host.empty();
    this.mountScene(backdrop, host);
    this.paintBrain();
  }

  private onAccess(e: BrainAccessEvent): void {
    this.addLive({ at: Date.parse(e.t), kind: e.kind, sessionId: e.sessionId, ...(e.path !== undefined ? { path: e.path } : {}) });
  }

  private addLive(s: VitalsSample): void {
    if (!this.isOpen) return;
    this.live = mergeVitalsSamples(this.live, [s], Date.now());
    this.publishBrain();
    this.paintBrain();
  }

  /** Pushes everything one refresh learned to the `ccData` service (the office reads it; no second poll). */
  private publishData(m: CommandCenterModel, spend: readonly { day: string; costUsd: number }[] | undefined, now: Date, usage: CommandCenterModel["usage"] | undefined): void {
    this.store?.publish({
      ...(spend ? { spend: ccSpend(spend, now) } : {}),
      ...(usage && usage.state === "ok" ? { usage: usage.value } : {}),
      queue: ccQueue(m),
      retro: ccRetro(this.retro, this.retroRun),
      system: ccSystem(this.sensors.history),
      ...this.brainPart(),
    });
  }

  private brainPart(): { brain?: ReturnType<typeof ccBrain> } {
    const { bt, inv } = this.brainState;
    if (!bt || bt.state === "disabled") return {};
    const score = bt.state === "ok" ? Number(bt.value) : undefined;
    return { brain: ccBrain(Number.isFinite(score) ? score : undefined, inv, this.live, Date.now()) };
  }

  private publishBrain(): void {
    this.store?.publish(this.brainPart());
  }

  /** Brain Vitals card: health score, counts, then rates and sparklines over the last hour. Repaints alone on live events. */
  private paintBrain(): void {
    const box = this.brainEl;
    if (!box || !box.isConnected) return;
    box.empty();
    const head = box.createDiv({ cls: "kh-command-center-vitals-head" });
    head.createEl("h4", { text: "Brain Vitals" });
    const { bt, inv } = this.brainState;
    const enabled = !!bt && bt.state !== "disabled";
    if (enabled && this.brainHandle) {
      const icon = brainIconButton(head);
      icon.addEventListener("click", () => this.menu?.toggle(icon));
      this.menu?.setAnchor(icon);
    } else this.menu?.close(false);
    if (!bt || !enabled) return void box.createDiv({ cls: "kh-command-center-empty", text: "module disabled" });
    const unit = normalizeRateUnit(this.hub.settings.module("commandCenter").rateUnit);
    box.createDiv({ cls: "kh-command-center-brain-score", text: bt.state === "ok" ? `${bt.value} / 100` : bt.value });
    if (inv) {
      const counts = box.createDiv({ cls: "kh-command-center-counts" });
      for (const [label, n] of [["Docs", inv.docs], ["Scripts", inv.scripts], ["Skills", inv.skills], ["Agents", inv.agents]] as const) {
        const c = counts.createDiv({ cls: "kh-command-center-count" });
        c.createDiv({ cls: "kh-command-center-count-n", text: String(n) });
        c.createDiv({ cls: "kh-command-center-empty", text: label });
      }
    }
    const now = Date.now();
    this.live = mergeVitalsSamples(this.live, [], now);
    const s = this.live;
    const list = box.createDiv({ cls: "kh-command-center-vitals" });
    this.vital(list, "Notes read", formatRate(noteReadCount(s), unit), undefined, `You: ${formatRate(humanOpenCount(s), unit)}`);
    const count = (kind: VitalsSample["kind"]): number => s.filter((x) => x.kind === kind).length;
    this.vital(list, "Writes (1 h)", String(count("write")), bucketCounts(s, now, (x) => x.kind === "write"));
    this.vital(list, "Searches (1 h)", String(count("search")), bucketCounts(s, now, (x) => x.kind === "search"));
    this.vital(list, "Active agents (5 min)", String(activeAgentCount(s, now)), activeSeries(s, now));
  }

  private vital(parent: HTMLElement, label: string, value: string, series?: number[], human?: string): void {
    const row = parent.createDiv({ cls: "kh-command-center-vital" });
    const head = row.createDiv({ cls: "kh-command-center-metric-head" });
    head.createSpan({ text: label });
    head.createSpan({ cls: "kh-command-center-metric-value", text: value });
    if (human) row.createDiv({ cls: "kh-command-center-vital-human", text: human });
    if (!series) return;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${SPARKLINE_WIDTH} ${SPARKLINE_HEIGHT}`);
    svg.setAttribute("class", "kh-command-center-sparkline");
    svg.setAttribute("preserveAspectRatio", "none");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", sparklinePath(series, SPARKLINE_WIDTH, SPARKLINE_HEIGHT));
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "var(--interactive-accent)");
    path.setAttribute("stroke-width", "2");
    path.setAttribute("vector-effect", "non-scaling-stroke");
    svg.appendChild(path);
    row.appendChild(svg);
  }

  private paintSystem(): void {
    const box = this.sysEl;
    if (!box || !box.isConnected) return;
    box.empty();
    const hist = this.sensors.history;
    const last = hist[hist.length - 1];
    box.createEl("h4", { text: `System${last?.gpu ? ` · ${last.gpu.name}` : ""}` });
    if (!last) return void box.createDiv({ cls: "kh-command-center-empty", text: "Sampling…" });
    for (const spec of METRICS) {
      const v = spec.value(last);
      const row = box.createDiv({ cls: "kh-command-center-metric" });
      const head = row.createDiv({ cls: "kh-command-center-metric-head" });
      head.createSpan({ text: spec.label });
      head.createSpan({ cls: "kh-command-center-metric-value", text: v === undefined ? "n/a" : `${spec.id === "ram" ? v.toFixed(1) : Math.round(v)}${spec.unit}` });
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 200 36");
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("class", "kh-command-center-chart");
      const pts = sparkPoints(hist, spec, 200, 36, SENSOR_HISTORY);
      if (pts) {
        const parts = pts.split(" ");
        const area = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
        area.setAttribute("points", `${parts[0]!.split(",")[0]},36 ${pts} ${parts[parts.length - 1]!.split(",")[0]},36`);
        area.setAttribute("class", "kh-command-center-chart-area");
        const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
        line.setAttribute("points", pts);
        line.setAttribute("class", "kh-command-center-chart-line");
        line.setAttribute("vector-effect", "non-scaling-stroke");
        svg.append(area, line);
      }
      row.appendChild(svg);
    }
    box.createDiv({ cls: "kh-command-center-empty", text: "CPU temperature needs a sensor tool and isn't shown yet." });
  }

  private paintTile(parent: HTMLElement, t: Tile): void {
    const card = parent.createDiv({ cls: `kh-command-center-tile kh-command-center-tile-${t.state}` });
    card.createDiv({ cls: "kh-command-center-tile-label", text: t.label });
    card.createDiv({ cls: "kh-command-center-tile-value", text: t.value });
    if (t.detail) card.createDiv({ cls: "kh-command-center-tile-detail", text: t.detail });
  }

  /** Perform Retro, shared by the Retro card button and the HUD chip. */
  private runRetro(): void {
    const svc = this.reader().retro;
    if (!svc || this.retroRun?.state === "running") return;
    this.retroRun = { state: "running", text: "Reading recent sessions…" };
    this.store?.publish({ retro: ccRetro(this.retro, this.retroRun) });
    void this.refresh();
    void svc
      .perform()
      .then((r) => {
        this.retroRun = { state: "done", text: retroSummaryText(r) };
        this.store?.publish({ retro: ccRetro(this.retro, this.retroRun) });
        new Notice(this.retroRun.text, 8000);
      })
      .catch((e: unknown) => {
        this.retroRun = { state: "error", text: `Retro failed: ${e instanceof Error ? e.message : String(e)}` };
        new Notice(this.retroRun.text, 10000);
      })
      .finally(() => void this.refresh());
  }

  /** Office HUD: one strip of pill chips over the room, in place of the cards. */
  private paintHud(el: HTMLElement, m: CommandCenterModel): void {
    const hud = el.createDiv({ cls: "kh-command-center-hud" });
    const tile = (id: string): Tile | undefined => m.tiles.find((t) => t.id === id);
    const chip = (text: string, onClick: () => void, cls = ""): void => {
      const b = hud.createEl("button", { text, cls: `kh-command-center-hud-chip${cls ? ` ${cls}` : ""}` });
      b.onclick = onClick;
    };
    const count = (label: string, id: string, onClick: () => void): void => {
      const t = tile(id);
      const n = t?.state === "ok" ? Number(t.value) : 0;
      chip(`${label} ${t?.state === "ok" ? t.value : ""}`, onClick, n > 0 ? "is-accent" : "");
    };
    count("Triage", "triage", () => this.openNav("tickets"));
    count("Running", "running", () => this.openNav("terminal"));
    count("Needs you", "needs-attention", () => void this.focusNextAttention());
    count("Queue", "queue", () => this.openNav("terminal"));
    const spend = tile("spend");
    chip(`Spend ${spend?.state === "ok" ? spend.value : ""}`, () => {
      this.hudSpend = !this.hudSpend;
      void this.refresh();
    });
    if (this.hudSpend && spend?.state === "ok") hud.createDiv({ cls: "kh-command-center-hud-pop", text: spend.detail ?? "" });
    const run = this.retroRun;
    const rs = this.retro?.state === "ok" ? this.retro.value : undefined;
    const since = rs?.sessionsSince ?? 0;
    const retroText = run?.state === "running" ? "Retro…" : run?.state === "done" ? "Retro done" : run?.state === "error" ? "Retro failed" : since > 0 ? `Retro ${since} new` : "Retro";
    chip("Insights", () => this.store?.openInsights());
    chip(retroText, () => this.runRetro(), run ? `is-${run.state}` : rs && since >= rs.nudgeAt ? "is-accent" : "");
  }

  /** Opens a header-nav view (Tickets, Terminal) by its nav id; a module that is off has no item. */
  private openNav(id: string): void {
    this.hub.nav.list().find((i) => i.id === id)?.open();
  }

  /** Needs-you chip: focuses the next needs-attention session on each click, the same focus as the list row. */
  private async focusNextAttention(): Promise<void> {
    const rows = this.reader().attention?.list() ?? [];
    if (rows.length === 0) return;
    this.needsIdx = (this.needsIdx + 1) % rows.length;
    await this.focusTicket(rows[this.needsIdx]!.ticketId);
  }

  /** Retro card: Perform Retro (needs the term module), the last-retro marker and nudge, then one scrolling box with last results and doc gaps. */
  private paintRetro(el: HTMLElement): void {
    const card = el.createDiv({ cls: "kh-command-center-card kh-command-center-capped kh-command-center-retro" });
    card.createEl("h4", { text: "Retro" });
    const svc = this.reader().retro;
    if (svc) {
      const running = this.retroRun?.state === "running";
      const btn = card.createEl("button", { text: running ? "Running retro…" : "Perform Retro", cls: "kh-command-center-retro-btn", attr: { "data-kh-retro": "perform" } });
      btn.disabled = running;
      btn.onclick = () => this.runRetro();
      if (this.retroRun) card.createDiv({ cls: `kh-command-center-retro-run is-${this.retroRun.state}`, text: this.retroRun.text });
    }
    const st = this.retro;
    const r = st?.state === "ok" ? st.value : undefined;
    if (st?.state === "disabled" || !svc) card.createDiv({ cls: "kh-command-center-empty", text: "module disabled" });
    else if (st?.state === "error") card.createDiv({ cls: "kh-command-center-empty", text: "unavailable" });
    else if (r) {
      card.createDiv({ cls: "kh-command-center-retro-marker", text: `Last retro: ${r.lastRetroAt === undefined ? "never" : ageText(Date.now() - Date.parse(r.lastRetroAt))}` });
      card.createDiv({ cls: `kh-command-center-retro-since${r.sessionsSince >= r.nudgeAt ? " is-nudge" : ""}`, text: `${r.sessionsSince} sessions since last retro` });
    }
    const box = card.createDiv({ cls: "kh-command-center-retro-box" });
    box.createDiv({ cls: "kh-command-center-sub", text: "Last retro results" });
    const last = r?.lastRetro;
    if (!last || last.ticketIds.length + last.clusters.length === 0) box.createDiv({ cls: "kh-command-center-empty", text: "No retro results yet." });
    else {
      for (const c of last.clusters) box.createDiv({ cls: "kh-command-center-empty", text: `Cluster: ${c}` });
      const list = box.createEl("ul", { cls: "kh-command-center-list" });
      for (const id of last.ticketIds) {
        const li = list.createEl("li", { cls: "kh-command-center-row", text: id });
        li.addEventListener("click", (e) => this.hub.services.get("tickets")?.open?.(id, e.ctrlKey || e.metaKey));
      }
    }
    box.createDiv({ cls: "kh-command-center-sub", text: "Doc gaps" });
    const gaps = this.reader().gaps;
    const report = gaps?.read();
    const cutoff = this.hub.settings.module("commandCenter").gapsCutoff;
    if (!gaps) box.createDiv({ cls: "kh-command-center-empty", text: "module disabled" });
    else if (report === undefined) box.createDiv({ cls: "kh-command-center-empty", text: "No gaps data yet. Run `kh maintain`." });
    else {
      const rows = worstFirst(report.grades, typeof cutoff === "number" ? cutoff : DEFAULT_GAPS_CUTOFF);
      if (rows.length === 0) box.createDiv({ cls: "kh-command-center-empty", text: "No notes under the cutoff." });
      const list = box.createEl("ul", { cls: "kh-command-center-list" });
      for (const g of rows) {
        const li = list.createEl("li", { cls: "kh-command-center-row kh-command-center-gap", attr: { title: g.path } });
        li.createSpan({ cls: `kh-command-center-gap-grade kh-command-center-gap-${g.grade}`, text: g.grade });
        li.createSpan({ cls: "kh-command-center-gap-name", text: noteName(g.path) });
        li.createDiv({ cls: "kh-command-center-gap-reason", text: `${g.score} · ${g.reasons}` });
        li.addEventListener("click", () => void this.app.workspace.openLinkText(g.path, "", "tab"));
      }
    }
  }

  private paintSection<T>(el: HTMLElement, title: string, p: Part<T[]>, fill: (list: HTMLElement, rows: T[]) => void): void {
    const card = el.createDiv({ cls: "kh-command-center-card kh-command-center-capped" });
    card.createEl("h4", { text: title });
    if (p.state !== "ok") {
      card.createDiv({ cls: "kh-command-center-empty", text: degradedText(p) });
      return;
    }
    fill(card.createEl("ul", { cls: "kh-command-center-list" }), p.value);
  }
}

/** "just now", "12 min ago", "3 h ago", "2 d ago". */
function ageText(ms: number): string {
  if (ms < 60_000) return "just now";
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min ago`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)} h ago`;
  return `${Math.floor(ms / 86_400_000)} d ago`;
}

function degradedText(p: Part<unknown>): string {
  return p.state === "disabled" ? "module disabled" : p.state === "error" ? "unavailable" : "";
}
