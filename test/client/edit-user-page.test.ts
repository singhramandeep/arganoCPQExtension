// The page that edits a CPQ user, against a made-up site that counts what it gets (acceptance R, S and T of the users and groups). Everybody is made up.
import { output, reset, seen, setting, settingsChanged } from "../helpers/vscode-stub.ts";
import type { OpenPage } from "../helpers/vscode-stub.ts";
import { FakeUsersSite } from "../helpers/fake-users-site.ts";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { groupKey, readGroup, readUser, userKey } from "../../src/shared/cpq-users.ts";
import type { UsersAndGroups } from "../../src/shared/cpq-users.ts";
import type { UserPageDraw } from "../../src/client/webviews/user-page-script.ts";

const { EditUserPages } = await import("../../src/client/commands/edit-user.ts");
const { onDidChangeUser, sendUserChange, readUserForChange } = await import("../../src/client/change-user.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { checkAccessWith } = await import("../../src/client/access-gate.ts");
const { workspace } = await import("vscode");

const DEV = { customer: "Acme", environment: "DEV" };
const ROW = { customerName: "Acme", environmentName: "DEV", userKey: userKey({ company: "_host", login: "jjones" }) };
const keyOf = (variableName: string): string => groupKey({ company: "_host", variableName });
const stub = (globalThis as unknown as { vscodeStub: { window: Record<string, unknown> } }).vscodeStub.window;
const original = { ...stub };
const realFetch = globalThis.fetch;
const group = (variableName: string, more: object = {}) => readGroup({ variableName, label: variableName, company: { loginName: "_host" }, status: { value: 1, displayValue: "Active" }, readOnly: false, ...more }, null)!;

let site: FakeUsersSite;
let stored: UsersAndGroups;
let pages: InstanceType<typeof EditUserPages>;
/** What the user was asked, and what the user answers. */
let asked: { message: string; detail: string }[];
let answer: () => string | undefined;
const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const users = { dataOf: () => stored, update: async (_place: unknown, change: (now: UsersAndGroups) => UsersAndGroups) => (stored = change(stored)), onDidChange: () => ({ dispose: () => undefined }) };
const deps = { service, users, output };

/** Changes the environment in the settings, as the settings page does. */
function configure(more: object): void {
  const [customer] = setting("customers") as { name: string; environments: object[] }[];
  void workspace.getConfiguration().update("customers", [{ ...customer, environments: [{ ...customer.environments[0], ...more }] }]);
  settingsChanged();
}

beforeEach(() => {
  reset();
  Object.assign(stub, original);
  site = new FakeUsersSite();
  globalThis.fetch = site.fetch as typeof fetch;
  const language = { value: "de_DE", displayValue: "German" };
  const people = site.users._host.map((raw) => readUser(raw.login === "msmith" ? { ...raw, language } : raw, "_host")!);
  stored = { version: 1, fetchedAt: "2027-01-01T10:00:00Z", fetchedBy: "u", companies: [{ login: "_host", name: "Acme", isHost: true }], users: people, groups: [group("salesEast"), group("testGroup"), group("locked", { readOnly: true })] };
  [asked, answer] = [[], () => "Save to CPQ"];
  stub.showWarningMessage = async (message: string, options?: { modal?: boolean; detail?: string }) => {
    if (options?.modal !== true) return void seen.messages.push(message);
    asked.push({ message, detail: options.detail ?? "" });
    return answer();
  };
  pages = new EditUserPages(deps);
});
afterEach(() => {
  pages.dispose();
  checkAccessWith(null);
  globalThis.fetch = realFetch;
});

const page = (): OpenPage => seen.pages.at(-1)!;
const draw = (): UserPageDraw => page().posted.at(-1) as UserPageDraw;
const html = (): string => Object.values({ ...draw().parts, ...draw().form }).join("\n");
const type = (fields: object, permissions: object = {}): Promise<void> => page().send({ type: "typed", version: draw().version, fields, permissions });
const save = (): Promise<void> => page().send({ type: "save" });
async function open(): Promise<void> {
  assert.equal(await pages.show(ROW), true);
  await page().send({ type: "ready" });
}
const bodies = (): unknown[] => site.writes.map(({ body }) => body);

test("the page has every field of the user, the sentence about the choices, and no dead button", async () => {
  await open();
  assert.equal(page().title, "Edit User: Jones, John");
  for (const label of ["First name", "Last name", "Email", "Job title", "Phone", "Type", "Language", "Currency", "Time zone", "Number format", "Date format", "Units", "External SSO ID"]) assert.match(html(), new RegExp(`>${label}</label>`), label);
  assert.match(html(), /These are the values that users of this site already have\. CPQ may offer more\. Choose one of these for now, and change it later in CPQ if you need another one\./);
  assert.match(draw().form.formats, />German<\/option>/);
  assert.match(draw().form.rights, /Administrator rights give much power/);
  assert.match(draw().parts.who, /<dd>jjones<\/dd>.*<dd>Acme<\/dd>.*<dd>Active<\/dd>/);
  assert.match(draw().parts.save, /disabled>Save to CPQ\.\.\.<\/button><span role="status">Nothing is changed yet\./);
  assert.doesNotMatch(html() + page().html(), /Similar|Reset Password|Inactivate/);
});

test("only the changed fields are sent, once, after a question with the old and new values (S)", async () => {
  await open();
  await type({ firstName: "John", lastName: "Jones", jobTitle: "Manager", isUserAdmin: true });
  assert.match(draw().parts.save, />Save to CPQ\.\.\.<\/button><span role="status">2 changes/);
  assert.match(draw().parts.changes, /<td>Job title<\/td><td>Sales clerk<\/td><td>Manager<\/td>/);
  await save();
  assert.equal(asked[0].message, "Change the CPQ user Jones, John (jjones) on Acme / DEV?");
  assert.match(asked[0].detail, /Job title: Sales clerk → Manager/);
  assert.match(asked[0].detail, /administrator rights: User admin/);
  assert.deepEqual(bodies(), [{ jobTitle: "Manager", isUserAdminPermEnabled: true }]);
  assert.match(draw().parts.notice, /Changed on CPQ/);
  assert.match(draw().parts.save, /Nothing is changed yet/);
  assert.equal(stored.users.find(({ login }) => login === "jjones")?.jobTitle, "Manager");
});

test("without a yes nothing is sent, and what was typed stays", async () => {
  await open();
  await type({ jobTitle: "Manager" });
  answer = () => undefined;
  await save();
  assert.deepEqual(site.writes, []);
  assert.match(draw().parts.changes, /Manager/);
  assert.equal(draw().isBusy, false);
});

test("a colleague's change stops it and shows both values, and everything else that was typed stays (S)", async () => {
  await open();
  await type({ jobTitle: "Manager", phone: "555-0100" });
  Object.assign(site.user("jjones")!, { jobTitle: "Director", email: "new@example.com" });
  await save();
  assert.deepEqual(site.writes, []);
  assert.match(draw().parts.decide, /<td>Job title<\/td><td>Sales clerk<\/td><td>Director<\/td><td>Manager<\/td>/);
  assert.match(draw().form.person, /value="Manager".*value="555-0100"/);
  assert.match(draw().form.person, /new@example\.com/);
  await page().send({ type: "useCpq", index: 0 });
  assert.equal(draw().parts.decide, "");
  assert.match(draw().form.person, /value="Director".*value="555-0100"/);
  await save();
  assert.deepEqual(bodies(), [{ phone: "555-0100" }]);
});

test("after a drift the user can also send the own value", async () => {
  await open();
  await type({ jobTitle: "Manager" });
  Object.assign(site.user("jjones")!, { jobTitle: "Director" });
  await save();
  await save();
  assert.match(asked[1].detail, /Job title: Director → Manager/);
  assert.deepEqual(bodies(), [{ jobTitle: "Manager" }]);
});

test("one group added and one removed is one call for each, and never the whole list (T)", async () => {
  await open();
  await page().send({ type: "groupText", text: "test" });
  assert.match(draw().parts["group-found"], /Add Group testGroup/);
  await page().send({ type: "addGroup", key: keyOf("testGroup") });
  await page().send({ type: "removeGroup", key: keyOf("salesEast") });
  assert.match(draw().parts["group-list"], /Will be added.*Will be removed.*>Keep</);
  await save();
  assert.deepEqual(site.writes.map(({ path }) => path), ["/companies/_host/groups/testGroup/users", "/companies/_host/groups/salesEast/users"]);
  assert.deepEqual(site.groups.map(({ members }) => members), [[], ["msmith", "jjones"]]);
});

test("when the second group fails, the page names both and keeps the rest of the edit (T)", async () => {
  await open();
  await page().send({ type: "addGroup", key: keyOf("testGroup") });
  await page().send({ type: "removeGroup", key: keyOf("salesEast") });
  site.override = ({ method, path }) => (method !== "GET" && path.includes("salesEast") ? { status: 400, body: { detail: "No rights for this group" } } : undefined);
  await save();
  assert.match(draw().parts.notice, /Not everything was changed.*added to the group testGroup.*removed from the group Sales East\. CPQ says: No rights for this group/);
  assert.match(draw().parts["group-list"], /Will be removed/);
  assert.match(draw().parts.save, /1 change</);
});

test("a read-only group says why it cannot be chosen, and the last group gives a warning", async () => {
  await open();
  await page().send({ type: "groupText", text: "locked" });
  assert.match(draw().parts["group-found"], /read-only on CPQ.*disabled>Add Group/);
  await page().send({ type: "removeGroup", key: keyOf("salesEast") });
  assert.match(draw().parts.changes, /last group/);
});

test("an answer that never came shows what CPQ has, sends nothing again, and keeps what was typed", async () => {
  await open();
  await type({ jobTitle: "Manager", phone: "555-0100" });
  site.override = ({ method }) => (method === "GET" ? undefined : { status: 504 });
  await save();
  assert.equal(site.writes.length, 1);
  assert.match(draw().parts.notice, /CPQ may have done it all the same/);
  assert.match(draw().form.person, /value="Sales clerk"/);
  await page().send({ type: "putBack" });
  assert.match(draw().form.person, /value="Manager".*value="555-0100"/);
  site.override = () => undefined;
  await type({ jobTitle: "Director" });
  site.override = ({ method }) => (method === "GET" ? undefined : "lost");
  await save();
  assert.match(draw().form.person, /value="Director"/);
  assert.equal(draw().parts.decide, "", "CPQ did it, so there is nothing to put back");
});

test("nothing is sent when the mode, the type or the access changes while the question is open, and the page says why (R)", async () => {
  const changes: [() => void, () => void, RegExp][] = [
    [() => configure({ mode: "read-only" }), () => configure({ mode: "read-write" }), /read-only in this extension/],
    [() => configure({ type: "prod" }), () => configure({ type: "non-prod" }), /users\.allowProduction/],
    [() => checkAccessWith({ refusalOf: () => ({ reason: "permission", text: "Not allowed for you." }), tell: () => undefined, askNow: async () => undefined } as never), () => checkAccessWith(null), /Not allowed for you/],
  ];
  await open();
  for (const [change, back, reason] of changes) {
    await type({ jobTitle: "Manager" });
    answer = () => (change(), "Save to CPQ");
    await save();
    // With another mode or type the band is drawn again, and the new page asks for the rest.
    await page().send({ type: "ready" });
    assert.match(draw().parts.save, reason);
    assert.match(draw().parts.save, /disabled/);
    assert.match(draw().parts.changes, /Manager/, "what was typed stays");
    await save();
    back();
  }
  assert.equal(asked.length, changes.length, "no question when it is not allowed");
  assert.deepEqual(site.writes, []);
});

test("the page is not drawn again while a change is sent, and has the right band after it", async () => {
  await open();
  await type({ jobTitle: "Manager" });
  const before = page().html();
  const seenThen: string[] = [];
  answer = () => (configure({ tag: "UAT" }), seenThen.push(page().html()), "Save to CPQ");
  await save();
  assert.deepEqual(seenThen, [before]);
  assert.notEqual(page().html(), before);
  assert.match(page().html(), /UAT/);
  assert.equal(site.writes.length, 1);
});

test("a refused environment opens no page and says why; production asks with the word PRODUCTION (R)", async () => {
  configure({ mode: "read-only" });
  assert.equal(await pages.show(ROW), false);
  assert.match(seen.messages.at(-1)!, /read-only/i);
  configure({ mode: "read-write", type: "prod" });
  assert.equal(await pages.show(ROW), false);
  assert.match(seen.messages.at(-1)!, /users\.allowProduction/);
  assert.deepEqual([site.sent, seen.pages], [[], []]);
  Object.assign(seen, { aiMode: true }); // The stand-in answers this for every user setting.
  await open();
  assert.match(page().html(), /class="band prod"/);
  await type({ jobTitle: "Manager" });
  await save();
  assert.match(asked[0].message, /^PRODUCTION: /);
  assert.equal(site.writes.length, 1);
});

test("a second Save while the first one runs does nothing", async () => {
  await open();
  await type({ jobTitle: "Manager" });
  await Promise.all([save(), save()]);
  assert.deepEqual([asked.length, site.writes.length], [1, 1]);
  assert.equal(page().posted.some((message) => (message as UserPageDraw).isBusy && /disabled/.test((message as UserPageDraw).parts.save)), true);
});

test("the fields are drawn again only when their values come from elsewhere", async () => {
  await open();
  const { version } = draw();
  await type({ jobTitle: "Manager" });
  await page().send({ type: "groupText", text: "test" });
  settingsChanged();
  assert.equal(draw().version, version);
  await page().send({ type: "typed", version: version - 1, fields: { jobTitle: "old" } });
  assert.doesNotMatch(draw().parts.changes, />old</);
  configure({ tag: "TEST" });
  assert.match(draw().form.person, /value="Manager"/);
  assert.match(page().html(), /id="group-text" value="test"/);
});

test("a change from elsewhere in the extension comes in, and what was typed stays", async () => {
  await open();
  await type({ jobTitle: "Manager" });
  const before = await readUserForChange(deps, DEV, { company: "_host", login: "jjones" });
  assert.ok(typeof before === "object" && before !== null);
  await sendUserChange(deps, DEV, { kind: "edit", before, wanted: { ...before.values, groups: [] } });
  assert.match(draw().parts["group-list"], /No group/);
  assert.match(draw().form.person, /value="Manager"/);
  assert.match(draw().parts.save, /1 change</);
});

test("the own login cannot lose user admin on the page", async () => {
  configure({ username: "jjones" });
  Object.assign(site.user("jjones")!, { isUserAdminPermEnabled: true });
  await open();
  assert.match(draw().form.rights, /data-field="isUserAdmin" checked disabled/);
  assert.match(draw().form.rights, /cannot lose its user admin right here/);
});

test("one page for each user; it closes with its environment, and another address is another site", async () => {
  await open();
  await Promise.all([pages.show(ROW), pages.show(ROW)]);
  assert.equal(seen.pages.length, 1);
  configure({ url: "https://other.example.com" });
  assert.equal(page().isOpen, false);
  await Promise.all([pages.show(ROW), pages.show(ROW)]);
  assert.equal(seen.pages.length, 2);
  page().close();
  assert.equal(await pages.show({ ...ROW, userKey: "nobody" }), false);
  assert.match(seen.messages.at(-1)!, /not in the last fetch/);
});

test("what CPQ sends is plain text, and no message or log line names the user", async () => {
  const evil = '<b>x</b>"\'';
  Object.assign(site.user("jjones")!, { firstName: evil, jobTitle: evil, type: { value: evil, displayValue: evil }, accessPermissions: { items: [{ type: evil, variableName: evil, name: evil, hasAccess: true }] } });
  stored.groups.push(group(evil, { label: evil }));
  await open();
  await page().send({ type: "groupText", text: "b" });
  await type({ phone: evil });
  Object.assign(site.user("jjones")!, { phone: "1" });
  await save();
  assert.match(html(), /&lt;b&gt;x/);
  assert.doesNotMatch(html(), /<b>/);
  site.override = () => ({ status: 404, body: { detail: "jjones is gone" } });
  page().close();
  assert.equal(await pages.show(ROW), false);
  assert.match(seen.messages.at(-1)!, /could not be read from CPQ \(HTTP 404\)/);
  assert.doesNotMatch([...seen.messages, ...seen.logs].join("\n"), /jjones|john|jones/i);
});

test("a listener hears who changed, and whether a name did", async () => {
  const heard: unknown[] = [];
  const listener = onDidChangeUser(({ place, isRenamed }) => void heard.push([place.environment, isRenamed]));
  await open();
  await type({ jobTitle: "Manager" });
  await save();
  await type({ email: "john@example.com" });
  await save();
  listener.dispose();
  assert.deepEqual(heard, [["DEV", false], ["DEV", true]]);
});

test("access permissions that are not certainly all there cannot be changed, and the page says why", async () => {
  site.override = ({ path }) => (path.endsWith("/accessPermissions") ? { status: 200, body: { items: [], hasMore: true } } : undefined);
  await open();
  assert.match(draw().form.access, /not send the complete list/);
  assert.doesNotMatch(draw().form.access, /data-permission/);
});

test("with several companies each group says its company, and the groups of a login that two have cannot be changed", async () => {
  const jones = stored.users.find(({ login }) => login === "jjones")!;
  stored = { ...stored, companies: [...stored.companies, { login: "globex", name: "Globex", isHost: false }], groups: [...stored.groups, group("parts", { company: { loginName: "globex" } })] };
  await open();
  await page().send({ type: "groupText", text: "par" });
  assert.match(draw().parts["group-found"], /Globex/);
  assert.match(draw().parts["group-list"], /salesEast<\/span> <span class="soft">Acme/);
  stored = { ...stored, users: [...stored.users, { ...jones, company: "globex" }] };
  await page().send({ type: "groupText", text: "test" });
  assert.match(draw().parts["group-list"], /Another company has a user with this login/);
  assert.match(draw().parts["group-list"], /data-act="removeGroup"[^>]* disabled/);
  assert.match(draw().parts["group-found"], /data-act="addGroup"[^>]* disabled/);
});
