import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { CatalogEntry } from "../../scripts/catalog/parse.ts";

const catalog = JSON.parse(readFileSync(new URL("../../resources/catalog.json", import.meta.url), "utf8")) as {
  attribution: string;
  functions: CatalogEntry[];
};
const byName = new Map(catalog.functions.map((f) => [f.name, f]));

test("catalog carries attribution and a source URL for every entry", () => {
  assert.match(catalog.attribution, /Oracle/);
  for (const f of catalog.functions) assert.match(f.sourceUrl, /^https:\/\/(help-cxsales\.oraclecloud|docs\.oracle)\.com\//, f.name);
});

test("catalog contains the documented functions (about 190) and none with an empty name", () => {
  assert.ok(catalog.functions.length >= 185, `only ${catalog.functions.length} entries`);
  assert.ok(catalog.functions.every((f) => f.name.trim() !== ""));
});

test("index typos are corrected", () => {
  assert.ok(byName.has("asin"));
  assert.ok(byName.has("getsystemattrvalues"));
  assert.ok(!byName.has("asín"));
  assert.ok(!byName.has("getsystemattrvaIues"));
});

test("startswith, endswith and upper have correct descriptions", () => {
  assert.match(byName.get("startswith")?.description ?? "", /starts with/);
  assert.match(byName.get("endswith")?.description ?? "", /ends with/);
  assert.match(byName.get("upper")?.description ?? "", /uppercase/);
});

test("well-known functions have syntax and parameters", () => {
  assert.deepEqual(byName.get("len")?.syntaxes, ["Integer len(String str)"]);
  assert.equal(byName.get("adddays")?.parameters.length, 2);
  assert.ok((byName.get("jsonput")?.syntaxes.length ?? 0) > 0);
  assert.equal(byName.get("getconfigbom")?.name, "getconfigbom");
});

test("most functions have a syntax (only constants, conditionals and a few oddities lack one)", () => {
  const without = catalog.functions.filter((f) => f.syntaxes.length === 0 && !/Constants|Conditions/.test(f.category));
  assert.ok(without.length <= 10, `too many without syntax: ${without.map((f) => f.name).join(", ")}`);
});
