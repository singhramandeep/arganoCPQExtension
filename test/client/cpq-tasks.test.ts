// The real Fetch Tasks, task files and Commerce Operations, with the Explorer rows, against a fake CPQ server.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { env, output, reset, root, seen, setting } from "../helpers/vscode-stub.ts";

const { fetchTasksCommand, openTaskFileCommand, showMoreTasksCommand } = await import("../../src/client/commands/tasks.ts");
const { commerceOperationCommand } = await import("../../src/client/commands/commerce-operations.ts");
const { CpqTaskStore } = await import("../../src/client/cpq-tasks.ts");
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

const newStore = (): InstanceType<typeof CpqTaskStore> => new CpqTaskStore({ get: (key: string) => stored[key], update: async (key: string, value: unknown) => void (stored[key] = structuredClone(value)) } as never);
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

test("nothing is read before the user fetches; then both lists show, grouped and newest first", async () => {
  const [first] = rows("Tasks");
  assert.equal(first.label, "Fetch Tasks");
  assert.equal((await itemOf(first)).command?.command, "argano.bml.fetchTasks");
  assert.equal(rows().find((r) => r.label === "Tasks")?.description, "not fetched");
  assert.equal(calls.length, 0, "opening the Explorer calls nothing");

  serveLists([exportTask(3), exportTask(12, { status: "Failed" }), exportTask(7)]);
  assert.equal(await fetchTasksCommand(deps(), place), true);
  assert.deepEqual(calls.map((c) => c.path), ["/rest/v19/tasks?q={category:{$in:[13,17,26,51,52]}}", "/rest/v19/migrationTasks?expand=categories&offset=0&limit=200"]);
  assert.ok(calls.every((c) => c.method === "GET"));
  assert.match(rows().find((r) => r.label === "Tasks")?.description ?? "", /^as of \d\d:\d\d$/);
  assert.deepEqual(rows("Tasks").map((r) => [r.label, r.description]), [["Data Table Export", "3"], ["Migration: Migrate", "1"]]);
  const exports = rows("Tasks", "Data Table Export");
  assert.deepEqual(exports.map((r) => r.label), ["Export 12", "Export 7", "Export 3"]);
  assert.equal((await itemOf(exports[0])).iconPath?.id, "error");
  assert.equal((await itemOf(exports[1])).iconPath?.id, "pass");
  assert.deepEqual(rows("Tasks", "Migration: Migrate", "Package").map((r) => r.label), ["Commerce"]);
  assert.equal(stored["argano.bml.lastProcessDeployments"], undefined);
});

test("ten tasks are shown, and Show more adds ten", async () => {
  serveLists(Array.from({ length: 25 }, (_, i) => exportTask(i + 1)));
  await fetchTasksCommand(deps(), place);
  let shown = rows("Tasks", "Data Table Export");
  assert.equal(shown.length, 11);
  assert.equal(shown[0].label, "Export 25");
  assert.deepEqual([shown[10].label, shown[10].description], ["Show more", "15 older"]);
  const more = (await itemOf(shown[10])).command;
  assert.equal(more?.command, "argano.bml.showMoreTasks");
  showMoreTasksCommand(deps(), more?.arguments[0] as never);
  showMoreTasksCommand(deps(), more?.arguments[0] as never);
  shown = rows("Tasks", "Data Table Export");
  assert.equal(shown.length, 25);
  assert.equal(shown.at(-1)?.label, "Export 1");
});

test("a long list is read page by page", async () => {
  answers.push(
    ["/rest/v19/tasks?q={category:{$in:[13,17,26,51,52]}}&offset=1", () => Response.json({ items: [exportTask(2)] })],
    ["/rest/v19/tasks?", () => Response.json({ items: [exportTask(1)], hasMore: true })],
    ["/rest/v19/migrationTasks?", () => Response.json({ items: [] })],
  );
  await fetchTasksCommand(deps(), place);
  assert.deepEqual(rows("Tasks", "Data Table Export").map((r) => r.label), ["Export 2", "Export 1"]);
});

test("when one list cannot be read the other one shows with a warning; a refused login is tried once", async () => {
  answers.push(["/rest/v19/tasks?", () => Response.json({ items: [exportTask(1)] })], ["/rest/v19/migrationTasks?", () => new Response("", { status: 403 })]);
  assert.equal(await fetchTasksCommand(deps(), place), true);
  assert.deepEqual(rows("Tasks").map((r) => r.label), ["Not complete", "Data Table Export"]);
  assert.match(seen.messages[0], /The migration tasks could not be read: .*HTTP 403/);

  calls = [];
  answers = [["/rest/", () => new Response("", { status: 401 })]];
  assert.equal(await fetchTasksCommand(deps(), place), false);
  assert.equal(calls.length, 1);
  assert.match(seen.messages.at(-1) ?? "", /Fetch Tasks failed: .*HTTP 401/);
  assert.deepEqual(rows("Tasks").map((r) => r.label), ["Not complete", "Data Table Export"], "the list fetched before stays");

  calls = [];
  answers = [["/rest/", () => new Response("<html>Log in</html>")]];
  assert.equal(await fetchTasksCommand(deps(), place), false);
  assert.equal(calls.length, 2, "no list at all is an error, not an empty list");
});

test("a site without tasks says so, and the list goes away when the environment points to another site", async () => {
  serveLists([], []);
  await fetchTasksCommand(deps(), place);
  assert.deepEqual(rows("Tasks").map((r) => r.label), ["No tasks"]);
  environment().url = "https://other.example.com";
  assert.deepEqual(rows("Tasks").map((r) => r.label), ["Fetch Tasks"]);
});

test("tasks can be read on production", async () => {
  environment().type = "prod";
  serveLists([exportTask(1)]);
  assert.equal(await fetchTasksCommand(deps(), place), true);
  assert.equal(rows("Tasks", "Data Table Export").length, 1);
});

test("a text file of a task opens read-only, and a zip asks where to go", async () => {
  serveLists([exportTask(5, { files: [{ name: "run log", type: "text/plain" }, { name: "datatable_1", type: "application/zip" }] })]);
  await fetchTasksCommand(deps(), place);
  const files = rows("Tasks", "Data Table Export", "Export 5");
  assert.deepEqual(files.map((f) => [f.label, f.description]), [["run log", "text/plain"], ["datatable_1", "application/zip"]]);
  const zip = new Uint8Array([0x50, 0x4b, 3, 4, 0]);
  answers.unshift(
    ["/rest/v19/tasks/5/files/run log", () => new Response("line 1", { headers: { "content-type": "text/plain" } })],
    ["/rest/v19/tasks/5/files/datatable_1", () => new Response(zip, { headers: { "content-type": "application/zip" } })],
  );
  const opened: string[] = [];
  stub.workspace.openTextDocument = async (uri) => {
    opened.push(String(uri));
    return { uri };
  };
  let suggested = "";
  const target = join(root, "saved.zip");
  let choice: unknown = { fsPath: target };
  stub.window.showSaveDialog = async ({ defaultUri }) => {
    suggested = defaultUri.fsPath;
    return choice;
  };
  const click = async (row: Row): Promise<void> => {
    const command = (await itemOf(row)).command;
    assert.equal(command?.command, "argano.bml.openTaskFile");
    await openTaskFileCommand(deps(), command?.arguments[0] as never);
  };
  await click(files[0]);
  assert.deepEqual(opened, ["argano-bml-task-file:/Acme/DEV/5/run log"]);
  assert.equal(suggested, "");

  await click(files[1]);
  assert.match(suggested, /datatable_1\.zip$/);
  assert.ok(!suggested.startsWith(root), "not in the workspace");
  assert.deepEqual(new Uint8Array(readFileSync(target)), zip);
  choice = undefined;
  seen.messages.length = 0;
  await click(files[1]);
  assert.deepEqual(seen.messages, [], "cancelling the dialog saves nothing");
  assert.equal(opened.length, 1);
});

/** CPQ starts task 77 and answers these states, the last one again and again. */
function serveOperation(states: object[]): void {
  let look = 0;
  answers.push(
    ["/rest/v19/commerceProcessSetups/", () => new Response("{ taskId: 77 }", { status: 201 })],
    ["/rest/v19/tasks/77", () => Response.json({ id: 77, name: "Deploy", ...states[Math.min(look++, states.length - 1)] })],
  );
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

test("Cancel only stops watching; the next Fetch Tasks reads the result", async () => {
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

test("nothing of a task is written to the workspace", () => {
  assert.deepEqual(readFileSync(new URL("../../src/client/cpq-tasks.ts", import.meta.url), "utf8").match(/writeFile|writeTextFile/g), null);
  assert.ok(env.startsWith(root));
});
