// "BML: Fetch Data Tables Metadata" - downloads all CPQ data tables, their columns and their number of records into metadata/dataTables.json.

import { join } from "node:path";
import * as vscode from "vscode";
import { buildDataTablesFile, carryRowCounts, parseDataTableItem, parseDataTablesJson } from "../../shared/data-tables.ts";
import { environmentFolderName } from "../../shared/environments.ts";
import { fetchDataTableFields, fetchDataTables } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, readTextFile, writeTextFile } from "../files.ts";
import { CONCURRENT_REQUESTS, updateRecordCounts } from "../record-counts.ts";
import { resolvePassword, resolveSelectedEnvironment } from "./download.ts";

async function fetchFieldsForAllTables(
  env: { url: string; username: string },
  password: string,
  tableNames: readonly string[],
  progress: vscode.Progress<{ message?: string; increment?: number }>,
  signal: AbortSignal,
): Promise<Map<string, unknown[]>> {
  const fieldsByTable = new Map<string, unknown[]>();
  let completed = 0;
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < tableNames.length && !signal.aborted) {
      const tableName = tableNames[cursor++];
      const fields = await fetchDataTableFields(env, password, tableName, signal);
      fieldsByTable.set(tableName, fields);
      completed++;
      progress.report({ message: `Columns ${completed}/${tableNames.length}: ${tableName}` });
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENT_REQUESTS, tableNames.length) }, () => worker());
  await Promise.all(workers);
  return fieldsByTable;
}

export async function fetchDataTablesCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected?: unknown,
): Promise<boolean> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspace === undefined) {
    void vscode.window.showErrorMessage("Open a workspace folder first; data tables metadata is saved inside it.");
    return false;
  }
  const selected = await resolveSelectedEnvironment(service, output, preselected);
  if (selected === null) return false;
  const password = await resolvePassword(service, selected);
  if (password === null) return false;

  const label = `${selected.customer} / ${selected.environment.name}`;
  const envRoot = join(workspace, environmentFolderName(selected.customer), environmentFolderName(selected.environment.name));

  try {
    const summary = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Fetching data tables from ${label}...`, cancellable: true },
      async (progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => controller.abort());

        progress.report({ message: "Listing data tables..." });
        const rawTables = await fetchDataTables(selected.environment, password, controller.signal);
        const tableNames = rawTables
          .map(parseDataTableItem)
          .filter((t): t is NonNullable<typeof t> => t !== null)
          .map((t) => t.name);

        const fieldsByTable = await fetchFieldsForAllTables(selected.environment, password, tableNames, progress, controller.signal);
        // A cancel can end the workers between two requests; then the columns are not complete.
        controller.signal.throwIfAborted();
        const outPath = join(envRoot, "metadata", "dataTables.json");
        const previous = parseDataTablesJson((await readTextFile(outPath)) ?? "");
        const fresh = buildDataTablesFile(selected.environment.name, rawTables, fieldsByTable);
        const names = fresh.tables.map((t) => t.name);
        const { file: parsed, failed } = await updateRecordCounts(selected.environment, password, previous === null ? fresh : carryRowCounts(previous, fresh), names, {
          signal: controller.signal,
          onProgress: (done, name) => progress.report({ message: `Records ${done}/${names.length}: ${name}` }),
          onError: (name, error) => log(output, `Number of records of ${name} not read`, error),
        });
        await writeTextFile(outPath, `${JSON.stringify(parsed, null, 2)}\n`);

        const totalColumns = parsed.tables.reduce((sum, t) => sum + t.columns.length, 0);
        const notes = [
          ...(failed > 0 ? [`${failed} table${failed === 1 ? "" : "s"} could not be counted, see Output > Argano BML`] : []),
          ...(controller.signal.aborted ? ["Counting records was cancelled"] : []),
        ];
        return [`${parsed.tables.length} tables, ${totalColumns} columns`, ...notes].join(". ");
      },
    );
    log(output, `Fetched data tables metadata from ${label}: ${summary}`);
    void vscode.window.showInformationMessage(`Saved data tables metadata for ${label}: ${summary}.`);
    return true;
  } catch (error) {
    log(output, `Fetch data tables metadata from ${label} failed`, error);
    void vscode.window.showErrorMessage(`Fetch failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}
