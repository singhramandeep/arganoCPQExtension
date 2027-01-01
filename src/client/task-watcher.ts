// Watched tasks: looks at each one until it ends, also when the page is closed, and then tells the user. It never starts by itself.

import * as vscode from "vscode";
import { counted } from "../shared/counted.ts";
import { isFinished } from "../shared/cpq-tasks.ts";
import type { CpqTask } from "../shared/cpq-tasks.ts";
import { taskKey, taskOfKey } from "../shared/task-table.ts";
import { endText, isSameWatch, parseWatched, WATCH_EVERY_MS, WATCH_FAILURES, WATCH_LIMIT_MS } from "../shared/task-watch.ts";
import type { WatchedTask } from "../shared/task-watch.ts";
import { CpqHttpError } from "./cpq-api.ts";
import { ownerKey } from "./cpq-tasks.ts";
import type { CpqTaskStore, TaskOwner } from "./cpq-tasks.ts";
import { showErrorMessage, showWarningMessage } from "./dialogs.ts";
import type { EnvironmentService } from "./environment-service.ts";
import { log } from "./files.ts";
import { readTask, readTaskDetails } from "./task-reader.ts";

const WATCHED_KEY = "argano.bml.watchedTasks";
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
type State = Pick<vscode.Memento, "get" | "update">;

interface Running {
  watch: WatchedTask;
  until: number;
  failures: number;
  timer?: ReturnType<typeof setTimeout>;
}

export interface WatcherDeps {
  service: EnvironmentService;
  output: vscode.OutputChannel;
  tasks: CpqTaskStore;
  /** Of this workspace, so that a second window does not offer the same tasks. */
  state: State;
  showTask: (watch: WatchedTask) => Promise<unknown>;
  openFile: (watch: WatchedTask, name: string) => Promise<unknown>;
}

export class TaskWatcher implements vscode.Disposable {
  private readonly deps: WatcherDeps;
  private readonly running: Running[] = [];
  /** Tasks that ended and that the user has not looked at. */
  private ended: { watch: WatchedTask; hasFailed: boolean }[] = [];
  private readonly item: vscode.StatusBarItem;
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;

  constructor(deps: WatcherDeps) {
    this.deps = deps;
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 95);
    this.item.command = "argano.bml.showWatchedTasks";
  }

  isWatched(customer: string, environment: string, key: string): boolean {
    return this.running.some(({ watch }) => watch.customer === customer && watch.environment === environment && watch.key === key);
  }

  start(watch: WatchedTask): void {
    if (this.running.some((one) => isSameWatch(one.watch, watch))) return;
    const one: Running = { watch, until: Date.now() + WATCH_LIMIT_MS, failures: 0 };
    this.running.push(one);
    this.plan(one);
    this.changed();
  }

  stop(watch: WatchedTask): void {
    const index = this.running.findIndex((one) => isSameWatch(one.watch, watch));
    if (index < 0) return;
    clearTimeout(this.running[index].timer);
    this.running.splice(index, 1);
    this.changed();
  }

  /** The environment is deleted. */
  stopAll(customer: string, environment: string): void {
    const isMine = (watch: WatchedTask): boolean => watch.customer === customer && watch.environment === environment;
    this.ended = this.ended.filter(({ watch }) => !isMine(watch));
    for (const { watch } of this.running.filter((one) => isMine(one.watch))) this.stop(watch);
    this.changed();
  }

  /** Asks whether to go on with the tasks of the last session. */
  async offerToContinue(): Promise<void> {
    const left = parseWatched(this.deps.state.get(WATCHED_KEY));
    if (left.length === 0) return;
    const answer = await vscode.window.showInformationMessage(`You were watching ${counted(left.length, "CPQ task")} when VS Code closed: ${left.map(({ name }) => name).join(", ")}.`, "Continue Watching", "Stop");
    if (answer === "Continue Watching") for (const watch of left) this.start(watch);
    else this.changed();
  }

  /** A click on the status bar: the task that ended first, or one that is watched. */
  async show(): Promise<void> {
    const watch = this.ended[0]?.watch ?? this.running[0]?.watch;
    if (watch !== undefined) await this.look(watch);
  }

  /** The user has looked at this task. */
  seen(customer: string, environment: string, key: string): void {
    const left = this.ended.filter(({ watch }) => !(watch.customer === customer && watch.environment === environment && watch.key === key));
    if (left.length === this.ended.length) return;
    this.ended = left;
    this.draw();
  }

  dispose(): void {
    // The stored list stays, for the offer at the next start.
    for (const { timer } of this.running) clearTimeout(timer);
    this.running.length = 0;
    this.item.dispose();
    this.emitter.dispose();
  }

  private async look(watch: WatchedTask): Promise<void> {
    this.seen(watch.customer, watch.environment, watch.key);
    await this.deps.showTask(watch);
  }

  private plan(one: Running): void {
    one.timer = setTimeout(() => void this.check(one), WATCH_EVERY_MS);
  }

  private async check(one: Running): Promise<void> {
    const { service, tasks, output } = this.deps;
    const { watch } = one;
    const owner = service.findEnvironment(watch.customer, watch.environment);
    if (owner === null) return this.stop(watch);
    if (ownerKey(owner) !== watch.site) return this.giveUp(watch, "The environment has another address or login now.");
    if (Date.now() > one.until) return this.giveUp(watch, "It was watched for 4 hours.");
    try {
      // The saved password only: a question would come out of nowhere.
      const password = await service.getPassword(watch.customer, watch.environment);
      if (password === undefined || password === "") return this.giveUp(watch, "The password is not saved.");
      const now = await readTask(owner.environment, password, taskOfKey(watch.key));
      if (!this.running.includes(one)) return;
      if (now === null) {
        tasks.setGone(owner, watch.key);
        return this.giveUp(watch, "CPQ no longer has this task.");
      }
      one.failures = 0;
      if (isFinished(now)) return await this.finish(one, owner, password, now);
      tasks.setTask(owner, now, false);
    } catch (error) {
      if (!this.running.includes(one)) return;
      one.failures++;
      log(output, `Watching task ${taskOfKey(watch.key).id} on ${watch.customer} / ${watch.environment} failed`, error);
      // Not again, also not for the other tasks there: a refused login that is repeated can lock the user.
      if (error instanceof CpqHttpError && error.status === 401) return this.giveUpAll(watch, messageOf(error));
      if (one.failures >= WATCH_FAILURES) return this.giveUp(watch, `CPQ could not be read ${WATCH_FAILURES} times: ${messageOf(error)}`);
    }
    if (this.running.includes(one)) this.plan(one);
  }

  private async finish({ watch }: Running, owner: TaskOwner, password: string, now: CpqTask): Promise<void> {
    let task = now;
    let hasDetails = true;
    try {
      task = (await readTaskDetails(owner.environment, password, now)) ?? now;
    } catch (error) {
      hasDetails = false;
      log(this.deps.output, `Reading the files of task ${now.id} failed`, error);
    }
    this.deps.tasks.setTask(owner, task, hasDetails);
    const hasFailed = task.outcome === "failed";
    this.ended.push({ watch: { ...watch, key: taskKey(task) }, hasFailed });
    this.stop(watch);
    const file = task.files[0]?.name;
    const buttons = ["Show Task", ...(file === undefined ? [] : ["Open File"])];
    const show = hasFailed ? showErrorMessage : vscode.window.showInformationMessage;
    // Not awaited: the notification can stay open for hours.
    void show(endText(this.deps.service.labelOf(watch.customer, watch.environment), task), ...buttons).then(async (answer) => {
      if (answer === "Show Task") await this.look(watch);
      if (answer === "Open File" && file !== undefined) {
        this.seen(watch.customer, watch.environment, watch.key);
        await this.deps.openFile(watch, file);
      }
    });
  }

  private giveUp(watch: WatchedTask, why: string): void {
    this.stop(watch);
    void showWarningMessage(`${watch.name} on ${this.deps.service.labelOf(watch.customer, watch.environment)} is no longer watched. ${why}`);
  }

  /** All tasks of one environment, with one message. */
  private giveUpAll({ customer, environment }: WatchedTask, why: string): void {
    const mine = this.running.filter(({ watch }) => watch.customer === customer && watch.environment === environment);
    for (const { watch } of mine) this.stop(watch);
    void showWarningMessage(`${mine.map(({ watch }) => watch.name).join(", ")} on ${this.deps.service.labelOf(customer, environment)}: no longer watched. ${why}`);
  }

  private changed(): void {
    void this.deps.state.update(WATCHED_KEY, this.running.map(({ watch }) => watch));
    this.draw();
    this.emitter.fire();
  }

  private draw(): void {
    const failed = this.ended.filter(({ hasFailed }) => hasFailed).length;
    if (this.ended.length === 0 && this.running.length === 0) return this.item.hide();
    this.item.text = this.ended.length > 0 ? `$(bell-dot) ${counted(this.ended.length, "CPQ task")} ended${failed === 0 ? "" : `, ${failed} failed`}` : `$(eye) Watching ${counted(this.running.length, "CPQ task")}`;
    this.item.tooltip = [...this.ended.map(({ watch, hasFailed }) => `${hasFailed ? "Failed" : "Ended"}: ${watch.name}`), ...this.running.map(({ watch }) => `Watching: ${watch.name}`)].join("\n");
    this.item.backgroundColor = this.ended.length === 0 ? undefined : new vscode.ThemeColor(failed > 0 ? "statusBarItem.errorBackground" : "statusBarItem.warningBackground");
    this.item.show();
  }
}
