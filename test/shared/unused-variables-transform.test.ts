import { test } from "node:test";
import assert from "node:assert/strict";
import { commentUnusedVariables } from "../../src/shared/code-transforms.ts";

test("comments out unused local variable assignments", () => {
  const source = "unused = 1;\nused = 2;\nreturn used;\n";
  const result = commentUnusedVariables(source);
  assert.equal(result.count, 1);
  assert.equal(result.skippedCalls, 0);
  assert.equal(result.text, "// unused = 1;\nused = 2;\nreturn used;\n");
});

test("skips unused variable assignments whose right-hand side calls a function", () => {
  const source = 'res = util.doWork("a");\nplain = 42;\nreturn "";\n';
  const result = commentUnusedVariables(source);
  assert.equal(result.count, 1);
  assert.equal(result.skippedCalls, 1);
  assert.equal(result.text, 'res = util.doWork("a");\n// plain = 42;\nreturn "";\n');
});

test("skips underscore-prefixed names and already-used variables", () => {
  const source = "_temp = 1;\nx = 2;\ny = x + 3;\nreturn y;\n";
  const result = commentUnusedVariables(source);
  assert.equal(result.count, 0);
  assert.equal(result.skippedCalls, 0);
  assert.equal(result.text, source);
});

test("handles multiple unused assignments including indented ones", () => {
  const source = "if (true) {\n  a = 10;\n  b = 20;\n}\nreturn 0;\n";
  const result = commentUnusedVariables(source);
  assert.equal(result.count, 2);
  assert.equal(result.text, "if (true) {\n  // a = 10;\n  // b = 20;\n}\nreturn 0;\n");
});
