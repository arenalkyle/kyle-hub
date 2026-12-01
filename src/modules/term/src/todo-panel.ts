import { Component, Keymap, MarkdownRenderer, Menu, Notice, normalizePath, setIcon, TFile, type App } from "obsidian";
import { addTodo, clearDone, ensureBlockId, parseTodos, randomBlockId, removeTodo, setDone, setText, type TodoItem } from "./todo";

/**
 * Checklist in the session sidebar, stored as `- [ ]` lines in a vault note so items render
 * links (`[[note]]`, URLs) and can be linked to by block id.
 */
export class TodoPanel extends Component {
  private listEl: HTMLElement;
  private countEl: HTMLElement;
  private input: HTMLInputElement;
  private rendered: Component | null = null;
  private editingLine: number | null = null;

  constructor(readonly el: HTMLElement, private app: App, private filePath: () => string) {
    super();
    el.addClass("kh-term-todo");
    const header = el.createDiv({ cls: "kh-term-todo-header" });
    header.createSpan({ cls: "kh-term-todo-title", text: "Todo" });
    this.countEl = header.createSpan({ cls: "kh-term-todo-count" });
    const clear = header.createEl("button", { cls: "kh-term-todo-icon", attr: { "aria-label": "Clear completed" } });
    setIcon(clear, "list-x");
    clear.onclick = () => void this.mutate(clearDone);
    const open = header.createEl("button", { cls: "kh-term-todo-icon", attr: { "aria-label": "Open note" } });
    setIcon(open, "file-text");
    open.onclick = (e) => void this.openNote(!!Keymap.isModEvent(e));
    this.listEl = el.createDiv({ cls: "kh-term-todo-list" });
    this.input = el.createEl("input", { cls: "kh-term-todo-input", attr: { type: "text", placeholder: "Add a task… (Enter)" } });
    this.input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      const text = this.input.value;
      if (!text.trim()) return;
      this.input.value = "";
      void this.mutate((md) => addTodo(md, text));
    });
  }

  override onload(): void {
    const refresh = (f: { path: string }) => { if (f.path === this.path()) void this.render(); };
    this.registerEvent(this.app.vault.on("modify", refresh));
    this.registerEvent(this.app.vault.on("create", refresh));
    this.registerEvent(this.app.vault.on("delete", refresh));
    this.registerEvent(this.app.vault.on("rename", (f, old) => { if (f.path === this.path() || old === this.path()) void this.render(); }));
    // Links inside rendered task text: internal ones open in Obsidian, externals in the browser.
    this.registerDomEvent(this.listEl, "click", (e) => {
      const a = (e.target as HTMLElement).closest("a");
      if (!a) return;
      e.preventDefault();
      e.stopPropagation();
      const href = a.getAttr("data-href") ?? a.getAttr("href") ?? "";
      if (a.hasClass("internal-link")) void this.app.workspace.openLinkText(href, this.path(), Keymap.isModEvent(e));
      else if (href) window.open(href);
    });
    void this.render();
  }

  override onunload(): void {
    this.rendered?.unload();
    this.rendered = null;
  }

  private path(): string {
    let p = this.filePath().trim() || "Todo.md";
    if (!p.toLowerCase().endsWith(".md")) p += ".md";
    return normalizePath(p);
  }

  private file(): TFile | null {
    const f = this.app.vault.getAbstractFileByPath(this.path());
    return f instanceof TFile ? f : null;
  }

  /** Applies `fn` to the note atomically, creating the note (and its folder) on first write. */
  private async mutate(fn: (md: string) => string): Promise<void> {
    try {
      const f = this.file();
      if (f) { await this.app.vault.process(f, fn); return; }
      const md = fn("");
      if (!md) return;
      const p = this.path();
      const dir = p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
      if (dir && !this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
      await this.app.vault.create(p, md);
    } catch (e) {
      new Notice(`Todo: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async render(): Promise<void> {
    if (this.editingLine !== null) return;
    const f = this.file();
    const md = f ? await this.app.vault.cachedRead(f) : "";
    const items = parseTodos(md);
    this.rendered?.unload();
    const comp = new Component();
    comp.load();
    this.rendered = comp;
    this.listEl.empty();
    const open = items.filter((i) => !i.done).length;
    this.countEl.textContent = items.length ? `${open}/${items.length}` : "";
    if (items.length === 0) {
      this.listEl.createDiv({ cls: "kh-term-todo-empty", text: "No tasks yet. Add one below." });
      return;
    }
    for (const item of items) this.renderItem(item, comp);
  }

  private renderItem(item: TodoItem, comp: Component): void {
    const row = this.listEl.createDiv({ cls: "kh-term-todo-item" });
    row.toggleClass("is-done", item.done);
    row.style.paddingLeft = `${6 + Math.min(item.indent, 12) * 6}px`;
    const box = row.createEl("input", { attr: { type: "checkbox" }, cls: "kh-term-todo-check" });
    box.checked = item.done;
    box.onchange = () => void this.mutate((md) => setDone(md, item.line, box.checked));
    const text = row.createDiv({ cls: "kh-term-todo-text" });
    void MarkdownRenderer.render(this.app, item.text, text, this.path(), comp).then(() => {
      // Single-line rendering: unwrap the paragraph the renderer adds.
      const p = text.querySelector(":scope > p");
      if (p && text.childElementCount === 1) p.replaceWith(...Array.from(p.childNodes));
    });
    text.ondblclick = (e) => {
      if ((e.target as HTMLElement).closest("a")) return;
      this.startEdit(row, text, item);
    };
    const del = row.createEl("button", { cls: "kh-term-todo-del", attr: { "aria-label": "Delete" } });
    setIcon(del, "x");
    del.onclick = () => void this.mutate((md) => removeTodo(md, item.line));
    row.oncontextmenu = (e) => {
      e.preventDefault();
      const menu = new Menu();
      menu.addItem((i) => i.setTitle("Edit").setIcon("pencil").onClick(() => this.startEdit(row, text, item)));
      menu.addItem((i) => i.setTitle("Copy link").setIcon("link").onClick(() => void this.copyLink(item)));
      menu.addItem((i) => i.setTitle(item.done ? "Mark open" : "Mark done").setIcon("check").onClick(() => void this.mutate((md) => setDone(md, item.line, !item.done))));
      menu.addItem((i) => i.setTitle("Open note").setIcon("file-text").onClick(() => void this.openNote(false, item.line)));
      menu.addSeparator();
      menu.addItem((i) => i.setTitle("Delete").setIcon("trash").onClick(() => void this.mutate((md) => removeTodo(md, item.line))));
      menu.showAtMouseEvent(e);
    };
  }

  private startEdit(row: HTMLElement, text: HTMLElement, item: TodoItem): void {
    this.editingLine = item.line;
    text.empty();
    const input = text.createEl("input", { cls: "kh-term-todo-edit", attr: { type: "text" } });
    input.value = item.text;
    row.addClass("is-editing");
    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      this.editingLine = null;
      const v = input.value.trim();
      if (!save || v === item.text) { void this.render(); return; }
      void this.mutate((md) => (v ? setText(md, item.line, v) : removeTodo(md, item.line)));
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); finish(true); }
      else if (e.key === "Escape") { e.preventDefault(); finish(false); }
    });
    input.addEventListener("blur", () => finish(true));
    input.focus();
    input.select();
  }

  /** Adds a block id to the task if needed and copies a link to it. */
  private async copyLink(item: TodoItem): Promise<void> {
    let id: string | null = item.blockId ?? null;
    if (!id) await this.mutate((md) => { const r = ensureBlockId(md, item.line, randomBlockId); id = r.id; return r.md; });
    const f = this.file();
    if (!f || !id) { new Notice("Todo: could not link to that task."); return; }
    const link = this.app.fileManager.generateMarkdownLink(f, "", `#^${id}`, item.text.slice(0, 60));
    await navigator.clipboard.writeText(link);
    new Notice("Link copied");
  }

  private async openNote(newLeaf: boolean, line?: number): Promise<void> {
    const f = this.file();
    if (!f) { new Notice("Todo: the note does not exist yet. Add a task first."); return; }
    await this.app.workspace.getLeaf(newLeaf ? "tab" : false).openFile(f, line === undefined ? undefined : { eState: { line } });
  }
}
