import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { diagnose } from "../../src/shared/diagnostics-engine.ts";
import { DIAGNOSTIC_CODES } from "../../src/shared/diagnostics.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { mergeRuleSettings, parseRuleSettings } from "../../src/shared/suppressions.ts";
import { buildIndex, catalog, metaJson, ROOT, utilPath } from "../helpers/script.ts";

function run(code: string, extraFiles: { path: string; text: string }[] = []) {
  const path = utilPath("calc");
  const index = buildIndex([{ path, code, meta: metaJson("calc") }]);
  for (const f of extraFiles) index.upsertFile(f.path, f.text);
  return diagnose({ path, index, catalog, options: DEFAULT_OPTIONS });
}

const LOOP = 'r = "";\nfor x in split("a,b", ",") {\n\tr = r + x;%s\n}\nreturn r;\n';

test("a same-line //bml-ignore hides only the named rule on that line", () => {
  const plain = run(LOOP.replace("%s", ""));
  assert.ok(plain.some((d) => d.code === "string-concat-in-loop"));
  const ignored = run(LOOP.replace("%s", " //bml-ignore string-concat-in-loop"));
  assert.ok(!ignored.some((d) => d.code === "string-concat-in-loop"));
  const otherRule = run(LOOP.replace("%s", " //bml-ignore print-statement"));
  assert.ok(otherRule.some((d) => d.code === "string-concat-in-loop"));
});

test("//bml-ignore takes several comma-separated rules and does not reach other lines", () => {
  const code = 'print "a"; //bml-ignore print-statement, unused-variable\nprint "b";\nreturn "";\n';
  const prints = run(code).filter((d) => d.code === "print-statement");
  assert.equal(prints.length, 1);
});

test("an unknown rule name in //bml-ignore is reported on the comment", () => {
  const result = run('print "a"; //bml-ignore no-such-rule\nreturn "";\n');
  const unknown = result.find((d) => d.code === "unknown-ignore-rule");
  assert.ok(unknown !== undefined);
  assert.match(unknown.message, /no-such-rule/);
});

test(".bmlrules.json turns a rule off or changes its severity", () => {
  const code = 'print "a";\nreturn "";\n';
  const off = run(code, [{ path: `${ROOT}/.bmlrules.json`, text: '{ "rules": { "print-statement": "off" } }' }]);
  assert.ok(!off.some((d) => d.code === "print-statement"));
  const err = run(code, [{ path: `${ROOT}/.bmlrules.json`, text: '{ "rules": { "print-statement": "error" } }' }]);
  assert.equal(err.find((d) => d.code === "print-statement")?.severity, "error");
});

test("the environment .bmlrules.json overrides the workspace one", () => {
  const code = 'print "a";\nreturn "";\n';
  const result = run(code, [
    { path: "/ws/.bmlrules.json", text: '{ "rules": { "print-statement": "off" } }' },
    { path: `${ROOT}/.bmlrules.json`, text: '{ "rules": { "print-statement": "error" } }' },
  ]);
  assert.equal(result.find((d) => d.code === "print-statement")?.severity, "error");
});

test("rule settings parse leniently and merge with the later file winning", () => {
  assert.deepEqual(parseRuleSettings('{ "rules": { "a": "off", "b": "warning", "c": "loud", "d": 3 } }'), { a: "off", b: "warning" });
  assert.equal(parseRuleSettings("not json"), null);
  assert.deepEqual(mergeRuleSettings([{ a: "off", b: "hint" }, { a: "error" }]), { a: "error", b: "hint" });
});

test("//VERIFY_VARIABLE swaps the undefined-variable error for an information diagnostic on that line", () => {
  const code = "y = mystery; //VERIFY_VARIABLE\nreturn y;\n";
  const result = run(code);
  assert.ok(!result.some((d) => d.code === "undefined-variable"));
  const verify = result.find((d) => d.code === "verify-variable");
  assert.ok(verify !== undefined);
  assert.equal(verify.severity, "information");
  assert.equal(verify.tag, "unnecessary");
  assert.match(verify.message, /mystery/);
  const tagStart = code.indexOf("//VERIFY_VARIABLE");
  assert.deepEqual(verify.data, { start: String(tagStart), end: String(tagStart + "//VERIFY_VARIABLE".length) });
});

test("//VERIFY_VARIABLE only covers its own line", () => {
  const result = run("y = mystery; //VERIFY_VARIABLE\nz = other;\nreturn y + z;\n");
  assert.ok(result.some((d) => d.code === "undefined-variable" && d.message.includes("other")));
});

test("the .bmlrules.json schema offers exactly the DIAGNOSTIC_CODES", () => {
  const schema = JSON.parse(readFileSync(new URL("../../resources/schemas/bmlrules.schema.json", import.meta.url), "utf8"));
  assert.deepEqual([...schema.properties.rules.propertyNames.enum].sort(), [...DIAGNOSTIC_CODES].sort());
});

test("DIAGNOSTIC_CODES lists every code the rules, lexer and parser emit", () => {
  const dir = new URL("../../src/shared/", import.meta.url);
  const sources = [
    ...readdirSync(new URL("rules/", dir)).map((f) => readFileSync(new URL(`rules/${f}`, dir), "utf8")),
    readFileSync(new URL("lexer.ts", dir), "utf8"),
    readFileSync(new URL("parser.ts", dir), "utf8"),
  ].join("\n");
  const emitted = new Set([...sources.matchAll(/code: "([a-z-]+)"/g), ...sources.matchAll(/report\("([a-z-]+)"/g)].map((m) => m[1]));
  for (const code of emitted) assert.ok(DIAGNOSTIC_CODES.includes(code), `${code} missing from DIAGNOSTIC_CODES`);
});
