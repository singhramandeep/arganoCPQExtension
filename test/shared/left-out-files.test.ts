import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { isLeftOut } from "../../src/shared/left-out-files.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { parseRulesFile } from "../../src/shared/suppressions.ts";
import { buildIndex, catalog, commercePath, metaJson, ROOT, utilPath } from "../helpers/script.ts";

const leftOutBy = (path: string, ...leftOut: string[]): boolean => isLeftOut(path, [{ folder: "/ws/acme/dev", leftOut }]);

test("an entry names one file, relative to the folder of the rules file", () => {
  assert.equal(leftOutBy("/ws/acme/dev/vendor/tax/tax.bml", "vendor/tax/tax.bml"), true);
  assert.equal(leftOutBy("/ws/acme/dev/vendor/tax/other.bml", "vendor/tax/tax.bml"), false);
  assert.equal(leftOutBy("/ws/acme/test/vendor/tax/tax.bml", "vendor/tax/tax.bml"), false, "another environment");
  assert.equal(leftOutBy("/ws/acme/dev/copy/vendor/tax/tax.bml", "vendor/tax/tax.bml"), false, "the same path deeper down");
  assert.equal(leftOutBy("/ws/acme/dev/vendor/tax/tax.bml"), false, "an empty list");
});

test("an entry that ends in / covers everything below that folder, and only that", () => {
  assert.equal(leftOutBy("/ws/acme/dev/vendor/a.bml", "vendor/"), true);
  assert.equal(leftOutBy("/ws/acme/dev/vendor/deep/er/a.bml", "vendor/"), true);
  assert.equal(leftOutBy("/ws/acme/dev/vendor2/a.bml", "vendor/"), false);
  assert.equal(leftOutBy("/ws/acme/dev/vendor/a.bml", "vendor"), false, "without / it names a file");
});

test("letter case does not matter, and Windows paths work", () => {
  assert.equal(isLeftOut("C:\\WS\\Acme\\dev\\Vendor\\Tax.bml", [{ folder: "c:\\ws\\acme\\DEV", leftOut: ["vendor/tax.BML"] }]), true);
  assert.equal(leftOutBy("/ws/acme/dev/Vendor/A.bml", "vENDOR/"), true);
});

test("there are no wildcards", () => {
  assert.equal(leftOutBy("/ws/acme/dev/vendor/a.bml", "vendor/*", "*.bml", "**/", "vendor/?.bml", ".*"), false);
});

test("a rules file with only leftOut, only rules or both is valid", () => {
  assert.deepEqual(parseRulesFile('{ "leftOut": ["vendor/"] }'), { rules: {}, leftOut: ["vendor/"] });
  assert.deepEqual(parseRulesFile('{ "rules": { "print-statement": "off" } }'), { rules: { "print-statement": "off" }, leftOut: [] });
  assert.deepEqual(parseRulesFile('{ "rules": { "print-statement": "off" }, "leftOut": ["a.bml", 3] }'), { rules: { "print-statement": "off" }, leftOut: ["a.bml"] });
  for (const text of ["{}", "[]", '{ "leftOut": "vendor/" }', '{ "rules": [], "leftOut": [] }', '{ "rules": {}, "leftOut": {} }']) assert.equal(parseRulesFile(text), null, text);
});

test("the .bmlrules.json schema offers leftOut beside rules and checks its paths", () => {
  const schema = JSON.parse(readFileSync(new URL("../../resources/schemas/bmlrules.schema.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(schema.properties).sort(), ["leftOut", "rules"]);
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.anyOf, [{ required: ["rules"] }, { required: ["leftOut"] }]);
  const { type, items } = schema.properties.leftOut;
  assert.deepEqual([type, items.type], ["array", "string"]);
  const accepts = (entry: string): boolean => new RegExp(items.pattern).test(entry);
  for (const good of ["vendor/", "vendor/tax/tax.bml", "my vendor/a.bml", "..old/a.bml"]) assert.ok(accepts(good), good);
  for (const bad of ["", "/", "/vendor/", "./vendor/", "../vendor/", "a/../b.bml", "vendor\\tax.bml", "vendor/*", "a?.bml", "vendor//a.bml"]) assert.ok(!accepts(bad), bad);
});

const PRINT = 'print "a";\nreturn "";\n';

function codesOf(path: string, code: string, ruleFiles: Record<string, string>): string[] {
  const index = buildIndex([{ path, code, meta: metaJson("calc") }]);
  for (const [folder, text] of Object.entries(ruleFiles)) index.upsertFile(`${folder}/.bmlrules.json`, text);
  return diagnose({ path, index, catalog, options: DEFAULT_OPTIONS }).map((d) => d.code);
}

test("the leftOut lists of all rules files above a script are added together, and rules still work", () => {
  const nearer = '{ "rules": { "print-statement": "error" }, "leftOut": ["other/"] }';
  assert.ok(codesOf(utilPath("calc"), PRINT, { [ROOT]: nearer }).includes("print-statement"));
  assert.deepEqual(codesOf(utilPath("calc"), PRINT, { "/ws": '{ "leftOut": ["acme/dev/developerTools/"] }', [ROOT]: nearer }), []);
  assert.deepEqual(codesOf(utilPath("calc"), PRINT, { "/ws": '{ "leftOut": ["other/"] }', [ROOT]: '{ "leftOut": ["developerTools/bmlLibrary/calc/calc.bml"] }' }), []);
});

test("in a left-out file only the syntax rule reports", () => {
  const code = 'x = mystery;\nprint "a"; //bml-ignore no-such-rule\ny = mystery2; //VERIFY_VARIABLE\nz = ;\nreturn "";\n';
  const normal = codesOf(utilPath("calc"), code, {});
  for (const expected of ["syntax", "undefined-variable", "unknown-ignore-rule", "verify-variable"]) assert.ok(normal.includes(expected), expected);
  const leftOut = codesOf(utilPath("calc"), code, { [ROOT]: '{ "leftOut": ["developerTools/"] }' });
  assert.ok(leftOut.length > 0);
  assert.deepEqual([...new Set(leftOut)], ["syntax"]);
});

test("a left-out file is checked again when its entry or the rules file is gone", () => {
  const path = utilPath("calc");
  const index = buildIndex([{ path, code: PRINT, meta: metaJson("calc") }]);
  const codes = (): string[] => diagnose({ path, index, catalog, options: DEFAULT_OPTIONS }).map((d) => d.code);
  const rules = `${ROOT}/.bmlrules.json`;
  index.upsertFile(rules, '{ "leftOut": ["developerTools/"] }');
  assert.deepEqual(codes(), []);
  index.upsertFile(rules, '{ "leftOut": [] }');
  assert.ok(codes().includes("print-statement"));
  index.upsertFile(rules, '{ "leftOut": ["developerTools/"] }');
  index.removeFile(rules);
  assert.ok(codes().includes("print-statement"));
});

test("the message about a process that is not selected stays in a left-out file", () => {
  const path = commercePath("calc", "beta");
  const index = buildIndex([{ path, code: PRINT, meta: metaJson("calc") }]);
  index.setSelections(new Map([[ROOT, new Set(["alpha"])]]));
  index.upsertFile(`${ROOT}/.bmlrules.json`, '{ "leftOut": ["commerceAndDocuments/"] }');
  assert.deepEqual(diagnose({ path, index, catalog, options: DEFAULT_OPTIONS }).map((d) => d.code), ["process-not-selected"]);
});
