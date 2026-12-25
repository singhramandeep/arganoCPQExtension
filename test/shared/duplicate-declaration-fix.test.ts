import { test } from "node:test";
import assert from "node:assert/strict";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import type { Diagnostic } from "../../src/shared/diagnostics.ts";
import { duplicateDeclarationEdit } from "../../src/shared/duplicate-declaration-fix.ts";
import { buildIndex, catalog, metaJson, utilPath } from "../helpers/script.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";

function duplicates(code: string): Diagnostic[] {
  const path = utilPath("calc");
  const index = buildIndex([{ path, code, meta: metaJson("calc") }]);
  return diagnose({ path, index, catalog, options: DEFAULT_OPTIONS }).filter((d) => d.code === "duplicate-declaration");
}

/** The Script after the fix of its first warning; null when the warning has no fix. */
function fixed(code: string): string | null {
  const [warning] = duplicates(code);
  assert.ok(warning, `expected a warning in ${JSON.stringify(code)}`);
  const edit = duplicateDeclarationEdit(code, warning);
  return edit === null ? null : code.slice(0, edit.start) + edit.newText + code.slice(edit.end);
}

function refuses(code: string): void {
  assert.equal(fixed(code), null, code);
  assert.equal(duplicates(code)[0].data?.removeStart, undefined, "the rule itself makes the decision");
}

test("the fix deletes the line of the first declaration, and the warning is gone", () => {
  const code = 'a = 1;\nh = dict("string");\nb = 2;\nh = dict("string");\nput(h, "a", "b");\nreturn "";\n';
  const after = fixed(code);
  assert.equal(after, 'a = 1;\nb = 2;\nh = dict("string");\nput(h, "a", "b");\nreturn "";\n');
  assert.deepEqual(duplicates(after!), []);
});

test("the fix keeps CRLF line ends", () => {
  assert.equal(fixed("a = 1;\r\n\th = dict();\r\nh = dict();\r\nreturn h;\r\n"), "a = 1;\r\nh = dict();\r\nreturn h;\r\n");
  assert.equal(fixed("h = dict(); // note\r\nh = dict();\r\nreturn h;\r\n"), "// note\r\nh = dict();\r\nreturn h;\r\n");
});

test("a comment or other code on the line stays", () => {
  assert.equal(fixed("\th = dict(); // the header\nh = dict();\nreturn h;\n"), "\t// the header\nh = dict();\nreturn h;\n");
  assert.equal(fixed("/* the header */ h = dict();\nh = dict();\nreturn h;\n"), "/* the header */\nh = dict();\nreturn h;\n");
  assert.equal(fixed("a = 1; h = dict(); b = 2;\nh = dict();\nreturn h;\n"), "a = 1; b = 2;\nh = dict();\nreturn h;\n");
  assert.equal(fixed("h = dict(); h = dict();\nreturn h;\n"), "h = dict();\nreturn h;\n");
});

test("a declaration over several lines is deleted with all its lines", () => {
  assert.equal(fixed('h = dict(\n\t"string"\n);\nh = dict();\nreturn h;\n'), "h = dict();\nreturn h;\n");
});

test("a comment inside the first declaration would be lost, so there is no fix", () => {
  refuses("h = dict(/* the header */);\nh = dict();\nreturn h;\n");
});

test("with three declarations in a row, the fix works again after the first time", () => {
  const once = fixed("h = dict();\nh = json();\nh = dict();\nreturn h;\n");
  assert.equal(once, "h = json();\nh = dict();\nreturn h;\n");
  const twice = fixed(once!);
  assert.equal(twice, "h = dict();\nreturn h;\n");
  assert.deepEqual(duplicates(twice!), []);
});

test("both declarations in the same block get the fix", () => {
  assert.equal(fixed("for x in items {\n\th = dict();\n\th = dict();\n\ty = h;\n}\nreturn y;\n"), "for x in items {\n\th = dict();\n\ty = h;\n}\nreturn y;\n");
});

test("no fix when the two declarations are in different lists of statements", () => {
  refuses("h = dict();\nif (c) {\n  h = dict();\n}\nreturn h;\n");
  refuses("h = dict();\nfor x in items {\n  h = dict();\n}\nreturn h;\n");
  refuses("if (c) h = dict();\nh = dict();\nreturn h;\n");
});

test("no fix when something between them reads the variable on some path", () => {
  refuses("h = dict();\nif (c) {\n  y = h;\n}\nh = dict();\nreturn h;\n");
  refuses('h = stringbuilder();\nif (c) {\n  sbappend(h, "a");\n}\nh = stringbuilder();\nreturn h;\n');
});

test("no fix when a query between them names the variable, or a read differs only in upper and lower case", () => {
  refuses('h = json();\nr = bmql("SELECT A FROM T WHERE A = $h");\nh = json();\nreturn h;\n');
  refuses("h = json();\ny = H;\nh = json();\nreturn h;\n");
});

test("no fix when something between them can leave the loop or the Script", () => {
  for (const leave of ["break;", "continue;", 'return "";', 'throwerror("stop");']) {
    refuses(`for x in items {\n  h = dict();\n  if (c) {\n    ${leave}\n  }\n  h = dict();\n  y = h;\n}\nreturn "";\n`);
  }
});

test("no fix when an argument of the first declaration is not a literal value", () => {
  refuses("h = json(text);\nh = json();\nreturn h;\n");
  refuses("h = json(util.load());\nh = json();\nreturn h;\n");
  refuses('h = json("{" + "}");\nh = json();\nreturn h;\n');
  assert.equal(fixed("h = json(text);\nh = json();\nh = json();\nreturn h;\n"), null);
});

test("no fix when a query between them gets its text from somewhere else, because that text can name the variable", () => {
  refuses('q = "SELECT A FROM T WHERE A = $h";\nh = json();\nr = bmql(q);\nh = json();\nreturn h;\n');
  refuses('h = json();\nr = BMQL("SELECT A FROM T WHERE " + clause);\nh = json();\nreturn h;\n');
  refuses("h = json();\nh = json(string(bmql(util.query())));\nreturn h;\n");
  assert.equal(fixed('h = json();\nr = bmql("SELECT A FROM T WHERE A = $other");\nh = json();\nreturn h;\n'), 'r = bmql("SELECT A FROM T WHERE A = $other");\nh = json();\nreturn h;\n');
});

test("no fix while the Script has a syntax error, because the statements are not certain", () => {
  refuses("h = dict();\nh = dict();\ny = (1;\nreturn h;\n");
});

test("an old warning never edits a Script that changed after the check", () => {
  const code = "h = dict();\ny = 1;\nh = dict();\nreturn h;\n";
  const [warning] = duplicates(code);
  assert.equal(duplicateDeclarationEdit(code.replace("y = 1", "y = h"), warning), null);
});

test("the message suggests a free name for the second object, also when there is no fix", () => {
  assert.match(duplicates("h = dict();\nh = dict();\nreturn h;\n")[0].message, /line 1 .*'h2'/);
  assert.match(duplicates("h2 = 1;\nh = dict(kind);\nh = dict();\nreturn h2;\n")[0].message, /'h3'/);
});
