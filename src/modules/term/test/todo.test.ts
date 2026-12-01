import { describe, expect, it } from "vitest";
import { addTodo, clearDone, ensureBlockId, parseTodos, removeTodo, setDone, setText } from "../src/todo";

const NOTE = "# Todo\n\nintro text\n- [ ] one\n- [x] two ^abc\n  - [ ] child\n- plain bullet\n";

describe("todo", () => {
  it("parses tasks with state, indent and block id; skips other lines", () => {
    expect(parseTodos(NOTE)).toEqual([
      { line: 3, indent: 0, done: false, text: "one", blockId: undefined },
      { line: 4, indent: 0, done: true, text: "two", blockId: "abc" },
      { line: 5, indent: 2, done: false, text: "child", blockId: undefined },
    ]);
  });

  it("toggles, edits and removes only the target line", () => {
    expect(setDone(NOTE, 3, true)).toBe(NOTE.replace("- [ ] one", "- [x] one"));
    expect(setText(NOTE, 4, "renamed [[Link]]")).toBe(NOTE.replace("- [x] two ^abc", "- [x] renamed [[Link]] ^abc"));
    expect(removeTodo(NOTE, 3)).toBe(NOTE.replace("- [ ] one\n", ""));
  });

  it("leaves the note alone when the line is not a task", () => {
    expect(setDone(NOTE, 2, true)).toBe(NOTE);
    expect(removeTodo(NOTE, 99)).toBe(NOTE);
  });

  it("appends tasks, collapsing newlines and keeping CRLF", () => {
    expect(addTodo("", "a")).toBe("- [ ] a\n");
    expect(addTodo("x\n\n", "b\nc")).toBe("x\n- [ ] b c\n");
    expect(addTodo("x\r\n", "d")).toBe("x\r\n- [ ] d\r\n");
    expect(addTodo("x", "  ")).toBe("x");
  });

  it("clears done tasks and adds block ids once", () => {
    expect(clearDone(NOTE)).toBe(NOTE.replace("- [x] two ^abc\n", ""));
    const r = ensureBlockId(NOTE, 3, () => "new1");
    expect(r).toEqual({ md: NOTE.replace("- [ ] one", "- [ ] one ^new1"), id: "new1" });
    expect(ensureBlockId(NOTE, 4, () => "zzz").id).toBe("abc");
    expect(ensureBlockId(NOTE, 0, () => "zzz")).toEqual({ md: NOTE, id: null });
  });
});
