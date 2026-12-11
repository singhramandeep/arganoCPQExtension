// Pure view-model helpers for the Explorer Data Tables group and detail webview.

import type { DataTablesFile, ParsedDataTable } from "./data-tables.ts";

export type DataTablesExplorerChild = { kind: "not-fetched" } | { kind: "table"; name: string };

export interface DataTableDetailColumnRow {
  name: string;
  type: string;
  description: string;
  key: boolean;
  indexed: boolean;
}

export interface DataTableDetailViewModel {
  name: string;
  description: string;
  state: "Live" | "Standard";
  deployLabel: "" | "Deployed" | "Has undeployed changes";
  columnCount: number;
  deployedDate: string | null;
  dateModified: string | null;
  dateCreated: string | null;
  folder: string | null;
  columns: DataTableDetailColumnRow[];
}

/** Children under an Environment's Data Tables group: not-fetched sentinel, or sorted table leaves. */
export function dataTablesExplorerChildren(file: DataTablesFile | null): DataTablesExplorerChild[] {
  if (file === null) return [{ kind: "not-fetched" }];
  return [...file.tables]
    .map((t) => ({ kind: "table" as const, name: t.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function deployLabel(table: ParsedDataTable): DataTableDetailViewModel["deployLabel"] {
  if (table.hasUndeployedChanges === true) return "Has undeployed changes";
  if (table.hasUndeployedChanges === false) return "Deployed";
  return "";
}

/** Flattens a ParsedDataTable into the fields the detail webview renders. */
export function dataTableDetailViewModel(table: ParsedDataTable): DataTableDetailViewModel {
  return {
    name: table.name,
    description: table.description,
    state: table.isLive ? "Live" : "Standard",
    deployLabel: deployLabel(table),
    columnCount: table.columns.length,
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
    })),
  };
}
