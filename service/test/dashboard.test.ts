// The figures of the dashboard, with data whose answers are known. Rules: specs/console-dashboard/SPEC.md.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { ADMIN, TestDatabase } from "./database.ts";

let t: TestDatabase;
before(async () => { t = await TestDatabase.open(); });
after(async () => { await t.db.close(); });

const ONE = "11111111-1111-4111-8111-111111111111";
const TWO = "22222222-2222-4222-8222-222222222222";
beforeEach(async () => {
  await t.db.exec(`alter table access.change_log disable trigger change_log_stays; truncate access.change_log; alter table access.change_log enable trigger change_log_stays;
    truncate access.people, access.sites, access.site_totals cascade;
    insert into access.people (id) values ('${ONE}'), ('${TWO}');
    insert into access.computers (id, person_id, machine_name, windows_user) select id, id, 'PC-' || left(id::text, 1), 'user' from access.people;
    insert into access.installations (id, computer_id, key_hash, confirmed, editor, extension_version, os_version, first_seen_at)
      select id, id, sha256(id::text::bytea), true, 'vscode', '0.1.129', '11', now() - interval '200 days' from access.people`);
});

/** A moment in India: days ago, and the time of that day. */
const at = (daysAgo: number, time: string): string => `(access.local_day(now()) - ${daysAgo} + time '${time}') at time zone 'Asia/Kolkata'`;
const textOf = (value: string | null): string => (value === null ? "null" : `'${value}'`);

interface Done { who?: string; action: string; when: string; result?: string; reason?: string | null; host?: string | null; customer?: string; script?: string | null; type?: string | null }
const act = ({ who = ONE, action, when, result = "done", reason = null, host = "dev.example.com", customer = "Acme", script = "lib", type = "Util Library" }: Done) =>
  t.db.exec(`insert into access.events (installation_id, id, type, at, action, host, customer, environment, script_name, script_type, result, reason, version, editor)
    values ('${who}', gen_random_uuid(), 'action', ${when}, '${action}', ${textOf(host)}, '${customer}', 'DEV', ${textOf(script)}, ${textOf(script === null ? null : type)}, '${result}', ${textOf(reason)}, '1', 'vscode')`);

interface Changed { who?: string; when: string; typed?: number; ai?: number; aiDeleted?: number; large?: number; host?: string; customer?: string; script?: string; type?: string }
const change = ({ who = ONE, when, typed = 0, ai = 0, aiDeleted = 0, large = 0, host = "dev.example.com", customer = "Acme", script = "lib", type = "Util Library" }: Changed) =>
  t.db.exec(`insert into access.line_hours (installation_id, hour, host, script_name, script_type, customer, environment, typed_added, ai_added, ai_deleted, large_added, edited, version, editor)
    values ('${who}', date_trunc('hour', ${when}, 'UTC'), '${host}', '${script}', '${type}', '${customer}', 'DEV', ${typed}, ${ai}, ${aiDeleted}, ${large}, true, '1', 'vscode')`);

const dayOf = (daysAgo: number): string => new Date(Date.now() + 5.5 * 3_600_000 - daysAgo * 86_400_000).toISOString().slice(0, 10);
const figures = (change: object = {}): Promise<any> => t.admin("admin_dashboard", { from: dayOf(6), to: dayOf(0), customer: null, step: "day", ...change });

test("a day goes from midnight to midnight in India", async () => {
  await act({ action: "saveToServer", when: at(2, "23:59") });
  await act({ action: "saveToServer", when: at(1, "00:01") });
  const { slots } = await figures();
  assert.deepEqual(slots.map((s: any) => [s.start, s.people]), [[dayOf(2), 1], [dayOf(1), 1]]);
  const days = await t.admin("admin_days", { from: dayOf(6), to: dayOf(0) });
  assert.deepEqual(days.map((d: any) => [d.day, d.actions]), [[dayOf(1), 1], [dayOf(2), 1]]);
});

test("the AI limit starts again at midnight in India", async () => {
  await t.db.exec(`insert into access.generation_uses (installation_id, id, at) values ('${ONE}', gen_random_uuid(), ${at(0, "00:00")}), ('${ONE}', gen_random_uuid(), ${at(0, "00:00")} - interval '1 minute')`);
  const [{ limits }] = await t.rows(`select access.limits_for('${ONE}') as limits`);
  assert.equal(limits.usedDay, 1);
  const { used } = await t.admin("admin_state");
  assert.equal(used[0].day, 1);
});

test("the people who were active, of everyone seen in 90 days", async () => {
  await act({ action: "validateOnServer", when: at(1, "10:00") });
  await act({ action: "validateOnServer", when: at(1, "11:00") });
  const answer = await figures();
  assert.deepEqual([answer.people, answer.known], [1, 2]);
  await t.db.exec(`update access.installations set last_seen_at = now() - interval '100 days' where id = '${TWO}'`);
  assert.equal((await figures()).known, 1);
});

test("the path counts a library once and says where it stopped", async () => {
  for (const script of ["a", "b", "c", "d"]) await change({ when: at(3, "10:30"), typed: 1, script });
  await change({ when: at(2, "10:30"), typed: 1, script: "a" });
  await change({ when: at(3, "10:30"), typed: 1, script: "rule", type: "Unknown" });
  for (const script of ["a", "b"]) await act({ action: "validateOnServer", when: at(3, "11:45"), script });
  await act({ action: "validateOnServer", when: at(3, "11:45"), script: "c", result: "failed", reason: "validationFailed" });
  await act({ action: "saveToServer", when: at(3, "12:00"), script: "a" });
  await act({ action: "deployToServer", when: at(3, "12:10"), script: "a" });
  await act({ action: "deployToServer", when: at(3, "12:10"), script: "b", result: "failed", reason: "cpqRefused" });
  const answer = await figures();
  assert.deepEqual(answer.path, { changed: 4, validated: 2, saved: 1, deployed: 1 });
  assert.deepEqual(answer.stopped, [{ step: 0, reason: "validationFailed", count: 1 }, { step: 0, reason: null, count: 1 }, { step: 1, reason: "cpqRefused", count: 1 }]);
  assert.deepEqual([answer.deployed, answer.deployFailed, answer.saved], [1, 1, 1]);
});

test("a first-time pass is the first validation after a change, and a lost connection is none", async () => {
  await change({ when: at(3, "10:30"), typed: 1, script: "a" });
  await act({ action: "validateOnServer", when: at(3, "11:40"), script: "a", result: "failed", reason: "timeout" });
  await act({ action: "validateOnServer", when: at(3, "11:45"), script: "a" });
  await act({ action: "validateOnServer", when: at(3, "11:50"), script: "a", result: "failed", reason: "validationFailed" });
  await change({ when: at(3, "10:30"), typed: 1, script: "b" });
  await act({ action: "autoValidate", when: at(3, "11:45"), script: "b", result: "failed", reason: "validationFailed" });
  await act({ action: "validateOnServer", when: at(3, "11:50"), script: "b" });
  const { firstTime, firstTimeSlots, firstTimeCustomers } = await figures();
  assert.deepEqual([firstTime, firstTimeSlots, firstTimeCustomers], [{ passed: 1, all: 2 }, [{ start: dayOf(3), passed: 1, all: 2 }], [{ customer: "Acme", passed: 1, all: 2 }]]);
});

test("edit to deploy is the middle time from the first change after the last deploy", async () => {
  await change({ when: at(4, "10:30"), typed: 1 });
  await change({ when: at(4, "12:30"), typed: 1 });
  await act({ action: "deployToServer", when: at(4, "14:30") });
  await change({ when: at(3, "10:30"), typed: 1 });
  await act({ action: "deployToServer", when: at(3, "12:30") });
  await act({ action: "deployToServer", when: at(3, "12:40") });
  assert.deepEqual((await figures()).editToDeploy, { count: 2, minutes: 180 });
});

test("the same action on the same script within 10 minutes counts once for hours saved", async () => {
  for (const time of ["10:00", "10:05", "10:30"]) await act({ action: "validateOnServer", when: at(1, time) });
  await act({ action: "validateOnServer", when: at(1, "10:05"), script: "other" });
  await act({ action: "validateOnServer", when: at(1, "10:31"), result: "failed", reason: "validationFailed" });
  await act({ action: "bmlSearch.search", when: at(1, "10:00"), script: null });
  await act({ action: "bmlSearch.search", when: at(1, "10:02"), script: null });
  await act({ action: "bmlSearch.search", when: at(1, "10:02"), script: null, who: TWO });
  const { actions } = await figures();
  const of = (name: string) => actions.find((a: any) => a.action === name);
  assert.deepEqual(of("validateOnServer"), { action: "validateOnServer", done: 4, failed: 1, refused: 0, people: 1, counted: 3 });
  assert.equal(of("bmlSearch.search").counted, 2);
});

test("the pace comes from hours without AI and large inserts", async () => {
  await change({ when: at(1, "10:30"), typed: 20 });
  await change({ when: at(1, "12:30"), typed: 50, ai: 5, aiDeleted: 2 });
  for (const time of ["10:30", "12:30"]) await t.db.exec(`insert into access.active_hours values ('${ONE}', date_trunc('hour', ${at(1, time)}, 'UTC'), (repeat('1', 30) || repeat('0', 30))::bit(60))`);
  const { pace, typed, ai, aiDeleted } = await figures();
  assert.deepEqual([pace, typed, ai, aiDeleted], [{ lines: 20, minutes: 30 }, 70, 5, 2]);
});

test("customers join their sites, in any spelling, and the name of the super admin wins", async () => {
  await change({ when: at(1, "10:30"), typed: 5 });
  await change({ when: at(1, "10:30"), typed: 7, host: "test.example.com", customer: "ACME", who: TWO });
  await change({ when: at(1, "10:30"), typed: 1, host: "other.example.com", customer: "Beta" });
  assert.deepEqual((await figures()).customers.map((c: any) => [c.customer.toLowerCase(), c.people, c.scripts, c.typed]), [["acme", 2, 2, 12], ["beta", 1, 1, 1]]);
  await t.admin("admin_save_site", { host: "Other.example.com", customer: "Acme", type: "PROD" });
  assert.deepEqual((await figures()).customers.map((c: any) => [c.scripts, c.typed]), [[3, 13]]);
  assert.equal((await figures({ customer: "acme" })).typed, 13);
  assert.equal((await figures({ customer: "nobody" })).typed, 0);
  const site = (await t.admin("admin_state")).sites.find((s: any) => s.host === "other.example.com");
  assert.deepEqual(site, { host: "other.example.com", customer: "Acme", type: "PROD", isSet: true });
});

test("after 90 days the totals of a site stay, and nothing counts twice", async () => {
  await change({ when: at(100, "10:30"), typed: 5, ai: 3, aiDeleted: 1 });
  await change({ when: at(100, "12:30"), typed: 2 });
  await act({ action: "deployToServer", when: at(100, "13:00") });
  await act({ action: "deployToServer", when: at(100, "13:30"), result: "failed", reason: "timeout" });
  const range = { from: dayOf(120), to: dayOf(95), step: "week" };
  const before = [await figures(range), await figures({ ...range, customer: "Acme" })];
  assert.deepEqual([before[0].typed, before[0].aiDeleted, before[0].deployed, before[0].deployFailed, before[0].people, before[0].hasDetails, before[0].path], [7, 1, 1, 1, 1, false, null]);
  await t.db.exec("select access.clean_up(); select access.clean_up()");
  assert.equal((await t.rows("select count(*)::int as n from access.line_hours"))[0].n, 0);
  const after = [await figures(range), await figures({ ...range, customer: "Acme" })];
  assert.deepEqual(after[0], { ...before[0], known: after[0].known });
  assert.equal(after[1].typed, 7, "the customer name is kept");
  assert.equal(after[1].people, null);
});

test("weeks start on Monday", async () => {
  await act({ action: "saveToServer", when: at(3, "10:00") });
  const { slots } = await figures({ step: "week" });
  assert.equal(new Date(`${slots[0].start}T00:00:00Z`).getUTCDay(), 1);
});

test("the Inbox shows a script whose last deploy to production failed", async () => {
  await t.admin("admin_save_site", { host: "prod.example.com", customer: "Acme", type: "PROD" });
  const deploy = (script: string, time: string, result: string, host = "prod.example.com") => act({ action: "deployToServer", when: at(1, time), result, reason: result === "done" ? null : "timeout", script, host });
  await deploy("fixed", "10:00", "failed"); await deploy("fixed", "11:00", "done");
  await deploy("broken", "10:00", "failed"); await deploy("onDev", "10:00", "failed", "dev.example.com");
  assert.deepEqual([(await figures()).deployed, (await figures()).deployedProd, (await figures()).slots[0].deployFailed], [1, 1, 3]);
  for (let n = 0; n < 5; n += 1) await act({ action: "saveToServer", when: at(1, "12:00"), result: "refused", reason: "readOnly" });
  assert.deepEqual((await t.admin("admin_inbox")).refused, [{ personId: ONE, day: dayOf(1), count: 5 }]);
  assert.deepEqual((await t.admin("admin_inbox")).failedDeploys.map((d: any) => [d.scriptName, d.customer, d.reason]), [["broken", "Acme", "timeout"]]);
});

test("sites and assumptions are checked, logged and only for a super admin", async () => {
  const good = { validate: 2, send: 3, search: 5, review: 5, document: 30, line: 0.5, share: 40 };
  await t.admin("admin_set_assumptions", good);
  assert.deepEqual((await t.admin("admin_state")).settings.assumptions, good);
  for (const bad of [{ share: 101 }, { validate: -1 }, { line: "x" }, { send: null }, { extra: 1 }]) await assert.rejects(t.admin("admin_set_assumptions", { ...good, ...bad }));
  await assert.rejects(t.admin("admin_save_site", { host: "https://x/", customer: "A", type: "DEV" }));
  await assert.rejects(t.admin("admin_save_site", { host: "a.example.com", customer: "A", type: "STAGE" }));
  assert.deepEqual((await t.rows("select action from access.change_log")).map((row) => row.action), ["setAssumptions"]);
  await t.admin("admin_set_assumptions", { validate: 1, send: 2, search: 10, review: 10, document: 45, line: null, share: 50 });
  for (const [name, payload] of [["admin_save_site", {}], ["admin_set_assumptions", {}], ["admin_dashboard", {}]] as const) {
    await assert.rejects(t.call(name, payload, { role: "anon" }), /permission denied/);
    await assert.rejects(t.call(name, payload, { role: "authenticated", userId: ADMIN, aal: "aal1" }), /authenticator_needed/);
  }
});

test("bad periods are refused", async () => {
  for (const bad of [{ from: dayOf(0), to: dayOf(3) }, { step: "month" }, { from: dayOf(900) }, { more: 1 }]) await assert.rejects(figures(bad), /invalid_request|unknown/i);
});

test("a site name that does not fit never stops the clean-up", async () => {
  await act({ action: "validateOnServer", when: at(100, "10:00"), host: "a_b.example.com" });
  await t.db.exec("select access.clean_up()");
  assert.equal(((await t.db.query("select count(*)::integer as count from access.events")).rows[0] as { count: number }).count, 0);
});

test("a search on two sites counts once, and a reason that was solved later is not shown", async () => {
  await act({ action: "bmlSearch.search", when: at(1, "10:00"), script: null });
  await act({ action: "bmlSearch.search", when: at(1, "10:02"), script: null, host: "test.example.com" });
  await change({ when: at(3, "10:30"), typed: 1, script: "a" });
  await act({ action: "validateOnServer", when: at(3, "11:40"), script: "a", result: "failed", reason: "validationFailed" });
  await act({ action: "validateOnServer", when: at(3, "11:45"), script: "a" });
  const answer = await figures();
  assert.equal(answer.actions.find((a: any) => a.action === "bmlSearch.search").counted, 1);
  assert.deepEqual(answer.stopped, [{ step: 1, reason: null, count: 1 }]);
});
