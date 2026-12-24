import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatBml } from "../../src/shared/formatter.ts";
import { lex } from "../../src/shared/lexer.ts";
import { parse } from "../../src/shared/parser.ts";

const tab = "\t";

test("indents with one tab per level and puts braces on their own terms", () => {
  const input = "if (a == 1)\n{\nx = 1;\nif (b) {\ny = 2;\n}\n}\nelse\n{\nx = 3;\n}\nreturn x;\n";
  const expected = `if (a == 1) {\n${tab}x = 1;\n${tab}if (b) {\n${tab}${tab}y = 2;\n${tab}}\n}\nelse {\n${tab}x = 3;\n}\nreturn x;\n`;
  assert.equal(formatBml(input), expected);
});

test("normalizes spaces around operators and after commas", () => {
  assert.equal(formatBml("x=a+b*2-c/d%e;\ny  =  f( 1,2 ,3 );\nz=a<>b;\n"), "x = a + b * 2 - c / d % e;\ny = f(1, 2, 3);\nz = a <> b;\n");
});

test("unary minus and plus bind to their operand", () => {
  assert.equal(formatBml("x = -1;\ny = a - -b;\nz = f(-1, +2);\nreturn -x;\n"), "x = -1;\ny = a - -b;\nz = f(-1, +2);\nreturn -x;\n");
});

test("keywords get a space before parentheses, calls do not", () => {
  assert.equal(formatBml("if(a and(b or c)){\nx = len(s);\n}\n"), `if (a and (b or c)) {\n${tab}x = len(s);\n}\n`);
});

test("splits several statements on one line", () => {
  assert.equal(formatBml("a = 1; b = 2; c = 3;\n"), "a = 1;\nb = 2;\nc = 3;\n");
});

test("keeps trailing comments on their line and indents own-line comments", () => {
  const input = "if (a) {\n// own line\nx = 1; // trailing\n}\n";
  assert.equal(formatBml(input), `if (a) {\n${tab}// own line\n${tab}x = 1; // trailing\n}\n`);
});

test("comments and strings are never changed", () => {
  const input = 'x   =   "a  ,  b";\n/* block\n   comment */\n//   spaced   comment\n';
  assert.equal(formatBml(input), 'x = "a  ,  b";\n/* block\n   comment */\n//   spaced   comment\n');
});

test("removes trailing whitespace, ensures one final newline and caps blank lines at two", () => {
  assert.equal(formatBml("a = 1;   \n\n\n\n\nb = 2;\n\n\n"), "a = 1;\n\n\nb = 2;\n");
  assert.equal(formatBml("a = 1;"), "a = 1;\n");
});

test("keeps CRLF line endings", () => {
  assert.equal(formatBml("if (a) {\r\nx=1;\r\n}\r\n"), `if (a) {\r\n${tab}x = 1;\r\n}\r\n`);
});

test("array literals and allocations stay compact", () => {
  assert.equal(formatBml('a = String[]{"x","y"};\nb = string[5];\nc = string[n][m];\n'), 'a = String[]{"x", "y"};\nb = string[5];\nc = string[n][m];\n');
});

test("line breaks inside parentheses are kept and the continuation is indented", () => {
  const input = "x = f(a,\nb,\nc);\n";
  assert.equal(formatBml(input), `x = f(a,\n${tab}b,\n${tab}c);\n`);
});

test("blank lines directly inside a block are dropped at its edges", () => {
  assert.equal(formatBml("if (a) {\n\nx = 1;\n\n}\n"), `if (a) {\n${tab}x = 1;\n}\n`);
});

test("the generated header is untouched", () => {
  const header = "// NAME: My Script\n// VARNAME: myScript\n// PARAM: a (String)\n// RETURN: String\n";
  assert.equal(formatBml(`${header}x=1;\n`), `${header}x = 1;\n`);
});

test("files with syntax errors are returned unchanged", () => {
  const input = "x   =   ;\n";
  assert.equal(formatBml(input), input);
});

test("undocumented syntax is still formatted", () => {
  assert.equal(formatBml("if(a!=b&&c){\nx=1;\n}\n"), `if (a != b && c) {\n${tab}x = 1;\n}\n`);
});

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

function sources(): { name: string; code: string }[] {
  const examples = JSON.parse(readFileSync(new URL("../../resources/examples.json", import.meta.url), "utf8")) as { examples: { code: string }[] };
  const fixtureRoot = fileURLToPath(new URL("../fixtures/zip", import.meta.url));
  const fixtures = listFiles(fixtureRoot).filter((f) => f.endsWith(".bml")).map((f) => ({ name: f, code: readFileSync(f, "utf8") }));
  return [...examples.examples.map((e, i) => ({ name: `example ${i}`, code: e.code })), ...fixtures];
}

function fingerprint(code: string): string {
  const { tokens, comments } = lex(code);
  return JSON.stringify([tokens.map((t) => t.text), comments.map((c) => c.text.replace(/[ \t]+$/gm, ""))]);
}

test("formatting real scripts keeps every token and comment, parses cleanly and is idempotent", () => {
  const problems: string[] = [];
  for (const { name, code } of sources()) {
    const once = formatBml(code);
    if (fingerprint(once) !== fingerprint(code)) problems.push(`${name}: tokens or comments changed`);
    else if (parse(once).diagnostics.some((d) => d.severity === "error")) problems.push(`${name}: formatted output has syntax errors`);
    else if (formatBml(once) !== once) problems.push(`${name}: not idempotent`);
  }
  assert.deepEqual(problems.slice(0, 10), []);
});

test("the name list of makeurlparam and dollar constants keep their layout", () => {
  const source = "p = makeurlparam({'a': x, 'b': y});\ncounts = integer[]{$BM_UNCHANGED_NUM$, 21};\n";
  assert.equal(formatBml(source), source);
  assert.equal(formatBml("p=makeurlparam( {'a' :x,'b':y} );\n"), "p = makeurlparam({'a': x, 'b': y});\n");
});
