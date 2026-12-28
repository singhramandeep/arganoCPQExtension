// The real Commerce Operations, with the Explorer rows, against a fake CPQ server.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { env, output, reset, root, seen, setting } from "../helpers/vscode-stub.ts";

const { commerceOperationCommand } = await import("../../src/client/commands/commerce-operations.ts");
const { searchTasks } = await import("../../src/client/commands/tasks.ts");
const { ALL_CRITERIA } = await import("../../src/shared/task-table.ts");
const { CpqTaskStore } = await import("../../src/client/cpq-tasks.ts");
const { TaskCache } = await import("../../src/client/task-cache.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { BmlTreeDataProvider } = await import("../../src/client/bml-tree-view.ts");

type Say = (text: string, ...rest: unknown[]) => Promise<unknown>;
interface Stub {
  window: { showWarningMessage: Say; showSaveDialog?: (options: { defaultUri: { fsPath: string } }) => Promise<unknown>; withProgress: unknown };
  workspace: { openTextDocument: (uri: unknown) => Promise<unknown>; workspaceFolders: unknown };
  Uri: Record<string, unknown>;
}
const stub = (globalThis as unknown as { vscodeStub: Stub }).vscodeStub;
stub.Uri.from = (parts: { scheme: string; path: string }) => ({ ...parts, fsPath: parts.path, toString: () => `${parts.scheme}:${parts.path}` });
const { showWarningMessage, withProgress } = stub.window;
const { openTextDocument } = stub.workspace;
const realFetch = globalThis.fetch;
const realSetTimeout = globalThis.setTimeout;

interface Call {
  method: string;
  path: string;
  body?: unknown;
}
let calls: Call[] = [];
/** Answers by the start of the path after the site; the first one that fits counts. */
let answers: [string, (call: Call) => Response | Promise<Response>][] = [];
let stored: Record<string, unknown> = {};
let service: InstanceType<typeof EnvironmentService>;
let tasks: InstanceType<typeof CpqTaskStore>;
let questions: { text: string; detail: string }[] = [];
let progress: string[] = [];
let isConfirmed = true;

const newStore = (): InstanceType<typeof CpqTaskStore> => new CpqTaskStore({ get: (key: string) => stored[key], update: async (key: string, value: unknown) => void (stored[key] = structuredClone(value)) } as never, new TaskCache(join(root, "storage")));
const deps = () => ({ service, output, tasks });
const place = { customerName: "Acme", environmentName: "DEV" };
const alpha = { ...place, processVarName: "alpha" };
const environment = (): Record<string, unknown> => (setting("customers") as { environments: Record<string, unknown>[] }[])[0].environments[0];

const owner = () => service.findEnvironment("Acme", "DEV") as NonNullable<ReturnType<typeof service.findEnvironment>>;

beforeEach(() => {
  reset();
  calls = [];
  answers = [];
  stored = {};
  questions = [];
  progress = [];
  isConfirmed = true;
  service = new EnvironmentService({ get: async () => "secret" } as never, output);
  tasks = newStore();
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const call = { method: init?.method ?? "GET", path: decodeURIComponent(url.pathname + url.search), ...(typeof init?.body === "string" ? { body: JSON.parse(init.body) as unknown } : {}) };
    calls.push(call);
    return answers.find(([start]) => call.path.startsWith(start))?.[1](call) ?? new Response("", { status: 404 });
  }) as typeof fetch;
  // The waits between two looks at a task are shortened; nothing else in these tests depends on time.
  globalThis.setTimeout = ((run: () => void, ms?: number) => realSetTimeout(run, Math.min(ms ?? 0, 1))) as typeof setTimeout;
  stub.window.showWarningMessage = async (text, options, button) => {
    seen.messages.push(text);
    if (typeof options !== "object" || options === null) return undefined;
    questions.push({ text, detail: (options as { detail: string }).detail });
    return isConfirmed ? button : undefined;
  };
  stub.window.withProgress = (options: { title: string }, run: (progress: unknown, token: unknown) => unknown) =>
    run({ report: ({ message }: { message: string }) => void progress.push(message) }, { onCancellationRequested: (listener: () => void) => void (seen.cancel = listener), isCancellationRequested: false });
});
afterEach(() => {
  globalThis.fetch = realFetch;
  globalThis.setTimeout = realSetTimeout;
  Object.assign(stub.window, { showWarningMessage, withProgress });
  stub.workspace.openTextDocument = openTextDocument;
});

const exportTask = (id: number, more: object = {}) => ({ id, name: `Export ${id}`, category: { lookupCode: "26", displayValue: "Data Table Export" }, status: "Completed", dateModified: `2026-12-${String(id).padStart(2, "0")}T10:00:00Z`, files: [], ...more });
const MIGRATION = { taskId: 900, description: "Package", status: "Successful", date: "2026-12-24T14:41:23.738Z", taskCategory: { value: 19, displayValue: "Migrate" }, categories: { items: [{ categoryLabel: "Commerce", status: "Successful", date: "2026-12-24T14:32:04.359Z" }] } };

function serveLists(items: object[], migrations: object[] = [MIGRATION]): void {
  answers.push(["/rest/v19/tasks?", () => Response.json({ items })], ["/rest/v19/migrationTasks?", () => Response.json({ items: migrations })]);
}

const tree = (): InstanceType<typeof BmlTreeDataProvider> => new BmlTreeDataProvider(service, output, fileURLToPath(new URL("../../resources", import.meta.url)), { shownStatus: async () => null }, tasks, { of: () => undefined });
type Row = NonNullable<Parameters<InstanceType<typeof BmlTreeDataProvider>["getChildren"]>[0]>;
function rows(...path: string[]): Row[] {
  const explorer = tree();
  let node: Row | undefined;
  for (const label of ["Acme", "DEV", ...path]) {
    node = explorer.getChildren(node).find((n) => n.label === label);
    assert.ok(node, `${label} is missing`);
  }
  return explorer.getChildren(node);
}
const itemOf = async (row: Row) => (await tree().getTreeItem(row)) as { description?: string; tooltip?: string; contextValue?: string; iconPath?: { id: string }; command?: { command: string; arguments: unknown[] } };
const processRow = async (name = "alpha") => itemOf(rows("BML", "Commerce").find((r) => r.label === name) as Row);

/** CPQ starts task 77 and answers these states, the last one again and again. */
function serveOperation(states: object[]): void {
  let look = 0;
  answers.push(
    ["/rest/v19/commerceProcessSetups/", () => new Response("{ taskId: 77 }", { status: 201 })],
    ["/rest/v19/tasks/77", () => Response.json({ id: 77, name: "Deploy", ...states[Math.min(look++, states.length - 1)] })],
  );
}

/** Reads both lists, as Search on the page does. */
async function fetchTasksCommand(..._: unknown[]): Promise<boolean> {
  await searchTasks(deps(), owner(), "secret", [...ALL_CRITERIA], new AbortController().signal);
  return true;
}

test("Deploy Process asks once, starts one task, follows it through the queue and shows the result on the row", async () => {
  assert.equal((await processRow()).contextValue, "commerceProcessGroup");
  serveOperation([{ status: "Pending" }, { status: "In Progress" }, { status: "Completed", executionTime: "2026-12-26T10:00:00Z", dateModified: "2026-12-26T10:06:00Z" }]);
  await commerceOperationCommand("deploy", deps(), alpha);
  assert.deepEqual(questions.map((q) => q.text), ["Deploy the whole commerce process alpha on Acme / DEV?"]);
  const posts = calls.filter((c) => c.method === "POST");
  assert.deepEqual(posts, [{ method: "POST", path: "/rest/v19/commerceProcessSetups/alpha/deploymentCenter/actions", body: { category: "DEPLOY_PROCESS", sendEmail: false } }]);
  assert.ok(progress.some((p) => p.includes("waiting in the queue of CPQ (Pending)")));
  assert.ok(progress.some((p) => p.includes("In Progress")));
  assert.equal(seen.messages.at(-1), "alpha on Acme / DEV is deployed.");
  assert.match((await processRow()).description ?? "", /deployed from here \d+ \w+ (\d{4} )?\d\d:\d\d, 6 min$/);
  assert.match((await processRow()).tooltip ?? "", /Task number: 77/);
  assert.doesNotMatch((await processRow("gamma")).description ?? "", /deployed/);
  tasks = newStore();
  assert.match((await processRow()).description ?? "", /deployed from here/, "it is still there after a restart");
});

test("Repopulate Column Data runs alone and is not a deployment", async () => {
  serveOperation([{ status: "Completed" }]);
  await commerceOperationCommand("repopulate", deps(), alpha);
  assert.deepEqual(calls.filter((c) => c.method === "POST").map((c) => c.body), [{ category: "REPOPULATE_COLUMN_DATA", sendEmail: false }]);
  assert.equal(seen.messages.at(-1), "alpha on Acme / DEV has new column data.");
  assert.doesNotMatch((await processRow()).description ?? "", /deploy/);
});

test("on production the menu is not offered and the command refuses, whatever the row says", async () => {
  environment().type = "prod";
  assert.equal((await processRow()).contextValue, "commerceProcessGroupProd");
  for (const operation of ["deploy", "repopulate"] as const) await commerceOperationCommand(operation, deps(), { ...alpha, type: "non-prod" } as never);
  assert.deepEqual(calls, []);
  assert.deepEqual(questions, []);
  assert.match(seen.messages[0], /not available for production/);
  Object.assign(environment(), { type: "prod" });
  (setting("customers") as unknown[]).length = 1;
  await commerceOperationCommand("deploy", deps(), { ...alpha, environmentName: "GONE" });
  await commerceOperationCommand("deploy", deps());
  assert.deepEqual(calls, []);
});

test("Cancel in the question, or a process that is not selected, sends nothing", async () => {
  isConfirmed = false;
  await commerceOperationCommand("deploy", deps(), alpha);
  isConfirmed = true;
  await commerceOperationCommand("deploy", deps(), { ...place, processVarName: "beta" });
  assert.deepEqual(calls, []);
  assert.match(seen.messages.at(-1) ?? "", /not selected in Manage Customer Environments/);
});

test("a deployment that fails says why, on the message and on the row", async () => {
  serveOperation([{ status: "Failed", detailStatus: { message: "Rule X is invalid" } }]);
  await commerceOperationCommand("deploy", deps(), alpha);
  assert.equal(seen.messages.at(-1), "alpha on Acme / DEV was not deployed: task 77 ended with Failed. Rule X is invalid");
  assert.match((await processRow()).description ?? "", /deployment from here failed/);
});

test("a request that CPQ refuses is not a deployment, and one without an answer may be", async () => {
  answers.push(["/rest/v19/commerceProcessSetups/", () => new Response("No access", { status: 403 })]);
  await commerceOperationCommand("deploy", deps(), alpha);
  assert.match(seen.messages.at(-1) ?? "", /^Deploy Process failed: .*HTTP 403.*No access\.$/);
  answers = [["/rest/v19/commerceProcessSetups/", () => Promise.reject(new TypeError("fetch failed"))]];
  await commerceOperationCommand("deploy", deps(), alpha);
  assert.match(seen.messages.at(-1) ?? "", /fetch failed\. CPQ may have started it all the same/);
  answers = [["/rest/v19/commerceProcessSetups/", () => new Response("{}", { status: 201 })]];
  await commerceOperationCommand("deploy", deps(), alpha);
  assert.match(seen.messages.at(-1) ?? "", /gave no task number/);
  assert.equal(calls.filter((c) => c.method === "POST").length, 3, "nothing is sent a second time");
  assert.doesNotMatch((await processRow()).description ?? "", /deploy/);
});

test("Cancel only stops watching; the next search reads the result", async () => {
  answers.push(["/rest/v19/commerceProcessSetups/", () => new Response('{"taskId":77}', { status: 201 })]);
  answers.push(["/rest/v19/tasks/77", () => {
    seen.cancel?.();
    return Response.json({ id: 77, status: "In Progress" });
  }]);
  await commerceOperationCommand("deploy", deps(), alpha);
  assert.equal(seen.messages.at(-1), "Stopped watching task 77. It continues on Acme / DEV; it is not cancelled.");
  assert.ok(calls.every((c) => c.method === "GET" || c.path.endsWith("/deploymentCenter/actions")), "no cancel request");
  assert.match((await processRow()).description ?? "", /deployment from here started/);

  answers = [["/rest/v19/tasks/77", () => Response.json({ id: 77, status: "Completed", executionTime: "2026-12-26T10:00:00Z", dateModified: "2026-12-26T10:02:00Z" })]];
  serveLists([]);
  await fetchTasksCommand(deps(), place);
  assert.match((await processRow()).description ?? "", /deployed from here .*, 2 min$/);
  calls = [];
  await fetchTasksCommand(deps(), place);
  assert.ok(!calls.some((c) => c.path.startsWith("/rest/v19/tasks/77")), "a known result is not read again");
});

test("a short network problem does not end the watching, a refused login does", async () => {
  let look = 0;
  answers.push(
    ["/rest/v19/commerceProcessSetups/", () => new Response('{"taskId":77}', { status: 201 })],
    ["/rest/v19/tasks/77", () => (++look < 4 ? new Response("", { status: 503 }) : Response.json({ id: 77, status: "Completed" }))],
  );
  await commerceOperationCommand("deploy", deps(), alpha);
  assert.equal(seen.messages.at(-1), "alpha on Acme / DEV is deployed.");

  look = 0;
  answers[1] = ["/rest/v19/tasks/77", () => {
    look++;
    return new Response("", { status: 401 });
  }];
  await commerceOperationCommand("deploy", deps(), alpha);
  assert.equal(look, 1);
  assert.match(seen.messages.at(-1) ?? "", /could not be read: .*HTTP 401.*The task itself continues on CPQ\./);
});

test("when two deployments run, the row keeps the newest one", async () => {
  const older = { taskId: 1, startedAt: 1, outcome: "running" as const };
  await tasks.setLastDeployment(owner(), "alpha", { taskId: 99, startedAt: Date.now() + 60_000, outcome: "running" });
  serveOperation([{ status: "Completed" }]);
  await commerceOperationCommand("deploy", deps(), alpha);
  assert.equal(tasks.lastDeployment(owner(), "alpha")?.taskId, 99);
  assert.equal(older.taskId, 1);
});

test("the result of an old deployment does not replace one that started while it was read", async () => {
  await tasks.setLastDeployment(owner(), "alpha", { taskId: 10, startedAt: 1000, outcome: "running" });
  answers.push(["/rest/v19/tasks/10", async () => {
    await tasks.setLastDeployment(owner(), "alpha", { taskId: 11, startedAt: 2000, outcome: "running" });
    return Response.json({ id: 10, status: "Completed" });
  }]);
  serveLists([]);
  await fetchTasksCommand(deps(), place);
  assert.equal(tasks.lastDeployment(owner(), "alpha")?.taskId, 11);
});

test("a deployment on another site is not shown after the URL changed, and its task is not read there", async () => {
  await tasks.setLastDeployment(owner(), "alpha", { taskId: 10, startedAt: 1000, outcome: "running" });
  assert.match((await processRow()).description ?? "", /deployment from here started/);
  environment().url = "https://other.example.com";
  assert.doesNotMatch((await processRow()).description ?? "", /deployment/);
  serveLists([]);
  await fetchTasksCommand(deps(), place);
  assert.ok(!calls.some((c) => c.path.startsWith("/rest/v19/tasks/10")));
});

test("time in the queue is not counted as the duration of a deployment", async () => {
  serveOperation([{ status: "Completed", dateAdded: "2026-12-26T09:40:00Z", dateModified: "2026-12-26T10:05:00Z" }]);
  await commerceOperationCommand("deploy", deps(), alpha);
  assert.match((await processRow()).description ?? "", /deployed from here \d+ \w+ (\d{4} )?\d\d:\d\d$/);
});

test("no module of the tasks knows the workspace folder", () => {
  for (const name of ["cpq-tasks", "task-cache", "task-reader", "task-watcher", "commands/tasks"]) assert.doesNotMatch(readFileSync(new URL(`../../src/client/${name}.ts`, import.meta.url), "utf8"), /workspaceFolders|writeTextFile/);
  assert.ok(env.startsWith(root));
});
