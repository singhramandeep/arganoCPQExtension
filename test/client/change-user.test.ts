// Changing a CPQ user against a made-up site that counts what it gets: what is sent, what never is, and how it ends.
import { output, reset, seen, setting } from "../helpers/vscode-stub.ts";
import { FakeUsersSite } from "../helpers/fake-users-site.ts";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import type { UserChangeRequest, UserChangeResult } from "../../src/client/change-user.ts";
import type { CpqGroup, UsersAndGroups } from "../../src/shared/cpq-users.ts";
import type { NewUser, UserForChange, UserValues } from "../../src/shared/user-edit.ts";

const { onDidChangeUser, readUserForChange, sendUserChange } = await import("../../src/client/change-user.ts");
const { whyNotChangeUser } = await import("../../src/client/user-change-gate.ts");
const { EnvironmentService } = await import("../../src/client/environment-service.ts");
const { checkAccessWith } = await import("../../src/client/access-gate.ts");
const { clearOAuthTokenCache, setCpqRequestLogger } = await import("../../src/client/cpq-api.ts");
const { copyForNewUser } = await import("../../src/shared/user-edit.ts");
const { workspace } = await import("vscode");

const PLACE = { customer: "Acme", environment: "DEV" };
const ID = { company: "_host", login: "jjones" };
const PASSWORD = "River-Candle-Forest-Tiger-42";
const realFetch = globalThis.fetch;
const group = (variableName: string): CpqGroup => ({ company: "_host", variableName, name: variableName, type: null, status: null, isReadOnly: false, access: null });
const ref = (variableName: string): { company: string; variableName: string; name: string } => ({ company: "_host", variableName, name: variableName });

let site: FakeUsersSite;
let stored: UsersAndGroups;
const service = new EnvironmentService({ get: async () => "secret" } as never, output);
const users = { dataOf: () => stored, update: async (_place: unknown, change: (now: UsersAndGroups) => UsersAndGroups | null) => (stored = change(stored) ?? stored) };
const deps = { service, users, output };

/** Changes the environment in the settings. */
function configure(more: object): void {
  const [customer] = setting("customers") as { name: string; environments: object[] }[];
  void workspace.getConfiguration().update("customers", [{ ...customer, environments: [{ ...customer.environments[0], ...more }] }]);
}
const allowProduction = (): void => void Object.assign(seen, { aiMode: true }); // The stand-in answers this for every user setting.

beforeEach(() => {
  reset();
  site = new FakeUsersSite();
  globalThis.fetch = site.fetch as typeof fetch;
  stored = { version: 1, fetchedAt: "2026-12-29T10:00:00Z", fetchedBy: "u", companies: [], users: [], groups: ["salesEast", "testGroup", "third"].map(group) };
  site.groups.push({ label: "third", variableName: "third", members: [] });
  setCpqRequestLogger((line) => seen.logs.push(line));
});
afterEach(() => {
  globalThis.fetch = realFetch;
  checkAccessWith(null);
  setCpqRequestLogger(undefined);
  clearOAuthTokenCache();
});

async function opened(): Promise<UserForChange> {
  const user = await readUserForChange(deps, PLACE, ID);
  assert.ok(user !== null && typeof user !== "string");
  return user;
}
async function edit(more: Partial<UserValues>, before?: UserForChange): Promise<UserChangeResult> {
  const from = before ?? (await opened());
  return sendUserChange(deps, PLACE, { kind: "edit", before: from, wanted: { ...from.values, ...more } });
}
const inactivate: UserChangeRequest = { kind: "status", user: ID, isActivated: false };
const newPassword: UserChangeRequest = { kind: "password", user: ID, password: { value: PASSWORD, isEmailed: true } };
const sent = (): [string, string, unknown][] => site.writes.map(({ method, path, body }) => [method, path, body]);
const textOf = (result: UserChangeResult): string => ("text" in result ? result.text : result.state);

test("an edit sends only the changed fields, once, and the stored user follows (S)", async () => {
  const result = await edit({ jobTitle: "", language: { value: "de_DE", label: "German" }, isUserAdmin: true });
  assert.deepEqual(sent(), [["PATCH", "/companies/_host/users/jjones", { jobTitle: "", language: { value: "de_DE" }, isUserAdminPermEnabled: true }]]);
  assert.equal(result.state === "sent" && result.outcome, "done");
  assert.equal(result.state === "sent" && result.now?.values.jobTitle, "");
  assert.deepEqual(stored.users.map(({ login, jobTitle }) => [login, jobTitle]), [["jjones", ""]]);
});

test("a field that a colleague changed meanwhile stops the edit and shows both values (S)", async () => {
  const before = await opened();
  Object.assign(site.user("jjones") ?? {}, { jobTitle: "Director" });
  const result = await edit({ jobTitle: "Manager", phone: "555-0100" }, before);
  assert.deepEqual(result.state === "drift" && result.drift, [{ title: "Job title", before: "Sales clerk", now: "Director", wanted: "Manager" }]);
  assert.deepEqual(site.writes, []);
});

test("one group added and another removed is one call for each, and never the whole list (T)", async () => {
  const result = await edit({ groups: [ref("testGroup")] });
  assert.deepEqual(sent(), [
    ["PATCH", "/companies/_host/groups/testGroup/users", { operations: [{ op: "add", path: "/", value: { login: "jjones" } }] }],
    ["PATCH", "/companies/_host/groups/salesEast/users", { operations: [{ op: "remove", path: "/jjones" }] }],
  ]);
  assert.equal(textOf(result), "Changed: added to the group testGroup, removed from the group Sales East.");
  assert.deepEqual(site.groups.map(({ members }) => members), [[], ["msmith", "jjones"], []]);
});

test("when the second group fails, the message names both, and the rest is not sent (T)", async () => {
  site.override = ({ method, path }) => (method === "PATCH" && path.includes("third") ? { status: 400, body: { detail: "No rights for this group" } } : undefined);
  const result = await edit({ groups: [ref("testGroup"), ref("third")] });
  assert.equal(result.state === "sent" && result.outcome, "partly");
  assert.equal(textOf(result), "Changed: added to the group testGroup. Not changed: added to the group third. CPQ says: No rights for this group. Not sent: removed from the group Sales East.");
  assert.equal(site.writes.length, 2);
});

test("access permissions are sent as the whole list", async () => {
  const before = await opened();
  await edit({ accessPermissions: (before.values.accessPermissions ?? []).slice(1) }, before);
  assert.deepEqual(sent(), [["PUT", "/companies/_host/users/jjones/accessPermissions", { items: [{ type: "dataTableFolder", variableName: "secretFolder", name: "Secret Folder", hasAccess: true }] }]]);
});

test("a list of access permissions that is not certainly whole is asked for alone, and is not known without a whole answer", async () => {
  const listed = (): number => site.sent.filter(({ method, path }) => method === "GET" && path.endsWith("/accessPermissions")).length;
  assert.equal((await opened()).values.accessPermissions?.length, 2);
  assert.equal(listed(), 1);
  assert.equal(site.sent.at(-1)?.query.get("limit"), "1000");
  const items = [{ name: "Testbed", variableName: "testbed", hasAccess: true, type: "productFamily" }];
  for (const answer of [{ status: 200, body: { items } }, { status: 200, body: { items, hasMore: true } }, { status: 403 }]) {
    site.override = ({ path }) => (path.endsWith("/accessPermissions") ? answer : undefined);
    const before = await opened();
    assert.equal(before.values.accessPermissions, null);
    assert.match(textOf(await edit({ accessPermissions: [] }, before)), /access permissions of this user are not known/);
  }
  assert.deepEqual(site.writes, []);
});

test("a permission that is taken away is left out of the list", async () => {
  const before = await opened();
  const [first, second] = before.values.accessPermissions ?? [];
  await edit({ accessPermissions: [{ ...first, hasAccess: false }, second] }, before);
  assert.deepEqual(site.writes.map(({ body }) => body.items.map(({ variableName }: { variableName: string }) => variableName)), [["secretFolder"]]);
});

test("no group is changed for a login that another company has too", async () => {
  const before = await opened();
  stored = { ...stored, users: [before.user, { ...before.user, company: "globex" }] };
  assert.match(textOf(await edit({ groups: [ref("testGroup")] }, before)), /Another company has a user with this login/);
  assert.deepEqual(site.writes, []);
});

test("a lost answer sends nothing again, and the user is read again (W)", async () => {
  site.override = ({ method }) => (method === "GET" ? undefined : "lost");
  const result = await edit({ jobTitle: "Manager", groups: [] });
  assert.equal(site.writes.length, 1);
  assert.equal(site.sent.at(-1)?.method, "GET");
  assert.equal(result.state === "sent" && result.outcome, "uncertain");
  assert.match(textOf(result), /CPQ may have done it all the same/);
  assert.equal(result.state === "sent" && result.now?.values.jobTitle, "Manager");
});

test("a refused login, a gateway that gave up and a redirect are not sent again either (W)", async () => {
  configure({ platform: "fusion", oauthTokenUrl: "https://login.example.com/token", oauthClientId: "client-77", oauthScope: "scope" });
  let tokens = 0;
  globalThis.fetch = (async (url: string, init: RequestInit) => (url.includes("/token") ? Response.json({ access_token: `t${++tokens}` }) : site.fetch(url.replace("/cpq/rest", "/rest"), init))) as typeof fetch;
  for (const [status, outcome] of [[401, "failed"], [504, "uncertain"], [307, "failed"]] as const) {
    site.sent.length = 0;
    site.override = ({ method }) => (method === "GET" ? undefined : { status });
    const before = tokens;
    const result = await sendUserChange(deps, PLACE, inactivate);
    assert.equal(result.state === "sent" && result.outcome, outcome);
    assert.equal(site.writes.length, 1);
    assert.ok(tokens > before, "a new token first");
  }
});

test("when the user cannot be read again, the message says that the data can be old", async () => {
  site.override = ({ method }) => (method === "GET" && site.writes.length > 0 ? { status: 500 } : undefined);
  const result = await edit({ jobTitle: "Manager" });
  assert.match(textOf(result), /can be old/);
  assert.equal(result.state === "sent" && result.now, null);
});

test("nothing is sent to a read-only environment, to production without the setting, or without the permission (R)", async () => {
  const before = await opened();
  const requests: UserChangeRequest[] = [inactivate, newPassword, { kind: "edit", before, wanted: { ...before.values, jobTitle: "x" } }];
  const tries = async (): Promise<void> => {
    for (const request of requests) assert.deepEqual(await sendUserChange(deps, PLACE, request), { state: "stopped" });
  };
  configure({ mode: "read-only" });
  await tries();
  configure({ mode: "read-write", type: "prod" });
  await tries();
  assert.match(seen.messages.at(-1) ?? "", /users\.allowProduction/);
  allowProduction();
  checkAccessWith({ refusalOf: ({ needs }: { needs: string[] }) => (needs.includes("manageCpqUsers") ? { reason: "permission", text: "Not allowed for you." } : null), tell: () => undefined, askNow: async () => undefined } as never);
  await tries();
  assert.equal(whyNotChangeUser(service, PLACE, "edit", "no"), "Not allowed for you.");
  assert.deepEqual(site.writes, []);
  checkAccessWith(null);
  assert.equal((await sendUserChange(deps, PLACE, inactivate)).state, "sent");
});

test("nothing is sent when the mode, the setting, the address or the access changed after the question (R)", async () => {
  const changes: (() => void)[] = [
    () => configure({ mode: "read-only" }),
    () => configure({ type: "prod" }),
    () => configure({ url: "https://other.example.com" }),
    () => void workspace.getConfiguration().update("customers", []),
  ];
  for (const change of changes) {
    reset();
    // While the user is read, just before sending.
    site.override = () => void change();
    assert.deepEqual(await sendUserChange(deps, PLACE, inactivate), { state: "stopped" });
  }
  reset();
  site.override = () => undefined;
  let isAllowed = true;
  checkAccessWith({ refusalOf: () => (isAllowed ? null : { reason: "permission", text: "No." }), tell: () => undefined, askNow: async () => void (isAllowed = false) } as never);
  assert.deepEqual(await sendUserChange(deps, PLACE, inactivate), { state: "stopped" });
  assert.deepEqual(site.writes, []);
});

test("another login, OAuth client or platform is noticed like another address, before anything is sent (R)", async () => {
  const fusion = { platform: "fusion", oauthTokenUrl: "https://login.example.com/token", oauthClientId: "client-77", oauthScope: "scope" };
  globalThis.fetch = (async (url: string, init: RequestInit) => (url.includes("/token") ? Response.json({ access_token: "t" }) : site.fetch(url.replace("/cpq/rest", "/rest"), init))) as typeof fetch;
  for (const [first, more] of [[{}, { username: "other" }], [fusion, { oauthClientId: "client-78" }], [{}, fusion]]) {
    reset();
    configure(first);
    site.override = () => void configure(more);
    assert.deepEqual(await sendUserChange(deps, PLACE, inactivate), { state: "stopped" }, JSON.stringify(more));
    assert.match(seen.messages.at(-1) ?? "", /^Not sent: the address or the login of Acme \/ DEV was changed/);
  }
  assert.deepEqual(site.writes, []);
});

test("a user of the old site is not stored beside the data of the new one, and nothing is told about it", async () => {
  const told: unknown[] = [];
  const listener = onDidChangeUser((changed) => void told.push(changed));
  site.override = ({ method }) => {
    if (method === "GET") return undefined;
    configure({ url: "https://other.example.com" });
    stored = { ...stored, site: "https://other.example.com" };
    return undefined;
  };
  assert.equal((await sendUserChange(deps, PLACE, inactivate)).state, "sent");
  listener.dispose();
  assert.deepEqual([stored.users, told], [[], []]);
});

test("a change of the mode between two requests stops the second one and says so (R)", async () => {
  site.override = ({ method }) => (method === "GET" ? undefined : void configure({ mode: "read-only" }));
  assert.equal(textOf(await edit({ jobTitle: "Manager", groups: [] })), "Changed: Job title. Not sent: removed from the group Sales East.");
  assert.equal(site.writes.length, 1);
});

test("the own login cannot be inactivated, get a new password or lose user admin (Z)", async () => {
  Object.assign(site.user("jjones") ?? {}, { isUserAdminPermEnabled: true });
  configure({ username: "JJones" });
  const before = await opened();
  assert.equal(before.own, "yes");
  for (const request of [inactivate, newPassword]) assert.deepEqual(await sendUserChange(deps, PLACE, request), { state: "stopped" });
  assert.deepEqual(await edit({ isUserAdmin: false }, before), { state: "stopped" });
  assert.deepEqual(site.writes, []);
  assert.equal((await edit({ jobTitle: "Manager" }, before)).state, "sent");
});

test("with OAuth the own login is found in the details of the user, and the client ID is not stored (Z)", async () => {
  configure({ platform: "fusion", oauthTokenUrl: "https://login.example.com/token", oauthClientId: "client-77", oauthScope: "scope" });
  globalThis.fetch = (async (url: string, init: RequestInit) => (url.includes("/token") ? Response.json({ access_token: "t" }) : site.fetch(url.replace("/cpq/rest", "/rest"), init))) as typeof fetch;
  assert.equal((await opened()).own, "unknown");
  Object.assign(site.user("jjones") ?? {}, { oauthClientId: "client-77" });
  assert.deepEqual(await sendUserChange(deps, PLACE, inactivate), { state: "stopped" });
  assert.deepEqual(site.writes, []);
  await edit({ jobTitle: "Manager" });
  assert.doesNotMatch(JSON.stringify(stored), /client-77/);
});

test("inactivating sends the status alone, and a user who is inactive already is not changed", async () => {
  const result = await sendUserChange(deps, PLACE, inactivate);
  assert.deepEqual(sent(), [["PATCH", "/companies/_host/users/jjones", { status: { value: 0 } }]]);
  assert.equal(result.state === "sent" && result.outcome, "done");
  assert.equal((await sendUserChange(deps, PLACE, inactivate)).state, "drift");
  assert.equal((await sendUserChange(deps, PLACE, { kind: "status", user: ID, isActivated: true })).state, "sent");
  assert.deepEqual(sent().at(-1)?.[2], { status: { value: 1 } });
});

test("a status that CPQ accepts and does not set is not called done", async () => {
  site.override = ({ method }) => (method === "GET" ? undefined : { status: 200 });
  const result = await sendUserChange(deps, PLACE, inactivate);
  assert.equal(result.state === "sent" && result.outcome, "partly");
  assert.match(textOf(result), /does not have it now: Status/);
});

test("a refusal of CPQ is shown without the password, and no log line has a name or the password", async () => {
  const details = [`${PASSWORD} of John is too weak`, `too weak: ${PASSWORD.toLowerCase()}`, `<b>${PASSWORD}</b>`];
  for (const detail of details) {
    site.override = ({ method }) => (method === "GET" ? undefined : { status: 400, body: { title: "Bad Request", detail } });
    const text = textOf(await sendUserChange(deps, PLACE, newPassword));
    assert.match(text, /CPQ says: .*\(password\)/);
    assert.doesNotMatch(text, /river/i);
  }
  site.override = () => undefined;
  await edit({ jobTitle: "Manager", groups: [] });
  site.override = ({ method }) => (method === "GET" ? undefined : "lost");
  assert.doesNotMatch(textOf(await sendUserChange(deps, PLACE, newPassword)), /river|jjones/i);
  site.override = () => "lost";
  assert.equal(await readUserForChange(deps, PLACE, ID), "The user could not be read from CPQ.");
  assert.ok(seen.logs.includes("Changing a user on Acme / DEV: done"));
  assert.doesNotMatch(seen.logs.join("\n"), /river|jjones|john|jones|sales ?east/i);
});

const like = async (more: Partial<NewUser> = {}): Promise<UserChangeRequest> => {
  const source = await opened();
  const user = { ...copyForNewUser(source).user, login: "nora", firstName: "Nora", lastName: "Novak", email: "nora@example.com", ...more };
  return { kind: "create", user, source: source.values, password: { value: PASSWORD, isEmailed: false } };
};

test("a new user goes in one call with the copied values and without what was left empty (U)", async () => {
  Object.assign(site.user("jjones") ?? {}, { phone: "555-0100", externalSsoId: "john@sso", oauthClientId: "client-5", fax: "555-0101", isUserAdminPermEnabled: true, status: { value: 0 } });
  const result = await sendUserChange(deps, PLACE, await like());
  assert.deepEqual(sent(), [["POST", "/companies/_host/users", {
    login: "nora", password: PASSWORD, emailPassword: false, status: { value: 1 }, firstName: "Nora", lastName: "Novak", email: "nora@example.com", jobTitle: "Sales clerk",
    type: { value: "FULL_ACCESS" }, language: { value: "en_US" }, currency: { value: "USD" }, timeZone: { value: "America/Chicago" }, numberFormat: { value: 0 }, dateFormat: { value: 0 }, units: { value: 0 },
    enabledForSso: { value: "NOT_ENABLED" }, groups: { items: [{ variableName: "salesEast" }] },
    accessPermissions: { items: [{ type: "productFamily", variableName: "testbed", name: "Testbed", hasAccess: true }, { type: "dataTableFolder", variableName: "secretFolder", name: "Secret Folder", hasAccess: true }] },
  }]]);
  assert.equal(result.state === "sent" && result.outcome, "done");
  assert.deepEqual(stored.users.map(({ login }) => login), ["nora"]);
});

test("a new user gets the rights that were ticked, and one that CPQ gives by itself is named (U)", async () => {
  await sendUserChange(deps, PLACE, await like({ isProxy: true }));
  const body = sent()[0][2] as Record<string, unknown>;
  assert.deepEqual(Object.keys(body).filter((name) => name.endsWith("PermEnabled")), ["isProxyPermEnabled"]);
  const create = await like({ login: "nina" });
  site.override = ({ method, path }) => {
    if (method === "GET" && path.endsWith("/nina") && site.user("nina") !== undefined) Object.assign(site.user("nina") ?? {}, { isUserAdminPermEnabled: true });
    return undefined;
  };
  assert.match(textOf(await sendUserChange(deps, PLACE, create)), /does not have it now: User admin/);
});

test("a login that exists, or that CPQ says nothing about, creates nobody", async () => {
  assert.match(textOf(await sendUserChange(deps, PLACE, await like({ login: "msmith" }))), /already exists/);
  const create = await like();
  site.override = ({ path }) => (path.endsWith("/nora") ? { status: 403 } : undefined);
  assert.match(textOf(await sendUserChange(deps, PLACE, create)), /did not say whether this login is free \(HTTP 403\)/);
  assert.deepEqual(site.writes, []);
});

test("a second click while the first one runs sends nothing", async () => {
  const [first, second] = await Promise.all([sendUserChange(deps, PLACE, newPassword), sendUserChange(deps, PLACE, newPassword)]);
  assert.deepEqual([first.state, second.state], ["sent", "notSent"]);
  assert.equal(site.writes.length, 1);
});
