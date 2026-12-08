import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadObservedArity, observeArity } from "../../scripts/catalog/arity.ts";

test("observeArity records min/max/count per function, case-insensitively", () => {
  const observed = observeArity(["a = Get(d, k); b = get(d, k, t); c = len(s);", "d = get(e);"]);
  assert.deepEqual(observed.get, { min: 1, max: 3, count: 3 });
  assert.deepEqual(observed.len, { min: 1, max: 1, count: 1 });
});

test("observeArity can be limited to a set of names", () => {
  const observed = observeArity(["a = get(d, k); b = mine(1);"], new Set(["get"]));
  assert.deepEqual(Object.keys(observed), ["get"]);
});

test("resources/arity-observed.json is up to date with the examples corpus (run: node scripts/catalog/arity.ts)", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const stored = JSON.parse(readFileSync(new URL("../../resources/arity-observed.json", import.meta.url), "utf8"));
  assert.deepEqual(stored, loadObservedArity(root));
});
