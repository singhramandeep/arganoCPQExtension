// "Get All Code (WIP)" - reads every script of a site with CPQ's BML Global Search and writes it below `all-code/`.

import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import { ALL_CODE_INDEX_FILE, ALL_CODE_PATHS_FILE, planAllCode, serializeAllCodeIndex } from "../../shared/all-code.ts";
import type { AllCodePlan } from "../../shared/all-code.ts";
import { unknownTypesIn } from "../../shared/all-code-tree.ts";
import { typeLabel } from "../../shared/script-types.ts";
import { counted } from "../../shared/counted.ts";
import { environmentFolderName } from "../../shared/environments.ts";
import { ALL_CODE_FOLDER } from "../../shared/pathing.ts";
import { fetchAllScripts, fetchCommerceProcesses } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { withElapsed } from "../progress.ts";
import { tookText } from "../../shared/elapsed.ts";
import type { StepOptions } from "../step-lock.ts";
import { copiesChanged } from "../open-workspace.ts";
import { resolvePassword, resolveSelectedEnvironment } from "./download.ts";

/** The folders that a run is working on. A second run would delete the files of the first. */
const running = new Set<string>();

async function confirmOverwrite(folder: string, label: string): Promise<boolean> {
  if (!existsSync(folder)) return true;
  const choice = await vscode.window.showWarningMessage(
    `All Code of ${label} will be deleted and created again. Continue?`,
    { modal: true, detail: "Your downloaded libraries and your copies in the Open Workspace are not changed." },
    "Replace",
  );
  return choice === "Replace";
}

async function writeAllCode(folder: string, { files, locations, deleted, withoutCode }: AllCodePlan, found: number, processes: ReadonlyMap<string, string>): Promise<void> {
  await rm(folder, { recursive: true, force: true, maxRetries: 10 });
  for (const file of files) {
    const path = join(folder, ...file.segments);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, file.text, "utf8");
  }
  await writeFile(join(folder, ALL_CODE_INDEX_FILE), serializeAllCodeIndex(files, processes, { found, deleted, withoutCode }), "utf8");
  await writeFile(join(folder, ALL_CODE_PATHS_FILE), `${locations.join("\n")}\n`, "utf8");
}

/** The variable name of each commerce process. The scripts are useful without it, so after a failure the `known` names are used. */
export async function processNames(environment: Target["selected"]["environment"], password: string, signal: AbortSignal, output: vscode.OutputChannel, known: ReadonlyMap<string, string> = new Map()): Promise<ReadonlyMap<string, string>> {
  try {
    const { processes } = await fetchCommerceProcesses(environment, password, signal);
    return new Map(processes.map(({ name, variableName }) => [name, variableName]));
  } catch (error) {
    if (!signal.aborted) log(output, "The names of the commerce processes could not be read", error);
    return known;
  }
}

/** The folder of an environment. Before the first download it does not exist; then it gets the same place as a download. */
export function rootFor(service: EnvironmentService, workspace: string, customer: string, environment: string): string {
  return service.environmentFolder(customer, environment) ?? join(workspace, environmentFolderName(customer), environmentFolderName(environment));
}

/** The environment of an Explorer row, or the argument as it came. */
export function environmentArgument(source: unknown): unknown {
  const { customerName, environmentName } = (source ?? {}) as { customerName?: string; environmentName?: string };
  return customerName === undefined ? source : { customer: customerName, environmentName };
}

export async function getAllCodeCommand(service: EnvironmentService, output: vscode.OutputChannel, source?: unknown, options?: StepOptions): Promise<boolean> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspace === undefined) {
    void vscode.window.showErrorMessage("Open a workspace folder first; the code is saved inside it.");
    return false;
  }
  const selected = await resolveSelectedEnvironment(service, output, environmentArgument(source));
  if (selected === null) return false;
  const label = `${selected.customer} / ${selected.environment.name}`;
  const root = rootFor(service, workspace, selected.customer, selected.environment.name);
  const folder = join(root, ALL_CODE_FOLDER);
  if (running.has(folder)) {
    void vscode.window.showInformationMessage(`Get All Code is already running for ${label}.`);
    return false;
  }
  running.add(folder);
  try {
    const ok = await getAllCode(service, output, { selected, folder, label }, options);
    if (ok) copiesChanged(); // A copy can now have another CPQ version.
    return ok;
  } finally {
    running.delete(folder);
  }
}

interface Target {
  selected: NonNullable<Awaited<ReturnType<typeof resolveSelectedEnvironment>>>;
  folder: string;
  label: string;
}

async function getAllCode(service: EnvironmentService, output: vscode.OutputChannel, { selected, folder, label }: Target, options?: StepOptions): Promise<boolean> {
  if (options?.replaceAllCode !== true && !(await confirmOverwrite(folder, label))) return false;
  const password = await resolvePassword(service, selected);
  if (password === null) return false;

  const startedAt = Date.now();
  const controller = new AbortController();
  let writing = false;
  try {
    const items = await withElapsed(
      { location: vscode.ProgressLocation.Notification, title: `Getting all code of ${label}...`, cancellable: true },
      async (progress, token) => {
        token.onCancellationRequested(() => {
          controller.abort();
          options?.onCancel?.();
        });
        return fetchAllScripts(selected.environment, password, controller.signal, (count) => progress.report({ message: counted(count, "script") }));
      },
    );
    const processes = await processNames(selected.environment, password, controller.signal, output, service.processNames(selected.customer, selected.environment.name));
    controller.signal.throwIfAborted();
    const plan = planAllCode(items);
    if (plan.files.length === 0) throw new Error("CPQ returned no scripts.");
    writing = true;
    // No Cancel here: stopping halfway would leave a mix of old and new files.
    await withElapsed({ location: vscode.ProgressLocation.Notification, title: `Writing ${counted(plan.files.length, "script")} of ${label}...` }, () => writeAllCode(folder, plan, items.length, processes));
    const unknown = unknownTypesIn(plan.files.map((file) => file.segments));
    const notes = [
      plan.duplicates > 0 ? `${counted(plan.duplicates, "script")} marked as duplicate.` : "",
      plan.withoutCode > 0 ? `${counted(plan.withoutCode, "result")} without code left out.` : "",
      plan.deleted > 0 ? `${counted(plan.deleted, "deleted script")} left out.` : "",
      unknown.length > 0 ? `${counted(unknown.length, "unknown Script type")}, checked for syntax only: ${unknown.map(typeLabel).join(", ")}.` : "",
      tookText(startedAt),
    ].filter((note) => note !== "");
    const message = [`Got ${counted(plan.files.length, "script")} from ${label}. See BML > Global BML Workspace in the Explorer.`, ...notes].join(" ");
    log(output, `${message} Folder: ${folder}`);
    void vscode.window.showInformationMessage(message);
    return true;
  } catch (error) {
    if (controller.signal.aborted && !writing) {
      void vscode.window.showInformationMessage("Get All Code was cancelled. No files were changed.");
      return false;
    }
    log(output, `Get All Code from ${label} failed`, error);
    const outcome = writing ? "All Code is not complete: run it again." : "No files were changed.";
    void vscode.window.showErrorMessage(`Get All Code failed: ${error instanceof Error ? error.message : String(error)} ${outcome}`);
    return false;
  }
}
