// "BML: Validate on CPQ Server" - zips the selected .bml + -meta.json and posts to /rest/v19/adminMeta/actions/validate.
// Save and Deploy reuse the same upload and log handling through runServerAction with their own copy.

import * as vscode from "vscode";
import { cpqRelativePath, formatValidationSummary, parseValidationLog } from "../../shared/validate.ts";
import type { ValidationResult } from "../../shared/validate.ts";
import { createZip, extractZip } from "../../shared/zip.ts";
import type { ZipFileEntry } from "../../shared/zip.ts";
import { postAdminMetaAction } from "../cpq-api.ts";
import type { AdminMetaAction } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, metaPathOf, readTextFile } from "../files.ts";
import type { ValidationTracker } from "../validation-tracker.ts";
import { pickEnvironment, resolvePassword } from "./download.ts";
import type { SelectedEnvironment } from "./download.ts";

export const SHOW_VALIDATION_OUTPUT_CMD = "argano.bml.showValidationOutput";
const PASS_BADGE_TIMEOUT_MS = 10_000;
const OUTSIDE_LAYOUT_MESSAGE = "This .bml file must be inside a CPQ folder layout (developerTools/ or commerceAndDocuments/) to send it to the server.";

/** Wording for one server action. Validate, Save and Deploy share the flow and differ only in these strings. */
export interface ActionCopy {
  logName: string;
  progress: string;
  passMessage: string;
  failMessage: string;
  statusPass: string;
  statusFail: string;
  errorPrefix: string;
}

export const VALIDATE_COPY: ActionCopy = {
  logName: "Validation",
  progress: "Validating",
  passMessage: "BML validation passed",
  failMessage: "BML validation failed",
  statusPass: "BML Validated",
  statusFail: "BML Validation Failed",
  errorPrefix: "Validation failed",
};

export const SAVE_COPY: ActionCopy = {
  logName: "Save",
  progress: "Saving",
  passMessage: "BML save passed",
  failMessage: "BML save failed",
  statusPass: "BML Saved",
  statusFail: "BML Save Failed",
  errorPrefix: "Save failed",
};

export const DEPLOY_COPY: ActionCopy = {
  logName: "Deploy",
  progress: "Deploying",
  passMessage: "BML deploy passed",
  failMessage: "BML deploy failed",
  statusPass: "BML Deployed",
  statusFail: "BML Deploy Failed",
  errorPrefix: "Deploy failed",
};

/** Everything a server action needs from the extension. */
export interface ServerActionDeps {
  service: EnvironmentService;
  output: vscode.OutputChannel;
  diagnostics: vscode.DiagnosticCollection;
  statusBar: ValidationStatusBar;
  tracker: ValidationTracker;
}

export interface ServerTarget {
  uri: vscode.Uri;
  selected: SelectedEnvironment;
  password: string;
}

export class ValidationStatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;
  private activePath: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
  }

  showPass(filePath: string, envName: string, title: string): void {
    this.clearTimer();
    this.activePath = filePath;
    this.item.text = `$(check) ${title} (${envName})`;
    this.item.tooltip = "CPQ server check passed. Click to open Argano BML output.";
    this.item.backgroundColor = undefined;
    this.item.command = SHOW_VALIDATION_OUTPUT_CMD;
    this.item.show();
    this.timer = setTimeout(() => this.clear(), PASS_BADGE_TIMEOUT_MS);
  }

  showFail(filePath: string, envName: string, hasLineErrors: boolean, title: string): void {
    this.clearTimer();
    this.activePath = filePath;
    this.item.text = `$(error) ${title} (${envName})`;
    this.item.tooltip = hasLineErrors
      ? "CPQ server check failed. Click to open Problems."
      : "CPQ server check failed. Click to open Argano BML output.";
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

export async function readLiveOrDiskText(filePath: string): Promise<string | null> {
  const openDoc = vscode.workspace.textDocuments.find((doc) => doc.uri.fsPath === filePath);
  if (openDoc !== undefined) return openDoc.getText();
  return readTextFile(filePath);
}

export function resolveTargetUri(arg?: vscode.Uri): vscode.Uri | null {
  if (arg instanceof vscode.Uri && arg.fsPath.endsWith(".bml")) return arg;
  const active = vscode.window.activeTextEditor?.document.uri;
  return active !== undefined && active.fsPath.endsWith(".bml") ? active : null;
}

export async function resolveEnvironment(service: EnvironmentService, bmlPath: string): Promise<SelectedEnvironment | null> {
  const detected = service.detect(bmlPath);
  if (detected !== null) return { customer: detected.customer.name, environment: detected.environment };
  return pickEnvironment(service);
}

/** Picks the .bml file, the customer environment and the password. Returns null (after telling the user why) if any is missing. */
export async function resolveServerTarget(service: EnvironmentService, targetArg?: vscode.Uri): Promise<ServerTarget | null> {
  const uri = resolveTargetUri(targetArg);
  if (uri === null) {
    void vscode.window.showWarningMessage("Open or select a .bml file to send to the CPQ server.");
    return null;
  }
  if (cpqRelativePath(uri.fsPath) === null) {
    void vscode.window.showErrorMessage(OUTSIDE_LAYOUT_MESSAGE);
    return null;
  }
  const selected = await resolveEnvironment(service, uri.fsPath);
  if (selected === null) return null;
  const password = await resolvePassword(service, selected);
  if (password === null) return null;
  return { uri, selected, password };
}

export function publishDiagnostics(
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

export function notifyValidationResult(
  result: ValidationResult,
  label: string,
  envName: string,
  uri: vscode.Uri,
  output: vscode.OutputChannel,
  statusBar: ValidationStatusBar,
  copy: ActionCopy,
): void {
  if (result.valid) {
    statusBar.showPass(uri.fsPath, envName, copy.statusPass);
    void vscode.window.showInformationMessage(`${copy.passMessage} on ${label}.`, "Show Log").then((choice) => {
      if (choice === "Show Log") output.show(true);
    });
    return;
  }
  const hasLineErrors = result.errors.some((e) => e.line !== null);
  statusBar.showFail(uri.fsPath, envName, hasLineErrors, copy.statusFail);
  if (hasLineErrors) {
    void vscode.commands.executeCommand("workbench.actions.view.problems");
  } else {
    output.show(true);
  }
  const firstError = result.errors[0]?.message ?? "Check failed.";
  void vscode.window.showErrorMessage(`${copy.failMessage} on ${label}: ${firstError}`, "Show Problems", "Show Output").then((choice) => {
    if (choice === "Show Problems") void vscode.commands.executeCommand("workbench.actions.view.problems");
    else if (choice === "Show Output") output.show(true);
  });
}

export interface ScriptUpload {
  bmlText: string;
  metaText: string | null;
  zip: Uint8Array;
}

/** Zips a script and its sibling -meta.json, using unsaved editor text when the file is open. */
export async function buildScriptUpload(bmlPath: string, relBml: string): Promise<ScriptUpload | null> {
  const bmlText = await readLiveOrDiskText(bmlPath);
  if (bmlText === null) return null;
  const metaText = await readLiveOrDiskText(metaPathOf(bmlPath));
  const entries: ZipFileEntry[] = [{ path: relBml, data: new TextEncoder().encode(bmlText) }];
  if (metaText !== null) entries.push({ path: metaPathOf(relBml), data: new TextEncoder().encode(metaText) });
  return { bmlText, metaText, zip: createZip(entries) };
}

/** Joins the log files from the server's response zip into one text, each under a header with its file name. */
export function combinedLogOf(responseZip: Uint8Array): string {
  return extractZip(responseZip)
    .map((f) => `--- ${f.path} ---\n${new TextDecoder().decode(f.data)}`)
    .join("\n\n");
}

/** Sends one script to the server with the given action, then shows the result and records the file's status. */
export async function runServerAction(
  action: AdminMetaAction,
  copy: ActionCopy,
  target: ServerTarget,
  deps: ServerActionDeps,
): Promise<void> {
  const { uri, selected, password } = target;
  const relBml = cpqRelativePath(uri.fsPath);
  if (relBml === null) {
    void vscode.window.showErrorMessage(OUTSIDE_LAYOUT_MESSAGE);
    return;
  }
  const upload = await buildScriptUpload(uri.fsPath, relBml);
  if (upload === null) {
    void vscode.window.showErrorMessage(`Could not read ${uri.fsPath}.`);
    return;
  }

  deps.diagnostics.delete(uri);
  deps.statusBar.clearFor(uri.fsPath);
  const label = `${selected.customer} / ${selected.environment.name}`;
  try {
    const responseZip = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `${copy.progress} ${relBml} on ${label}...`, cancellable: true },
      async (_progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => controller.abort());
        return postAdminMetaAction(action, selected.environment, password, upload.zip, controller.signal);
      },
    );
    const combinedLog = combinedLogOf(responseZip);
    const result = parseValidationLog(combinedLog);

    log(deps.output, formatValidationSummary(relBml, label, result));
    deps.output.show(true);
    publishDiagnostics(deps.diagnostics, uri, result.errors);
    await deps.tracker.recordValidated(uri.fsPath, upload.bmlText, upload.metaText, selected.environment.name, result.valid);
    notifyValidationResult(result, label, selected.environment.name, uri, deps.output, deps.statusBar, copy);
  } catch (error) {
    log(deps.output, `CPQ ${copy.logName} on ${label} failed`, error);
    deps.statusBar.showFail(uri.fsPath, selected.environment.name, false, copy.statusFail);
    deps.output.show(true);
    void vscode.window.showErrorMessage(`${copy.errorPrefix}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function validateBmlCommand(deps: ServerActionDeps, targetArg?: vscode.Uri): Promise<void> {
  const target = await resolveServerTarget(deps.service, targetArg);
  if (target === null) return;
  await runServerAction("validate", VALIDATE_COPY, target, deps);
}

/** Shows prominent Validate, Save, and Deploy buttons in the status bar whenever a .bml editor is active. */
export function registerServerActionButtons(context: vscode.ExtensionContext): void {
  const buttons: vscode.StatusBarItem[] = [
    createActionButton("$(verified) Validate", "Validate on CPQ Server (Ctrl+Alt+V)", "argano.bml.validateOnServer", 99),
    createActionButton("$(cloud-upload) Save", "Save to CPQ Server (Ctrl+Alt+S)", "argano.bml.saveToServer", 98),
    createActionButton("$(rocket) Deploy", "Deploy to CPQ Server (Ctrl+Alt+D)", "argano.bml.deployToServer", 97),
  ];
  const update = (editor: vscode.TextEditor | undefined): void => {
    const show = editor?.document.languageId === "bml";
    for (const btn of buttons) {
      if (show) btn.show();
      else btn.hide();
    }
  };
  update(vscode.window.activeTextEditor);
  context.subscriptions.push(...buttons, vscode.window.onDidChangeActiveTextEditor(update));
}

function createActionButton(text: string, tooltip: string, command: string, priority: number): vscode.StatusBarItem {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, priority);
  item.text = text;
  item.tooltip = tooltip;
  item.command = command;
  return item;
}

/** Silently validates a .bml file on non-prod when autoValidateOnChange is enabled and a password is stored. */
export async function autoValidateBmlFile(deps: ServerActionDeps, uri: vscode.Uri): Promise<void> {
  if (!vscode.workspace.getConfiguration("argano.bml").get<boolean>("autoValidateOnChange", true)) return;
  if (cpqRelativePath(uri.fsPath) === null) return;
  const selected = await resolveEnvironment(deps.service, uri.fsPath);
  if (selected === null || selected.environment.type === "prod") return;
  const password = await deps.service.getPassword(selected.customer, selected.environment.name);
  if (password === undefined || password === "") return;
  await runServerAction("validate", VALIDATE_COPY, { uri, selected, password }, deps);
}

export async function validateAllDirtyCommand(deps: ServerActionDeps): Promise<void> {
  const dirty = await deps.tracker.trackedDirtyFiles();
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

        const selected = await resolveEnvironment(deps.service, bmlPath);
        if (selected === null) continue;
        const envKey = `${selected.customer}/${selected.environment.name}`;
        let password = passwords.get(envKey);
        if (password === undefined) {
          const resolved = await resolvePassword(deps.service, selected);
          if (resolved === null) continue;
          password = resolved;
          passwords.set(envKey, password);
        }

        const upload = await buildScriptUpload(bmlPath, relBml);
        if (upload === null) continue;

        progress.report({ message: `${i + 1}/${dirty.length}: ${relBml}` });
        const uri = vscode.Uri.file(bmlPath);
        try {
          const controller = new AbortController();
          token.onCancellationRequested(() => controller.abort());
          const responseZip = await postAdminMetaAction("validate", selected.environment, password, upload.zip, controller.signal);
          const combinedLog = combinedLogOf(responseZip);
          const result = parseValidationLog(combinedLog);

          log(deps.output, `CPQ Batch Validation (${envKey}) for ${relBml}:\n${combinedLog}`);
          publishDiagnostics(deps.diagnostics, uri, result.errors);
          await deps.tracker.recordValidated(bmlPath, upload.bmlText, upload.metaText, selected.environment.name, result.valid);
          if (result.valid) passed++;
          else failed++;
        } catch (error) {
          failed++;
          log(deps.output, `CPQ Batch Validation (${envKey}) failed for ${relBml}`, error);
        }
      }
    },
  );

  deps.statusBar.clear();
  if (failed === 0) {
    void vscode.window.showInformationMessage(`Validated ${passed} modified BML file(s): all passed.`);
  } else {
    deps.output.show(true);
    void vscode.window.showWarningMessage(`Validated ${passed + failed} modified BML file(s): ${passed} passed, ${failed} failed.`);
  }
}
