// Writes CSV for a spreadsheet, for the extension and the access console. `csvToXlsx` makes a workbook of the same text.

/** A spreadsheet runs a cell that starts with one of these as a formula, also after spaces, tabs and line breaks. The last four are the wide forms. */
const FORMULA = /^(?:[\t\r\n]|[\s\u0000-\u001f]*[=+\-@\uff1d\uff0b\uff0d\uff20])/;

/** Names come from other people, so none may run as a formula. The apostrophe makes the cell text, in CSV and in Excel. */
export const asTextCell = (text: string): string => (FORMULA.test(text) ? `'${text}` : text);

/**
 * Excel splits at its own list separator, often `;`, and then no longer sees the quotes around a value with commas. So a new cell
 * can start after each `;`, tab and line break inside a value. When a formula would start there, an apostrophe goes right after
 * the separator, as at the start of a value: `x;=1+1` becomes `x;'=1+1`. The separator stays, so a list of emails stays as it is.
 */
const FORMULA_AFTER_SPLIT = /[;\t\r\n](?=(?:"|(?![\t\r\n])[\s\u0000-\u001f])*[=+\-@\uff1d\uff0b\uff0d\uff20])/g;
const asTextParts = (text: string): string => asTextCell(text).replace(FORMULA_AFTER_SPLIT, "$&'");

type Rows = readonly (readonly (string | number)[])[];

/** With the mark that makes Excel read it as UTF-8. */
const csvOf = (rows: Rows, asText: (text: string) => string): string => {
  const cell = (value: string | number): string => `"${(typeof value === "number" ? String(value) : asText(value)).replaceAll('"', '""')}"`;
  return `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
};

/** For a file that a spreadsheet opens. */
export const toCsv = (rows: Rows): string => csvOf(rows, asTextParts);

/** Only for `csvToXlsx`: nothing splits the cells of a workbook, so a value needs no apostrophe inside it. */
export const toWorkbookCsv = (rows: Rows): string => csvOf(rows, asTextCell);
