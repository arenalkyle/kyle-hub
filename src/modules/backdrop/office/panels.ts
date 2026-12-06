import type { CcRetroRun, CcSnapshot } from "../../../core/domain/ccData";

// Popover content for the live-data props (26.2), as plain models: `panelView.ts` renders them and wires the
// buttons, so what each popover says (and when a button is enabled) is unit-tested without a DOM.

export type PanelId = "system" | "brain" | "spend" | "queue" | "boss" | "door";

export interface PanelRow {
  label: string;
  value?: string;
  /** Sparkline values, oldest first. */
  series?: number[];
  /** 0..100 progress bar. */
  bar?: number;
  sub?: string;
}
export interface PanelButton {
  id: string;
  text: string;
  disabled?: boolean;
  primary?: boolean;
}
export interface PanelModel {
  title: string;
  notes: string[];
  rows: PanelRow[];
  buttons: PanelButton[];
  /** Tone of the first note (retro run state). */
  tone?: "running" | "done" | "error";
}

const OFF = (what: string): PanelModel["notes"] => [`${what} is off or has no data yet.`];
const pct = (n: number): string => `${Math.round(n)}%`;
const usd = (n: number): string => `$${n.toFixed(2)}`;

export function systemPanel(d: CcSnapshot): PanelModel {
  const s = d.system;
  if (!s) return { title: "System", notes: ["Sampling…"], rows: [], buttons: [] };
  const rows: PanelRow[] = [
    { label: "CPU", value: pct(s.cpu), series: s.history.cpu },
    { label: "RAM", value: `${s.ramUsedGb.toFixed(1)} / ${s.ramTotalGb.toFixed(0)} GB`, series: s.history.ram },
  ];
  if (s.gpu) {
    rows.push(
      { label: "GPU load", value: pct(s.gpu.load), series: s.history.gpuLoad },
      { label: "GPU temp", value: `${Math.round(s.gpu.tempC)} °C`, series: s.history.gpuTemp },
      { label: "GPU memory", value: `${Math.round(s.gpu.memUsedMb)} / ${Math.round(s.gpu.memTotalMb)} MB`, bar: s.gpu.memTotalMb > 0 ? (s.gpu.memUsedMb / s.gpu.memTotalMb) * 100 : 0 },
      { label: "GPU power", value: `${Math.round(s.gpu.powerW)} W` },
    );
  }
  return { title: s.gpu ? `System · ${s.gpu.name}` : "System", notes: [], rows, buttons: [{ id: "insights", text: "Open agent insights" }] };
}

export function brainPanel(d: CcSnapshot): PanelModel {
  const b = d.brain;
  if (!b) return { title: "Brain vitals", notes: OFF("The brain module"), rows: [], buttons: [] };
  const rows: PanelRow[] = [
    ...(b.score !== undefined ? [{ label: "Health score", value: `${b.score} / 100`, bar: b.score }] : []),
    { label: "Docs · Scripts", value: `${b.docs} · ${b.scripts}` },
    { label: "Skills · Agents", value: `${b.skills} · ${b.agents}` },
    { label: "Notes read (1 h)", value: String(b.notesRead), sub: `You opened ${b.humanOpens}` },
    { label: "Writes (1 h)", value: String(b.writes) },
    { label: "Searches (1 h)", value: String(b.searches) },
    { label: "Active agents (5 min)", value: String(b.activeAgents) },
  ];
  return { title: "Brain vitals", notes: [], rows, buttons: [] };
}

export function spendPanel(d: CcSnapshot): PanelModel {
  const rows: PanelRow[] = [];
  if (d.spend) {
    rows.push(
      { label: "Today", value: usd(d.spend.today) },
      { label: "7 days", value: usd(d.spend.last7) },
      { label: "30 days", value: usd(d.spend.last30), series: d.spend.daily },
    );
  }
  for (const u of d.usage ?? []) {
    if (u.bars) {
      for (const b of u.bars) rows.push({ label: `${u.label} · ${b.label}`, value: pct(b.percent), bar: b.percent, ...(b.reset ? { sub: `resets in ${b.reset}` } : {}) });
    } else if (u.dollars) {
      const x = u.dollars;
      rows.push({ label: u.label, value: `${x.today} today`, sub: `${x.month} this month${x.budget ? ` of ${x.budget}` : ""}`, ...(x.budgetPercent !== undefined ? { bar: x.budgetPercent } : {}) });
    }
  }
  return { title: "Spend", notes: d.spend ? [] : OFF("Run history"), rows, buttons: [] };
}

export function queuePanel(d: CcSnapshot): PanelModel {
  const q = d.queue;
  if (!q) return { title: "Tickets", notes: OFF("The tickets module"), rows: [], buttons: [] };
  return {
    title: "Tickets",
    notes: [],
    rows: [
      { label: "Triage", value: String(q.triage) },
      { label: "Queue", value: String(q.queue) },
      { label: "Running", value: String(q.running) },
      { label: "Needs you", value: String(q.needsYou) },
    ],
    buttons: [{ id: "tickets", text: "Open Tickets", primary: true }],
  };
}

/** The Run retro button for a run state: label and whether it can be pressed. */
export function retroButton(run: CcRetroRun | undefined): PanelButton {
  if (run?.state === "running") return { id: "retro-run", text: "Running retro…", disabled: true, primary: true };
  if (run?.state === "done") return { id: "retro-run", text: "Run again", primary: true };
  if (run?.state === "error") return { id: "retro-run", text: "Retry retro", primary: true };
  return { id: "retro-run", text: "Run retro", primary: true };
}

const ago = (iso: string | undefined, now: number): string => {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "never";
  const ms = Math.max(0, now - t);
  if (ms < 60_000) return "just now";
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min ago`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)} h ago`;
  return `${Math.floor(ms / 86_400_000)} d ago`;
};

/** Boss popover: retro status, the run button (same action as the HUD chip), the latest note, today's papers. */
export function bossPanel(d: CcSnapshot, papers: number, now: number): PanelModel {
  const r = d.retro;
  const rows: PanelRow[] = [{ label: "Papers delivered today", value: String(papers) }];
  if (!r) return { title: "Boss", notes: OFF("The terminal module (retro)"), rows, buttons: [] };
  rows.unshift(
    { label: "Last retro", value: ago(r.lastRetroAt, now) },
    { label: "Sessions since", value: String(r.sessionsSince), sub: r.sessionsSince >= r.nudgeAt ? "time for a retro" : `nudge at ${r.nudgeAt}` },
  );
  const buttons: PanelButton[] = [retroButton(r.run)];
  if (r.lastNote) buttons.push({ id: "retro-note", text: "Open latest retro note" });
  return { title: "Boss", notes: r.run ? [r.run.text] : [], rows, buttons, ...(r.run ? { tone: r.run.state } : {}) };
}

// ---- door / reception bell: start a new session, with a confirm step

export type DoorChoice = "session" | "ticket";
export interface DoorState {
  step: "ask" | "confirm" | "starting" | "done" | "error";
  choice?: DoorChoice;
  message?: string;
}
export type DoorAction = { type: "begin"; choice: DoorChoice } | { type: "cancel" } | { type: "yes" } | { type: "ok"; message?: string } | { type: "fail"; message: string };

export const doorStart: DoorState = { step: "ask" };

/** Pure transitions. Nothing starts before `yes` from the confirm step; a second `yes` while starting is ignored. */
export function doorNext(s: DoorState, a: DoorAction): DoorState {
  switch (a.type) {
    case "begin":
      return s.step === "ask" || s.step === "done" || s.step === "error" ? { step: "confirm", choice: a.choice } : s;
    case "cancel":
      return s.step === "confirm" ? doorStart : s;
    case "yes":
      return s.step === "confirm" ? { step: "starting", ...(s.choice ? { choice: s.choice } : {}) } : s;
    case "ok":
      return s.step === "starting" ? { step: "done", ...(a.message ? { message: a.message } : {}) } : s;
    case "fail":
      return s.step === "starting" ? { step: "error", message: a.message } : s;
  }
}

export interface DoorOptions {
  canStartSession: boolean;
  /** Head of the launch queue, when the launcher can run it. */
  nextTicket?: string;
}

export function doorPanel(s: DoorState, o: DoorOptions): PanelModel {
  const what = s.choice === "ticket" && o.nextTicket ? `launch ${o.nextTicket} in a new session` : "start a new Claude session";
  switch (s.step) {
    case "confirm":
      return { title: "Reception", notes: [`Really ${what}?`], rows: [], buttons: [{ id: "door-yes", text: "Yes, go", primary: true }, { id: "door-cancel", text: "Cancel" }] };
    case "starting":
      return { title: "Reception", notes: ["Starting…"], rows: [], buttons: [{ id: "door-yes", text: "Starting…", disabled: true, primary: true }], tone: "running" };
    case "done":
      return { title: "Reception", notes: [s.message ?? "Session started."], rows: [], buttons: doorButtons(o), tone: "done" };
    case "error":
      return { title: "Reception", notes: [s.message ?? "Could not start a session."], rows: [], buttons: doorButtons(o), tone: "error" };
    default:
      if (!o.canStartSession && !o.nextTicket) return { title: "Reception", notes: ["The terminal module is off, so no sessions can be started."], rows: [], buttons: [] };
      return { title: "Reception", notes: ["Ring the bell to start work."], rows: [], buttons: doorButtons(o) };
  }
}

function doorButtons(o: DoorOptions): PanelButton[] {
  return [
    ...(o.canStartSession ? [{ id: "door-session", text: "New Claude session", primary: true }] : []),
    ...(o.nextTicket ? [{ id: "door-ticket", text: `Launch ${o.nextTicket}` }] : []),
  ];
}

/** Arcade high score: real sessions closed today when ccData has them, else the boss's paper count. */
export function arcadeScoreLine(closedToday: number | undefined, papers: number): string {
  const n = closedToday ?? papers;
  return `${n} session${n === 1 ? "" : "s"} closed today`;
}

/** An extra quip for the vending machine and coffee maker that mentions today's spend (undefined when unknown). */
export function spendQuip(todayUsd: number | undefined): string | undefined {
  if (todayUsd === undefined) return undefined;
  return todayUsd >= 20 ? `${usd(todayUsd)} burned today. Maybe a snack, not a feast.` : `Only ${usd(todayUsd)} spent today. Treat yourself.`;
}
