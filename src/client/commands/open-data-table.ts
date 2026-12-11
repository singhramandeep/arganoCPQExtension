// Opens a webview for one Data table: schema from metadata/dataTables.json, row count on demand.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { parseDataTablesJson } from "../../shared/data-tables.ts";
import { dataTableDetailViewModel } from "../../shared/data-tables-explorer.ts";
import { fetchDataTableRowCount } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { dataTableHtml } from "../webviews/data-table-html.ts";
import { resolvePassword } from "./download.ts";
import type { SelectedEnvironment } from "./download.ts";

export interface OpenDataTableArgs {
  customer: string;
  environmentName: string;
  envPath: string;
  tableName: string;
}

function loadTable(envPath: string, tableName: string) {
  const path = join(envPath, "metadata", "dataTables.json");
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return null;
  }
  const file = parseDataTablesJson(text);
  if (file === null) return null;
  return file.tables.find((t) => t.name === tableName) ?? null;
}

function resolveSelected(service: EnvironmentService, args: OpenDataTableArgs): SelectedEnvironment | null {
  const customer = service.customers().find((c) => c.name === args.customer);
  const environment = customer?.environments.find((e) => e.name === args.environmentName);
  if (customer === undefined || environment === undefined) return null;
  return { customer: customer.name, environment };
}

export async function openDataTableCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  args: OpenDataTableArgs,
): Promise<void> {
  const table = loadTable(args.envPath, args.tableName);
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
    const selected = resolveSelected(service, args);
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
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      log(output, `Row count for ${args.tableName} failed`, error);
      void panel.webview.postMessage({ type: "rowCountError", message: text });
    }
  });
}
