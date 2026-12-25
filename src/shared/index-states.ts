// Which Indexes of a Data table are used, unused, not certain or missing. The Explorer, table page and report show the same answer.

import { hasRuntimeWhere } from "./bmql-where.ts";
import type { ParsedDataTable } from "./data-tables.ts";
import { computeMissingIndexes, lookupDataTableUsage } from "./data-table-usage.ts";
import type { DataTableUsageFile } from "./data-table-usage.ts";
import { isLargeTable, lacksIndex, MAX_INDEXES_PER_TABLE } from "./index-rules.ts";

export type IndexState = "used" | "unused" | "uncertain" | "missing";

export interface TableIndex {
  /** As CPQ spells it. */
  column: string;
  state: IndexState;
  /** Queries that filter on the column. */
  queries: number;
  /** Only when the state is `uncertain`. */
  reason?: string;
}

/** Words, theme colour and meaning of each state. The tree, the legend and the report take them from here. */
export const INDEX_STATES: Readonly<Record<IndexState, { word: string; color: string; meaning: string }>> = {
  used: { word: "used", color: "charts.green", meaning: "At least one query filters on this index." },
  unused: { word: "unused", color: "charts.red", meaning: "No query in your scripts filters on this index, so you may not need it." },
  uncertain: { word: "not certain", color: "disabledForeground", meaning: "No query is seen to use this index, but one may. The tooltip says why." },
  missing: { word: "missing", color: "charts.orange", meaning: "Queries filter on this column, but it has no index." },
};

/** The Indexes in the order of the columns, then the missing ones, most used first. */
export function tableIndexes(table: ParsedDataTable, usageFile: DataTableUsageFile | null): TableIndex[] {
  const usage = lookupDataTableUsage(usageFile, table.name);
  const queries = usage?.scripts.flatMap((s) => s.queries) ?? [];
  const reason =
    usageFile === null
      ? "The scripts were not analyzed yet."
      : queries.some((q) => q.varies === true || hasRuntimeWhere(q.sql))
        ? "A query on this table builds its WHERE clause while it runs, so its columns cannot be seen."
        : undefined;
  const indexes = table.columns
    .filter((c) => !lacksIndex(c))
    .map((c): TableIndex => {
      const count = queries.filter((q) => q.whereColumns.some((w) => w.toLowerCase() === c.name.toLowerCase())).length;
      if (count > 0) return { column: c.name, state: "used", queries: count };
      return reason === undefined ? { column: c.name, state: "unused", queries: 0 } : { column: c.name, state: "uncertain", queries: 0, reason };
    });
  const missing = computeMissingIndexes(table, usage).map((m): TableIndex => ({ column: m.column, state: "missing", queries: m.queries }));
  return [...indexes, ...missing];
}

/** How many more Indexes the table can have. */
export function freeIndexPlaces(table: ParsedDataTable): number {
  return Math.max(0, MAX_INDEXES_PER_TABLE - table.columns.filter((c) => !lacksIndex(c)).length);
}

/** What to do about the missing Indexes of a table; it never says which Index to replace. */
export function missingIndexAdvice(table: ParsedDataTable): string {
  const free = freeIndexPlaces(table);
  return free === 0
    ? `All ${MAX_INDEXES_PER_TABLE} index places are used. Optimize the indexes of this table.`
    : `Optimize the indexes of this table: ${free} of ${MAX_INDEXES_PER_TABLE} index places ${free === 1 ? "is" : "are"} free.`;
}

/** A Large table with a missing Index is the most urgent problem. */
export function needsAttentionFirst(table: ParsedDataTable, usageFile: DataTableUsageFile | null): boolean {
  return isLargeTable(table.rowCount) && computeMissingIndexes(table, lookupDataTableUsage(usageFile, table.name)).length > 0;
}
