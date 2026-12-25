import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { createCatalog } from "../../src/shared/catalog.ts";
import type { RawCatalog } from "../../src/shared/catalog.ts";
import { DEFAULT_OPTIONS, readDiagnosticOptions } from "../../src/shared/options.ts";
import type { DiagnosticOptions } from "../../src/shared/options.ts";
import { quickFixesFor } from "../../src/shared/quick-fixes.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

const raw = JSON.parse(readFileSync(new URL("../../resources/catalog.json", import.meta.url), "utf8")) as RawCatalog;
const observed = JSON.parse(readFileSync(new URL("../../resources/arity-observed.json", import.meta.url), "utf8"));
const catalog = createCatalog(raw, observed);

const root = "/ws/acme/dev";
const utilPath = (n: string) => `${root}/developerTools/bmlLibrary/${n}/${n}.bml`;
const utilMetaPath = (n: string) => `${root}/developerTools/bmlLibrary/${n}/${n}-meta.json`;
const commercePath = (n: string) => `${root}/commerceAndDocuments/processDefinition/proc/transaction/libraries/${n}/${n}.bml`;
const commerceMetaPath = (n: string) => `${root}/commerceAndDocuments/processDefinition/proc/transaction/libraries/${n}/${n}-meta.json`;

function metaJson(name: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ name, variableName: name, description: "", libraryFunctions: [], returnType: "String", parameters: [], ...extra });
}

interface Script {
  path: string;
  code: string;
  meta?: string;
}

function run(target: Script, others: Script[] = [], options: DiagnosticOptions = DEFAULT_OPTIONS) {
  const index = new WorkspaceIndex();
  for (const s of [target, ...others]) {
    index.upsertFile(s.path, s.code);
    if (s.meta !== undefined) index.upsertFile(s.path.replace(/\.bml$/, "-meta.json"), s.meta);
  }
  return diagnose({ path: target.path, index, catalog, options });
}

const codes = (diagnostics: { code: string }[]) => diagnostics.map((d) => d.code);

test("a clean util script has no diagnostics", () => {
  const meta = metaJson("calc", { parameters: [{ name: "x", type: "String" }] });
  assert.deepEqual(run({ path: utilPath("calc"), code: "y = len(x);\nreturn y;\n", meta }), []);
});

test("syntax errors from the parser are reported", () => {
  const result = run({ path: utilPath("calc"), code: "y = ;\nreturn y;\n", meta: metaJson("calc") });
  assert.ok(result.some((d) => d.code === "syntax" && d.severity === "error"));
});

test("undocumented syntax follows its settings", () => {
  const script = { path: utilPath("calc"), code: "if (a != b) {\n\treturn 1;\n}\nreturn 0;\n", meta: metaJson("calc", { parameters: [{ name: "a", type: "String" }, { name: "b", type: "String" }] }) };
  assert.equal(run(script)[0]?.severity, "warning");
  assert.equal(run(script, [], { ...DEFAULT_OPTIONS, undocumentedSyntaxSeverity: "information" })[0]?.severity, "information");
  assert.deepEqual(run(script, [], { ...DEFAULT_OPTIONS, undocumentedSyntax: false }), []);
});

test("util scripts report undefined variables as errors", () => {
  const result = run({ path: utilPath("calc"), code: "return missing;\n", meta: metaJson("calc") });
  const undefinedVar = result.find((d) => d.code === "undefined-variable");
  assert.equal(undefinedVar?.severity, "error");
  assert.equal(undefinedVar?.data?.name, "missing");
});

test("parameters, assignments, loop variables and underscore system variables are defined", () => {
  const code = "total = 0;\ntotal2 = 1;\nfor item in items {\n\ttotal = total2 + _system_quote;\n}\nreturn total;\n";
  const meta = metaJson("calc", { parameters: [{ name: "items", type: "String[]" }] });
  assert.deepEqual(run({ path: utilPath("calc"), code, meta }), []);
});

test("locals assigned only inside a loop do not cover uses after the loop", () => {
  const code = "for item in items {\n\ttotal = total2 + _system_quote;\n}\ntotal2 = 1;\nreturn total;\n";
  const meta = metaJson("calc", { parameters: [{ name: "items", type: "String[]" }] });
  const diags = run({ path: utilPath("calc"), code, meta }).filter((d) => d.code === "undefined-variable");
  assert.deepEqual(diags.map((d) => d.data?.name).sort(), ["total", "total2"]);
});

test("without a meta file the header parameters count and a metadata hint is given", () => {
  const code = "// NAME: Calc\n// VARNAME: calc\n// PARAM: x (String)\n// RETURN: String\nreturn x;\n";
  assert.deepEqual(codes(run({ path: utilPath("calc"), code })), ["missing-metadata"]);
});

test("without meta or header, undefined variables are errors because no parameters are known", () => {
  assert.deepEqual(codes(run({ path: utilPath("calc"), code: "return x;\n" })), ["missing-metadata", "undefined-variable"]);
});

test("undefined-variable findings say whether metadata exists and where the file sits", () => {
  const withMeta = run({ path: utilPath("calc"), code: "return x;\n", meta: metaJson("calc") }).find((d) => d.code === "undefined-variable");
  assert.deepEqual(withMeta?.data, { name: "x", metadata: "present", layout: "util" });
  const withoutMeta = run({ path: utilPath("calc"), code: "return x;\n" }).find((d) => d.code === "undefined-variable");
  assert.deepEqual(withoutMeta?.data, { name: "x", metadata: "missing", layout: "util" });
  const outside = run({ path: "/work/Acme/DEV/scratch.bml", code: "return x;\n" }).find((d) => d.code === "undefined-variable");
  assert.deepEqual(outside?.data, { name: "x", metadata: "missing", layout: "outside" });
});

test("without meta, undefined-variable checks follow their setting", () => {
  const off = { ...DEFAULT_OPTIONS, undefinedVariablesWithoutMetadata: false };
  assert.deepEqual(codes(run({ path: utilPath("calc"), code: "return x;\n" }, [], off)), ["missing-metadata"]);
});

test("the undefinedVariablesWithoutMetadata setting defaults to on and is read from configuration", () => {
  assert.equal(DEFAULT_OPTIONS.undefinedVariablesWithoutMetadata, true);
  assert.equal(readDiagnosticOptions({ undefinedVariablesWithoutMetadata: false }).undefinedVariablesWithoutMetadata, false);
  assert.equal(readDiagnosticOptions({}).undefinedVariablesWithoutMetadata, true);
});

test("unknown functions are flagged, known ones are matched case-insensitively", () => {
  const meta = metaJson("calc");
  assert.deepEqual(codes(run({ path: utilPath("calc"), code: "a = LEN(\"x\");\nb = nosuchfunction(1);\nreturn a;\n", meta })).sort(), ["unknown-function", "unused-variable"]);
});

test("argument counts are checked against the catalog", () => {
  const result = run({ path: utilPath("calc"), code: "a = len(\"x\", \"y\");\nreturn a;\n", meta: metaJson("calc") });
  assert.deepEqual(codes(result), ["wrong-arg-count"]);
  assert.match(result[0].message, /len/);
});

test("library calls must resolve inside the same environment", () => {
  const caller = { path: utilPath("caller"), code: "return util.nothere(1);\n", meta: metaJson("caller", { libraryFunctions: ["util.nothere"] }) };
  const otherEnv = { path: "/ws/acme/test1/developerTools/bmlLibrary/nothere/nothere.bml", code: "return 1;\n" };
  assert.deepEqual(codes(run(caller, [otherEnv])), ["unresolved-library"]);
});

test("a resolved library not declared in the meta gets a quick-fixable warning", () => {
  const helper = { path: utilPath("helper"), code: "return p;\n", meta: metaJson("helper", { parameters: [{ name: "p", type: "String" }] }) };
  const caller = { path: utilPath("caller"), code: "return util.helper(\"a\");\n", meta: metaJson("caller") };
  const result = run(caller, [helper]);
  assert.deepEqual(codes(result), ["undeclared-library"]);
  assert.equal(result[0].data?.library, "util.helper");
});

test("library call argument counts are compared with the target's declared parameters", () => {
  const helper = { path: utilPath("helper"), code: "return p;\n", meta: metaJson("helper", { parameters: [{ name: "p", type: "String" }] }) };
  const caller = { path: utilPath("caller"), code: "return util.helper(1, 2);\n", meta: metaJson("caller", { libraryFunctions: ["util.helper"] }) };
  assert.deepEqual(codes(run(caller, [helper])), ["library-arg-count"]);
});

test("a script with a declared return type but no return statement is flagged", () => {
  assert.deepEqual(codes(run({ path: utilPath("calc"), code: "a = 1;\n", meta: metaJson("calc") })).sort(), ["missing-return", "unused-variable"]);
});

test("standards: unreachable code, print, deprecated functions", () => {
  const code = "print \"debug\";\nreturn 1;\nx = 2;\n";
  const result = run({ path: utilPath("calc"), code, meta: metaJson("calc") });
  assert.deepEqual(codes(result).sort(), ["print-statement", "unreachable-code", "unused-variable"]);
  const off = { ...DEFAULT_OPTIONS, standards: { unusedVariable: false, unreachableCode: false, deprecatedFunction: false, printStatement: false, duplicateDeclaration: false } };
  assert.deepEqual(run({ path: utilPath("calc"), code, meta: metaJson("calc") }, [], off), []);
});

test("unused variables are tagged as unnecessary hints", () => {
  const result = run({ path: utilPath("calc"), code: "a = 1;\nreturn 2;\n", meta: metaJson("calc") });
  assert.equal(result[0]?.code, "unused-variable");
  assert.equal(result[0]?.tag, "unnecessary");
});

test("a variable read only inside a bmql query is not reported as unused (#39)", () => {
  const code = 'region = "EMEA";\nrows = bmql("SELECT Price FROM Prices WHERE Region = $region");\nreturn "";\n';
  const unused = run({ path: utilPath("calc"), code, meta: metaJson("calc") }).filter((d) => d.code === "unused-variable");
  assert.deepEqual(unused.map((d) => d.message), ["'rows' is assigned but never used"]);
});

test("commerce scripts flag unknown names by default when metadata exists, unless turned off", () => {
  const script = { path: commercePath("step"), code: "return customerName;\n", meta: metaJson("step", { mainDocAttributes: [], subDocAttributes: [], systemAttributes: [] }) };
  const result = run(script);
  assert.deepEqual(codes(result), ["undefined-attribute"]);
  assert.equal(result[0].data?.name, "customerName");
  const off = { ...DEFAULT_OPTIONS, commerceUndefinedAttributes: false };
  assert.deepEqual(run(script, [], off), []);
});

test("commerce attributes listed in the meta are accepted when the setting is on", () => {
  const meta = metaJson("step", { mainDocAttributes: ["customerName"], subDocAttributes: [], systemAttributes: [] });
  const on = { ...DEFAULT_OPTIONS, commerceUndefinedAttributes: true };
  assert.deepEqual(run({ path: commercePath("step"), code: "return customerName;\n", meta }, [], on), []);
});

test("commerce libraries resolve only within their own process", () => {
  const caller = { path: commercePath("caller"), code: "return commerce.step();\n", meta: metaJson("caller", { libraryFunctions: ["commerce.step"] }) };
  const other = { path: `${root}/commerceAndDocuments/processDefinition/other/transaction/libraries/step/step.bml`, code: "return 1;\n" };
  assert.deepEqual(codes(run(caller, [other])), ["unresolved-library"]);
});

test("files outside the library layout are checked as scripts without parameters", () => {
  const result = run({ path: "/tmp/scratch.bml", code: "a = nosuch(1);\nreturn b + a;\n" });
  assert.deepEqual(codes(result).sort(), ["not-library-script", "undefined-variable", "unknown-function"]);
  const undefinedVar = result.find((d) => d.code === "undefined-variable");
  assert.equal(undefinedVar?.severity, "warning");
  assert.equal(undefinedVar?.data?.name, "b");
});

test("a file whose name does not match its folder is outside the library layout", () => {
  const result = run({ path: "/ws/acme/dev/developerTools/bmlLibrary/foo/bar.bml", code: "return 1;\n" });
  assert.deepEqual(codes(result), ["not-library-script"]);
  assert.equal(result[0].severity, "information");
});

test("a commerce parameter with the name of an attribute can be assigned, because that changes only the local value", () => {
  const code = 'region_t = "EU";\nx = region_t;\nother_t = 1;\nfor line in transactionLine {\n  x = line.region_t;\n}\nreturn x;\n';
  const meta = metaJson("calc", { parameters: [{ name: "region_t", type: "String" }] });
  const found = run({ path: commercePath("calc"), code, meta }).filter((d) => d.code === "undefined-attribute");
  assert.deepEqual(found.map((d) => code.slice(0, d.end).split("\n").at(-1)), ["other_t", "  x = line.region_t"], "another name, and the attribute of a line, are still reported");
});

test("bare _document_number in a commerce script is reported as a line-only attribute error with no metadata quick fixes", () => {
  const path = commercePath("badDoc_c");
  const bad = run({
    path,
    code: "x = _document_number;\nreturn x;\n",
    meta: metaJson("badDoc_c", { subDocAttributes: ["_document_number"] }),
  });
  const diag = bad.find((d) => d.message.includes("_document_number") && d.message.toLowerCase().includes("line"));
  assert.ok(diag !== undefined, "expected diagnostic on bare _document_number");
  assert.equal(diag.severity, "error");
  assert.deepEqual(quickFixesFor(diag, path), []);

  const noMeta = run({ path: commercePath("noMetaDoc_c"), code: "x = _document_number;\nreturn x;\n" });
  const noMetaDiag = noMeta.find((d) => d.message.includes("_document_number") && d.message.toLowerCase().includes("line"));
  assert.ok(noMetaDiag !== undefined, "expected diagnostic even when -meta.json is missing");
  assert.equal(noMetaDiag.severity, "error");

  const good = run({
    path: commercePath("goodDoc_c"),
    code: "res = \"\";\nfor line in transactionLine {\n  res = line._document_number;\n}\nreturn res;\n",
    meta: metaJson("goodDoc_c", { subDocAttributes: ["_document_number"] }),
  });
  assert.ok(!good.some((d) => d.message.includes("_document_number")), "line._document_number must not trigger error");
});

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

test("the redacted real export produces no error-level diagnostics", () => {
  const fixtureRoot = fileURLToPath(new URL("../fixtures/zip", import.meta.url));
  const index = new WorkspaceIndex();
  for (const file of listFiles(fixtureRoot)) index.upsertFile(file, readFileSync(file, "utf8"));
  const errors = new Set<string>();
  for (const entry of index.entries()) {
    for (const d of diagnose({ path: entry.codePath, index, catalog, options: DEFAULT_OPTIONS })) {
      if (d.severity === "error") errors.add(`${entry.location.varName}: ${d.code} ${d.data?.name ?? d.message}`);
    }
  }
  // Genuine bugs in the customer's scripts that the extension is meant to catch: a loop variable
  // typo (id_089), a URL variable that is never assigned (id_534), a JSON variable never assigned (id_159),
  // and locals used before / outside the scope of their first assignment (id_234, id_340).
  assert.deepEqual([...errors].sort(), [
    "id_022: undefined-variable id_089",
    "id_183: undefined-variable id_159",
    "id_188: undefined-variable id_159",
    "id_378: undefined-variable id_234",
    "id_477: undefined-variable id_340",
    "id_528: undefined-variable id_534",
  ]);
});
