import { test } from "node:test";
import assert from "node:assert/strict";
import { counted, queryCount } from "../../src/shared/counted.ts";

test("one is singular, every other number is plural with a thousands separator", () => {
  assert.deepEqual([0, 1, 2, 12480].map((n) => counted(n, "line")), ["0 lines", "1 line", "2 lines", "12,480 lines"]);
  assert.deepEqual([1, 2].map(queryCount), ["1 query", "2 queries"]);
});
