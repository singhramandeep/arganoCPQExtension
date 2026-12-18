import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeRegExp } from "../../src/shared/regex.ts";

test("escapeRegExp makes every regex metacharacter match itself", () => {
  const special = ".*+?^${}()|[]\\";
  const pattern = new RegExp(escapeRegExp(special));
  assert.ok(pattern.test(special));
  assert.equal(escapeRegExp("a.b"), "a\\.b");
});

test("escapeRegExp leaves plain names unchanged", () => {
  assert.equal(escapeRegExp("holdCode_t"), "holdCode_t");
  assert.equal(new RegExp(`^${escapeRegExp("a+b")}$`).test("a+b"), true);
  assert.equal(new RegExp(`^${escapeRegExp("a+b")}$`).test("aab"), false);
});
