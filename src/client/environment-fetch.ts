// One Fetch: asks CPQ for all of one kind of data of an environment, and saves it once it has all arrived.
// It ends as completed, cancelled or failed. A setup step says only what it asks and what it saves.

import * as vscode from "vscode";
import type { Environment } from "../shared/environments.ts";
import { withTook } from "../shared/elapsed.ts";
import { setupStepName } from "../shared/environment-setup.ts";
import type { AnySetupStep } from "../shared/environment-setup.ts";
import { accessRefusal, tellRefusal } from "./access-gate.ts";
import { neededInScope, noteRefused } from "./action-scope.ts";
import { resolvePassword } from "./choose-environment.ts";
import type { ChosenEnvironment } from "./choose-environment.ts";
import { showErrorMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { withElapsed } from "./progress.ts";
import type { StepOptions } from "./step-lock.ts";

export interface FetchContext {
  step: AnySetupStep;
  service: EnvironmentService;
  output: vscode.OutputChannel;
  selected: ChosenEnvironment;
  options?: StepOptions;
}

export interface Asking {
  signal: AbortSignal;
  report: (message: string) => void;
}

export interface FetchRun {
  environment: Environment;
  password: string;
  /** Asks CPQ. Cancel ends the fetch, and nothing is saved. */
  ask: <T>(title: string, task: (asking: Asking) => Promise<T>) => Promise<T>;
  /** Asks for something that can also be left out. Cancel ends only this part, and what arrived before is still saved. */
  askExtra: <T>(title: string, task: (asking: Asking) => Promise<T>) => Promise<T>;
  /** Saves what arrived. There is no Cancel here: stopping halfway would leave a mix of old and new files. */
  save: <T>(title: string, task: (report: (message: string) => void) => Promise<T>) => Promise<T>;
  /** Like `save`, for a task that saves everything or nothing: after a failure the files are as they were. */
  saveWhole: <T>(what: string, task: () => Promise<T>) => Promise<T>;
  /** Saves one part before the rest has arrived, for a fetch with so many requests that a cancel must not lose them all. */
  savePart: (name: string, task: () => Promise<void>) => Promise<void>;
}

/** Files of an environment changed because of a fetch, also when it did not come to its end. */
export interface FetchedFiles {
  step: AnySetupStep;
  root: string;
}
const fetched = new vscode.EventEmitter<FetchedFiles>();
export const onDidFetch = fetched.event;

const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

/** What is on disk after a fetch that did not come to its end. */
function leftBehind(isSaving: boolean, parts: readonly string[]): string {
  const saved = parts.length === 0 ? "" : `Saved before that: ${parts.join(", ")}.`;
  if (isSaving) return `${saved} Not everything is saved, so run it again.`.trim();
  return saved === "" ? "No files were changed." : saved;
}

/**
 * Runs one fetch and tells the user how it ended. `work` returns the message for a completed fetch, or null when there
 * was nothing to do or the user stopped at a question. True only for a completed fetch.
 */
export async function runFetch({ step, service, output, selected, options }: FetchContext, work: (run: FetchRun) => Promise<string | null>): Promise<boolean> {
  const { label, root, environment } = selected;
  const refusal = accessRefusal({ needs: neededInScope(), does: "read", url: environment.url });
  if (refusal !== null) {
    noteRefused(refusal.reason);
    tellRefusal(refusal);
    return false;
  }
  const password = await resolvePassword(service, selected);
  if (password === null) return false;

  const name = setupStepName(step);
  const startedAt = Date.now();
  const main = new AbortController();
  const parts: string[] = [];
  let isSaving = false;

  const askWith = async <T>(controller: AbortController, title: string, task: (asking: Asking) => Promise<T>): Promise<T> =>
    withElapsed({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, async (progress, token) => {
      token.onCancellationRequested(() => {
        controller.abort();
        options?.onCancel?.();
      });
      return task({ signal: controller.signal, report: (message) => progress.report({ message }) });
    });

  const run: FetchRun = {
    environment,
    password,
    ask: async (title, task) => {
      const answer = await askWith(main, title, task);
      // A cancel can end the work between two requests; then the answer is not complete.
      main.signal.throwIfAborted();
      return answer;
    },
    askExtra: (title, task) => askWith(new AbortController(), title, task),
    save: async (title, task) => {
      isSaving = true;
      return withElapsed({ location: vscode.ProgressLocation.Notification, title }, (progress) => task((message) => progress.report({ message })));
    },
    saveWhole: async (what, task) => {
      const saved = await withElapsed({ location: vscode.ProgressLocation.Notification, title: `Saving ${what}...` }, task);
      parts.push(what);
      return saved;
    },
    savePart: async (part, task) => {
      isSaving = true;
      await task();
      isSaving = false;
      parts.push(part);
    },
  };

  try {
    const message = await work(run);
    if (message === null) return false;
    const text = withTook(message, startedAt);
    log(output, text);
    void vscode.window.showInformationMessage(text);
    return true;
  } catch (error) {
    const left = leftBehind(isSaving, parts);
    if (main.signal.aborted && !isSaving) {
      log(output, `${name} from ${label} was cancelled. ${left}`);
      void vscode.window.showInformationMessage(`${name} was cancelled. ${left}`);
      return false;
    }
    log(output, `${name} from ${label} failed`, error);
    void showErrorMessage(`${name} failed: ${sentence(error instanceof Error ? error.message : String(error))} ${left}`);
    return false;
  } finally {
    if (isSaving || parts.length > 0) fetched.fire({ step, root });
  }
}
