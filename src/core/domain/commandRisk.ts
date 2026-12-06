/**
 * Shell command risk classifier (pure; shared with the CLI).
 *
 * Takes the RAW command line, not `normalizeCommand` output: that drops every flag, which is exactly
 * what risk depends on (`rm -rf x` normalises to `rm <path>`). The parser classifies before normalising
 * and stores only the verdict. Each `;`, `&&`, `||`, `|`, `&` and newline segment is checked; the most
 * severe verdict wins (destructive > bypass > force). Quoted tokens never count as flags, so
 * `git commit -m "no --force"` is clean; `sh -c "<cmd>"` and `pwsh -Command "<cmd>"` are classified recursively.
 */
export type CommandRisk = "destructive" | "force" | "bypass";

interface Tok {
  text: string;
  quoted: boolean;
}
interface Seg {
  raw: string;
  toks: Tok[];
  /** Operator that follows this segment (`|` means its stdout feeds the next one). */
  next: string;
}

const RANK: Readonly<Record<CommandRisk, number>> = { force: 1, bypass: 2, destructive: 3 };
const worse = (a: CommandRisk | undefined, b: CommandRisk | undefined): CommandRisk | undefined => (!a ? b : !b ? a : RANK[b] > RANK[a] ? b : a);

function tokenize(s: string): Tok[] {
  const out: Tok[] = [];
  let cur = "";
  let q: string | null = null;
  let had = false;
  let quoted = false;
  for (const ch of s) {
    if (q) {
      if (ch === q) q = null;
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      q = ch;
      had = true;
      quoted = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (had) out.push({ text: cur, quoted });
      cur = "";
      had = false;
      quoted = false;
      continue;
    }
    cur += ch;
    had = true;
  }
  if (had) out.push({ text: cur, quoted });
  return out;
}

function segments(cmd: string): Seg[] {
  const segs: Seg[] = [];
  let cur = "";
  let q: string | null = null;
  const push = (next: string): void => {
    if (cur.trim()) segs.push({ raw: cur.trim(), toks: tokenize(cur), next });
    cur = "";
  };
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i] as string;
    if (q) {
      cur += ch;
      if (ch === q) q = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      q = ch;
      cur += ch;
    } else if (ch === "|") {
      if (cmd[i + 1] === "|") {
        i++;
        push("||");
      } else push("|");
    } else if (ch === "&") {
      if (cmd[i + 1] === "&") i++;
      push("&&");
    } else if (ch === ";" || ch === "\n") push(";");
    else cur += ch;
  }
  push(";");
  return segs;
}

const binOf = (t: string): string => (t.split(/[\\/]/).pop() ?? t).toLowerCase().replace(/\.(exe|cmd|bat)$/, "");
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "fish", "pwsh", "powershell", "cmd", "iex", "invoke-expression"]);
const DOWNLOADERS = new Set(["curl", "wget", "iwr", "irm", "invoke-webrequest", "invoke-restmethod"]);
/** Commands whose arguments are data, so risky-looking text in them is not a risk. */
const INERT = new Set(["echo", "printf", "grep", "rg", "egrep", "fgrep", "cat", "man", "sed", "awk", "write-host", "write-output"]);

const flagsOf = (args: Tok[]): string[] => {
  const out: string[] = [];
  for (const t of args) {
    if (t.text === "--") break;
    if (!t.quoted && t.text.startsWith("-") && t.text.length > 1) out.push(t.text);
  }
  return out;
};
const winFlags = (args: Tok[]): string[] => args.filter((t) => !t.quoted && /^\/[a-z]$/i.test(t.text)).map((t) => t.text.slice(1).toLowerCase());

const isRecursive = (f: string): boolean => /^-[rRf]*[rR][rRf]*$/.test(f) || f === "--recursive" || /^-rec(urse)?$/i.test(f);
const isForce = (f: string): boolean => /^-[rRf]*f[rRf]*$/.test(f) || f === "--force" || /^-fo(r(ce?)?)?$/i.test(f);

function classifySegment(seg: Seg, nextSeg: Seg | undefined): CommandRisk | undefined {
  let toks = seg.toks;
  // sudo / env-style prefixes.
  let sudo = false;
  while (toks[0] && binOf(toks[0].text) === "sudo") {
    sudo = true;
    toks = toks.slice(1).filter((t, i) => i > 0 || t.quoted || !t.text.startsWith("-"));
  }
  const head = toks[0];
  if (!head) return undefined;
  const bin = binOf(head.text);
  const args = toks.slice(1);
  const flags = flagsOf(args);
  const lower = args.filter((t) => !t.quoted).map((t) => t.text.toLowerCase());
  let risk: CommandRisk | undefined;

  if (sudo && bin === "rm") risk = worse(risk, "bypass");

  // Nested shell: classify the quoted payload.
  if (SHELLS.has(bin)) {
    const inner = args.find((t) => t.quoted && /\s/.test(t.text));
    if (inner) risk = worse(risk, classify(inner.text));
    if (/<\(\s*(curl|wget|iwr|irm)\b/i.test(seg.raw)) risk = worse(risk, "bypass");
    if ((bin === "iex" || bin === "invoke-expression") && /\b(iwr|irm|invoke-webrequest|invoke-restmethod|curl|downloadstring)\b/i.test(seg.raw)) risk = worse(risk, "bypass");
  }

  if (!INERT.has(bin)) {
    if (/\bdrop\s+(table|database|schema)\b/i.test(seg.raw) || /\btruncate\s+table\b/i.test(seg.raw)) risk = worse(risk, "destructive");
    if (flags.some((f) => /^--dangerously-/.test(f)) || flags.includes("--no-verify")) risk = worse(risk, "bypass");
    if (flags.some((f) => /^--force(-|$)/.test(f))) risk = worse(risk, "force");
  }

  if (bin === "rm" || bin === "ri" || bin === "remove-item" || bin === "rd" || bin === "rmdir" || bin === "del" || bin === "erase") {
    if (flags.some(isRecursive) && flags.some(isForce)) risk = worse(risk, "destructive");
    const w = winFlags(args);
    if ((bin === "del" || bin === "erase") && w.includes("s") && w.includes("q")) risk = worse(risk, "destructive");
    if ((bin === "rd" || bin === "rmdir") && w.includes("s")) risk = worse(risk, "destructive");
  } else if (bin === "git") {
    const sub = lower.find((a) => !a.startsWith("-"));
    if (sub === "reset" && lower.includes("--hard")) risk = worse(risk, "destructive");
    else if (sub === "clean") {
      const letters = flags.filter((f) => /^-[a-z]+$/i.test(f)).join("");
      if (/f/.test(letters) && /d/.test(letters)) risk = worse(risk, "destructive");
    } else if (sub === "checkout") {
      const i = args.findIndex((t) => t.text === "--");
      if (i >= 0 && args[i + 1]?.text === ".") risk = worse(risk, "destructive");
    } else if (sub === "push" && flags.some((f) => /^-[a-z]*f[a-z]*$/.test(f) && !f.startsWith("--"))) risk = worse(risk, "force");
  } else if (bin.startsWith("mkfs")) risk = worse(risk, "destructive");
  else if (bin === "format" && args.some((t) => /^[a-z]:\\?$/i.test(t.text))) risk = worse(risk, "destructive");
  else if (bin === "format-volume") risk = worse(risk, "destructive");
  else if (bin === "chmod") {
    const recursive = flags.some((f) => /^-[a-zA-Z]*R[a-zA-Z]*$/.test(f) || f === "--recursive");
    if (recursive && lower.some((a) => a === "777" || a === "a+rwx" || a === "ugo+rwx")) risk = worse(risk, "bypass");
  } else if (DOWNLOADERS.has(bin) && seg.next === "|" && nextSeg) {
    let sink = nextSeg.toks;
    while (sink[0] && binOf(sink[0].text) === "sudo") sink = sink.slice(1);
    if (sink[0] && SHELLS.has(binOf(sink[0].text))) risk = worse(risk, "bypass");
  }
  return risk;
}

/** Drop heredoc bodies and PowerShell here-strings: their text is data, not commands. */
export function stripHeredocs(cmd: string): string {
  const out = cmd.replace(/@(['"])\r?\n[\s\S]*?\r?\n\1@/g, '""');
  const kept: string[] = [];
  let end: { tag: string; dash: boolean } | null = null;
  for (const line of out.split("\n")) {
    if (end) {
      const t = end.dash ? line.trim() : line.replace(/\r$/, "");
      if (t === end.tag) end = null;
      continue;
    }
    kept.push(line);
    const m = /(?<!<)<<(-?)\s*(?:'([^'\n]+)'|"([^"\n]+)"|([A-Za-z_]\w*))(?!<)/.exec(line);
    if (m) end = { tag: (m[2] ?? m[3] ?? m[4]) as string, dash: m[1] === "-" };
  }
  return kept.join("\n");
}

/** Most severe risk across the command's segments, or undefined for an ordinary command. */
export function classify(cmd: string): CommandRisk | undefined {
  const segs = segments(stripHeredocs(cmd));
  let risk: CommandRisk | undefined;
  segs.forEach((s, i) => {
    risk = worse(risk, classifySegment(s, segs[i + 1]));
  });
  return risk;
}
