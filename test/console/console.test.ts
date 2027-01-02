// The logic of the access console. How its pages work in a browser: service/test/console.browser.ts.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Auth, isServiceUrl, qrImageOf } from "../../console/src/auth.ts";
import { toCsv } from "../../src/shared/csv.ts";
import { html } from "../../console/src/html.ts";
import { KEEP_MS, type SavedSession, type SessionStore } from "../../console/src/session-store.ts";
import {
  accessOf, aiShare, daysCsv, decidedBy, EVERYONE, eventsCsv, gridRow, isInRange, isMatch, limitOf, logText, peopleWithOtherAccess, peopleWithOtherLimit, personTitle, sumBy, inboxOf, withLimit, withRule,
  type ConsoleData, type DayRow, type PersonRecord, type RuleRecord, type StateRecord,
} from "../../console/src/model.ts";
import { report } from "../../console/src/dashboard.ts";
import type { Dashboard } from "../../console/src/figures.ts";
import { chartOf, consolePage } from "../../console/src/pages.ts";
import { PAGES, targetKey, targetOfKey, type PageId, type Panel, type View } from "../../console/src/view.ts";
import { levelDecision, levelOn, mayUse, permissionDecision } from "../../src/shared/access.ts";

const AT = "2027-01-10T10:00:00.000Z";
const person = (id: string, over: Partial<PersonRecord> = {}): PersonRecord => ({
  id, groupId: null, reviewed: true, createdAt: AT, maybeKnown: [],
  computers: [{ id: `c-${id}`, machineName: `PC-${id}`, windowsUser: `user-${id}`, name: `Name ${id}`, email: `${id}@example.com`, firstSeenAt: AT, lastSeenAt: AT,
    installations: [{ id: `i-${id}`, confirmed: true, editor: "vscode", extensionVersion: "0.1.129", osVersion: "Windows 11", ip: "198.51.100.1", droppedEvents: 0, firstSeenAt: AT, lastSeenAt: AT, history: [{ field: "name", value: "Earlier Name", firstSeenAt: AT, lastSeenAt: AT }] }] }],
  ...over,
});
const state = (over: Partial<StateRecord> = {}): StateRecord => ({ settings: { accessForNew: "readWrite", minimumVersion: null, assumptions: { validate: 1, send: 2, search: 10, review: 10, document: 45, line: null, share: 50 } }, sites: [], groups: [{ id: "g", name: "Deployers" }], rules: [], limits: [], used: [], switches: [], messages: [], hosts: [{ host: "dev.example.com", names: ["Acme / DEV"] }, { host: "prod.example.com", names: null }], ...over });
const rule = (over: Partial<RuleRecord>): RuleRecord => ({ who: "everyone", id: null, host: null, level: null, permissions: {}, ...over });
const data = (people: PersonRecord[], over: Partial<StateRecord> = {}): ConsoleData => ({ people, state: state(over), inbox: { failedDeploys: [], refused: [] } });

test("the grid says which rule decided, in the order person, group, everyone, and this environment first", () => {
  const all = data([person("a", { groupId: "g" }), person("b"), person("n", { reviewed: false })], {
    settings: { ...state().settings, accessForNew: "readOnly" },
    rules: [
      rule({ host: "prod.example.com", level: "readOnly" }), rule({ who: "group", id: "g", level: "noAccess" }), rule({ who: "group", id: "g", host: "prod.example.com", permissions: { deploy: false } }),
      rule({ who: "person", id: "a", host: "prod.example.com", level: "readWrite" }),
    ],
  });
  const words = (id: string): string[] => gridRow(all, { who: "person", id }).map(({ level, decided, denied }) => `${level}: ${decided}${denied.length > 0 ? ` -${denied.join()}` : ""}`);
  assert.deepEqual(words("a"), ["noAccess: Group, all environments", "noAccess: Group, all environments", "readWrite: Person, this environment -Deploy to CPQ"]);
  assert.deepEqual(words("b"), ["readWrite: No rule", "readWrite: No rule", "readOnly: Everyone, this environment"]);
  assert.deepEqual(words("n").slice(0, 2), ["readOnly: Access for new computers", "readOnly: Access for new computers"]);
  assert.deepEqual(gridRow(all, EVERYONE).map(({ isOwn }) => isOwn), [false, false, true]);
  // What is shown is what the extension decides with the same rules.
  for (const { id } of all.people) {
    const access = accessOf(all, { who: "person", id });
    for (const cell of gridRow(all, { who: "person", id })) assert.equal(cell.level, levelOn(access, cell.host));
  }
});

test("the rule that decided belongs to the answer", () => {
  const access = { reviewed: true, accessForNew: "readWrite" as const, rules: [{ who: "person" as const, host: null, permissions: { save: true } }, { who: "everyone" as const, host: "a.example.com", permissions: { save: false }, level: "noAccess" as const }] };
  assert.equal(permissionDecision(access, "save", "a.example.com").by, access.rules[0]);
  assert.equal(mayUse(access, "save", "a.example.com"), true, "a rule of the person wins, also when it is for all environments");
  assert.equal(levelDecision(access, "a.example.com").by, access.rules[1]);
  assert.equal(decidedBy({ value: 1, by: null }), "No rule");
});

test("before a change the console knows how many people it concerns", () => {
  const before = data([person("a", { groupId: "g" }), person("b"), person("c")], { rules: [rule({ who: "person", id: "b", level: "readOnly" }), rule({ who: "group", id: "g", level: "readOnly" })] });
  assert.equal(peopleWithOtherAccess(before, withRule(before, rule({ level: "readOnly" }))), 1, "a and b have it already");
  assert.equal(peopleWithOtherAccess(before, withRule(before, rule({ level: "readWrite" }))), 0);
  assert.equal(peopleWithOtherAccess(before, withRule(before, rule({ host: "new.example.com", permissions: { save: false } }))), 3);
  assert.equal(withRule(before, rule({ who: "group", id: "g" })).state.rules.length, 1, "an empty rule goes");
  const limited = withLimit(before, { who: "person", id: "a", day: 3, month: null });
  assert.equal(peopleWithOtherLimit(limited, withLimit(limited, { ...EVERYONE, day: 9, month: 90 })), 2);
  assert.deepEqual(limitOf(withLimit(limited, { ...EVERYONE, day: 9, month: 90 }), "a"), { who: "person", id: "a", day: 3, month: null }, "the whole limit of the person counts");
  assert.equal(isInRange("0.1.129", { fromVersion: "0.1.100", toVersion: "0.1.128" }), false);
});

test("warnings come in the order of importance, and a pair once", () => {
  const all = data([person("a", { reviewed: false, maybeKnown: ["b"] }), person("b", { reviewed: false, maybeKnown: ["a"] })], { settings: { ...state().settings, minimumVersion: "0.1.130" } });
  const [first] = all.people[1]?.computers[0]?.installations ?? [];
  assert.ok(first);
  Object.assign(first, { confirmed: false, droppedEvents: 3 });
  all.inbox = { failedDeploys: [{ personId: "a", host: "prod.example.com", customer: "Acme", scriptName: "tax", at: AT, reason: "cpqRefused" }], refused: [{ personId: "a", day: "2027-01-10", count: 6 }] };
  const items = inboxOf(all, Date.parse(AT));
  assert.deepEqual(items.map(({ kind }) => kind), ["failedDeploy", "differentKey", "refused", "maybeKnown", "old", "dropped", "new"]);
  assert.match(items[0]?.title ?? "", /tax/);
});

test("a person is found by an earlier name too", () => {
  assert.ok(isMatch(person("a"), "earlier"));
  assert.ok(isMatch(person("a"), "198.51.100"));
  assert.ok(!isMatch(person("a"), "nobody"));
  assert.equal(personTitle(person("a")), "Name a (PC-a)");
  assert.equal(personTitle(undefined), "Someone who was merged");
});

const day = (over: Partial<DayRow>): DayRow => ({ personId: "a", day: "2027-01-10", activeMinutes: 1, actions: 1, failed: 0, refused: 0, typedLines: 6, aiLines: 3, largeInsertLines: 1, deletedLines: 0, created: 0, edited: 0, deleted: 0, generations: 0, ...over });

test("days are added up, and the AI share counts large inserts", () => {
  const [sum] = sumBy([day({}), day({ day: "2027-01-09", actions: 4 })], "personId");
  assert.deepEqual([sum?.actions, sum?.typedLines], [5, 12]);
  assert.equal(aiShare(day({})), "30%");
  assert.equal(aiShare(day({ typedLines: 0, aiLines: 0, largeInsertLines: 0 })), "");
});

test("no cell of a CSV can be a formula", () => {
  assert.equal(toCsv([["=1+1", "+1", "-1", "@x", "\tx", 'a "b"', "a,b\nc", 5]]), '\uFEFF"\'=1+1","\'+1","\'-1","\'@x","\'\tx","a ""b""","a,b\nc","5"\r\n');
  const bad = person("a");
  Object.assign(bad.computers[0] ?? {}, { name: "=cmd()", machineName: "@PC" });
  const event = { id: "1", type: "action", at: AT, action: "saveToServer", host: "dev.example.com", customer: "-Acme", environment: null, scriptName: "+x", scriptType: null, durationMs: 1234, result: "done", reason: null, version: "0.1.129", editor: "vscode" } as const;
  for (const csv of [daysCsv([day({})], [bad]), eventsCsv([{ personId: "a", machineName: "@PC", confirmed: true, event }], [bad], {})]) assert.doesNotMatch(csv, /(^|,|\n|\uFEFF)"[=+\-@]/);
});

test("each value becomes text, also in an attribute", () => {
  const bad = `"><script>alert(1)</script>'\``;
  assert.doesNotMatch(html`<a title="${bad}">${bad}</a>${[html`<b>${bad}</b>`]}`.text, /<script|title=""/);
  const named = person("a", { maybeKnown: ["b"] });
  Object.assign(named.computers[0] ?? {}, { name: bad, machineName: bad, email: bad, windowsUser: bad });
  const all = data([named, person("b")], { groups: [{ id: "g", name: bad }], hosts: [{ host: bad, names: [bad] }], switches: [{ id: "s", permission: "save", fromVersion: null, toVersion: null, reason: bad }], messages: [{ id: "m", ...{ who: "everyone", targetId: null, kind: "info", title: bad, text: bad, link: `https://${bad}`, endsAt: null, createdAt: AT, seenBy: ["a"] } }] });
  const slot = { start: "2027-01-10", people: 1, typed: 6, ai: 3, large: 1, deployed: 1, deployFailed: 0 };
  const now: Dashboard = {
    hasDetails: true, known: 1, people: 1, typed: 6, ai: 3, aiDeleted: 0, large: 1, saved: 1, deployed: 1, deployedProd: 0, deployFailed: 0, slots: [slot], pace: { lines: 0, minutes: 0 },
    actions: [{ action: bad, done: 1, failed: 0, refused: 0, people: 1, counted: 1 }], customers: [{ customer: bad, people: 1, scripts: 1, typed: 6, ai: 3, large: 1, saved: 1, deployed: 1, deployedProd: 0, deployFailed: 0 }],
    path: { changed: 1, validated: 1, saved: 1, deployed: 1 }, stopped: [], firstTime: { passed: 1, all: 1 }, firstTimeSlots: [], firstTimeCustomers: [], editToDeploy: { count: 1, minutes: 30 },
  };
  const table = { sort: "", isUp: true, hidden: [] };
  const view: View = {
    page: "dashboard", data: { ...all, state: { ...all.state, sites: [{ host: "dev.example.com", customer: bad, type: null, isSet: true }] } }, titles: {}, now: Date.parse(AT), period: 30, customer: bad, figures: { now, before: now }, days: [day({})], events: [], hasMore: true,
    filter: { from: "", to: "", personId: "a", host: "dev.example.com", result: "", type: "" }, search: "", personId: null, panel: null, log: [], tables: { people: table, totals: table }, openMenu: null, isDark: false,
  };
  const safe = (text: string, name: string): void => { assert.doesNotMatch(text, /<script/, name); assert.doesNotMatch(text, / style=/, `${name}: the security policy refuses inline styles`); };
  for (const page of Object.keys(PAGES) as PageId[]) for (const personId of [null, "a"]) safe(consolePage({ ...view, page, personId }, bad).text, page);
  const everyone = { who: "everyone", id: null } as const;
  const panels: Panel[] = [{ kind: "rule", target: { who: "person", id: "a" }, host: "dev.example.com" }, { kind: "site", host: "dev.example.com" }, { kind: "site", host: null }, { kind: "group", id: "g" }, { kind: "limit", target: everyone }, { kind: "person", id: "a" }, { kind: "merge", id: "a" }, { kind: "message" }, { kind: "switch", permission: "save" }];
  for (const panel of panels) safe(consolePage({ ...view, panel }, "").text, panel.kind);
  for (const kind of ["path", "active", "written", "mine"]) safe(chartOf(view, kind, 600).text, kind);
  safe(report(view).text, "report");
});

test("the change log is written in words, and a target survives the page", () => {
  const all = data([person("a")]);
  const log = (action: string, details: object): string => logText(all, { id: 1, at: AT, email: "x", action, details: details as Record<string, unknown> });
  assert.equal(log("setRule", { who: "person", id: "a", host: null, level: null, permissions: {} }), "Changed access: Name a (PC-a), all environments: rule removed");
  assert.equal(log("setRule", { who: "group", id: "gone", host: "x.example.com", level: "noAccess" }), "Changed access: Group that was deleted, x.example.com: No access");
  assert.equal(log("somethingNew", {}), "somethingNew");
  for (const target of [EVERYONE, { who: "person", id: "a" }, { who: "group", id: "g" }] as const) assert.deepEqual(targetOfKey(targetKey(target)), target);
});

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

test("the token is renewed before it ends, once for calls at the same time, and a refused one signs out", async () => {
  let now = 0;
  let isOver = false;
  const calls: string[] = [];
  globalThis.fetch = (async (url: URL, init: RequestInit) => {
    const path = `${init.method} ${url.pathname.replace("/auth/v1/", "")}${url.search}`;
    calls.push(path);
    if (path.includes("refresh_token")) return isOver ? new Response("{}", { status: 400 }) : Response.json({ access_token: "new", refresh_token: "r2", expires_in: 3600 });
    if (path.includes("password")) return Response.json({ access_token: "old", refresh_token: "r1", expires_in: 3600 });
    return Response.json({ factors: [{ id: "f", status: "verified", factor_type: "totp" }, { id: "p", status: "verified", factor_type: "phone" }] });
  }) as typeof fetch;
  const auth = new Auth({ url: "https://x.example.com", publishableKey: "sb_publishable_x" }, () => now);
  assert.deepEqual(await auth.signIn("a@example.com", "x"), { kind: "code", factorId: "f" });
  assert.equal((await auth.headers()).authorization, "Bearer old");
  now = 3_590_000;
  assert.deepEqual((await Promise.all([auth.headers(), auth.headers()])).map(({ authorization }) => authorization), ["Bearer new", "Bearer new"]);
  assert.equal(calls.filter((path) => path.includes("refresh_token")).length, 1);
  [now, isOver] = [9_000_000, true];
  await assert.rejects(auth.headers(), /signed out/);
  await assert.rejects(auth.headers(), /signed out/);
});

test("the sign-in is kept for 7 days from the code, and two tabs share each renewal", async () => {
  let now = 0;
  let saved: SavedSession | null = null;
  const store: SessionStore = { read: () => saved && { ...saved }, write: (next) => void (saved = next), alone: (work) => work() };
  let valid = "";
  let isDown = false;
  let made = 0;
  globalThis.fetch = (async (url: URL, init: RequestInit) => {
    if (isDown) throw new TypeError("no network");
    const session = (): Response => Response.json({ access_token: `a${(made += 1)}`, refresh_token: (valid = `r${made}`), expires_in: 3600 });
    if (url.search.includes("refresh_token")) return (JSON.parse(String(init.body)) as { refresh_token: string }).refresh_token === valid ? session() : new Response("{}", { status: 400 });
    return url.pathname.endsWith("/challenge") ? Response.json({ id: "c" }) : url.pathname.endsWith("/verify") ? session() : new Response(null, { status: 204 });
  }) as typeof fetch;
  const site = { url: "https://x.example.com", publishableKey: "k" };
  const tab = (): Auth => new Auth(site, () => now, store);
  assert.equal(await tab().resume(), false);
  const first = tab();
  await first.enterCode("f", "123456");
  const second = tab();
  assert.equal(await second.resume(), true);
  now = 3 * 3_600_000;
  await first.headers();
  now += 3 * 3_600_000;
  await second.headers();
  await first.headers();
  assert.equal(await new Auth({ ...site, url: "https://other.example.com" }, () => now, store).resume(), false, "another service gets nothing");

  isDown = true;
  await assert.rejects(tab().resume(), /could not be reached/);
  assert.notEqual(saved, null, "without a network the sign-in stays");
  isDown = false;
  now = KEEP_MS;
  await assert.rejects(tab().resume(), /7 days/);
  assert.equal(saved, null);
  now += 3_600_000;
  await assert.rejects(first.headers(), /7 days|signed out/);
});

test("an authenticator that was never finished is set up again", async () => {
  const calls: string[] = [];
  globalThis.fetch = (async (url: URL, init: RequestInit) => {
    calls.push(`${init.method} ${url.pathname}`);
    if (url.pathname.endsWith("/token")) return Response.json({ access_token: "a", refresh_token: "r", expires_in: 3600 });
    if (url.pathname.endsWith("/user")) return Response.json({ factors: [{ id: "old", status: "unverified", factor_type: "totp" }] });
    return init.method === "DELETE" ? Response.json({ id: "old" }) : Response.json({ id: "new", totp: { qr_code: "<svg/>", secret: "S", uri: "u" } });
  }) as typeof fetch;
  const step = await new Auth({ url: "https://x.example.com", publishableKey: "k" }).signIn("a@example.com", "x");
  assert.deepEqual(step, { kind: "enrol", factorId: "new", qrImage: "data:image/svg+xml;utf8,%3Csvg%2F%3E", secret: "S" });
  assert.ok(calls.includes("DELETE /auth/v1/factors/old"));
});

test("only a safe address and a publishable key are taken", () => {
  assert.ok(isServiceUrl("https://x.supabase.co") && isServiceUrl("http://127.0.0.1:1") && !isServiceUrl("http://x.supabase.co") && !isServiceUrl("x"));
  assert.throws(() => new Auth({ url: "https://x.example.com", publishableKey: "sb_secret_abc" }), /secret key/);
  assert.equal(qrImageOf("data:image/png;base64,x"), "data:image/png;base64,x");
});
