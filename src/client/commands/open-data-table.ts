// Opens a webview for one Data table: schema from metadata/dataTables.json, script usage, and row count on demand.

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { parseDataTablesJson, withRowCount } from "../../shared/data-tables.ts";
import { dataTableDetailViewModel, dataTablesMetadataStatus } from "../../shared/data-tables-explorer.ts";
import { normalizePath } from "../../shared/pathing.ts";
import { fetchDataTableRowCount } from "../cpq-api.ts";
import { loadDataTableUsage, scanAndSaveDataTableUsage } from "../data-table-usage-store.ts";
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

async function openScriptAtLine(envPath: string, relativePath: string, line: number, output: vscode.OutputChannel): Promise<void> {
  const root = normalizePath(resolve(envPath));
  const target = normalizePath(resolve(envPath, relativePath));
  if (!target.startsWith(`${root}/`)) {
    log(output, `Refused to open path outside environment: ${relativePath}`);
    return;
  }
  try {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(resolve(envPath, relativePath)));
    const editor = await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One });
    const zeroLine = Math.max(0, Math.min(line - 1, doc.lineCount - 1));
    const pos = new vscode.Position(zeroLine, 0);
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
  } catch (error) {
    log(output, `Could not open script ${relativePath}`, error);
  }
}

interface DataTableWebviewMessage {
  type?: string;
  relativePath?: string;
  line?: number;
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

  const panel = vscode.window.createWebviewPanel(
    "argano.bml.dataTable",
    `Data table: ${table.name}`,
    vscode.ViewColumn.Beside,
    { enableScripts: true },
  );

  const render = (usageFile = loadDataTableUsage(args.envPath, output)) => {
    const model = dataTableDetailViewModel(table, usageFile);
    panel.webview.html = dataTableHtml({
      model,
      nonce: randomBytes(16).toString("hex"),
      cspSource: panel.webview.cspSource,
    });
  };
  render();

  panel.webview.onDidReceiveMessage(async (message: DataTableWebviewMessage) => {
    if (message.type === "openScript" && typeof message.relativePath === "string") {
      await openScriptAtLine(args.envPath, message.relativePath, typeof message.line === "number" ? message.line : 1, output);
      return;
    }
    if (message.type === "refreshUsage") {
      try {
        const fresh = await scanAndSaveDataTableUsage(args.envPath, output, true);
        render(fresh);
      } catch (error) {
        log(output, `Data table usage refresh failed for ${args.tableName}`, error);
        render();
      }
      return;
    }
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
