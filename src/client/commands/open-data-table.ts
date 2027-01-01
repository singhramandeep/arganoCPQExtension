// Opens a webview for one Data table: schema from metadata/dataTables.json, script usage, and Reanalyze table on demand.

import { join, relative } from "node:path";
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { placeFor } from "../../shared/environment-tags.ts";
import { dataTableDetailViewModel } from "../../shared/data-tables-explorer.ts";
import { withTook } from "../../shared/elapsed.ts";
import { csvToXlsx } from "../../shared/xlsx-writer.ts";
import { onPage } from "../action-scope.ts";
import { exportDataTableCsv } from "../cpq-api.ts";
import { loadDataTableUsage } from "../data-table-usage-store.ts";
import { showErrorMessage, showSaveDialog, showWarningMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { withElapsed } from "../progress.ts";
import { openScriptAtLine } from "../open-script.ts";
import { dataTableHtml } from "../webviews/data-table-html.ts";
import { savedTables } from "../environment-metadata.ts";
import { resolvePassword } from "../choose-environment.ts";
import { reanalyzeTable } from "./reanalyze-table.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";

export interface OpenDataTableArgs {
  customer: string;
  environmentName: string;
  envPath: string;
  tableName: string;
}

function loadTable(envPath: string, tableName: string, output: vscode.OutputChannel) {
  const status = savedTables(envPath, output);
  if (status.status !== "ok") return null;
  const table = status.file.tables.find((t) => t.name === tableName);
  return table === undefined ? null : { ...table, columnsAt: table.columnsAt ?? status.file.fetchedAt };
}

interface DataTableWebviewMessage {
  type?: string;
  relativePath?: string;
  line?: number;
}

async function exportTable(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  args: OpenDataTableArgs,
  format: "csv" | "xlsx",
): Promise<void> {
  const selected = service.findEnvironment(args.customer, args.environmentName);
  if (selected === null) {
    void showErrorMessage("Environment is no longer configured.");
    return;
  }
  const password = await resolvePassword(service, selected);
  if (password === null) return;

  const defaultUri = vscode.Uri.file(join(args.envPath, "exports", `${args.tableName}.${format}`));
  const targetUri = await showSaveDialog({
    defaultUri,
    filters: format === "csv" ? { CSV: ["csv"] } : { Excel: ["xlsx"] },
    saveLabel: format === "csv" ? "Save CSV" : "Save Excel",
  });
  if (targetUri === undefined) return;

  const startedAt = Date.now();
  try {
    const csvText = await withElapsed(
      { location: vscode.ProgressLocation.Notification, title: `Exporting ${args.tableName}`, cancellable: true },
      async (progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => controller.abort());
        return exportDataTableCsv(selected.environment, password, args.tableName, (m) => progress.report({ message: m }), controller.signal);
      },
    );

    if (format === "xlsx") {
      await vscode.workspace.fs.writeFile(targetUri, csvToXlsx(csvText, args.tableName));
      void vscode.window.showInformationMessage(withTook(`Saved ${args.tableName} to ${targetUri.fsPath}.`, startedAt));
    } else {
      await vscode.workspace.fs.writeFile(targetUri, new TextEncoder().encode(csvText));
      const action = await vscode.window.showInformationMessage(
        withTook(`Saved ${args.tableName} CSV to ${targetUri.fsPath}.`, startedAt),
        "Convert to Excel (.xlsx)",
      );
      if (action === "Convert to Excel (.xlsx)") {
        const xlsxPath = targetUri.fsPath.replace(/\.csv$/i, "") + ".xlsx";
        await vscode.workspace.fs.writeFile(vscode.Uri.file(xlsxPath), csvToXlsx(csvText, args.tableName));
        void vscode.window.showInformationMessage(`Converted to Excel: ${xlsxPath}`);
      }
    }
  } catch (error) {
    log(output, `Export of ${args.tableName} failed`, error);
    void showErrorMessage(`Export failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Draws an open page again, when it is about this environment. */
const openPages = new Set<(envRoot: string, hasNewTables: boolean) => void>();

/** After a fetch, which can have changed any table of the environment, or only the scripts that use them. */
export function refreshDataTablePages(envRoot: string, hasNewTables: boolean): void {
  for (const refresh of openPages) refresh(envRoot, hasNewTables);
}

export async function openDataTableCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  args: OpenDataTableArgs,
  onReanalyzed?: () => void,
): Promise<void> {
  const table = loadTable(args.envPath, args.tableName, output);
  if (table === null) {
    void showWarningMessage(
      `Data table "${args.tableName}" was not found in metadata/dataTables.json. Fetch data tables metadata first.`,
    );
    return;
  }

  const panel = vscode.window.createWebviewPanel(
    "argano.bml.dataTable",
    `Data table: ${table.name}`,
    vscode.ViewColumn.Beside,
    PAGE_OPTIONS,
  );

  const processes = () => service.selectedProcessesIn(args.envPath);
  let old: string[] = [];
  let closed = false;
  const render = () => {
    const saved = loadTable(args.envPath, args.tableName, output);
    const model = dataTableDetailViewModel(saved ?? table, loadDataTableUsage(args.envPath, output, processes()));
    const environment = service.findEnvironment(args.customer, args.environmentName)?.environment;
    panel.webview.html = dataTableHtml({
      model,
      old,
      // A damaged or missing file says nothing about this table.
      isGone: saved === null && savedTables(args.envPath).status === "ok",
      place: environment === undefined ? null : placeFor(args.customer, environment),
      nonce: randomBytes(16).toString("hex"),
      cspSource: panel.webview.cspSource,
    });
  };
  render();
  const refresh = (envRoot: string, hasNewTables: boolean): void => {
    if (relative(envRoot, args.envPath) !== "") return;
    if (hasNewTables) old = [];
    render();
  };
  openPages.add(refresh);
  const settingChanges = vscode.workspace.onDidChangeConfiguration((event) => event.affectsConfiguration("argano.bml.customers") && render());
  panel.onDidDispose(() => {
    closed = true;
    openPages.delete(refresh);
    settingChanges.dispose();
  });

  panel.webview.onDidReceiveMessage(onPage("dataTable", async (message: DataTableWebviewMessage) => {
    if (message.type === "openScript" && typeof message.relativePath === "string") {
      await openScriptAtLine(args.envPath, message.relativePath, typeof message.line === "number" ? message.line : 1, output);
      return;
    }
    if (message.type === "reanalyze") {
      try {
        const selected = service.findEnvironment(args.customer, args.environmentName);
        const password = selected === null ? null : await resolvePassword(service, selected);
        old = await reanalyzeTable(output, args, { selected, password, processes: processes() });
      } catch (error) {
        log(output, `Reanalyze table ${args.tableName} failed`, error);
        void showErrorMessage(`Could not reanalyze ${args.tableName}: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (!closed) render();
      onReanalyzed?.();
      return;
    }
    if (message.type === "exportCsv") {
      await exportTable(service, output, args, "csv");
      return;
    }
    if (message.type === "exportXlsx") {
      await exportTable(service, output, args, "xlsx");
      return;
    }
  }));
}
