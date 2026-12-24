// "BML: Generate Data Tables Report" - writes metadata/data-tables-report.md and .pdf for an environment.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { parseDataTablesJson, withRowCount } from "../../shared/data-tables.ts";
import { computeMissingIndexes, lookupDataTableUsage } from "../../shared/data-table-usage.ts";
import {
  buildDataTablesReport,
  renderDataTablesReportMarkdown,
  renderDataTablesReportPdf,
} from "../../shared/data-tables-report.ts";
import { environmentFolderName } from "../../shared/environments.ts";
import { fetchDataTableRowCount } from "../cpq-api.ts";
import { loadDataTableUsage, scanAndSaveDataTableUsage } from "../data-table-usage-store.ts";
import { selectedProcessesOf } from "../../shared/selected-processes.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, writeTextFile } from "../files.ts";
import { resolvePassword, resolveSelectedEnvironment } from "./download.ts";

function formatLocalTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export async function generateDataTablesReportCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected?: unknown,
): Promise<void> {
  try {
    await runDataTablesReport(service, output, preselected);
  } catch (error) {
    log(output, "Data Tables Report failed", error);
    void vscode.window.showErrorMessage("Could not generate the Data Tables Report. See Output > Argano BML for details.");
  }
}

async function runDataTablesReport(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected?: unknown,
): Promise<void> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspace === undefined) {
    void vscode.window.showErrorMessage("Open a workspace folder first.");
    return;
  }
  const selected = await resolveSelectedEnvironment(service, output, preselected);
  if (selected === null) return;

  const label = `${selected.customer} / ${selected.environment.name}`;
  const envRoot = join(workspace, environmentFolderName(selected.customer), environmentFolderName(selected.environment.name));
  const dtPath = join(envRoot, "metadata", "dataTables.json");
  if (!existsSync(dtPath)) {
    void vscode.window.showWarningMessage(`No metadata/dataTables.json found for ${label}. Run 'BML: Fetch Data Tables Metadata' first.`);
    return;
  }

  let dtFile = parseDataTablesJson(readFileSync(dtPath, "utf8"));
  if (dtFile === null) {
    void vscode.window.showErrorMessage(`metadata/dataTables.json for ${label} could not be parsed.`);
    return;
  }

  let usageFile = loadDataTableUsage(envRoot, output, selectedProcessesOf(selected.environment));
  if (usageFile === null) {
    usageFile = await scanAndSaveDataTableUsage(envRoot, output, false, selectedProcessesOf(selected.environment));
  }

  const mode = await vscode.window.showQuickPick(
    [
      { label: "Use cached row counts only", id: "cached", description: "Fast, works offline" },
      { label: "Fetch live row counts for missing-index tables", id: "missing", description: "Calls CPQ only for tables with missing indexes" },
      { label: "Fetch live row counts for all tables", id: "all", description: `Calls CPQ for all ${dtFile.tables.length} tables` },
    ],
    { placeHolder: `Record counts for ${label} Data Tables Report` },
  );
  if (mode === undefined) return;

  if (mode.id !== "cached") {
    const password = await resolvePassword(service, selected);
    if (password !== null) {
      const targets = mode.id === "all"
        ? dtFile.tables
        : dtFile.tables.filter((t) => computeMissingIndexes(t, lookupDataTableUsage(usageFile, t.name)).length > 0);

      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Fetching row counts (${label})`, cancellable: true },
        async (progress, token) => {
          const controller = new AbortController();
          token.onCancellationRequested(() => controller.abort());
          for (let i = 0; i < targets.length; i++) {
            if (token.isCancellationRequested) break;
            const tbl = targets[i];
            progress.report({ message: `${tbl.name} (${i + 1}/${targets.length})` });
            try {
              const count = await fetchDataTableRowCount(selected.environment, password, tbl.name, controller.signal);
              dtFile = withRowCount(dtFile!, tbl.name, count, new Date().toISOString());
            } catch (error) {
              log(output, `Row count for ${tbl.name} failed`, error);
            }
          }
        },
      );
      await writeTextFile(dtPath, `${JSON.stringify(dtFile, null, 2)}\n`);
    }
  }

  const authorName = vscode.workspace.getConfiguration("argano.bml").get<string>("authorName", "");
  const report = buildDataTablesReport({
    environment: label,
    authorName,
    generatedAt: formatLocalTimestamp(new Date()),
    tables: dtFile.tables,
    usageFile,
  });

  const mdPath = join(envRoot, "metadata", "data-tables-report.md");
  const pdfPath = join(envRoot, "metadata", "data-tables-report.pdf");
  await writeTextFile(mdPath, renderDataTablesReportMarkdown(report));
  await vscode.workspace.fs.writeFile(vscode.Uri.file(pdfPath), renderDataTablesReportPdf(report));

  await vscode.commands.executeCommand("markdown.showPreview", vscode.Uri.file(mdPath));
  const action = await vscode.window.showInformationMessage(
    `Data Tables Report generated (${report.summary.missingIndexTables} missing-index, ${report.summary.unusedTables} unused, ${report.summary.undeployedTables} undeployed).`,
    "Open PDF",
  );
  if (action === "Open PDF") {
    void vscode.env.openExternal(vscode.Uri.file(pdfPath));
  }
}
