// Text from CPQ must never run as a formula in a spreadsheet (acceptance O of the users and groups).
import { test } from "node:test";
import assert from "node:assert/strict";
import { asTextCell, toCsv, toWorkbookCsv } from "../../src/shared/csv.ts";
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
  assert.deepEqual(parseCsv(toWorkbookCsv([FORMULAS])), [FORMULAS.map((text) => `'${text}`)]);
});

/** The cells of a file when the spreadsheet splits at another character than a comma: a quote counts only at the start of a cell. */
function cellsSplitAt(separator: string, csv: string): string[] {
  const cells: string[] = [];
  let [cell, isStart, isQuoted] = ["", true, false];
  for (let at = 1; at < csv.length; at++) {
    const char = csv[at];
    if (isQuoted && char === '"' && csv[at + 1] === '"') cell += csv[++at];
    else if (isQuoted && char === '"') isQuoted = false;
    else if (isQuoted) cell += char;
    else if (char === separator || char === "\r" || char === "\n") {
      cells.push(cell);
      [cell, isStart] = ["", true];
      continue;
    } else if (isStart && char === '"') isQuoted = true;
    else cell += char;
    isStart = false;
  }
  return [...cells, cell];
}

test("no part of a value runs as a formula when the spreadsheet splits at a semicolon or a tab", () => {
  const starts = ["=1+1", "+1", "-1", "@SUM(A1)", "\uff1d1+1", "  =1+1", "\u00a0=1", "\u0001=1", '"=1+1"', '""=1', ' " =1', ";=1", "\t=1", "\r\n=1"];
  const values = [";", "\t", "\n", "\r", "\r\n", "; ", ";;", "\n\n", ";\t"].flatMap((between) => starts.map((start) => `x${between}${start}`));
  const rows = [...values, ...FORMULAS, 'a;"', '"', "a;", ";", 'b";=1;"', ";=1;=2"].flatMap((value) => [["first", value, "=1", "last"], [value, value]]);
  const csv = toCsv(rows);
  for (const separator of [";", "\t", ","]) {
    for (const cell of cellsSplitAt(separator, csv)) assert.doesNotMatch(cell, /^[\s\u0000-\u001f]*[=+\-@\uff1d\uff0b\uff0d\uff20]/, `${JSON.stringify(separator)}: ${JSON.stringify(cell)}`);
  }
});

test("the apostrophe stands where the new cell would start, and only there", () => {
  const written = (text: string): string => parseCsv(toCsv([["x", text]]))[0][1];
  assert.equal(written("x;=1+1"), "x;'=1+1");
  assert.equal(written("x; =1;y\t-2"), "x;' =1;y\t'-2");
  assert.equal(written("x\r\n@y"), "x\r\n'@y");
  assert.equal(written("=1;=2"), "'=1;'=2");
  for (const text of ["a@example.com; b@example.com", "a@example.com;b@example.com", "a;b=c", "x, =1", "one\ntwo", "a\tb", "x;'=1", "a - b; c", ";"]) assert.equal(written(text), text);
});

test("the values of the workbook do not change, because Excel never splits its cells", () => {
  const values = ["x;=1+1", "x\t-1", "x\n@y"];
  assert.deepEqual(parseCsv(toWorkbookCsv([values])), [values]);
});

test("the workbook has only text cells, and no formula", () => {
  const sheet = extractZip(csvToXlsx(toWorkbookCsv([["Name"], ["=1+1"], ["<b>"]]))).find(({ path }) => path.endsWith("sheet1.xml"))!;
  const xml = new TextDecoder().decode(sheet.data);
  assert.match(xml, /t="inlineStr"[^>]*><is><t>'=1\+1<\/t>/);
  assert.match(xml, /&lt;b&gt;/);
  assert.doesNotMatch(xml, /<f>|<b>|<t[^>]*>\s*[=+\-@]/);
});
