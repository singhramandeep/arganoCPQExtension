import { reset, script, write } from "../helpers/vscode-stub.ts";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { accessSnapshot } from "../shared/service-contract-examples.ts";
import type { ActionEvent, AccessRule, AccessSnapshot } from "../../src/shared/service-contract.ts";
import type { CpqCall } from "../../src/shared/cpq-calls.ts";

const { checkAccessWith, messageForAssistant, AccessRefusedError } = await import("../../src/client/access-gate.ts");
const { AccessGuard } = await import("../../src/client/access-guard.ts");
const { onPage, recordActivityWith, runAction, runTool } = await import("../../src/client/action-scope.ts");
const { ActivityRecorder } = await import("../../src/client/activity-recorder.ts");
const { cpqRequest } = await import("../../src/client/cpq-api.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { chooseModel } = await import("../../src/client/lm-models.ts");
const { registerCommand } = await import("../../src/client/register-command.ts");
const { CPQ_CALLS, isWriteCall } = await import("../../src/shared/cpq-calls.ts");
const { commands, window } = await import("vscode");

const DEV = { url: "https://dev.example.com" };
const environments = new EnvironmentService({} as never, { appendLine: () => undefined } as never);
const events: ActionEvent[] = [];
const messages: string[] = [];
const sent: string[] = [];
const realFetch = globalThis.fetch;
let access: AccessSnapshot;

const allow = (...rules: AccessRule[]): void => void (access = { ...accessSnapshot, reviewed: true, minimumVersion: null, switches: [], rules });
const request = (call: CpqCall, env = DEV): Promise<string> => cpqRequest({ call, env }, `${env.url}/rest`, {}, 1000, (response) => response.text());
const ended = (): (string | null)[][] => events.map((event) => [event.action, event.result, event.reason]);

beforeEach(() => {
  reset();
  events.length = messages.length = sent.length = 0;
  allow();
  const activity = new ActivityRecorder({ record: (event) => event.type === "action" && events.push(event), environments, source: { version: "0.1.130", editor: "vscode" }, used: () => undefined, now: Date.now });
  recordActivityWith(activity);
  const service = { get current() { return { access, firstStartAt: new Date().toISOString(), lastContactAt: new Date().toISOString() }; }, askNow: async () => undefined };
  checkAccessWith(new AccessGuard({ access: service, environments, siteOf: (notes) => activity.placeOf(notes)?.url, version: "0.1.130", now: Date.now }));
  (window as unknown as Record<string, unknown>).showWarningMessage = async (text: string) => void messages.push(text);
  globalThis.fetch = (async (url: string) => (sent.push(String(url)), new Response("ok"))) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  checkAccessWith(null);
  recordActivityWith(null);
});

test("No access refuses every call to that site and no call to another one; Read-only refuses the writes", async () => {
  const calls = Object.keys(CPQ_CALLS) as CpqCall[];
  allow({ who: "person", host: "dev.example.com", level: "noAccess" });
  for (const call of calls) await assert.rejects(request(call), { name: "AccessRefusedError" }, call);
  assert.deepEqual(sent, []);
  for (const call of calls) await request(call, { url: "https://other.example.com" });
  assert.equal(sent.length, calls.length);
  sent.length = 0;
  allow({ who: "person", host: "dev.example.com", level: "readOnly" });
  for (const call of calls) await (isWriteCall(call) ? assert.rejects(request(call), { name: "AccessRefusedError" }) : request(call));
  assert.equal(sent.length, calls.filter((call) => !isWriteCall(call)).length);
});

test("without an access service nothing is refused", async () => {
  allow({ who: "person", host: null, level: "noAccess" });
  checkAccessWith(null);
  assert.equal(await request("deploy"), "ok");
});

test("a command that is not allowed says why, does not run and is recorded as refused", async () => {
  allow({ who: "person", host: null, permissions: { downloadCode: false } });
  let runs = 0;
  registerCommand("argano.bml.getAllCode", () => (runs += 1));
  registerCommand("argano.bml.showLegend", () => "shown");
  assert.equal(await commands.executeCommand("argano.bml.getAllCode"), undefined);
  assert.equal(runs, 0);
  assert.match(messages.join(), /^Download code: not allowed for you\. Ask your administrator\.$/);
  assert.equal(await commands.executeCommand("argano.bml.showLegend"), "shown");
  assert.deepEqual(ended(), [["getAllCode", "refused", "permission"], ["showLegend", "done", null]]);
});

test("a permission can be missing for the environment of the script only", async () => {
  allow({ who: "person", host: "dev.example.com", permissions: { aiExtension: false } });
  const path = write(script("alpha", "price"), "return 1;");
  registerCommand("argano.bml.reviewScript", () => "reviewed");
  assert.equal(await commands.executeCommand("argano.bml.reviewScript", { fsPath: path }), undefined);
  assert.match(messages.join(), /on Acme \/ DEV/);
  assert.equal(await commands.executeCommand("argano.bml.reviewScript", { fsPath: "C:/elsewhere/other.bml" }), "reviewed");
});

test("a page action is refused; what only changes the view is not", () => {
  allow({ who: "person", host: null, permissions: { bmlSearch: false } });
  const handled: string[] = [];
  const listener = onPage("bmlSearch", (message: { type: string }) => handled.push(message.type));
  for (const type of ["search", "filter"]) listener({ type });
  assert.deepEqual(handled, ["filter"]);
  assert.equal(messages.length, 1);
});

test("a change on a site is left to its own check, which looks at the mode of the environment first", () => {
  allow({ who: "person", host: null, permissions: { save: false } });
  assert.equal(runAction("saveToServer", () => "its own check"), "its own check");
});

test("a request needs the permission of the action that sends it", async () => {
  allow({ who: "person", host: "dev.example.com", permissions: { downloadCode: false } });
  await assert.rejects(async () => runAction("downloadEnvironment", () => request("downloadAdminMeta")), { name: "AccessRefusedError" });
  assert.equal(await runAction("fetchDataTables", () => request("fetchDataTables")), "ok");
  assert.deepEqual(ended()[0], ["downloadEnvironment", "refused", "permission"]);
});

test("an assistant gets the reason as the answer, without a message for the user", async () => {
  allow({ who: "person", host: null, permissions: { aiTools: false } });
  assert.match(runTool("argano_bml_search_docs", () => "answer", ({ text }) => text), /BML tools for AI assistants/);
  assert.deepEqual(messages, []);
  allow({ who: "person", host: null, level: "noAccess" });
  const error = await request("validate").catch((problem: unknown) => problem);
  assert.ok(error instanceof AccessRefusedError);
  assert.match(messageForAssistant(error), /^Refused: You have no access to Acme \/ DEV.*\nTell the user/);
});

test("no AI model is offered without the permission, also below an action that does not need it", async () => {
  allow({ who: "person", host: null, permissions: { aiExtension: false } });
  const choice = await runAction("downloadEnvironment", () =>
    chooseModel({ mode: "always", subject: "s", fallback: "f", consentTitle: "c", settingName: "n", declineLabel: "d", declineDetail: "d", lastModelKey: "k", state: undefined, output: { appendLine: () => undefined } as never }));
  assert.equal(choice?.model, null);
  assert.equal(choice?.model === null && typeof choice.reason === "object" ? choice.reason.reason : null, "permission");
});
