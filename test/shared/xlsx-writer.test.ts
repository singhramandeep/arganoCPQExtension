import { test } from "node:test";
import assert from "node:assert/strict";
import { csvToXlsx, parseCsv } from "../../src/shared/xlsx-writer.ts";
import { extractZip } from "../../src/shared/zip.ts";

test("parseCsv handles quoted fields, escaped quotes, and CRLF", () => {
  const rows = parseCsv('Name,Notes\r\n"Board, A","He said ""ok"""\r\nSimple,123\r\n');
  assert.deepEqual(rows, [
    ["Name", "Notes"],
    ["Board, A", 'He said "ok"'],
    ["Simple", "123"],
  ]);
});

test("csvToXlsx produces a valid OOXML zip with auto-widened columns", () => {
  const csv = "Code,Description\nA1,This is a much longer description column value\n";
  const bytes = csvToXlsx(csv, "BoardConfig");
  const entries = extractZip(bytes);
  const sheet = entries.find((e) => e.path === "xl/worksheets/sheet1.xml");
  assert.ok(sheet !== undefined);
  const xml = new TextDecoder().decode(sheet.data);
  assert.ok(xml.includes("<cols>"));
  assert.ok(xml.includes('customWidth="1"'));
  assert.ok(xml.includes("This is a much longer description column value"));
});

test("csvToXlsx compresses the workbook with DEFLATE so large tables are much smaller than raw CSV", () => {
  const rows = ["PartNumber,Region,Currency,ListPrice,Status,Notes"];
  for (let i = 0; i < 2000; i++) {
    rows.push(`PART-${String(i).padStart(6, "0")},North America,USD,${(100 + (i % 500)).toFixed(2)},Active,Standard pricing row`);
  }
  const csv = rows.join("\n");
  const csvBytes = Buffer.byteLength(csv, "utf8");
  const xlsx = csvToXlsx(csv, "Pricing");
  assert.ok(
    xlsx.byteLength < csvBytes * 0.4,
    `Expected compressed xlsx (${xlsx.byteLength} B) to be < 40% of CSV (${csvBytes} B)`,
  );
  // Must round-trip cleanly through extractZip (DEFLATE method 8)
  const sheet = extractZip(xlsx).find((e) => e.path === "xl/worksheets/sheet1.xml");
  assert.ok(sheet !== undefined);
  assert.ok(new TextDecoder().decode(sheet.data).includes("PART-001999"));
});
