// scripts/users-write-facts.ts against a made-up site. fetch is replaced, so these tests make no network calls.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { collectInput, run } from "../../scripts/users-write-facts.ts";
import type { Input } from "../../scripts/users-write-facts.ts";
import type { Environment } from "../../src/shared/environments.ts";
import { devSite, FakeUsersSite, leaksIn, PASSWORD } from "../helpers/fake-users-site.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const basic: Input = { company: "_host", login: "jjones", group: "testGroup", password: null, create: null };
const newUser = { login: "newbie", email: "nora.novak@acme.example.com", firstName: "Nora", lastName: "Novak", password: "River-Pass-22", sendsEmail: false };
const everything: Input = { ...basic, password: { value: "River-Pass-22", sendsEmail: true }, create: newUser };

interface Options {
  env?: Environment;
  input?: Input;
  /** What the person types. */
  answer?: (question: string, site: FakeUsersSite) => string;
  now?: () => Environment | undefined;
}

async function trial(site: FakeUsersSite, { env = devSite, input = basic, answer = () => "SEND", now = () => env }: Options = {}): Promise<{ text: string; questions: string[] }> {
  globalThis.fetch = site.fetch as typeof fetch;
  const lines: string[] = [];
  const questions: string[] = [];
  const ask = async (question: string): Promise<string> => {
    questions.push(question);
    return answer(question, site);
  };
  await run(env, PASSWORD, input, { say: (line) => void lines.push(line), ask, now });
  return { text: lines.join("\n"), questions };
}

const stateOf = (site: FakeUsersSite): string => JSON.stringify([site.user("jjones"), site.groups.map(({ members }) => [...members].sort())]);

test("production and read-only are refused, and nothing is sent or asked", async () => {
  for (const env of [{ ...devSite, type: "prod" }, { ...devSite, mode: "read-only" }] as Environment[]) {
    const site = new FakeUsersSite();
    let asked = 0;
    await assert.rejects(trial(site, { env, answer: () => ((asked += 1), "SEND") }), /Nothing was sent/);
    assert.equal(site.sent.length + asked, 0);
  }
});

test("an environment that becomes read-only or production while the question is open gets no write", async () => {
  for (const change of [{ mode: "read-only" }, { type: "prod" }] as Partial<Environment>[]) {
    const site = new FakeUsersSite();
    let current = devSite;
    const { text } = await trial(site, { now: () => current, answer: () => ((current = { ...devSite, ...change }), "SEND") });
    assert.equal(site.writes.length, 0);
    assert.match(text, /Stopped/);
  }
});

test("the login that the script signs in with is refused, also with other capital letters or its company", async () => {
  for (const login of ["extension.login", " Extension.LOGIN ", "acme/extension.login"]) {
    const site = new FakeUsersSite();
    await assert.rejects(trial(site, { input: { ...basic, login } }), /signs in with/);
    assert.equal(site.sent.length, 0);
  }
  await assert.rejects(trial(new FakeUsersSite(), { input: { ...everything, create: { ...newUser, login: "extension.login" } } }), /signs in with/);
});

const fusion: Environment = { ...devSite, platform: "fusion", username: "", oauthTokenUrl: "https://login.example.com/token", oauthClientId: "client-77", oauthScope: "scope" };
function fusionSite(clientId: string | undefined): FakeUsersSite {
  const site = new FakeUsersSite();
  if (clientId !== undefined) site.user("jjones")!.oauthClientId = clientId;
  const answer = site.fetch;
  site.fetch = async (url, init) => (String(url).endsWith("/token") ? Response.json({ access_token: "t", expires_in: 3600 }) : answer(String(url).replace("/cpq/rest", "/rest"), init));
  return site;
}

test("with OAuth the user of the same client is refused, and the person must say so when CPQ does not send the client", async () => {
  const own = fusionSite("client-77");
  const { text } = await trial(own, { env: fusion });
  assert.match(text, /signs in with/);
  assert.equal(own.writes.length, 0);
  assert.deepEqual(leaksIn(text), []);
  const unknown = fusionSite(undefined);
  await trial(unknown, { env: fusion });
  assert.equal(unknown.writes.length, 0);
  const sure = fusionSite(undefined);
  await trial(sure, { env: fusion, answer: (question) => (question.includes("NOT MINE") ? "NOT MINE" : "SEND") });
  assert.ok(sure.writes.length > 0);
});

test("without the typed word nothing is sent: each step can be skipped", async () => {
  for (const typed of ["", "send", "y", "yes", "SEND it"]) {
    const site = new FakeUsersSite();
    const { questions } = await trial(site, { input: everything, answer: () => typed });
    assert.equal(site.writes.length, 0);
    assert.ok(questions.length >= 4);
  }
});

test("each write has its own confirmation, and what it will send is shown before", async () => {
  const site = new FakeUsersSite();
  let confirmed = 0;
  const { text } = await trial(site, { input: everything, answer: (question, { writes }) => {
    if (question.includes("SEND")) {
      assert.equal(writes.length, confirmed);
      confirmed += 1;
    }
    return "SEND";
  } });
  assert.equal(site.writes.length, confirmed);
  assert.equal(text.match(/This will be sent/g)?.length, confirmed);
  assert.match(text, /PATCH \/companies\/_host\/users\/<login of the test user>\n\s+\{"jobTitle":"BML Workbench test"\}/);
});

test("the report and the screen have nothing personal, also with every step and refusals of CPQ", async () => {
  const normal = await trial(new FakeUsersSite(), { input: everything });
  assert.deepEqual(leaksIn(normal.text + normal.questions.join("\n")), []);
  const site = new FakeUsersSite();
  site.override = ({ method, path }) => (method === "GET" ? undefined : { status: 400, body: { title: "Bad Request", detail: `John Jones (jjones@acme.example.com) at ${path} of Acme with River-Pass-22` } });
  const refused = await trial(site, { input: everything });
  assert.match(refused.text, /HTTP 400: Bad Request/);
  assert.deepEqual(leaksIn(refused.text + refused.questions.join("\n")), []);
});

test("every value is put back: the user and the groups are as before", async () => {
  for (const groupBody of ["operations", "list"] as const) {
    const site = new FakeUsersSite();
    site.groupBody = groupBody;
    const before = stateOf(site);
    const { text } = await trial(site);
    assert.equal(stateOf(site), before);
    assert.match(text, /inactive.*number 0/i);
    assert.match(text, groupBody === "list" ? /a list with ADD and REMOVE: works/ : /`operations` with add and remove: works/);
    assert.match(text, /Everything that was changed is put back/);
  }
});

test("when the person does not put a value back, it is offered again at the end and then named", async () => {
  const site = new FakeUsersSite();
  const { text, questions } = await trial(site, { answer: (question) => (/put back/i.test(question) ? "" : "SEND") });
  assert.ok(questions.filter((question) => /put back/i.test(question)).length >= 4);
  assert.match(text, /Not put back[^]*jobTitle/);
  assert.match(text, /Not put back[^]*status/);
});

test("a lost answer is never sent again: the user is read, and the change is put back", async () => {
  const site = new FakeUsersSite();
  const before = stateOf(site);
  let isFirst = true;
  site.override = ({ method }) => (method !== "GET" && isFirst ? ((isFirst = false), "lost") : undefined);
  const { text } = await trial(site);
  assert.match(text, /CPQ may have done it all the same/);
  assert.equal(site.writes.filter(({ body }) => body?.jobTitle === "BML Workbench test").length, 1);
  assert.equal(stateOf(site), before);
});

test("when the user cannot be read after a write, the other steps are not tried and the person is told", async () => {
  const site = new FakeUsersSite();
  site.override = ({ method }) => (method === "GET" && site.writes.length > 0 ? { status: 500 } : undefined);
  const { text } = await trial(site, { answer: (question) => (/put back/i.test(question) ? "" : "SEND") });
  assert.equal(site.writes.length, 1);
  assert.match(text, /Not put back[^]*jobTitle/);
});

test("when a lost change is not there yet, the end says that it can still come", async () => {
  const site = new FakeUsersSite();
  const answer = site.fetch;
  site.fetch = async (url, init = {}) => {
    if (init.method !== "PATCH" || site.writes.length > 0) return answer(url, init);
    site.sent.push({ method: "PATCH", path: "", query: new URLSearchParams(), body: undefined });
    throw new TypeError("socket closed");
  };
  const { text } = await trial(site);
  assert.match(text, /jobTitle of the test user: no answer came, so CPQ can still change it/);
  assert.ok(site.writes.every(({ body }) => body?.jobTitle === undefined));
});

test("a changed password is named at the end, because it cannot be put back", async () => {
  const { text } = await trial(new FakeUsersSite(), { input: { ...basic, password: { value: "River-Pass-22", sendsEmail: false } } });
  assert.match(text, /Not put back[^]*the password of the test user/);
});

test("a redirect is not followed with a change", async () => {
  const site = new FakeUsersSite();
  const inits: RequestInit[] = [];
  const answer = site.fetch;
  site.fetch = async (url, init = {}) => (inits.push(init), answer(url, init));
  await trial(site);
  assert.ok(inits.filter(({ method }) => method !== "GET").every(({ redirect }) => redirect === "manual"));
});

test("a partner user is tried with both companies in the address of the group", async () => {
  const site = new FakeUsersSite();
  await trial(site, { input: { ...basic, company: "globex", login: "pbrown" } });
  const companies = new Set(site.writes.filter(({ path }) => path.includes("/groups/")).map(({ path }) => path.split("/")[2]));
  assert.deepEqual([...companies].sort(), ["_host", "globex"]);
});

test("the access permissions are put back with the whole list", async () => {
  const site = new FakeUsersSite();
  const all = structuredClone(site.user("jjones")!.accessPermissions);
  await trial(site);
  const lists = site.writes.filter(({ method }) => method === "PUT").map(({ body }) => body.items.length);
  assert.deepEqual(lists, [2, 1, 2]);
  assert.deepEqual(site.user("jjones")!.accessPermissions, all);
});

test("passwords, emails and a new user are never tried unless they were chosen", async () => {
  const site = new FakeUsersSite();
  await trial(site);
  assert.ok(site.writes.every(({ method, body, path }) => method !== "POST" && body?.password === undefined && !path.includes("resetPassword")));
  const quiet = new FakeUsersSite();
  await trial(quiet, { input: { ...basic, password: { value: "River-Pass-22", sendsEmail: false } } });
  assert.ok(quiet.writes.every(({ body, path }) => body?.emailPassword !== true && !path.includes("resetPassword")));
});

test("a login that exists is not created, and a new user is made inactive at the end", async () => {
  const taken = new FakeUsersSite();
  await trial(taken, { input: { ...everything, create: { ...newUser, login: "msmith" } } });
  assert.ok(taken.writes.every(({ method, path }) => method !== "POST" || !path.endsWith("/users")));
  const site = new FakeUsersSite();
  const { text } = await trial(site, { input: everything });
  assert.deepEqual((site.user("newbie") as { status: { value: number } }).status.value, 0);
  assert.match(text, /a login that exists is refused: yes/);
  assert.doesNotMatch(text, /fields of the user that changed: (?!none)/);
});

const answers = (...typed: string[]) => {
  const questions: string[] = [];
  const next = async (question: string): Promise<string> => (questions.push(question), typed.shift() ?? "");
  return { questions, terminal: { say: () => undefined, ask: next, askHidden: next } };
};

test("the optional steps are off when the person presses Enter, and their questions say what they leave behind", async () => {
  const { questions, terminal } = answers("", "jjones");
  assert.deepEqual(await collectInput(devSite, terminal), { ...basic, group: null });
  const text = questions.join("\n");
  assert.match(text, /old password cannot be put back/i);
  assert.match(text, /real email/i);
  assert.match(text, /cannot delete/i);
});
