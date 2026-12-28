// Reads and writes <envPath>/metadata/data-table-usage.json by scanning the Environment's .bml files.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import * as vscode from "vscode";
import { breather, withPauses } from "../shared/breathe.ts";
import { parseDataTablesJson } from "../shared/data-tables.ts";
import { dataTableUsageWork, parseDataTableUsageJson } from "../shared/data-table-usage.ts";
import type { DataTableUsageFile, EnvironmentScriptSource } from "../shared/data-table-usage.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { ALL_CODE_FOLDER, normalizePath, OPEN_WORKSPACE_FOLDER } from "../shared/pathing.ts";
import { isInUnselectedProcess } from "../shared/selected-processes.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { log, writeTextFile } from "./files.ts";
import { serverScriptsOf } from "./open-workspace.ts";

const SKIP_DIRS = new Set(["metadata", "node_modules", ".git", ALL_CODE_FOLDER, OPEN_WORKSPACE_FOLDER]);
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

/** In steps, one for each file. */
function* collectBmlSources(
  envRoot: string,
  dir: string,
  openEditors: ReadonlyMap<string, string>,
  selected: SelectedProcesses,
  out: EnvironmentScriptSource[],
): Generator<undefined, void> {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name) && !isInUnselectedProcess(`${full}/`, selected)) yield* collectBmlSources(envRoot, full, openEditors, selected, out);
      continue;
    }
    if (!isBmlPath(entry.name)) continue;
    yield;
    const normalized = normalizePath(full);
    const source = openEditors.get(normalized) ?? readFileSync(full, "utf8");
    out.push({ relativePath: normalizePath(relative(envRoot, full)), source });
  }
}

/** Leaves out scripts of unselected processes: the file can be older than the selection. */
function onlySelected(usage: DataTableUsageFile, selected: SelectedProcesses): DataTableUsageFile {
  const tables = Object.entries(usage.tables)
    .map(([name, entry]) => [name, { ...entry, scripts: entry.scripts.filter((s) => !isInUnselectedProcess(s.relativePath, selected)) }] as const)
    .filter(([, entry]) => entry.scripts.length > 0);
  return { ...usage, tables: Object.fromEntries(tables) };
}

export function loadDataTableUsage(envPath: string, output: vscode.OutputChannel, selected: SelectedProcesses): DataTableUsageFile | null {
  const path = join(envPath, "metadata", USAGE_FILE);
  if (!existsSync(path)) return null;
  try {
    const usage = parseDataTableUsageJson(readFileSync(path, "utf8"));
    if (usage === null) log(output, `${path} is not a valid data table usage file. Run BML: Analyze Code to rebuild it.`);
    return usage === null ? null : onlySelected(usage, selected);
  } catch (error) {
    log(output, `Could not read ${path}`, error);
    return null;
  }
}

export async function scanAndSaveDataTableUsage(
  envPath: string,
  output: vscode.OutputChannel,
  preferOpenEditors: boolean,
  selected: SelectedProcesses,
): Promise<DataTableUsageFile> {
  const openEditors = preferOpenEditors ? openEditorMap() : new Map<string, string>();
  const scripts: EnvironmentScriptSource[] = [];
  await withPauses(collectBmlSources(envPath, envPath, openEditors, selected, scripts));
  const pause = breather();
  for (const { path } of serverScriptsOf(envPath, selected)) {
    await pause();
    scripts.push({ relativePath: normalizePath(relative(envPath, path)), source: openEditors.get(normalizePath(path)) ?? readFileSync(path, "utf8") });
  }

  const dtPath = join(envPath, "metadata", "dataTables.json");
  const tables = existsSync(dtPath) ? parseDataTablesJson(readFileSync(dtPath, "utf8"))?.tables ?? [] : [];
  const report = await withPauses(dataTableUsageWork(scripts, tables));

  const outPath = join(envPath, "metadata", USAGE_FILE);
  await writeTextFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
  return report;
}
