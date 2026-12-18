import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPdfDocument } from "../../src/shared/pdf-writer.ts";

test("buildPdfDocument escapes parentheses/backslashes and paginates long reports", () => {
  const lines = Array.from({ length: 80 }, (_, i) => ({
    text: `Line ${i + 1}: bmql("SELECT (a\\b) FROM Table_${i + 1} WHERE col = 'value'")`,
    font: "F3" as const,
    size: 10,
  }));
  const bytes = buildPdfDocument(lines, { title: "Test (Report)", author: "A\\B" });
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.includes("Page 1 of 2"));
  assert.ok(text.includes("Page 2 of 2"));
  assert.ok(text.includes("\\(a\\\\b\\)"));
  assert.ok(text.includes("%%EOF"));
});
