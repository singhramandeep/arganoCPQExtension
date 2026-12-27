// "BML: Fetch Tasks" and the files of a task. It only reads: nothing here starts, cancels or deletes a CPQ task.

import { homedir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";
import { withTaskState } from "../../shared/commerce-operations.ts";
import { isTextFile, safeFileName } from "../../shared/cpq-tasks.ts";
import type { CpqTask } from "../../shared/cpq-tasks.ts";
import { commerceProcessesOf } from "../../shared/environments.ts";
import { CpqHttpError, downloadTaskFile, fetchMigrationTasks, fetchTask, fetchTasks } from "../cpq-api.ts";
import type { CpqTaskStore } from "../cpq-tasks.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { withElapsed } from "../progress.ts";
import { resolvePassword, resolveSelectedEnvironment } from "./download.ts";
import type { SelectedEnvironment } from "./download.ts";

const FILE_SCHEME = "argano-bml-task-file";

export interface TaskDeps {
  service: EnvironmentService;
  output: vscode.OutputChannel;
  tasks: CpqTaskStore;
}

/** A row of the Argano CPQ Explorer that a task command can start from. */
export interface TaskRow {
  customerName?: string;
  environmentName?: string;
  taskCategory?: string;
  task?: CpqTask;
  taskFile?: string;
}

/** Text of a task file, in memory only. The address holds the task number, so the same file opens in the same tab. */
class TaskFiles implements vscode.TextDocumentContentProvider {
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  private readonly texts = new Map<string, string>();
  readonly onDidChange = this.emitter.event;

  set(uri: vscode.Uri, text: string): void {
    this.texts.set(uri.toString(), text);
    this.emitter.fire(uri);
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.texts.get(uri.toString()) ?? "This file is no longer in memory. Open it again from the Tasks list.";
  }
}

const taskFiles = new TaskFiles();

function withProgress<T>(title: string, run: (signal: AbortSignal) => Promise<T>): Thenable<T> {
  return withElapsed({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, (_progress, token) => {
    const controller = new AbortController();
    token.onCancellationRequested(() => controller.abort());
    return run(controller.signal);
  });
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const resolveRow = (deps: TaskDeps, row: TaskRow | undefined): Promise<SelectedEnvironment | null> =>
  resolveSelectedEnvironment(deps.service, deps.output, row?.customerName === undefined ? undefined : { customer: row.customerName, environmentName: row.environmentName });

/** Reads the result of deployments that nobody watched to the end. */
async function finishLastDeployments({ tasks, output }: TaskDeps, selected: SelectedEnvironment, password: string, signal: AbortSignal): Promise<void> {
  const { environment } = selected;
  for (const { processVarName } of commerceProcessesOf(environment)) {
    const last = tasks.lastDeployment(selected, processVarName);
    if (last === undefined || last.outcome === "succeeded" || last.outcome === "failed") continue;
    try {
      const task = await fetchTask(environment, password, last.taskId, signal);
      await tasks.setLastDeployment(selected, processVarName, withTaskState(last, task, Date.now(), false));
    } catch (error) {
      log(output, `Reading task ${last.taskId} of the deployment of ${processVarName} failed`, error);
    }
  }
}

export async function fetchTasksCommand(deps: TaskDeps, row?: TaskRow): Promise<boolean> {
  const selected = await resolveRow(deps, row);
  if (selected === null) return false;
  const { environment } = selected;
  const label = `${selected.customer} / ${environment.name}`;
  const password = await resolvePassword(deps.service, selected);
  if (password === null) return false;
  try {
    return await withProgress(`Fetching the tasks of ${label}...`, async (signal) => {
      const found: CpqTask[] = [];
      const problems: string[] = [];
      for (const [what, read] of [["tasks", fetchTasks], ["migration tasks", fetchMigrationTasks]] as const) {
        try {
          found.push(...(await read(environment, password, signal)));
        } catch (error) {
          // A refused login is not tried a second time, and a list without anything in it would look like "no tasks".
          if (signal.aborted || problems.length > 0 || (error instanceof CpqHttpError && error.status === 401)) throw error;
          log(deps.output, `Fetching the ${what} of ${label} failed`, error);
          problems.push(`The ${what} could not be read: ${messageOf(error)}`);
        }
      }
      await finishLastDeployments(deps, selected, password, signal);
      deps.tasks.setTasks(selected, found, problems);
      if (problems.length > 0) void vscode.window.showWarningMessage(`${label}: ${problems[0]}`);
      return true;
    });
  } catch (error) {
    log(deps.output, `Fetching the tasks of ${label} failed`, error);
    void vscode.window.showErrorMessage(`Fetch Tasks failed: ${messageOf(error)}`);
    return false;
  }
}

export function showMoreTasksCommand(deps: TaskDeps, row?: TaskRow): void {
  if (row?.customerName === undefined || row.environmentName === undefined || row.taskCategory === undefined) return;
  const owner = deps.service.findEnvironment(row.customerName, row.environmentName);
  if (owner !== null) deps.tasks.showMore(owner, row.taskCategory);
}

async function saveFile(name: string, data: Uint8Array): Promise<void> {
  const target = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(join(homedir(), "Downloads", name)), title: "Save the file of the CPQ task" });
  if (target === undefined) return;
  await vscode.workspace.fs.writeFile(target, data);
  void vscode.window.showInformationMessage(`Saved ${target.fsPath}. It can hold customer data.`);
}

/** Text opens in a read-only tab; any other file asks where to go. Nothing is put in the workspace or unpacked. */
export async function openTaskFileCommand(deps: TaskDeps, row?: TaskRow): Promise<void> {
  if (row?.task === undefined || row.taskFile === undefined) return;
  const { task, taskFile } = row;
  const selected = await resolveRow(deps, row);
  if (selected === null) return;
  const password = await resolvePassword(deps.service, selected);
  if (password === null) return;
  try {
    const { contentType, data } = await withProgress(`Downloading ${taskFile}...`, (signal) => downloadTaskFile(selected.environment, password, task.id, taskFile, signal));
    const name = safeFileName(taskFile);
    if (!isTextFile(contentType, data)) {
      const isZip = data[0] === 0x50 && data[1] === 0x4b;
      await saveFile(isZip && !/\.\w{2,4}$/.test(name) ? `${name}.zip` : name, data);
      return;
    }
    const uri = vscode.Uri.from({ scheme: FILE_SCHEME, path: `/${encodeURIComponent(selected.customer)}/${encodeURIComponent(selected.environment.name)}/${task.id}/${name}` });
    taskFiles.set(uri, new TextDecoder().decode(data));
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
  } catch (error) {
    log(deps.output, `Downloading ${taskFile} of task ${task.id} failed`, error);
    void vscode.window.showErrorMessage(`Could not download ${taskFile}: ${messageOf(error)}`);
  }
}

export function registerTasks(context: vscode.ExtensionContext, deps: TaskDeps): void {
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(FILE_SCHEME, taskFiles),
    vscode.commands.registerCommand("argano.bml.fetchTasks", (row?: TaskRow) => fetchTasksCommand(deps, row)),
    vscode.commands.registerCommand("argano.bml.showMoreTasks", (row?: TaskRow) => showMoreTasksCommand(deps, row)),
    vscode.commands.registerCommand("argano.bml.openTaskFile", (row?: TaskRow) => openTaskFileCommand(deps, row)),
  );
}
