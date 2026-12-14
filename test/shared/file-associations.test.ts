import { test } from "node:test";
import assert from "node:assert/strict";
import { bmlAssociationConflicts } from "../../src/shared/file-associations.ts";

test("a .bml pattern mapped to another language is a conflict", () => {
  assert.deepEqual(bmlAssociationConflicts({ "*.bml": "javascript" }), ["*.bml"]);
  assert.deepEqual(bmlAssociationConflicts({ "**/*.bml": "plaintext" }), ["**/*.bml"]);
  assert.deepEqual(bmlAssociationConflicts({ "*.BML": "javascript" }), ["*.BML"]);
});

test("a .bml pattern mapped to bml, other patterns, and missing settings are fine", () => {
  assert.deepEqual(bmlAssociationConflicts({ "*.bml": "bml" }), []);
  assert.deepEqual(bmlAssociationConflicts({ "*.js": "javascript", "*.bmlx": "xml" }), []);
  assert.deepEqual(bmlAssociationConflicts(undefined), []);
  assert.deepEqual(bmlAssociationConflicts("not an object"), []);
});
