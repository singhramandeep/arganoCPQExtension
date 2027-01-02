// The Users and Groups page (acceptance E, G, I, K, L and O of the users and groups, as far as the page). Everybody is made up.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { FakeUsersSite, leaksIn } from "../helpers/fake-users-site.ts";
import { output, reset, script, seen, setting, settingsChanged, write } from "../helpers/vscode-stub.ts";
import type { OpenPage } from "../helpers/vscode-stub.ts";
import type { Customer } from "../../src/shared/environments.ts";
import { groupKey, linkGroups, readGroup, readUser, userKey } from "../../src/shared/cpq-users.ts";
import type { UsersAndGroups } from "../../src/shared/cpq-users.ts";
import { changesBetween, readUserChanges } from "../../src/shared/user-changes.ts";
import type { UserChanges } from "../../src/shared/user-changes.ts";
import type { UsersPageDraw } from "../../src/client/webviews/users-and-groups-html.ts";
import type { UserPagesRow } from "../../src/client/commands/users-and-groups.ts";

const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { UsersStore } = await import("../../src/client/users-store.ts");
const { UserReferenceSearches } = await import("../../src/client/user-reference-searches.ts");
const { onDidOpenByLink, UserPages } = await import("../../src/client/commands/users-and-groups.ts");
const { StepLock } = await import("../../src/client/step-lock.ts");

const DEV = { customer: "Acme", environment: "DEV" };
const ROW = { customerName: "Acme", environmentName: "DEV" };
const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const stub = (globalThis as unknown as { vscodeStub: { window: Record<string, unknown> } }).vscodeStub.window;
const original = { ...stub };
const realFetch = globalThis.fetch;
const JONES = userKey({ company: "_host", login: "jjones" });
const SALES = groupKey({ company: "_host", variableName: "salesEast" });

let saved: Map<string, unknown>;
let store: InstanceType<typeof UsersStore<UserChanges>>;
let references: InstanceType<typeof UserReferenceSearches>;
let pages: InstanceType<typeof UserPages>;
let site: FakeUsersSite;
let links: unknown[];

const coded = (value: unknown, displayValue: string): object => ({ value, displayValue });
const person = (login: string, firstName: string, more: object = {}): object => ({
  login, firstName, lastName: login.slice(1), email: `${login}@acme.example.com`, status: coded(1, "Active"), type: coded("FULL", "FullAccess"), timeZone: coded("x", "Chicago"), lastLogin: "2026-12-01T10:00:00Z", groups: { items: [] }, ...more,
});
const member = (...names: string[]): object => ({ groups: { items: names.map((variableName) => ({ variableName, label: variableName })) } });

function dataOf(people: object[], groupNames: [string, string][] = [["salesEast", "Sales East"], ["testGroup", "Test Group One"]], fetchedAt = "2027-01-01T10:00:00.000Z"): UsersAndGroups {
  const groups = groupNames.map(([variableName, label]) => readGroup({ variableName, label, type: coded(0, "Sales"), status: coded(1, "Active"), company: { loginName: "_host" } }, null)!);
  return { version: 1, fetchedAt, fetchedBy: "x", companies: [{ login: "_host", name: "Acme", isHost: true }], users: linkGroups(people.map((raw) => readUser(raw, "_host")!), groups), groups };
}
const PEOPLE = [person("jjones", "John", member("salesEast")), person("msmith", "Mary", { type: coded("SALES", "SalesAgent"), email: "JJones@acme.example.com; mary@other.example.com" })];

const page = (): OpenPage => seen.pages.at(-1)!;
const draw = (): UsersPageDraw => page().posted.filter((message): message is UsersPageDraw => (message as UsersPageDraw).type === "draw").at(-1)!;
const html = (): string => Object.values(draw().parts).join("\n");
async function open(data: UsersAndGroups | null, row: UserPagesRow = {}): Promise<OpenPage> {
  if (data !== null) await store.save(DEV, data);
  await pages.show({ ...ROW, ...row });
  await references.start(DEV);
  await page().send({ type: "ready" });
  return page();
}

beforeEach(async () => {
  reset();
  Object.assign(stub, original);
  saved = new Map();
  const state = { get: (key: string) => saved.get(key), update: async (key: string, value: unknown) => void saved.set(key, value) } as never;
  await service.saveCustomers([{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", url: "https://dev.example.com", username: "u", restVersion: 19 }] }] as Customer[]);
  store = new UsersStore<UserChanges>({ service, state, output, readSummary: readUserChanges });
  references = new UserReferenceSearches({ service, users: store, output });
  pages = new UserPages({ service, users: store, references, lock: new StepLock(), output });
  site = new FakeUsersSite();
  globalThis.fetch = site.fetch as typeof fetch;
  links = [];
});
const listener = onDidOpenByLink((opened) => void links.push(opened));
afterEach(async () => {
  pages.dispose();
  // The access of a group that was opened can still be on its way to the disk.
  await store.settled();
  globalThis.fetch = realFetch;
});
process.on("exit", () => listener.dispose());

test("without data the page says so, names the step and has no lists", async () => {
  await open(null);
  assert.equal(draw().hasData, false);
  assert.match(html(), /Not fetched/);
  assert.match(html(), /Step 9: Get Users and Groups/);
});

test("the page shows the numbers, the date, the company and the tabs, and one page is kept for an environment", async () => {
  await open(dataOf(PEOPLE));
  assert.match(draw().parts.fetched, /Fetched 2027-01-01 .*Acme.*Fetch Again/);
  assert.deepEqual([draw().parts["count-users"], draw().parts["count-groups"]], [" (2)", " (2)"]);
  assert.match(draw().parts["users-table"], /2 of 2/);
  await pages.show(ROW);
  assert.equal(seen.pages.length, 1);
});

test("filters work together, a summary number sets only its own filter, and filters stay with the details", async () => {
  const { send } = await open(dataOf(PEOPLE));
  await send({ type: "filter", list: "users", filters: { type: "FullAccess", domain: "acme.example.com", timeZone: "Chicago" } });
  assert.match(draw().parts["users-table"], /1 of 2/);
  await send({ type: "openUser", key: JONES });
  assert.equal(draw().lists.users, false);
  await send({ type: "back" });
  assert.match(draw().parts["users-table"], /1 of 2/);
  const filters = /data-filters="([^"]+)">SalesAgent/.exec(draw().parts["users-summary"])![1].replaceAll("&quot;", '"');
  await send({ type: "summary", list: "users", filters: JSON.parse(filters) });
  assert.match(draw().parts["users-table"], /1 of 2/);
  assert.match(draw().parts["users-table"], /msmith/);
  assert.doesNotMatch(draw().parts["users-table"], />jjones</);
});

test("the rarer filters are behind More filters, and one that is set is in sight", async () => {
  const { send } = await open(dataOf(PEOPLE));
  const visible = (): string => draw().parts["users-filters"].replace(/<details class="fold".*?<\/details>/, "");
  for (const name of ["type", "status", "domain", "timeZone"]) assert.match(visible(), new RegExp(`data-filter="${name}"`), name);
  assert.doesNotMatch(visible(), /data-filter="(sso|noGroup)"/);
  await send({ type: "filter", list: "users", filters: { sso: "NOT_ENABLED", noGroup: true } });
  assert.match(visible(), /data-filter="sso"/);
  assert.match(visible(), /data-filter="noGroup" checked/);
  assert.equal(draw().parts["users-filters"].match(/data-filter="(sso|noGroup)"/g)?.length, 2, "each filter is there once");
});

test("links go from a user to a group and back, and tell it; an unknown key does nothing", async () => {
  const { send } = await open(dataOf(PEOPLE));
  await send({ type: "openUser", key: JONES });
  assert.match(html(), new RegExp(`data-act="openGroup" data-key="${SALES.replaceAll('"', "&quot;").replaceAll("[", "\\[")}"`));
  await send({ type: "openGroup", key: SALES });
  assert.deepEqual([draw().tab, draw().lists.groups], ["groups", false]);
  assert.match(draw().parts["groups-members"], /data-act="openUser"/);
  await send({ type: "openUser", key: JONES });
  assert.equal(draw().tab, "users");
  await send({ type: "openGroup", key: "nothing" });
  assert.equal(draw().tab, "users");
  assert.deepEqual(links, [{ ...DEV, kind: "user", key: JONES }, { ...DEV, kind: "group", key: SALES }, { ...DEV, kind: "user", key: JONES }]);
});

test("the command opens a tab with filters, a user or a group", async () => {
  await open(dataOf(PEOPLE), { target: { tab: "groups", filters: { text: "sales" } } });
  assert.deepEqual([draw().tab, /1 of 2/.test(html())], ["groups", true]);
  await pages.show({ ...ROW, target: { user: JONES } });
  assert.deepEqual([draw().tab, draw().lists.users], ["users", false]);
  await pages.show({ ...ROW, target: { group: SALES } });
  assert.deepEqual([draw().tab, draw().lists.groups, links.length], ["groups", false, 0]);
});

test("Same email lists who shares an address, with links", async () => {
  const { send } = await open(dataOf(PEOPLE));
  await send({ type: "filter", list: "users", filters: { sameEmail: true } });
  const table = draw().parts["users-table"];
  assert.match(table, /<strong>jjones@acme\.example\.com<\/strong><span><a [^>]*>jones, John<\/a>, <a [^>]*>smith, Mary<\/a>/);
  assert.match(table, /Several emails/);
});

test("Changes shows totals, old and new values, a link only to what is there, and the warning for another login", async () => {
  const before = dataOf([...PEOPLE, person("pbrown", "Paula")]);
  const after = { ...dataOf([person("jjones", "Johnny", member("salesEast", "testGroup")), PEOPLE[1]], undefined, "2027-01-02T10:00:00.000Z"), fetchedBy: "y" };
  await store.save(DEV, before);
  await store.save(DEV, after, changesBetween(before, after)!);
  await open(null, { target: { tab: "changes" } });
  const list = draw().parts["changes-list"];
  assert.match(list, /1 removed, 1 changed, 1 group change/);
  assert.match(list, /<td>First name<\/td>.*<td>John<\/td><td>Johnny<\/td>/);
  assert.match(list, /<td>brown, Paula <span class="soft">pbrown<\/span> <span class="soft">\(removed\)<\/span><\/td>/);
  assert.match(list, /data-act="openGroup"/);
  assert.match(list, /Another CPQ login/);
});

test("an earlier summary can be chosen, and a new fetch shows the newest again", async () => {
  const first = dataOf([]);
  const second = dataOf([PEOPLE[0]], undefined, "2027-01-01T11:00:00.000Z");
  const third = dataOf([], undefined, "2027-01-01T12:00:00.000Z");
  await store.save(DEV, second, changesBetween(first, second)!);
  await store.save(DEV, third, changesBetween(second, third)!);
  const { send } = await open(null, { target: { tab: "changes" } });
  assert.match(draw().parts["changes-list"], /User removed/);
  await send({ type: "chooseChanges", date: second.fetchedAt });
  assert.match(draw().parts["changes-list"], /User added/);
  await pages.show({ ...ROW, target: { tab: "changes" } });
  assert.match(draw().parts["changes-list"], /User removed/);
});

test("names from CPQ are plain text everywhere on the page", async () => {
  const evil = '<b>x</b>"\'';
  const raw = person("jbad", "=1+1", { lastName: evil, login: evil, email: `${evil}@<i>.example.com`, jobTitle: evil, type: coded("t", evil), status: coded(5, evil), timeZone: coded("z", evil), ...member(evil), accessPermissions: { items: [{ type: evil, variableName: evil, name: evil, hasAccess: true }] } });
  const data = dataOf([raw, { ...raw, login: "second" }], [[evil, evil]]);
  const before = dataOf([], []);
  const { send } = await open(data);
  await store.save(DEV, data, changesBetween(before, data)!);
  const draws: unknown[] = [{ type: "filter", list: "users", filters: { sameEmail: true } }, { type: "openUser", key: userKey({ company: "_host", login: evil }) }, { type: "openGroup", key: groupKey({ company: "_host", variableName: evil }) }, { type: "back" }, { type: "tab", tab: "changes" }];
  site.override = () => ({ status: 200, body: { login: evil, [evil]: { value: evil, displayValue: evil }, list: { items: [{ name: evil }] } } });
  for (const message of draws) {
    await send(message);
    assert.match(html(), /&lt;b&gt;x/);
    assert.doesNotMatch(html(), /<b>|<i>/, JSON.stringify(message));
  }
  await send({ type: "openUser", key: userKey({ company: "_host", login: evil }) });
  await send({ type: "showAllDetails", key: userKey({ company: "_host", login: evil }) });
  assert.match(html(), /Read Again/);
  assert.match(html(), /=1\+1/);
  assert.doesNotMatch(html(), /<b>|<i>/);
});

test("without groups from CPQ no user is called without a group", async () => {
  const { send } = await open(dataOf([person("jjones", "John", { groups: undefined })]));
  await send({ type: "openUser", key: JONES });
  assert.match(html(), /Not known\. CPQ did not send the groups/);
  await send({ type: "openGroup", key: SALES });
  assert.match(html(), /at least 0/);
  assert.match(html(), /Not complete/);
});

test("Show All Details asks for that one user, stores nothing and is gone with the page", async () => {
  const { send } = await open(dataOf(PEOPLE));
  await send({ type: "openUser", key: JONES });
  await send({ type: "showAllDetails", key: JONES });
  assert.deepEqual(site.sent.map(({ path }) => path), ["/companies/_host/users/jjones"]);
  assert.match(html(), /<dt>jobTitle<\/dt><dd>Sales clerk<\/dd>/);
  assert.match(html(), /<dt>status<\/dt><dd>Active \(1\)<\/dd>/);
  assert.equal(JSON.stringify(store.dataOf(DEV)).includes("Sales clerk"), false);
  page().close();
  await open(null, { target: { user: JONES } });
  assert.doesNotMatch(html(), /Sales clerk/);
});

test("Show All Details does not ask this site about a user of another one", async () => {
  const { send } = await open({ ...dataOf(PEOPLE), site: "https://old.example.com" }, { target: { user: JONES } });
  await send({ type: "showAllDetails", key: JONES });
  assert.deepEqual(site.sent, []);
  assert.match(seen.messages.at(-1)!, /come from another address/);
});

test("the list of inactive users says why Activate User is off", async () => {
  await service.saveCustomers([{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", mode: "read-only", url: "https://dev.example.com", username: "u", restVersion: 19 }] }] as Customer[]);
  const { send } = await open(dataOf([PEOPLE[0], person("iold", "Ida", { status: coded(0, "Inactive") })]));
  assert.doesNotMatch(draw().parts["users-table"], /read-only in this extension/);
  await send({ type: "activity", list: "users", name: "inactive" });
  assert.match(draw().parts["users-table"], /read-only in this extension.*disabled>Activate User/s);
});

test("details that cannot be read are told without the user", async () => {
  const { send } = await open(dataOf(PEOPLE));
  site.override = () => ({ status: 404, body: { title: "Not Found", detail: "User jjones is not in Acme" } });
  await send({ type: "showAllDetails", key: JONES });
  assert.match(seen.messages.at(-1)!, /could not be read from CPQ \(HTTP 404\)/);
  assert.deepEqual(leaksIn([...seen.messages, ...seen.logs].join("\n").replace(/https:\/\/[\w.]+/g, "").replaceAll("Acme / DEV", "")), []);
});

const sentTo = (): unknown[] => site.writes.map(({ path, body }) => [path, body.operations[0].op]);
/** The user answers every question with yes. */
const sayYes = (asked: string[] = []): void => void (stub.showWarningMessage = async (message: string, options?: { modal?: boolean }) => (options?.modal === true ? (asked.push(message), "Save to CPQ") : void seen.messages.push(message)));

test("group details add one user and remove one, each with a question and one call", async () => {
  const asked: string[] = [];
  const { send } = await open(dataOf(PEOPLE), { target: { group: SALES } });
  sayYes(asked);
  assert.match(draw().parts["groups-members"], /aria-label="Remove jones, John"/);
  seen.pick = "smith";
  await send({ type: "addUser", key: SALES });
  assert.match(asked[0], /\(msmith\) on Acme \/ DEV/);
  assert.match(draw().parts.notice, /added to the group Sales East/);
  await send({ type: "removeUser", key: SALES, user: JONES });
  assert.deepEqual(sentTo(), [["/companies/_host/groups/salesEast/users", "add"], ["/companies/_host/groups/salesEast/users", "remove"]]);
  assert.deepEqual(site.groups[0].members, ["msmith"]);
  await send({ type: "openUser", key: JONES });
  assert.equal(draw().parts.notice, "");
});

test("user details add and remove a group, and open the edit page", async () => {
  const { send } = await open(dataOf(PEOPLE), { target: { user: JONES } });
  sayYes();
  seen.pick = "Test Group";
  await send({ type: "addGroup", key: JONES });
  await send({ type: "removeGroup", key: JONES, group: SALES });
  assert.deepEqual(site.groups.map(({ members }) => members), [[], ["msmith", "jjones"]]);
  assert.match(html(), /Test Group One/);
  await send({ type: "editUser", key: JONES });
  assert.deepEqual(seen.commands.at(-1), ["argano.bml.editUser", { ...ROW, userKey: JONES }]);
  await send({ type: "createSimilarUser", key: JONES });
  assert.deepEqual(seen.commands.at(-1), ["argano.bml.createSimilarUser", { ...ROW, userKey: JONES }]);
});

test("a second click while a group is changed does nothing, and a group that CPQ changed already is not sent", async () => {
  const { send } = await open(dataOf(PEOPLE), { target: { group: SALES } });
  sayYes();
  await Promise.all([send({ type: "removeUser", key: SALES, user: JONES }), send({ type: "removeUser", key: SALES, user: JONES })]);
  assert.equal(site.writes.length, 1);
  site.groups[1].members.push("jjones");
  seen.pick = "Jones";
  await send({ type: "addUser", key: groupKey({ company: "_host", variableName: "testGroup" }) });
  assert.match(draw().parts.notice, /in this group already/);
  assert.equal(site.writes.length, 1);
});

test("where users cannot be changed the buttons are off and the page says why (R)", async () => {
  await service.saveCustomers([{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", mode: "read-only", url: "https://dev.example.com", username: "u", restVersion: 19 }] }] as Customer[]);
  const { send } = await open(dataOf(PEOPLE), { target: { user: JONES } });
  assert.match(html(), /disabled>Edit User\.\.\.</);
  assert.match(html(), /disabled>Create Similar User\.\.\.</);
  assert.match(html(), /read-only in this extension/);
  sayYes();
  await send({ type: "removeGroup", key: JONES, group: SALES });
  await send({ type: "openGroup", key: SALES });
  assert.match(draw().parts["groups-members-head"], /disabled>Add User/);
  assert.match(draw().parts["groups-members-head"], /read-only in this extension/);
  await send({ type: "addUser", key: SALES });
  assert.deepEqual(site.writes, []);
});

/** The commands of the CPQ Explorer, which the buttons of the page run too. */
const changeStatus = (login: string, isActivated: boolean): Promise<void> => pages.changeStatus({ ...ROW, userKey: userKey({ company: "_host", login }) }, isActivated);
/** What the user is asked, with the answer yes unless `meanwhile` says no. */
function questions(meanwhile: () => unknown = () => undefined): string[] {
  const asked: string[] = [];
  stub.showWarningMessage = async (message: string, options?: { modal?: boolean; detail?: string }, ...buttons: string[]) => {
    if (options?.modal !== true) return void seen.messages.push(message);
    asked.push(`${message}\n${options.detail}`);
    return (await meanwhile()) === false ? undefined : buttons[0];
  };
  return asked;
}
const INACTIVE = { status: coded(0, "Inactive") };

test("the two buttons set their filters, say which ones, and can be taken back (70)", async () => {
  const people = [person("jjones", "John"), person("sold", "Sam", { lastLogin: "2020-01-01T10:00:00Z" }), person("nnever", "Nina", { lastLogin: "" }), person("uunknown", "Uma", { lastLogin: undefined }), person("msmith", "Mary", INACTIVE)];
  const { send } = await open(dataOf(people));
  assert.match(draw().parts["users-activity"], /aria-pressed="false">Inactive users <strong>1<.*aria-pressed="false">Not active lately <strong>2</);
  assert.match(draw().parts["users-filters"], /No filter is set\./);
  await send({ type: "activity", list: "users", name: "notLately" });
  const logins = (): string[] => [...draw().parts["users-table"].matchAll(/<\/td><td>(\w+)<\/td><td>\w+@/g)].map(([, login]) => login);
  assert.deepEqual(logins(), ["nnever", "sold"]);
  assert.match(draw().parts["users-activity"], /aria-pressed="true">Not active lately/);
  assert.match(draw().parts["users-filters"], /Filters set: Status: Active; Last login: More than 90 days ago or never\./);
  assert.doesNotMatch(draw().parts["users-table"], /activateUser/);
  await send({ type: "activity", list: "users", name: "inactive" });
  assert.deepEqual(logins(), ["msmith"]);
  assert.match(draw().parts["users-filters"], /Filters set: Status: Inactive\./);
  assert.match(draw().parts["users-table"], /data-act="activateUser" data-key="[^"]*msmith[^"]*" aria-label="Activate User\.\.\. smith, Mary"/);
  await send({ type: "activity", list: "users", name: "inactive" });
  assert.equal(logins().length, 5);
  await send({ type: "activity", list: "users", name: "toString" });
  assert.equal(logins().length, 5);
});

test("each user has the action of its status, and none of both when the status is not known (69)", async () => {
  const { send } = await open(dataOf([...PEOPLE, person("iold", "Ida", INACTIVE), person("uunknown", "Uma", { status: undefined })]), { target: { user: JONES } });
  const details = async (login: string): Promise<string> => (await send({ type: "openUser", key: userKey({ company: "_host", login }) }), draw().parts["users-details"]);
  assert.match(await details("jjones"), />Reset Password\.\.\.<.*>Inactivate User\.\.\.</);
  assert.doesNotMatch(await details("jjones"), /"activateUser"/);
  assert.match(await details("iold"), />Activate User\.\.\.</);
  assert.doesNotMatch(await details("iold"), /inactivateUser/);
  assert.match(await details("uunknown"), /did not send the status of this user/);
  assert.doesNotMatch(await details("uunknown"), /data-act="(in)?activateUser"/);
  for (const act of ["resetUserPassword", "inactivateUser", "activateUser"]) {
    await send({ type: act, key: JONES });
    assert.deepEqual(seen.commands.at(-1), [`argano.bml.${act}`, { ...ROW, userKey: JONES }]);
  }
});

test("the own login has both actions off with the reason, and the command refuses it too (Z)", async () => {
  await service.saveCustomers([{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", url: "https://dev.example.com", username: "JJones", restVersion: 19 }] }] as Customer[]);
  await open(dataOf(PEOPLE), { target: { user: JONES } });
  assert.match(html(), /disabled>Reset Password\.\.\.<.*disabled>Inactivate User\.\.\.</);
  assert.match(html(), /cannot get a new password here.*cannot be inactivated here/);
  assert.doesNotMatch(html(), /disabled>Edit User/);
  const asked = questions();
  await changeStatus("jjones", false);
  assert.match(seen.messages.at(-1)!, /cannot be inactivated here/);
  assert.deepEqual([asked, site.writes], [[], []]);
});

test("Inactivate and then Activate change only the status, ask first, and the groups stay (AA)", async () => {
  write(script("alpha", "one"), 'return _system_user_login == "jjones" or "jjones" == "x";');
  await open(dataOf([person("jjones", "John", member("salesEast"))]));
  const asked = questions();
  await changeStatus("jjones", false);
  assert.match(asked[0], /^Inactivate the CPQ user Jones, John \(jjones\) on Acme \/ DEV\?\nStatus: Active → Inactive\n/);
  assert.match(asked[0], /BML names this user in 1 script\./);
  assert.match(draw().parts.notice, /Jones, John is inactive now\./);
  assert.match(draw().parts["users-activity"], /Inactive users <strong>1</);
  await changeStatus("jjones", true);
  assert.match(asked[1], /^Activate the CPQ user/);
  assert.match(draw().parts.notice, /Jones, John is active now\./);
  assert.deepEqual(site.writes.map(({ method, path, body }) => [method, path, body]), [0, 1].map((value) => ["PATCH", "/companies/_host/users/jjones", { status: { value } }]));
  const [user] = store.dataOf(DEV)!.users;
  assert.deepEqual([user.status?.value, user.groups?.map(({ variableName }) => variableName), site.groups[0].members], [1, ["salesEast"], ["jjones"]]);
});

test("without a page a success is told without the name, and everything else opens the user on the page", async () => {
  await store.save(DEV, dataOf(PEOPLE));
  const asked = questions();
  await changeStatus("jjones", false);
  assert.match(asked[0], /not known whether BML names this user|names this user|No reference to this user/);
  assert.equal(seen.pages.length, 0);
  assert.equal(seen.messages.at(-1), "The user is inactive now on Acme / DEV.");
  site.override = ({ method }) => (method === "PATCH" ? { status: 403, body: { detail: "You may not change John" } } : undefined);
  await changeStatus("jjones", true);
  await page().send({ type: "ready" });
  assert.match(draw().parts.notice, /Nothing was changed\..*CPQ says: You may not change John\./);
  assert.equal(draw().lists.users, false);
  assert.doesNotMatch([...seen.messages, ...seen.logs].join("\n"), /john|jones/i);
});

test("a status that a colleague changed already is not sent, and neither is a no or a second click", async () => {
  await open(dataOf([person("jjones", "John"), person("msmith", "Mary")]));
  const asked = questions();
  await changeStatus("msmith", false);
  assert.match(draw().parts.notice, /Nothing was sent\..*status of this user is now: Inactive/);
  assert.deepEqual(asked, []);
  questions(() => false);
  await changeStatus("jjones", false);
  assert.deepEqual(site.writes, []);
  const twice = questions();
  await Promise.all([changeStatus("jjones", false), changeStatus("jjones", false)]);
  assert.deepEqual([twice.length, site.writes.length], [1, 1]);
});

test("a lost answer is not sent again, and the page shows what CPQ has now (W)", async () => {
  await open(dataOf([person("jjones", "John")]));
  questions();
  site.override = ({ method }) => (method === "PATCH" ? "lost" : undefined);
  await changeStatus("jjones", false);
  assert.equal(site.writes.length, 1);
  assert.match(draw().parts.notice, /CPQ may have done it all the same/);
  assert.match(draw().parts["users-activity"], /Inactive users <strong>1</);
});

test("a status is refused on a read-only environment, also when it becomes that while the question is open (R)", async () => {
  const saveMode = (mode: string): Promise<unknown> => Promise.resolve(service.saveCustomers([{ name: "Acme", environments: [{ name: "DEV", type: "non-prod", mode, url: "https://dev.example.com", username: "u", restVersion: 19 }] }] as Customer[]));
  await store.save(DEV, dataOf([person("jjones", "John"), person("msmith", "Mary", INACTIVE)]));
  const asked = questions(() => saveMode("read-only"));
  await changeStatus("jjones", false);
  assert.equal(asked.length, 1);
  await changeStatus("msmith", true);
  assert.equal(asked.length, 1);
  assert.match(seen.messages.at(-1)!, /read-only/i);
  assert.deepEqual(site.writes, []);
});

test("references: a link to the line, what was not searched, and never 'not used'", async () => {
  write(script("alpha", "one"), 'x = 1;\nreturn find(_system_user_groups, "salesEast");');
  const { send } = await open(dataOf(PEOPLE), { target: { group: SALES } });
  const more = draw().parts["groups-more"];
  assert.match(more, /data-act="openScript" data-path="[^"]*one\.bml" data-line="2"/);
  const [, path, title, text] = /data-path="([^"]*)"[^>]* title="([^"]*)">([^<]*)</.exec(more) ?? [];
  assert.equal(title, path, "the whole path is in the tooltip");
  assert.match(text, /^commerceAndDocuments\/.*one\.bml:2$/, "the path inside the environment");
  assert.match(more, /Run <strong>Step 2: Get All Code<\/strong>/);
  await send({ type: "openUser", key: JONES });
  assert.match(html(), /No reference found/);
  assert.doesNotMatch(html(), /not used/i);
  await send({ type: "openScript", path: "../../secret.bml", line: 1 });
  assert.deepEqual(seen.opened, []);
});

test("references: without any script the page points to the download, and it says when All Code is left out", async () => {
  const { getConfiguration } = (globalThis as any).vscodeStub.workspace;
  (globalThis as any).vscodeStub.workspace.getConfiguration = () => ({ ...getConfiguration(), get: (key: string, fallback?: unknown) => (key.endsWith("countInAnalysis") ? false : (setting(key) ?? fallback)) });
  try {
    await open(dataOf(PEOPLE));
    assert.match(draw().parts.status, /No downloaded script was searched\. Run <strong>Step 1: Download Code<\/strong> first/);
    assert.match(draw().parts.status, /left out, because the setting <code>argano\.bml\.globalWorkspace\.countInAnalysis<\/code> is off/);
  } finally {
    (globalThis as any).vscodeStub.workspace.getConfiguration = getConfiguration;
  }
});

test("typing in the users of a large group narrows the list and does not draw the field again", async () => {
  const many = Array.from({ length: 30 }, (_, i) => person(`uperson${i}`, `P${i}`, member("salesEast")));
  const { send } = await open(dataOf(many), { target: { group: SALES } });
  const field = draw().parts["groups-members-head"];
  assert.match(field, /data-members=/);
  await send({ type: "members", key: SALES, text: "person7" });
  assert.match(draw().parts["groups-members"], /1 of 30/);
  assert.equal(draw().parts["groups-members-head"], field);
});

test("the data can be deleted from the page, after a question", async () => {
  const { send } = await open(dataOf(PEOPLE));
  stub.showWarningMessage = async () => undefined;
  await send({ type: "deleteData" });
  assert.equal(draw().hasData, true);
  stub.showWarningMessage = async () => "Delete";
  await send({ type: "deleteData" });
  assert.deepEqual([draw().hasData, store.hasData(DEV)], [false, false]);
});

test("the page closes when its environment becomes another one, and production has the red band", async () => {
  await open(dataOf(PEOPLE));
  const first = page();
  await service.saveCustomers([{ name: "Acme", environments: [{ name: "DEV", type: "prod", url: "https://dev.example.com", username: "u", restVersion: 19 }] }] as Customer[]);
  settingsChanged();
  assert.equal(first.isOpen, false);
  await pages.show(ROW);
  assert.match(page().html(), /class="band prod"/);
});

test("2,500 users are drawn quickly, with 200 rows", async () => {
  const many = Array.from({ length: 2500 }, (_, i) => person(`uperson${i}`, `P${i}`, member("salesEast")));
  const { send } = await open(dataOf(many));
  const startedAt = performance.now();
  await send({ type: "filter", list: "users", filters: { text: "person" } });
  assert.ok(performance.now() - startedAt < 1000);
  assert.equal(draw().parts["users-table"].split("<tr>").length - 2, 200);
  assert.match(draw().parts["users-table"], /2,500 of 2,500/);
});

test("with several companies each row says its company, and a login that two have keeps its groups", async () => {
  const data = dataOf([person("jjones", "John", member("salesEast"))]);
  const twin = { ...data.users[0], company: "globex", groups: [] };
  const { send } = await open({ ...data, companies: [...data.companies, { login: "globex", name: "Globex", isHost: false }], users: [...data.users, twin] });
  assert.match(draw().parts["users-table"], /jjones <span class="soft">Acme<\/span>.*jjones <span class="soft">Globex<\/span>/);
  await send({ type: "tab", tab: "groups" });
  assert.match(draw().parts["groups-table"], /salesEast <span class="soft">Acme<\/span>/);
  await send({ type: "openUser", key: JONES });
  assert.match(draw().parts["users-details"], /data-act="addGroup"[^>]* disabled.*data-act="removeGroup"[^>]* disabled/);
  assert.match(draw().parts["users-details"], /Another company has a user with this login/);
  await send({ type: "openGroup", key: SALES });
  assert.match(draw().parts["groups-members"], /data-act="removeUser"[^>]* disabled/);
  assert.match(draw().parts["groups-members"], /Another company has a user with this login/);
});
