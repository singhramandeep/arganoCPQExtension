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
