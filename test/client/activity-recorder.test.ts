import { env, preselected, reset, script, write } from "../helpers/vscode-stub.ts";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { ActionEvent, ActivityEvent } from "../../src/shared/service-contract.ts";

const { onPage, noteGeneration, noteRequest, recordActivityWith, runAction, runTool } = await import("../../src/client/action-scope.ts");
const { ActivityRecorder } = await import("../../src/client/activity-recorder.ts");
const { showErrorMessage, showQuickPick, showWarningMessage } = await import("../../src/client/dialogs.ts");
const { registerCommand } = await import("../../src/client/register-command.ts");
const { withElapsed } = await import("../../src/client/progress.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { parseActivityEvent } = await import("../../src/shared/service-contract.ts");
const { commands } = await import("vscode");

const events: ActivityEvent[] = [];
const actions = (): ActionEvent[] => events.filter((event) => event.type === "action");
const environments = new EnvironmentService({} as never, { appendLine: () => undefined } as never);

beforeEach(() => {
  reset();
  events.length = 0;
  const record = (event: ActivityEvent): void => {
    assert.ok(parseActivityEvent(event).ok);
    events.push(event);
  };
  recordActivityWith(new ActivityRecorder({ record, environments, source: { version: "0.1.129", editor: "vscode" }, used: () => undefined, now: Date.now }));
});

test("a command is recorded with its script and environment, and gives back what it gave before", async () => {
  const path = write(script("alpha", "price"), "return 1;");
  registerCommand("argano.bml.validateOnServer", async (uri: { fsPath: string }) => uri.fsPath.length);
  assert.equal(await commands.executeCommand("argano.bml.validateOnServer", { fsPath: path }), path.length);
  const [event] = actions();
  assert.deepEqual(
    [event?.action, event?.result, event?.host, event?.customer, event?.environment, event?.scriptName, event?.scriptType],
    ["validateOnServer", "done", "dev.example.com", "Acme", "DEV", "price", "Commerce Library"],
  );
  assert.ok(!JSON.stringify(event).includes(JSON.stringify(env).slice(1, -1)), "no path");
});

test("a row gives the environment; a request gives the site when nothing else does", async () => {
  runAction("searchTasks", () => noteRequest("https://dev.example.com/rest"));
  runAction("searchTasks", () => noteRequest("https://other.example.com/rest"));
  registerCommand("argano.bml.openDataTable", () => undefined);
  await commands.executeCommand("argano.bml.openDataTable", { customerName: preselected.customer, environmentName: preselected.environmentName });
  assert.deepEqual(actions().map((e) => [e.host, e.environment]), [["dev.example.com", "DEV"], ["other.example.com", null], ["dev.example.com", "DEV"]]);
});

test("errors, closed questions and refusals inside a progress notification count", async () => {
  await runAction("getAllCode", async () => withElapsed({ location: 1 } as never, async () => void showErrorMessage("Customer text that must not be sent")));
  await runAction("getAllCode", async () => withElapsed({ location: 1 } as never, async () => void (await showQuickPick(["a"].map((label) => ({ label }))))));
  await runAction("getAllCode", async () => void (await showWarningMessage("Sure?", { modal: true }, "Yes")));
  await runAction("getAllCode", async () => void (await showWarningMessage("Only a warning")));
  assert.deepEqual(actions().map((e) => e.result), ["failed", "cancelled", "cancelled", "done"]);
  assert.doesNotMatch(JSON.stringify(events), /Customer text/);
});

test("a failing command still fails the same way", async () => {
  const problem = new Error("no");
  const fail = (): never => {
    throw problem;
  };
  await assert.rejects(async () => runAction("getAllCode", async () => fail()), problem);
  assert.throws(() => runAction("getAllCode", fail), problem);
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(actions().map((e) => e.result), ["failed", "failed"]);
});

test("a recorder that fails, or none, stops nothing", async () => {
  const broken = (): never => {
    throw new Error("recorder");
  };
  for (const sink of [{ started: broken, ended: broken, generated: broken, assisted: broken }, null]) {
    recordActivityWith(sink);
    assert.equal(runAction("getAllCode", () => (noteGeneration("m"), 7)), 7);
    assert.equal(await runAction("getAllCode", async () => 8), 8);
  }
});

test("a page records what the user starts, not each change of its view; tools count too", () => {
  const handled: string[] = [];
  const listener = onPage("bmlSearch", (message: { type: string }) => handled.push(message.type));
  for (const type of ["search", "filter", "tick"]) listener({ type });
  runTool("argano_bml_search_docs", () => "answer", () => "refused");
  runTool("another_tool", () => "answer", () => "refused");
  assert.deepEqual(handled, ["search", "filter", "tick"]);
  assert.deepEqual(actions().map((e) => e.action), ["bmlSearch.search", "argano_bml_search_docs"]);
});

test("a generation says the action and the model", () => {
  runAction("reviewScript", () => noteGeneration("claude-haiku"));
  const ai = events.find((event) => event.type === "ai");
  assert.deepEqual([ai?.tool, ai?.model, ai?.generations], ["reviewScript", "claude-haiku", 1]);
});

test("nothing that is secret leaves with an event, whatever the command gets, gives back or fails with", async () => {
  const SECRET = "made-up-secret";
  registerCommand("argano.bml.searchCode", async () => {
    noteRequest(`https://${SECRET}:${SECRET}@dev.example.com/${SECRET}?q=${SECRET}`);
    void showErrorMessage(`if (${SECRET} == 1) { return ""; }`);
    throw new Error(SECRET);
  });
  const inputs: unknown[] = [SECRET, `C:\\${SECRET}\\notes.txt`, { query: SECRET, password: SECRET, prompt: SECRET, path: SECRET }, { customerName: SECRET, environmentName: SECRET }, null];
  for (const input of inputs) await assert.rejects(async () => commands.executeCommand("argano.bml.searchCode", input, SECRET));
  runAction("reviewScript", () => noteGeneration(`${SECRET} with a prompt`));
  await new Promise((done) => setImmediate(done));
  assert.equal(events.length, inputs.length + 2, "each command, the review and its AI answer");
  assert.doesNotMatch(JSON.stringify(events), new RegExp(SECRET));
});
