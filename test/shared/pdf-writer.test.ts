import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPdfDocument, buildStyledPdfDocument } from "../../src/shared/pdf-writer.ts";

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

test("buildStyledPdfDocument emits RGB colors, rectangles, repeating table headers, and running headers", () => {
  const rows = Array.from({ length: 45 }, (_, i) => [`Table_${i + 1}`, String(i * 10)]);
  const bytes = buildStyledPdfDocument(
    [
      { kind: "banner", title: "Data Tables Report", subtitle: "Acme / DEV", meta: ["Generated: 2026-12-19"], bg: [0.039, 0.133, 0.251], accent: [0, 0.467, 0.784] },
      { kind: "kpiRow", items: [{ label: "Total", value: "45", accent: [0, 0.467, 0.784], bg: [0.941, 0.961, 0.98] }] },
      {
        kind: "table",
        columns: [{ header: "Table Name", width: 0.7 }, { header: "Records", width: 0.3, align: "right" }],
        rows,
        headerBg: [0.039, 0.133, 0.251],
        stripeBg: [0.941, 0.961, 0.98],
        border: [0.81, 0.85, 0.9],
        textColor: [0.12, 0.16, 0.23],
      },
    ],
    { title: "Styled", headerText: "Data Tables Report - Acme / DEV", footerLeft: "Oracle CPQ BML Workbench" },
  );
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.includes("0.039 0.133 0.251 rg"), "includes Argano navy fill");
  assert.ok(text.includes("re f"), "includes filled rectangles");
  assert.ok(text.includes("Page 1 of 2") && text.includes("Page 2 of 2"), "paginates across 2 pages");
  const headerMatches = text.match(/\(Table Name\) Tj/g) ?? [];
  assert.ok(headerMatches.length >= 2, "repeats table header on page break");
  assert.ok(text.includes("Oracle CPQ BML Workbench"), "includes left footer");
  assert.ok(text.includes("%%EOF"));
});
