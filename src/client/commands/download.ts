// "BML: Download Environment Code" - fetches adminMeta zip via CPQ REST API and extracts it into the workspace.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { counted } from "../../shared/counted.ts";
import { ENV_MARKER, environmentFolderName, markerFor, resolvePreselectedEnvironment } from "../../shared/environments.ts";
import type { Environment } from "../../shared/environments.ts";
import type { ScriptEnvironmentArg } from "../../shared/features/hover-commands.ts";
import { ALL_CODE_FOLDER, OPEN_WORKSPACE_FOLDER } from "../../shared/pathing.ts";
import { extractZip } from "../../shared/zip.ts";
import { downloadAdminMeta } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, metaPathOf, writeTextFile } from "../files.ts";
import { withElapsed } from "../progress.ts";
import { tookText } from "../../shared/elapsed.ts";
import type { StepOptions } from "../step-lock.ts";
import { selectedProcessesOf, splitDownload } from "../../shared/selected-processes.ts";
import { loadDataTableUsage, scanAndSaveDataTableUsage } from "../data-table-usage-store.ts";
import { offerToDeleteUnselected } from "../process-cleanup.ts";
import { generateLibraryDirectory } from "../library-directory.ts";
import type { ValidationTracker } from "../validation-tracker.ts";
import { isBmlPath, isMetaPath } from "../../shared/file-kinds.ts";

export interface SelectedEnvironment {
  customer: string;
  environment: Environment;
}

/** Shows the configured environments. `placeHolder` says what the choice is for (download, validate, save, deploy). */
export async function pickEnvironment(
  service: EnvironmentService,
  placeHolder = "Choose a CPQ environment to download BML code from",
): Promise<SelectedEnvironment | null> {
  const items = service.customers().flatMap((c) =>
    c.environments.map((e) => ({
      label: `${c.name} / ${e.name}`,
      description: e.type === "prod" ? "PROD" : e.type,
      detail: e.url,
      customer: c.name,
      environment: e,
    })),
  );
  if (items.length === 0) {
    void vscode.window.showWarningMessage("No CPQ environments configured yet. Run 'BML: Manage Customer Environments' first.");
    return null;
  }
  const picked = await vscode.window.showQuickPick(items, { placeHolder });
  return picked === undefined ? null : { customer: picked.customer, environment: picked.environment };
}

/** A link in a hover names only its script; the configured environment is looked up here. */
function environmentOfScript(service: EnvironmentService, preselected: unknown): SelectedEnvironment | null {
  const { scriptPath } = (preselected ?? {}) as Partial<ScriptEnvironmentArg>;
  const found = typeof scriptPath === "string" ? service.detect(scriptPath) : null;
  return found === null ? null : { customer: found.customer.name, environment: found.environment };
}

/** Resolves a preselected argument strictly against configured environments (never trusting caller-supplied URLs or usernames), or opens the picker when omitted. */
export async function resolveSelectedEnvironment(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected?: unknown,
): Promise<SelectedEnvironment | null> {
  if (preselected === undefined) return pickEnvironment(service);
  const resolved = environmentOfScript(service, preselected) ?? resolvePreselectedEnvironment(service.customers(), preselected);
  if (resolved === null) {
    log(output, "Ignored unrecognized or unconfigured preselected environment argument.");
    void vscode.window.showWarningMessage("The requested CPQ environment is not configured.");
    return null;
  }
  return resolved;
}

/** A download never touches these. */
const KEPT = new Set<string>([ENV_MARKER, ALL_CODE_FOLDER, OPEN_WORKSPACE_FOLDER]);

async function confirmOverwriteIfNeeded(root: string, label: string, tracker: ValidationTracker | undefined, agreedUnsaved: number | undefined): Promise<boolean> {
  if (!existsSync(root)) return true;
  const existing = readdirSync(root).filter((name) => !KEPT.has(name));
  if (existing.length === 0) return true;
  const unsaved = (await tracker?.countUnsavedChanges(root)) ?? 0;
  // More changes than the user agreed to are asked about again.
  if (agreedUnsaved !== undefined && unsaved <= agreedUnsaved) return true;
  const detail = unsaved === 0 ? undefined : `${unsaved} script${unsaved === 1 ? " has" : "s have"} changes that are not saved to CPQ. The download replaces them.`;
  const choice = await vscode.window.showWarningMessage(
    `Existing files in ${label} will be overwritten. Continue?`,
    { modal: true, detail },
    "Overwrite",
  );
  return choice === "Overwrite";
}

export async function resolvePassword(service: EnvironmentService, selected: SelectedEnvironment): Promise<string | null> {
  const saved = await service.getPassword(selected.customer, selected.environment.name);
  if (saved !== undefined && saved !== "") return saved;
  const entered = await vscode.window.showInputBox({
    prompt: `Password for ${selected.environment.username} (${selected.customer} / ${selected.environment.name})`,
    password: true,
    ignoreFocusOut: true,
  });
  if (entered === undefined || entered === "") return null;
  await service.setPassword(selected.customer, selected.environment.name, entered);
  return entered;
}

async function writeExtractedFiles(
  root: string,
  zipBytes: Uint8Array,
  selected: SelectedEnvironment,
  tracker?: ValidationTracker,
): Promise<{ count: number; scripts: number; skipped: string[]; missing: string[] }> {
  // CPQ always sends every process; the ones that are not selected are never written.
  const { kept: entries, skipped, missing } = splitDownload(extractZip(zipBytes), selected.environment);
  const decoder = new TextDecoder();
  const byPath = new Map<string, string>();
  for (const entry of entries) {
    const filePath = join(root, ...entry.path.split("/"));
    const uri = vscode.Uri.file(filePath);
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(uri, ".."));
    await vscode.workspace.fs.writeFile(uri, entry.data);
    if (isBmlPath(filePath) || isMetaPath(filePath)) {
      byPath.set(filePath, decoder.decode(entry.data));
    }
  }
  await writeTextFile(join(root, ENV_MARKER), `${JSON.stringify(markerFor(selected.customer, selected.environment), null, 2)}\n`);
  if (tracker !== undefined) {
    const batch = [...byPath.entries()]
      .filter(([path]) => isBmlPath(path))
      .map(([bmlPath, bmlText]) => ({ bmlPath, bmlText, metaText: byPath.get(metaPathOf(bmlPath)) ?? null }));
    await tracker.recordDownloadedBatch(root, batch, selected.environment.name);
  }
  return { count: entries.length, scripts: entries.filter((e) => isBmlPath(e.path)).length, skipped, missing };
}

export async function downloadEnvironmentCode(
  service: EnvironmentService,
  output: vscode.OutputChannel,
  preselected?: unknown,
  tracker?: ValidationTracker,
  options?: StepOptions,
): Promise<boolean> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspace === undefined) {
    void vscode.window.showErrorMessage("Open a workspace folder first; environment code is downloaded inside it.");
    return false;
  }
  const selected = await resolveSelectedEnvironment(service, output, preselected);
  if (selected === null) return false;

  const label = `${selected.customer} / ${selected.environment.name}`;
  const root = join(workspace, environmentFolderName(selected.customer), environmentFolderName(selected.environment.name));
  if (!(await confirmOverwriteIfNeeded(root, label, tracker, options?.agreedUnsaved))) return false;

  const password = await resolvePassword(service, selected);
  if (password === null) return false;

  const startedAt = Date.now();
  try {
    const { count, scripts, skipped, missing } = await withElapsed(
      { location: vscode.ProgressLocation.Notification, title: `Downloading BML from ${label}...`, cancellable: true },
      async (progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => {
          controller.abort();
          options?.onCancel?.();
        });
        progress.report({ message: "Fetching adminMeta zip..." });
        const zipBytes = await downloadAdminMeta(selected.environment, password, controller.signal);
        progress.report({ message: "Extracting files..." });
        return writeExtractedFiles(root, zipBytes, selected, tracker);
      },
    );
    const downloaded = `Downloaded ${counted(scripts, "BML script")} (${counted(count, "file")}) from ${label} into ${root}`;
    const took = tookText(startedAt);
    log(output, `${downloaded}. ${took}`.trimEnd());
    if (skipped.length > 0) log(output, `Not saved, because these commerce processes are not selected: ${skipped.join(", ")}`);
    const selectedProcesses = selectedProcessesOf(selected.environment);
    await offerToDeleteUnselected(root, label, selectedProcesses, output, options === undefined ? undefined : (options.agreedFolders ?? []));
    await generateLibraryDirectory(root, label, output, selectedProcesses);
    // An earlier usage file can still name scripts of a process that is no longer selected.
    if (loadDataTableUsage(root, output, selectedProcesses) !== null) await scanAndSaveDataTableUsage(root, output, false, selectedProcesses);
    if (missing.length > 0) void vscode.window.showWarningMessage(`The download from ${label} has no code for ${missing.map((process) => service.processTitle(selected.customer, selected.environment.name, process)).join(", ")}. Check the name in Manage Customer Environments, or the process may have no BML yet.`);
    void vscode.window.showInformationMessage(`${downloaded}.${skipped.length > 0 ? ` Left out ${skipped.length} commerce process${skipped.length === 1 ? "" : "es"} that ${skipped.length === 1 ? "is" : "are"} not selected.` : ""} ${took}`.trimEnd());
    return true;
  } catch (error) {
    log(output, `Download from ${label} failed`, error);
    void vscode.window.showErrorMessage(`Download failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}
