// Delete Customer and Delete Environment: what is asked, what goes, and what stays when a folder cannot be deleted.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { env, output, reset, root, seen, write } from "../helpers/vscode-stub.ts";
import { SETUP_RECORD_STATE_KEY } from "../../src/shared/environment-setup.ts";
import { PENDING_STEPS_KEY } from "../../src/shared/pending-steps.ts";
import { STEP_RUN_STATE_KEY } from "../../src/shared/step-run.ts";
import type { Customer } from "../../src/shared/environments.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { UsersStore } = await import("../../src/client/users-store.ts");
const { StepLock } = await import("../../src/client/step-lock.ts");
const { deleteFromSettings } = await import("../../src/client/commands/delete-customer.ts");

const stub = (globalThis as unknown as { vscodeStub: { window: Record<string, unknown>; workspace: { fs: Record<string, unknown> } } }).vscodeStub;
const originalDelete = stub.workspace.fs.delete as (uri: unknown, options: unknown) => Promise<void>;
const environment = (name: string, type = "non-prod") => ({ name, type, url: `https://${name}.example.com`, username: "u" });

const WITHOUT_USERS = "Delete, but Keep the Files without Users and Groups";
let answer: string | undefined;
let asked: { text: string; detail: string; buttons: string[] }[];
let secrets: Map<string, string>;
let saved: Map<string, unknown>;
let deps: Parameters<typeof deleteFromSettings>[0];
const customers = (): Customer[] => deps.service.customers();
const environmentsOfAcme = (): string[] | undefined => customers().find((c) => c.name === "Acme")?.environments.map((e) => e.name);

let forgotten: string[] = [];
let users: InstanceType<typeof UsersStore>;
const DEV = { customer: "Acme", environment: "DEV" };
const people = { version: 1 as const, fetchedAt: "2027-01-02T10:00:00Z", fetchedBy: "admin", companies: [], users: [], groups: [] };
beforeEach(async () => {
  reset();
  [answer, asked, secrets, saved] = [undefined, [], new Map(), new Map()];
  stub.workspace.fs.delete = originalDelete;
  stub.window.showWarningMessage = async (text: string, options?: { detail: string }, ...buttons: string[]) => {
    seen.messages.push(text);
    if (typeof options !== "object") return undefined;
    asked.push({ text, detail: options.detail, buttons });
    return answer;
  };
  const storage = { get: async (k: string) => secrets.get(k), store: async (k: string, v: string) => void secrets.set(k, v), delete: async (k: string) => void secrets.delete(k) };
  const service = new EnvironmentService(storage as never, output);
  await service.saveCustomers([{ name: "Empty", environments: [] }, { name: "Acme", environments: [environment("DEV"), environment("LIVE", "prod")] }] as Customer[]);
  for (const name of ["DEV", "LIVE"]) await service.setPassword("Acme", name, "x");
  saved.set(STEP_RUN_STATE_KEY, { "Acme/DEV/analyzeCode": { endedAt: 1, durationMs: 1 } });
  saved.set(PENDING_STEPS_KEY, { "Acme/DEV": ["analyzeCode"], "Acme/LIVE": ["analyzeCode"] });
  saved.set(SETUP_RECORD_STATE_KEY, { "Acme/DEV": { updatedAt: 1 }, "Acme/LIVE": { updatedAt: 1 } });
  const state = { get: (key: string) => saved.get(key), update: async (key: string, value: unknown) => void saved.set(key, value) };
  forgotten = [];
  users = new UsersStore({ service, state: state as never, output, readSummary: () => null });
  deps = { service, users, versions: { forgetFolder: async () => undefined }, tracker: { countUndeployed: async (paths) => paths.length }, state: state as never, lock: new StepLock(), output, forgetTasks: async (customer, name) => void forgotten.push(`${customer}/${name}`) };
});

test("a customer without environments goes after a simple question", async () => {
  assert.equal(await deleteFromSettings(deps, { customerName: "Empty" }), false, "no answer deletes nothing");
  assert.equal(customers().length, 2);
  answer = "Delete";
  assert.equal(await deleteFromSettings(deps, { customerName: "Empty" }), true);
  assert.deepEqual(customers().map((c) => c.name), ["Acme"]);
  assert.deepEqual(asked[1], { text: "Delete customer Empty?", detail: "It has no environments.", buttons: ["Delete"] });
});

test("Delete Environment takes the settings, the password and the folder of that environment only", async () => {
  write("developerTools/bmlLibrary/tax/tax.bml", "return 1;");
  answer = "Delete Everything";
  assert.equal(await deleteFromSettings(deps, { customerName: "Acme", environmentName: "DEV" }), true);
  assert.deepEqual(forgotten, ["Acme/DEV"], "its task cache goes too");
  assert.match(asked[0].detail, /DEV: 1 script not deployed, 0 copies in the Open Workspace/);
  assert.match(asked[0].detail, /cannot be restored/);
  assert.ok(!existsSync(env));
  assert.deepEqual(environmentsOfAcme(), ["LIVE"]);
  assert.equal(secrets.size, 1);
  assert.match([...secrets.keys()][0], /LIVE/);
  assert.deepEqual(saved.get(STEP_RUN_STATE_KEY), {});
  assert.deepEqual(saved.get(PENDING_STEPS_KEY), { "Acme/LIVE": ["analyzeCode"] }, "a new environment with this name starts clean");
  assert.deepEqual(Object.keys(saved.get(SETUP_RECORD_STATE_KEY) as object), ["Acme/LIVE"]);
});

test("the files can be kept", async () => {
  answer = "Delete, but Keep the Files";
  assert.equal(await deleteFromSettings(deps, { customerName: "Acme", environmentName: "DEV" }), true);
  assert.ok(existsSync(env));
  assert.deepEqual(environmentsOfAcme(), ["LIVE"]);
});

test("without stored users the question does not mention personal data", async () => {
  await deleteFromSettings(deps, { customerName: "Acme", environmentName: "DEV" });
  assert.doesNotMatch(asked[0].detail, /personal data/);
  assert.deepEqual(asked[0].buttons, ["Delete Everything", "Delete, but Keep the Files"]);
});

test("the files can be kept without the users and groups, and the question says that they are personal data", async () => {
  await users.save(DEV, people);
  const notes = write("metadata/quote/attribute-notes.json", "{}");
  answer = WITHOUT_USERS;
  assert.equal(await deleteFromSettings(deps, { customerName: "Acme" }), true);
  assert.match(asked[0].detail, /The users and groups of DEV are personal data\. They stay in a folder that you keep/);
  assert.deepEqual(asked[0].buttons, ["Delete Everything", "Delete, but Keep the Files", WITHOUT_USERS]);
  assert.ok(existsSync(notes) && !existsSync(join(env, "users-and-groups")));
});

test("the files can be kept with the users and groups", async () => {
  await users.save(DEV, people);
  answer = "Delete, but Keep the Files";
  assert.equal(await deleteFromSettings(deps, { customerName: "Acme", environmentName: "DEV" }), true);
  assert.ok(existsSync(join(env, "users-and-groups", "users-and-groups.json")));
});

test("production users in memory go with their environment", async () => {
  const live = { customer: "Acme", environment: "LIVE" };
  await users.save(live, people);
  answer = "Delete";
  await deleteFromSettings(deps, { customerName: "Acme", environmentName: "LIVE" });
  assert.equal(users.hasData(live), false);
});

test("when the users and groups cannot be deleted, the settings and the password stay", async () => {
  await users.save(DEV, people);
  answer = WITHOUT_USERS;
  const stuck = { forget: users.forget.bind(users), hasFiles: users.hasFiles.bind(users), remove: async () => Promise.reject(new Error("busy")) };
  assert.equal(await deleteFromSettings({ ...deps, users: stuck }, { customerName: "Acme", environmentName: "DEV" }), false);
  assert.deepEqual(environmentsOfAcme(), ["DEV", "LIVE"]);
  assert.equal(secrets.size, 2);
  assert.match(seen.messages.at(-1) ?? "", /Acme \/ DEV is not deleted/);
});

test("when a folder cannot be deleted, its settings and password stay, and the others go", async () => {
  const live = join(root, "Acme/LIVE");
  mkdirSync(live, { recursive: true });
  writeFileSync(join(live, "a.txt"), "");
  stub.workspace.fs.delete = async (uri: { fsPath: string }, options: unknown) => {
    if (/DEV$/.test(uri.fsPath)) throw new Error("busy");
    return originalDelete(uri, options);
  };
  answer = "Delete Everything";
  assert.equal(await deleteFromSettings(deps, { customerName: "Acme" }), true, "something was deleted, so the Explorer is drawn again");
  assert.match(asked[0].detail, /LIVE \(PRODUCTION\)/);
  assert.deepEqual(environmentsOfAcme(), ["DEV"]);
  assert.match([...secrets.keys()].join(), /^[^,]*DEV$/);
  assert.ok(existsSync(env) && !existsSync(live));
  assert.match(seen.messages.at(-1) ?? "", /Acme \/ DEV is not deleted/);
});

test("a folder that is open in VS Code stays, and the question says so", async () => {
  const service = Object.assign(Object.create(deps.service), { environmentFolder: () => root }) as typeof deps.service;
  answer = "Delete";
  assert.equal(await deleteFromSettings({ ...deps, service }, { customerName: "Acme", environmentName: "DEV" }), true);
  assert.match(asked[0].detail, /its folder is open in VS Code, so the files stay/);
  assert.deepEqual(asked[0].buttons, ["Delete"]);
  assert.ok(existsSync(root));
});

test("an environment that is not in the settings deletes nothing, and not its customer", async () => {
  answer = "Delete Everything";
  assert.equal(await deleteFromSettings(deps, { customerName: "Acme", environmentName: "" }), false);
  assert.deepEqual([customers().length, asked.length], [2, 0]);
});
