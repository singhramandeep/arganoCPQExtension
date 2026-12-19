import { test } from "node:test";
import assert from "node:assert/strict";
import type { ParsedDataTable } from "../../src/shared/data-tables.ts";
import { analyzeDataTableUsage } from "../../src/shared/data-table-usage.ts";
import {
  buildDataTablesReport,
  renderDataTablesReportMarkdown,
  renderDataTablesReportPdf,
} from "../../src/shared/data-tables-report.ts";

const tables: ParsedDataTable[] = [
  {
    name: "SingleHit",
    description: "",
    isLive: false,
    hasUndeployedChanges: false,
    folder: null,
    rowCount: 100,
    columns: [{ name: "ColA", type: "String", description: "", key: false, index: false, order: 1 }],
  },
  {
    name: "MultiHit",
    description: "",
    isLive: true,
    hasUndeployedChanges: true,
    folder: null,
    rowCount: 5000,
    columns: [{ name: "ColB", type: "String", description: "", key: false, index: false, order: 1 }],
  },
  {
    name: "UnusedTable",
    description: "",
    isLive: false,
    hasUndeployedChanges: false,
    folder: null,
    rowCount: 42,
    columns: [{ name: "Id", type: "String", description: "", key: true, index: true, order: 1 }],
  },
];

test("buildDataTablesReport ranks multi-hit missing-index tables first and includes summary, author, and date", () => {
  const usage = analyzeDataTableUsage(
    [
      { relativePath: "developerTools/bmlLibrary/a/a.bml", source: `x = bmql("SELECT ColA FROM SingleHit WHERE ColA = '1'");` },
      { relativePath: "developerTools/bmlLibrary/b/b.bml", source: `x = bmql("SELECT ColB FROM MultiHit WHERE ColB = '1'");` },
      { relativePath: "developerTools/bmlLibrary/c/c.bml", source: `y = bmql("SELECT ColB FROM MultiHit WHERE ColB = '2'");` },
    ],
    tables,
    "2026-12-18T10:00:00Z",
  );

  const report = buildDataTablesReport({
    environment: "Acme / DEV",
    authorName: "Jane Doe",
    generatedAt: "2026-12-18 14:30",
    tables,
    usageFile: usage,
  });

  assert.deepEqual(report.summary, {
    totalTables: 3,
    usedTables: 2,
    unusedTables: 1,
    missingIndexTables: 2,
    undeployedTables: 1,
  });
  assert.equal(report.missingIndexTables[0].tableName, "MultiHit");
  assert.equal(report.missingIndexTables[0].multiHit, true);
  assert.equal(report.missingIndexTables[1].tableName, "SingleHit");
  assert.equal(report.unusedTables[0].tableName, "UnusedTable");
  assert.equal(report.undeployedTables[0].tableName, "MultiHit");

  const md = renderDataTablesReportMarkdown(report);
  assert.ok(md.includes("**Author:** Jane Doe"));
  assert.ok(md.includes("**Generated:** 2026-12-18 14:30"));
  assert.ok(md.includes("### MultiHit"));
  assert.ok(md.includes("5,000"));
  assert.ok(md.includes("../developerTools/bmlLibrary/b/b.bml"));

  const pdf = renderDataTablesReportPdf(report);
  const pdfText = new TextDecoder().decode(pdf);
  assert.ok(pdfText.startsWith("%PDF-1.4"));
  assert.ok(pdfText.includes("Author: Jane Doe"));
  assert.ok(pdfText.includes("MultiHit"));
  assert.ok(pdfText.includes("HIGH PRIORITY"));
  assert.ok(pdfText.includes("0.039 0.133 0.251 rg"));
  assert.ok(pdfText.includes("Argano Oracle CPQ BML"));
  assert.ok(pdfText.includes("%%EOF"));
});
