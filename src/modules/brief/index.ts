import { App, Component, MarkdownRenderer, Modal, Notice, Setting } from "obsidian";
import type { Hub, HubModule, ModuleContext } from "../../core";
import { vaultProfileOf } from "../../core/profile";
import {
  addDays,
  briefDue,
  briefWindow,
  DEFAULT_BRIEF_HOUR,
  DEFAULT_BRIEF_TZ,
  dayKeyOf,
  isValidTimeZone,
  renderBrief,
  weekdayOf,
  zonedParts,
} from "../../core/domain/brief";
import { gatherBrief, realGit } from "./gather";

/** Briefs live in a dot folder so they stay out of the file explorer, search and graph. */
export const BRIEF_FOLDER = ".kyle-hub/briefs";

export const briefSettings = {
  id: "brief" as const,
  defaults: { hour: DEFAULT_BRIEF_HOUR, timeZone: DEFAULT_BRIEF_TZ, acknowledged: "" },
  enabledByDefault: true,
};

interface BriefSettings {
  hour: number;
  timeZone: string;
  acknowledged: string;
}

const CHECK_MS = 60_000;
const RETRY_MS = 30 * 60_000;

function settingsOf(ctx: ModuleContext): BriefSettings {
  const s = ctx.settings.get() as unknown as Partial<BriefSettings>;
  const hour = typeof s.hour === "number" && s.hour >= 0 && s.hour <= 23 ? Math.floor(s.hour) : DEFAULT_BRIEF_HOUR;
  const timeZone = typeof s.timeZone === "string" && isValidTimeZone(s.timeZone) ? s.timeZone : DEFAULT_BRIEF_TZ;
  return { hour, timeZone, acknowledged: typeof s.acknowledged === "string" ? s.acknowledged : "" };
}

/** The most recent weekday on or before today (for "show" on a weekend). */
function latestKey(now: Date, tz: string): string {
  let k = dayKeyOf(zonedParts(now, tz));
  while (weekdayOf(k) === 0 || weekdayOf(k) === 6) k = addDays(k, -1);
  return k;
}

/** A popup that only the "Done" button closes: Escape and clicks outside are ignored. */
class BriefModal extends Modal {
  private allowClose = false;
  private readonly comp = new Component();

  constructor(app: App, private readonly markdown: string, private readonly sourcePath: string, private readonly onDone: () => void) {
    super(app);
  }

  override onOpen(): void {
    this.modalEl.addClass("kh-brief-modal");
    this.containerEl.addClass("kh-brief-container");
    this.comp.load();
    const body = this.contentEl.createDiv({ cls: "kh-brief-body markdown-rendered" });
    void MarkdownRenderer.render(this.app, this.markdown, body, this.sourcePath, this.comp);
    const footer = this.contentEl.createDiv({ cls: "kh-brief-footer" });
    const btn = footer.createEl("button", { text: "Done reading", cls: "mod-cta" });
    btn.addEventListener("click", () => {
      this.allowClose = true;
      this.close();
    });
    this.scope.register([], "Escape", () => false);
    window.setTimeout(() => btn.focus(), 50);
  }

  override close(): void {
    if (this.allowClose) super.close();
  }

  override onClose(): void {
    this.comp.unload();
    this.contentEl.empty();
    this.onDone();
  }
}

export const briefModule: HubModule = {
  id: "brief",
  load(hub: Hub, ctx: ModuleContext) {
    let open = false;
    let building = false;
    /** After a failed build, automatic retries wait (no notice every minute). */
    let retryAt = 0;
    const notePath = (key: string): string => `${BRIEF_FOLDER}/${key}.md`;

    const build = async (key: string, force: boolean): Promise<string> => {
      const adapter = hub.app.vault.adapter;
      const path = notePath(key);
      if (!force && (await adapter.exists(path))) return adapter.read(path);
      const { timeZone } = settingsOf(ctx);
      const w = briefWindow(key, timeZone);
      const core = hub.settings.module("core") as { repos?: Record<string, { path?: unknown }> };
      const repoPaths = Object.values(core.repos ?? {}).flatMap((r) => (typeof r?.path === "string" && r.path ? [r.path] : []));
      const data = await gatherBrief(w, {
        logs: hub.services.get("logs"),
        tickets: hub.services.get("tickets"),
        profile: vaultProfileOf(core),
        repoPaths,
        git: realGit,
      });
      const md = renderBrief({ window: w, tz: timeZone, ...data });
      for (const dir of [".kyle-hub", BRIEF_FOLDER]) if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
      await adapter.write(path, md);
      return md;
    };

    const show = async (key: string, opts: { force?: boolean; acknowledge: boolean }): Promise<void> => {
      if (open || building) return;
      building = true;
      let md: string;
      try {
        md = await build(key, opts.force ?? false);
      } catch (e) {
        console.error("kyle-hub: morning brief failed", e);
        retryAt = Date.now() + RETRY_MS;
        new Notice("kyle-hub: the morning brief could not be built; see the console.");
        return;
      } finally {
        building = false;
      }
      open = true;
      new BriefModal(hub.app, md, notePath(key), () => {
        open = false;
        if (opts.acknowledge) void ctx.settings.update({ acknowledged: key });
      }).open();
    };

    const check = (): void => {
      if (Date.now() < retryAt) return;
      const s = settingsOf(ctx);
      const key = briefDue(new Date(), s.timeZone, s.hour, s.acknowledged || undefined);
      if (key) void show(key, { acknowledge: true });
    };

    hub.app.workspace.onLayoutReady(() => {
      check();
      ctx.registerInterval(window.setInterval(check, CHECK_MS));
    });
    ctx.registerEvent(hub.app.workspace.on("window-open", check));

    ctx.addCommand({
      id: "brief-show",
      name: "Show morning brief",
      callback: () => {
        const s = settingsOf(ctx);
        const key = latestKey(new Date(), s.timeZone);
        void show(key, { acknowledge: briefDue(new Date(), s.timeZone, s.hour, s.acknowledged || undefined) === key });
      },
    });
    ctx.addCommand({
      id: "brief-rebuild",
      name: "Rebuild morning brief",
      callback: () => {
        const s = settingsOf(ctx);
        const key = latestKey(new Date(), s.timeZone);
        void show(key, { force: true, acknowledge: briefDue(new Date(), s.timeZone, s.hour, s.acknowledged || undefined) === key });
      },
    });
    ctx.addSettingsSection({ render: (el) => renderSettings(el, ctx) });
  },
};

function renderSettings(el: HTMLElement, ctx: ModuleContext): void {
  const s = settingsOf(ctx);
  el.createEl("h3", { text: "Morning brief" });
  el.createEl("p", {
    cls: "setting-item-description",
    text: `Monday to Friday, from the hour below, a popup shows what the last working day's sessions did: their tickets and commits (Monday covers Friday to Sunday). It comes back until you press "Done reading". Notes are kept in ${BRIEF_FOLDER}/.`,
  });
  new Setting(el)
    .setName("Show from (hour)")
    .setDesc("0–23, in the time zone below.")
    .addText((t) =>
      t.setValue(String(s.hour)).onChange((v) => {
        const n = Number(v);
        if (Number.isInteger(n) && n >= 0 && n <= 23) void ctx.settings.update({ hour: n });
      }),
    );
  new Setting(el)
    .setName("Time zone")
    .setDesc(`IANA name, e.g. ${DEFAULT_BRIEF_TZ} (US Central).`)
    .addText((t) =>
      t.setValue(s.timeZone).onChange((v) => {
        if (isValidTimeZone(v.trim())) void ctx.settings.update({ timeZone: v.trim() });
      }),
    );
}
