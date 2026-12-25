// One row of a Markdown table in the generated metadata files. A `|` inside a cell is written as `\|`.

export function escapeCell(text: string): string {
  return text.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
}

export function splitCells(row: string): string[] {
  const inner = row.trim().replace(/^\|/, "").replace(/\|$/, "");
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

export const isSeparatorRow = (row: string): boolean => /^\|[\s\-:|]+\|$/.test(row.trim());
