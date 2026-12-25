// The quick fix that gives the second object of a Duplicate declaration its own name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import type { Diagnostic } from "../../src/shared/diagnostics.ts";
import { renameSecondEdits } from "../../src/shared/duplicate-declaration-rename.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { buildIndex, catalog, metaJson, utilPath } from "../helpers/script.ts";

const path = utilPath("calc");
const inputOf = (code: string) => ({ path, index: buildIndex([{ path, code, meta: metaJson("calc") }]), catalog, options: DEFAULT_OPTIONS });
const duplicates = (code: string): Diagnostic[] => diagnose(inputOf(code)).filter((d) => d.code === "duplicate-declaration");

/** The script after the fix of its first warning, a refusal text, or null when the fix is not offered. */
function renamed(code: string, newName = "lines"): string | null {
  const data = duplicates(code)[0]?.data;
  assert.ok(data, `expected a warning in ${JSON.stringify(code)}`);
  if (data.renameStart === undefined) return null;
  const edits = renameSecondEdits(createScriptContext(inputOf(code))!, { name: data.name, start: Number(data.renameStart), judgedText: data.judgedText, newName });
  if (typeof edits === "string") return edits;
  return [...edits].sort((a, b) => b.start - a.start).reduce((text, e) => text.slice(0, e.start) + e.newText + text.slice(e.end), code);
}

test("the second declaration and every later use get the new name, and the warning is gone", () => {
  const after = renamed('h = dict("string");\r\nh = dict("string");\r\nput(h, "a", "b");\r\nif (true) {\r\n  put(h, "c", "d");\r\n}\r\nreturn get(h, "a");\r\n');
  assert.equal(after, 'h = dict("string");\r\nlines = dict("string");\r\nput(lines, "a", "b");\r\nif (true) {\r\n  put(lines, "c", "d");\r\n}\r\nreturn get(lines, "a");\r\n');
  assert.deepEqual(duplicates(after!), []);
});

test("in a block it is offered when the name is used only there", () => {
  assert.equal(renamed("if (true) {\n  h = json();\n  h = json();\n  print h;\n}\nreturn 1;\n"), "if (true) {\n  h = json();\n  lines = json();\n  print lines;\n}\nreturn 1;\n");
  assert.equal(renamed("for i in range(2) {\n  h = json();\n  h = json();\n  print h;\n}\nreturn 1;\n"), "for i in range(2) {\n  h = json();\n  lines = json();\n  print lines;\n}\nreturn 1;\n");
});

test("it is not offered when a use could mean either object", () => {
  for (const code of [
    "h = json();\nif (true) {\n  h = json();\n}\nreturn h;\n",
    "h = json();\nfor i in range(2) {\n  h = json();\n}\nreturn h;\n",
    // The read above belongs to the second object in the next round.
    "h = json();\nfor i in range(2) {\n  if (i == 1) {\n    print h;\n  }\n  h = json();\n  h = json();\n}\nreturn 1;\n",
    // Upper and lower case differ, so one of them may be a mistake.
    "h = json();\nh = json();\nprint H;\nreturn h;\n",
  ]) assert.equal(renamed(code), null, code);
});

test("it is not offered when a query may read the name from its text, or after a syntax error", () => {
  assert.equal(renamed('h = dict();\nh = dict();\nr = bmql("select a from b where c = $h");\nreturn h;\n'), null);
  assert.equal(renamed('q = "select a from b";\nh = dict();\nh = dict();\nr = bmql(q);\nreturn h;\n'), null);
  assert.equal(renamed("h = dict();\nh = dict();\nx = (;\nreturn h;\n"), null);
});

test("a name that cannot be used is refused with the reason", () => {
  const code = "other = 1;\nh = dict();\nh = dict();\nreturn h;\n";
  assert.match(renamed(code, "other")!, /already used in this script/);
  assert.match(renamed(code, "h")!, /another name/);
  assert.match(renamed(code, "2nd")!, /not a valid variable name/);
  assert.match(renamed(code, "for")!, /reserved word/);
});

test("a name that a query reads from its text, or that only the Meta file lists as an attribute, is refused", () => {
  assert.match(renamed('h = dict("string");\nh = dict("string");\nr = bmql("select a from b where c = $lines");\nreturn get(h, "a");\n')!, /already used in this script/);
  const code = "h = dict();\nh = dict();\nreturn h;\n";
  const index = buildIndex([{ path, code, meta: JSON.stringify({ ...JSON.parse(metaJson("calc")), attributes: ["total_t"] }) }]);
  const ctx = createScriptContext({ path, index, catalog, options: DEFAULT_OPTIONS })!;
  const data = diagnose({ path, index, catalog, options: DEFAULT_OPTIONS }).find((d) => d.code === "duplicate-declaration")!.data!;
  const edits = (newName: string) => renameSecondEdits(ctx, { name: "h", start: Number(data.renameStart), judgedText: data.judgedText, newName });
  assert.match(String(edits("total_t")), /name of an attribute/);
  assert.match(String(edits("_system_x")), /belong to CPQ/);
  assert.match(String(edits("util")), /reserved word/);
  assert.ok(Array.isArray(edits("total")));
});

test("nothing is renamed in a text that the rule did not judge", () => {
  const ctx = createScriptContext(inputOf("h = dict();\nh = dict();\nreturn h;\n"))!;
  assert.match(String(renameSecondEdits(ctx, { name: "h", start: 12, judgedText: "other", newName: "x" })), /has changed/);
});
