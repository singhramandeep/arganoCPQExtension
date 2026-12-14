// Opens a webview for one Data table: schema from metadata/dataTables.json, row count on demand.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { parseDataTablesJson, withRowCount } from "../../shared/data-tables.ts";
import { dataTableDetailViewModel, dataTablesMetadataStatus } from "../../shared/data-tables-explorer.ts";
import { fetchDataTableRowCount } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, writeTextFile } from "../files.ts";
import { dataTableHtml } from "../webviews/data-table-html.ts";
import { resolvePassword } from "./download.ts";

export interface OpenDataTableArgs {
  customer: string;
  environmentName: string;
  envPath: string;
  tableName: string;
}

function loadTable(envPath: string, tableName: string, output: vscode.OutputChannel) {
  const path = join(envPath, "metadata", "dataTables.json");
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    log(output, `Could not read ${path}`, error);
    return null;
  }
  const status = dataTablesMetadataStatus(text);
  if (status.status !== "ok") return null;
  return status.file.tables.find((t) => t.name === tableName) ?? null;
}

/** Keeps the count in dataTables.json so the editor hover can show it without calling CPQ. */
async function saveRowCount(envPath: string, tableName: string, count: number, output: vscode.OutputChannel): Promise<void> {
  const path = join(envPath, "metadata", "dataTables.json");
  try {
    const file = parseDataTablesJson(readFileSync(path, "utf8"));
    if (file === null) {
      log(output, `Row count for ${tableName} not saved: ${path} is not valid`);
      return;
    }
    await writeTextFile(path, `${JSON.stringify(withRowCount(file, tableName, count, new Date().toISOString()), null, 2)}\n`);
  } catch (error) {
    log(output, `Could not save the row count for ${tableName} to ${path}`, error);
  }
}

export async function openDataTableCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  args: OpenDataTableArgs,
): Promise<void> {
  const table = loadTable(args.envPath, args.tableName, output);
  if (table === null) {
    void vscode.window.showWarningMessage(
      `Data table "${args.tableName}" was not found in metadata/dataTables.json. Fetch data tables metadata first.`,
    );
    return;
  }

  const model = dataTableDetailViewModel(table);
  const panel = vscode.window.createWebviewPanel(
    "argano.bml.dataTable",
    `Data table: ${model.name}`,
    vscode.ViewColumn.Beside,
    { enableScripts: true },
  );
  panel.webview.html = dataTableHtml({
    model,
    nonce: randomBytes(16).toString("hex"),
    cspSource: panel.webview.cspSource,
  });

  panel.webview.onDidReceiveMessage(async (message: { type?: string }) => {
    if (message.type !== "refreshRowCount") return;
    const selected = service.findEnvironment(args.customer, args.environmentName);
    if (selected === null) {
      void panel.webview.postMessage({ type: "rowCountError", message: "Environment is no longer configured." });
      return;
    }
    try {
      const password = await resolvePassword(service, selected);
      if (password === null) {
        void panel.webview.postMessage({ type: "rowCountError", message: "Password required to load row count." });
        return;
      }
      const count = await fetchDataTableRowCount(selected.environment, password, args.tableName);
      void panel.webview.postMessage({ type: "rowCount", count });
      await saveRowCount(args.envPath, args.tableName, count, output);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      log(output, `Row count for ${args.tableName} failed`, error);
      void panel.webview.postMessage({ type: "rowCountError", message: text });
    }
  });
}
