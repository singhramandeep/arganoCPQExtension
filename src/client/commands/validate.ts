// "BML: Validate on CPQ Server" - zips the selected .bml + -meta.json and posts to /rest/v19/adminMeta/actions/validate.

import * as vscode from "vscode";
import { cpqRelativePath, parseValidationLog } from "../../shared/validate.ts";
import type { ValidationResult } from "../../shared/validate.ts";
import { createZip, extractZip } from "../../shared/zip.ts";
import type { ZipFileEntry } from "../../shared/zip.ts";
import { validateAdminMeta } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, metaPathOf, readTextFile } from "../files.ts";
import type { ValidationTracker } from "../validation-tracker.ts";
import { pickEnvironment, resolvePassword } from "./download.ts";
import type { SelectedEnvironment } from "./download.ts";

export const SHOW_VALIDATION_OUTPUT_CMD = "argano.bml.showValidationOutput";
const PASS_BADGE_TIMEOUT_MS = 10_000;

export class ValidationStatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;
  private activePath: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
  }

  showPass(filePath: string, envName: string): void {
    this.clearTimer();
    this.activePath = filePath;
    this.item.text = `$(check) BML Validated (${envName})`;
    this.item.tooltip = "CPQ server validation passed. Click to open Argano BML output.";
    this.item.backgroundColor = undefined;
    this.item.command = SHOW_VALIDATION_OUTPUT_CMD;
    this.item.show();
    this.timer = setTimeout(() => this.clear(), PASS_BADGE_TIMEOUT_MS);
  }

  showFail(filePath: string, envName: string, hasLineErrors: boolean): void {
    this.clearTimer();
    this.activePath = filePath;
    this.item.text = `$(error) BML Validation Failed (${envName})`;
    this.item.tooltip = hasLineErrors
      ? "CPQ server validation failed. Click to open Problems."
      : "CPQ server validation failed. Click to open Argano BML output.";
    this.item.backgroundColor = new vscode.ThemeColor("statusBarItem.errorBackground");
    this.item.command = hasLineErrors ? "workbench.actions.view.problems" : SHOW_VALIDATION_OUTPUT_CMD;
    this.item.show();
  }

  clearFor(filePath: string): void {
    if (this.activePath === filePath) this.clear();
  }

  clear(): void {
    this.clearTimer();
    this.activePath = null;
    this.item.hide();
  }

  dispose(): void {
    this.clearTimer();
    this.item.dispose();
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }
}

async function readLiveOrDiskText(filePath: string): Promise<string | null> {
  const openDoc = vscode.workspace.textDocuments.find((doc) => doc.uri.fsPath === filePath);
  if (openDoc !== undefined) return openDoc.getText();
  return readTextFile(filePath);
}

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

function notifyValidationResult(
  result: ValidationResult,
  label: string,
  envName: string,
  uri: vscode.Uri,
  output: vscode.OutputChannel,
  statusBar: ValidationStatusBar,
): void {
  if (result.valid) {
    statusBar.showPass(uri.fsPath, envName);
    void vscode.window.showInformationMessage(`BML validation passed on ${label}.`, "Show Log").then((choice) => {
      if (choice === "Show Log") output.show(true);
    });
    return;
  }
  const hasLineErrors = result.errors.some((e) => e.line !== null);
  statusBar.showFail(uri.fsPath, envName, hasLineErrors);
  if (hasLineErrors) {
    void vscode.commands.executeCommand("workbench.actions.view.problems");
  } else {
    output.show(true);
  }
  const firstError = result.errors[0]?.message ?? "Validation failed.";
  void vscode.window.showErrorMessage(`BML validation failed on ${label}: ${firstError}`, "Show Problems", "Show Output").then((choice) => {
    if (choice === "Show Problems") void vscode.commands.executeCommand("workbench.actions.view.problems");
    else if (choice === "Show Output") output.show(true);
  });
}

export async function validateBmlCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  diagnostics: vscode.DiagnosticCollection,
  statusBar: ValidationStatusBar,
  tracker: ValidationTracker,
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

  const bmlText = await readLiveOrDiskText(uri.fsPath);
  if (bmlText === null) {
    void vscode.window.showErrorMessage(`Could not read ${uri.fsPath}.`);
    return;
  }
  const entries: ZipFileEntry[] = [{ path: relBml, data: new TextEncoder().encode(bmlText) }];
  const metaText = await readLiveOrDiskText(metaPathOf(uri.fsPath));
  if (metaText !== null) {
    entries.push({ path: metaPathOf(relBml), data: new TextEncoder().encode(metaText) });
  }

  diagnostics.delete(uri);
  statusBar.clearFor(uri.fsPath);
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
    await tracker.recordValidated(uri.fsPath, bmlText, metaText, selected.environment.name, result.valid);
    notifyValidationResult(result, label, selected.environment.name, uri, output, statusBar);
  } catch (error) {
    log(output, `CPQ validation on ${label} failed`, error);
    statusBar.showFail(uri.fsPath, selected.environment.name, false);
    output.show(true);
    void vscode.window.showErrorMessage(`Validation failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function validateAllDirtyCommand(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  diagnostics: vscode.DiagnosticCollection,
  statusBar: ValidationStatusBar,
  tracker: ValidationTracker,
): Promise<void> {
  const dirty = await tracker.trackedDirtyFiles();
  if (dirty.length === 0) {
    void vscode.window.showInformationMessage("No modified or failed BML files to validate.");
    return;
  }

  let passed = 0;
  let failed = 0;
  const passwords = new Map<string, string>();

  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Validating ${dirty.length} modified BML file(s)...`, cancellable: true },
    async (progress, token) => {
      for (let i = 0; i < dirty.length; i++) {
        if (token.isCancellationRequested) break;
        const { bmlPath } = dirty[i];
        const relBml = cpqRelativePath(bmlPath);
        if (relBml === null) continue;

        const selected = await resolveEnvironment(service, bmlPath);
        if (selected === null) continue;
        const envKey = `${selected.customer}/${selected.environment.name}`;
        let password = passwords.get(envKey);
        if (password === undefined) {
          const resolved = await resolvePassword(service, selected);
          if (resolved === null) continue;
          password = resolved;
          passwords.set(envKey, password);
        }

        const bmlText = await readLiveOrDiskText(bmlPath);
        if (bmlText === null) continue;
        const entries: ZipFileEntry[] = [{ path: relBml, data: new TextEncoder().encode(bmlText) }];
        const metaText = await readLiveOrDiskText(metaPathOf(bmlPath));
        if (metaText !== null) entries.push({ path: metaPathOf(relBml), data: new TextEncoder().encode(metaText) });

        progress.report({ message: `${i + 1}/${dirty.length}: ${relBml}` });
        const uri = vscode.Uri.file(bmlPath);
        try {
          const controller = new AbortController();
          token.onCancellationRequested(() => controller.abort());
          const responseZip = await validateAdminMeta(selected.environment, password, createZip(entries), controller.signal);
          const logFiles = extractZip(responseZip);
          const combinedLog = logFiles.map((f) => `--- ${f.path} ---\n${new TextDecoder().decode(f.data)}`).join("\n\n");
          const result = parseValidationLog(combinedLog);

          log(output, `CPQ Batch Validation (${envKey}) for ${relBml}:\n${combinedLog}`);
          publishDiagnostics(diagnostics, uri, result.errors);
          await tracker.recordValidated(bmlPath, bmlText, metaText, selected.environment.name, result.valid);
          if (result.valid) passed++;
          else failed++;
        } catch (error) {
          failed++;
          log(output, `CPQ Batch Validation (${envKey}) failed for ${relBml}`, error);
        }
      }
    },
  );

  statusBar.clear();
  if (failed === 0) {
    void vscode.window.showInformationMessage(`Validated ${passed} modified BML file(s): all passed.`);
  } else {
    output.show(true);
    void vscode.window.showWarningMessage(`Validated ${passed + failed} modified BML file(s): ${passed} passed, ${failed} failed.`);
  }
}
