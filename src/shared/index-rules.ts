// The one place that decides whether a WHERE column lacks an Index, and the limits of a Data table.
// The tree, table page, report, hover and editor warning all use it, so they cannot disagree.

import type { ParsedDataTableColumn } from "./data-tables.ts";

/** From Oracle's 18B release note; not confirmed for newer releases. The data tables topic states it too (a test checks). */
export const MAX_INDEXES_PER_TABLE = 5;

/** A table with more records than this is a Large table. The data tables topic states it too (a test checks). */
export const LARGE_TABLE_RECORDS = 5000;

/** Whether a query that filters on `column` needs an Index it does not have. A Key does not count (user decision, 2026-12-25). */
export function lacksIndex(column: Pick<ParsedDataTableColumn, "index">): boolean {
  return !column.index;
}

/** An unknown number of records is not large. */
export function isLargeTable(rowCount: number | null | undefined): boolean {
  return rowCount !== null && rowCount !== undefined && rowCount > LARGE_TABLE_RECORDS;
}
