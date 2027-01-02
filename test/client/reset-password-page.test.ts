// The page that gives a CPQ user a new password, against a made-up site that counts what it gets (acceptance R, W, Y and Z). Everybody is made up.
import { env, output, reset, seen, setting, settingsChanged } from "../helpers/vscode-stub.ts";
import type { OpenPage } from "../helpers/vscode-stub.ts";
import { FakeUsersSite } from "../helpers/fake-users-site.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { readUser, userKey } from "../../src/shared/cpq-users.ts";
import type { UsersAndGroups } from "../../src/shared/cpq-users.ts";
import type { UserPageDraw } from "../../src/client/webviews/user-page-script.ts";

const { ResetPasswordPages } = await import("../../src/client/commands/reset-password.ts");
const { readUserForChange, sendUserChange } = await import("../../src/client/change-user.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { workspace } = await import("vscode");

const rowOf = (login: string) => ({ customerName: "Acme", environmentName: "DEV", userKey: userKey({ company: "_host", login }) });
const ROW = rowOf("jjones");
const PASSWORD = "Quiet-Lake-77-Stone";
const stub = (globalThis as unknown as { vscodeStub: { window: Record<string, unknown> } }).vscodeStub.window;
const original = { ...stub };
const realFetch = globalThis.fetch;

let site: FakeUsersSite;
let stored: UsersAndGroups;
let pages: InstanceType<typeof ResetPasswordPages>;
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
  stored = { version: 1, fetchedAt: "2027-01-01T10:00:00Z", fetchedBy: "u", companies: [{ login: "_host", name: "Acme", isHost: true }], users: site.users._host.map((raw) => readUser(raw, "_host")!), groups: [] };
  [asked, answer] = [[], () => "Reset Password"];
  stub.showWarningMessage = async (message: string, options?: { modal?: boolean; detail?: string }) => {
    if (options?.modal !== true) return void seen.messages.push(message);
    asked.push({ message, detail: options.detail ?? "" });
    return answer();
  };
  pages = new ResetPasswordPages(deps);
});
afterEach(() => {
  pages.dispose();
  globalThis.fetch = realFetch;
});

const page = (): OpenPage => seen.pages.at(-1)!;
const draw = (): UserPageDraw => page().posted.filter((message) => (message as UserPageDraw).type === "draw").at(-1) as UserPageDraw;
const judge = (first = PASSWORD, second = first): Promise<void> => page().send({ type: "judgePassword", first, second });
const send = (password: object = { first: PASSWORD, second: PASSWORD, isEmailed: true }): Promise<void> => page().send({ type: "reset", password });
async function open(row = ROW): Promise<void> {
  assert.equal(await pages.show(row), true, seen.messages.at(-1));
  await page().send({ type: "ready" });
}

/** Everything that stays somewhere. A generated password goes only to the page, in a message of its own. */
function traces(): string {
  const files = readdirSync(env, { recursive: true, encoding: "utf8" }).map((name) => join(env, name)).filter((path) => statSync(path).isFile()).map((path) => readFileSync(path, "utf8"));
  const drawn = seen.pages.flatMap((one) => [one.title, one.html(), JSON.stringify(one.posted.filter((message) => (message as { type: string }).type !== "password"))]);
  return [...files, ...drawn, ...seen.messages, ...seen.logs, JSON.stringify([seen.commands, asked, stored, setting("customers")])].join("\n");
}

test("one call sends only the password, after a question, and it can be copied until the page closes", async () => {
  await open();
  assert.equal(page().title, "Reset Password: Jones, John");
  assert.match(draw().parts.who, /jjones.*Acme.*Active/);
  assert.match(draw().parts.save, /disabled.*Type a password/);
  assert.match(page().html(), /id="password-emailed" checked/);
  await judge();
  assert.doesNotMatch(draw().parts.save, /disabled/);
  await send();
  assert.equal(asked[0].message, "Reset the password of the CPQ user Jones, John (jjones) on Acme / DEV?");
  assert.match(asked[0].detail, /CPQ emails the password to the user/);
  assert.deepEqual(site.writes.map(({ method, path, body }) => [method, path, body]), [["PATCH", "/companies/_host/users/jjones", { password: PASSWORD, emailPassword: true }]]);
  assert.match(draw().parts.notice, /Changed on CPQ/);
  assert.match(draw().parts.save, /disabled.*stays on this page until you close it/);
  await page().send({ type: "copyPassword", value: PASSWORD });
  assert.equal(seen.clipboard, PASSWORD);
  await send();
  await page().send({ type: "generatePassword" });
  configure({ tag: "TEST" });
  assert.equal(page().posted.some((message) => (message as { type: string }).type === "password"), false, "another password would be the wrong one");
  assert.equal(site.writes.length, 1);
  await pages.show(ROW);
  assert.equal(seen.pages.length, 2, "the next password gets a page of its own");
});

test("without a yes, or with two passwords that differ, nothing is sent", async () => {
  await open();
  await judge(PASSWORD, "other");
  assert.match(draw().parts.save, /disabled.*not the same/);
  await send({ first: PASSWORD, second: "other", isEmailed: true });
  assert.equal(asked.length, 0);
  await judge("jjones12");
  assert.match(draw().parts["password-judged"], /shorter than 12.*holds the login/);
  answer = () => undefined;
  await send({ first: "jjones12", second: "jjones12", isEmailed: false });
  assert.match(asked[0].detail, /does not email the password.*shorter than 12/s);
  assert.deepEqual(site.writes, []);
});

test("the own login gets no page (Z)", async () => {
  configure({ username: "jjones" });
  assert.equal(await pages.show(ROW), false);
  assert.match(seen.messages.at(-1)!, /signs in to CPQ as this user.*cannot get a new password/);
  assert.deepEqual([seen.pages.length, site.writes.length], [0, 0]);
});

test("an inactive user is named as such on the page and in the question", async () => {
  await open(rowOf("msmith"));
  assert.match(draw().parts.who, /Inactive.*activate the user as well/);
  await judge();
  await send();
  assert.match(asked[0].detail, /This user is inactive/);
});

test("CPQ's reason is shown without the password, and another one can be tried (Y)", async () => {
  await open();
  await judge();
  site.override = ({ method }) => (method === "GET" ? undefined : { status: 400, body: { detail: `The password ${PASSWORD} has no exclamation mark` } });
  await send();
  assert.match(draw().parts.notice, /CPQ says: The password \(password\) has no exclamation mark/);
  assert.doesNotMatch(draw().parts.save, /disabled/);
  assert.doesNotMatch(traces(), new RegExp(PASSWORD, "i"));
});

test("no password is in the page as it is drawn, a title, message, log, command, file or setting (Y)", async () => {
  await open();
  await judge();
  await page().send({ type: "generatePassword" });
  const { value } = page().posted.find((message) => (message as { type: string }).type === "password") as { value: string };
  await judge(value);
  await send({ first: value, second: value, isEmailed: true });
  page().close();
  assert.equal(site.writes[0].body.password, value);
  assert.doesNotMatch(traces(), new RegExp(`${value}|${PASSWORD}`, "i"));
  assert.doesNotMatch([...seen.messages, ...seen.logs].join("\n"), /jones|john/i);
  await open();
  assert.match(page().html(), /<input type="password" id="password-first"(?![^>]*value=)/);
  assert.match(draw().parts.save, /Type a password/);
});

test("when the answer is lost nothing is sent again by itself (W)", async () => {
  await open();
  await judge();
  site.override = ({ method }) => (method === "GET" ? undefined : "lost");
  await send();
  assert.equal(site.writes.length, 1);
  assert.match(draw().parts.notice, /CPQ may have done it all the same/);
  assert.doesNotMatch(draw().parts.save, /disabled/);
});

test("a refused environment opens no page, and one that is refused meanwhile sends nothing (R)", async () => {
  configure({ mode: "read-only" });
  assert.equal(await pages.show(ROW), false);
  assert.match(seen.messages.at(-1)!, /read-only/i);
  configure({ mode: "read-write" });
  await open();
  await judge();
  answer = () => (configure({ mode: "read-only" }), "Reset Password");
  await send();
  assert.deepEqual(site.writes, []);
  // The band is another one, so the page is drawn from the start and asks for its parts.
  await page().send({ type: "ready" });
  assert.match(draw().parts.save, /disabled.*read-only in this extension/);
  await send();
  assert.equal(asked.length, 1);
});

test("a second click does nothing, a page that is closed says that it did not work, and another address closes it", async () => {
  await open();
  await judge();
  await Promise.all([send(), send()]);
  assert.deepEqual([asked.length, site.writes.length], [1, 1]);
  await open();
  await judge();
  site.override = ({ method }) => (method === "GET" ? undefined : { status: 500 });
  answer = () => (page().close(), "Reset Password");
  await send();
  assert.match(seen.messages.at(-1)!, /not reset as expected/);
  await open();
  configure({ url: "https://other.example.com" });
  assert.equal(page().isOpen, false);
});

test("the title of the page follows a new name", async () => {
  await open();
  const id = { company: "_host", login: "jjones" };
  const place = { customer: "Acme", environment: "DEV" };
  const before = await readUserForChange(deps, place, id);
  assert.ok(before !== null && typeof before !== "string");
  await sendUserChange(deps, place, { kind: "edit", before, wanted: { ...before.values, lastName: "Smith" } });
  assert.equal(page().title, "Reset Password: Smith, John");
});

test("what CPQ sends is plain text", async () => {
  Object.assign(site.user("jjones")!, { firstName: '<b>x</b>"', email: "<b>y</b>" });
  await open();
  assert.doesNotMatch(Object.values(draw().parts).join("\n") + page().html(), /<b>/);
});
