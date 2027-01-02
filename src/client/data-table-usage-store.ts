// Reads and writes <envPath>/metadata/data-table-usage.json by scanning the Environment's .bml files.

import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type * as vscode from "vscode";
import { savedTables } from "./environment-metadata.ts";
import { breather, withPauses } from "../shared/breathe.ts";
import { dataTableUsageWork, parseDataTableUsageJson } from "../shared/data-table-usage.ts";
import type { DataTableUsageFile, EnvironmentScriptSource } from "../shared/data-table-usage.ts";
import { normalizePath } from "../shared/pathing.ts";
import { isInUnselectedProcess } from "../shared/selected-processes.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { log, writeTextFile } from "./files.ts";
import { downloadedSources, openEditorMap, serverSources } from "./script-sources.ts";

const USAGE_FILE = "data-table-usage.json";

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
  const pause = breather();
  const isSkipped = (folder: string): boolean => isInUnselectedProcess(`${folder}/`, selected);
  for (const sources of [downloadedSources(envPath, openEditors, isSkipped), serverSources(envPath, openEditors, selected)]) {
    for (const { path, code } of sources) {
      scripts.push({ relativePath: normalizePath(relative(envPath, path)), source: code });
      await pause();
    }
  }

  const saved = savedTables(envPath, output);
  const tables = saved.status === "ok" ? saved.file.tables : [];
  const report = await withPauses(dataTableUsageWork(scripts, tables));

  const outPath = join(envPath, "metadata", USAGE_FILE);
  await writeTextFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
  return report;
}
