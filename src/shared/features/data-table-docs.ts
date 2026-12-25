// Markdown for data tables and their columns (hover and completion share it).

import type { ParsedDataTable, ParsedDataTableColumn } from "../data-tables.ts";
import { commandLink, FETCH_DATA_TABLES_COMMAND } from "./hover-commands.ts";
import type { ScriptEnvironmentArg } from "./hover-commands.ts";
import { scriptLinks } from "./links.ts";
import { codeBlock, escapeMarkdown, inlineCode } from "./markdown.ts";

const MAX_COLUMNS = 25;
const STALE_AFTER_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Extra context the hover has and completion does not. */
export interface DataTableHoverInfo {
  /** When the tables were fetched, and what the link to fetch them again needs. */
  fetched?: { at: string; environment: ScriptEnvironmentArg };
  now?: number;
  users?: readonly string[];
  unindexedWhere?: readonly string[];
}

const code = (text: string): string => codeBlock("bml", text);
const yesNo = (value: boolean): string => (value ? "Yes" : "No");

function summaryLines(table: ParsedDataTable): string {
  const deployState = table.hasUndeployedChanges === true ? " (Has undeployed changes)" : table.hasUndeployedChanges === false ? " (Deployed)" : "";
  const lines = [`- **State**: ${table.isLive ? "Live" : "Standard"}${deployState}`, `- **Columns**: ${table.columns.length}`];
  if (table.rowCount !== undefined) lines.push(`- **Rows**: ${table.rowCount.toLocaleString("en-US")}${table.rowCountAt ? ` (as of ${escapeMarkdown(table.rowCountAt.slice(0, 10))})` : ""}`);
  if (table.deployedDate) lines.push(`- **Deployed**: ${escapeMarkdown(table.deployedDate)}`);
  if (table.dateModified) lines.push(`- **Last Modified**: ${escapeMarkdown(table.dateModified)}`);
  if (table.folder !== null && table.folder !== "") lines.push(`- **Folder**: ${inlineCode(table.folder)}`);
  const keys = table.columns.filter((c) => c.key).map((c) => inlineCode(c.name));
  if (keys.length > 0) lines.push(`- **Keys**: ${keys.join(", ")}`);
  const indexed = table.columns.filter((c) => c.index).map((c) => inlineCode(c.name));
  lines.push(indexed.length > 0 ? `- **Indexes**: ${indexed.join(", ")}` : "- **Indexes**: none, so every `bmql` lookup scans the table.");
  return lines.join("\n");
}

function columnsTable(columns: readonly ParsedDataTableColumn[]): string {
  const rows = columns.slice(0, MAX_COLUMNS).map((c) => `| ${inlineCode(c.name).replace(/\|/g, "\\|")} | ${escapeMarkdown((c.type || "unknown").replace(/[\r\n]+/g, " "))} | ${yesNo(c.key)} | ${yesNo(c.index)} |`);
  const more = columns.length > MAX_COLUMNS ? `\n\n*…and ${columns.length - MAX_COLUMNS} more columns*` : "";
  return `| Column | Type | Key | Indexed |\n| --- | --- | --- | --- |\n${rows.join("\n")}${more}`;
}

function freshness({ at: fetchedAt, environment }: NonNullable<DataTableHoverInfo["fetched"]>, now: number): string {
  const fetched = Date.parse(fetchedAt);
  const line = `**Fetched**: ${escapeMarkdown(fetchedAt.slice(0, 10))}`;
  if (Number.isNaN(fetched) || now - fetched <= STALE_AFTER_DAYS * DAY_MS) return line;
  const days = Math.floor((now - fetched) / DAY_MS);
  return `${line}. **Stale** (${days} days old): ${commandLink("run Fetch Data Tables", FETCH_DATA_TABLES_COMMAND, environment)}`;
}

export function dataTableMarkdown(table: ParsedDataTable, info: DataTableHoverInfo = {}): string {
  const parts = [code(`(data table) ${table.name}`), summaryLines(table)];
  if (table.description !== "") parts.push(escapeMarkdown(table.description));
  if (info.unindexedWhere !== undefined && info.unindexedWhere.length > 0) {
    const names = info.unindexedWhere.map((n) => inlineCode(n)).join(", ");
    parts.push(`**Warning**: this query's WHERE filters on ${names}, which is not indexed; expect slow table scans.`);
  }
  if (table.columns.length > 0) parts.push(columnsTable(table.columns));
  if (info.users !== undefined && info.users.length > 0) parts.push(`Used by ${info.users.length} script${info.users.length === 1 ? "" : "s"}: ${scriptLinks(info.users)}`);
  if (info.fetched !== undefined && info.fetched.at !== "") parts.push(freshness(info.fetched, info.now ?? Date.now()));
  return parts.join("\n\n");
}

export function dataTableColumnMarkdown(tableName: string, column: ParsedDataTableColumn): string {
  const parts = [code(`(column) ${tableName}.${column.name}: ${column.type !== "" ? column.type : "unknown"}`)];
  const lines = [`- **Key**: ${yesNo(column.key)}`, `- **Indexed**: ${yesNo(column.index)}`];
  if (column.order !== null) lines.push(`- **Order**: ${column.order}`);
  parts.push(lines.join("\n"));
  if (column.description !== "") parts.push(escapeMarkdown(column.description));
  return parts.join("\n\n");
}

export function unknownColumnMarkdown(tableName: string, columnName: string): string {
  return `${inlineCode(columnName)} is not a column of ${inlineCode(tableName)} in metadata/dataTables.json. Check the name, or run Fetch Data Tables if the column was added recently.`;
}
