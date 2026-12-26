// The list behind "BML: Show Skipped Checks": scripts of one Environment in, rows out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { DIAGNOSTIC_CODES } from "../../src/shared/diagnostics.ts";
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
  assert.deepEqual(list(util("calc", code)), { ignoredWarnings: [], unverifiedVariables: [], turnedOff: [] });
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

test("rules files in and above the environment are listed, without what they say about other folders", () => {
  const index = buildIndex([util("calc", "return 1;\n")]);
  const above = ROOT.slice(0, ROOT.lastIndexOf("/"));
  const envName = ROOT.slice(above.length + 1);
  index.upsertFile(`${above}/.bmlrules.json`, JSON.stringify({ rules: { "unused-variable": "off", "print-statement": "error" }, leftOut: ["Other/", `${envName}/vendor/`] }));
  index.upsertFile(`${ROOT}/.bmlrules.json`, JSON.stringify({ leftOut: ["developerTools/bmlLibrary/calc/calc.bml"] }));
  index.upsertFile(`${ROOT}/developerTools/.bmlrules.json`, JSON.stringify({ rules: { "print-statement": "off" } }));
  index.upsertFile(`${above}/Other/.bmlrules.json`, JSON.stringify({ rules: { "print-statement": "off" } }));
  assert.deepEqual(listOf(index).turnedOff, [
    { path: "../.bmlrules.json", kind: "rule", what: "unused-variable" },
    { path: "../.bmlrules.json", kind: "leftOut", what: `${envName}/vendor/` },
    { path: ".bmlrules.json", kind: "leftOut", what: "developerTools/bmlLibrary/calc/calc.bml" },
    { path: "developerTools/.bmlrules.json", kind: "rule", what: "print-statement" },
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

interface MarkSetup {
  meta?: Record<string, unknown>;
  fetched?: boolean;
  others?: TestScript[];
  options?: DiagnosticOptions;
  path?: string;
}
const QUOTE = commercePath("quote");
/** One script, a commerce library unless it has another path, with saved tables and attributes. */
function savedIndex(code: string, { meta = {}, fetched = true, others = [], path = QUOTE }: MarkSetup): WorkspaceIndex {
  const index = buildIndex([{ path, code, meta: metaJson("quote", meta) }, ...others]);
  const column = (name: string, isIndexed: boolean) => ({ name, type: "String", description: "", key: false, index: isIndexed, order: null });
  const tables = [{ name: "Rates", description: "", isLive: true, folder: null, columns: [column("Region", true), column("Price", false)] }];
  index.upsertFile(`${ROOT}/metadata/dataTables.json`, JSON.stringify({ fetchedAt: "2026-12-10T00:00:00.000Z", environment: "Dev", tables }));
  const attribute = (variableName: string) => ({ variableName, label: "", description: "", userDefault: null, type: "Text", usageType: "General", dateModified: null });
  const attributes = { processVarName: "proc", transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [attribute("total_t"), attribute("_customer_id")], transactionLine: [attribute("price_l")] };
  if (fetched) index.upsertFile(`${ROOT}/metadata/proc/attributes.json`, JSON.stringify(attributes));
  return index;
}
/** The rule and mark of the ignored warnings of that script. */
const marksOf = (code: string, setup: MarkSetup = {}): string[] => ignored(listOf(savedIndex(code, setup), setup.options)).map((row) => row.split(" ").slice(1).join(" "));
const reportedRules = (code: string, setup: MarkSetup): string[] => diagnose({ path: setup.path ?? QUOTE, index: savedIndex(code, setup), catalog, options: setup.options ?? DEFAULT_OPTIONS }).map((d) => d.code);
/** One line with a comment for one rule: is it marked as no longer needed? */
const isMarked = (line: string, rule: string, setup: MarkSetup & { before?: string; after?: string } = {}): boolean => {
  const [row] = marksOf(`${setup.before ?? ""}${line} //bml-ignore ${rule}\n${setup.after ?? ""}return "";\n`, setup);
  assert.ok(row.startsWith(`${rule} `), row);
  return row.endsWith(" not-needed");
};

test("the argument count of a library is judged only when its parameters are known", () => {
  const helper = (meta?: string): TestScript => ({ path: utilPath("helper"), code: 'return "";\n', ...(meta === undefined ? {} : { meta }) });
  const call = "x = util.helper(1);";
  assert.equal(isMarked(call, "library-arg-count", { others: [helper()] }), false, "no Meta file");
  assert.equal(isMarked(call, "library-arg-count", { others: [helper("{ oops")] }), false, "a Meta file that cannot be read");
  assert.equal(isMarked(call, "library-arg-count", { others: [helper(metaJson("helper", { parameters: [{ name: "a", type: "Integer" }] }))] }), true);
  assert.equal(isMarked("x = 1;", "library-arg-count", { others: [helper()] }), true, "a line without a call");
  for (const rule of ["library-arg-count", "undeclared-library"]) assert.equal(isMarked(call, rule), false, `${rule}: the library is not there`);
  const loose = { path: `${ROOT}/loose.bml`, code: `${call} //bml-ignore unresolved-library\n` };
  assert.deepEqual(ignored(list(loose)), ["loose.bml:1 unresolved-library -"], "libraries are not looked up for a loose script");
});

test("a built-in function that is not in the catalog cannot be judged further", () => {
  for (const rule of ["wrong-arg-count", "deprecated-function"]) {
    assert.equal(isMarked("x = nosuchfunction(1);", rule), false);
    assert.equal(isMarked('x = upper("a");', rule), true);
  }
});

test("a query is judged only as far as its text and the saved table show", () => {
  const query = (sql: string): string => `r = bmql("${sql}");`;
  assert.equal(isMarked(query("SELECT Price FROM Rates WHERE Region = 'a'"), "unindexed-where-column"), true);
  assert.equal(isMarked(query("SELECT Price FROM Rates WHERE Margin = 'a'"), "unindexed-where-column"), false, "a column that is not saved");
  assert.equal(isMarked(query("SELECT Price FROM Rates WHERE Margin = 'a'"), "unknown-data-table"), true);
  for (const rule of ["unindexed-where-column", "unknown-data-table-column"]) {
    assert.equal(isMarked(query("SELECT Price FROM Costs WHERE Region = 'a'"), rule), false, "a table that is not saved");
    assert.equal(isMarked(query("SELECT Price FROM Rates WHERE $clause"), rule), false, "a clause made while it runs");
  }
  assert.equal(isMarked(query("SELECT $columns FROM Rates WHERE Region = 'a'"), "unknown-data-table-column"), false);
  for (const rule of ["unknown-data-table", "unknown-data-table-column", "unindexed-where-column", "bmql-duplicate-column", "bmql-unused-select-column"]) {
    assert.equal(isMarked('r = bmql("SELECT Price FROM Rates WHERE " + clause);', rule), false, "a text made while it runs");
    assert.equal(isMarked("x = 1;", rule), true, "a line without a query");
  }
});

test("the columns that a loop reads are judged only when the query and the reads are known", () => {
  const select = 'r = bmql("SELECT Price FROM Rates");';
  const loop = (key: string): string => `for rec in r {\n  p = get(rec, ${key});\n}\n`;
  assert.equal(isMarked(select, "bmql-unused-select-column", { after: loop('"Price"') }), true);
  assert.equal(isMarked(select, "bmql-unused-select-column", { after: loop("name") }), false, "a column name from a variable");
  assert.equal(isMarked(select, "bmql-unused-select-column"), false, "no loop to look in");
  const read = 'p = get(rec, "Price");';
  for (const rule of ["bmql-get-unselected-column", "bmql-duplicate-column"]) {
    assert.equal(isMarked(read, rule, { before: `${select}\nfor rec in r {\n`, after: "}\n" }), true);
    assert.equal(isMarked("p = get(rec, name);", rule, { before: `${select}\nfor rec in r {\n`, after: "}\n" }), false);
    assert.equal(isMarked(read, rule, { before: "r = bmql(sql);\nfor rec in r {\n", after: "}\n" }), false, "a query that is not known");
  }
});

test("a loop is judged only when the type of its list is certain", () => {
  assert.equal(isMarked("for item in items {", "json-array-loop", { after: "}\n" }), false);
  assert.equal(isMarked("for item in items {", "json-array-loop", { before: 'items = split("a,b", ",");\n', after: "}\n" }), true);
});

test("an attribute that the saved attributes do not have cannot be judged", () => {
  assert.equal(isMarked("x = _region_id;", "missing-transaction-prefix"), false);
  assert.equal(isMarked("x = _transaction_customer_id;", "missing-transaction-prefix"), true);
  assert.equal(isMarked("x = region_t;", "misplaced-attribute", { meta: { mainDocAttributes: ["region_t"] } }), false);
  assert.equal(isMarked("x = total_t;", "misplaced-attribute", { meta: { mainDocAttributes: ["total_t"] } }), true);
  assert.equal(isMarked('x = "1~region_t~a|";', "return-string-scope"), false);
  assert.equal(isMarked('x = "1~total_t~a|";', "return-string-scope"), true);
  assert.equal(isMarked("margin = 1;", "undefined-attribute", { fetched: false }), false);
  assert.equal(isMarked("margin = 1;", "undefined-attribute"), true);
});

test("a return string whose attribute name is made while the script runs cannot be judged", () => {
  const lines = ['x = "1~" + name + "~a|";', 'x = "1~total" + ending + "~a|";', 'x = string(number) + "~" + name + "~a|";', 'sbappend(x, "1~", name, "~a|");', 'sbappend(x, line._document_number, "~", name, "~a|");', 'sbappend(x, number, "~total_t~a|");', 'x = "1~total_t~a|1~" + name + "~b|";'];
  for (const rule of ["return-string-scope", "return-string-overwritten"]) {
    for (const line of lines) assert.equal(isMarked(line, rule), false, `${rule}: ${line}`);
    for (const line of ['x = "1~total_t~" + value + "|";', 'sbappend(x, "1~total_t~", value, "|");', 'parts = split(text, "~");', "x = 1;"]) assert.equal(isMarked(line, rule), true, `${rule}: ${line}`);
  }
  const known = 'x = "1~total_t~a|";';
  const later = 'y = "1~" + name + "~b|";\n';
  assert.equal(isMarked(known, "return-string-overwritten", { after: later }), false, "the later one can set the same attribute");
  assert.equal(isMarked(known, "return-string-scope", { after: later }), true, "the scope of this one is certain");
});

test("a comment for a Wrong attribute is needed as long as the attribute is marked", () => {
  const line = "x = total_t; //bml-ignore wrong-attribute\n";
  const index = savedIndex(line, {});
  assert.deepEqual(ignored(listOf(index)), ["quote.bml:1 wrong-attribute not-needed"]);
  index.upsertFile(`${ROOT}/metadata/proc/attribute-notes.json`, JSON.stringify({ header: { attributes: { total_t: { wrong: true } } } }));
  assert.deepEqual(ignored(listOf(index)), ["quote.bml:1 wrong-attribute -"]);
  assert.equal(isMarked('x = "1~" + name + "~a|";', "wrong-attribute"), false, "the name is made while the script runs");
});

test("a missing return is judged only when the Meta file has a return type", () => {
  assert.equal(isMarked("x = 1;", "missing-return", { meta: { returnType: "" } }), false);
  assert.equal(isMarked("x = 1;", "missing-return"), true);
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

/** Rules that can judge every script on this page, so their silence always means that the comment is not needed. */
const ALWAYS_JUDGED: Record<string, string> = {
  syntax: "comes from the parser, which reads every script",
  "invalid-metadata": "looks only at the Meta file itself",
  "missing-metadata": "looks only for the Meta file",
  "not-library-script": "looks only at the path",
  "process-not-selected": "scripts of such a process are never on the page",
  "unknown-function": "the catalog of built-in functions is part of the extension",
  "print-statement": "the page always runs it, whatever the setting is",
  "debug-text-collected": "looks only at the code",
  "string-concat-in-loop": "looks only at the code",
  "string-concat-append": "looks only at the code",
  "high-complexity": "looks only at the code",
  "deep-nesting": "looks only at the code",
  "large-script": "looks only at the code",
  "bmql-in-loop": "looks only at the code",
  "verify-variable": "a //bml-ignore cannot hide it, so a comment for it never does anything",
  "unknown-ignore-rule": "a //bml-ignore cannot hide it, so a comment for it never does anything",
};

const query = 'r = bmql("SELECT Price FROM Costs WHERE $clause");';
/** For every other rule, a line that it cannot judge, so its silence there says nothing. */
const CANNOT_JUDGE: Record<string, [line: string, setup?: Parameters<typeof isMarked>[2]]> = {
  "undocumented-syntax": ["x = 1;", { options: { ...DEFAULT_OPTIONS, undocumentedSyntax: false } }],
  "wrong-arg-count": ["x = nosuchfunction(1);"],
  "deprecated-function": ["x = nosuchfunction(1);"],
  "undefined-variable": ["x = 1;", { options: { ...DEFAULT_OPTIONS, commerceUndefinedAttributes: false } }],
  "undefined-attribute": ["x = 1;", { fetched: false }],
  "unused-variable": ["x = 1;", { options: only({ unusedVariable: false }) }],
  "duplicate-declaration": ["x = 1;", { options: only({ duplicateDeclaration: false }) }],
  "misplaced-attribute": ["x = 1;", { fetched: false }],
  "wrong-attribute": ["x = 1;", { fetched: false }],
  "missing-transaction-prefix": ["x = _region_id;"],
  "unresolved-library": ["x = util.helper(1);", { path: `${ROOT}/loose.bml` }],
  "undeclared-library": ["x = util.helper(1);"],
  "library-arg-count": ["x = util.helper(1);"],
  "script-type-return": ["x = 1;"],
  "attribute-type": ["x = 1;"],
  "missing-return": ["x = 1;", { meta: { returnType: "" } }],
  "unreachable-code": ["x = 1;", { options: only({ unreachableCode: false }) }],
  "json-array-loop": ["for item in items {", { after: "}\n" }],
  "unknown-data-table": ["r = bmql(sql);"],
  "unknown-data-table-column": [query],
  "unindexed-where-column": [query],
  "bmql-get-unselected-column": ["p = get(rec, name);", { before: "for rec in r {\n", after: "}\n" }],
  "bmql-duplicate-column": ["r = bmql(sql);"],
  "bmql-unused-select-column": ["r = bmql(sql);"],
  "return-string-scope": ['x = "1~" + name + "~a|";'],
  "return-string-overwritten": ['x = "1~" + name + "~a|";'],
};

test("every rule is either always judged, for a reason, or known to be silent where it cannot judge", () => {
  const add = "Handle it in rulesNotJudged or lines-not-judged.ts and add a line to CANNOT_JUDGE, or add it to ALWAYS_JUDGED with the reason.";
  for (const rule of DIAGNOSTIC_CODES) {
    assert.ok(rule in ALWAYS_JUDGED !== rule in CANNOT_JUDGE, `'${rule}' must be in exactly one of the two lists. ${add}`);
    if (rule in ALWAYS_JUDGED) continue;
    const [line, setup] = CANNOT_JUDGE[rule];
    assert.equal(isMarked(line, rule, setup), false, `'${rule}' is marked as no longer needed on a line that it cannot judge. ${add}`);
    const { before = "", after = "" } = setup ?? {};
    assert.ok(!reportedRules(`${before}${line}\n${after}return "";\n`, setup ?? {}).includes(rule), `the example for '${rule}' must be a line where it reports nothing`);
  }
  for (const rule of [...Object.keys(ALWAYS_JUDGED), ...Object.keys(CANNOT_JUDGE)]) assert.ok(DIAGNOSTIC_CODES.includes(rule), `'${rule}' is no longer a rule`);
});

test("a left-out script of a process that is not selected is not listed", () => {
  const index = buildIndex([util("calc", "return 1;\n")]);
  const entry = (process: string): string => `commerceAndDocuments/processDefinition/${process}/`;
  index.upsertFile(`${ROOT}/.bmlrules.json`, JSON.stringify({ leftOut: [entry("alpha"), entry("beta")] }));
  index.setSelections(new Map([[ROOT.toLowerCase(), new Set(["alpha"])]]));
  assert.deepEqual(listOf(index).turnedOff.map((t) => t.what), [entry("alpha")]);
});
