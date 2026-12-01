/** Checklist lines in a markdown note. Pure: every edit keeps non-task lines untouched. */

export interface TodoItem {
  /** 0-based line index in the note. */
  line: number;
  indent: number;
  done: boolean;
  text: string;
  blockId?: string;
}

const TASK = /^(\s*)[-*+] \[([^\]])\] ?(.*)$/;
const BLOCK_ID = /\s+\^([A-Za-z0-9-]+)\s*$/;

interface Parsed { indent: string; bullet: string; mark: string; text: string; blockId?: string }

function parseLine(raw: string): Parsed | null {
  const m = TASK.exec(raw);
  if (!m) return null;
  const indent = m[1] ?? "";
  const bullet = raw.slice(indent.length, indent.length + 1);
  let text = m[3] ?? "";
  const b = BLOCK_ID.exec(text);
  const blockId = b?.[1];
  if (b) text = text.slice(0, b.index);
  return { indent, bullet, mark: m[2] ?? " ", text, blockId };
}

function format(p: Parsed): string {
  return `${p.indent}${p.bullet} [${p.mark}] ${p.text}${p.blockId ? ` ^${p.blockId}` : ""}`;
}

function splitLines(md: string): { lines: string[]; eol: string } {
  const eol = md.includes("\r\n") ? "\r\n" : "\n";
  return { lines: md.split(/\r?\n/), eol };
}

export function parseTodos(md: string): TodoItem[] {
  const out: TodoItem[] = [];
  splitLines(md).lines.forEach((raw, line) => {
    const p = parseLine(raw);
    if (!p) return;
    out.push({ line, indent: p.indent.replace(/\t/g, "    ").length, done: p.mark !== " ", text: p.text, blockId: p.blockId });
  });
  return out;
}

/** Applies `fn` to the task on `line`; returns `md` unchanged when that line is not a task. */
function editLine(md: string, line: number, fn: (p: Parsed) => Parsed | null): string {
  const { lines, eol } = splitLines(md);
  const raw = lines[line];
  const p = raw === undefined ? null : parseLine(raw);
  if (!p) return md;
  const next = fn(p);
  if (next) lines[line] = format(next);
  else lines.splice(line, 1);
  return lines.join(eol);
}

export function setDone(md: string, line: number, done: boolean): string {
  return editLine(md, line, (p) => ({ ...p, mark: done ? "x" : " " }));
}

/** Replaces the task text; keeps its block id so links to it still resolve. */
export function setText(md: string, line: number, text: string): string {
  return editLine(md, line, (p) => ({ ...p, text: oneLine(text) }));
}

export function removeTodo(md: string, line: number): string {
  return editLine(md, line, () => null);
}

/** Appends an open task at the end of the note. */
export function addTodo(md: string, text: string): string {
  const t = oneLine(text);
  if (!t) return md;
  const { eol } = splitLines(md);
  if (md === "") return `- [ ] ${t}${eol}`;
  const body = md.replace(/(\r?\n)+$/, "");
  return `${body}${eol}- [ ] ${t}${eol}`;
}

/** Removes every checked task. */
export function clearDone(md: string): string {
  const { lines, eol } = splitLines(md);
  return lines.filter((raw) => {
    const p = parseLine(raw);
    return !p || p.mark === " ";
  }).join(eol);
}

/** Gives the task a block id (`^id`) when it has none, so `[[note#^id]]` links to it. */
export function ensureBlockId(md: string, line: number, newId: () => string): { md: string; id: string | null } {
  let id: string | null = null;
  const next = editLine(md, line, (p) => {
    id = p.blockId ?? newId();
    return { ...p, blockId: id };
  });
  return { md: next, id };
}

export function randomBlockId(): string {
  return Math.random().toString(36).slice(2, 8);
}

function oneLine(text: string): string {
  return text.replace(/\s*\r?\n\s*/g, " ").trim();
}
