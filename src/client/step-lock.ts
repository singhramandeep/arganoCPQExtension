// One setup step at a time, for all environments and wherever it was started: the settings page, the Explorer or the
// Command Palette. The steps write the same files, so two at once could mix their results.

import * as vscode from "vscode";
import { elapsedText } from "../shared/elapsed.ts";
import { setupStepTitle } from "../shared/environment-setup.ts";
import { environmentKey } from "../shared/environments.ts";
import type { AnySetupStep } from "../shared/environment-setup.ts";

export interface RunningStep {
  /** Null for something that is not a step, such as Run All Steps between two steps. */
  action: AnySetupStep | null;
  title: string;
  /** `environmentKey` of its environment; empty when the user still has to choose one. */
  place: string;
  startedAt: number;
}

/** What Run All Steps passes to the command of a step. A step that the user starts gets none of it, and asks. */
export interface StepOptions {
  /** Started by something that holds the lock already. */
  isPart: true;
  /** The number of scripts with unsaved changes that the user agreed to replace. */
  agreedUnsaved?: number;
  /** The folders of unselected processes that the user agreed to delete; the others are kept without a question. */
  agreedFolders?: readonly string[];
  /** All Code may be replaced. */
  replaceAllCode?: boolean;
  /** The product families to read, or those of the last time. */
  families?: ReadonlySet<string> | "last";
  /** The user pressed Cancel, which is not a failure. */
  onCancel?: () => void;
  /** Something the user must read in the message at the end of the run. */
  onNote?: (note: string) => void;
}

export const stepOptionsOf = (value: unknown): StepOptions | undefined =>
  typeof value === "object" && value !== null && (value as { isPart?: unknown }).isPart === true ? (value as StepOptions) : undefined;

/** The environment in the argument of a step command, whether it came from the settings page, an Explorer row or a link. */
function environmentIn(source: unknown): { customer: string; name: string } | null {
  const { customer, customerName, environment, environmentName } = (source ?? {}) as { customer?: unknown; customerName?: unknown; environment?: { name?: unknown }; environmentName?: unknown };
  const owner = customer ?? customerName;
  const name = environmentName ?? environment?.name;
  return typeof owner === "string" && typeof name === "string" ? { customer: owner, name } : null;
}

/** The command of a step: it takes the lock, unless what started it holds the lock already. */
export function asStep(action: AnySetupStep, task: (source: unknown, options?: StepOptions) => Promise<boolean>): (source?: unknown, options?: unknown) => Promise<boolean> {
  return (source, given) => {
    const options = stepOptionsOf(given);
    if (options !== undefined) return task(source, options);
    const found = environmentIn(source);
    const title = `${setupStepTitle(action)}${found === null ? "" : ` of ${found.customer} / ${found.name}`}`;
    return stepLock.run({ action, title, place: found === null ? "" : environmentKey(found.customer, found.name) }, () => task(source));
  };
}

export class StepLock implements vscode.Disposable {
  private current: RunningStep | null = null;
  private readonly changed = new vscode.EventEmitter<RunningStep | null>();
  readonly onDidChange = this.changed.event;

  get running(): RunningStep | null {
    return this.current;
  }

  /** Runs it, or tells the user what is running already and gives false. */
  async run<T>(step: Omit<RunningStep, "startedAt">, task: () => Promise<T>): Promise<T | false> {
    if (this.current !== null) {
      void vscode.window.showInformationMessage(`${this.current.title} is still running (${elapsedText(Date.now() - this.current.startedAt)}). Wait until it has finished, or cancel it.`);
      return false;
    }
    this.show(step);
    try {
      return await task();
    } finally {
      this.current = null;
      this.changed.fire(null);
    }
  }

  /** For whoever holds the lock: what it is doing now. */
  show(step: Omit<RunningStep, "startedAt">): void {
    this.current = { ...step, startedAt: Date.now() };
    this.changed.fire(this.current);
  }

  dispose(): void {
    this.changed.dispose();
  }
}

export const stepLock = new StepLock();
