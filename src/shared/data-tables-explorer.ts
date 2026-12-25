// Pure view-model helpers for the Explorer Data Tables group and detail webview.

import { parseDataTablesJson } from "./data-tables.ts";
import type { DataTablesFile, ParsedDataTable } from "./data-tables.ts";
import { computeMissingIndexes, lookupDataTableUsage } from "./data-table-usage.ts";
import type { DataTableScriptUsage, DataTableUsageFile, MissingIndexFinding } from "./data-table-usage.ts";
import { isLargeTable, LARGE_TABLE_RECORDS } from "./index-rules.ts";
import { INDEX_STATES, missingIndexAdvice, needsAttentionFirst, tableIndexes } from "./index-states.ts";
import type { IndexState, TableIndex } from "./index-states.ts";

export type DataTablesMetadataStatus =
  | { status: "missing" }
  | { status: "invalid" }
  | { status: "ok"; file: DataTablesFile };

export type DataTableTreeSeverity = "error" | "warning" | "muted" | "none";

/** Icon, theme colour and meaning of a table row, for the tree and the legend. */
export const TABLE_LOOKS: Readonly<Record<DataTableTreeSeverity, { icon: "warning" | "symbol-ruler"; color?: string; meaning: string }>> = {
  error: { icon: "warning", color: "errorForeground", meaning: "Has undeployed changes" },
  warning: { icon: "warning", color: "list.warningForeground", meaning: "Has a missing index. A folder shows this mark when one of its tables needs attention." },
  muted: { icon: "symbol-ruler", color: "disabledForeground", meaning: "No script uses it" },
  none: { icon: "symbol-ruler", meaning: "Nothing to report" },
};

export const LARGE_TABLE_ICON = "database";
/** For the legend. */
export const LARGE_TABLE_MEANING = `Large table: more than ${LARGE_TABLE_RECORDS.toLocaleString("en-US")} records. Always filter on an index. The colours are the same as above.`;

/** One Index or missing index below a table. */
export interface DataTableIndexNode {
  /** As CPQ spells it. */
  name: string;
  state: IndexState;
  description: string;
  tooltip: string;
}

export interface DataTableNode {
  name: string;
  severity: DataTableTreeSeverity;
  /** A Large table has its own icon; its size never changes the colour. */
  large: boolean;
  description: string;
  tooltip: string;
  indexes: DataTableIndexNode[];
}

export interface DataTableFolderNode {
  kind: "folder";
  name: string;
  description: string;
  tooltip: string;
  /** A table in it has a missing index or undeployed changes. */
  warning: boolean;
  tables: DataTableNode[];
}

export type DataTablesExplorerChild = { kind: "not-fetched" } | { kind: "invalid" } | DataTableFolderNode;

/** CPQ's folder for the tables that nobody moved. */
const DEFAULT_FOLDER = "_default";

export interface DataTableDetailColumnRow {
  name: string;
  type: string;
  description: string;
  key: boolean;
  indexed: boolean;
  missingIndex: boolean;
}

export interface DataTableDetailViewModel {
  name: string;
  description: string;
  state: "Live" | "Standard";
  deployLabel: "" | "Deployed" | "Has undeployed changes";
  columnCount: number;
  rowCount?: number;
  rowCountAt?: string;
  /** When the columns and indexes were read from CPQ. */
  columnsAt?: string;
  deployedDate: string | null;
  dateModified: string | null;
  dateCreated: string | null;
  folder: string | null;
  columns: DataTableDetailColumnRow[];
  usageStatus: "not-analyzed" | "ok";
  analyzedAt: string | null;
  usedInScripts: DataTableScriptUsage[];
  missingIndexes: MissingIndexFinding[];
}

/** Classify on-disk metadata text: valid file, corrupt/unreadable, or absent (pass null when the file is missing). */
export function dataTablesMetadataStatus(text: string | null): DataTablesMetadataStatus {
  if (text === null) return { status: "missing" };
  const file = parseDataTablesJson(text);
  return file === null ? { status: "invalid" } : { status: "ok", file };
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const queryCount = (n: number): string => plural(n, "query", "queries");

/** `12,480 (counted on 2026-12-20)` */
export function recordCountText(table: Pick<ParsedDataTable, "rowCount" | "rowCountAt">): string {
  if (table.rowCount === undefined) return "not known";
  const date = table.rowCountAt === undefined ? "" : ` (counted on ${table.rowCountAt.slice(0, 10)})`;
  return `${table.rowCount.toLocaleString("en-US")}${date}`;
}

/** `2026-12-21 08:15 UTC` */
export function analyzedText(iso: string): string {
  return `${iso.slice(0, 16).replace("T", " ")} UTC`;
}

function indexNode(index: TableIndex, table: ParsedDataTable): DataTableIndexNode {
  const { word } = INDEX_STATES[index.state];
  const tooltips: Record<IndexState, string> = {
    used: `${queryCount(index.queries)} ${index.queries === 1 ? "filters" : "filter"} on this index.`,
    unused: "0 queries filter on this index.",
    uncertain: `Not certain whether this index is used: 0 queries are seen to filter on it. ${index.reason ?? ""}`,
    missing: `${queryCount(index.queries)} ${index.queries === 1 ? "filters" : "filter"} on this column, but it has no index.\n${missingIndexAdvice(table)}`,
  };
  return { name: index.column, state: index.state, description: index.queries === 0 ? word : `${word}, ${queryCount(index.queries)}`, tooltip: `${index.column}\n${tooltips[index.state]}` };
}

function tableNode(table: ParsedDataTable, usageFile: DataTableUsageFile | null): DataTableNode {
  const undeployed = table.hasUndeployedChanges === true;
  const indexes = tableIndexes(table, usageFile);
  const missing = indexes.filter((i) => i.state === "missing");
  const scripts = lookupDataTableUsage(usageFile, table.name)?.scripts.length ?? 0;
  const unused = usageFile !== null && scripts === 0;
  const large = isLargeTable(table.rowCount);

  const tags: string[] = [];
  const tips: string[] = [table.name, `Records: ${recordCountText(table)}`];
  if (large) tags.push(plural(table.rowCount ?? 0, "record"));
  if (undeployed) {
    tags.push("undeployed");
    tips.push("Has undeployed changes");
  }
  if (missing.length > 0) {
    tags.push(`${missing.length} missing idx`);
    tips.push(`Missing indexes: ${missing.map((m) => m.column).join(", ")}`);
    if (large) tips.push("Queries may be slow: this is a large table.");
    tips.push(missingIndexAdvice(table));
  }
  if (unused) {
    tags.push("unused");
    tips.push("Not referenced by any BML script in this environment");
  } else if (scripts > 0) {
    tips.push(`Used in ${plural(scripts, "script")}`);
  }
  if (usageFile !== null) tips.push(`Last analyzed: ${analyzedText(usageFile.analyzedAt)}`);
  return {
    name: table.name,
    severity: undeployed ? "error" : missing.length > 0 ? "warning" : unused ? "muted" : "none",
    large,
    description: tags.join(" · "),
    tooltip: tips.join("\n"),
    indexes: indexes.map((i) => indexNode(i, table)),
  };
}

/** Large tables with a missing index first, then by name. */
function tableOrder(usageFile: DataTableUsageFile | null): (a: ParsedDataTable, b: ParsedDataTable) => number {
  return (a, b) => Number(needsAttentionFirst(b, usageFile)) - Number(needsAttentionFirst(a, usageFile)) || a.name.localeCompare(b.name);
}

function folderNode(name: string, tables: readonly ParsedDataTable[], usageFile: DataTableUsageFile | null): DataTableFolderNode {
  const nodes = [...tables].sort(tableOrder(usageFile)).map((t) => tableNode(t, usageFile));
  const affected = nodes.filter((t) => t.severity === "error" || t.severity === "warning").length;
  const total = plural(nodes.length, "table");
  return {
    kind: "folder",
    name,
    description: nodes.length.toLocaleString("en-US"),
    tooltip: affected === 0 ? total : `${affected} of ${total} ${affected === 1 ? "has" : "have"} a missing index or undeployed changes`,
    warning: affected > 0,
    tables: nodes,
  };
}

/** Children under an Environment's Data Tables group: one row that says what is wrong, or the Data table folders with their tables and Indexes. */
export function dataTablesExplorerChildren(
  input: DataTablesMetadataStatus,
  usageFile: DataTableUsageFile | null = null,
): DataTablesExplorerChild[] {
  if (input.status === "missing") return [{ kind: "not-fetched" }];
  if (input.status === "invalid") return [{ kind: "invalid" }];
  const folders = new Map<string, ParsedDataTable[]>();
  for (const table of input.file.tables) {
    const name = table.folder === null || table.folder === "" ? DEFAULT_FOLDER : table.folder;
    folders.set(name, [...(folders.get(name) ?? []), table]);
  }
  return [...folders.entries()]
    .sort(([a], [b]) => Number(b === DEFAULT_FOLDER) - Number(a === DEFAULT_FOLDER) || a.localeCompare(b))
    .map(([name, tables]) => folderNode(name, tables, usageFile));
}

function deployLabel(table: ParsedDataTable): DataTableDetailViewModel["deployLabel"] {
  if (table.hasUndeployedChanges === true) return "Has undeployed changes";
  if (table.hasUndeployedChanges === false) return "Deployed";
  return "";
}

/** Flattens a ParsedDataTable (and optional usage report) into the fields the detail webview renders. */
export function dataTableDetailViewModel(
  table: ParsedDataTable,
  usageFile: DataTableUsageFile | null = null,
): DataTableDetailViewModel {
  const entry = lookupDataTableUsage(usageFile, table.name);
  const missingIndexes = computeMissingIndexes(table, entry);
  const missingSet = new Set(missingIndexes.map((m) => m.column.toLowerCase()));
  return {
    name: table.name,
    description: table.description,
    state: table.isLive ? "Live" : "Standard",
    deployLabel: deployLabel(table),
    columnCount: table.columns.length,
    ...(table.rowCount === undefined ? {} : { rowCount: table.rowCount, rowCountAt: table.rowCountAt }),
    ...(table.columnsAt === undefined ? {} : { columnsAt: table.columnsAt }),
    deployedDate: table.deployedDate ?? null,
    dateModified: table.dateModified ?? null,
    dateCreated: table.dateCreated ?? null,
    folder: table.folder,
    columns: table.columns.map((c) => ({
      name: c.name,
      type: c.type,
      description: c.description,
      key: c.key,
      indexed: c.index,
      missingIndex: missingSet.has(c.name.toLowerCase()),
    })),
    usageStatus: usageFile === null ? "not-analyzed" : "ok",
    analyzedAt: usageFile?.analyzedAt ?? null,
    usedInScripts: entry?.scripts ?? [],
    missingIndexes,
  };
}
