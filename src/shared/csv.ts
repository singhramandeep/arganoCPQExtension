// Writes CSV for a spreadsheet, for the extension and the access console. `csvToXlsx` makes a workbook of the same text.

/** A spreadsheet runs a cell that starts with one of these as a formula, also after spaces, tabs and line breaks. The last four are the wide forms. */
const FORMULA = /^(?:[\t\r\n]|[\s\u0000-\u001f]*[=+\-@\uff1d\uff0b\uff0d\uff20])/;

/** Names come from other people, so none may run as a formula. The apostrophe makes the cell text, in CSV and in Excel. */
export const asTextCell = (text: string): string => (FORMULA.test(text) ? `'${text}` : text);

const cell = (value: string | number): string => `"${(typeof value === "number" ? String(value) : asTextCell(value)).replaceAll('"', '""')}"`;

/** With the mark that makes Excel read it as UTF-8. */
export const toCsv = (rows: readonly (readonly (string | number)[])[]): string => `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
