import { describe, it, test } from "node:test";
import assert from "node:assert/strict";
import type { ParsedDataTable } from "../../src/shared/data-tables.ts";
import { analyzeDataTableUsage } from "../../src/shared/data-table-usage.ts";
import { dataTablesExplorerChildren } from "../../src/shared/data-tables-explorer.ts";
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
  assert.ok(pdfText.includes("Oracle CPQ BML Workbench"));
  assert.ok(pdfText.includes("%%EOF"));
});

describe("indexes in the report", () => {
  const col = (name: string, index: boolean, key = false) => ({ name, type: "String", description: "", key, index, order: null });
  const table = (name: string, rowCount: number | undefined, columns: ReturnType<typeof col>[]): ParsedDataTable => ({ name, description: "", isLive: true, folder: null, columns, ...(rowCount === undefined ? {} : { rowCount }) });
  const all: ParsedDataTable[] = [
    table("Large", 6000, [col("a", false), col("b", false), col("c", true), col("d", true)]),
    table("Larger", 90000, [col("a", false), col("k", false, true)]),
    table("LargeButFine", 80000, [col("c", true)]),
    table("Small", 5000, [col("a", false)]),
    table("Uncounted", undefined, [col("a", false)]),
    table("Runtime", 10, [col("c", true)]),
    table("Bare", 10, [col("a", false)]),
  ];
  const query = (name: string, where: string) => `r = bmql("SELECT a FROM ${name} WHERE ${where}");`;
  const usageFile = analyzeDataTableUsage(
    [
      { relativePath: "x/one", source: [query("Large", "a = $x"), query("Large", "b = $x AND c = $y"), query("Large", "b = $z"), query("Larger", "k = $x"), query("LargeButFine", "c = $x"), query("Small", "a = $x"), query("Uncounted", "a = $x"), query("Runtime", "$where")].join("\n") },
    ],
    all,
    "2026-12-18T10:00:00Z",
  );
  const build = (tables: ParsedDataTable[]) => buildDataTablesReport({ environment: "Acme / DEV", authorName: "", generatedAt: "2026-12-18 14:30", tables, usageFile });
  const report = build(all);
  const markdown = renderDataTablesReportMarkdown(report);
  const pdf = new TextDecoder("latin1").decode(renderDataTablesReportPdf(report));
  const section = (title: string) => markdown.split(/^## /m).find((s) => s.startsWith(title)) ?? "";

  it("Fix first has only Large tables with a missing index, largest first, and not a table with an unknown count", () => {
    assert.deepEqual(report.fixFirst.map((t) => t.tableName), ["Larger", "Large"]);
    assert.match(section("Fix first"), /Larger[\s\S]*90,000[\s\S]*Large/);
    assert.match(section("Tables with missing indexes"), /### Uncounted[\s\S]*Records:\*\* not known/);
  });

  it("Fix first is the first section and says so when there is nothing to fix", () => {
    assert.ok(markdown.indexOf("## Fix first") < markdown.indexOf("## Summary"));
    assert.match(renderDataTablesReportMarkdown(build([all[2]])), /## Fix first\n\nNo large table has a missing index\./);
  });

  it("lists used, unused, not certain and missing indexes per table, missing ones by number of queries, and the free places of 5", () => {
    const rows = section("Indexes per table").split("\n");
    const rowOf = (name: string) => rows.find((r) => r.startsWith(`| ${name} |`));
    assert.equal(rowOf("Large"), "| Large | c (1 query) | d | none | b (2 queries), a (1 query) | 3 of 5 |");
    assert.equal(rowOf("Runtime"), "| Runtime | none | none | c | none | 4 of 5 |");
    assert.equal(rowOf("Bare"), undefined);
    assert.match(rows.join("\n"), /1 table has no indexes and no missing index\./);
  });

  it("has the same index states as the tree", () => {
    const folder = dataTablesExplorerChildren({ status: "ok", file: { fetchedAt: "", environment: "", tables: all } }, usageFile)[0];
    assert.ok(folder.kind === "folder");
    for (const node of folder.tables.filter((t) => t.indexes.length > 0)) {
      const inReport = report.indexTables.find((t) => t.tableName === node.name)?.indexes.map((i) => [i.column, i.state]);
      assert.deepEqual(inReport, node.indexes.map((i) => [i.name, i.state]), node.name);
    }
  });

  it("the PDF has the same sections and tables as the Markdown", () => {
    const titles = [...markdown.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    assert.deepEqual(titles, ["Fix first", "Summary", "Tables with missing indexes", "Indexes per table", "Unused data tables", "Tables with undeployed changes"]);
    const at = titles.map((t) => pdf.indexOf(`(${t})`));
    assert.ok(at.every((i) => i > 0), JSON.stringify(at));
    assert.deepEqual([...at].sort((a, b) => a - b), at);
    for (const text of ["3 of 5", "not known", "90,000"]) assert.ok(pdf.includes(text), text);
  });
});
