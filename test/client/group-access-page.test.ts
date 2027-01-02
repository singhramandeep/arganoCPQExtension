// Access segments on the Users and Groups page: opening a group, Refresh, and Load Access of All Groups. Everything is made up.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { FakeUsersSite, leaksIn } from "../helpers/fake-users-site.ts";
import type { Override, Sent } from "../helpers/fake-users-site.ts";
import { output, reset, seen, settingsChanged } from "../helpers/vscode-stub.ts";
import type { OpenPage } from "../helpers/vscode-stub.ts";
import type { Customer, Environment } from "../../src/shared/environments.ts";
import { groupKey, readGroup } from "../../src/shared/cpq-users.ts";
import type { UsersAndGroups } from "../../src/shared/cpq-users.ts";
import { readUserChanges } from "../../src/shared/user-changes.ts";
import type { UserChanges } from "../../src/shared/user-changes.ts";
import type { UsersPageDraw } from "../../src/client/webviews/users-and-groups-html.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { UsersStore } = await import("../../src/client/users-store.ts");
const { UserReferenceSearches } = await import("../../src/client/user-reference-searches.ts");
const { UserPages } = await import("../../src/client/commands/users-and-groups.ts");
const { StepLock } = await import("../../src/client/step-lock.ts");

const DEV = { customer: "Acme", environment: "DEV" };
const ROW = { customerName: "Acme", environmentName: "DEV" };
const keyOf = (variableName: string, company: string | null = "_host"): string => groupKey({ company, variableName });
const SALES = keyOf("salesEast");
const TEST = keyOf("testGroup");
const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const realFetch = globalThis.fetch;

let store: InstanceType<typeof UsersStore<UserChanges>>;
let references: InstanceType<typeof UserReferenceSearches>;
let pages: InstanceType<typeof UserPages>;
let site: FakeUsersSite;

const setEnvironment = (more: Partial<Environment> = {}): Promise<void> =>
  service.saveCustomers([{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", url: "https://dev.example.com", username: "u", restVersion: 19, ...more }] }] as Customer[]);

function dataOf(names: [string, string | null][] = [["salesEast", "_host"], ["testGroup", "_host"]], fetchedAt = "2027-01-01T10:00:00.000Z"): UsersAndGroups {
  const groups = names.map(([variableName, company]) => ({ ...readGroup({ variableName, label: `Label ${variableName}` }, null)!, company }));
  return { version: 1, fetchedAt, fetchedBy: "x", site: "https://dev.example.com", companies: [{ login: "_host", name: "Acme", isHost: true }], users: [], groups };
}

const page = (): OpenPage => seen.pages.at(-1)!;
const draw = (): UsersPageDraw => page().posted.filter((message): message is UsersPageDraw => (message as UsersPageDraw).type === "draw").at(-1)!;
const access = (): string => draw().parts["groups-segments"];
const asked = (): string[] => site.sent.map(({ path }) => path.split("/")[4]);
const accessOf = (name: string): UsersAndGroups["groups"][number]["access"] => store.dataOf(DEV)!.groups.find(({ variableName }) => variableName === name)!.access;
async function until(what: string, isTrue: () => boolean): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (isTrue()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(`Timed out waiting for ${what}`);
}
async function open(data: UsersAndGroups | null = dataOf()): Promise<OpenPage> {
  if (data !== null) await store.save(DEV, data);
  await pages.show(ROW);
  await references.start(DEV);
  await page().send({ type: "ready" });
  await page().send({ type: "tab", tab: "groups" });
  return page();
}
const ofCpq = (status: number, title = "Logs"): Override => ({ status: 200, body: { items: [{ variableName: "_logs", title, status }] } });
/** Answers wait until the function that is returned runs. */
function hold(answer: (sent: Sent) => Override = () => ofCpq(2)): () => void {
  let release = (): void => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  site.override = answer;
  globalThis.fetch = (async (...args: Parameters<typeof site.fetch>) => {
    const response = await site.fetch(...args);
    await gate;
    args[1]?.signal?.throwIfAborted();
    return response;
  }) as typeof fetch;
  return () => release();
}

beforeEach(async () => {
  reset();
  const saved = new Map<string, unknown>();
  const state = { get: (key: string) => saved.get(key), update: async (key: string, value: unknown) => void saved.set(key, value) } as never;
  await setEnvironment();
  store = new UsersStore<UserChanges>({ service, state, output, readSummary: readUserChanges });
  references = new UserReferenceSearches({ service, users: store, output });
  pages = new UserPages({ service, users: store, references, lock: new StepLock(), output });
  site = new FakeUsersSite();
  globalThis.fetch = site.fetch as typeof fetch;
});
afterEach(async () => {
  pages.dispose();
  // The access of a group that was opened can still be on its way to the disk.
  await store.settled();
  globalThis.fetch = realFetch;
});

test("opening a group reads its access once, keeps it with its date, and opens only what is on or partly on", async () => {
  const { send } = await open();
  await send({ type: "openGroup", key: SALES });
  assert.match(access(), /Reading/);
  await until("the access", () => accessOf("salesEast") !== null && !/Reading/.test(access()));
  assert.match(access(), /<details [^>]* open><summary>Developer Tools <code>_developerTools<\/code> <span class="tag">Partly<\/span><\/summary>/);
  assert.match(access(), /Secret Folder <code>secretFolder<\/code> <span class="soft">Off<\/span>/);
  assert.match(access(), /Read \d{4}-\d\d-\d\d/);
  assert.match(access(), /data-act="readAccess"[^>]*>Refresh</);
  await send({ type: "back" });
  await send({ type: "openGroup", key: SALES });
  assert.deepEqual(asked(), ["salesEast"]);
});

test("a folder that is off or not known is closed, and not known is said", async () => {
  const below = { items: [{ variableName: "x", title: "X", checked: true }, { variableName: "y", title: "Y", checked: false }] };
  site.override = () => ({ status: 200, body: { items: [{ variableName: "a", title: "A", status: 0, segments: below }, { variableName: "b", title: "B", checked: false, segments: below }] } });
  const { send } = await open();
  await send({ type: "openGroup", key: SALES });
  await until("the access", () => /<details/.test(access()));
  assert.doesNotMatch(access(), /<details [^>]* open>/);
  assert.match(access(), /<summary>B <code>b<\/code> <span class="soft">Not known<\/span>/);
});

test("a group that is opened again while it is read is not asked for twice", async () => {
  const release = hold();
  const { send } = await open();
  for (const message of [{ type: "openGroup", key: SALES }, { type: "back" }, { type: "openGroup", key: SALES }, { type: "readAccess", key: SALES }]) void send(message);
  await until("the question", () => site.sent.length > 0);
  release();
  await until("the access", () => accessOf("salesEast") !== null);
  assert.deepEqual(asked(), ["salesEast"]);
});

test("a read that fails is told in its part only, without a message, and is not tried again by itself", async () => {
  site.override = () => ({ status: 500, body: { detail: "salesEast of Acme" } });
  const { send } = await open();
  await send({ type: "openGroup", key: SALES });
  await until("the failure", () => /could not be read/.test(access()));
  assert.match(access(), /HTTP 500/);
  await send({ type: "back" });
  await send({ type: "openGroup", key: SALES });
  assert.deepEqual([asked(), seen.messages], [["salesEast"], []]);
  assert.match(seen.logs.join("\n"), /access of a user group of Acme \/ DEV could not be read \(HTTP 500\)/);
  assert.deepEqual(leaksIn(seen.logs.join("\n").replace(/https:\/\/[\w.]+/g, "").replaceAll("Acme / DEV", "")), []);
  site.override = () => undefined;
  await send({ type: "readAccess", key: SALES });
  assert.match(access(), /Developer Tools/);
});

test("after a refused login, opening other groups does not ask again; a click does", async () => {
  site.override = () => ({ status: 401 });
  const { send } = await open();
  await send({ type: "openGroup", key: SALES });
  await until("the failure", () => /HTTP 401/.test(access()));
  await send({ type: "openGroup", key: TEST });
  assert.match(access(), /refused the login/);
  assert.deepEqual(asked(), ["salesEast"]);
  site.override = () => undefined;
  await send({ type: "readAccess", key: TEST });
  assert.match(access(), /Developer Tools/);
});

test("Refresh keeps the old access when it fails, and a difference is a summary under Changes with the times of both reads", async () => {
  site.override = () => ofCpq(0);
  const { send } = await open();
  await send({ type: "readAccess", key: SALES });
  await send({ type: "openGroup", key: SALES });
  site.override = () => ({ status: 503 });
  await send({ type: "readAccess", key: SALES });
  assert.match(access(), /HTTP 503[\s\S]*Logs/);
  site.override = () => ofCpq(2);
  await send({ type: "readAccess", key: SALES });
  assert.match(access(), /1 access change/);
  const [change, ...others] = store.changesOf(DEV);
  assert.equal(others.length, 0);
  assert.deepEqual([change.date, change.summary.to], [accessOf("salesEast")?.readAt, accessOf("salesEast")?.readAt]);
  await send({ type: "tab", tab: "changes" });
  assert.match(draw().parts["changes-list"], /<td>Access to Logs<\/td>.*Label salesEast.*<td>Off<\/td><td>On<\/td>/);
  assert.match(draw().parts["changes-list"], /access was read/);
  await send({ type: "readAccess", key: SALES });
  assert.equal(store.changesOf(DEV).length, 1, "no summary without a change");
});

test("Load Access of All Groups reads each group, one after the other, and says how many are loaded and how many failed", async () => {
  const names: [string, string | null][] = [["a", "_host"], ["b", "globex"], ["c", "_host"], ["d", null]];
  site.override = ({ path }) => (path.includes("/groups/b/") ? { status: 403 } : ofCpq(2));
  const { send } = await open(dataOf(names));
  assert.match(draw().parts["groups-load"], /Access is not loaded for 4 of 4 groups, which the filter <strong>Access segment<\/strong> cannot find\./);
  await send({ type: "loadAllAccess" });
  assert.deepEqual(asked(), ["a", "b", "c"]);
  assert.match(seen.messages.at(-1)!, /^Access is loaded for 2 of 4 groups of Acme \/ DEV\. 1 could not be read\. 1 cannot be asked for, because CPQ did not send the company\./);
  assert.match(draw().parts["groups-load"], /not loaded for 2 of 4 groups/);
  assert.equal(draw().parts["groups-load"].match(/loaded for/g)?.length, 1);
  await send({ type: "openGroup", key: keyOf("d", null) });
  assert.match(access(), /did not send the company/);
  await send({ type: "openGroup", key: keyOf("b", "globex") });
  assert.match(access(), /HTTP 403/);
  assert.equal(asked().length, 3);
});

test("loading all stops at the first refused login and keeps what was read", async () => {
  site.override = ({ path }) => (path.includes("/groups/b/") ? { status: 401 } : ofCpq(2));
  const { send } = await open(dataOf([["a", "_host"], ["b", "_host"], ["c", "_host"]]));
  await send({ type: "loadAllAccess" });
  assert.deepEqual(asked(), ["a", "b"]);
  assert.match(seen.messages.at(-1)!, /refused the login \(HTTP 401\).*Access is loaded for 1 of 3 groups/);
  assert.notEqual(accessOf("a"), null);
});

test("Cancel keeps what was read, and the next load starts with the others", async () => {
  site.override = ({ path }) => {
    if (path.includes("/groups/b/")) seen.cancel?.();
    return ofCpq(2);
  };
  const { send } = await open(dataOf([["a", "_host"], ["b", "_host"], ["c", "_host"]]));
  await send({ type: "loadAllAccess" });
  assert.match(seen.messages.at(-1)!, /^Loading was cancelled\. Access is loaded for \d of 3 groups/);
  assert.notEqual(accessOf("a"), null);
  assert.equal(accessOf("c"), null);
  site.override = () => ofCpq(2);
  const before = site.sent.length;
  await send({ type: "loadAllAccess" });
  assert.ok(asked().slice(before).indexOf("c") < asked().slice(before).indexOf("a"));
  assert.match(seen.messages.at(-1)!, /^Access is loaded for 3 of 3 groups/);
});

test("loading all again makes one summary of everything that changed", async () => {
  site.override = () => ofCpq(0);
  const { send } = await open();
  await send({ type: "loadAllAccess" });
  site.override = () => ofCpq(2);
  await send({ type: "loadAllAccess" });
  assert.deepEqual(store.changesOf(DEV).map(({ summary }) => summary.changes.length), [2]);
  assert.match(seen.messages.at(-1)!, /2 access changes/);
});

test("an answer after a new fetch or after the data was deleted brings nothing back", async () => {
  for (const meanwhile of [() => store.remove(DEV), () => store.save(DEV, dataOf(undefined, "2027-01-02T10:00:00.000Z"))]) {
    site.sent.length = 0;
    const release = hold();
    const { send } = await open();
    await send({ type: "openGroup", key: SALES });
    await until("the question", () => site.sent.length > 0);
    await meanwhile();
    const now = store.dataOf(DEV);
    release();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.deepEqual(store.dataOf(DEV), now);
    assert.equal(now === null || /data-act="readAccess"[^>]*>Read Access</.test(access()), true);
    page().close();
  }
});

test("a new fetch between two groups ends the load, and no summary mixes the two fetches", async () => {
  // Production is in memory, so that the new fetch is there before the next group is asked for.
  await setEnvironment({ type: "prod" });
  site.override = () => ofCpq(0);
  const { send } = await open();
  await send({ type: "loadAllAccess" });
  site.sent.length = 0;
  site.override = () => ofCpq(2);
  const listener = store.onDidChange(() => {
    listener.dispose();
    void store.save(DEV, { ...store.dataOf(DEV)!, fetchedAt: "2027-01-02T10:00:00.000Z" });
  });
  await send({ type: "loadAllAccess" });
  assert.equal(asked().length, 1);
  assert.match(seen.messages.at(-1)!, /^Loading stopped, because the users and groups were fetched again/);
  assert.deepEqual(store.changesOf(DEV), []);
});

test("an answer after the environment was deleted or got another address brings nothing back", async () => {
  for (const meanwhile of [() => service.saveCustomers([]), () => setEnvironment({ url: "https://other.example.com" })]) {
    await setEnvironment();
    site.sent.length = 0;
    const release = hold();
    const { send } = await open();
    void send({ type: "loadAllAccess" });
    await until("the question", () => site.sent.length > 0);
    await meanwhile();
    settingsChanged();
    release();
    await new Promise((resolve) => setTimeout(resolve, 30));
    await setEnvironment();
    assert.deepEqual(store.dataOf(DEV)?.groups.map((group) => group.access), [null, null]);
    assert.equal(asked().length, 1);
  }
});

test("data of another address is not mixed with access of this one", async () => {
  const { send } = await open({ ...dataOf(), site: "https://old.example.com" });
  await send({ type: "readAccess", key: SALES });
  await send({ type: "openGroup", key: SALES });
  assert.match(access(), /another address/);
  await send({ type: "loadAllAccess" });
  assert.deepEqual(asked(), []);
});

test("it works on a read-only environment, and production stays in memory", async () => {
  await setEnvironment({ type: "prod", mode: "read-only" } as Partial<Environment>);
  const { send } = await open();
  await send({ type: "loadAllAccess" });
  assert.notEqual(accessOf("salesEast"), null);
  assert.equal(store.hasFiles(DEV), false);
});

test("the filter Access segment says for how many groups the access was not loaded, and titles are plain text", async () => {
  site.override = () => ofCpq(2, "<b>x</b>");
  const { send } = await open();
  await send({ type: "readAccess", key: SALES });
  assert.match(draw().parts["groups-filters"], /Access segment/);
  assert.match(draw().parts["groups-load"], /not loaded for 1 of \d groups/);
  await send({ type: "filter", list: "groups", filters: { segment: '["_logs"]' } });
  assert.match(draw().parts["groups-table"], /1 of 2/);
  await send({ type: "openGroup", key: SALES });
  assert.match(access(), /&lt;b&gt;x/);
  assert.doesNotMatch(Object.values(draw().parts).join(""), /<b>/);
});
