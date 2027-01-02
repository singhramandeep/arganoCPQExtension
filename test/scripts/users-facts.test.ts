// scripts/users-facts.ts against a made-up site. fetch is replaced, so these tests make no network calls.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../scripts/users-facts.ts";
import type { Login } from "../../scripts/users-facts.ts";
import type { Environment } from "../../src/shared/environments.ts";
import { devSite, FakeUsersSite, leaksIn, PASSWORD } from "../helpers/fake-users-site.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

async function report(site: FakeUsersSite, env: Environment = devSite, withoutRights: Login | null = null): Promise<string> {
  globalThis.fetch = site.fetch as typeof fetch;
  const lines: string[] = [];
  await run(env, PASSWORD, (line) => void lines.push(line), withoutRights);
  return lines.join("\n");
}

test("only GET requests are sent, and the report has nothing of a person, company, group or site", async () => {
  const site = new FakeUsersSite();
  const text = await report(site);
  assert.deepEqual(site.writes, []);
  assert.deepEqual(leaksIn(text), []);
});

test("each question of the ticket has an answer", async () => {
  const text = await report(new FakeUsersSite());
  for (const expected of [
    /`fields` and `expand` together: yes/,
    /limit=1000: HTTP 200/,
    /paging with limit=2: yes/,
    /totalResults: yes/,
    /number 1 = Active \(2\)/,
    /number 0 = Inactive \(1\)/,
    /string FULL_ACCESS = FullAccess \(3\)/,
    /number 0 = Sales \(2\)/,
    /partner organizations: 1/,
    /the same fields as users of the own site: yes/,
    /uiMetadata.*HTTP 200/,
    /segments\.items\[\]\.checked: boolean/,
    /users of a group: HTTP 200.*the same as with `expand=groups`: yes/,
    /groups of a user: HTTP 200.*the same as with `expand=groups`: yes/,
    /details of one user: HTTP 200/,
  ]) assert.match(text, expected);
});

test("fields that CPQ leaves out are named", async () => {
  const site = new FakeUsersSite();
  site.users._host.forEach((one) => delete one.jobTitle);
  assert.match(await report(site), /asked for but not sent: .*jobTitle/);
});

test("without an answer for groups the report says that expand does not work", async () => {
  const site = new FakeUsersSite();
  site.override = ({ query }) => (query.has("expand") && query.has("fields") ? { status: 400, body: { title: "Bad Request", detail: "No expand for jjones" } } : undefined);
  const text = await report(site);
  assert.match(text, /`fields` and `expand` together: NO/);
  assert.deepEqual(leaksIn(text), []);
});

test("a login without the rights: every 403 is in the report with its message, and the run goes on", async () => {
  const site = new FakeUsersSite();
  site.override = () => ({ status: 403, body: { title: "Forbidden", detail: "extension.login may not read users of Acme" } });
  const text = await report(site);
  assert.match(text, /HTTP 403: Forbidden: \[removed\] may not read users of \[removed\]/);
  assert.ok(site.sent.length >= 3);
  assert.deepEqual(leaksIn(text), []);
});

test("a second login is tried for the 403, and none of it is shown", async () => {
  const site = new FakeUsersSite();
  const text = await report(site, devSite, { username: "newbie", password: "River-Pass-22" });
  assert.match(text, /A login without the rights/);
  assert.deepEqual(leaksIn(text), []);
});

test("a refused login stops at once, so that the account is not locked", async () => {
  const site = new FakeUsersSite();
  site.override = () => ({ status: 401 });
  assert.match(await report(site), /refused the login/);
  assert.equal(site.sent.length, 1);
});

test("production is refused before anything is sent, and read-only is allowed because nothing changes", async () => {
  const site = new FakeUsersSite();
  await assert.rejects(report(site, { ...devSite, type: "prod" }), /non-production/);
  assert.equal(site.sent.length, 0);
  await report(site, { ...devSite, mode: "read-only" });
  assert.ok(site.sent.length > 0);
});

test("a site that gives no answer gives a report without its address", async () => {
  const site = new FakeUsersSite();
  site.override = () => "lost";
  const text = await report(site);
  assert.match(text, /no answer/);
  assert.deepEqual(leaksIn(text), []);
});
