// Holds the known CPQ tasks of each environment, with the Task cache behind them, and the last Process deployments started here
// (in VS Code's own storage).

import * as vscode from "vscode";
import { deploymentKey, parseLastDeployments } from "../shared/commerce-operations.ts";
import type { LastDeployment } from "../shared/commerce-operations.ts";
import type { CpqTask } from "../shared/cpq-tasks.ts";
import { isFinished } from "../shared/cpq-tasks.ts";
import type { Environment } from "../shared/environments.ts";
import { cpqRestBase } from "../shared/environments.ts";
import { criteriaWith, listed, mergeTasks, NEW_TASK_VIEW, taskKey, visibleTasks, withRecord } from "../shared/task-table.ts";
import type { TaskList, TaskRecord, TaskView } from "../shared/task-table.ts";
import { steadyState } from "./steady-state.ts";
import type { State } from "./steady-state.ts";
import type { CachedFile, CacheOwner, TaskCache } from "./task-cache.ts";

const LAST_DEPLOYMENTS_KEY = "argano.bml.lastProcessDeployments";
/** How many rows the Explorer shows, and how many **Show More** adds. */
export const ROWS_SHOWN = 50;
/** Files of production stay in memory; more than this and the oldest goes. */
const MAX_IN_MEMORY = 100 * 1024 * 1024;

export interface TaskOwner {
  customer: string;
  environment: Environment;
}

/** Tasks belong to the site they came from: after a change of the URL or the login they are not shown any more. */
const cacheOwner = ({ customer, environment }: TaskOwner): CacheOwner => ({ customer, environment: environment.name, site: JSON.stringify([cpqRestBase(environment), environment.username, environment.oauthClientId]) });
export const ownerKey = (owner: TaskOwner): string => JSON.stringify(cacheOwner(owner));
const memoryKey = (owner: TaskOwner, key: string, name: string): string => JSON.stringify([ownerKey(owner), key, name]);

/** Another type than non-prod counts as production, as everywhere. */
const isOnDisk = ({ environment }: TaskOwner): boolean => environment.type === "non-prod";

export interface SearchAnswer {
  criteria: string[];
  tasks: readonly CpqTask[];
  /** The criteria whose list was read to the end. */
  complete: readonly string[];
  problems: string[];
}

export class CpqTaskStore implements vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<void>();
  /** Null when the cache has nothing, so that it is read only once. */
  private readonly lists = new Map<string, TaskList | null>();
  private readonly views = new Map<string, TaskView>();
  private readonly shown = new Map<string, number>();
  private readonly inMemory = new Map<string, CachedFile>();
  private readonly state: State;
  private readonly cache: TaskCache;
  private readonly onProblem: (error: unknown) => void;
  readonly onDidChange = this.emitter.event;
  /** Set by the watcher, for the menus of the Explorer. */
  isWatched: (owner: TaskOwner, key: string) => boolean = () => false;

  constructor(globalState: vscode.Memento, cache: TaskCache, onProblem: (error: unknown) => void = () => undefined) {
    this.state = steadyState(globalState);
    this.cache = cache;
    this.onProblem = onProblem;
  }

  /** From memory, or from the cache of an earlier session. */
  listOf(owner: TaskOwner): TaskList | undefined {
    const key = ownerKey(owner);
    const known = this.lists.get(key);
    if (known !== undefined) return known ?? undefined;
    const list = this.cache.readList(cacheOwner(owner));
    this.lists.set(key, list ?? null);
    return list;
  }

  /** The tasks of the last search. */
  recordsOf(owner: TaskOwner): TaskRecord[] {
    const list = this.listOf(owner);
    return list === undefined ? [] : listed(list);
  }

  record(owner: TaskOwner, key: string): TaskRecord | undefined {
    return this.listOf(owner)?.records.find(({ task }) => taskKey(task) === key);
  }

  setAnswer(owner: TaskOwner, { criteria, tasks, complete, problems }: SearchAnswer): void {
    const now = Date.now();
    this.keep(owner, { records: mergeTasks(this.listOf(owner)?.records ?? [], tasks, complete, now), criteria, fetchedAt: now, problems });
  }

  /** One task that was read alone. Its details stay only when it has ended. */
  setTask(owner: TaskOwner, task: CpqTask, hasDetails: boolean): void {
    const list = this.listOf(owner);
    if (list === undefined) return;
    const next = { task, detailsAt: hasDetails && isFinished(task) ? Date.now() : null, goneAt: null };
    this.keep(owner, { ...list, records: withRecord(list.records, next) });
  }

  /** Puts the task in the table also when the last search did not ask for its category. */
  reveal(owner: TaskOwner, { task }: TaskRecord): void {
    const list = this.listOf(owner);
    if (list === undefined) return;
    const criteria = criteriaWith(list.criteria, task);
    if (criteria.length > list.criteria.length) this.keep(owner, { ...list, criteria });
  }

  /** After a change of the type: files that were kept while an environment was not a production one. */
  async forgetProductionFiles(owners: readonly TaskOwner[]): Promise<void> {
    for (const owner of owners) if (!isOnDisk(owner)) await this.cache.forgetFiles(owner.customer, owner.environment.name);
  }

  setGone(owner: TaskOwner, key: string): void {
    const [list, record] = [this.listOf(owner), this.record(owner, key)];
    if (list !== undefined && record !== undefined) this.keep(owner, { ...list, records: withRecord(list.records, { ...record, goneAt: record.goneAt ?? Date.now() }) });
  }

  /** The filters of the page, which count for the Explorer too. */
  viewOf(owner: TaskOwner): TaskView {
    return this.views.get(ownerKey(owner)) ?? NEW_TASK_VIEW;
  }

  setView(owner: TaskOwner, view: TaskView): void {
    const { filters } = this.viewOf(owner);
    this.views.set(ownerKey(owner), view);
    if (filters !== view.filters) this.emitter.fire();
  }

  /** For the Explorer: with the filters of the page, always newest first. */
  rowsOf(owner: TaskOwner): { shown: TaskRecord[]; more: number } {
    const all = visibleTasks(this.recordsOf(owner), { filters: this.viewOf(owner).filters, sort: null });
    const shown = all.slice(0, this.shown.get(ownerKey(owner)) ?? ROWS_SHOWN);
    return { shown, more: all.length - shown.length };
  }

  showMore(owner: TaskOwner): void {
    this.shown.set(ownerKey(owner), (this.shown.get(ownerKey(owner)) ?? ROWS_SHOWN) + ROWS_SHOWN);
    this.emitter.fire();
  }

  fileOf(owner: TaskOwner, key: string, name: string): CachedFile | null {
    return this.inMemory.get(memoryKey(owner, key, name)) ?? (isOnDisk(owner) ? this.cache.readFile(cacheOwner(owner), key, name) : null);
  }

  fileTime(owner: TaskOwner, key: string, name: string): number | null {
    return this.inMemory.get(memoryKey(owner, key, name))?.at ?? (isOnDisk(owner) ? this.cache.fileTime(cacheOwner(owner), key, name) : null);
  }

  /** Only a file of a task that has ended, because a log still grows. False when it is too large to keep. */
  async keepFile(owner: TaskOwner, key: string, name: string, file: CachedFile): Promise<boolean> {
    if (isOnDisk(owner)) return this.cache.writeFile(cacheOwner(owner), key, name, file);
    this.inMemory.set(memoryKey(owner, key, name), file);
    let total = [...this.inMemory.values()].reduce((sum, { data }) => sum + data.byteLength, 0);
    for (const [oldest, { data }] of this.inMemory) {
      if (total <= MAX_IN_MEMORY) break;
      this.inMemory.delete(oldest);
      total -= data.byteLength;
    }
    return this.inMemory.has(memoryKey(owner, key, name));
  }

  /** Bytes on disk and in memory, of one environment or of all. */
  cacheSize(owner?: TaskOwner): number {
    const mine = [...this.inMemory].filter(([key]) => owner === undefined || this.isOf(key, ownerKey(owner)));
    return this.cache.size(owner === undefined ? undefined : cacheOwner(owner)) + mine.reduce((sum, [, { data }]) => sum + data.byteLength, 0);
  }

  /** Resolves when the cache on disk has everything that was kept before. */
  cacheWritten(): Promise<void> {
    return this.cache.settled();
  }

  async clearCache(owner?: TaskOwner): Promise<void> {
    await this.cache.clear(owner === undefined ? undefined : cacheOwner(owner));
    if (owner === undefined) {
      this.lists.clear();
      this.inMemory.clear();
    } else this.drop((key) => key === ownerKey(owner));
    this.emitter.fire();
  }

  /** The environment is deleted. */
  async forget(customer: string, environment: string): Promise<void> {
    await this.cache.forget(customer, environment);
    this.drop((key) => {
      const owner = JSON.parse(key) as CacheOwner;
      return owner.customer === customer && owner.environment === environment;
    });
    this.emitter.fire();
  }

  lastDeployment({ customer, environment }: TaskOwner, process: string): LastDeployment | undefined {
    return this.deployments()[deploymentKey(customer, environment, process)];
  }

  /** Only the newest deployment counts: a second one can start while an older one is watched or read. */
  async setLastDeployment(owner: TaskOwner, process: string, deployment: LastDeployment): Promise<void> {
    if ((this.lastDeployment(owner, process)?.startedAt ?? 0) > deployment.startedAt) return;
    await this.state.update(LAST_DEPLOYMENTS_KEY, { ...this.deployments(), [deploymentKey(owner.customer, owner.environment, process)]: deployment });
    this.emitter.fire();
  }

  dispose(): void {
    this.emitter.dispose();
  }

  private keep(owner: TaskOwner, list: TaskList): void {
    this.lists.set(ownerKey(owner), list);
    // The user still sees the tasks when the disk is full; only the cache lacks them.
    this.cache.writeList(cacheOwner(owner), list).catch(this.onProblem);
    this.emitter.fire();
  }

  private isOf(fileKey: string, owner: string): boolean {
    return (JSON.parse(fileKey) as string[])[0] === owner;
  }

  private drop(isDropped: (owner: string) => boolean): void {
    for (const key of [...this.lists.keys()]) if (isDropped(key)) this.lists.delete(key);
    for (const key of [...this.inMemory.keys()]) if (isDropped((JSON.parse(key) as string[])[0])) this.inMemory.delete(key);
  }

  private deployments(): Record<string, LastDeployment> {
    return parseLastDeployments(this.state.get(LAST_DEPLOYMENTS_KEY));
  }
}
