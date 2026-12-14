// Ctrl+Click links: data table names inside static bmql("...") open their entry in metadata/dataTables.json.

import { findBmqlStringCalls, parseBmqlQuery } from "../bmql.ts";
import type { ScriptContext } from "../script-context.ts";
import { fileUri } from "./links.ts";

export interface BmlDocumentLink {
  start: number;
  end: number;
  target: string;
  tooltip: string;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 1-based line of the table's `"name": "<table>"` entry, or 1 when it cannot be found. */
function tableLine(jsonText: string, tableName: string): number {
  const match = new RegExp(`"name"\\s*:\\s*"${escapeRegExp(tableName)}"`).exec(jsonText);
  return match === null ? 1 : jsonText.slice(0, match.index).split("\n").length;
}

export function documentLinksOf(ctx: ScriptContext): BmlDocumentLink[] {
  const source = ctx.index.dataTablesSource(ctx.path);
  if (source === undefined) return [];
  const links: BmlDocumentLink[] = [];
  for (const call of findBmqlStringCalls(ctx.program, ctx.source)) {
    const ref = parseBmqlQuery(call.sql)?.table;
    if (ref === null || ref === undefined) continue;
    const table = ctx.index.lookupDataTable(ctx.path, ref.name);
    if (table === undefined) continue;
    links.push({
      start: call.contentStart + ref.start,
      end: call.contentStart + ref.end,
      target: `${fileUri(source.path)}#L${tableLine(source.text, table.name)}`,
      tooltip: `Open ${table.name} in dataTables.json`,
    });
  }
  return links;
}
