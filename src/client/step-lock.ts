// One setup step at a time, for all environments and wherever it was started: the settings page, the Explorer or the
// Command Palette. The steps write the same files, so two at once could mix their results.

import * as vscode from "vscode";
import { elapsedText } from "../shared/elapsed.ts";
import type { Clock } from "../shared/elapsed.ts";
import { setupStepNumber, setupStepTitle } from "../shared/environment-setup.ts";
import { environmentKey } from "../shared/environments.ts";
import type { AnySetupStep } from "../shared/environment-setup.ts";
import { withClock } from "./progress.ts";

export interface RunningStep {
  /** Null for something that is not a step, such as Run All Steps between two steps. */
  action: AnySetupStep | null;
  title: string;
  /** `environmentKey` of its environment; empty when the user still has to choose one. */
  place: string;
  startedAt: number;
  /** Only while Run All Steps runs: when it started, and the steps that the user chose. */
  run?: { startedAt: number; steps: readonly AnySetupStep[] };
}

/** What a page or a notification needs to count the seconds. */
function clockOf({ action, startedAt, run }: RunningStep): Clock {
  return { startedAt, number: run === undefined || action === null ? undefined : setupStepNumber(action), totalSince: run?.startedAt };
}

/** What Run All Steps passes to the command of a step. A step that the user starts gets none of it, and asks. */
export interface StepOptions {
  /** Started by something that holds the lock already. */
  isPart: true;
  /** The folders of unselected processes that the user agreed to delete; the others are kept without a question. */
  agreedFolders?: readonly string[];
  /** All Code may be replaced. */
  replaceAllCode?: boolean;
  /** The product families to read, or those of the last time. */
  families?: ReadonlySet<string> | "last";
  /** The companies whose users to get, by login name, or those of the last time. */
  companies?: readonly string[] | "last";
  /** Production users may be kept on this computer. Only for an environment of production. */
  keepProductionUsers?: boolean;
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
    if (options !== undefined) return stepLock.inStep(() => task(source, options));
    const found = environmentIn(source);
    const title = `${setupStepTitle(action)}${found === null ? "" : ` of ${stepLock.labelOf(found.customer, found.name)}`}`;
    const place = found === null ? "" : environmentKey(found.customer, found.name);
    return stepLock.run({ action, title, place }, async () => {
      const ok = await task(source);
      // The step can have asked for its environment in between.
      if (ok) stepLock.succeeded({ action, place: stepLock.running?.place ?? place });
      return ok;
    });
  };
}

export class StepLock implements vscode.Disposable {
  private current: RunningStep | null = null;
  /** What the user sees for an environment that a command names. The extension gives the one of `EnvironmentService`. */
  labelOf = (customer: string, name: string): string => `${customer} / ${name}`;
  /** What the notifications count from. They ask for it each time, because Run All Steps goes from step to step. */
  private readClock = (): Clock => ({ startedAt: 0 });
  private setClock = (_clock: Clock): void => undefined;
  private readonly success = new vscode.EventEmitter<{ action: AnySetupStep; place: string }>();
  /** A step that the user started by itself has finished. */
  readonly onDidSucceed = this.success.event;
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
    // A clock for each run, so a notification that is still open does not count the seconds of the next one.
    let clock: Clock = { startedAt: Date.now() };
    this.readClock = () => clock;
    this.setClock = (next) => void (clock = next);
    this.show(step);
    try {
      return await withClock(this.readClock, task);
    } finally {
      this.current = null;
      this.changed.fire(null);
    }
  }

  /** For whoever holds the lock: what it is doing now. */
  show(step: Omit<RunningStep, "startedAt">): void {
    this.current = { ...step, startedAt: Date.now() };
    this.setClock(clockOf(this.current));
    this.changed.fire(this.current);
  }

  /** A step from the Command Palette knows its environment only when the user has picked it. Later answers change nothing. */
  picked(place: string): void {
    if (this.current?.place !== "") return;
    this.current = { ...this.current, place };
    this.changed.fire(this.current);
  }

  /** For a part of what holds the lock: a command does not always keep the clock of whoever called it. */
  inStep<T>(task: () => Promise<T>): Promise<T> {
    return this.current === null ? task() : withClock(this.readClock, task);
  }

  succeeded(step: { action: AnySetupStep; place: string }): void {
    this.success.fire(step);
  }

  dispose(): void {
    this.changed.dispose();
    this.success.dispose();
  }
}

export const stepLock = new StepLock();
