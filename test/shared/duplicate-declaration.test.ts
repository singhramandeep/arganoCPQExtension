import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { DIAGNOSTIC_CODES } from "../../src/shared/diagnostics.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import type { DiagnosticOptions } from "../../src/shared/options.ts";
import { buildIndex, catalog, metaJson, utilPath } from "../helpers/script.ts";

const CODE = "duplicate-declaration";
const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const OFF: DiagnosticOptions = { ...DEFAULT_OPTIONS, standards: { ...DEFAULT_OPTIONS.standards, duplicateDeclaration: false } };

function run(code: string, options: DiagnosticOptions = DEFAULT_OPTIONS) {
  const path = utilPath("calc");
  const index = buildIndex([{ path, code, meta: metaJson("calc") }]);
  return diagnose({ path, index, catalog, options });
}

function duplicates(code: string, options?: DiagnosticOptions) {
  return run(code, options).filter((d) => d.code === CODE);
}

test("a variable created twice with dict() is flagged once, on the second declaration (the httpHeader case)", () => {
  const code = 'httpHeader = dict(dictType: "string");\nhttpHeader = dict(dictType: "string");\nreturn httpHeader;\n';
  const found = duplicates(code);
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, "warning");
  assert.equal(found[0].start, code.indexOf("httpHeader", code.indexOf("\n") + 1));
  assert.match(found[0].message, /line 1/);
});

for (const call of ["dict", "json", "jsonarray", "stringbuilder"]) {
  test(`${call}() created twice in a row is a duplicate declaration`, () => {
    assert.equal(duplicates(`x = ${call}();\nx = ${call}();\nreturn x;\n`).length, 1);
  });
}

test("plain values are assigned, not declared, so reassigning them is never flagged", () => {
  assert.equal(duplicates("x = 1;\nx = 2;\nreturn x;\n").length, 0);
  assert.equal(duplicates("count = 0;\ncount = count + 1;\nreturn count;\n").length, 0);
});

test("a declaration after a plain value, or a plain value after a declaration, is not flagged", () => {
  assert.equal(duplicates("x = 1;\nx = dict();\nreturn x;\n").length, 0);
  assert.equal(duplicates('x = dict();\nx = "text";\nx = dict();\nreturn x;\n').length, 0);
});

test("an object that is used before it is replaced is not flagged", () => {
  assert.equal(duplicates('h = stringbuilder();\nsbappend(h, "a");\nh = stringbuilder();\nreturn h;\n').length, 0);
});

test("the two branches of if/else each create the variable, and that is not flagged", () => {
  assert.equal(duplicates("c = true;\nif (c) {\n  h = dict();\n} else {\n  h = dict();\n}\nreturn h;\n").length, 0);
});

test("a declaration in a branch after an unused declaration is flagged", () => {
  assert.equal(duplicates("c = true;\nh = dict();\nif (c) {\n  h = dict();\n}\nreturn h;\n").length, 1);
});

test("an elif condition that reads the variable does not hide a duplicate in an earlier if branch", () => {
  assert.equal(duplicates("c = true;\nh = dict();\nif (c) {\n  h = dict();\n} elif (LEN(h) > 0) {\n  y = 1;\n}\nreturn h;\n").length, 1);
});

test("an elif condition that reads the variable before its own branch creates it again is not flagged", () => {
  assert.equal(duplicates("c = true;\nh = dict();\nif (c) {\n  y = 1;\n} elif (LEN(h) > 0) {\n  h = dict();\n}\nreturn h;\n").length, 0);
});

test("a loop body that creates the variable again before any read is flagged", () => {
  assert.equal(duplicates("items = jsonarray();\nh = dict();\nfor x in items {\n  h = dict();\n}\nreturn h;\n").length, 1);
});

test("a loop body that reads the variable before creating it again is not flagged", () => {
  assert.equal(duplicates("items = jsonarray();\nh = dict();\nfor x in items {\n  y = LEN(h);\n  h = dict();\n}\nreturn h;\n").length, 0);
});

test("//bml-ignore duplicate-declaration on the line silences the warning", () => {
  assert.equal(duplicates("h = dict();\nh = dict(); //bml-ignore duplicate-declaration\nreturn h;\n").length, 0);
});

test("the standards setting turns the warning off, and it is on by default", () => {
  assert.equal(duplicates("h = dict();\nh = dict();\nreturn h;\n", OFF).length, 0);
  assert.equal(DEFAULT_OPTIONS.standards.duplicateDeclaration, true);
});

test("the warning is a registered code, so //bml-ignore and .bmlrules.json accept it", () => {
  assert.ok(DIAGNOSTIC_CODES.includes(CODE));
});

test("the knowledge base teaches the rule: anti-patterns, the review checklist, the AI rules and the BML Developer agent", () => {
  assert.match(read("resources/topics/33-anti-patterns.md"), /duplicate declaration/i);
  const checklist = read("resources/topics/32-coding-standards.md").split("## Review checklist")[1] ?? "";
  assert.match(checklist, /duplicate declaration/i);
  assert.match(read("resources/ai/bml.instructions.md"), /duplicate declaration/i);
  assert.match(read("resources/ai/bml-developer.agent.md"), /duplicate-declaration/);
});
