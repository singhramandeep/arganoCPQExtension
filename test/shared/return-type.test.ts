import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { regenerateMetaText, syncMetaText } from "../../src/shared/meta-actions.ts";
import { createMetaTemplate, parseMeta, serializeMeta } from "../../src/shared/meta.ts";
import { parse } from "../../src/shared/parser.ts";
import { FUNCTION_RETURN_TYPES, inferReturnType, returnTypeFor } from "../../src/shared/return-type.ts";
import { catalog } from "../helpers/script.ts";

const infer = (code: string, parameters: { name: string; type: string }[] = []): string | null => inferReturnType(parse(code).program, parameters);

test("saving a script whose return changed from String to Float updates returnType, so Validate does not send the old type", () => {
  const meta = serializeMeta(createMetaTemplate("commerce", "demo_c", "Demo"));
  const synced = syncMetaText(meta, "total = 1.5;\nreturn total;\n");
  assert.equal(parseMeta(synced ?? meta).meta?.returnType, "Float");
  assert.equal(parseMeta(regenerateMetaText(meta, "return 1.5;", "commerce", "demo_c")).meta?.returnType, "Float");
});

test("Regenerate does not trust the String type it guesses for a new parameter", () => {
  const meta = serializeMeta({ ...createMetaTemplate("util", "a", "A"), returnType: "Float" });
  assert.equal(parseMeta(regenerateMetaText(meta, "return price;", "util", "a")).meta?.returnType, "Float");
});

test("inferReturnType reads the type of what the script returns", () => {
  const cases: [string, string | null][] = [
    ['return "";', "String"],
    ["return 1;", "Integer"],
    ["return -1.5;", "Float"],
    ["return 2 * 1.5;", "Float"],
    ["return a > 1;", "Boolean"],
    ["return not(a);", "Boolean"],
    ['return dict("string");', "String Dictionary"],
    ["return string[2];", "String[]"],
    ['return String[]{"a"};', "String[]"],
    ["if (a) { return 1; } return 1.5;", "Float"],
    ["total = 0.0; for x in list { total = total + 1.5; } return total;", "Float"],
    // Not certain: unknown values, disagreeing returns, hidden dimensions, no value.
    ["return price_t;", null],
    ['if (a) { return ""; } return 1.5;', null],
    ['x = ""; if (a) { x = 1; } return x;', null],
    ["x = string[]; return x;", null],
    ["x = x; return x;", null],
    ["for x in list { return x; }", null],
    ["return;", null],
    ["a = 1;", null],
  ];
  for (const [code, expected] of cases) assert.equal(infer(code), expected, code);
  assert.equal(infer("return price;", [{ name: "price", type: "Float" }]), "Float");
  assert.equal(infer('price = ""; return price;', [{ name: "price", type: "Float" }]), null);
});

test("a declared type stays when the code is unclear or a whole number fits it", () => {
  const next = (declared: string, code: string, parameters: { name: string; type: string }[] = []): string => returnTypeFor(declared, parse(code), parameters);
  assert.equal(next("Float", "return 0;"), "Float");
  assert.equal(next("Json", "return price_t;"), "Json");
  assert.equal(next("string dictionary", 'return dict("string");'), "string dictionary");
  assert.equal(next("Integer", "return 1.5;"), "Float");
  assert.equal(next("Float", 'if (a) { return "";'), "Float", "unfinished code");
  assert.equal(next("Float", "return price;", [{ name: "price", type: "String" }]), "Float", "String is the default type of a new parameter");
});

test("the inferred type never contradicts the real return type of a bundled example", () => {
  const { examples } = JSON.parse(readFileSync(new URL("../../resources/examples.json", import.meta.url), "utf8")) as { examples: { returnType: string; code: string }[] };
  const certain = examples.filter((e) => e.returnType !== "" && infer(e.code) !== null);
  assert.ok(certain.length > 400, `only ${certain.length} examples were certain`);
  for (const e of certain) assert.equal(returnTypeFor(e.returnType, parse(e.code), []), e.returnType, e.code.slice(0, 200));
});

test("the function return types match the catalog", () => {
  for (const [name, type] of FUNCTION_RETURN_TYPES) {
    const fn = catalog.lookup(name);
    assert.ok(fn, name);
    for (const form of fn.forms ?? [fn]) assert.equal(form.entry.returnType, type, name);
  }
});
