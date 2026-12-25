// "Reanalyze table" on the table page: columns and Indexes, then the number of records, then every query in the Scripts.
// A part that CPQ does not answer keeps its earlier data and does not stop the rest.

import { join } from "node:path";
import type * as vscode from "vscode";
import { parseDataTablesJson, withColumns, withRowCount } from "../../shared/data-tables.ts";
import type { DataTablesFile, ParsedDataTable } from "../../shared/data-tables.ts";
import type { SelectedProcesses } from "../../shared/selected-processes.ts";
import { fetchDataTableFields, fetchDataTableRowCount } from "../cpq-api.ts";
import { scanAndSaveDataTableUsage } from "../data-table-usage-store.ts";
import { log, readTextFile, writeTextFile } from "../files.ts";
import type { SelectedEnvironment } from "./download.ts";
import type { OpenDataTableArgs } from "./open-data-table.ts";

export interface ReanalyzeAccess {
  /** Null when the environment is not in the settings any more. */
  selected: SelectedEnvironment | null;
  /** Null when the user gave none. */
  password: string | null;
  processes: SelectedProcesses;
}

interface CpqPart {
  name: string;
  /** When the saved data of this part was read. */
  dateOf: (file: DataTablesFile, table: ParsedDataTable) => string | undefined;
  /** Asks CPQ, and returns the change to make to the saved file. */
  read: (environment: SelectedEnvironment["environment"], password: string) => Promise<(file: DataTablesFile) => DataTablesFile>;
}

function cpqParts(tableName: string): CpqPart[] {
  return [
    {
      name: "Columns and indexes",
      dateOf: (file, table) => table.columnsAt ?? file.fetchedAt,
      read: async (environment, password) => {
        const fields = await fetchDataTableFields(environment, password, tableName);
        if (fields.length === 0) throw new Error("CPQ returned no columns for this table");
        return (file) => withColumns(file, tableName, fields, new Date().toISOString());
      },
    },
    {
      name: "Number of records",
      dateOf: (_file, table) => table.rowCountAt,
      read: async (environment, password) => {
        const count = await fetchDataTableRowCount(environment, password, tableName);
        return (file) => withRowCount(file, tableName, count, new Date().toISOString());
      },
    },
  ];
}

/** Returns one line for each part that is still old, with its date and the reason. */
export async function reanalyzeTable(output: vscode.OutputChannel, args: OpenDataTableArgs, access: ReanalyzeAccess): Promise<string[]> {
  const path = join(args.envPath, "metadata", "dataTables.json");
  const load = async (): Promise<{ file: DataTablesFile; table: ParsedDataTable }> => {
    const file = parseDataTablesJson((await readTextFile(path)) ?? "");
    const table = file?.tables.find((t) => t.name === args.tableName);
    if (file === null || table === undefined) throw new Error(`${args.tableName} is not in ${path}. Run Fetch Data Tables.`);
    return { file, table };
  };

  const old: string[] = [];
  for (const part of cpqParts(args.tableName)) {
    try {
      if (access.selected === null) throw new Error("the environment is not configured any more");
      if (access.password === null) throw new Error("no password was given");
      const change = await part.read(access.selected.environment, access.password);
      // Loaded after the request, so a change made meanwhile is not lost.
      const { file } = await load();
      await writeTextFile(path, `${JSON.stringify(change(file), null, 2)}\n`);
    } catch (error) {
      log(output, `Reanalyze ${args.tableName}: ${part.name} not updated`, error);
      const { file, table } = await load();
      const date = part.dateOf(file, table);
      old.push(`${part.name}, ${date ? `from ${date.slice(0, 10)}` : "never read"}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  await scanAndSaveDataTableUsage(args.envPath, output, true, access.processes);
  return old;
}
