import assert from "node:assert/strict";
import { test } from "node:test";
import { countsOf, groupOfInsert, hasLines, LineTracker, type LineCounts, type LineGroup, type TextChange } from "../../src/shared/line-origin.ts";

/** A script in an editor: changes are found in the text, as VS Code would report them. */
class Editor {
  text: string;
  readonly tracker: LineTracker;
  constructor(text: string) {
    this.text = text;
    this.tracker = new LineTracker(text);
  }

  replace(old: string, next: string, group: LineGroup | "undo" | null = null): void {
    const from = this.text.indexOf(old);
    assert.notEqual(from, -1, `"${old}" is not in the script`);
    this.change(from, from + old.length, next, group);
  }

  append(text: string, group: LineGroup | "undo" | null = null): void {
    this.change(this.text.length, this.text.length, text, group);
  }

  /** One key after the other. */
  type(text: string): void {
    for (const key of text) this.append(key);
  }

  change(from: number, to: number, text: string, group: LineGroup | "undo" | null): void {
    const change: TextChange = { range: { start: this.at(from), end: this.at(to) }, text };
    this.text = this.text.slice(0, from) + text + this.text.slice(to);
    this.tracker.apply([change], group);
    assert.equal(this.tracker.lineCount, this.text.split("\n").length);
  }

  private at(offset: number): { line: number; character: number } {
    const before = this.text.slice(0, offset).split("\n");
    return { line: before.length - 1, character: before.at(-1)?.length ?? 0 };
  }
}

const some = (counts: LineCounts): Record<string, [number, number]> =>
  Object.fromEntries(Object.entries(counts).filter(([, c]) => c.added + c.deleted > 0).map(([group, c]) => [group, [c.added, c.deleted]]));

const SCRIPT = 'a = 1;\nb = 2;\nc = 3;\nreturn "";';

test("typing new lines, changing one and deleting one", () => {
  const added = new Editor(SCRIPT);
  added.type('\nx = "hello";\n    y = 2;');
  assert.deepEqual(some(added.tracker.take()), { typed: [2, 0] });
  const changed = new Editor(SCRIPT);
  changed.replace("b = 2", "b = 22");
  assert.deepEqual(some(changed.tracker.take()), { typed: [1, 1] });
  const deleted = new Editor(SCRIPT);
  deleted.replace("b = 2;\n", "");
  assert.deepEqual(some(deleted.tracker.take()), { typed: [0, 1] });
});

test("a line is counted once, however often it changes, and then again only after the count", () => {
  const editor = new Editor(SCRIPT);
  for (const next of ["b = 3", "b = 4", "b = 5"]) editor.replace(/b = \d/.exec(editor.text)?.[0] ?? "", next);
  assert.deepEqual(some(editor.tracker.take()), { typed: [1, 1] });
  assert.equal(hasLines(editor.tracker.take()), false);
  editor.replace("b = 5", "b = 6");
  assert.deepEqual(some(editor.tracker.take()), { typed: [1, 1] });
});

test("what is typed and deleted again counts for nothing, and so does an undo", () => {
  const editor = new Editor(SCRIPT);
  editor.append("\nx = 1;");
  editor.replace("\nx = 1;", "");
  editor.replace("b = 2;\n", "");
  editor.replace("c = 3;", "b = 2;\nc = 3;", "undo");
  assert.equal(hasLines(editor.tracker.take()), false);
});

test("undo and redo of a pasted text leave it with its group", () => {
  const editor = new Editor(SCRIPT);
  const pasted = '\nif (a == 1) {\n  b = 3;\n}';
  editor.append(pasted);
  editor.replace(pasted, "", "undo");
  editor.append(pasted, "undo");
  assert.deepEqual(some(editor.tracker.take()), { largeInsert: [3, 0] });
});

test("the group: what the extension says, and otherwise the size of the text", () => {
  assert.equal(groupOfInsert("x"), "typed");
  assert.equal(groupOfInsert("\n        "), "typed");
  assert.equal(groupOfInsert("\n    \n"), "typed");
  assert.equal(groupOfInsert("getattributevalue"), "typed");
  assert.equal(groupOfInsert("a = 1;\nb = 2;"), "largeInsert");
  assert.equal(groupOfInsert("x".repeat(41)), "largeInsert");
  assert.equal(groupOfInsert("if (a) {\n  b = 1;\n}", "if (a) { b = 1; }"), "typed", "formatting only changes spaces");
  const editor = new Editor(SCRIPT);
  editor.append("\nx = 1;\ny = 2;", "ai");
  editor.append("\nz = 3;");
  assert.deepEqual(some(editor.tracker.take()), { typed: [1, 0], ai: [2, 0] });
});

test("a change that replaces the whole script counts only the lines that differ, and typed lines stay typed", () => {
  const editor = new Editor(SCRIPT);
  editor.append("\nmine = 1;");
  editor.change(0, editor.text.length, editor.text.replace("b = 2;", "b = 20;\nb2 = 21;"), "ai");
  assert.deepEqual(some(editor.tracker.take()), { typed: [1, 0], ai: [2, 1] });
});

test("several changes in one event, as a multiple cursor makes", () => {
  const tracker = new LineTracker(SCRIPT);
  const at = (line: number): TextChange => ({ range: { start: { line, character: 0 }, end: { line, character: 0 } }, text: "//" });
  tracker.apply([at(0), at(1), at(2)], null);
  assert.deepEqual(some(tracker.take()), { typed: [3, 3] });
});

test("Windows line ends are no change", () => {
  const tracker = new LineTracker("a = 1;\r\nb = 2;\r\n");
  assert.equal(tracker.lineCount, 3);
  tracker.apply([{ range: { start: { line: 1, character: 6 }, end: { line: 1, character: 6 } }, text: "\r\nc = 3;" }], null);
  assert.deepEqual(some(tracker.take()), { typed: [1, 0] });
});

test("a script that was written on disk", () => {
  assert.deepEqual(some(countsOf("a\nb\n", "a\nc\nd\n", "downloaded")), { downloaded: [2, 1] });
});

test("typing in a script of 5,000 lines takes no time that a person could notice", () => {
  const tracker = new LineTracker(Array.from({ length: 5_000 }, (_, i) => `value${i} = ${i};`).join("\n"));
  const KEYS = 2_000;
  const startedAt = performance.now();
  for (let key = 0; key < KEYS; key += 1) {
    const isEnter = key % 40 === 39;
    tracker.apply([{ range: { start: { line: 2_500, character: 0 }, end: { line: 2_500, character: 0 } }, text: isEnter ? "\n" : "x" }], null);
  }
  const perKey = (performance.now() - startedAt) / KEYS;
  assert.ok(perKey < 1, `${perKey.toFixed(3)} ms for each key`);
});
