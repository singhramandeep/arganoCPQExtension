// "BML: Fetch Data Tables Metadata" - downloads all CPQ data tables, their columns and their number of records into metadata/dataTables.json.

import * as vscode from "vscode";
import { counted } from "../../shared/counted.ts";
import { buildDataTablesFile, carryRowCounts, parseDataTableItem, withNewerRowCounts } from "../../shared/data-tables.ts";
import { fetchDataTableFields, fetchDataTables } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import type { StepOptions } from "../step-lock.ts";
import { updateRecordCounts } from "../record-counts.ts";
import { forEachRequest } from "../request-pool.ts";
import { runFetch } from "../environment-fetch.ts";
import type { Asking } from "../environment-fetch.ts";
import { chooseEnvironment } from "../choose-environment.ts";
import { savedTables, updateSavedTables } from "../environment-metadata.ts";

async function fetchFieldsForAllTables(
  env: { url: string; username: string },
  password: string,
  tableNames: readonly string[],
  { signal, report }: Asking,
): Promise<Map<string, unknown[]>> {
  const fieldsByTable = new Map<string, unknown[]>();
  let completed = 0;
  await forEachRequest(tableNames, signal, async (tableName) => {
    fieldsByTable.set(tableName, await fetchDataTableFields(env, password, tableName, signal));
    completed++;
    report(`Columns ${completed}/${tableNames.length}: ${tableName}`);
  });
  return fieldsByTable;
}

export async function fetchDataTablesCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected?: unknown,
  options?: StepOptions,
): Promise<boolean> {
  const selected = await chooseEnvironment(service, output, preselected, "Open a workspace folder first; data tables metadata is saved inside it.");
  if (selected === null) return false;
  const { label, root } = selected;
  return runFetch({ step: "fetchDataTables", service, output, selected, options }, async ({ environment, password, ask, askExtra, save }) => {
    const title = `Fetching data tables from ${label}...`;
    const fresh = await ask(title, async (asking) => {
      asking.report("Listing data tables...");
      const rawTables = await fetchDataTables(environment, password, asking.signal);
      const tableNames = rawTables.flatMap((raw) => parseDataTableItem(raw)?.name ?? []);
      return buildDataTablesFile(environment.name, rawTables, await fetchFieldsForAllTables(environment, password, tableNames, asking));
    });
    const names = fresh.tables.map((t) => t.name);
    // The tables are complete without the counts, so a cancel here keeps them, with the earlier counts.
    const { file, failed, isStopped } = await askExtra(title, async ({ signal, report }) => {
      const previous = savedTables(root, output);
      const result = await updateRecordCounts(environment, password, previous.status === "ok" ? carryRowCounts(previous.file, fresh) : fresh, names, {
        signal,
        onProgress: (done, name) => report(`Records ${done}/${names.length}: ${name}`),
        onError: (name, error) => log(output, `Number of records of ${name} not read`, error),
      });
      return { ...result, isStopped: signal.aborted };
    });
    // Another command can have counted a table in the meantime.
    await save(`Saving the data tables of ${label}...`, () => updateSavedTables(root, output, (saved) => (saved === null ? file : withNewerRowCounts(file, saved))));

    const columns = file.tables.reduce((sum, t) => sum + t.columns.length, 0);
    const notes = [
      ...(failed > 0 ? [`${counted(failed, "table")} could not be counted, see Output > Oracle CPQ BML Workbench`] : []),
      ...(isStopped ? ["Counting records was cancelled"] : []),
    ];
    return `Saved data tables metadata for ${label}: ${[`${file.tables.length} tables, ${columns} columns`, ...notes].join(". ")}.`;
  });
}
