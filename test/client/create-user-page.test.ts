// The page that creates a CPQ user like another one, against a made-up site that counts what it gets (acceptance U, V, W and Y). Everybody is made up.
import { env, output, reset, seen, setting, settingsChanged } from "../helpers/vscode-stub.ts";
import type { OpenPage } from "../helpers/vscode-stub.ts";
import { FakeUsersSite } from "../helpers/fake-users-site.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { groupKey, readGroup, readUser, userKey } from "../../src/shared/cpq-users.ts";
import type { UsersAndGroups } from "../../src/shared/cpq-users.ts";
import type { UserPageDraw } from "../../src/client/webviews/user-page-script.ts";

const { CreateUserPages } = await import("../../src/client/commands/create-user.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { workspace } = await import("vscode");

const ROW = { customerName: "Acme", environmentName: "DEV", userKey: userKey({ company: "_host", login: "jjones" }) };
const PASSWORD = "Quiet-Lake-77-Stone";
const NORA = { login: "nora", firstName: "Nora", lastName: "Novak", email: "nora@example.com" };
const stub = (globalThis as unknown as { vscodeStub: { window: Record<string, unknown> } }).vscodeStub.window;
const original = { ...stub };
const realFetch = globalThis.fetch;
const group = (variableName: string) => readGroup({ variableName, label: variableName, company: { loginName: "_host" }, status: { value: 1, displayValue: "Active" }, readOnly: false }, null)!;

let site: FakeUsersSite;
let stored: UsersAndGroups;
let pages: InstanceType<typeof CreateUserPages>;
let asked: { message: string; detail: string }[];
let answer: () => string | undefined;
const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const users = { dataOf: () => stored, update: async (_place: unknown, change: (now: UsersAndGroups) => UsersAndGroups) => (stored = change(stored)), onDidChange: () => ({ dispose: () => undefined }) };
const deps = { service, users, output, resources: join(import.meta.dirname, "../../resources") };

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
  const companies = [{ login: "_host", name: "Acme", isHost: true }, { login: "globex", name: "Globex", isHost: false }];
  stored = { version: 1, fetchedAt: "2027-01-01T10:00:00Z", fetchedBy: "u", companies, users: site.users._host.map((raw) => readUser(raw, "_host")!), groups: [group("salesEast"), group("testGroup")] };
  [asked, answer] = [[], () => "Create User"];
  stub.showWarningMessage = async (message: string, options?: { modal?: boolean; detail?: string }) => {
    if (options?.modal !== true) return void seen.messages.push(message);
    asked.push({ message, detail: options.detail ?? "" });
    return answer();
  };
  pages = new CreateUserPages(deps);
});
afterEach(() => {
  pages.dispose();
  globalThis.fetch = realFetch;
});

const page = (): OpenPage => seen.pages.at(-1)!;
const draw = (): UserPageDraw => page().posted.filter((message) => (message as UserPageDraw).type === "draw").at(-1) as UserPageDraw;
const html = (): string => Object.values({ ...draw().parts, ...draw().form }).join("\n");
const type = (fields: object, permissions: object = {}): Promise<void> => page().send({ type: "typed", version: draw().version, fields, permissions });
const judge = (first = PASSWORD, second = first): Promise<void> => page().send({ type: "judgePassword", first, second });
const create = (password: object = { first: PASSWORD, second: PASSWORD, isEmailed: true }): Promise<void> => page().send({ type: "create", password });
async function open(): Promise<void> {
  assert.equal(await pages.show(ROW), true, seen.messages.at(-1));
  await page().send({ type: "ready" });
}
async function fill(more: object = {}): Promise<void> {
  await open();
  await type({ ...NORA, ...more });
  await judge();
}

/** Everything that stays somewhere: the page as it is drawn, messages, logs, commands and files. A generated password goes only to the page, in a message of its own. */
function traces(): string {
  const files = (readdirSync(env, { recursive: true, encoding: "utf8" })).map((name) => join(env, name)).filter((path) => statSync(path).isFile()).map((path) => readFileSync(path, "utf8"));
  const drawn = seen.pages.flatMap((one) => [one.title, one.html(), JSON.stringify(one.posted.filter((message) => (message as { type: string }).type !== "password"))]);
  return [...files, ...drawn, ...seen.messages, ...seen.logs, JSON.stringify([seen.commands, asked, stored, setting("customers")])].join("\n");
}

test("the page shows everything that is copied, leaves the rest empty, and ticks no right of the source (U)", async () => {
  Object.assign(site.user("jjones")!, { jobTitle: "Read again", phone: undefined, externalSsoId: undefined, fax: "555-0101", enabledForSso: { value: "SSO_ENABLED", displayValue: "Enabled" }, isUserAdminPermEnabled: true, isProxyPermEnabled: true });
  await open();
  assert.equal(page().title, "New user like Jones, John");
  for (const id of ["login", "firstName", "lastName", "email", "phone", "externalSsoId"]) assert.match(html(), new RegExp(`id="field-${id}"[^>]* value=""`), id);
  assert.match(draw().form.person, /value="Read again"/, "read from CPQ now, not from the last fetch");
  assert.match(draw().form.person, /<option value="_host" selected>Acme<\/option><option value="globex">Globex/);
  assert.match(draw().form.formats, /selected>FullAccess.*selected>English.*selected>US Dollar.*selected>Chicago/);
  assert.match(draw().form["sign-in"], /data-field="sso" checked/);
  assert.match(draw().parts["group-list"], /salesEast/);
  assert.match(draw().form.access, /checked> Testbed/);
  assert.match(draw().form.rights, /Jones, John has these rights: User admin, Proxy\..*not ticked/);
  assert.doesNotMatch(draw().form.rights, /checked/);
  assert.match(draw().parts.warnings, /SSO is on and the external SSO ID is empty/);
  assert.doesNotMatch(html(), /555-010/);
  assert.match(draw().form.person, /not copied: the phone, the external SSO ID and the administrator rights/);
  assert.doesNotMatch(html(), /Everything else is copied/);
  assert.doesNotMatch(html(), /placeholder="Not known"/, "what is left empty on purpose is not unknown");
  assert.match(page().html(), /id="password-emailed" checked/);
  assert.match(draw().parts.save, /disabled>Create User\.\.\..*Login needs a value\..*Type a password/);
});

test("one call creates the user with what is on the page, and nothing that was left empty (U)", async () => {
  Object.assign(site.user("jjones")!, { phone: "555-0100", externalSsoId: "john@sso", oauthClientId: "c", fax: "1", partnerLogin: "p", status: { value: 0, displayValue: "Inactive" }, isUserAdminPermEnabled: true });
  await fill({ jobTitle: "Manager" });
  await page().send({ type: "addGroup", key: groupKey({ company: "_host", variableName: "testGroup" }) });
  await page().send({ type: "removeGroup", key: groupKey({ company: "_host", variableName: "salesEast" }) });
  await create();
  assert.deepEqual(site.writes.map(({ method, path }) => [method, path]), [["POST", "/companies/_host/users"]]);
  const { accessPermissions, ...body } = site.writes[0].body;
  assert.equal(accessPermissions.items.length, 2);
  assert.deepEqual(body, {
    ...NORA, password: PASSWORD, emailPassword: true, status: { value: 1 }, jobTitle: "Manager", type: { value: "FULL_ACCESS" }, language: { value: "en_US" }, currency: { value: "USD" }, timeZone: { value: "America/Chicago" },
    numberFormat: { value: 0 }, dateFormat: { value: 0 }, units: { value: 0 }, enabledForSso: { value: "NOT_ENABLED" }, groups: { items: [{ variableName: "testGroup" }] },
  });
});

test("the question says who, where and with what, and without a yes nothing is sent", async () => {
  await fill({ isProxy: true });
  answer = () => undefined;
  await create();
  assert.equal(asked[0].message, "Create the CPQ user Novak, Nora (nora) on Acme / DEV?");
  for (const line of ["Like: Jones, John", "Email: nora@example.com", "Type: FullAccess", "Group Sales East: Member", "Access to Testbed: Yes", "Proxy: Yes", "CPQ emails the password to the user."]) assert.ok(asked[0].detail.split("\n").includes(line), `${line}\n${asked[0].detail}`);
  assert.doesNotMatch(asked[0].detail, /User admin|Phone/);
  assert.match(asked[0].detail, /administrator rights: Proxy/);
  assert.deepEqual(site.writes, []);
  assert.match(draw().form.person, /value="nora"/);
  await create({ first: PASSWORD, second: PASSWORD, isEmailed: false });
  assert.match(asked[1].detail, /CPQ does not email the password/);
});

test("after success the details open, and the password can still be copied until the page closes", async () => {
  await fill();
  await create();
  assert.match(draw().parts.notice, /Created on CPQ/);
  assert.deepEqual(seen.commands.at(-1), ["argano.bml.showUsersAndGroups", { customerName: "Acme", environmentName: "DEV", target: { user: userKey({ company: "_host", login: "nora" }) } }]);
  assert.match(draw().parts.save, /disabled.*password stays on this page until you close it/);
  await page().send({ type: "copyPassword", value: PASSWORD });
  assert.equal(seen.clipboard, PASSWORD);
  await create();
  await page().send({ type: "generatePassword" });
  configure({ tag: "TEST" });
  assert.equal(page().posted.some((message) => (message as { type: string }).type === "password"), false, "another password would be the wrong one");
  assert.equal(site.writes.length, 1);
  await pages.show(ROW);
  assert.equal(seen.pages.length, 2, "the next user gets a page of its own");
});

test("a login of the fetched users is refused on the page, and one that only CPQ has just before sending (V)", async () => {
  await fill({ login: "MSmith" });
  assert.match(draw().parts.save, /disabled.*A user with this login already exists/);
  await create();
  assert.deepEqual([asked, site.writes], [[], []]);
  site.users._host.push({ ...site.user("msmith"), login: "nora" });
  await type(NORA);
  await create();
  assert.deepEqual(site.writes, []);
  assert.match(draw().parts.notice, /Nothing was sent.*already exists/);
  assert.match(draw().form.person, /value="nora"/);
});

test("when the answer is lost nothing is sent again, and the page says whether the login exists now (W)", async () => {
  await fill();
  site.override = ({ method }) => (method === "GET" ? undefined : { status: 504 });
  await create();
  assert.equal(site.writes.length, 1);
  assert.match(draw().parts.notice, /CPQ may have done it all the same.*CPQ does not have this user now/);
  assert.doesNotMatch(draw().parts.save, /disabled/);
  site.override = ({ method }) => (method === "GET" ? undefined : "lost");
  await create();
  assert.equal(site.writes.length, 2);
  assert.match(draw().parts.notice, /No answer came, but CPQ has this user now/);
  assert.match(draw().parts.save, /disabled/);
  assert.equal(seen.commands.at(-1)?.[0], "argano.bml.showUsersAndGroups");
});

test("CPQ's reason for a refused password is shown without the password, and another one can be tried (Y)", async () => {
  await fill();
  site.override = ({ method }) => (method === "GET" ? undefined : { status: 400, body: { detail: `The password ${PASSWORD} has no exclamation mark` } });
  await create();
  assert.match(draw().parts.notice, /CPQ says: The password \(password\) has no exclamation mark/);
  assert.match(draw().form.person, /value="nora"/);
  assert.doesNotMatch(draw().parts.save, /disabled/);
  assert.doesNotMatch(traces(), new RegExp(PASSWORD));
});

test("no password is in the page as it is drawn, a title, message, log, command, file or setting (Y)", async () => {
  await fill();
  await create();
  await page().send({ type: "generatePassword" });
  page().close();
  assert.doesNotMatch(traces(), new RegExp(PASSWORD, "i"));
  assert.doesNotMatch([...seen.messages, ...seen.logs].join("\n"), /nora|novak|jones/i);
  await open();
  assert.match(page().html(), /<input type="password" id="password-first"(?![^>]*value=)/);
  assert.match(draw().parts.save, /Type a password/);
  assert.doesNotMatch(readFileSync(join(import.meta.dirname, "../../src/client/webviews/password-part-html.ts"), "utf8") + page().html().split("<script")[1], /setState|localStorage|sessionStorage/);
});

test("a generated password is sent to the page alone, and what is typed twice must be the same", async () => {
  await fill();
  await page().send({ type: "generatePassword" });
  const { value } = page().posted.find((message) => (message as { type: string }).type === "password") as { value: string };
  assert.match(value, /^([A-Z][a-z]+-){4}\d\d$/);
  await judge(value);
  assert.doesNotMatch(traces(), new RegExp(value));
  await judge(PASSWORD, "other");
  assert.match(draw().parts.save, /disabled.*not the same/);
  await create({ first: PASSWORD, second: "other", isEmailed: true });
  assert.deepEqual(asked, []);
  await judge("nora12");
  assert.match(draw().parts["password-judged"], /shorter than 12.*holds the login/);
});

test("a refused environment opens no page and says why, and one that is refused meanwhile sends nothing (R)", async () => {
  configure({ mode: "read-only" });
  assert.equal(await pages.show(ROW), false);
  assert.match(seen.messages.at(-1)!, /read-only/i);
  configure({ mode: "read-write" });
  await fill();
  answer = () => (configure({ mode: "read-only" }), "Create User");
  await create();
  assert.deepEqual(site.writes, []);
  // The band is another one, so the page is drawn from the start and asks for its parts.
  await page().send({ type: "ready" });
  assert.match(draw().parts.save, /disabled.*read-only in this extension/);
  assert.match(draw().form.person, /value="nora"/);
  await create();
  assert.equal(asked.length, 1);
});

test("a second click while the first one runs does nothing, and another address closes the page", async () => {
  await fill();
  await Promise.all([create(), create()]);
  assert.deepEqual([asked.length, site.writes.length], [1, 1]);
  await pages.show(ROW);
  configure({ url: "https://other.example.com" });
  assert.equal(page().isOpen, false);
});

test("what CPQ sends is plain text, and groups that are not known are not copied", async () => {
  const evil = '<b>x</b>"';
  Object.assign(site.user("jjones")!, { firstName: evil, jobTitle: evil, isProxyPermEnabled: true });
  stored.companies[1].name = evil;
  site.override = ({ path, query }) => (path.endsWith("/jjones/groups") ? { status: 403 } : path.endsWith("/jjones") && query.has("expand") ? { status: 400 } : undefined);
  await open();
  assert.doesNotMatch(html() + page().html(), /<b>/);
  assert.match(draw().parts["group-list"], /groups of the other user are not known/);
});

test("two groups with one variable name are refused on the page, and each group says its company", async () => {
  stored = { ...stored, groups: [...stored.groups, { ...group("testGroup"), company: "globex" }] };
  await fill();
  for (const company of ["_host", "globex"]) await page().send({ type: "addGroup", key: groupKey({ company, variableName: "testGroup" }) });
  assert.match(draw().parts["group-list"], /Globex/);
  assert.match(draw().parts.save, /disabled.*Two of the groups have the variable name testGroup/);
  await create();
  assert.deepEqual(site.writes, []);
});
