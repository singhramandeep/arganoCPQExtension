// Diagnostic rule: validates static bmql("...") table and column names against metadata/dataTables.json.

import { findBmqlStringCalls, parseBmqlQuery } from "../bmql.ts";
import type { Diagnostic } from "../diagnostics.ts";
import { lacksIndex } from "../index-rules.ts";
import type { ScriptContext } from "../script-context.ts";

export function bmqlSchemaRule(ctx: ScriptContext): Diagnostic[] {
  if (!ctx.options.bmqlSchema) return [];
  const tables = ctx.index.dataTables(ctx.path);
  if (tables.length === 0) return [];

  const diagnostics: Diagnostic[] = [];
  for (const call of findBmqlStringCalls(ctx.program, ctx.source)) {
    const parsed = parseBmqlQuery(call.sql);
    if (parsed === null || parsed.table === null) continue;

    const table = ctx.index.lookupDataTable(ctx.path, parsed.table.name);
    if (table === undefined) {
      diagnostics.push({
        code: "unknown-data-table",
        severity: "warning",
        message: `Data table "${parsed.table.name}" was not found in metadata/dataTables.json.`,
        start: call.contentStart + parsed.table.start,
        end: call.contentStart + parsed.table.end,
      });
      continue;
    }

    const columnRefs = [...parsed.selectColumns, ...parsed.whereColumns, ...parsed.orderByColumns];
    for (const colRef of columnRefs) {
      const col = ctx.index.lookupDataTableColumn(ctx.path, table.name, colRef.name);
      if (col === undefined) {
        diagnostics.push({
          code: "unknown-data-table-column",
          severity: "warning",
          message: `Column "${colRef.name}" was not found on data table "${table.name}" in metadata/dataTables.json.`,
          start: call.contentStart + colRef.start,
          end: call.contentStart + colRef.end,
        });
      }
    }
    for (const colRef of parsed.whereColumns) {
      const col = ctx.index.lookupDataTableColumn(ctx.path, table.name, colRef.name);
      if (col !== undefined && lacksIndex(col)) {
        diagnostics.push({
          code: "unindexed-where-column",
          severity: "warning",
          message: `Column "${col.name}" on data table "${table.name}" is used in WHERE but is not indexed; this may cause slow table scans.`,
          start: call.contentStart + colRef.start,
          end: call.contentStart + colRef.end,
        });
      }
    }
  }
  return diagnostics;
}
