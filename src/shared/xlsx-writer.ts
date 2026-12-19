// Pure-TypeScript CSV parser and OOXML (.xlsx) writer with auto-widened columns (zero external dependencies).

import { createZip } from "./zip.ts";

const enc = new TextEncoder();

/** RFC 4180 CSV parser supporting quoted fields, escaped quotes (""), embedded commas/newlines, and CRLF/LF. */
export function parseCsv(text: string): string[][] {
  const input = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
}

function colLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/*?:[\]]/g, "_").trim().slice(0, 31);
  return cleaned || "Sheet1";
}

function computeColWidths(rows: readonly (readonly string[])[]): number[] {
  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const widths: number[] = [];
  for (let c = 0; c < maxCols; c++) {
    let maxLen = 8;
    for (const r of rows) {
      const cell = r[c] ?? "";
      for (const line of cell.split(/\r?\n/)) {
        if (line.length > maxLen) maxLen = line.length;
      }
    }
    widths.push(Math.min(Math.max(maxLen + 3, 10), 60));
  }
  return widths;
}

function buildSheetXml(rows: readonly (readonly string[])[]): string {
  const widths = computeColWidths(rows);
  const colsXml = widths.length === 0
    ? ""
    : `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`;

  const rowsXml = rows
    .map((r, rIdx) => {
      const rowNum = rIdx + 1;
      const styleAttr = rIdx === 0 ? ` s="1"` : "";
      const cells = r
        .map((val, cIdx) => {
          if (val === "" && rIdx > 0) return "";
          const preserve = /^\s|\s$/.test(val) ? ' xml:space="preserve"' : "";
          return `<c r="${colLetter(cIdx)}${rowNum}" t="inlineStr"${styleAttr}><is><t${preserve}>${escapeXml(val)}</t></is></c>`;
        })
        .join("");
      return `<row r="${rowNum}">${cells}</row>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${colsXml}<sheetData>${rowsXml}</sheetData></worksheet>`;
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

const WORKBOOK_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="1"><fill><patternFill patternType="none"/></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>
</styleSheet>`;

/** Converts CSV text into an .xlsx workbook with bold headers and auto-widened columns. */
export function csvToXlsx(csvText: string, sheetName = "Sheet1"): Uint8Array {
  const rows = parseCsv(csvText);
  const safeName = escapeXml(sanitizeSheetName(sheetName));
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="${safeName}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

  return createZip(
    [
      { path: "[Content_Types].xml", data: enc.encode(CONTENT_TYPES_XML) },
      { path: "_rels/.rels", data: enc.encode(ROOT_RELS_XML) },
      { path: "xl/workbook.xml", data: enc.encode(workbookXml) },
      { path: "xl/_rels/workbook.xml.rels", data: enc.encode(WORKBOOK_RELS_XML) },
      { path: "xl/styles.xml", data: enc.encode(STYLES_XML) },
      { path: "xl/worksheets/sheet1.xml", data: enc.encode(buildSheetXml(rows)) },
    ],
    { compress: true },
  );
}
