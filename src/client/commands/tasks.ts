// "BML: Search Tasks": the CPQ Tasks page of an environment, the files of a task, and the Task cache. Only the page can cancel or
// delete a task, when the user turned that on, and never on production.

import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";
import { withTaskState } from "../../shared/commerce-operations.ts";
import { counted } from "../../shared/counted.ts";
import { isFinished, safeFileName } from "../../shared/cpq-tasks.ts";
import type { CpqTask } from "../../shared/cpq-tasks.ts";
import { withTook } from "../../shared/elapsed.ts";
import { environmentLabel, environmentTitle, placeFor } from "../../shared/environment-tags.ts";
import { commerceProcessesOf, isReadOnly } from "../../shared/environments.ts";
import type { Environment } from "../../shared/environments.ts";
import { READ_ONLY_TASKS } from "../../shared/read-only.ts";
import type { ReasonCode } from "../../shared/service-contract.ts";
import { canCopy, sizeText, taskFileContent, textOf } from "../../shared/task-files.ts";
import type { TaskFileContent } from "../../shared/task-files.ts";
import { ALL_CRITERIA, canCancel, canDelete, categoriesOf, isOpen, mayChangeTasks, NO_TASK_FILTERS, OTHER_MIGRATIONS, parseCriteria, parseTaskFilters, TASK_COLUMNS, taskKey, visibleTasks, withTaskSort, withTaskTick } from "../../shared/task-table.ts";
import type { TaskRecord, TaskView } from "../../shared/task-table.ts";
import { UPDATE_LIMIT_MS, UPDATE_TASKS, WATCH_EVERY_MS } from "../../shared/task-watch.ts";
import type { WatchedTask } from "../../shared/task-watch.ts";
import { accessRefusal, askAccessNow, onDidChangeAccess } from "../access-gate.ts";
import { noteRefused, onPage } from "../action-scope.ts";
import { cancelTask, CpqHttpError, deleteTasks, downloadTaskFile, fetchMigrationTasks, fetchTask, fetchTasks } from "../cpq-api.ts";
import { ownerKey } from "../cpq-tasks.ts";
import type { CpqTaskStore } from "../cpq-tasks.ts";
import { showErrorMessage, showSaveDialog, showWarningMessage } from "../dialogs.ts";
import { registerCommand } from "../register-command.ts";
import type { CachedFile } from "../task-cache.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { withElapsed } from "../progress.ts";
import { hasNumberInTasks, readTask, readTaskDetails } from "../task-reader.ts";
import { TaskWatcher } from "../task-watcher.ts";
import { categoryOptions, fileKey, partKey, removeHtml, statusHtml, tasksHtml, tasksTableHtml } from "../webviews/tasks-html.ts";
import type { TasksPageState } from "../webviews/tasks-html.ts";
import { resolvePassword, resolveSelectedEnvironment } from "../choose-environment.ts";
import type { SelectedEnvironment } from "../choose-environment.ts";

const FILE_SCHEME = "argano-bml-task-file";
const ALLOW_SETTING = "bml.tasks.allowCancelAndDelete";

export interface TaskDeps {
  service: EnvironmentService;
  output: vscode.OutputChannel;
  tasks: CpqTaskStore;
}

/** A row of the CPQ Explorer that a task command can start from. */
export interface TaskRow {
  customerName?: string;
  environmentName?: string;
  task?: CpqTask;
}

/** The page can send anything, so each value is checked where it is used. */
type PageMessage = Readonly<Record<string, unknown>>;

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
    return this.texts.get(uri.toString()) ?? "This file is no longer in memory. Open it again from the CPQ Tasks page.";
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
const labelOf = ({ customer, environment }: SelectedEnvironment): string => environmentLabel(customer, environment);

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

/** Reads the lists that the criteria ask for. Throws when nothing could be read. */
export async function searchTasks(deps: TaskDeps, selected: SelectedEnvironment, password: string, criteria: string[], signal: AbortSignal): Promise<void> {
  const { environment } = selected;
  const categories = categoriesOf(criteria);
  const lists = [
    ...(categories.length === 0 ? [] : [{ what: "tasks", covers: categories.map(String), read: () => fetchTasks(environment, password, signal, categories) }]),
    ...(criteria.includes(OTHER_MIGRATIONS) ? [{ what: "migration tasks", covers: [OTHER_MIGRATIONS], read: () => fetchMigrationTasks(environment, password, signal) }] : []),
  ];
  const tasks: CpqTask[] = [];
  const complete: string[] = [];
  const problems: string[] = [];
  for (const { what, covers, read } of lists) {
    try {
      tasks.push(...(await read()));
      complete.push(...covers);
    } catch (error) {
      // A refused login is not tried a second time, and a list without anything in it would look like "no tasks".
      if (signal.aborted || problems.length === lists.length - 1 || (error instanceof CpqHttpError && error.status === 401)) throw error;
      log(deps.output, `Fetching the ${what} of ${labelOf(selected)} failed`, error);
      problems.push(`The ${what} could not be read: ${messageOf(error)}`);
    }
  }
  await finishLastDeployments(deps, selected, password, signal);
  signal.throwIfAborted();
  deps.tasks.setAnswer(selected, { criteria, tasks, complete, problems });
}

async function saveFile(name: string, data: Uint8Array): Promise<void> {
  const target = await showSaveDialog({ defaultUri: vscode.Uri.file(join(homedir(), "Downloads", safeFileName(name))), title: "Save the file of the CPQ task" });
  if (target === undefined) return;
  await vscode.workspace.fs.writeFile(target, data);
  void vscode.window.showInformationMessage(`Saved ${target.fsPath}. It can hold customer data.`);
}

const watchedTask = (owner: SelectedEnvironment, task: CpqTask): WatchedTask => ({ customer: owner.customer, environment: owner.environment.name, key: taskKey(task), name: task.name, site: ownerKey(owner) });

interface OpenPage {
  panel: vscode.WebviewPanel;
  open: (key: string) => Promise<void>;
  openFile: (key: string, name: string) => Promise<void>;
}

export class TaskPages implements vscode.Disposable {
  private readonly deps: TaskDeps;
  private readonly watcher: TaskWatcher;
  private readonly pages = new Map<string, OpenPage>();

  constructor(deps: TaskDeps, watcher: TaskWatcher) {
    this.deps = deps;
    this.watcher = watcher;
  }

  /** `key`: the task to show. */
  async show(row?: TaskRow, key = row?.task === undefined ? undefined : taskKey(row.task)): Promise<OpenPage | null> {
    const selected = await resolveRow(this.deps, row);
    if (selected === null) return null;
    const id = ownerKey(selected);
    let page = this.pages.get(id);
    if (page === undefined) {
      page = this.create(id, selected);
      this.pages.set(id, page);
    } else page.panel.reveal();
    if (key !== undefined) await page.open(key);
    return page;
  }

  dispose(): void {
    for (const { panel } of [...this.pages.values()]) panel.dispose();
  }

  private create(id: string, selected: SelectedEnvironment): OpenPage {
    const { service, tasks, output } = this.deps;
    const { customer, environment } = selected;
    const panel = vscode.window.createWebviewPanel("argano.bml.tasks", `CPQ Tasks: ${environmentTitle(environment)}`, vscode.ViewColumn.Active, { enableScripts: true, enableFindWidget: true, retainContextWhenHidden: true });
    const contents = new Map<string, TaskFileContent>();
    /** The files whose text is on the page, by `partKey`. */
    const shownParts = new Set<string>();
    let busy = "";
    let problem = "";
    let isFresh = false;
    let isStopped = false;
    let updateUntil = 0;
    let isClosed = false;
    let isDrawn = false;
    /** The row to go to when the page has been drawn. */
    let toShow: string | null = null;
    const closed = new AbortController();

    const records = (): TaskRecord[] => tasks.recordsOf(selected);
    const view = (): TaskView => tasks.viewOf(selected);
    /** Read each time, because the user can change the setting or the type while the page is open. */
    const settingsNow = (): { isAllowed: boolean; current: Environment | undefined } =>
      ({ isAllowed: vscode.workspace.getConfiguration("argano").get<boolean>(ALLOW_SETTING) === true, current: service.findEnvironment(customer, environment.name)?.environment });
    /** Why this person cannot cancel or delete here, for someone who would otherwise see it; null when it is allowed. */
    const refusalNow = (): { reason: ReasonCode; text: string } | null => {
      const { isAllowed, current } = settingsNow();
      if (current === undefined || !mayChangeTasks(isAllowed, { type: current.type })) return null;
      if (isReadOnly(current)) return { reason: "environmentReadOnly", text: READ_ONLY_TASKS };
      return accessRefusal({ needs: ["cancelDeleteTasks"], does: "write", url: current.url });
    };
    const mayChange = (): boolean => mayChangeTasks(settingsNow().isAllowed, settingsNow().current) && refusalNow() === null;
    /** The watcher reads the others. */
    const openTasks = (): TaskRecord[] => records().filter((record) => isOpen(record) && !this.watcher.isWatched(customer, environment.name, taskKey(record.task))).slice(0, UPDATE_TASKS);
    const updates = (): TasksPageState["updates"] => (openTasks().length === 0 ? "off" : isStopped || Date.now() > updateUntil ? "stopped" : "on");
    const watchOf = ({ task }: TaskRecord): WatchedTask => watchedTask(selected, task);
    const criteria = (): string[] => tasks.listOf(selected)?.criteria ?? [...ALL_CRITERIA];

    const draw = async (): Promise<void> => {
      if (isClosed || !isDrawn) return;
      // The cache was cleared: no text of a file stays on the page or in its memory.
      if (tasks.listOf(selected) === undefined) {
        contents.clear();
        shownParts.clear();
      }
      const state: TasksPageState = {
        list: tasks.listOf(selected),
        records: records(),
        view: view(),
        busy,
        problem,
        isFresh,
        updates: updates(),
        mayChange: mayChange(),
        whyNoChange: refusalNow()?.text ?? null,
        isProduction: environment.type === "prod",
        cacheBytes: tasks.cacheSize(selected),
        isWatched: (key) => this.watcher.isWatched(customer, environment.name, key),
        cachedAt: (key, name) => tasks.fileTime(selected, key, name),
        contents,
        shownParts,
        now: Date.now(),
      };
      await panel.webview.postMessage({ type: "draw", status: statusHtml(state), table: tasksTableHtml(state), remove: removeHtml(state), categories: categoryOptions(state.records, state.view.filters.category), isBusy: busy !== "" });
    };

    /** One at a time. Nothing that is shown goes away when it fails. */
    const work = async (what: string, run: (password: string, signal: AbortSignal) => Promise<void>): Promise<boolean> => {
      if (busy !== "") return false;
      busy = what;
      problem = "";
      try {
        const password = await resolvePassword(service, selected);
        if (password === null) return false;
        await draw();
        await withProgress(what, (signal) => run(password, AbortSignal.any([signal, closed.signal])));
        return true;
      } catch (error) {
        if (!(error instanceof Error && error.name === "AbortError")) {
          log(output, `${what} (${labelOf(selected)}) failed`, error);
          problem = messageOf(error);
        }
        return false;
      } finally {
        busy = "";
        await draw();
      }
    };

    const search = async (criteria: string[]): Promise<boolean> => {
      if (criteria.length === 0) {
        void showWarningMessage("Tick at least one category to search for.");
        return false;
      }
      return work(`Fetching the tasks of ${labelOf(selected)}...`, async (password, signal) => {
        await searchTasks(this.deps, selected, password, criteria, signal);
        isFresh = true;
        isStopped = false;
        updateUntil = Date.now() + UPDATE_LIMIT_MS;
      });
    };

    const readDetails = (record: TaskRecord): Promise<boolean> =>
      work(`Reading task ${record.task.id}...`, async (password, signal) => {
        const task = await readTaskDetails(environment, password, record.task, signal);
        if (task === null) tasks.setGone(selected, taskKey(record.task));
        else tasks.setTask(selected, task, true);
        updateUntil = Date.now() + UPDATE_LIMIT_MS;
      });

    const openTask = async (key: string): Promise<void> => {
      const record = tasks.record(selected, key);
      if (record === undefined) return void vscode.window.showInformationMessage("This task is not in the list any more. Select Search to read the tasks again.");
      this.watcher.seen(customer, environment.name, key);
      tasks.reveal(selected, record);
      let next: TaskView = { ...view(), open: key };
      // A filter must not hide the task that was asked for.
      if (!visibleTasks(records(), next).includes(record)) {
        next = { ...next, filters: NO_TASK_FILTERS };
        await panel.webview.postMessage({ type: "clearFilters" });
      }
      tasks.setView(selected, next);
      await draw();
      // CPQ can add the status file of a task a moment after it ended.
      if (record.goneAt === null && (record.detailsAt === null || record.task.files.length === 0)) await readDetails(record);
      if (isDrawn) await panel.webview.postMessage({ type: "show", key });
      else toShow = key;
    };

    const download = async (record: TaskRecord, key: string, name: string): Promise<CachedFile | null> => {
      if (record.goneAt !== null) {
        void showWarningMessage(`${name} is not in the cache, and CPQ no longer has this task.`);
        return null;
      }
      const found: CachedFile[] = [];
      await work(`Downloading ${name}...`, async (password, signal) => {
        found.push({ ...(await downloadTaskFile(environment, password, record.task.id, name, signal)), at: Date.now() });
      });
      const file = found[0];
      if (file === undefined) return null;
      if (!isFinished(record.task)) return file;
      const isKept = await tasks.keepFile(selected, key, name, file).catch((error: unknown) => {
        log(output, `The file of task ${record.task.id} could not be kept in the cache`, error);
        return false;
      });
      if (!isKept) void vscode.window.showInformationMessage(`${name} (${sizeText(file.data.byteLength)}) is not kept in the cache.`);
      return file;
    };

    /** From the cache or CPQ. Null when it could not be read. */
    const contentOf = async (key: string, name: string): Promise<{ content: TaskFileContent; raw: Uint8Array } | null> => {
      const record = tasks.record(selected, key);
      if (record === undefined || !record.task.files.some((file) => file.name === name)) return null;
      // The file of a task that has not ended can still grow.
      const kept = isFinished(record.task) ? tasks.fileOf(selected, key, name) : null;
      const file = kept ?? (await download(record, key, name));
      if (file === null) return null;
      const content = taskFileContent(name, file.data);
      contents.set(fileKey(key, name), content);
      await draw();
      return { content, raw: file.data };
    };

    const useFile = async (act: "showFile" | "openFile" | "copyFile" | "downloadFile" | "downloadZip", key: string, name: string, part: unknown): Promise<void> => {
      if (act === "showFile" && shownParts.delete(partKey(key, name, typeof part === "number" ? part : 0))) return draw();
      const found = await contentOf(key, name);
      if (found === null) return;
      const { content, raw } = found;
      if (act === "downloadZip") return saveFile(content.saveName, raw);
      const file = typeof part === "number" ? content.parts[part] : content.parts.length === 1 ? content.parts[0] : undefined;
      if (file === undefined) {
        if (act === "downloadFile") return saveFile(content.saveName, raw);
        return void vscode.window.showInformationMessage(content.parts.length === 0 ? `${name} cannot be shown. Download it instead.` : `${name} has ${counted(content.parts.length, "file")}. Choose one below the task.`);
      }
      const short = safeFileName(file.name);
      if (act === "downloadFile") return saveFile(short, file.data);
      if (!file.isText) return void vscode.window.showInformationMessage(`${short} is not text. Download it instead.`);
      if (act === "showFile") {
        shownParts.add(partKey(key, name, content.parts.indexOf(file)));
        return draw();
      }
      const text = textOf(file.data);
      if (act === "copyFile") {
        if (!canCopy(file)) return void vscode.window.showInformationMessage(`${short} is too large to copy. Download it instead.`);
        await vscode.env.clipboard.writeText(text);
        return void vscode.window.showInformationMessage(`Copied ${short}. It can hold customer data.`);
      }
      const inside = content.isZip ? `${encodeURIComponent(name)}/${part ?? 0}/` : "";
      const uri = vscode.Uri.from({ scheme: FILE_SCHEME, path: `/${encodeURIComponent(customer)}/${encodeURIComponent(environment.name)}/${key}/${inside}${short}` });
      taskFiles.set(uri, text);
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
    };

    /** Asks first, sends once, and says so when nobody knows whether CPQ did it. */
    const change = async (chosen: readonly TaskRecord[], action: "Cancel" | "Delete", detail: string, send: (password: string) => Promise<void>): Promise<boolean> => {
      if (chosen.length === 0 || busy !== "" || !mayChange()) return false;
      const what = chosen.length === 1 ? `${chosen[0].task.name} (task ${chosen[0].task.id})` : counted(chosen.length, "task");
      const button = action === "Cancel" ? "Cancel Task" : `Delete ${counted(chosen.length, "Task")}`;
      const names = chosen.slice(0, 15).map(({ task }) => `${task.id} ${task.name}`).join("\n") + (chosen.length > 15 ? `\nand ${chosen.length - 15} more` : "");
      const answer = await showWarningMessage(`${action} ${what} on ${labelOf(selected)}?`, { modal: true, detail: `${names}\n\n${detail}` }, button);
      // The setting or the type can have changed while the question was open.
      if (answer !== button || !mayChange()) return false;
      return work(`${action === "Cancel" ? "Cancelling" : "Deleting"} ${what}...`, async (password, signal) => {
        for (const { task } of chosen) {
          if (!(await hasNumberInTasks(environment, password, task, signal))) throw new Error(`Nothing was sent. CPQ does not show that number ${task.id} is the migration ${task.name}, so another task could be hit. ${action} it on the CPQ site.`);
        }
        // From here on nobody can take it back.
        signal.throwIfAborted();
        await askAccessNow();
        if (!mayChange()) {
          const refusal = refusalNow();
          if (refusal !== null) noteRefused(refusal.reason);
          throw new Error(`Nothing was sent. ${refusal?.text ?? "The settings of this environment changed, and no longer allow it."}`);
        }
        try {
          await send(password);
        } catch (error) {
          if (error instanceof CpqHttpError) throw error;
          throw new Error(`${messageOf(error)} CPQ may have done it all the same. Select Refresh before you try again.`);
        }
      });
    };

    const cancel = async (record: TaskRecord): Promise<void> => {
      if (!canCancel(record)) return;
      const isSent = await change([record], "Cancel", "CPQ can take a while to stop it. This cannot be undone.", (password) => cancelTask(environment, password, record.task.id));
      if (!isSent) return;
      this.watcher.start(watchOf(record));
      await draw();
    };

    const deleteTicked = async (): Promise<void> => {
      const chosen = records().filter((record) => view().selected.has(taskKey(record.task)) && canDelete(record));
      const keys = chosen.map(({ task }) => taskKey(task));
      let startedAt = 0;
      const isSent = await change(chosen, "Delete", "CPQ removes them from its status log, perhaps with their files. This cannot be undone. What the cache has stays until you clear it.", (password) => {
        startedAt = Date.now();
        return deleteTasks(environment, password, chosen.map(({ task }) => task.id));
      });
      if (!isSent) return;
      tasks.setView(selected, withTaskTick(view(), keys, false));
      if (!(await search(criteria()))) return;
      const notGone = (): TaskRecord[] => chosen.filter(({ task }) => tasks.record(selected, taskKey(task))?.goneAt === null);
      // The list cannot say it of every task: a part of it can have failed, and some categories are not documented.
      const isSure = notGone().length === 0 || (await work("Checking the deleted tasks...", async (password, signal) => {
        for (const { task } of notGone()) if ((await readTask(environment, password, task, signal)) === null) tasks.setGone(selected, taskKey(task));
      }));
      const left = notGone();
      if (!isSure) return void showWarningMessage(`CPQ took the request, but it could not be checked whether ${counted(left.length, "task")} of the ${keys.length} are gone. Select Refresh.`);
      if (left.length > 0) void showWarningMessage(`CPQ still has ${counted(left.length, "task")} of the ${keys.length} that you deleted.`);
      else void vscode.window.showInformationMessage(withTook(`Deleted ${counted(keys.length, "task")} on ${labelOf(selected)}.`, startedAt));
    };

    /** Only while the user can see the page, and only with the saved password. */
    const update = async (): Promise<void> => {
      if (!panel.visible || busy !== "" || updates() !== "on") return;
      const password = await service.getPassword(customer, environment.name);
      if (password === undefined || password === "") return;
      try {
        for (const { task } of openTasks()) {
          const now = await readTask(environment, password, task, closed.signal);
          // Ended: its files are read when the user opens it.
          if (now === null) tasks.setGone(selected, taskKey(task));
          else if (now.status !== task.status || now.message !== task.message) tasks.setTask(selected, now, false);
        }
      } catch (error) {
        if (closed.signal.aborted) return;
        // Not again by itself: a refused login that is repeated can lock the user.
        isStopped = true;
        problem = `Running tasks are no longer updated: ${messageOf(error)}`;
        log(output, `Updating the running tasks of ${labelOf(selected)} failed`, error);
        await draw();
      }
    };
    let isUpdating = false;
    const timer = setInterval(() => {
      if (isUpdating) return;
      isUpdating = true;
      const wasOn = updates() === "on";
      void update().finally(async () => {
        isUpdating = false;
        if (!wasOn && !isStopped && updates() === "stopped") await draw();
      });
    }, WATCH_EVERY_MS);

    const listeners = [tasks.onDidChange(() => void draw()), this.watcher.onDidChange(() => void draw()), onDidChangeAccess(() => void draw()), vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration("argano")) return;
      const now = service.findEnvironment(customer, environment.name);
      // Another address, login or type: this page is about a site that is not there any more. With another tag its title is wrong.
      if (now === null || ownerKey(now) !== id || now.environment.type !== environment.type || environmentTitle(now.environment) !== environmentTitle(environment)) panel.dispose();
      else void draw();
    })];
    panel.onDidDispose(() => {
      isClosed = true;
      closed.abort();
      clearInterval(timer);
      for (const listener of listeners) listener.dispose();
      this.pages.delete(id);
    });

    panel.webview.onDidReceiveMessage(onPage("tasks", async (message: PageMessage) => {
      const { type } = message;
      if (type === "ready") {
        isDrawn = true;
        await draw();
        if (toShow !== null) await panel.webview.postMessage({ type: "show", key: toShow });
        toShow = null;
        return;
      }
      if (type === "search") return void (await search(parseCriteria(message.criteria)));
      if (type === "refresh") return void (await search(criteria()));
      if (type === "stopUpdates" || type === "startUpdates") {
        isStopped = type === "stopUpdates";
        problem = "";
        updateUntil = Date.now() + UPDATE_LIMIT_MS;
        return draw();
      }
      if (type === "clearCache") return void (await clearTaskCache(this.deps, selected));
      if (type === "deleteTasks") return deleteTicked();
      if (type === "filter" || type === "sort") {
        const column = TASK_COLUMNS.find((name) => name === message.column);
        tasks.setView(selected, type === "filter" ? { ...view(), filters: parseTaskFilters(message.filters) } : column === undefined ? view() : withTaskSort(view(), column));
        return draw();
      }
      const key = typeof message.key === "string" ? message.key : "";
      const record = tasks.record(selected, key);
      if (record === undefined) return;
      if (type === "tick") {
        tasks.setView(selected, withTaskTick(view(), [key], message.isOn === true));
        return draw();
      }
      if (type === "openTask") {
        if (view().open !== key) return openTask(key);
        tasks.setView(selected, { ...view(), open: null });
        return draw();
      }
      if (type === "refreshTask") return void (await readDetails(record));
      if (type === "watch") return this.watcher.start(watchOf(record));
      if (type === "unwatch") return this.watcher.stop(watchOf(record));
      if (type === "cancel") return cancel(record);
      if ((type === "showFile" || type === "openFile" || type === "copyFile" || type === "downloadFile" || type === "downloadZip") && typeof message.name === "string") {
        try {
          await useFile(type, key, message.name, message.part);
        } catch (error) {
          log(output, `A file of task ${record.task.id} could not be used`, error);
          void showErrorMessage(`${safeFileName(message.name)}: ${messageOf(error)}`);
        }
      }
    }));

    panel.webview.html = tasksHtml({ place: placeFor(customer, environment), criteria: criteria(), view: view(), nonce: randomBytes(16).toString("hex"), cspSource: panel.webview.cspSource });
    return { panel, open: openTask, openFile: (key, name) => useFile("openFile", key, name, undefined) };
  }
}

/** Without an environment: everything. */
export async function clearTaskCache({ tasks }: TaskDeps, selected?: SelectedEnvironment): Promise<boolean> {
  // A list that is still being written would count as nothing, and would be there after "The task cache is empty".
  await tasks.cacheWritten();
  const bytes = tasks.cacheSize(selected);
  if (bytes === 0) {
    void vscode.window.showInformationMessage("The task cache is empty.");
    return false;
  }
  const where = selected === undefined ? "all environments" : labelOf(selected);
  const answer = await showWarningMessage(`Clear the task cache of ${where} (${sizeText(bytes)})?`, { modal: true, detail: "CPQ may no longer have some of these tasks and files. Nothing changes on the CPQ server." }, "Clear Cache");
  if (answer !== "Clear Cache") return false;
  await tasks.clearCache(selected);
  void vscode.window.showInformationMessage(`Cleared the task cache of ${where}.`);
  return true;
}

export function registerTasks(context: vscode.ExtensionContext, deps: TaskDeps): TaskWatcher {
  const row = ({ customer, environment }: WatchedTask): TaskRow => ({ customerName: customer, environmentName: environment });
  const watcher: TaskWatcher = new TaskWatcher({
    ...deps,
    state: context.workspaceState,
    showTask: (watch) => pages.show(row(watch), watch.key),
    openFile: async (watch, name) => (await pages.show(row(watch), watch.key))?.openFile(watch.key, name),
  });
  const pages = new TaskPages(deps, watcher);
  deps.tasks.isWatched = ({ customer, environment }, key) => watcher.isWatched(customer, environment.name, key);
  const ownerOf = ({ customerName, environmentName }: TaskRow): SelectedEnvironment | null => (customerName === undefined || environmentName === undefined ? null : deps.service.findEnvironment(customerName, environmentName));
  const watchOf = (from: TaskRow): WatchedTask | null => {
    const owner = ownerOf(from);
    return owner === null || from.task === undefined ? null : watchedTask(owner, from.task);
  };
  const forgetProductionFiles = (): void => {
    const owners = deps.service.customers().flatMap(({ name, environments }) => environments.map((environment) => ({ customer: name, environment })));
    deps.tasks.forgetProductionFiles(owners).catch((error: unknown) => log(deps.output, "The task files of a production environment could not be removed", error));
  };
  forgetProductionFiles();
  context.subscriptions.push(
    watcher,
    pages,
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("argano.bml.customers")) forgetProductionFiles();
    }),
    vscode.workspace.registerTextDocumentContentProvider(FILE_SCHEME, taskFiles),
    registerCommand("argano.bml.searchTasks", async (from?: TaskRow) => (await pages.show(from)) !== null),
    registerCommand("argano.bml.showWatchedTasks", () => watcher.show()),
    registerCommand("argano.bml.clearTaskCache", () => clearTaskCache(deps)),
    registerCommand("argano.bml.watchTask", (from?: TaskRow) => {
      const watch = from === undefined ? null : watchOf(from);
      if (watch !== null) watcher.start(watch);
    }),
    registerCommand("argano.bml.stopWatchingTask", (from?: TaskRow) => {
      const watch = from === undefined ? null : watchOf(from);
      if (watch !== null) watcher.stop(watch);
    }),
    registerCommand("argano.bml.showMoreTasks", (from?: TaskRow) => {
      const owner = from === undefined ? null : ownerOf(from);
      if (owner !== null) deps.tasks.showMore(owner);
    }),
  );
  void watcher.offerToContinue();
  return watcher;
}
