import { reset, script, write } from "../helpers/vscode-stub.ts";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { accessSnapshot } from "../shared/service-contract-examples.ts";
import type { ActionEvent, AccessRule, AccessSnapshot } from "../../src/shared/service-contract.ts";
import type { CpqCall } from "../../src/shared/cpq-calls.ts";

const { askAccessForAssistant, checkAccessWith, messageForAssistant, AccessRefusedError } = await import("../../src/client/access-gate.ts");
const { AccessGuard } = await import("../../src/client/access-guard.ts");
const { onPage, recordActivityWith, runAction, runTool } = await import("../../src/client/action-scope.ts");
const { ActivityRecorder } = await import("../../src/client/activity-recorder.ts");
const { cpqRequest } = await import("../../src/client/cpq-api.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { chooseModel } = await import("../../src/client/lm-models.ts");
const { registerCommand } = await import("../../src/client/register-command.ts");
const { CPQ_CALLS, isWriteCall } = await import("../../src/shared/cpq-calls.ts");
const { Generation } = await import("../../src/client/generations.ts");
const { completeWithModel } = await import("../../src/client/lm-models.ts");
const { assistantWrite } = await import("../../src/client/assistant-writes.ts");
const { commands, window } = await import("vscode");

const DEV = { url: "https://dev.example.com" };
const environments = new EnvironmentService({} as never, { appendLine: () => undefined } as never);
const events: ActionEvent[] = [];
const messages: string[] = [];
const generations: string[] = [];
const sent: string[] = [];
const realFetch = globalThis.fetch;
let access: AccessSnapshot;

const allow = (...rules: AccessRule[]): void => void (access = { ...accessSnapshot, reviewed: true, minimumVersion: null, switches: [], rules, limits: { day: null, month: null, usedDay: 0, usedMonth: 0 } });
const request = (call: CpqCall, env = DEV): Promise<string> => cpqRequest({ call, env }, `${env.url}/rest`, {}, 1000, (response) => response.text());
const ended = (): (string | null)[][] => events.map((event) => [event.action, event.result, event.reason]);

beforeEach(() => {
  reset();
  events.length = messages.length = sent.length = generations.length = 0;
  allow();
  const activity = new ActivityRecorder({ record: (event) => event.type === "action" && events.push(event), environments, source: { version: "0.1.130", editor: "vscode" }, used: () => undefined, now: Date.now });
  recordActivityWith(activity);
  const service = { get current() { return { access, firstStartAt: new Date().toISOString(), lastContactAt: new Date().toISOString() }; }, askNow: async () => undefined,
    takeGeneration: async (id: string) => {
      const { day, usedDay } = access.limits;
      generations.push(`take ${id}`);
      if (day !== null && usedDay >= day) return false;
      access = { ...access, limits: { ...access.limits, usedDay: usedDay + 1 } };
      return true;
    },
    returnGeneration: async (id: string) => {
      generations.push(`return ${id}`);
      access = { ...access, limits: { ...access.limits, usedDay: access.limits.usedDay - 1 } };
    },
  };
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

const model = (answer: () => Promise<string>) => ({ id: "m", name: "m", vendor: "v", family: "f", completeText: answer }) as never;
const token = { isCancellationRequested: false } as never;
const limit = (day: number, usedDay = 0): void => void (access = { ...access, limits: { day, month: null, usedDay, usedMonth: usedDay } });

test("all questions to a model in one action are one generation", async () => {
  limit(1);
  await runAction("downloadEnvironment", () => Promise.all([1, 2, 3].map((n) => completeWithModel(model(async () => `answer ${n}`), "p", token))));
  assert.equal(generations.length, 1);
  assert.equal(access.limits.usedDay, 1);
  await assert.rejects(async () => runAction("downloadEnvironment", () => completeWithModel(model(async () => "more"), "p", token)), { name: "AccessRefusedError" });
  assert.deepEqual(ended().at(-1), ["downloadEnvironment", "refused", "generationLimit"]);
});

test("without an answer the generation is given back; one answer of several keeps it", async () => {
  const fail = async (): Promise<string> => Promise.reject(new Error("no model"));
  await assert.rejects(async () => runAction("fetchDataTables", () => completeWithModel(model(fail), "p", token)));
  assert.equal(access.limits.usedDay, 0);
  await runAction("fetchDataTables", () => completeWithModel(model(async () => "text"), "p", { isCancellationRequested: true } as never));
  assert.equal(access.limits.usedDay, 0, "a cancelled one");
  await runAction("fetchDataTables", async () => {
    await completeWithModel(model(fail), "p", token).catch(() => undefined);
    await completeWithModel(model(async () => "text"), "p", token);
    await completeWithModel(model(fail), "p", token).catch(() => undefined);
  });
  assert.equal(access.limits.usedDay, 1);
});

test("parts that run together give back once, after the last one", async () => {
  const generation = new Generation({ needs: ["aiExtension"] });
  await Promise.all([generation.begin(), generation.begin()]);
  generation.end(false);
  assert.equal(generations.length, 1);
  assert.equal(generation.end(false), false);
  await generation.begin();
  assert.equal(generation.end(true), true);
  assert.deepEqual(generations.map((text) => text.split(" ")[0]), ["take", "return", "take"]);
});

test("at the limit an AI command is refused with that reason, and other work goes on", async () => {
  limit(2, 2);
  registerCommand("argano.bml.regenerateCode", () => "code");
  registerCommand("argano.bml.openLocalVersion", () => "open");
  assert.equal(await commands.executeCommand("argano.bml.regenerateCode"), undefined);
  assert.match(messages.join(), /Your AI limit is reached: 2 generations today/);
  assert.equal(await commands.executeCommand("argano.bml.openLocalVersion"), "open");
});

const claude = (stage: "before" | "after", path: string, more: object = {}) => assistantWrite({ stage, assistant: "claudeCode", request: "r1", session: "s", use: path, paths: [path], ...more });

test("one request to an assistant that changes three scripts is one generation, and its lines are counted", async () => {
  limit(1);
  const added: unknown[] = [];
  recordActivityWith({ started: () => undefined, ended: () => undefined, generated: () => undefined, assisted: (...event) => void added.push(event) });
  for (const name of ["one", "two", "three"]) {
    const path = write(script("alpha", `w${name}`), "a;\n");
    assert.deepEqual(await claude("before", path), { refusal: null });
    write(script("alpha", `w${name}`), "a;\nb;\nc;\n");
    await claude("after", path);
  }
  assert.equal(generations.length, 1);
  assert.deepEqual(added, [["claudeCode", 1, 2], ["claudeCode", 0, 2], ["claudeCode", 0, 2]]);
  const { refusal } = await claude("before", script("alpha", "wfour"), { request: "r2" });
  assert.match(refusal ?? "", /AI limit is reached[^]*Do not try/);
});

test("an assistant gets the access of this moment, and several tools share one question", async () => {
  let asked = 0;
  const gate = { refusalOf: () => null, siteOf: () => undefined, tell: () => undefined, askNow: async () => void (asked += 1), takeGeneration: async () => true, returnGeneration: async () => undefined };
  checkAccessWith(gate);
  const at = Date.now();
  await Promise.all([askAccessForAssistant(at), askAccessForAssistant(at + 9_000)]);
  assert.equal(asked, 1);
  await askAccessForAssistant(at + 10_000);
  assert.equal(asked, 2);
  checkAccessWith(null);
  await askAccessForAssistant(at + 99_000);
  assert.equal(asked, 2, "without an access service nothing is asked");
});

test("one write of several scripts needs the permission for each environment", async () => {
  allow({ who: "person", host: "dev.example.com", permissions: { aiWritesBml: false } });
  const inDev = write(script("alpha", "price"), "return 1;");
  const { refusal } = await claude("before", "C:/elsewhere/other.bml", { request: "r5", paths: ["C:/elsewhere/other.bml", inDev] });
  assert.match(refusal ?? "", /not allowed for you on Acme \/ DEV|BML code written by AI assistants: not allowed/);
  assert.deepEqual(generations, [], "nothing is counted");
  assert.deepEqual(await claude("before", "C:/elsewhere/other.bml", { request: "r6" }), { refusal: null });
});

test("the lines of a script that an assistant moves are not new", async () => {
  const added: unknown[] = [];
  recordActivityWith({ started: () => undefined, ended: () => undefined, generated: () => undefined, assisted: (...event) => void added.push(event) });
  const [from, to] = [script("alpha", "movedFrom"), script("alpha", "movedTo")];
  const paths = [write(from, "a;\nb;\nc;\n"), write(to, "")];
  await claude("before", paths[0], { request: "r8", paths });
  write(from, "");
  write(to, "a;\nb;\nc;\nd;\n");
  await claude("after", paths[0], { request: "r8", paths });
  assert.deepEqual(added, [["claudeCode", 1, 1]]);
});

test("after the administrator raises the limit the same request goes on", async () => {
  limit(1, 1);
  const path = write(script("alpha", "price"), "return 1;");
  const generation = new Generation({ needs: ["aiExtension"] });
  await assert.rejects(generation.begin(), AccessRefusedError);
  assert.match((await claude("before", path, { request: "r7" })).refusal ?? "", /AI limit is reached/);
  limit(5, 1);
  await generation.begin();
  assert.equal(generation.isTaken, true);
  assert.deepEqual(await claude("before", path, { request: "r7" }), { refusal: null });
});

test("without the permission an assistant cannot write a script, and the refusal is recorded", async () => {
  allow({ who: "person", host: null, permissions: { aiWritesBml: false } });
  const { refusal } = await claude("before", script("alpha", "price"), { request: "r3" });
  assert.match(refusal ?? "", /BML code written by AI assistants: not allowed/);
  assert.deepEqual(ended(), [["assistantWrite", "refused", "permission"]]);
  assert.deepEqual(generations, []);
  assert.deepEqual(await assistantWrite({ stage: "before", assistant: "claudeCode", request: null, session: "s", use: "u", paths: ["notes.txt"] }), { refusal: null });
});
