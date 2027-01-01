// "BML: Get Latest from CPQ" - gets one Util library as CPQ has it. Local changes are never replaced without a decision (ADR 0014).

import { existsSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { environmentLabel } from "../../shared/environment-tags.ts";
import { libraryInDownload } from "../../shared/latest-library.ts";
import { directoryKey } from "../../shared/library-directory.ts";
import { normalizePath, scriptTargetOf } from "../../shared/pathing.ts";
import { COMMANDS } from "../../shared/quick-fixes.ts";
import { selectedProcessesOf } from "../../shared/selected-processes.ts";
import type { SelectedProcesses } from "../../shared/selected-processes.ts";
import { cpqRelativePath } from "../../shared/validate.ts";
import { extractZip } from "../../shared/zip.ts";
import { downloadAdminMeta } from "../cpq-api.ts";
import { loadDataTableUsage, scanAndSaveDataTableUsage } from "../data-table-usage-store.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { applyCpqVersion } from "../apply-download.ts";
import { log } from "../files.ts";
import { withElapsed } from "../progress.ts";
import { withTook } from "../../shared/elapsed.ts";
import { DIRECTORY_FILE, generateLibraryDirectory } from "../library-directory.ts";
import { resolveConflict } from "./conflicts.ts";
import type { ConflictDeps } from "./conflicts.ts";
import { resolvePassword } from "../choose-environment.ts";
import type { SelectedEnvironment } from "../choose-environment.ts";
import { registerCommand } from "../register-command.ts";

export interface GetLatestDeps extends ConflictDeps {
  service: EnvironmentService;
}

interface Library {
  name: string;
  codePath: string;
  /** The environment's folder. */
  root: string;
  label: string;
  selected: SelectedEnvironment;
}

/** Libraries that are being fetched, so a second click does not start another download. */
const running = new Set<string>();

function libraryOf(service: EnvironmentService, source: vscode.Uri | { path?: string } | undefined): Library | null {
  const path = source === undefined ? vscode.window.activeTextEditor?.document.uri.fsPath : "fsPath" in source ? source.fsPath : source.path;
  const target = path === undefined ? null : scriptTargetOf(path);
  if (target === null || target.kind !== "util") return null;
  const detected = service.detect(target.codePath);
  const root = service.folderOf(target.codePath);
  if (detected === null || root === null) return null;
  const selected = { customer: detected.customer.name, environment: detected.environment };
  return { name: target.varName, codePath: vscode.Uri.file(target.codePath).fsPath, root, label: environmentLabel(selected.customer, selected.environment), selected };
}

/** The files that a download makes from the scripts. A problem here leaves the library as it is now: replaced. */
async function updateDerivedFiles({ name, root, label }: Library, selected: SelectedProcesses, output: vscode.OutputChannel): Promise<void> {
  try {
    if (existsSync(join(root, "metadata", DIRECTORY_FILE))) await generateLibraryDirectory(root, label, output, selected, directoryKey("util", name));
    if (loadDataTableUsage(root, output, selected) !== null) await scanAndSaveDataTableUsage(root, output, false, selected);
  } catch (error) {
    log(output, `Updating the library directory or the data table usage after getting ${name} failed`, error);
    void showWarningMessage(`${name} is replaced, but the library directory or the data table usage could not be updated. Run BML: Analyze Code.`);
  }
}

/** True when the user has to decide between two versions. */
async function getLatest(library: Library, deps: GetLatestDeps): Promise<boolean> {
  const { service, output, tracker, versions } = deps;
  const { name, codePath, root, label, selected } = library;
  const password = await resolvePassword(service, selected);
  if (password === null) return false;
  const startedAt = Date.now();
  const since = versions.mark();
  const zip = await withElapsed(
    { location: vscode.ProgressLocation.Notification, title: `Getting ${name} from ${label}...`, cancellable: true },
    (_progress, token) => {
      const controller = new AbortController();
      token.onCancellationRequested(() => controller.abort());
      return downloadAdminMeta(selected.environment, password, controller.signal);
    },
  );
  const cpq = libraryInDownload(extractZip(zip), cpqRelativePath(codePath) ?? "");
  const tellOutdated = (): boolean => {
    void vscode.window.showInformationMessage(`${name} was saved or changed while CPQ was asked, so nothing is replaced. Run Get Latest from CPQ again.`);
    return false;
  };
  if (cpq === null) {
    if (versions.changedSince(codePath, since)) return tellOutdated();
    await versions.setConflict(codePath, null);
    await tracker.recordDownloadedScript(codePath, null, selected.environment.name);
    return true;
  }
  const { as, known } = await applyCpqVersion(codePath, cpq, cpq.files.map(({ path, data }) => ({ path: join(root, ...path.split("/")), data })), since, deps);
  if (as === "outdated") return tellOutdated();
  if (known !== null) await tracker.recordDownloadedScript(codePath, known, selected.environment.name);
  if (as === "conflict") return true;
  if (as === "same" || as === "keep") {
    void vscode.window.showInformationMessage(as === "same" ? `${name} is already the version of ${label}.` : `${label} has no newer version of ${name}. Your changes are kept.`);
    return false;
  }
  log(output, `Replaced ${name} with the version from ${label}`);
  await updateDerivedFiles(library, selectedProcessesOf(selected.environment), output);
  void vscode.window.showInformationMessage(withTook(`${name} is now the version of ${label}.`, startedAt));
  return false;
}

/** `source` is a row of the CPQ Explorer or a file; without one the active editor counts. */
export async function getLatestCommand(deps: GetLatestDeps, source?: vscode.Uri | { path?: string }): Promise<void> {
  const library = libraryOf(deps.service, source);
  if (library === null) {
    void vscode.window.showInformationMessage("Get Latest from CPQ works for a Util library of an environment in BML: Manage Customer Environments.");
    return;
  }
  const key = normalizePath(library.codePath).toLowerCase();
  if (running.has(key)) {
    void vscode.window.showInformationMessage(`Get Latest from CPQ is already running for ${library.name}.`);
    return;
  }
  running.add(key);
  let isConflict = false;
  try {
    isConflict = await getLatest(library, deps);
  } catch (error) {
    log(deps.output, `Getting ${library.name} from ${library.label} failed`, error);
    void showErrorMessage(`Get Latest from CPQ failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    running.delete(key);
  }
  if (isConflict) await resolveConflict(library.codePath, deps);
}

export function registerGetLatest(context: vscode.ExtensionContext, deps: GetLatestDeps): void {
  context.subscriptions.push(
    registerCommand(COMMANDS.getLatest, (source?: vscode.Uri | { path?: string }) => getLatestCommand(deps, source)),
  );
}
