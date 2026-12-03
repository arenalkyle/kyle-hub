import type { Terminal } from "@xterm/xterm";
import type { WheelControl } from "./alt-screen";

/** Quiet time after a burst of reports before checking whether the screen moved. */
const SETTLE_MS = 250;
/** Lines one wheel report scrolls in Claude (only sizes the thumb). */
const LINES_PER_REPORT = 3;
/** Most reports sent for one drag step, so a fast drag can't flood the app. */
const MAX_DRAG_REPORTS = 40;

/**
 * Scrollbar for a full-screen app's own history (Claude's chat), which xterm's scrollbar can't show: the alternate
 * screen has no scrollback. Shown while the app has the wheel; dragging the thumb or clicking the track sends wheel
 * reports, the same as the mouse wheel does.
 */
export class ChatScrollbar {
  private readonly bar = document.createElement("div");
  private readonly thumb = document.createElement("div");
  readonly model: ChatScrollModel;
  private wheel: WheelControl | undefined;
  /** Burst being checked: direction, reports sent, screen text before it. */
  private burst: { dir: 1 | -1; n: number; before: string } | undefined;
  private settle = 0;
  private shown = false;

  constructor(private readonly term: Terminal, host: HTMLElement) {
    this.model = new ChatScrollModel(() => Math.max(1, Math.floor(term.rows / LINES_PER_REPORT)));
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
  }

  /** Connects the wheel once `keepMouseLocal` has been set up. */
  attach(wheel: WheelControl): void {
    this.wheel = wheel;
    this.refresh();
  }

  /** Called for every burst of wheel reports, from the mouse wheel or this bar. */
  onReports(up: boolean, count: number): void {
    const dir: 1 | -1 = up ? 1 : -1;
    if (!this.burst || this.burst.dir !== dir) this.burst = { dir, n: 0, before: this.screenText() };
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
    this.bar.remove();
  }

  private checkBurst(): void {
    const b = this.burst;
    this.burst = undefined;
    if (b && this.screenText() === b.before) this.model.stuck(b.dir, b.n);
    this.paint();
  }

  private screenText(): string {
    const buf = this.term.buffer.active;
    const rows: string[] = [];
    for (let i = 0; i < this.term.rows; i++) rows.push(buf.getLine(buf.viewportY + i)?.translateToString(true) ?? "");
    return rows.join("\n");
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

  private send(delta: number): void {
    const n = Math.min(MAX_DRAG_REPORTS, Math.abs(Math.round(delta)));
    if (n > 0) this.wheel?.scroll(delta > 0, n);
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
      this.send((at < offset ? 1 : -1) * Math.max(1, Math.floor(this.term.rows / LINES_PER_REPORT)));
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

/**
 * Scroll position of a full-screen app's own history (Claude's chat), as seen from outside. The app never reports where
 * it is, so the position is counted from the wheel reports sent to it, in reports scrolled up from the bottom. The top
 * becomes known when a burst of up-reports leaves the screen unchanged; until then the scrollbar leaves room above.
 */
export class ChatScrollModel {
  /** Reports scrolled up from the bottom. */
  up = 0;
  /** Reports from the bottom to the top of the history, once found. */
  top: number | undefined;
  /** Farthest point reached so far. */
  private high = 0;

  /** `page`: reports one screen is worth (sizes the thumb and the room left above an unknown top). */
  constructor(private readonly page: () => number) {}

  /** `n` reports were sent: positive up, negative down. */
  moved(n: number): void {
    this.up = Math.max(0, this.up + n);
    if (this.top !== undefined && this.up > this.top) this.top = undefined;
    this.high = Math.max(this.high, this.up);
  }

  /** The last `n` reports in direction `dir` (1 up, -1 down) did not move the screen: an edge was reached. */
  stuck(dir: 1 | -1, n: number): void {
    if (dir < 0) {
      this.up = 0;
      return;
    }
    this.up = Math.max(0, this.up - n);
    this.top = this.up;
    this.high = this.up;
  }

  /** The app jumped to the bottom (a prompt was sent); new output also makes a found top stale. */
  reset(): void {
    this.up = 0;
    this.top = undefined;
  }

  private pageSize(): number {
    return Math.max(1, this.page());
  }

  /** Largest reachable `up`. */
  max(): number {
    return this.top ?? Math.max(this.high, this.up) + this.pageSize() * 2;
  }

  /** Thumb size and offset from the top, as fractions of the track. */
  thumb(): { size: number; offset: number } {
    const total = this.max() + this.pageSize();
    const size = Math.max(0.06, Math.min(1, this.pageSize() / total));
    const offset = total === 0 ? 0 : ((this.max() - this.up) / this.max() || 0) * (1 - size);
    return { size, offset: Math.min(1 - size, Math.max(0, offset)) };
  }

  /** Reports to send (positive up) to put the thumb's top at `offset` (fraction of the track). */
  deltaTo(offset: number): number {
    const { size } = this.thumb();
    const f = size >= 1 ? 1 : Math.min(1, Math.max(0, offset / (1 - size)));
    const target = Math.round(this.max() * (1 - f));
    return target - this.up;
  }
}
