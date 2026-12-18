// Reads and writes <envPath>/metadata/data-table-usage.json by scanning the Environment's .bml files.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import * as vscode from "vscode";
import { parseDataTablesJson } from "../shared/data-tables.ts";
import { analyzeDataTableUsage, parseDataTableUsageJson } from "../shared/data-table-usage.ts";
import type { DataTableUsageFile, EnvironmentScriptSource } from "../shared/data-table-usage.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { normalizePath } from "../shared/pathing.ts";
import { log, writeTextFile } from "./files.ts";

const SKIP_DIRS = new Set(["metadata", "node_modules", ".git"]);
const USAGE_FILE = "data-table-usage.json";

function openEditorMap(): Map<string, string> {
  const map = new Map<string, string>();
  for (const doc of vscode.workspace.textDocuments) {
    if (doc.uri.scheme === "file" && isBmlPath(doc.uri.fsPath)) {
      map.set(normalizePath(doc.uri.fsPath), doc.getText());
    }
  }
  return map;
}

function collectBmlSources(
  envRoot: string,
  dir: string,
  openEditors: ReadonlyMap<string, string>,
  out: EnvironmentScriptSource[],
): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) collectBmlSources(envRoot, full, openEditors, out);
      continue;
    }
    if (!isBmlPath(entry.name)) continue;
    const normalized = normalizePath(full);
    const source = openEditors.get(normalized) ?? readFileSync(full, "utf8");
    out.push({ relativePath: normalizePath(relative(envRoot, full)), source });
  }
}

export function loadDataTableUsage(envPath: string, output: vscode.OutputChannel): DataTableUsageFile | null {
  const path = join(envPath, "metadata", USAGE_FILE);
  if (!existsSync(path)) return null;
  try {
    const usage = parseDataTableUsageJson(readFileSync(path, "utf8"));
    if (usage === null) log(output, `${path} is not a valid data table usage file. Run BML: Analyze Code to rebuild it.`);
    return usage;
  } catch (error) {
    log(output, `Could not read ${path}`, error);
    return null;
  }
}

export async function scanAndSaveDataTableUsage(
  envPath: string,
  output: vscode.OutputChannel,
  preferOpenEditors: boolean,
): Promise<DataTableUsageFile> {
  const openEditors = preferOpenEditors ? openEditorMap() : new Map<string, string>();
  const scripts: EnvironmentScriptSource[] = [];
  collectBmlSources(envPath, envPath, openEditors, scripts);

  const dtPath = join(envPath, "metadata", "dataTables.json");
  const tables = existsSync(dtPath) ? parseDataTablesJson(readFileSync(dtPath, "utf8"))?.tables ?? [] : [];
  const report = analyzeDataTableUsage(scripts, tables);

  const outPath = join(envPath, "metadata", USAGE_FILE);
  await writeTextFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
  return report;
}
