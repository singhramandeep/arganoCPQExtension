import { test } from "node:test";
import assert from "node:assert/strict";
import { previewOf, previewText, PREVIEW_LINES, TOOLTIP_LINES } from "../../src/shared/search-preview.ts";
import { matcherOf } from "../../src/shared/search-terms.ts";

const numbers = (code: string, term: string, limit?: number): (number | null)[] =>
  previewOf(code, matcherOf({ all: [term], any: [], none: [] }).ranges(code), limit).lines.map((line) => line?.number ?? null);
const script = (count: number, ...withTax: number[]): string => Array.from({ length: count }, (_, i) => (withTax.includes(i + 1) ? "x = tax;" : `y = ${i};`)).join("\r\n");

test("a short script is shown as it is, without the blank lines at its end", () => {
  assert.deepEqual(numbers("a = 1;\ntax = 2;\n\n", "tax"), [1, 2]);
  assert.equal(previewOf("a = 1;\ntax = 2;\n\n", []).isShort, false);
  assert.deepEqual(numbers("", "tax"), [1]);
});

test("a long script shows the lines around each keyword, with a mark where lines are left out", () => {
  const code = script(100, 1, 50, 52, 100);
  assert.deepEqual(numbers(code, "tax"), [1, 2, 3, null, 48, 49, 50, 51, 52, 53, 54, null, 98, 99, 100]);
  const line = previewOf(code, matcherOf({ all: ["tax"], any: [], none: [] }).ranges(code)).lines[6];
  assert.equal(code.slice(line?.start, line?.end), "x = tax;", "without the line end");
});

test("a keyword everywhere stops at the limit, and no keyword gives the start", () => {
  const everywhere = script(100, ...Array.from({ length: 100 }, (_, i) => i + 1));
  assert.deepEqual([numbers(everywhere, "tax").length, numbers(everywhere, "tax").at(-1)], [PREVIEW_LINES + 1, null]);
  assert.deepEqual(numbers(script(100), "tax", 3), [1, 2, 3, null]);
});

test("the text of the tooltip is short in both directions", () => {
  const code = `${"z".repeat(500)}\n${script(100, 50)}`;
  const lines = previewText(code, []).split("\n");
  assert.equal(lines.length, TOOLTIP_LINES + 1);
  assert.equal(lines[0].length, 123);
  const far = `${"z".repeat(200)} tax ${"z".repeat(200)}`;
  assert.match(previewText(far, matcherOf({ all: ["tax"], any: [], none: [] }).ranges(far)), /^\.\.\.z+ tax z+\.\.\.$/, "a keyword far along a line is shown");
});
