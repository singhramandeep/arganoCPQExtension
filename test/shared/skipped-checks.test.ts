// The list behind "BML: Show Skipped Checks": scripts of one Environment in, rows out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import type { DiagnosticOptions } from "../../src/shared/options.ts";
import { skippedChecks } from "../../src/shared/skipped-checks.ts";
import type { SkippedChecks } from "../../src/shared/skipped-checks.ts";
import type { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { buildIndex, catalog, commercePath, metaJson, ROOT, utilPath } from "../helpers/script.ts";
import type { TestScript } from "../helpers/script.ts";

const listOf = (index: WorkspaceIndex, options: DiagnosticOptions = DEFAULT_OPTIONS): SkippedChecks => skippedChecks({ folder: ROOT, index, catalog, options });
const list = (...scripts: TestScript[]): SkippedChecks => listOf(buildIndex(scripts));
const util = (name: string, code: string): TestScript => ({ path: utilPath(name), code, meta: metaJson(name) });
/** `<file>:<line> <rule> <mark>` for each ignored warning. */
const ignored = ({ ignoredWarnings }: SkippedChecks): string[] => ignoredWarnings.map((r) => `${r.path.split("/").pop()}:${r.line} ${r.rule} ${r.mark ?? "-"}`);

test("a row has the script, line number, rule and text of the line, and a comment with several rules gives one row per rule", () => {
  const { ignoredWarnings } = list(util("calc", 'x = "";\n\n  print x + mystery; //bml-ignore print-statement, undefined-variable print-statement\nreturn "";\n'));
  const row = { path: "developerTools/bmlLibrary/calc/calc.bml", line: 3, text: "print x + mystery; //bml-ignore print-statement, undefined-variable print-statement", isLeftOut: false, mark: null };
  assert.deepEqual(ignoredWarnings, [{ ...row, rule: "print-statement" }, { ...row, rule: "undefined-variable" }]);
});

test("the same text in a string or a block comment never counts", () => {
  const code = 'x = "//bml-ignore print-statement";\ny = "a //VERIFY_VARIABLE";\n/*\n//bml-ignore print-statement\n//VERIFY_VARIABLE\n*/\nreturn x + y;\n';
  assert.deepEqual(list(util("calc", code)), { ignoredWarnings: [], unverifiedVariables: [] });
});

test("an ignored warning is no longer needed when the rule reports nothing on that line, and those rows come first", () => {
  const code = 'print "a"; //bml-ignore print-statement\nx = 1; //bml-ignore print-statement\nreturn string(x);\n';
  assert.deepEqual(ignored(list(util("alpha", code), util("beta", code))), [
    "alpha.bml:2 print-statement not-needed",
    "beta.bml:2 print-statement not-needed",
    "alpha.bml:1 print-statement -",
    "beta.bml:1 print-statement -",
  ]);
});

const only = (standards: Partial<DiagnosticOptions["standards"]>): DiagnosticOptions => ({ ...DEFAULT_OPTIONS, standards: { ...DEFAULT_OPTIONS.standards, ...standards } });

test("a rule that only the Pre-Publish Check runs counts too", () => {
  // With this setting off the editor reports no print, but the Pre-Publish Check still does.
  const code = 'print "a"; //bml-ignore print-statement\nx = 1; //bml-ignore print-statement\nfor i in range(3) {\n  r = bmql("select a from b"); //bml-ignore bmql-in-loop\n}\nreturn string(x);\n';
  assert.deepEqual(ignored(listOf(buildIndex([util("calc", code)]), only({ printStatement: false }))), [
    "calc.bml:2 print-statement not-needed",
    "calc.bml:1 print-statement -",
    "calc.bml:4 bmql-in-loop -",
  ]);
});

test("an ignored warning is not marked when the rule is turned off or the file is left out", () => {
  const script = util("calc", 'x = 1; //bml-ignore print-statement, unused-variable\nreturn string(x);\n');
  assert.deepEqual(ignored(list(script)), ["calc.bml:1 print-statement not-needed", "calc.bml:1 unused-variable not-needed"]);

  const ruleOff = buildIndex([script]);
  ruleOff.upsertFile(`${ROOT}/.bmlrules.json`, '{ "rules": { "print-statement": "off" } }');
  assert.deepEqual(ignored(listOf(ruleOff)), ["calc.bml:1 unused-variable not-needed", "calc.bml:1 print-statement -"]);
  assert.deepEqual(ignored(listOf(buildIndex([script]), only({ unusedVariable: false }))), ["calc.bml:1 print-statement not-needed", "calc.bml:1 unused-variable -"]);

  const leftOut = buildIndex([script]);
  leftOut.upsertFile(`${ROOT}/.bmlrules.json`, '{ "leftOut": ["developerTools/"] }');
  assert.deepEqual(ignored(listOf(leftOut)), ["calc.bml:1 print-statement -", "calc.bml:1 unused-variable -"]);
  assert.ok(listOf(leftOut).ignoredWarnings.every((r) => r.isLeftOut));
});

test("an ignored warning is not marked when the rule had nothing to judge with", () => {
  const code = 'x = mystery_t; //bml-ignore undefined-attribute, unindexed-where-column, missing-transaction-prefix\nreturn x;\n';
  assert.deepEqual(ignored(list({ path: commercePath("calc"), code })), ["undefined-attribute", "unindexed-where-column", "missing-transaction-prefix"].map((rule) => `calc.bml:1 ${rule} -`));
  // The parser skips code around a syntax error, so other rules may miss what they would report.
  assert.deepEqual(ignored(list(util("calc", 'x = 1; //bml-ignore print-statement\ny = ;\nreturn string(x);\n'))), ["calc.bml:1 print-statement -"]);
});

test("an unknown rule name is marked as unknown", () => {
  assert.deepEqual(ignored(list(util("calc", 'print "a"; //bml-ignore no-such-rule, print-statement\nreturn "";\n'))), ["calc.bml:1 no-such-rule unknown-rule", "calc.bml:1 print-statement -"]);
});

test("an unverified variable shows its names once, also in a left-out file, which is marked", () => {
  const code = 'x = mystery + mystery + other; //VERIFY_VARIABLE\ny = x; //VERIFY_VARIABLE\nreturn string(y);\n';
  const index = buildIndex([util("calc", code), util("vendor", code)]);
  index.upsertFile(`${ROOT}/.bmlrules.json`, '{ "leftOut": ["developerTools/bmlLibrary/vendor/"] }');
  const rows = listOf(index).unverifiedVariables;
  assert.deepEqual(rows.map((r) => [r.path.split("/").pop(), r.line, r.names, r.isLeftOut]), [
    ["calc.bml", 1, ["mystery", "other"], false],
    ["calc.bml", 2, [], false],
    ["vendor.bml", 1, ["mystery", "other"], true],
    ["vendor.bml", 2, [], true],
  ]);
  assert.equal(rows[0].text, "x = mystery + mystery + other; //VERIFY_VARIABLE");
});

test("it covers the Util libraries, selected processes and loose scripts of this environment only", () => {
  const code = 'print "a"; //bml-ignore print-statement\nx = y; //VERIFY_VARIABLE\nreturn "";\n';
  const paths = [utilPath("calc"), commercePath("quote", "alpha"), commercePath("order", "beta"), `${ROOT}/scratch.bml`, `${ROOT}/notes/try.bml`, "/ws/acme/dev2/other.bml", "/ws/acme/other.bml", `${ROOT}/old/copy.bml`];
  const covered = (index: WorkspaceIndex): string[] => {
    const { ignoredWarnings, unverifiedVariables } = listOf(index);
    assert.deepEqual(unverifiedVariables.map((r) => r.path), ignoredWarnings.map((r) => r.path));
    return ignoredWarnings.map((r) => r.path);
  };
  const expected = [commercePath("quote", "alpha"), utilPath("calc"), `${ROOT}/notes/try.bml`, `${ROOT}/scratch.bml`].map((p) => p.slice(ROOT.length + 1));

  const index = buildIndex(paths.map((path) => ({ path, code })));
  index.setSelections(new Map([[ROOT.toLowerCase(), new Set(["alpha"])]]));
  assert.deepEqual(covered(index), [...expected.slice(0, 3), "old/copy.bml", expected[3]], "an environment without a marker file");
  index.setMarkerDirs([ROOT, `${ROOT}/old`]);
  assert.deepEqual(covered(index), expected, "with one, and another environment inside it");
});
