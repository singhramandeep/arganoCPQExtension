// "BML: Validate on CPQ Server" - zips the selected .bml + -meta.json and posts to /rest/v19/adminMeta/actions/validate.

import * as vscode from "vscode";
import { cpqRelativePath, parseValidationLog } from "../../shared/validate.ts";
import { createZip, extractZip } from "../../shared/zip.ts";
import type { ZipFileEntry } from "../../shared/zip.ts";
import { validateAdminMeta } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, metaPathOf, readTextFile } from "../files.ts";
import { pickEnvironment, resolvePassword } from "./download.ts";
import type { SelectedEnvironment } from "./download.ts";

function resolveTargetUri(arg?: vscode.Uri): vscode.Uri | null {
  if (arg instanceof vscode.Uri && arg.fsPath.endsWith(".bml")) return arg;
  const active = vscode.window.activeTextEditor?.document.uri;
  return active !== undefined && active.fsPath.endsWith(".bml") ? active : null;
}

async function resolveEnvironment(service: EnvironmentService, bmlPath: string): Promise<SelectedEnvironment | null> {
  const detected = service.detect(bmlPath);
  if (detected !== null) return { customer: detected.customer.name, environment: detected.environment };
  return pickEnvironment(service);
}

function publishDiagnostics(
  collection: vscode.DiagnosticCollection,
  uri: vscode.Uri,
  errors: readonly { line: number | null; message: string }[],
): void {
  if (errors.length === 0) {
    collection.delete(uri);
    return;
  }
  const items = errors.map((e) => {
    const lineIndex = e.line !== null && e.line > 0 ? e.line - 1 : 0;
    const range = new vscode.Range(lineIndex, 0, lineIndex, 200);
    const diag = new vscode.Diagnostic(range, e.message, vscode.DiagnosticSeverity.Error);
    diag.source = "CPQ Server Validate";
    return diag;
  });
  collection.set(uri, items);
}

export async function validateBmlCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  diagnostics: vscode.DiagnosticCollection,
  targetArg?: vscode.Uri,
): Promise<void> {
  const uri = resolveTargetUri(targetArg);
  if (uri === null) {
    void vscode.window.showWarningMessage("Open or select a .bml file to validate on the CPQ server.");
    return;
  }
  const relBml = cpqRelativePath(uri.fsPath);
  if (relBml === null) {
    void vscode.window.showErrorMessage("This .bml file must be inside a CPQ folder layout (developerTools/ or commerceAndDocuments/) to validate on the server.");
    return;
  }

  const selected = await resolveEnvironment(service, uri.fsPath);
  if (selected === null) return;
  const password = await resolvePassword(service, selected);
  if (password === null) return;

  const bmlText = await readTextFile(uri.fsPath);
  if (bmlText === null) {
    void vscode.window.showErrorMessage(`Could not read ${uri.fsPath}.`);
    return;
  }
  const entries: ZipFileEntry[] = [{ path: relBml, data: new TextEncoder().encode(bmlText) }];
  const metaText = await readTextFile(metaPathOf(uri.fsPath));
  if (metaText !== null) {
    entries.push({ path: metaPathOf(relBml), data: new TextEncoder().encode(metaText) });
  }

  const label = `${selected.customer} / ${selected.environment.name}`;
  try {
    const responseZip = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Validating ${relBml} on ${label}...`, cancellable: true },
      async (_progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => controller.abort());
        return validateAdminMeta(selected.environment, password, createZip(entries), controller.signal);
      },
    );

    const logFiles = extractZip(responseZip);
    const combinedLog = logFiles.map((f) => `--- ${f.path} ---\n${new TextDecoder().decode(f.data)}`).join("\n\n");
    const result = parseValidationLog(combinedLog);

    log(output, `CPQ Validation (${label}) for ${relBml}:\n${combinedLog}`);
    publishDiagnostics(diagnostics, uri, result.errors);

    if (result.valid) {
      void vscode.window.showInformationMessage(`BML validation passed on ${label}.`);
    } else {
      output.show(true);
      const firstError = result.errors[0]?.message ?? "Validation failed.";
      void vscode.window.showErrorMessage(`BML validation failed on ${label}: ${firstError}`);
    }
  } catch (error) {
    log(output, `CPQ validation on ${label} failed`, error);
    output.show(true);
    void vscode.window.showErrorMessage(`Validation failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
