/**
 * Rough height of a Claude conversation as Claude draws it full screen, estimated from its transcript (JSONL). Only
 * what Claude shows counts: prompts, replies and one header line per tool call or thought (results stay collapsed).
 * The chat scrollbar calibrates the estimate against the real height once the top has been reached.
 */

/** One drawn block: lengths of its text lines (wrapped later at the terminal width) plus fixed extra lines. */
export interface Block {
  lines: number[];
  extra: number;
}

function textLines(text: string): number[] {
  return text.replace(/\r/g, "").replace(/\n+$/, "").split("\n").map((l) => l.length);
}

/** Blocks drawn for one transcript entry (already parsed); empty when Claude doesn't show it. */
export function entryBlocks(entry: unknown): Block[] {
  if (!entry || typeof entry !== "object") return [];
  const e = entry as { type?: unknown; isSidechain?: unknown; isMeta?: unknown; message?: { content?: unknown } };
  if (e.isSidechain || e.isMeta || (e.type !== "user" && e.type !== "assistant")) return [];
  const content = e.message?.content;
  // A blank line separates blocks.
  if (typeof content === "string") return content.trim() ? [{ lines: textLines(content), extra: 1 }] : [];
  if (!Array.isArray(content)) return [];
  const out: Block[] = [];
  for (const b of content as { type?: unknown; text?: unknown }[]) {
    if (b?.type === "text" && typeof b.text === "string" && b.text.trim()) out.push({ lines: textLines(b.text), extra: 1 });
    // Header plus the one-line result summary.
    else if (b?.type === "tool_use") out.push({ lines: [], extra: 3 });
    else if (b?.type === "thinking") out.push({ lines: [], extra: 2 });
  }
  return out;
}

/** Rows the blocks take at `cols` columns (2 columns go to Claude's margin and bullet). */
export function blockRows(blocks: readonly Block[], cols: number): number {
  const width = Math.max(10, cols - 2);
  let rows = 0;
  for (const b of blocks) {
    rows += b.extra;
    for (const len of b.lines) rows += Math.max(1, Math.ceil(len / width));
  }
  return rows;
}

/** Parses appended transcript text, keeping a partial last line for the next chunk. */
export class TranscriptBlocks {
  readonly blocks: Block[] = [];
  private partial = "";

  push(chunk: string): void {
    const text = this.partial + chunk;
    const parts = text.split("\n");
    this.partial = parts.pop() ?? "";
    for (const line of parts) {
      if (!line.trim()) continue;
      try {
        this.blocks.push(...entryBlocks(JSON.parse(line)));
      } catch {
        // Ignore a torn or foreign line.
      }
    }
  }
}
