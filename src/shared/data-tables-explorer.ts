// Pure view-model helpers for the Explorer Data Tables group and detail webview.

import { parseDataTablesJson } from "./data-tables.ts";
import type { DataTablesFile, ParsedDataTable } from "./data-tables.ts";

export type DataTablesMetadataStatus =
  | { status: "missing" }
  | { status: "invalid" }
  | { status: "ok"; file: DataTablesFile };

export type DataTablesExplorerChild =
  | { kind: "not-fetched" }
  | { kind: "invalid" }
  | { kind: "table"; name: string };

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

/** Classify on-disk metadata text: valid file, corrupt/unreadable, or absent (pass null when the file is missing). */
export function dataTablesMetadataStatus(text: string | null): DataTablesMetadataStatus {
  if (text === null) return { status: "missing" };
  const file = parseDataTablesJson(text);
  return file === null ? { status: "invalid" } : { status: "ok", file };
}

/** Children under an Environment's Data Tables group: sentinel leaves, or sorted table leaves. */
export function dataTablesExplorerChildren(input: DataTablesMetadataStatus): DataTablesExplorerChild[] {
  if (input.status === "missing") return [{ kind: "not-fetched" }];
  if (input.status === "invalid") return [{ kind: "invalid" }];
  return [...input.file.tables]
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
