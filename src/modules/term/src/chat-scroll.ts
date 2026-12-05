import type { Terminal } from "@xterm/xterm";
import * as fs from "fs";
import { StringDecoder } from "string_decoder";
import type { WheelControl } from "./alt-screen";
import { blockRows, TranscriptBlocks } from "./transcript-lines";

/** Quiet time after a burst of reports before checking how far the screen moved. */
const SETTLE_MS = 250;
/** Most reports sent for one drag step, so a fast drag can't flood the app. */
const MAX_DRAG_REPORTS = 40;
/** Rows Claude keeps for its prompt box and footer; the rest scrolls. */
const CHROME_ROWS = 5;
/** Shortest transcript re-read interval. */
const READ_EVERY_MS = 1000;

/**
 * Scrollbar for a full-screen app's own history (Claude's chat), which xterm's scrollbar can't show: the alternate
 * screen has no scrollback. Shown while the app has the wheel; dragging the thumb or clicking the track sends wheel
 * reports, the same as the mouse wheel does. Its length comes from Claude's transcript; its position from how far the
 * screen actually moved.
 */
export class ChatScrollbar {
  private readonly bar = document.createElement("div");
  private readonly thumb = document.createElement("div");
  readonly model: ChatScrollModel;
  private wheel: WheelControl | undefined;
  /** Burst being checked: direction, reports sent, screen rows before it. */
  private burst: { dir: 1 | -1; n: number; before: string[] } | undefined;
  private settle = 0;
  private shown = false;
  private transcript: TranscriptFile | undefined;

  constructor(private readonly term: Terminal, host: HTMLElement) {
    this.model = new ChatScrollModel(() => Math.max(1, term.rows - CHROME_ROWS));
    this.bar.className = "kh-term-chatbar";
    this.thumb.className = "kh-term-chatbar-thumb";
    this.bar.appendChild(this.thumb);
    this.bar.setAttribute("aria-hidden", "true");
    host.appendChild(this.bar);
    this.bar.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    term.buffer.onBufferChange(() => {
      this.model.reset();
      this.refresh();
    });
    term.onWriteParsed(() => this.refresh());
    term.onResize(() => this.updateHint());
  }

  /** Connects the wheel once `keepMouseLocal` has been set up. */
  attach(wheel: WheelControl): void {
    this.wheel = wheel;
    this.refresh();
  }

  /** Claude's transcript (from its hook events); re-read on each call, at most once a second. */
  setTranscript(path: string): void {
    if (this.transcript?.path !== path) {
      this.transcript?.dispose();
      this.transcript = new TranscriptFile(path, () => this.updateHint());
    }
    this.transcript.poke();
  }

  /** Called for every burst of wheel reports, from the mouse wheel or this bar. */
  onReports(up: boolean, count: number): void {
    const dir: 1 | -1 = up ? 1 : -1;
    if (!this.burst || this.burst.dir !== dir) {
      if (this.burst) this.checkBurst();
      this.burst = { dir, n: 0, before: this.screenRows() };
    }
    this.burst.n += count;
    this.model.moved(dir * count);
    window.clearTimeout(this.settle);
    this.settle = window.setTimeout(() => this.checkBurst(), SETTLE_MS);
    this.paint();
  }

  /** Keyboard input: Enter sends the prompt, and Claude jumps back to the bottom. */
  onInput(data: string): void {
    if (data.includes("\r") && this.model.up > 0) {
      this.model.reset();
      this.paint();
    }
  }

  dispose(): void {
    window.clearTimeout(this.settle);
    this.transcript?.dispose();
    this.bar.remove();
  }

  private updateHint(): void {
    if (this.transcript) this.model.setHint(blockRows(this.transcript.blocks.blocks, this.term.cols));
    if (this.shown) this.paint();
  }

  private checkBurst(): void {
    window.clearTimeout(this.settle);
    const b = this.burst;
    this.burst = undefined;
    if (!b) return;
    const after = this.screenRows();
    if (after.join("\n") === b.before.join("\n")) this.model.stuck(b.dir, b.n);
    else {
      const shift = screenShift(b.before, after);
      if (shift !== undefined) this.model.measured(b.dir * b.n, shift);
    }
    this.paint();
  }

  private screenRows(): string[] {
    const buf = this.term.buffer.active;
    const rows: string[] = [];
    for (let i = 0; i < this.term.rows; i++) rows.push(buf.getLine(buf.viewportY + i)?.translateToString(true) ?? "");
    return rows;
  }

  private refresh(): void {
    const show = this.wheel?.active() ?? false;
    if (show !== this.shown) {
      this.shown = show;
      this.bar.toggleClass("is-shown", show);
      if (!show) this.model.reset();
    }
    if (show) this.paint();
  }

  private paint(): void {
    const { size, offset } = this.model.thumb();
    this.thumb.style.top = `${offset * 100}%`;
    this.thumb.style.height = `${size * 100}%`;
    this.bar.toggleClass("is-scrolled", this.model.up > 0);
  }

  private send(reports: number): void {
    const n = Math.min(MAX_DRAG_REPORTS, Math.abs(Math.round(reports)));
    if (n > 0) this.wheel?.scroll(reports > 0, n);
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = this.bar.getBoundingClientRect();
    if (rect.height === 0) return;
    const { size, offset } = this.model.thumb();
    const at = (e.clientY - rect.top) / rect.height;
    if (at < offset || at > offset + size) {
      // Track click: one page towards the click.
      this.send((at < offset ? 1 : -1) * this.model.pageReports());
      return;
    }
    const grab = at - offset;
    this.bar.addClass("is-dragging");
    this.bar.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent): void => this.send(this.model.deltaTo((ev.clientY - rect.top) / rect.height - grab));
    const up = (ev: PointerEvent): void => {
      this.bar.releasePointerCapture(ev.pointerId);
      this.bar.removeClass("is-dragging");
      this.bar.removeEventListener("pointermove", move);
      this.bar.removeEventListener("pointerup", up);
      this.bar.removeEventListener("pointercancel", up);
    };
    this.bar.addEventListener("pointermove", move);
    this.bar.addEventListener("pointerup", up);
    this.bar.addEventListener("pointercancel", up);
  }
}

/** Reads a growing transcript incrementally; a shrunk file (rewritten) is read again from the start. */
class TranscriptFile {
  blocks = new TranscriptBlocks();
  private offset = 0;
  private decoder = new StringDecoder("utf8");
  private busy = false;
  private again = false;
  private last = 0;
  private timer = 0;
  private dead = false;

  constructor(readonly path: string, private readonly onChange: () => void) {}

  poke(): void {
    if (this.busy) { this.again = true; return; }
    const wait = this.last + READ_EVERY_MS - Date.now();
    if (wait > 0) {
      if (!this.timer) this.timer = window.setTimeout(() => { this.timer = 0; this.poke(); }, wait);
      return;
    }
    void this.read();
  }

  dispose(): void {
    this.dead = true;
    window.clearTimeout(this.timer);
  }

  private async read(): Promise<void> {
    this.busy = true;
    this.last = Date.now();
    try {
      const { size } = await fs.promises.stat(this.path);
      if (size < this.offset) {
        this.blocks = new TranscriptBlocks();
        this.decoder = new StringDecoder("utf8");
        this.offset = 0;
      }
      if (size > this.offset) {
        const fh = await fs.promises.open(this.path, "r");
        try {
          const buf = Buffer.alloc(size - this.offset);
          const { bytesRead } = await fh.read(buf, 0, buf.length, this.offset);
          this.offset += bytesRead;
          this.blocks.push(this.decoder.write(buf.subarray(0, bytesRead)));
        } finally {
          await fh.close();
        }
        if (!this.dead) this.onChange();
      }
    } catch {
      // No transcript (yet, or on another machine): the bar falls back to its guess.
    } finally {
      this.busy = false;
      if (this.again && !this.dead) { this.again = false; this.poke(); }
    }
  }
}

/**
 * How far the screen's content moved between two snapshots, in rows (positive: down, i.e. scrolled up into history);
 * undefined when no shift explains the change. Only distinctive lines (non-blank, not repeated) are compared.
 */
export function screenShift(before: readonly string[], after: readonly string[]): number | undefined {
  const count = new Map<string, number>();
  for (const l of before) count.set(l, (count.get(l) ?? 0) + 1);
  const keep = (l: string): boolean => l.trim().length >= 4 && count.get(l) === 1;
  let best = 0;
  let bestK: number | undefined;
  for (let k = -(before.length - 1); k < before.length; k++) {
    if (k === 0) continue;
    let score = 0;
    for (let i = 0; i < before.length; i++) {
      const j = i + k;
      if (j >= 0 && j < after.length && keep(before[i]!) && after[j] === before[i]) score++;
    }
    if (score > best) { best = score; bestK = k; }
  }
  return best >= 3 ? bestK : undefined;
}

/**
 * Scroll position of a full-screen app's own history (Claude's chat), as seen from outside, in rows scrolled up from
 * the bottom. The app never reports where it is: each wheel report counts as `linesPerReport` rows (learned from how
 * far the screen really moved), the history's length comes from a hint (Claude's transcript), and the top is pinned
 * when up-reports stop moving the screen, which also calibrates the hint.
 */
export class ChatScrollModel {
  /** Rows scrolled up from the bottom. */
  up = 0;
  /** Largest `up`, once found by reaching it. */
  top: number | undefined;
  /** Rows one wheel report scrolls. */
  linesPerReport = 3;
  /** Estimated history rows (whole conversation), before calibration. */
  private hintRows: number | undefined;
  /** Real height / estimated height, learned when the top is reached. */
  private ratio = 1;
  /** Farthest point reached so far. */
  private high = 0;

  /** `page`: rows of history visible at once. */
  constructor(private readonly page: () => number) {}

  private pageSize(): number {
    return Math.max(1, this.page());
  }

  /** Estimated history height in rows; a change makes a found top stale. */
  setHint(rows: number): void {
    if (rows === this.hintRows) return;
    this.hintRows = rows;
    this.top = undefined;
  }

  /** `n` reports were sent: positive up, negative down. */
  moved(n: number): void {
    this.up = Math.max(0, this.up + n * this.linesPerReport);
    if (this.top !== undefined && this.up > this.top) this.top = undefined;
    this.high = Math.max(this.high, this.up);
  }

  /** After `n` reports (positive up) the screen moved `rows` (positive up): correct the guess and learn the rate. */
  measured(n: number, rows: number): void {
    if (n === 0 || Math.sign(rows) !== Math.sign(n)) return;
    const guessed = n * this.linesPerReport;
    const sample = rows / n;
    if (this.up + rows - guessed >= 0) this.up += rows - guessed;
    // A short move upward may mean the top was hit part-way; only learn from moves that look whole.
    if (sample >= 1 && sample <= 20 && Math.abs(rows) < this.pageSize()) this.linesPerReport = (this.linesPerReport + sample) / 2;
    this.high = Math.max(this.high, this.up);
  }

  /** The last `n` reports in direction `dir` (1 up, -1 down) did not move the screen: an edge was reached. */
  stuck(dir: 1 | -1, n: number): void {
    if (dir < 0) {
      this.up = 0;
      return;
    }
    this.up = Math.max(0, this.up - n * this.linesPerReport);
    this.top = this.up;
    this.high = this.up;
    const est = this.estimate(1);
    if (est !== undefined && est > 0 && this.top > 0) this.ratio = Math.min(5, Math.max(0.2, this.top / est));
  }

  /** The app jumped to the bottom (a prompt was sent); new output also makes a found top stale. */
  reset(): void {
    this.up = 0;
    this.top = undefined;
    this.high = 0;
  }

  /** Largest `up` the hint predicts with calibration `ratio`. */
  private estimate(ratio: number): number | undefined {
    return this.hintRows === undefined ? undefined : Math.max(0, this.hintRows - this.pageSize()) * ratio;
  }

  /** Largest reachable `up`. */
  max(): number {
    if (this.top !== undefined) return this.top;
    const est = this.estimate(this.ratio);
    if (est !== undefined) return Math.max(est, this.up);
    return Math.max(this.high, this.up) + this.pageSize() * 2;
  }

  /** Reports one page is worth. */
  pageReports(): number {
    return Math.max(1, Math.floor(this.pageSize() / this.linesPerReport));
  }

  /** Thumb size and offset from the top, as fractions of the track. */
  thumb(): { size: number; offset: number } {
    const max = this.max();
    const size = Math.max(0.04, Math.min(1, this.pageSize() / (max + this.pageSize())));
    const offset = max > 0 ? ((max - Math.min(this.up, max)) / max) * (1 - size) : 1 - size;
    return { size, offset: Math.min(1 - size, Math.max(0, offset)) };
  }

  /** Reports to send (positive up) to put the thumb's top at `offset` (fraction of the track). */
  deltaTo(offset: number): number {
    const { size } = this.thumb();
    const f = size >= 1 ? 1 : Math.min(1, Math.max(0, offset / (1 - size)));
    const target = this.max() * (1 - f);
    return Math.round((target - this.up) / this.linesPerReport);
  }
}
