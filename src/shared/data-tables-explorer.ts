// Pure view-model helpers for the Explorer Data Tables group and detail webview.

import { parseDataTablesJson } from "./data-tables.ts";
import type { DataTablesFile, ParsedDataTable } from "./data-tables.ts";
import { computeMissingIndexes, lookupDataTableUsage } from "./data-table-usage.ts";
import type { DataTableScriptUsage, DataTableUsageFile, MissingIndexFinding } from "./data-table-usage.ts";

export type DataTablesMetadataStatus =
  | { status: "missing" }
  | { status: "invalid" }
  | { status: "ok"; file: DataTablesFile };

export type DataTableTreeSeverity = "error" | "warning" | "muted" | "none";

export type DataTablesExplorerChild =
  | { kind: "not-fetched" }
  | { kind: "invalid" }
  | {
      kind: "table";
      name: string;
      severity?: DataTableTreeSeverity;
      description?: string;
      tooltip?: string;
    };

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

/** Children under an Environment's Data Tables group: sentinel leaves, or sorted table leaves with status flags. */
export function dataTablesExplorerChildren(
  input: DataTablesMetadataStatus,
  usageFile: DataTableUsageFile | null = null,
): DataTablesExplorerChild[] {
  if (input.status === "missing") return [{ kind: "not-fetched" }];
  if (input.status === "invalid") return [{ kind: "invalid" }];
  return [...input.file.tables]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((t) => {
      const hasUndeployed = t.hasUndeployedChanges === true;
      const usage = usageFile === null ? null : lookupDataTableUsage(usageFile, t.name);
      const missing = usageFile === null ? [] : computeMissingIndexes(t, usage);
      const unused = usageFile !== null && (usage === null || usage.scripts.length === 0);

      const tags: string[] = [];
      const tips: string[] = [t.name];
      if (hasUndeployed) {
        tags.push("undeployed");
        tips.push("Has undeployed changes");
      }
      if (missing.length > 0) {
        tags.push(`${missing.length} missing idx`);
        tips.push(`Missing indexes: ${missing.map((m) => m.column).join(", ")}`);
      }
      if (unused) {
        tags.push("unused");
        tips.push("Not referenced by any BML script in this environment");
      } else if (usage !== null && usage.scripts.length > 0) {
        tips.push(`Used in ${usage.scripts.length} script${usage.scripts.length === 1 ? "" : "s"}`);
      }

      const severity: DataTableTreeSeverity = hasUndeployed
        ? "error"
        : missing.length > 0
          ? "warning"
          : unused
            ? "muted"
            : "none";

      const child: DataTablesExplorerChild = { kind: "table", name: t.name };
      if (severity !== "none") child.severity = severity;
      if (tags.length > 0) child.description = tags.join(" · ");
      if (tips.length > 1) child.tooltip = tips.join("\n");
      return child;
    });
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
