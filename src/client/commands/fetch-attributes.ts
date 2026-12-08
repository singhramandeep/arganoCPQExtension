// "BML: Fetch Commerce Attributes" - downloads and parses transaction & line attributes for each configured commerce process.

import { join } from "node:path";
import * as vscode from "vscode";
import { buildProcessAttributes } from "../../shared/attributes.ts";
import { commerceProcessesOf, environmentFolderName } from "../../shared/environments.ts";
import { fetchCommerceAttributes } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, writeTextFile } from "../files.ts";
import { pickEnvironment, resolvePassword } from "./download.ts";
import type { SelectedEnvironment } from "./download.ts";

export async function fetchCommerceAttributesCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected?: SelectedEnvironment,
): Promise<void> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspace === undefined) {
    void vscode.window.showErrorMessage("Open a workspace folder first; attribute metadata is saved inside it.");
    return;
  }
  const selected = preselected ?? (await pickEnvironment(service));
  if (selected === null) return;
  const password = await resolvePassword(service, selected);
  if (password === null) return;

  const processes = commerceProcessesOf(selected.environment);
  const label = `${selected.customer} / ${selected.environment.name}`;
  const envRoot = join(workspace, environmentFolderName(selected.customer), environmentFolderName(selected.environment.name));

  try {
    const summary = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Fetching commerce attributes from ${label}...`, cancellable: true },
      async (progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => controller.abort());
        const parts: string[] = [];

        for (const proc of processes) {
          progress.report({ message: `${proc.processVarName}: fetching ${proc.transactionVarName}...` });
          const rawHeader = await fetchCommerceAttributes(selected.environment, password, proc.processVarName, proc.transactionVarName, controller.signal);
          progress.report({ message: `${proc.processVarName}: fetching ${proc.transactionLineVarName}...` });
          const rawLine = await fetchCommerceAttributes(selected.environment, password, proc.processVarName, proc.transactionLineVarName, controller.signal);

          const parsed = buildProcessAttributes(proc.processVarName, proc.transactionVarName, proc.transactionLineVarName, rawHeader, rawLine);
          const outPath = join(envRoot, "metadata", environmentFolderName(proc.processVarName), "attributes.json");
          await writeTextFile(outPath, `${JSON.stringify(parsed, null, 2)}\n`);
          parts.push(`${proc.processVarName} (${parsed.transaction.length} header, ${parsed.transactionLine.length} line)`);
        }
        return parts.join(", ");
      },
    );
    log(output, `Fetched commerce attributes from ${label}: ${summary}`);
    void vscode.window.showInformationMessage(`Saved commerce attributes for ${label}: ${summary}.`);
  } catch (error) {
    log(output, `Fetch commerce attributes from ${label} failed`, error);
    void vscode.window.showErrorMessage(`Fetch failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
