// The real CPQ Tasks page, its files, the Task cache, watched tasks, cancel and delete, against a fake CPQ server.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { output, reset, root, seen, setting, settingsChanged } from "../helpers/vscode-stub.ts";
import type { OpenPage } from "../helpers/vscode-stub.ts";
import type { WatchedTask } from "../../src/shared/task-watch.ts";
import { createZip } from "../../src/shared/zip.ts";

const { clearTaskCache, TaskPages } = await import("../../src/client/commands/tasks.ts");
const { CpqTaskStore, ownerKey } = await import("../../src/client/cpq-tasks.ts");
const { TaskCache } = await import("../../src/client/task-cache.ts");
const { TaskWatcher } = await import("../../src/client/task-watcher.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { BmlTreeDataProvider } = await import("../../src/client/bml-tree-view.ts");

type Ask = (text: string, ...rest: unknown[]) => Promise<unknown>;
interface Stub {
  window: Record<string, unknown> & { showWarningMessage: Ask; showInformationMessage: Ask; showErrorMessage: Ask };
  workspace: Record<string, unknown> & { getConfiguration: () => { update: (key: string, value: unknown) => Promise<void> } };
  Uri: Record<string, unknown>;
}
const stub = (globalThis as unknown as { vscodeStub: Stub }).vscodeStub;
stub.Uri.from = (parts: { scheme: string; path: string }) => ({ ...parts, fsPath: parts.path, toString: () => `${parts.scheme}:${parts.path}` });
const real = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout, setInterval: globalThis.setInterval, window: { ...stub.window }, workspace: { ...stub.workspace } };
let storage = "";
let sessions = 0;

interface Call {
  method: string;
  path: string;
  body?: unknown;
}
let calls: Call[] = [];
let server: Record<string, unknown>[] = [];
let files: Record<string, { type: string; data: Uint8Array | string }> = {};
let refuse: (call: Call) => Response | undefined = () => undefined;
let asked: { text: string; detail: string }[] = [];
let answer: string | undefined;
let saved: { name: string }[] = [];
let opened: string[] = [];
let bar: { text: string; isShown: boolean; backgroundColor?: { id: string } };
let service: InstanceType<typeof EnvironmentService>;
let store: InstanceType<typeof CpqTaskStore>;
let watcher: InstanceType<typeof TaskWatcher>;
let pages: InstanceType<typeof TaskPages>;
let watchedState: Record<string, unknown> = {};
let shownTasks: string[] = [];
let migrations: Record<string, unknown>[] = [];
let watch: WatchedTask;

const place = { customerName: "Acme", environmentName: "DEV" };
const environment = (): Record<string, unknown> => (setting("customers") as { environments: Record<string, unknown>[] }[])[0].environments[0];
const owner = () => service.findEnvironment("Acme", "DEV") as NonNullable<ReturnType<typeof service.findEnvironment>>;
const cpqTask = (id: number, more: object = {}) => ({ id, name: `Export ${id}`, category: { lookupCode: "26", displayValue: "Data Table Export" }, status: "Completed", dateAdded: `12/${id}/2026 1:00 PM`, dateModified: `12/${id}/2026 1:05 PM`, ...more });

/** A new session of VS Code with the same disk. */
function start(): void {
  store = new CpqTaskStore({ get: () => undefined, update: async () => undefined } as never, new TaskCache(storage));
  const deps = { service, output, tasks: store };
  watcher = new TaskWatcher({ ...deps, state: { get: (key: string) => watchedState[key], update: async (key: string, value: unknown) => void (watchedState[key] = structuredClone(value)) } as never, showTask: async ({ key }) => shownTasks.push(key), openFile: async ({ key }, name) => shownTasks.push(`${key} ${name}`) });
  store.isWatched = ({ customer, environment: { name } }, key) => watcher.isWatched(customer, name, key);
  pages = new TaskPages(deps, watcher);
}

beforeEach(() => {
  reset();
  // A folder of its own, because the store of the test before can still be writing.
  storage = join(root, `task-storage-${++sessions}`);
  [calls, server, files, asked, saved, opened, shownTasks, watchedState] = [[], [], {}, [], [], [], [], {}];
  refuse = () => undefined;
  answer = undefined;
  service = new EnvironmentService({ get: async () => "secret" } as never, output);
  migrations = [];
  watch = { customer: "Acme", environment: "DEV", key: "t2", name: "Export 2", site: ownerKey(owner()) };
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const call = { method: init?.method ?? "GET", path: decodeURIComponent(url.pathname + url.search).replace("/rest/v19", ""), ...(typeof init?.body === "string" ? { body: JSON.parse(init.body) as unknown } : {}) };
    calls.push(call);
    const refused = refuse(call);
    if (refused !== undefined) return refused;
    if (call.method === "PATCH") return Response.json({});
    if (call.path === "/tasks/actions/deleteTasks") {
      const { selections } = call.body as { selections: number[] };
      server = server.filter(({ id }) => !selections.includes(id as number));
      return new Response("");
    }
    if (call.path.startsWith("/migrationTasks?")) return Response.json({ items: migrations });
    const migration = migrations.find(({ taskId }) => call.path.startsWith(`/migrationTasks/${String(taskId)}?`));
    if (migration !== undefined) return Response.json(migration);
    if (call.path.startsWith("/tasks?")) return Response.json({ items: server.filter(({ category }) => call.path.includes((category as { lookupCode: string }).lookupCode)) });
    const [, id, isFiles, name] = /^\/tasks\/(\d+)(\/files)?(?:\/(.+))?$/.exec(call.path) ?? [];
    if (name !== undefined && files[name] !== undefined) return new Response(files[name].data as string, { headers: { "content-type": files[name].type } });
    const found = server.find((one) => one.id === Number(id));
    if (found === undefined || name !== undefined) return new Response("", { status: 404 });
    return isFiles === undefined ? Response.json(found) : Response.json({ items: found.status === "Completed" ? Object.entries(files).map(([file, { type }]) => ({ name: file, type })) : [] });
  }) as typeof fetch;
  const ask: Ask = async (text, ...rest) => {
    seen.messages.push(text);
    const isModal = typeof rest[0] === "object" && rest[0] !== null;
    if (isModal) asked.push({ text, detail: (rest[0] as { detail: string }).detail });
    return rest.includes(answer) ? answer : undefined;
  };
  Object.assign(stub.window, {
    showWarningMessage: ask,
    showInformationMessage: ask,
    showErrorMessage: ask,
    showSaveDialog: async ({ defaultUri }: { defaultUri: { fsPath: string } }) => {
      saved.push({ name: defaultUri.fsPath.split(/[\\/]/).at(-1) ?? "" });
      return { fsPath: join(root, "saved", "file") };
    },
    withProgress: (_: unknown, run: (progress: unknown, token: unknown) => unknown) => run({ report: () => undefined }, { onCancellationRequested: () => undefined, isCancellationRequested: false }),
    createStatusBarItem: () => (bar = Object.assign({ text: "", isShown: false }, { show: () => void (bar.isShown = true), hide: () => void (bar.isShown = false), dispose: () => undefined })),
  });
  stub.workspace.openTextDocument = async (uri: unknown) => {
    opened.push(String(uri));
    return { uri };
  };
  start();
});
afterEach(() => {
  pages.dispose();
  watcher.dispose();
  Object.assign(globalThis, { fetch: real.fetch, setTimeout: real.setTimeout, setInterval: real.setInterval });
  Object.assign(stub.window, real.window);
  Object.assign(stub.workspace, real.workspace);
});

interface Drawn {
  type: string;
  status: string;
  table: string;
  remove: string;
}
const drawn = (page: OpenPage): Drawn => page.posted.filter((one): one is Drawn => (one as Drawn).type === "draw").at(-1) as Drawn;
async function openPage(): Promise<OpenPage> {
  await pages.show(place);
  const page = seen.pages.at(-1) as OpenPage;
  await page.send({ type: "ready" });
  return page;
}
const ids = (page: OpenPage): string[] => [...drawn(page).table.matchAll(/data-row="(\w+)"/g)].map((match) => match[1]);
const until = async (what: string, isTrue: () => boolean): Promise<void> => {
  for (let i = 0; i < 300; i++) {
    if (isTrue()) return;
    await new Promise((resolve) => real.setTimeout(resolve, 5));
  }
  assert.fail(what);
};
const allowChanges = (): Promise<void> => stub.workspace.getConfiguration().update("bml.tasks.allowCancelAndDelete", true);

test("nothing is read before Search, and only the ticked categories are asked for", async () => {
  server = [cpqTask(1), cpqTask(3), cpqTask(2, { category: { lookupCode: "13", displayValue: "Data Table Upload" } })];
  const page = await openPage();
  assert.equal(calls.length, 0);
  assert.match(drawn(page).table, /Select <strong>Search/);
  await page.send({ type: "search", criteria: [] });
  assert.equal(calls.length, 0);
  await page.send({ type: "search", criteria: ["26", "nonsense"] });
  assert.deepEqual(calls.map(({ path }) => path), ["/tasks?q={category:{$in:[26]}}"]);
  assert.deepEqual(ids(page), ["t3", "t1"]);
  await page.send({ type: "search", criteria: ["13", "26", "migrations"] });
  assert.deepEqual(calls.slice(1).map(({ path }) => path), ["/tasks?q={category:{$in:[13,26]}}", "/migrationTasks?expand=categories&offset=0&limit=200"]);
  assert.deepEqual(ids(page), ["t3", "t2", "t1"]);
  assert.match(drawn(page).status, /^<div class="head"><div>Fetched /);
});

test("filters and order never call CPQ, and count for the Explorer too", async () => {
  server = [cpqTask(1, { status: "Failed" }), cpqTask(3), cpqTask(2)];
  const page = await openPage();
  await page.send({ type: "search", criteria: ["26"] });
  const before = calls.length;
  await page.send({ type: "filter", filters: { outcome: "succeeded" } });
  await page.send({ type: "sort", column: "name" });
  assert.deepEqual(ids(page), ["t2", "t3"]);
  assert.match(drawn(page).table, /1 hidden by the filters/);
  assert.equal(calls.length, before);
  const explorer = new BmlTreeDataProvider(service, output, fileURLToPath(new URL("../../resources", import.meta.url)), { shownStatus: async () => null }, store, { of: () => undefined } as never, { conflictOf: () => undefined } as never);
  const child = (rows: ReturnType<typeof explorer.getChildren>, label: string) => (rows as { label: string }[]).find((row) => row.label === label) as never;
  const group = child(explorer.getChildren(child(explorer.getChildren(child(explorer.getChildren(), "Acme")), "DEV")), "Tasks");
  assert.match((group as { description: string }).description, /^1 failed · as of/);
  assert.deepEqual((explorer.getChildren(group) as { label: string }[]).map((row) => row.label), ["Export 3", "Export 2"], "always newest first");
  const item = await explorer.getTreeItem(child(explorer.getChildren(group), "Export 3"));
  assert.equal(item.command?.command, "argano.bml.searchTasks");
});

test("a failed list is a warning, a refused login is tried once, and what was there stays", async () => {
  server = [cpqTask(1)];
  refuse = ({ path }) => (path.startsWith("/migrationTasks") ? new Response("", { status: 403 }) : undefined);
  const page = await openPage();
  await page.send({ type: "search", criteria: ["26", "migrations"] });
  assert.match(drawn(page).status, /Not complete.*migration tasks could not be read.*403/);
  calls = [];
  refuse = () => new Response("", { status: 401 });
  await page.send({ type: "refresh" });
  assert.equal(calls.length, 1);
  assert.match(drawn(page).status, /401/);
  assert.deepEqual(ids(page), ["t1"]);
});

test("details are read once for an ended task, and come from the cache in the next session", async () => {
  server = [cpqTask(1)];
  files = { "run.log": { type: "text/plain", data: "line 1" } };
  let page = await openPage();
  await page.send({ type: "search", criteria: ["26"] });
  await page.send({ type: "openTask", key: "t1" });
  assert.match(drawn(page).table, /run\.log/);
  await page.send({ type: "openFile", key: "t1", name: "run.log" });
  assert.match(opened[0], /argano-bml-task-file:.*\/t1\/run\.log$/);
  assert.match(drawn(page).table, /Cached \d/);
  pages.dispose();
  await until("the list on disk", () => new TaskCache(storage).readList(JSON.parse(ownerKey(owner())) as never)?.records[0].detailsAt != null);

  start();
  calls = [];
  page = await openPage();
  assert.match(drawn(page).status, /From cache/);
  await page.send({ type: "openTask", key: "t1" });
  await page.send({ type: "copyFile", key: "t1", name: "run.log" });
  assert.equal(seen.clipboard, "line 1");
  assert.equal(calls.length, 0, "nothing was asked again");

  server = [];
  await page.send({ type: "refresh" });
  assert.match(drawn(page).table, /No longer on CPQ/);
  await page.send({ type: "downloadFile", key: "t1", name: "run.log" });
  assert.deepEqual(saved, [{ name: "run.log" }], "the cached file is still there");
  await page.send({ type: "refreshTask", key: "t1" });
});

test("a zip with one file is that file, and one with several is a list", async () => {
  server = [cpqTask(1)];
  const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
  files = { one: { type: "application/zip", data: createZip([{ path: "prices.csv", data: bytes("a;b") }]) }, many: { type: "application/zip", data: createZip([{ path: "a.log", data: bytes("A") }, { path: "x/b.log", data: bytes("B") }]) } };
  const page = await openPage();
  await page.send({ type: "search", criteria: ["26"] });
  await page.send({ type: "openTask", key: "t1" });
  await page.send({ type: "copyFile", key: "t1", name: "one" });
  assert.equal(seen.clipboard, "a;b");
  await page.send({ type: "copyFile", key: "t1", name: "many" });
  assert.match(seen.messages.at(-1) ?? "", /many has 2 files\. Choose one/);
  await page.send({ type: "copyFile", key: "t1", name: "many", part: 1 });
  assert.equal(seen.clipboard, "B");
  assert.match(drawn(page).table, /a\.log.*x\/b\.log/s);
  await page.send({ type: "downloadFile", key: "t1", name: "many", part: 1 });
  await page.send({ type: "downloadZip", key: "t1", name: "many" });
  await page.send({ type: "downloadFile", key: "t1", name: "one" });
  assert.deepEqual(saved.map(({ name }) => name), ["b.log", "many.zip", "prices.csv"]);
  await page.send({ type: "openFile", key: "t1", name: "other" });
  assert.equal(opened.length, 0, "only files that the task has");
});

test("files of production are never written to disk", async () => {
  environment().type = "prod";
  server = [cpqTask(1)];
  files = { "run.log": { type: "text/plain", data: "line 1" } };
  await allowChanges();
  const page = await openPage();
  await page.send({ type: "search", criteria: ["26"] });
  await page.send({ type: "openTask", key: "t1" });
  await page.send({ type: "copyFile", key: "t1", name: "run.log" });
  calls = [];
  await page.send({ type: "copyFile", key: "t1", name: "run.log" });
  assert.equal(calls.length, 0, "it is in memory");
  const names = existsSync(storage) ? readdirSync(storage, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map(({ name }) => name) : [];
  assert.deepEqual(names.filter((name) => !name.startsWith("list.json")), []);
  await page.send({ type: "tick", key: "t1", isOn: true });
  await page.send({ type: "deleteTasks" });
  assert.equal(drawn(page).remove, "");
  assert.equal(calls.length + asked.length, 0, "the setting does not count on production");
});

test("Clear Cache asks first and removes everything of the environment", async () => {
  server = [cpqTask(1)];
  const page = await openPage();
  await page.send({ type: "search", criteria: ["26"] });
  // At once, while the list is still being written: that one counts too.
  await page.send({ type: "clearCache" });
  assert.match(asked[0].text, /Clear the task cache of Acme \/ DEV \(\d+ B\)/);
  assert.deepEqual(ids(page), ["t1"]);
  answer = "Clear Cache";
  await page.send({ type: "clearCache" });
  assert.match(drawn(page).table, /Select <strong>Search/);
  assert.equal(await clearTaskCache({ service, output, tasks: store }), false, "there is nothing left");
});

test("cancel and delete are hidden and refused until the user turns them on", async () => {
  server = [cpqTask(1), cpqTask(2, { status: "In Progress" })];
  answer = "Cancel Task";
  const page = await openPage();
  await page.send({ type: "search", criteria: ["26"] });
  await page.send({ type: "openTask", key: "t2" });
  assert.doesNotMatch(drawn(page).table, /data-act="cancel"|data-tick/);
  await page.send({ type: "cancel", key: "t2" });
  assert.equal(asked.length, 0);
  await allowChanges();
  await page.send({ type: "sort", column: "id" });
  assert.match(drawn(page).table, /data-act="cancel" data-key="t2"/);
  assert.deepEqual([...drawn(page).table.matchAll(/data-tick="(\w+)"/g)].map((match) => match[1]), ["t1"], "only an ended task can be deleted");
});

test("Cancel is sent once after a question, and the task is watched", async () => {
  await allowChanges();
  server = [cpqTask(2, { status: "In Progress" })];
  const page = await openPage();
  await page.send({ type: "search", criteria: ["26"] });
  await page.send({ type: "cancel", key: "t2" });
  assert.match(asked[0].text, /Cancel Export 2 \(task 2\) on Acme \/ DEV\?/);
  assert.equal(calls.filter(({ method }) => method === "PATCH").length, 0);
  answer = "Cancel Task";
  await page.send({ type: "cancel", key: "t2" });
  assert.deepEqual(calls.filter(({ method }) => method === "PATCH"), [{ method: "PATCH", path: "/tasks/2", body: { status: "Cancellation Requested" } }]);
  assert.equal(watcher.isWatched("Acme", "DEV", "t2"), true);
  watcher.stop(watch);
  refuse = ({ method }) => (method === "PATCH" ? Response.json({ title: "cannot be cancelled" }, { status: 409 }) : undefined);
  await page.send({ type: "cancel", key: "t2" });
  assert.match(drawn(page).status, /409/);
  assert.equal(calls.filter(({ method }) => method === "PATCH").length, 2, "never sent again by itself");
  assert.equal(watcher.isWatched("Acme", "DEV", "t2"), false);
});

test("Delete names the tasks, sends them once and asks CPQ whether they are gone", async () => {
  await allowChanges();
  server = [cpqTask(1), cpqTask(2), cpqTask(3)];
  const page = await openPage();
  await page.send({ type: "search", criteria: ["26"] });
  for (const key of ["t1", "t3"]) await page.send({ type: "tick", key, isOn: true });
  assert.match(drawn(page).remove, /Delete 2 Tasks/);
  answer = "Delete 2 Tasks";
  await page.send({ type: "deleteTasks" });
  assert.match(asked[0].detail, /3 Export 3\n1 Export 1/);
  assert.deepEqual(calls.filter(({ method }) => method === "POST"), [{ method: "POST", path: "/tasks/actions/deleteTasks", body: { selections: [3, 1] } }]);
  assert.equal(seen.messages.at(-1), "Deleted 2 tasks on Acme / DEV.");
  assert.equal(drawn(page).table.match(/No longer on CPQ/g)?.length, 2);
  assert.match(drawn(page).remove, /disabled>Delete 0 Tasks/);
});

/** The waits between two looks are shortened. */
function hurry(): void {
  globalThis.setTimeout = ((run: () => void, ms?: number) => real.setTimeout(run, ms === 15_000 ? 1 : ms)) as typeof setTimeout;
  globalThis.setInterval = ((run: () => void, ms?: number) => real.setInterval(run, ms === 15_000 ? 3 : ms)) as typeof setInterval;
}

test("a watched task tells the user when it ends, also with the page closed", async () => {
  hurry();
  server = [cpqTask(2, { status: "In Progress" })];
  const page = await openPage();
  await page.send({ type: "search", criteria: ["26"] });
  pages.dispose();
  await page.send({ type: "watch", key: "t2" });
  assert.match(bar.text, /Watching 1 CPQ task$/);
  assert.deepEqual(watchedState["argano.bml.watchedTasks"], [watch]);
  answer = "Open File";
  files = { "run.log": { type: "text/plain", data: "x" } };
  server = [cpqTask(2)];
  await until("the end", () => shownTasks.length > 0);
  assert.match(seen.messages.at(-1) ?? "", /✓ Export 2 \(task 2\) on Acme \/ DEV: Completed after 5 min/);
  assert.deepEqual(shownTasks, ["t2 run.log"]);
  assert.equal(bar.isShown, false, "the user has looked");
  assert.equal(store.record(owner(), "t2")?.task.files.length, 1);
  assert.deepEqual(watchedState["argano.bml.watchedTasks"], []);
});

test("a failed task colours the status bar until the user looks", async () => {
  hurry();
  server = [cpqTask(2, { status: "Failed" })];
  watcher.start(watch);
  await until("the end", () => /ended, 1 failed/.test(bar.text));
  assert.equal(bar.backgroundColor?.id, "statusBarItem.errorBackground");
  await watcher.show();
  assert.deepEqual(shownTasks, ["t2"]);
  assert.equal(bar.isShown, false);
});

test("watching stops after five failures in a row, and when CPQ no longer has the task", async () => {
  hurry();
  refuse = () => new Response("", { status: 503 });
  watcher.start(watch);
  await until("the end", () => !watcher.isWatched("Acme", "DEV", "t2"));
  assert.equal(calls.length, 5);
  assert.match(seen.messages.at(-1) ?? "", /no longer watched\. CPQ could not be read 5 times/);
  refuse = () => undefined;
  watcher.start(watch);
  await until("the end", () => !watcher.isWatched("Acme", "DEV", "t2"));
  assert.match(seen.messages.at(-1) ?? "", /CPQ no longer has this task/);
});

test("at the next start nothing is watched before the user agrees", async () => {
  watchedState = { "argano.bml.watchedTasks": [watch, { broken: true }] };
  await watcher.offerToContinue();
  assert.equal(watcher.isWatched("Acme", "DEV", "t2"), false);
  watchedState = { "argano.bml.watchedTasks": [watch] };
  answer = "Continue Watching";
  await watcher.offerToContinue();
  assert.equal(watcher.isWatched("Acme", "DEV", "t2"), true);
});

test("running tasks are read again only while the page is visible, and an error ends that", async () => {
  hurry();
  server = [cpqTask(1), cpqTask(2, { status: "In Progress" })];
  const page = await openPage();
  await page.view(false);
  await page.send({ type: "search", criteria: ["26"] });
  calls = [];
  await new Promise((resolve) => real.setTimeout(resolve, 40));
  assert.equal(calls.length, 0, "not while it is hidden");
  await page.view(true);
  await until("an update", () => calls.length > 1);
  assert.equal(calls.every(({ path }) => path === "/tasks/2"), true, "only the running one");
  refuse = () => new Response("", { status: 401 });
  await until("the message", () => /no longer updated/.test(drawn(page).status));
  calls = [];
  await new Promise((resolve) => real.setTimeout(resolve, 40));
  assert.equal(calls.length, 0, "a refused login is not repeated");
  refuse = () => undefined;
  server = [cpqTask(1), cpqTask(2)];
  await page.send({ type: "startUpdates" });
  await until("the end", () => store.record(owner(), "t2")?.task.outcome === "succeeded");
});

test("the page goes away when the environment points to another site", async () => {
  const page = await openPage();
  environment().url = "https://other.example.com";
  settingsChanged();
  assert.equal(page.isOpen, false);
  assert.equal(store.listOf(owner()), undefined);
});

const migration = (more: object = {}) => ({ taskId: 1, description: "Package 1", status: "Successful", date: "2026-12-24T14:41:23Z", isDelete: true, isCancel: false, ...more });

test("a migration is deleted only when its number is the same task in the task list of CPQ", async () => {
  await allowChanges();
  migrations = [migration()];
  server = [cpqTask(1)];
  files = { "prices.csv": { type: "text/csv", data: "a" } };
  const page = await openPage();
  await page.send({ type: "search", criteria: ["migrations"] });
  await page.send({ type: "openTask", key: "m1" });
  assert.doesNotMatch(drawn(page).table, /prices\.csv/, "the file of the other task is not shown");
  await page.send({ type: "tick", key: "m1", isOn: true });
  answer = "Delete 1 Task";
  await page.send({ type: "deleteTasks" });
  assert.match(drawn(page).status, /Nothing was sent/);
  assert.equal(calls.filter(({ method }) => method !== "GET").length, 0);
  assert.equal(server.length, 1, "export 1 is still there");

  server = [cpqTask(1, { name: "Package 1", category: { lookupCode: "51", displayValue: "Migration Import" } })];
  await page.send({ type: "deleteTasks" });
  assert.deepEqual(calls.filter(({ method }) => method !== "GET").map(({ body }) => body), [{ selections: [1] }]);
});

test("a file that only the result names can be opened, and a refused list of files says so", async () => {
  server = [cpqTask(1, { result: "datatable_1571422724473" }), cpqTask(2)];
  files = { datatable_1571422724473: { type: "text/plain", data: "3 rows failed" } };
  refuse = ({ path }) => (path.endsWith("/files") ? new Response("", { status: 404 }) : undefined);
  const page = await openPage();
  await page.send({ type: "search", criteria: ["26"] });
  await page.send({ type: "openTask", key: "t1" });
  await page.send({ type: "copyFile", key: "t1", name: "datatable_1571422724473" });
  assert.equal(seen.clipboard, "3 rows failed");
  await page.send({ type: "openTask", key: "t2" });
  assert.match(drawn(page).table, /did not give the list of files \(HTTP 404\)/);

  refuse = () => undefined;
  files = { "status.log": { type: "text/plain", data: "late" } };
  await page.send({ type: "openTask", key: "t2" });
  await page.send({ type: "openTask", key: "t2" });
  assert.match(drawn(page).table, /status\.log/, "a file that came later is found");
});

test("the categories are there before a search, and a filter says when they were not searched", async () => {
  server = [cpqTask(1)];
  const page = await openPage();
  for (const text of ["All categories", "Data Table Upload", "Data Table Export"]) assert.match(page.html(), new RegExp(text));
  assert.match(page.html(), /<option value="26">Data Table Export/);
  await page.send({ type: "search", criteria: ["26"] });
  await page.send({ type: "filter", filters: { category: "26" } });
  assert.deepEqual(ids(page), ["t1"]);
  await page.send({ type: "filter", filters: { category: "Migration: Gone" } });
  assert.match((page.posted.filter((one) => (one as Drawn).type === "draw").at(-1) as { categories: string }).categories, /value="Migration: Gone" selected/, "the filter that counts is shown");
  await page.send({ type: "filter", filters: { category: "13" } });
  assert.match(drawn(page).table, /last search did not ask for Data Table Upload/);
});

test("the text of a file is shown on the page, also when CPQ calls it a binary file", async () => {
  server = [cpqTask(1)];
  files = { status: { type: "application/octet-stream", data: "row 3 <failed>" } };
  const page = await openPage();
  await page.send({ type: "search", criteria: ["26"] });
  await page.send({ type: "openTask", key: "t1" });
  await page.send({ type: "showFile", key: "t1", name: "status" });
  assert.match(drawn(page).table, /<pre class="file"[^>]*>row 3 &lt;failed&gt;<\/pre>/);
  assert.match(drawn(page).table, />Hide</);
  assert.deepEqual([opened, saved], [[], []], "no tab and no question where to save");
  await page.send({ type: "showFile", key: "t1", name: "status", part: 0 });
  assert.doesNotMatch(drawn(page).table, /row 3/);

  await page.send({ type: "showFile", key: "t1", name: "status" });
  answer = "Clear Cache";
  await page.send({ type: "clearCache" });
  await page.send({ type: "search", criteria: ["26"] });
  await page.send({ type: "openTask", key: "t1" });
  assert.doesNotMatch(drawn(page).table, /row 3/, "Clear Cache also clears what the page shows");
});

test("a refused login ends all watching of the environment after one try", async () => {
  hurry();
  server = [cpqTask(2), cpqTask(3)];
  refuse = () => new Response("", { status: 401 });
  watcher.start(watch);
  watcher.start({ ...watch, key: "t3", name: "Export 3" });
  await until("the end of watching", () => !watcher.isWatched("Acme", "DEV", "t2") && !watcher.isWatched("Acme", "DEV", "t3"));
  await new Promise((resolve) => real.setTimeout(resolve, 40));
  assert.ok(calls.length <= 2, `${calls.length} logins`);
  assert.equal(seen.messages.filter((text) => text.includes("no longer watched")).length, 1);
});

test("a task of another address or login is not watched", async () => {
  hurry();
  server = [cpqTask(2)];
  watcher.start({ ...watch, site: "another" });
  await until("the end of watching", () => !watcher.isWatched("Acme", "DEV", "t2"));
  assert.equal(calls.length, 0);
  assert.match(seen.messages.at(-1) ?? "", /another address or login/);
});

test("a delete is not called failed when the list could not be read again", async () => {
  await allowChanges();
  server = [cpqTask(1)];
  migrations = [migration({ taskId: 9 })];
  const page = await openPage();
  await page.send({ type: "search", criteria: ["26", "migrations"] });
  await page.send({ type: "tick", key: "t1", isOn: true });
  answer = "Delete 1 Task";
  refuse = (call) => (call.path.startsWith("/tasks?") ? new Response("", { status: 500 }) : undefined);
  await page.send({ type: "deleteTasks" });
  assert.match(seen.messages.at(-1) ?? "", /^Deleted 1 task on/);
  assert.equal(store.record(owner(), "t1")?.goneAt === null, false);
});

test("Show Task finds a task of a category that the last search left out, and goes to it once the page is there", async () => {
  server = [cpqTask(1)];
  let page = await openPage();
  await page.send({ type: "search", criteria: ["26"] });
  await page.send({ type: "openTask", key: "t1" });
  await page.send({ type: "search", criteria: ["migrations"] });
  assert.deepEqual(ids(page), []);
  pages.dispose();
  await pages.show(place, "t1");
  page = seen.pages.at(-1) as OpenPage;
  assert.equal(page.posted.length, 0);
  await page.send({ type: "ready" });
  assert.deepEqual(ids(page), ["t1"]);
  assert.deepEqual(page.posted.at(-1), { type: "show", key: "t1" });
});

test("files leave the disk when the environment turns out to be a production one", async () => {
  server = [cpqTask(1)];
  files = { "run.log": { type: "text/plain", data: "line 1" } };
  const page = await openPage();
  await page.send({ type: "search", criteria: ["26"] });
  await page.send({ type: "openTask", key: "t1" });
  await page.send({ type: "openFile", key: "t1", name: "run.log" });
  assert.notEqual(store.fileOf(owner(), "t1", "run.log"), null);
  const { customer, environment: dev } = owner();
  await store.forgetProductionFiles([{ customer, environment: dev }]);
  assert.notEqual(store.fileOf(owner(), "t1", "run.log"), null, "a test environment keeps them");
  await store.forgetProductionFiles([{ customer, environment: { ...dev, type: "prod" } }]);
  assert.equal(store.fileOf(owner(), "t1", "run.log"), null);
  assert.notEqual(new TaskCache(storage).readList(JSON.parse(ownerKey(owner())) as never), undefined, "the list stays");
});
