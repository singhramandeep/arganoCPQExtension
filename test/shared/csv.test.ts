// Text from CPQ must never run as a formula in a spreadsheet (acceptance O of the users and groups).
import { test } from "node:test";
import assert from "node:assert/strict";
import { asTextCell, toCsv } from "../../src/shared/csv.ts";
import { csvToXlsx, parseCsv } from "../../src/shared/xlsx-writer.ts";
import { extractZip } from "../../src/shared/zip.ts";

const FORMULAS = ["=1+1", "+1", "-1", "@SUM(A1)", "  =1+1", "\t=1+1", "\r\n@x", "\n-1", " \t +1", "\u00a0=1+1", "\u0001=1+1", "\uff1d1+1"];

test("a formula is written as text, also after spaces, tabs and line breaks", () => {
  for (const text of FORMULAS) assert.equal(asTextCell(text), `'${text}`, JSON.stringify(text));
});

test("other text stays as it is", () => {
  for (const text of ["", "Jones, John", "a=b", "a@x.example.com", "<b>", "'=1", "2026-12-01 10:00", "  x"]) assert.equal(asTextCell(text), text);
});

test("the CSV keeps quotes, commas and line breaks, and has no cell that is a formula", () => {
  assert.equal(toCsv([["Name", "Note"], ["=1+1", 'a "b", c\nd']]), '\uFEFF"Name","Note"\r\n"\'=1+1","a ""b"", c\nd"\r\n');
  assert.deepEqual(parseCsv(toCsv([FORMULAS])), [FORMULAS.map((text) => `'${text}`)]);
});

test("the workbook has only text cells, and no formula", () => {
  const sheet = extractZip(csvToXlsx(toCsv([["Name"], ["=1+1"], ["<b>"]]))).find(({ path }) => path.endsWith("sheet1.xml"))!;
  const xml = new TextDecoder().decode(sheet.data);
  assert.match(xml, /t="inlineStr"[^>]*><is><t>'=1\+1<\/t>/);
  assert.match(xml, /&lt;b&gt;/);
  assert.doesNotMatch(xml, /<f>|<b>|<t[^>]*>\s*[=+\-@]/);
});
