// "Deploy Process..." and "Repopulate Column Data..." of a commerce process row. Each one runs alone, after one
// question, and never on production. The result is followed through the task that CPQ starts.

import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import { askAccessNow } from "../access-gate.ts";
import { stopForChange } from "../change-check.ts";
import { environmentLabel } from "../../shared/environment-tags.ts";
import * as vscode from "vscode";
import { canRunCommerceOperation, COMMERCE_OPERATIONS, NOT_ON_PRODUCTION, withTaskState } from "../../shared/commerce-operations.ts";
import type { CommerceOperation, LastDeployment } from "../../shared/commerce-operations.ts";
import type { CpqTask } from "../../shared/cpq-tasks.ts";
import { isProcessSelected, PROCESS_NOT_SELECTED_MESSAGE, selectedProcessesOf } from "../../shared/selected-processes.ts";
import { CpqHttpError, fetchTask, startCommerceOperation } from "../cpq-api.ts";
import { log } from "../files.ts";
import { withElapsed } from "../progress.ts";
import { withTook } from "../../shared/elapsed.ts";
import { resolvePassword } from "../choose-environment.ts";
import type { SelectedEnvironment } from "../choose-environment.ts";
import type { TaskDeps } from "./tasks.ts";
import { registerCommand } from "../register-command.ts";

/** A row of the CPQ Explorer. Only names are taken from it; the environment comes from the settings. */
export interface ProcessRow {
  customerName?: string;
  environmentName?: string;
  processVarName?: string;
}

/** Between two looks at the task. The first ones follow each other faster, for a short task. */
const POLL_MS = [1500, 3000, 5000];
/** The network can fail for a moment while a long deployment runs. */
const MAX_FAILED_LOOKS = 5;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const sentence = (text: string): string => (text.endsWith(".") ? text : `${text}.`);

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}

type Watched = { task: CpqTask } | { stopped: true };

/** Looks at the task until it ends or the user stops watching. */
async function watch(environment: SelectedEnvironment["environment"], password: string, taskId: number, signal: AbortSignal, onLook: (task: CpqTask) => void): Promise<Watched> {
  let failedLooks = 0;
  for (let look = 0; ; look++) {
    await wait(POLL_MS[Math.min(look, POLL_MS.length - 1)], signal);
    if (signal.aborted) return { stopped: true };
    try {
      const task = await fetchTask(environment, password, taskId, signal);
      failedLooks = 0;
      if (task.outcome === "succeeded" || task.outcome === "failed") return { task };
      onLook(task);
    } catch (error) {
      if (signal.aborted) return { stopped: true };
      // A refused login must not be repeated: that can lock the account.
      if ((error instanceof CpqHttpError && error.status === 401) || ++failedLooks >= MAX_FAILED_LOOKS) throw error;
    }
  }
}

interface OperationRun {
  operation: CommerceOperation;
  process: string;
  /** The process as the user reads it. */
  title: string;
  label: string;
  selected: SelectedEnvironment;
  password: string;
}

/** A repopulation is not a deployment. */
async function remember(tasks: TaskDeps["tasks"], { operation, process, selected }: OperationRun, last: LastDeployment): Promise<void> {
  if (operation === "deploy") await tasks.setLastDeployment(selected, process, last);
}

/** Shows the task until it ends, and then its result. Cancel only stops watching. */
async function follow({ output, tasks }: TaskDeps, run: OperationRun, started: LastDeployment): Promise<void> {
  const { title: process, label, selected, password } = run;
  const { taskId } = started;
  const texts = COMMERCE_OPERATIONS[run.operation];
  const startedAt = Date.now();
  try {
    const title = `${texts.progress} ${process} on ${label}`;
    const watched = await withElapsed({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, (progress, token) => {
      const controller = new AbortController();
      token.onCancellationRequested(() => controller.abort());
      const show = (state: string): void => progress.report({ message: `task ${taskId}${state}. Cancel only stops watching.` });
      show("");
      return watch(selected.environment, password, taskId, controller.signal, (task) => show(task.outcome === "waiting" ? `, waiting in the queue of CPQ (${task.status})` : `, ${task.status}`));
    });
    if ("stopped" in watched) {
      void vscode.window.showInformationMessage(`Stopped watching task ${taskId}. It continues on ${label}; it is not cancelled.`);
      return;
    }
    const { task } = watched;
    await remember(tasks, run, withTaskState(started, task, Date.now(), true));
    log(output, `Task ${taskId} on ${label}: ${task.status}. ${task.message}`.trim());
    if (task.outcome === "succeeded") void vscode.window.showInformationMessage(withTook(`${process} on ${label} ${texts.succeeded}.`, startedAt));
    else void showErrorMessage(`${process} on ${label} ${texts.failed}: task ${taskId} ended with ${task.status}. ${task.message}`.trim());
  } catch (error) {
    log(output, `Watching task ${taskId} on ${label} failed`, error);
    void showWarningMessage(`${sentence(`The result of task ${taskId} on ${label} could not be read: ${messageOf(error)}`)} The task itself continues on CPQ.`);
  }
}

export async function commerceOperationCommand(operation: CommerceOperation, deps: TaskDeps, row?: ProcessRow): Promise<void> {
  const { service, output, tasks } = deps;
  const { customerName: customer, environmentName, processVarName: process } = row ?? {};
  const selected = customer === undefined || environmentName === undefined ? null : service.findEnvironment(customer, environmentName);
  if (selected === null || process === undefined || customer === undefined) {
    void vscode.window.showInformationMessage("Right-click a commerce process in the CPQ Explorer to use Commerce Operations.");
    return;
  }
  const { environment } = selected;
  if (!canRunCommerceOperation(environment.type)) {
    void showErrorMessage(NOT_ON_PRODUCTION);
    return;
  }
  const isStopped = (): boolean => stopForChange(service, customer, environment.name, () => ["commerceOperations"]);
  if (isStopped()) return;
  if (!isProcessSelected(process, selectedProcessesOf(environment))) {
    void showWarningMessage(PROCESS_NOT_SELECTED_MESSAGE);
    return;
  }
  const label = environmentLabel(customer, environment);
  const texts = COMMERCE_OPERATIONS[operation];
  const title = service.processTitle(customer, environment.name, process);
  if ((await showWarningMessage(texts.question(title, label), { modal: true, detail: texts.detail }, texts.button)) !== texts.button) return;
  const password = await resolvePassword(service, selected);
  if (password === null) return;
  await askAccessNow();
  if (isStopped()) return;

  const run: OperationRun = { operation, process, title, label, selected, password };
  const startedAt = Date.now();
  let taskId: number | null;
  try {
    taskId = await startCommerceOperation(environment, password, process, texts.category);
  } catch (error) {
    log(output, `${texts.button} of ${process} on ${label} failed to start`, error);
    // CPQ refused a request that has a status; without one it may have started the task all the same.
    const doubt = error instanceof CpqHttpError ? "" : " CPQ may have started it all the same: look at the tasks on the CPQ site before you try again.";
    void showErrorMessage(`${sentence(`${texts.button} failed: ${messageOf(error)}`)}${doubt}`);
    return;
  }
  if (taskId === null) {
    void showWarningMessage(`CPQ accepted ${texts.button} for ${title} on ${label}, but gave no task number, so the result cannot be followed here. Look at the tasks on the CPQ site.`);
    return;
  }
  log(output, `${texts.button} of ${process} on ${label} started as task ${taskId}`);
  const started: LastDeployment = { taskId, startedAt, outcome: "running" };
  await remember(tasks, run, started);
  await follow(deps, run, started);
}

export function registerCommerceOperations(context: vscode.ExtensionContext, deps: TaskDeps): void {
  context.subscriptions.push(
    registerCommand("argano.bml.deployProcess", (row?: ProcessRow) => commerceOperationCommand("deploy", deps, row)),
    registerCommand("argano.bml.repopulateColumnData", (row?: ProcessRow) => commerceOperationCommand("repopulate", deps, row)),
  );
}
