import { ItemView, Menu, Notice, setIcon, type WorkspaceLeaf } from "obsidian";
import { COLORS } from "./colors";
import type TermHost from "./main";
import type { Session, SessionManager } from "./session-manager";
import { formatAge } from "./title";
import { TodoPanel } from "./todo-panel";
import { osPathOf, quotePaths, saveImage } from "./paste-file";
import { runningCount, SUBAGENT_FADE_MS, type AgentState } from "./agent-state";
import { applyDrop, ids as layoutIds, nextExpand, remove as removeFromLayout, resolveZone, type ExpandLevel, type Layout, type Zone } from "./tile-layout";

const STATE_LABEL: Record<AgentState, string> = {
  idle: "Idle",
  working: "Working",
  "needs-input": "Needs input",
  finished: "Finished",
  exited: "Exited",
};

export const VIEW_TYPE = "kh-term-view";

const QUEUE_TABS: readonly (readonly [QueueTabKey, string])[] = [["triage", "Triage"], ["todo", "Todo"]];
type QueueTabKey = "triage" | "todo";

export class TermView extends ItemView {
  private mgr: SessionManager | null = null;
  private unsub: (() => void) | null = null;
  private unsubMute: (() => void) | null = null;
  private ro: ResizeObserver | null = null;
  private sidebar!: HTMLElement;
  private list!: HTMLElement;
  private todo: TodoPanel | null = null;
  private area!: HTMLElement;
  private queuePanel!: HTMLElement;
  private queueBody!: HTMLElement;
  private unsubCounts: (() => void) | null = null;
  /** Tears down the selected tab's content: the tickets React root. */
  private unmountQueue: (() => void) | null = null;
  private wrap: HTMLElement | null = null;
  private renamingId: string | null = null;
  private dragId: string | null = null;
  private subsClosed = new Set<string>();
  /** Columns of stacked session ids. Not persisted; seeded from the active session. */
  private layout: Layout = [];
  private expanded: { id: string; level: 1 | 2 } | null = null;
  /** Flex weights set by dragging the gutters: `c:<first id in column>` for columns, `r:<id>` for stacked tiles. */
  private weights = new Map<string, number>();
  private lastActive: string | null = null;
  private tileSig = "";
  private tiles: { id: string; el: HTMLElement; titleEl?: HTMLElement; titleText?: HTMLElement; expandBtn?: HTMLElement }[] = [];
  private dropEl: HTMLElement | null = null;
  private dropTarget: { id: string; zone: Zone } | null = null;

  constructor(leaf: WorkspaceLeaf, private plugin: TermHost) {
    super(leaf);
  }

  getViewType(): string { return VIEW_TYPE; }
  getDisplayText(): string { return "Terminal"; }
  override getIcon(): string { return "terminal"; }

  override async onOpen(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass("kh-term-root");

    const mgr = this.plugin.getSessions();
    if (typeof mgr === "string") {
      root.createDiv({ cls: "kh-term-message", text: mgr });
      return;
    }
    this.mgr = mgr;
    const settings = this.plugin.settings;

    this.sidebar = root.createDiv({ cls: "kh-term-sidebar" });
    const resizer = root.createDiv({ cls: "kh-term-resizer" });
    const wrap = root.createDiv({ cls: "kh-term-term-wrap" });
    wrap.createDiv({ cls: "kh-term-bg-img" });
    wrap.createDiv({ cls: "kh-term-bg-dim" });
    this.area = wrap.createDiv({ cls: "kh-term-term-area" });
    this.wrap = wrap;
    // Accept drops from the explorer (and plain text) onto the terminal.
    this.dropEl = wrap.createDiv({ cls: "kh-term-dropzone" });
    this.area.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (this.dragId) this.showDrop(e);
    });
    this.area.addEventListener("dragleave", (e) => {
      if (!this.area.contains(e.relatedTarget as Node | null)) this.hideDrop();
    });
    this.area.addEventListener("drop", (e) => {
      e.preventDefault();
      if (this.dragId) { this.commitDrop(); return; }
      e.stopPropagation();
      const s = this.mgr?.active;
      if (!s || s.status !== "running") return;
      const dt = e.dataTransfer;
      const files = Array.from(dt?.files ?? []);
      if (files.length > 0) {
        // From Explorer/Finder (or an image dragged out of a browser): type the paths, like any terminal.
        void Promise.all(files.map((f) => osPathOf(f) ?? (f.type.startsWith("image/") ? saveImage(f) : null)))
          .then((paths) => {
            const text = quotePaths(paths.filter((p): p is string => !!p));
            if (text) this.mgr?.sendText(s.id, text);
          }, () => {});
        return;
      }
      const text = this.plugin.resolveDrop(dt, s.cwd);
      if (text) this.mgr?.sendText(s.id, text);
    }, true);
    this.applyBackground(this.plugin.bgVars(true));
    this.buildQueuePanel(root);

    const header = this.sidebar.createDiv({ cls: "kh-term-header" });
    const newClaude = header.createEl("button", { text: "New Session", cls: "kh-term-btn-new mod-cta" });
    newClaude.onclick = () => void this.plugin.newClaude();
    newClaude.oncontextmenu = (e) => { e.preventDefault(); this.plugin.showNewSessionMenu(e); };
    const plus = header.createEl("button", { text: "+", cls: "kh-term-btn-plus", attr: { "aria-label": "New terminal" } });
    plus.onclick = () => void this.plugin.newShell();
    const mute = header.createEl("button", { cls: "kh-term-btn-mute" });
    mute.onclick = () => this.plugin.setMuted(!settings.sounds.muted);
    const syncMute = () => {
      const m = settings.sounds.muted;
      setIcon(mute, m ? "volume-x" : "volume-2");
      mute.setAttribute("aria-label", m ? "Unmute sounds" : "Mute sounds");
      mute.toggleClass("is-muted", m);
    };
    syncMute();
    this.unsubMute = this.plugin.onMuteChange(syncMute);
    const collapse = header.createEl("button", { cls: "kh-term-btn-collapse", attr: { "aria-label": "Collapse sidebar" } });
    collapse.onclick = () => {
      settings.sidebarCollapsed = !settings.sidebarCollapsed;
      void this.plugin.saveSettings();
      this.applySidebar();
    };
    this.list = this.sidebar.createDiv({ cls: "kh-term-list" });
    this.buildTodo(this.sidebar);

    resizer.addEventListener("pointerdown", (e) => {
      if (settings.sidebarCollapsed) return;
      e.preventDefault();
      const startX = e.clientX;
      const startW = settings.sidebarWidth;
      const move = (ev: PointerEvent) => {
        settings.sidebarWidth = Math.max(140, Math.min(600, startW + ev.clientX - startX));
        this.applySidebar();
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        void this.plugin.saveSettings();
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    });

    this.applySidebar();
    this.unsub = mgr.onChange(() => this.refresh());
    this.ro = new ResizeObserver(() => this.fitTiles());
    this.ro.observe(this.area);
    this.registerInterval(window.setInterval(() => this.renderList(), 15000));
    // Coming back to Obsidian (or to this tab) lands in the session you were last typing in.
    this.registerDomEvent(this.containerEl.win, "focus", () => this.refocusSoon());
    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => { if (leaf === this.leaf) this.refocusSoon(); }));

    if (mgr.list().length === 0) await this.plugin.newShell();
    else this.refresh();
  }

  /** Checklist under the session list; a horizontal splitter sets its share of the height. */
  private buildTodo(sidebar: HTMLElement): void {
    const settings = this.plugin.settings;
    const split = sidebar.createDiv({ cls: "kh-term-todo-split" });
    const el = sidebar.createDiv();
    this.todo = this.addChild(new TodoPanel(el, this.app, () => settings.todoFile));
    const apply = () => { el.style.flexBasis = `${Math.round(settings.todoRatio * 100)}%`; };
    apply();
    split.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const rect = sidebar.getBoundingClientRect();
      const move = (ev: PointerEvent) => {
        settings.todoRatio = Math.max(0.15, Math.min(0.9, (rect.bottom - ev.clientY) / rect.height));
        apply();
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        void this.plugin.saveSettings();
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    });
  }

  /** Re-reads the checklist note (after the note path setting changes). */
  refreshTodo(): void { void this.todo?.render(); }

  /** Right-hand sidebar, same width as the session sidebar and collapsible. Tabs: Triage / Todo (tickets). */
  private buildQueuePanel(root: HTMLElement): void {
    this.queuePanel = root.createDiv({ cls: "kh-term-queue-panel" });
    const header = this.queuePanel.createDiv({ cls: "kh-term-header kh-term-queue-header" });
    const tabs = header.createDiv({ cls: "kh-term-queue-tabs", attr: { role: "tablist" } });
    for (const [key, label] of QUEUE_TABS) {
      const tab = tabs.createEl("button", { cls: "kh-term-queue-tab", attr: { role: "tab", "data-tab": key } });
      tab.createSpan({ text: label });
      tab.createSpan({ cls: "kh-term-queue-count" });
      tab.onclick = () => this.selectQueueTab(key);
    }
    this.unsubCounts = this.plugin.hub.services.get("queuePanel")?.onChange(() => this.refreshQueueCounts()) ?? null;
    this.refreshQueueCounts();
    const toggle = header.createEl("button", { cls: "kh-term-btn-collapse kh-term-queue-toggle" });
    toggle.onclick = () => {
      this.plugin.settings.queueCollapsed = !this.plugin.settings.queueCollapsed;
      void this.plugin.saveSettings();
      this.applyQueue();
    };
    this.queueBody = this.queuePanel.createDiv({ cls: "kh-term-queue-body" });
    this.mountQueueBody();
    this.applyQueue();
  }

  /** Shows Triage / Todo sizes from the tickets module; blank when it is off. */
  private refreshQueueCounts(): void {
    const counts = this.plugin.hub.services.get("queuePanel")?.counts();
    this.queuePanel.querySelectorAll<HTMLElement>(".kh-term-queue-tab").forEach((el) => {
      const n = el.dataset.tab === "triage" ? counts?.triage : el.dataset.tab === "todo" ? counts?.todo : undefined;
      const badge = el.querySelector<HTMLElement>(".kh-term-queue-count");
      if (badge) badge.textContent = n === undefined ? "" : String(n);
    });
  }

  private selectQueueTab(tab: QueueTabKey): void {
    this.plugin.settings.queueTab = tab;
    void this.plugin.saveSettings();
    this.mountQueueBody();
  }

  /** Mounts the selected tab. Each tab shows a short message when its source module is off. */
  private mountQueueBody(): void {
    this.unmountQueue?.();
    this.unmountQueue = null;
    this.queueBody.empty();
    const s = this.plugin.settings;
    const tab: QueueTabKey = QUEUE_TABS.some(([k]) => k === s.queueTab) ? s.queueTab : "todo";
    this.queuePanel.querySelectorAll<HTMLElement>(".kh-term-queue-tab").forEach((el) => {
      const on = el.dataset.tab === tab;
      el.toggleClass("is-active", on);
      el.setAttribute("aria-selected", String(on));
    });
    const svc = this.plugin.hub.services.get("queuePanel");
    if (svc) this.unmountQueue = svc.mount(this.queueBody, tab);
    else this.queueBody.createDiv({ cls: "kh-term-message", text: "Tickets module is disabled. Turn it on in the kyle-hub settings to see Triage and Todo." });
  }

  private applyQueue(): void {
    const s = this.plugin.settings;
    this.queuePanel.toggleClass("kh-term-collapsed", s.queueCollapsed);
    this.queuePanel.style.width = s.queueCollapsed ? "" : `${s.sidebarWidth}px`;
    const btn = this.queuePanel.querySelector<HTMLElement>(".kh-term-queue-toggle");
    if (btn) {
      setIcon(btn, s.queueCollapsed ? "chevrons-left" : "chevrons-right");
      btn.setAttribute("aria-label", s.queueCollapsed ? "Expand panel" : "Collapse panel");
    }
    const id = this.mgr?.active?.id;
    if (id) window.setTimeout(() => this.mgr?.term(id)?.fit(), 0);
  }

  /** Set the background CSS variables; layers read them, so sliders are smooth. */
  applyBackground(vars: Record<string, string>): void {
    if (!this.wrap) return;
    for (const [k, v] of Object.entries(vars)) this.wrap.style.setProperty(k, v);
  }

  override async onClose(): Promise<void> {
    this.unsubCounts?.();
    this.unsubCounts = null;
    this.unmountQueue?.();
    this.unmountQueue = null;
    if (this.todo) { this.removeChild(this.todo); this.todo = null; }
    // Sessions belong to the plugin: just detach, never kill.
    this.unsub?.();
    this.unsub = null;
    this.unsubMute?.();
    this.unsubMute = null;
    this.ro?.disconnect();
    this.ro = null;
    this.area?.empty();
    this.tileSig = "";
    this.tiles = [];
    this.layout = [];
    this.expanded = null;
    this.lastActive = null;
    this.dragId = null;
    this.dropEl = null;
    this.mgr = null;
  }

  /** Focus the active session's terminal unless this tab is not the active one or another control in it has focus. */
  private refocusSoon(): void {
    window.setTimeout(() => {
      if (this.app.workspace.getActiveViewOfType(TermView) !== this) return;
      const el = this.containerEl.doc.activeElement;
      const typing = el instanceof HTMLElement && el !== this.containerEl.doc.body && this.contentEl.contains(el)
        && !el.closest(".kh-term-tile-body") && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
      if (typing) return;
      const a = this.mgr?.active;
      if (a) this.mgr?.term(a.id)?.focus();
    }, 50);
  }

  private applySidebar(): void {
    const s = this.plugin.settings;
    this.sidebar.toggleClass("kh-term-collapsed", s.sidebarCollapsed);
    this.sidebar.style.width = s.sidebarCollapsed ? "" : `${s.sidebarWidth}px`;
    if (this.queuePanel && !s.queueCollapsed) this.queuePanel.style.width = `${s.sidebarWidth}px`;
    const btn = this.sidebar.querySelector<HTMLElement>(".kh-term-btn-collapse");
    if (btn) setIcon(btn, s.sidebarCollapsed ? "chevrons-right" : "chevrons-left");
    const id = this.mgr?.active?.id;
    if (id) window.setTimeout(() => this.mgr?.term(id)?.fit(), 0);
  }

  private refresh(): void {
    if (!this.mgr) return;
    const mgr = this.mgr;
    this.reconcile();
    if (this.renamingId === null) this.renderList();
    const sig = `${JSON.stringify(this.layout)}|${this.expanded?.id ?? ""}:${this.expanded?.level ?? 0}`;
    if (sig !== this.tileSig) {
      this.tileSig = sig;
      this.buildTiles();
      window.setTimeout(() => { this.fitTiles(); const a = mgr.active; if (a) mgr.term(a.id)?.focus(); }, 0);
    }
    this.paintTiles();
  }

  /** Drops closed sessions, makes sure the active session is visible (replacing the previous active tile), seeds an empty layout. */
  private reconcile(): void {
    const mgr = this.mgr!;
    const live = new Set(mgr.list().map((s) => s.id));
    const active = mgr.active?.id;
    const before = layoutIds(this.layout);
    const closedActive = this.lastActive !== null && !live.has(this.lastActive);
    let l: Layout = this.layout.map((c) => c.map((id) => (closedActive && active && id === this.lastActive && !before.includes(active) ? active : id)));
    l = l.map((c) => c.filter((id) => live.has(id))).filter((c) => c.length > 0);
    if (active && !layoutIds(l).includes(active)) {
      if (l.length === 0) l = [[active]];
      else {
        const rep = this.lastActive && layoutIds(l).includes(this.lastActive) ? this.lastActive : l[0]![0]!;
        l = l.map((c) => c.map((id) => (id === rep ? active : id)));
      }
    }
    this.lastActive = active ?? null;
    this.layout = l;
    const ex = this.expanded;
    if (ex && (ex.id !== active || !layoutIds(l).includes(ex.id) || layoutIds(l).length < 2)) this.expanded = null;
  }

  private buildTiles(): void {
    const mgr = this.mgr!;
    const ex = this.expanded;
    this.area.empty();
    const multi = layoutIds(this.layout).length > 1;
    this.area.className = `kh-term-term-area kh-term-grid${multi ? "" : " is-solo"}`;
    this.tiles = [];
    if (this.layout.length === 0) {
      this.area.createDiv({ cls: "kh-term-message kh-term-empty", text: "No sessions. Use New Session or + to start one." });
      return;
    }
    let prevCol: { el: HTMLElement; key: string } | null = null;
    for (const col of this.layout) {
      const colKey = `c:${col[0]}`;
      if (prevCol && ex?.level !== 2) this.addGutter("x", prevCol, colKey);
      const colEl = this.area.createDiv({ cls: "kh-term-col" });
      colEl.style.flexGrow = String(this.weights.get(colKey) ?? 1);
      prevCol = { el: colEl, key: colKey };
      const hasEx = !!ex && col.includes(ex.id);
      if (ex?.level === 2 && !hasEx) colEl.addClass("is-hidden");
      let prevTile: { el: HTMLElement; key: string } | null = null;
      for (const id of col) {
        if (prevTile && !hasEx) this.addGutter("y", prevTile, `r:${id}`, colEl);
        const tile = colEl.createDiv({ cls: "kh-term-tile" });
        tile.style.flexGrow = String(this.weights.get(`r:${id}`) ?? 1);
        prevTile = { el: tile, key: `r:${id}` };
        if (hasEx && id !== ex!.id) tile.addClass("is-hidden");
        let titleEl: HTMLElement | undefined;
        let titleText: HTMLElement | undefined;
        let expandBtn: HTMLElement | undefined;
        if (multi) {
          titleEl = tile.createDiv({ cls: "kh-term-tile-title" });
          titleEl.draggable = true;
          titleEl.createSpan({ cls: "kh-term-pos", text: String(this.tilePos(id)) });
          titleText = titleEl.createSpan({ cls: "kh-term-tile-name" });
          expandBtn = titleEl.createEl("button", { cls: "kh-term-tile-btn" });
          expandBtn.onclick = (e) => { e.stopPropagation(); this.toggleExpand(id); };
          const x = titleEl.createEl("button", { cls: "kh-term-tile-btn", attr: { "aria-label": "Remove from view" } });
          setIcon(x, "x");
          x.onclick = (e) => { e.stopPropagation(); this.removeTile(id); };
          for (const b of [expandBtn, x]) b.ondblclick = (e) => e.stopPropagation();
          titleEl.ondblclick = () => this.toggleExpand(id);
          titleEl.addEventListener("dragstart", (e) => {
            this.dragId = id;
            e.dataTransfer?.setData("text/plain", id);
          });
          titleEl.addEventListener("dragend", () => { this.dragId = null; this.hideDrop(); });
        }
        const body = tile.createDiv({ cls: "kh-term-tile-body" });
        mgr.term(id)?.attach(body);
        tile.addEventListener("pointerdown", () => {
          mgr.setActive(id);
          mgr.term(id)?.focus();
        }, true);
        this.tiles.push({ id, el: tile, titleEl, titleText, expandBtn });
      }
    }
  }

  /**
   * Drag handle between `prev` and the element created right after it (key `nextKey`): moves the boundary, keeping
   * both sides at least a minimum size. Double-click shares the space equally again.
   */
  private addGutter(axis: "x" | "y", prev: { el: HTMLElement; key: string }, nextKey: string, parent: HTMLElement = this.area): void {
    const g = parent.createDiv({ cls: `kh-term-gutter is-${axis}` });
    const min = axis === "x" ? 160 : 80;
    const size = (el: HTMLElement): number => (axis === "x" ? el.getBoundingClientRect().width : el.getBoundingClientRect().height);
    const grow = (el: HTMLElement): number => Number(el.style.flexGrow) || 1;
    const set = (el: HTMLElement, key: string, w: number): void => {
      el.style.flexGrow = String(w);
      this.weights.set(key, w);
    };
    g.addEventListener("pointerdown", (e) => {
      const next = g.nextElementSibling as HTMLElement | null;
      if (e.button !== 0 || !next) return;
      e.preventDefault();
      e.stopPropagation();
      const a = size(prev.el);
      const b = size(next);
      const total = grow(prev.el) + grow(next);
      const start = axis === "x" ? e.clientX : e.clientY;
      g.setPointerCapture(e.pointerId);
      g.addClass("is-dragging");
      let frame = 0;
      const move = (ev: PointerEvent): void => {
        if (a + b < min * 2) return;
        const d = Math.min(b - min, Math.max(min - a, (axis === "x" ? ev.clientX : ev.clientY) - start));
        const wa = (total * (a + d)) / (a + b);
        set(prev.el, prev.key, wa);
        set(next, nextKey, total - wa);
        if (!frame) frame = window.requestAnimationFrame(() => { frame = 0; this.fitTiles(); });
      };
      const up = (ev: PointerEvent): void => {
        g.releasePointerCapture(ev.pointerId);
        g.removeClass("is-dragging");
        g.removeEventListener("pointermove", move);
        g.removeEventListener("pointerup", up);
        g.removeEventListener("pointercancel", up);
        this.fitTiles();
      };
      g.addEventListener("pointermove", move);
      g.addEventListener("pointerup", up);
      g.addEventListener("pointercancel", up);
    });
    g.addEventListener("dblclick", () => {
      const next = g.nextElementSibling as HTMLElement | null;
      if (!next) return;
      const avg = (grow(prev.el) + grow(next)) / 2;
      set(prev.el, prev.key, avg);
      set(next, nextKey, avg);
      this.fitTiles();
    });
  }

  /** Blue outline = agent needs you, green = finished and not yet viewed; the focused tile gets a faint edge. */
  private paintTiles(): void {
    const mgr = this.mgr;
    if (!mgr) return;
    const active = mgr.active?.id;
    for (const t of this.tiles) {
      const s = mgr.get(t.id);
      if (!s) continue;
      const state = s.status === "running" ? s.agent.state : "exited";
      t.el.toggleClass("is-needs", state === "needs-input");
      t.el.toggleClass("is-done", state === "finished");
      t.el.toggleClass("is-focused", t.id === active);
      t.titleText?.setText(mgr.title(s));
      t.titleEl?.toggleClass("has-tag", !!s.color);
      t.titleEl?.style.setProperty("--kh-term-tag", s.color ?? null);
      if (t.expandBtn) {
        const open = this.expanded?.id === t.id;
        setIcon(t.expandBtn, open ? "minimize-2" : "maximize-2");
        t.expandBtn.setAttribute("aria-label", open ? "Restore" : "Expand (double-click header)");
      }
    }
  }

  /** Focus the session in tile `n` (1-based, the number on its header). */
  focusTile(n: number): void {
    const id = layoutIds(this.layout)[n - 1];
    const mgr = this.mgr;
    if (!id || !mgr) return;
    mgr.setActive(id);
    window.setTimeout(() => mgr.term(id)?.focus(), 0);
  }

  /** 1-based position of a session in the tile grid (columns left to right, top to bottom), or 0 when it is not tiled or alone. */
  private tilePos(id: string): number {
    const all = layoutIds(this.layout);
    return all.length > 1 ? all.indexOf(id) + 1 : 0;
  }

  /** True when this session's tile is on screen (not in a background tab, not hidden behind an expanded tile). */
  shows(id: string): boolean {
    return this.tiles.some((t) => t.id === id && t.el.isShown());
  }

  private fitTiles(): void {
    for (const t of this.tiles) this.mgr?.term(t.id)?.fit();
  }

  /** Normal -> fill its column (when stacked) -> fill everything -> normal. */
  private toggleExpand(id: string): void {
    const mgr = this.mgr;
    if (!mgr) return;
    mgr.setActive(id);
    const cur: ExpandLevel = this.expanded?.id === id ? this.expanded.level : 0;
    const n = nextExpand(this.layout, id, cur);
    this.expanded = n === 0 ? null : { id, level: n };
    this.refresh();
  }

  private removeTile(id: string): void {
    const next = removeFromLayout(this.layout, id);
    if (next.length === 0) return;
    this.layout = next;
    this.expanded = null;
    const mgr = this.mgr;
    if (mgr?.active?.id === id) mgr.setActive(layoutIds(next)[0]!);
    this.refresh();
  }

  private tileAt(x: number, y: number): { id: string; rect: DOMRect } | undefined {
    for (const t of this.tiles) {
      const r = t.el.getBoundingClientRect();
      if (r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { id: t.id, rect: r };
    }
    return undefined;
  }

  /** While a session is held over the terminal area: highlight where it would land (edge = split, middle = replace). */
  private showDrop(e: DragEvent): void {
    const dragged = this.dragId;
    const t = dragged ? this.tileAt(e.clientX, e.clientY) : undefined;
    if (!dragged || !t || t.id === dragged || !this.dropEl) { this.hideDrop(); return; }
    const { rect: r } = t;
    const fx = (e.clientX - r.left) / r.width;
    const fy = (e.clientY - r.top) / r.height;
    const want: Zone = fx < 0.22 ? "left" : fx > 0.78 ? "right" : fy > 0.7 ? "below" : fy < 0.3 ? "above" : "replace";
    const zone = resolveZone(this.layout, dragged, t.id, want);
    this.dropTarget = { id: t.id, zone };
    const w = this.dropEl.parentElement!.getBoundingClientRect();
    let { left, top, width, height } = r;
    if (zone === "left") width /= 2;
    else if (zone === "right") { left += width / 2; width /= 2; }
    else if (zone === "above") height /= 2;
    else if (zone === "below") { top += height / 2; height /= 2; }
    Object.assign(this.dropEl.style, { display: "block", left: `${left - w.left}px`, top: `${top - w.top}px`, width: `${width}px`, height: `${height}px` });
  }

  private hideDrop(): void {
    this.dropTarget = null;
    if (this.dropEl) this.dropEl.style.display = "none";
  }

  private commitDrop(): void {
    const dragged = this.dragId;
    const target = this.dropTarget;
    this.dragId = null;
    this.hideDrop();
    if (!dragged || !target) return;
    const next = applyDrop(this.layout, dragged, target.id, target.zone);
    if (!next) return;
    this.layout = next;
    this.expanded = null;
    this.mgr?.setActive(dragged);
    this.refresh();
  }

  private renderList(): void {
    const mgr = this.mgr;
    if (!mgr || this.renamingId !== null) return;
    const scroll = this.list.scrollTop;
    this.list.empty();
    const now = Date.now();
    for (const s of mgr.list()) {
      const row = this.list.createDiv({ cls: "kh-term-row" });
      if (mgr.active?.id === s.id) row.addClass("is-active");
      if (s.status !== "running") row.addClass("is-exited");
      row.draggable = true;
      const stripe = row.createDiv({ cls: "kh-term-stripe" });
      if (s.color) stripe.style.background = s.color;
      const main = row.createDiv({ cls: "kh-term-main" });

      const top = main.createDiv({ cls: "kh-term-top" });
      const state = s.status === "running" ? s.agent.state : "exited";
      const stateLabel = s.status === "stopped" ? "Stopped" : STATE_LABEL[state];
      top.createDiv({ cls: `kh-term-light kh-term-light-${state}`, attr: { "aria-label": stateLabel, title: stateLabel } });
      const pos = this.tilePos(s.id);
      if (pos > 0) top.createSpan({ cls: "kh-term-pos", text: String(pos), attr: { "aria-label": `On screen: tile ${pos}` } });
      const title = top.createDiv({ cls: "kh-term-title", text: mgr.title(s) });
      if (s.manualTitle) setIcon(top.createDiv({ cls: "kh-term-pin", attr: { "aria-label": "Named manually" } }), "pin");
      const subs = s.agent.subAgents.filter((a) => a.status === "running" || now - (a.endedAt ?? now) < SUBAGENT_FADE_MS);
      const running = runningCount(s.agent);
      if (subs.length > 0) {
        const badge = top.createSpan({ cls: "kh-term-count", text: `⚙ ${running}`, attr: { "aria-label": "Sub-agents (click to collapse)" } });
        badge.onclick = (e) => {
          e.stopPropagation();
          if (!this.subsClosed.delete(s.id)) this.subsClosed.add(s.id);
          this.renderList();
        };
      }
      top.createDiv({ cls: "kh-term-age", text: formatAge(now - s.lastOutputAt) });
      if (s.status === "running" && s.agent.activity && (state === "working" || state === "needs-input")) {
        main.createDiv({ cls: "kh-term-activity", text: s.agent.activity });
      }
      if (subs.length > 0 && !this.subsClosed.has(s.id)) {
        const ul = main.createDiv({ cls: "kh-term-subs" });
        for (const a of subs) {
          const line = ul.createDiv({ cls: `kh-term-sub is-${a.status}` });
          if (a.status === "done") line.style.animationDelay = `${SUBAGENT_FADE_MS * 0.7 - (now - (a.endedAt ?? now))}ms`;
          line.createSpan({ cls: "kh-term-sub-mark", text: a.status === "done" ? "✓" : "" });
          line.createSpan({ cls: "kh-term-sub-text", text: [a.type, a.description].filter(Boolean).join(": ") || "sub-agent" });
        }
      }

      if (s.status !== "running") {
        const ex = main.createDiv({ cls: "kh-term-exit" });
        ex.createSpan({ text: s.status === "stopped" ? "stopped" : `exit ${s.exitCode ?? "?"}`, cls: "kh-term-exit-code" });
        if (mgr.canResume(s)) {
          const resume = ex.createEl("button", { text: "Resume", cls: "mod-cta" });
          resume.onclick = (e) => { e.stopPropagation(); mgr.resume(s.id); };
        } else if (s.status === "stopped" && s.kind === "claude") {
          const why = "Can't resume: no Claude session id was captured. Run \"kyle-hub: Install hooks\", then start a new session.";
          const resume = ex.createEl("button", { text: "Resume", cls: "is-disabled", attr: { "aria-label": why } });
          resume.onclick = (e) => { e.stopPropagation(); new Notice(why, 8000); };
        }
        const restart = ex.createEl("button", { text: "Restart" });
        restart.onclick = (e) => { e.stopPropagation(); mgr.restart(s.id); };
        const close = ex.createEl("button", { text: "Close" });
        close.onclick = (e) => { e.stopPropagation(); mgr.close(s.id); };
      }

      row.onclick = () => mgr.setActive(s.id);
      title.ondblclick = (e) => { e.stopPropagation(); this.startRename(s, title); };
      row.oncontextmenu = (e) => { e.preventDefault(); this.contextMenu(s, e, title); };

      row.addEventListener("dragstart", (e) => {
        this.dragId = s.id;
        e.dataTransfer?.setData("text/plain", s.id);
      });
      row.addEventListener("dragend", () => {
        this.dragId = null;
        this.list.querySelectorAll(".kh-term-drop").forEach((n) => n.removeClass("kh-term-drop"));
        this.hideDrop();
      });
      row.addEventListener("dragover", (e) => {
        if (!this.dragId) return;
        e.preventDefault();
        row.addClass("kh-term-drop");
      });
      row.addEventListener("dragleave", () => row.removeClass("kh-term-drop"));
      row.addEventListener("drop", (e) => {
        e.preventDefault();
        const id = this.dragId;
        this.dragId = null;
        if (id) mgr.move(id, mgr.list().findIndex((x) => x.id === s.id));
      });
    }
    this.list.scrollTop = scroll;
  }

  private startRename(s: Session, titleEl: HTMLElement): void {
    const mgr = this.mgr;
    if (!mgr || this.renamingId !== null) return;
    this.renamingId = s.id;
    const input = createEl("input", { type: "text", cls: "kh-term-rename", value: s.manualTitle ?? mgr.title(s) });
    titleEl.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      this.renamingId = null;
      if (commit) mgr.rename(s.id, input.value);
      else this.renderList();
    };
    input.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === "Enter") finish(true);
      else if (e.key === "Escape") finish(false);
    };
    input.onblur = () => finish(true);
    input.onclick = (e) => e.stopPropagation();
    input.ondblclick = (e) => e.stopPropagation();
  }

  private contextMenu(s: Session, e: MouseEvent, titleEl: HTMLElement): void {
    const mgr = this.mgr;
    if (!mgr) return;
    const menu = new Menu();
    menu.addItem((i) => i.setTitle("Rename").setIcon("pencil").onClick(() => this.startRename(s, titleEl)));
    menu.addItem((i) =>
      i.setTitle("Colour tag").setIcon("palette").onClick(() => {
        const sub = new Menu();
        for (const [name, hex] of Object.entries(COLORS)) {
          sub.addItem((c) => c.setTitle(`${s.color === hex ? "● " : ""}${name}`).onClick(() => mgr.setColor(s.id, hex)));
        }
        sub.addItem((c) => c.setTitle("None").onClick(() => mgr.setColor(s.id, undefined)));
        sub.showAtPosition({ x: e.clientX, y: e.clientY });
      }),
    );
    if (mgr.canResume(s)) menu.addItem((i) => i.setTitle("Resume").setIcon("play").onClick(() => mgr.resume(s.id)));
    menu.addItem((i) => i.setTitle("Restart").setIcon("refresh-cw").onClick(() => mgr.restart(s.id)));
    menu.addItem((i) =>
      i.setTitle("Kill").setIcon("skull").setDisabled(s.status !== "running").onClick(() => mgr.kill(s.id)),
    );
    menu.addItem((i) =>
      i.setTitle("Copy working folder").setIcon("copy").onClick(() => {
        void navigator.clipboard.writeText(s.cwd).then(() => new Notice("Copied working folder"));
      }),
    );
    menu.showAtMouseEvent(e);
  }
}
