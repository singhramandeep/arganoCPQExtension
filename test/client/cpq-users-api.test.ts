// The calls that read users, groups and companies, against a fake CPQ. fetch is replaced, so nothing leaves this computer.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { cpqRequest, fetchCompanies, fetchGroups, fetchGroupSegments, fetchMissingMemberships, fetchUserDetails, fetchUserGroups, fetchUsers, setCpqRequestLogger } from "../../src/client/cpq-api.ts";
import type { CpqGroup, CpqUser } from "../../src/shared/cpq-users.ts";

const env = { url: "https://acme.example.com", username: "admin" };
const realFetch = globalThis.fetch;
const log: string[] = [];
const sent: URL[] = [];

beforeEach(() => {
  log.length = sent.length = 0;
  setCpqRequestLogger((line) => log.push(line));
});
afterEach(() => {
  globalThis.fetch = realFetch;
  setCpqRequestLogger(undefined);
});

/** `answer` gets the path below `/rest/v19`, decoded part by part. */
function fakeCpq(answer: (path: string, query: URLSearchParams) => unknown): void {
  globalThis.fetch = (async (address: string) => {
    const url = new URL(address);
    sent.push(url);
    const body = answer(url.pathname.replace("/rest/v19", ""), url.searchParams);
    return body instanceof Response ? body : new Response(JSON.stringify(body));
  }) as unknown as typeof fetch;
}

const status = (code: number, body = ""): Response => new Response(body, { status: code });
const paths = (): string[] => sent.map((url) => url.pathname.replace("/rest/v19", ""));
const page = (all: readonly unknown[], query: URLSearchParams): object => {
  const [offset, limit] = [Number(query.get("offset")), Number(query.get("limit"))];
  return { items: all.slice(offset, offset + limit), offset, limit, hasMore: offset + limit < all.length, totalResults: all.length };
};

test("2,500 users come in with three calls and no call per user (A)", async () => {
  const all = Array.from({ length: 2500 }, (_, i) => ({ login: `user${i}`, groups: { items: [{ variableName: "sales" }] } }));
  fakeCpq((_path, query) => page(all, query));
  const users = await fetchUsers(env, "secret", "_host");
  assert.equal(users.length, 2500);
  const groups = [{ company: "_host", variableName: "sales" }] as CpqGroup[];
  assert.equal((await fetchMissingMemberships(env, "secret", { users, groups, everyCompany: true })).length, 2500);
  assert.deepEqual(paths(), ["/companies/_host/users", "/companies/_host/users", "/companies/_host/users"]);
  assert.deepEqual(sent.map((url) => url.searchParams.get("offset")), ["0", "1000", "2000"]);
  assert.equal(sent[0].searchParams.get("expand"), "groups,accessPermissions");
});

test("phone, fax and addresses are not asked for", async () => {
  fakeCpq((_path, query) => page([], query));
  await fetchUsers(env, "secret", "_host");
  const fields = sent[0].searchParams.get("fields")?.split(",") ?? [];
  assert.ok(fields.includes("lastLogin") && fields.includes("groups"));
  assert.deepEqual(fields.filter((name) => /phone|fax|^bill|^ship/i.test(name)), []);
});

test("parts of an address are encoded", async () => {
  fakeCpq(() => ({ login: "a/b ?#" }));
  await fetchUserDetails(env, "secret", { company: "part ner", login: "a/b ?#" });
  assert.deepEqual(paths(), ["/companies/part%20ner/users/a%2Fb%20%3F%23"]);
});

test("a site that refuses to expand access permissions is asked for the groups alone, then for neither", async () => {
  fakeCpq((_path, query) => (query.has("expand") ? status(400) : page([{ login: "a" }], query)));
  const [user] = await fetchUsers(env, "secret", "_host");
  assert.deepEqual([user.groups, user.accessPermissions], [null, null]);
  assert.deepEqual(sent.map((url) => url.searchParams.get("expand")), ["groups,accessPermissions", "groups", null]);
});

test("a login without the rights is refused once, with the status", async () => {
  fakeCpq(() => status(403));
  await assert.rejects(fetchUsers(env, "secret", "_host"), { name: "CpqHttpError", status: 403 });
  assert.equal(sent.length, 1);
});

test("a page that is not complete fails instead of ending the list", async () => {
  for (const answer of [{}, { items: [], hasMore: true }, { items: [{ firstName: "John" }] }]) {
    fakeCpq(() => answer);
    await assert.rejects(fetchUsers(env, "secret", "_host"), /^Error: CPQ sent an incomplete list of users\.$/);
  }
});

test("the host company is the one that CPQ calls _host", async () => {
  const all = [{ login: "partner", name: "Partner" }, { login: "acme", name: "Acme" }];
  fakeCpq((path, query) => (path === "/companies/_host" ? { login: "acme", name: "Acme" } : page(all, query)));
  const { companies, hostLogin } = await fetchCompanies(env, "secret");
  assert.equal(hostLogin, "acme");
  assert.deepEqual(companies.map(({ login, isHost }) => [login, isHost]), [["_host", true], ["partner", false]]);
});

test("when CPQ does not say which company is the host, it is not known", async () => {
  fakeCpq((path, query) => (path === "/companies/_host" ? status(404) : page([{ login: "acme" }], query)));
  const { companies, hostLogin } = await fetchCompanies(env, "secret");
  assert.equal(hostLogin, null);
  assert.deepEqual(companies.map(({ login, isHost }) => [login, isHost]), [["_host", true], ["acme", null]]);
});

test("groups come in pages, and the segments of a group in one call", async () => {
  fakeCpq((path, query) => (path.endsWith("/segments") ? { items: [{ variableName: "_logs", status: 2 }] } : page([{ variableName: "sales", company: { loginName: "acme" } }], query)));
  const [group] = await fetchGroups(env, "secret", "acme");
  assert.equal(group.company, "_host");
  assert.deepEqual(await fetchGroupSegments(env, "secret", { company: "_host", variableName: "sales" }), [{ variableName: "_logs", title: null, state: "on", segments: [] }]);
  assert.equal(sent[1].href, "https://acme.example.com/rest/v19/companies/_host/groups/sales/segments?uiMetadata=true");
});

const users = [{ company: "_host", login: "a", groups: null }, { company: "partner", login: "a", groups: null }, { company: "_host", login: "b", groups: null }, { company: "_host", login: "c", groups: null }] as unknown as CpqUser[];
const groups = [{ company: "_host", variableName: "sales", name: "Sales" }, { company: "partner", variableName: "other", name: "Other" }] as CpqGroup[];

test("without groups in the answer they are read per group, and per user only for a login that is not certain (G)", async () => {
  fakeCpq((path, query) => page(path === "/companies/_host/groups/sales/users" ? [{ login: "a" }, { login: "b" }] : path === "/companies/partner/users/a/groups" ? [{ label: "Sales", variableName: "sales" }] : [], query));
  const read = await fetchMissingMemberships(env, "secret", { users, groups, everyCompany: true });
  assert.deepEqual(read.map((user) => user.groups?.map(({ company, variableName }) => [company, variableName])), [[], [["_host", "sales"]], [["_host", "sales"]], []]);
  assert.deepEqual(paths(), ["/companies/_host/groups/sales/users", "/companies/partner/groups/other/users", "/companies/_host/users/a/groups", "/companies/partner/users/a/groups"]);
});

test("a group without a company cannot be asked, so each user is", async () => {
  fakeCpq((_path, query) => page([], query));
  const unknown = [{ ...groups[0], company: null }];
  await fetchMissingMemberships(env, "secret", { users, groups: unknown, everyCompany: true });
  assert.deepEqual(paths(), users.map(({ company, login }) => `/companies/${company}/users/${login}/groups`));
});

test("no log line or error has a name, a login or an email (M)", async () => {
  const personal = /jjones|john|partner/i;
  const user = { company: "partner", login: "jjones@example.com" };
  const broken = '{"login": "jjones@example.com", "firstName": John';
  const calls = [() => fetchUserDetails(env, "secret", user), () => fetchUserGroups(env, "secret", user), () => fetchUsers(env, "secret", "partner")];
  const answers = [() => status(404, broken), () => new Response(broken), () => new Response(null, { status: 403, statusText: "jjones may not" }), () => ({ items: "jjones" })];
  for (const answer of answers) {
    fakeCpq(answer);
    for (const call of calls.slice(answer === answers[3] ? 1 : 0)) {
      const error = (await call().then(() => assert.fail("must fail"), (problem: unknown) => problem)) as Error;
      assert.doesNotMatch(`${error.message} ${error.stack} ${String(error.cause)}`, personal);
    }
  }
  fakeCpq(() => ({ login: "jjones" }));
  await fetchUserDetails(env, "secret", user);
  assert.doesNotMatch(log.join("\n"), personal);
  assert.ok(log.includes("GET https://acme.example.com/rest/v19/companies/…/users/…"));
});

test("a user who comes twice because the pages moved is there once", async () => {
  fakeCpq((_path, query) => (query.get("offset") === "0" ? { items: [{ login: "a" }, { login: "b" }], hasMore: true } : { items: [{ login: "b" }, { login: "c" }] }));
  assert.deepEqual((await fetchUsers(env, "secret", "_host")).map(({ login }) => login), ["a", "b", "c"]);
});

test("a time limit that is over does not name the user", async () => {
  globalThis.fetch = ((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)))) as typeof fetch;
  const request = cpqRequest({ call: "fetchUserDetails", env }, `${env.url}/rest/v19/companies/_host/users/jjones`, {}, 20, async () => null);
  await assert.rejects(request, (error: Error) => /did not answer/.test(error.message) && !error.message.includes("jjones"));
});

test("an address that is not secure is refused without the login in the message", async () => {
  await assert.rejects(fetchUserDetails({ ...env, url: "http://acme.example.com" }, "secret", { company: "_host", login: "jjones" }), (error: Error) => /must use https/.test(error.message) && !error.message.includes("jjones"));
});
