// "BML: Validate on CPQ Server" - zips the selected .bml + -meta.json and posts to /rest/v19/adminMeta/actions/validate.
// Save and Deploy reuse the same upload and log handling through runServerAction with their own copy.

import { environmentLabel, environmentTitle } from "../../shared/environment-tags.ts";
import * as vscode from "vscode";
import { workspaceScriptOf } from "../../shared/open-workspace.ts";
import { normalizePath } from "../../shared/pathing.ts";
import { cpqRelativePath, formatValidationSummary, parseValidationLog } from "../../shared/validate.ts";
import type { ValidationResult } from "../../shared/validate.ts";
import type { ServerAction } from "../../shared/script-status.ts";
import { createZip, extractZip } from "../../shared/zip.ts";
import { autoValidateDecision } from "../../shared/auto-validate.ts";
import type { ZipFileEntry } from "../../shared/zip.ts";
import type { AccessRefusal } from "../../shared/access.ts";
import { accessRefusal, AccessRefusedError, tellRefusal } from "../access-gate.ts";
import { noteFailed, noteRefused, noteScript, runAction } from "../action-scope.ts";
import { postAdminMetaAction } from "../cpq-api.ts";
import type { AdminMetaAction } from "../cpq-api.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, metaPathOf, readTextFile } from "../files.ts";
import { withElapsed } from "../progress.ts";
import { withTook } from "../../shared/elapsed.ts";
import { loadMetaSync, metadataSynced } from "../metadata-sync.ts";
import { scriptResults } from "../script-results.ts";
import type { ScriptVersions } from "../script-versions.ts";
import type { ValidationTracker } from "../validation-tracker.ts";
import { pickEnvironment, resolvePassword } from "../choose-environment.ts";
import type { SelectedEnvironment } from "../choose-environment.ts";
import { isBmlPath } from "../../shared/file-kinds.ts";
import { isInUnselectedProcess, PROCESS_NOT_SELECTED_MESSAGE, selectedProcessesOf } from "../../shared/selected-processes.ts";

export const SHOW_VALIDATION_OUTPUT_CMD = "argano.bml.showValidationOutput";
const PASS_BADGE_TIMEOUT_MS = 10_000;
const SERVER_COPY_MESSAGE = "Scripts of All Code and the Open Workspace cannot be sent to CPQ. Use Copy BML and paste the code into CPQ.";
const OUTSIDE_LAYOUT_MESSAGE = "This .bml file must be inside a CPQ folder layout (developerTools/ or commerceAndDocuments/) to send it to the server.";

/** The step of the Script status that each server action confirms. */
const STATUS_ACTION: Readonly<Record<AdminMetaAction, ServerAction>> = { validate: "validate", forceSave: "save", deploy: "deploy", forceDeploy: "deploy" };

const ACTION_TITLES: Readonly<Record<ServerAction, string>> = { validate: "Validate", save: "Save", deploy: "Deploy" };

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
  progress: "Deploying (with unit tests)",
  passMessage: "BML deploy passed",
  failMessage: "BML deploy failed (nothing was deployed if a unit test failed)",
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
  versions: Pick<ScriptVersions, "conflict" | "setFetched">;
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
    this.item.tooltip = "CPQ server check passed. Click to open Oracle CPQ BML Workbench output.";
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
      : "CPQ server check failed. Click to open Oracle CPQ BML Workbench output.";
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

/** Pass the address where it can be a search result: that has the path of a file, but its own text. */
export async function readLiveOrDiskText(file: string | vscode.Uri): Promise<string | null> {
  const [path, scheme] = typeof file === "string" ? [file, "file"] : [file.fsPath, file.scheme];
  const openDoc = vscode.workspace.textDocuments.find((doc) => doc.uri.fsPath === path && doc.uri.scheme === scheme);
  if (openDoc !== undefined) return openDoc.getText();
  return typeof file === "string" || scheme === "file" ? readTextFile(path) : (await vscode.workspace.openTextDocument(file)).getText();
}

export function resolveTargetUri(arg?: vscode.Uri): vscode.Uri | null {
  if (arg instanceof vscode.Uri && isBmlPath(arg.fsPath)) return arg;
  const active = vscode.window.activeTextEditor?.document.uri;
  return active !== undefined && isBmlPath(active.fsPath) ? active : null;
}

export async function resolveEnvironment(service: EnvironmentService, bmlPath: string): Promise<SelectedEnvironment | null> {
  const detected = service.detect(bmlPath);
  if (detected !== null) return { customer: detected.customer.name, environment: detected.environment };
  const picked = await pickEnvironment(service, "This file is not inside a known environment folder. Choose the CPQ environment to send it to");
  if (picked === null || !isInUnselectedProcess(bmlPath, selectedProcessesOf(picked.environment))) return picked;
  void showErrorMessage(PROCESS_NOT_SELECTED_MESSAGE);
  return null;
}

/**
 * Picks the .bml file, the customer environment and the password. Returns null (after telling the user why) if any is missing.
 * `isStopped` is asked before the password, so that nobody types one for work that is not allowed.
 */
export async function resolveServerTarget(service: EnvironmentService, targetArg?: vscode.Uri, isStopped?: (selected: SelectedEnvironment) => boolean): Promise<ServerTarget | null> {
  const uri = resolveTargetUri(targetArg);
  if (uri === null) {
    void showWarningMessage("Open or select a .bml file to send to the CPQ server.");
    return null;
  }
  if (workspaceScriptOf(uri.fsPath) !== null) {
    void showErrorMessage(SERVER_COPY_MESSAGE);
    return null;
  }
  if (cpqRelativePath(uri.fsPath) === null) {
    void showErrorMessage(OUTSIDE_LAYOUT_MESSAGE);
    return null;
  }
  if (service.isUnselected(uri.fsPath)) {
    void showErrorMessage(PROCESS_NOT_SELECTED_MESSAGE);
    return null;
  }
  const selected = await resolveEnvironment(service, uri.fsPath);
  if (selected === null || isStopped?.(selected) === true) return null;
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
  void showErrorMessage(`${copy.failMessage} on ${label}: ${firstError}`, "Show Problems", "Show Output").then((choice) => {
    if (choice === "Show Problems") void vscode.commands.executeCommand("workbench.actions.view.problems");
    else if (choice === "Show Output") output.show(true);
  });
}

export interface ScriptUpload {
  bmlText: string;
  metaText: string | null;
  zip: Uint8Array;
}

/** Zips script text with its meta text, as the server's adminMeta actions take them. */
export function zipScript(relBml: string, bmlText: string, metaText: string | null): Uint8Array {
  const entries: ZipFileEntry[] = [{ path: relBml, data: new TextEncoder().encode(bmlText) }];
  if (metaText !== null) entries.push({ path: metaPathOf(relBml), data: new TextEncoder().encode(metaText) });
  return createZip(entries);
}

/**
 * Zips a script and its sibling -meta.json, using unsaved editor text when the file is open. Waits for the metadata
 * update of the last save. Unsaved code is sent with the metadata its save would write; nothing is written here.
 */
export async function buildScriptUpload(bmlPath: string, relBml: string, output: vscode.OutputChannel): Promise<ScriptUpload | null> {
  await metadataSynced(bmlPath);
  const sync = await loadMetaSync(bmlPath, output);
  const bmlText = await readLiveOrDiskText(bmlPath);
  if (bmlText === null) return null;
  let metaText = await readLiveOrDiskText(metaPathOf(bmlPath));
  const unsaved = vscode.workspace.textDocuments.some((doc) => doc.isDirty && normalizePath(doc.uri.fsPath) === normalizePath(bmlPath));
  if (unsaved && metaText !== null) metaText = sync(metaText, bmlText);
  return { bmlText, metaText, zip: zipScript(relBml, bmlText, metaText) };
}

export interface TextValidationInput {
  /** The script's path inside the environment, as Validate sends it. */
  relBml: string;
  bmlText: string;
  metaText: string | null;
  environment: { url: string; username: string };
  password: string;
  signal?: AbortSignal;
}

/**
 * Asks the CPQ server whether this script text validates, and nothing else: no editor, Problems or status-bar change,
 * and nothing is saved on the server. Used to check a rewrite that is not in the file yet.
 */
export async function validateScriptText(input: TextValidationInput): Promise<ValidationResult> {
  const zip = zipScript(input.relBml, input.bmlText, input.metaText);
  const responseZip = await postAdminMetaAction("validate", input.environment, input.password, zip, input.signal);
  return parseValidationLog(combinedLogOf(responseZip));
}

/** Joins the log files from the server's response zip into one text, each under a header with its file name. */
export function combinedLogOf(responseZip: Uint8Array): string {
  return extractZip(responseZip)
    .map((f) => `--- ${f.path} ---\n${new TextDecoder().decode(f.data)}`)
    .join("\n\n");
}

/**
 * Sends one script to the server with the given action, then shows the result and records the file's status.
 * `beforeSend` gets exactly what will be sent, and stops it with false. Returns what CPQ accepted, else null.
 */
export async function runServerAction(
  action: AdminMetaAction,
  copy: ActionCopy,
  target: ServerTarget,
  deps: ServerActionDeps,
  options: { quiet?: boolean; beforeSend?: (upload: ScriptUpload) => Promise<boolean> } = {},
): Promise<ScriptUpload | null> {
  const quiet = options.quiet === true;
  const { uri, selected, password } = target;
  const refusal = accessRefusal({ needs: [], does: "read", url: selected.environment.url });
  if (refusal !== null) {
    noteRefused(refusal.reason);
    if (!quiet) tellRefusal(refusal);
    return null;
  }
  const relBml = cpqRelativePath(uri.fsPath);
  if (relBml === null) {
    void showErrorMessage(OUTSIDE_LAYOUT_MESSAGE);
    return null;
  }
  const upload = await buildScriptUpload(uri.fsPath, relBml, deps.output);
  if (upload === null) {
    void showErrorMessage(`Could not read ${uri.fsPath}.`);
    return null;
  }
  if (options.beforeSend !== undefined && !(await options.beforeSend(upload))) return null;

  deps.diagnostics.delete(uri);
  deps.statusBar.clearFor(uri.fsPath);
  const label = environmentLabel(selected.customer, selected.environment);
  try {
    const responseZip = await withElapsed(
      {
        location: quiet ? vscode.ProgressLocation.Window : vscode.ProgressLocation.Notification,
        title: `${copy.progress} ${relBml} on ${label}...`,
        cancellable: !quiet,
      },
      async (_progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => controller.abort());
        return postAdminMetaAction(action, selected.environment, password, upload.zip, controller.signal);
      },
    );
    const combinedLog = combinedLogOf(responseZip);
    const result = parseValidationLog(combinedLog);

    if (!result.valid) noteFailed("validationFailed");
    log(deps.output, formatValidationSummary(relBml, label, result));
    publishDiagnostics(deps.diagnostics, uri, result.errors);
    const issues = result.errors.map(({ line, message }) => ({ line, message, severity: "error" as const }));
    scriptResults.set(uri.fsPath, "server", { title: ACTION_TITLES[STATUS_ACTION[action]], place: label, passed: result.valid, issues, code: upload.bmlText });
    // CPQ now has exactly the text that was sent. Otherwise the next download would take it for a change of somebody else.
    // A file outside the folders of known environments was sent where the user chose, which says nothing about its own environment.
    if (result.valid && deps.service.detect(uri.fsPath) !== null && STATUS_ACTION[action] !== "validate") await deps.versions.setFetched(uri.fsPath, { bml: upload.bmlText, meta: upload.metaText });
    await deps.tracker.recordResult({ action: STATUS_ACTION[action], bmlPath: uri.fsPath, bmlText: upload.bmlText, metaText: upload.metaText, envName: selected.environment.name, passed: result.valid, reason: result.errors[0]?.message });
    if (quiet) {
      // Background check: status bar and Problems only, never steal focus or pop a notification.
      if (result.valid) deps.statusBar.showPass(uri.fsPath, environmentTitle(selected.environment), copy.statusPass);
      else deps.statusBar.showFail(uri.fsPath, environmentTitle(selected.environment), result.errors.some((e) => e.line !== null), copy.statusFail);
      return result.valid ? upload : null;
    }
    deps.output.show(true);
    notifyValidationResult(result, label, environmentTitle(selected.environment), uri, deps.output, deps.statusBar, copy);
    return result.valid ? upload : null;
  } catch (error) {
    log(deps.output, `CPQ ${copy.logName} on ${label} failed`, error);
    const message = error instanceof Error ? error.message : String(error);
    scriptResults.set(uri.fsPath, "server", { title: ACTION_TITLES[STATUS_ACTION[action]], place: label, passed: false, issues: [{ line: null, message, severity: "error" }], code: upload.bmlText });
    deps.statusBar.showFail(uri.fsPath, environmentTitle(selected.environment), false, copy.statusFail);
    noteFailed();
    if (quiet) return null;
    deps.output.show(true);
    void showErrorMessage(`${copy.errorPrefix}: ${message}`);
    return null;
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
    const show = editor?.document.languageId === "bml" && workspaceScriptOf(editor.document.uri.fsPath) === null;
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

/** Files a Save or Deploy is publishing right now; the save it makes first must not also start an auto-validate. */
const publishingPaths = new Map<string, number>();

/** Runs a publish while auto-validate ignores the file, so the save that Save/Deploy makes does not send a second request. */
export async function whilePublishing<T>(filePath: string, run: () => Promise<T>): Promise<T> {
  publishingPaths.set(filePath, (publishingPaths.get(filePath) ?? 0) + 1);
  try {
    return await run();
  } finally {
    // Auto-validate waits 1.5 s after a save; keep ignoring the file a little longer than that.
    setTimeout(() => {
      const left = (publishingPaths.get(filePath) ?? 1) - 1;
      if (left > 0) publishingPaths.set(filePath, left);
      else publishingPaths.delete(filePath);
    }, 3000);
  }
}

/**
 * Quietly validates a saved .bml file on non-prod when autoValidateOnChange is on and a password is stored.
 * It never opens a picker or prompt: an unknown environment, prod, a missing password or an unchanged file is skipped.
 * Called only for files the user saved, through a serial queue (see extension.ts), so downloads, git operations
 * and other bulk writes do not start validations.
 */
export async function autoValidateBmlFile(deps: ServerActionDeps, uri: vscode.Uri): Promise<void> {
  if (deps.service.isUnselected(uri.fsPath)) return;
  await metadataSynced(uri.fsPath);
  if (publishingPaths.has(uri.fsPath)) return; // Save/Deploy saved the file itself and records the result.
  const detected = deps.service.detect(uri.fsPath);
  const password = detected === null ? undefined : await deps.service.getPassword(detected.customer.name, detected.environment.name);
  const decision = autoValidateDecision({
    enabled: vscode.workspace.getConfiguration("argano.bml").get<boolean>("autoValidateOnChange", true),
    inCpqLayout: cpqRelativePath(uri.fsPath) !== null,
    environmentType: detected?.environment.type ?? null,
    hasStoredPassword: password !== undefined && password !== "",
    status: await deps.tracker.statusForPath(uri.fsPath),
  });
  if (decision !== "run" || detected === null || password === undefined) return;
  // Saving a file is always allowed, so it must not count as a refused action each time.
  if (accessRefusal({ needs: [], does: "read", url: detected.environment.url }) !== null) return;
  const selected = { customer: detected.customer.name, environment: detected.environment };
  await runAction("autoValidate", () => {
    noteScript(uri.fsPath);
    return runServerAction("validate", VALIDATE_COPY, { uri, selected, password }, deps, { quiet: true });
  });
}

/**
 * Server Validate for the `#bmlValidate` AI tool (CAPABILITIES.md A5). Non-prod only, stored password only, never a
 * picker or a pop-up. Saves unsaved edits first so the server checks what is on disk. Returns a plain-text result.
 */
export async function validateForAgent(deps: ServerActionDeps, uri: vscode.Uri): Promise<string> {
  if (workspaceScriptOf(uri.fsPath) !== null) return `Not validated: ${SERVER_COPY_MESSAGE}`;
  if (cpqRelativePath(uri.fsPath) === null) return `Not validated: ${uri.fsPath} is not a .bml script inside a downloaded CPQ environment folder.`;
  if (deps.service.isUnselected(uri.fsPath)) return `Not validated: ${PROCESS_NOT_SELECTED_MESSAGE}`;
  const detected = deps.service.detect(uri.fsPath);
  if (detected === null) return "Not validated: this file is not inside a known environment folder. Ask the user to run BML: Validate on Server from the editor.";
  if (detected.environment.type === "prod") return "Not validated: the AI tool never sends code to a production environment. Ask the user to validate it themselves.";
  const password = await deps.service.getPassword(detected.customer.name, detected.environment.name);
  if (password === undefined || password === "") return "Not validated: no saved password for this environment. Ask the user to run BML: Validate on Server once from the editor.";
  const refusal = accessRefusal({ needs: [], does: "read", url: detected.environment.url });
  if (refusal !== null) throw new AccessRefusedError(refusal);
  const open = vscode.workspace.textDocuments.find((doc) => doc.uri.fsPath === uri.fsPath);
  if (open?.isDirty === true && !(await open.save())) return "Not validated: could not save the file first.";
  const selected = { customer: detected.customer.name, environment: detected.environment };
  await runServerAction("validate", VALIDATE_COPY, { uri, selected, password }, deps, { quiet: true });
  const status = await deps.tracker.statusForPath(uri.fsPath);
  const problems = (deps.diagnostics.get(uri) ?? []).map((d) => `line ${d.range.start.line + 1}: ${d.message}`);
  const where = environmentLabel(detected.customer.name, detected.environment);
  if (status === "clean") return `Validation passed on ${where}.`;
  return problems.length > 0
    ? `Validation failed on ${where}:\n${problems.join("\n")}`
    : `Validation did not pass on ${where} (status: ${status}). See the Oracle CPQ BML Workbench output for the server's message.`;
}

export async function validateAllDirtyCommand(deps: ServerActionDeps): Promise<void> {
  const dirty = (await deps.tracker.trackedDirtyFiles()).filter((d) => !deps.service.isUnselected(d.bmlPath));
  if (dirty.length === 0) {
    void vscode.window.showInformationMessage("No modified or failed BML files to validate.");
    return;
  }

  let passed = 0;
  let failed = 0;
  let refusal = null as AccessRefusal | null;
  const passwords = new Map<string, string>();
  // One controller for the whole run: Cancel aborts the request in flight and stops the loop (REVIEW.md B11).
  const controller = new AbortController();

  const startedAt = Date.now();
  await withElapsed(
    { location: vscode.ProgressLocation.Notification, title: `Validating ${dirty.length} modified BML file(s)...`, cancellable: true },
    async (progress, token) => {
      const cancelListener = token.onCancellationRequested(() => controller.abort());
      try {
        for (let i = 0; i < dirty.length; i++) {
          if (token.isCancellationRequested) break;
          const { bmlPath } = dirty[i];
          const relBml = cpqRelativePath(bmlPath);
          if (relBml === null) continue;

          const selected = await resolveEnvironment(deps.service, bmlPath);
          if (selected === null) continue;
          const siteRefusal = accessRefusal({ needs: [], does: "read", url: selected.environment.url });
          if (siteRefusal !== null) {
            refusal = siteRefusal;
            continue;
          }
          const envKey = `${selected.customer}/${selected.environment.name}`;
          let password = passwords.get(envKey);
          if (password === undefined) {
            const resolved = await resolvePassword(deps.service, selected);
            if (resolved === null) continue;
            password = resolved;
            passwords.set(envKey, password);
          }

          const upload = await buildScriptUpload(bmlPath, relBml, deps.output);
          if (upload === null) continue;

          progress.report({ message: `${i + 1}/${dirty.length}: ${relBml}` });
          const uri = vscode.Uri.file(bmlPath);
          try {
            const responseZip = await postAdminMetaAction("validate", selected.environment, password, upload.zip, controller.signal);
            const combinedLog = combinedLogOf(responseZip);
            const result = parseValidationLog(combinedLog);

            log(deps.output, `CPQ Batch Validation (${envKey}) for ${relBml}:\n${combinedLog}`);
            publishDiagnostics(deps.diagnostics, uri, result.errors);
            await deps.tracker.recordResult({ action: "validate", bmlPath, bmlText: upload.bmlText, metaText: upload.metaText, envName: selected.environment.name, passed: result.valid, reason: result.errors[0]?.message });
            if (result.valid) passed++;
            else failed++;
          } catch (error) {
            failed++;
            log(deps.output, `CPQ Batch Validation (${envKey}) failed for ${relBml}`, error);
          }
        }
      } finally {
        cancelListener.dispose();
      }
    },
  );

  deps.statusBar.clear();
  if (refusal !== null) {
    noteRefused(refusal.reason);
    tellRefusal(refusal);
  }
  if (refusal !== null && passed + failed === 0) return;
  if (failed === 0) {
    void vscode.window.showInformationMessage(withTook(`Validated ${passed} modified BML file(s): all passed.`, startedAt));
  } else {
    deps.output.show(true);
    void showWarningMessage(`Validated ${passed + failed} modified BML file(s): ${passed} passed, ${failed} failed.`);
  }
}
