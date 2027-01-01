// The letters are the acceptance criteria of specs/access-control/SPEC.md.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import * as contract from "../../src/shared/service-contract.ts";
import * as examples from "../../test/shared/service-contract-examples.ts";
import { ADMIN, TestDatabase } from "./database.ts";

let t: TestDatabase;
before(async () => { t = await TestDatabase.open(); });
after(async () => { await t.db.close(); });
beforeEach(async () => {
  await t.db.exec(`alter table access.change_log disable trigger change_log_stays;
    truncate access.people, access.groups, access.switches, access.messages, access.change_log cascade;
    alter table access.change_log enable trigger change_log_stays;
    delete from access.rules; delete from access.limits;
    update access.settings set access_for_new = 'readWrite', minimum_version = null`);
});

const keyOf = (n: number): string => n.toString(16).padStart(64, "0");
const HOUR = 3_600_000;
const startOf = (unit: number, time = Date.now()): string => new Date(Math.floor(time / unit) * unit).toISOString();

function good<T>(result: contract.ContractResult<T>): T {
  if (!result.ok) assert.fail(result.problem);
  return result.value;
}

async function register(key: number, change: Partial<contract.RegisterRequest> = {}, ip = "198.51.100.1") {
  const request = good(contract.parseRegisterRequest({ ...examples.registerRequest, computerKey: keyOf(key), machineName: `PC-${key}`, windowsUser: `user${key}`, email: "", ...change }));
  return good(contract.parseRegisterResponse(await t.call("ext_register", request, { role: "anon", ip }))).access;
}

const syncOf = (key: number, change: object = {}) =>
  ({ ...examples.syncRequest, computerKey: keyOf(key), machineName: `PC-${key}`, windowsUser: `user${key}`, email: "", seenMessages: [], events: [], ...change });
const sync = async (key: number, change: object = {}) => good(contract.parseSyncResponse(await t.call("ext_sync", syncOf(key, change))));

const action = (change: object = {}) => ({ ...examples.syncRequest.events[0], id: randomUUID(), at: new Date().toISOString(), ...change });
const lines = (change: object = {}) => ({ ...examples.syncRequest.events[1], id: randomUUID(), at: new Date().toISOString(), hour: startOf(HOUR), ...change });
const ai = (change: object = {}) => ({ ...examples.syncRequest.events[2], id: randomUUID(), at: new Date().toISOString(), ...change });
const active = (minute = startOf(60_000)) => ({ ...examples.syncRequest.events[3], id: randomUUID(), at: new Date().toISOString(), minute });

const activityOf = async (key: number, days = 2) => good(contract.parseMyActivityResponse(await t.call("ext_my_activity", {
  contract: 1, computerKey: keyOf(key), from: new Date(Date.now() - days * 24 * HOUR).toISOString(), to: new Date(Date.now() + HOUR).toISOString(),
})));
const people = () => t.admin("admin_people") as Promise<any[]>;
const personOf = async (key: number) => (await people()).find((p) => p.computers.some((c: any) => c.machineName === `PC-${key}`));

test("a new computer gets everything, without a rule", async () => {
  const access = await register(1);
  assert.deepEqual([access.reviewed, access.differentKey, access.accessForNew, access.rules, access.switches], [false, false, "readWrite", [], []]);
});

test("J: the public key reaches no table, no helper and no console function", async () => {
  await register(1);
  for (const role of ["anon", "authenticated"] as const) {
    for (const { tablename } of await t.rows("select tablename from pg_tables where schemaname = 'access'")) {
      await assert.rejects(t.as({ role }, `select * from access.${tablename}`), /permission denied/, `${role} ${tablename}`);
    }
    await assert.rejects(t.as({ role }, "select access.clean_up()"), /permission denied/);
  }
  const functions = await t.rows<{ name: string; anon: boolean; signedIn: boolean; fixed: boolean; definer: boolean }>(`
    select p.proname as name, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as "signedIn",
      coalesce(array_to_string(p.proconfig, ',') like '%search_path=%', false) as fixed, p.prosecdef as definer
    from pg_proc p where p.pronamespace in ('public'::regnamespace, 'access'::regnamespace)`);
  assert.ok(functions.length > 25);
  for (const f of functions) {
    assert.equal(f.fixed, true, `${f.name} has a fixed search_path`);
    assert.equal(f.anon, f.name.startsWith("ext_"), `${f.name} for anon`);
    assert.equal(f.signedIn, f.name.startsWith("admin_"), `${f.name} for authenticated`);
  }
  const open = await t.rows("select relname from pg_class where relnamespace = 'access'::regnamespace and relkind = 'r' and not relrowsecurity");
  assert.deepEqual(open, []);
});

test("J: an unknown key and an ID of a person are refused", async () => {
  await register(1);
  await assert.rejects(t.call("ext_sync", syncOf(99)), /unknown_computer/);
  const { id } = await personOf(1);
  await assert.rejects(t.call("ext_check_write", { contract: 1, computerKey: keyOf(1), personId: id }), /invalid_request/);
  await assert.rejects(t.call("ext_check_write", { contract: 2, computerKey: keyOf(1) }), /unsupported_contract/);
});

test("J: one person never sees the activity of another", async () => {
  await register(1); await register(2);
  await sync(1, { events: [action({ customer: "Secret" })] });
  const other = await activityOf(2);
  assert.equal(JSON.stringify(other).includes("Secret"), false);
  assert.equal(other.computers.length, 1);
});

test("J: only the hash of the key is stored", async () => {
  await register(10);
  const [{ found }] = await t.rows("select count(*)::int as found from access.installations where encode(key_hash, 'hex') = $1", [keyOf(10)]);
  assert.equal(found, 0);
});

test("the address comes from the header that a caller cannot write", async () => {
  await t.call("ext_register", { ...examples.registerRequest, computerKey: keyOf(1), machineName: "PC-1" },
    { role: "anon", ip: "198.51.100.7", headers: { "x-forwarded-for": "203.0.113.9, 198.51.100.7", "true-client-ip": "203.0.113.9" } });
  const person = await personOf(1);
  assert.equal(person.computers[0].installations[0].ip, "198.51.100.7");
  assert.equal(JSON.stringify(person).includes("203.0.113.9"), false);
});

test("a renamed computer and a changed name keep the access and are in the history", async () => {
  await register(1);
  const { id } = await personOf(1);
  await t.admin("admin_set_rule", { who: "person", id, host: null, level: "readOnly" });
  const answer = await sync(1, { machineName: "NEW-NAME", name: "Somebody Else" });
  assert.deepEqual(answer.access?.rules, [{ who: "person", host: null, level: "readOnly" }]);
  const [person] = await people();
  assert.equal(person.computers[0].machineName, "NEW-NAME");
  const names = person.computers[0].installations[0].history.filter((h: any) => h.field === "machineName").map((h: any) => h.value).sort();
  assert.deepEqual(names, ["NEW-NAME", "PC-1"]);
});

test("K: a false machine name gets the access of that computer, a warning, and none of its activity", async () => {
  await register(1);
  const { id } = await personOf(1);
  await t.admin("admin_set_rule", { who: "person", id, host: "cpq.example.com", level: "noAccess" });
  await sync(1, { events: [action({ customer: "Secret" })] });

  const access = await register(2, { machineName: "pc-1", windowsUser: "intruder", name: "Intruder" });
  assert.equal(access.differentKey, true);
  assert.equal(access.rules[0].level, "noAccess");
  const seen = await activityOf(2);
  assert.deepEqual([seen.blocked, seen.computers, seen.days, seen.events], [true, [], [], []]);

  const person = await personOf(1);
  assert.equal(person.computers[0].windowsUser, "user1", "the details of the real computer stay");
  const strange = person.computers[0].installations.find((i: any) => !i.confirmed);
  await sync(2, { machineName: "pc-1", events: [action({ customer: "Forged" })] });
  assert.equal(JSON.stringify(await activityOf(1)).includes("Forged"), false, "the real person does not get its activity either");

  await t.admin("admin_answer_different_key", { installationId: strange.id, isSame: false });
  assert.equal((await people()).length, 2);
  assert.equal((await sync(2, { machineName: "pc-1" })).access?.rules[0].level, "noAccess", "the restriction goes with it");
  assert.equal(JSON.stringify(await activityOf(2)).includes("Secret"), false);
});

test("K: a computer that only says a known name uses up no limit and hides no message", async () => {
  await register(1);
  const person = await personOf(1);
  await t.admin("admin_set_limit", { who: "everyone", id: null, day: 2, month: null });
  await t.admin("admin_send_message", { who: "everyone", id: null, kind: "important", title: "Freeze", text: "No deploys.", link: null, endsAt: null });
  await register(2, { machineName: "PC-1" });
  const take = async (key: number, alreadyDone: boolean) =>
    good(contract.parseTakeGenerationResponse(await t.call("ext_take_generation", { contract: 1, computerKey: keyOf(key), generationId: randomUUID(), alreadyDone })));
  for (let i = 0; i < 3; i += 1) await take(2, true);
  const strangeAccess = (await sync(2, { machineName: "PC-1" })).access;
  const [message] = strangeAccess?.messages ?? [];
  const after = (await sync(2, { machineName: "PC-1", seenMessages: [message.id] })).access;
  assert.deepEqual([after?.limits.usedDay, after?.messages[0].seen], [3, true], "for itself both count");
  assert.equal((await take(2, false)).taken, false);
  const real = (await sync(1)).access;
  assert.deepEqual([real?.limits.usedDay, real?.messages[0].seen], [0, false]);
  assert.equal((await take(1, false)).taken, true);

  const strange = (await personOf(1)).computers[0].installations.find((i: any) => !i.confirmed);
  await t.admin("admin_answer_different_key", { installationId: strange.id, isSame: true });
  assert.equal((await sync(1)).access?.limits.usedDay, 4, "confirmed: it is one person again");
  assert.equal(person.id, (await personOf(1)).id);
});

test("N: work without the service cannot fill the database", async () => {
  await register(1);
  await t.db.query("insert into access.generation_uses (installation_id, id) select i.id, gen_random_uuid() from access.installations i, generate_series(1, 1000)");
  await assert.rejects(t.call("ext_take_generation", { contract: 1, computerKey: keyOf(1), generationId: randomUUID(), alreadyDone: true }), /too_many_requests/);
});

test("K: a confirmed reinstall sees the earlier activity again", async () => {
  await register(1);
  await sync(1, { events: [action({ customer: "Mine" })] });
  await register(2, { machineName: "PC-1", windowsUser: "user1" });
  const strange = (await personOf(1)).computers[0].installations.find((i: any) => !i.confirmed);
  await t.admin("admin_answer_different_key", { installationId: strange.id, isSame: true });
  assert.equal(JSON.stringify(await activityOf(2)).includes("Mine"), true);
});

test("H: an event that arrives twice counts once", async () => {
  await register(1);
  const events = [action(), lines({ typedAdded: 3, largeInsertAdded: 0 }), ai({ generations: 1, lines: 12 }), active()];
  await sync(1, { events }); await sync(1, { events });
  const { days, events: stored } = await activityOf(1);
  assert.equal(days.length, 1);
  assert.deepEqual([days[0].actions, days[0].typedLines, days[0].generations, days[0].activeMinutes, days[0].edited], [1, 3, 1, 1, 1]);
  assert.deepEqual(stored.map((e) => e.type).sort(), ["action", "ai", "lines"]);
});

test("lines of one script and hour are added up, and a minute in two windows counts once", async () => {
  await register(1);
  await sync(1, { events: [lines({ typedAdded: 2, largeInsertAdded: 0 }), active()] });
  await sync(1, { events: [lines({ typedAdded: 5, largeInsertAdded: 0, created: true }), active()] });
  const { days, events } = await activityOf(1);
  assert.deepEqual([days[0].typedLines, days[0].created, days[0].edited, days[0].activeMinutes], [7, 1, 1, 1]);
  assert.equal(events.length, 1);
});

test("I: a bad event is refused alone and leaves nothing behind", async () => {
  await register(1);
  const bad = [
    action({ reason: "ORA-00942: table ACME_PRICES does not exist" }), action({ action: "fix this: x = 1;" }), action({ scriptName: "C:\\work\\a" }),
    action({ code: "x = 1;" }), lines({ typedAdded: -1 }), lines({ typedAdded: null }), ai({ tool: "please write a loop" }), action({ host: "https://cpq.example.com" }),
  ];
  const old = action({ at: new Date(Date.now() - 20 * 24 * HOUR).toISOString() });
  const answer = await sync(1, { events: [action(), ...bad, old, action()] });
  assert.deepEqual(answer.refusedEvents, [...bad.map(({ id }) => ({ id, problem: "invalid" })), { id: old.id, problem: "tooOld" }]);
  const { events } = await activityOf(1);
  assert.equal(events.length, 2);
  const everything = JSON.stringify(await t.rows("select * from access.events"));
  for (const text of ["ORA-00942", "fix this", "x = 1"]) assert.equal(everything.includes(text), false, text);
});

test("the access comes only when it changed", async () => {
  const { revision } = await register(1);
  const same = await sync(1, { knownRevision: revision });
  assert.deepEqual([same.changed, same.access], [false, null]);
  await t.admin("admin_set_settings", { accessForNew: "readOnly", minimumVersion: "0.1.129" });
  const other = await sync(1, { knownRevision: revision });
  assert.deepEqual([other.changed, other.access?.accessForNew, other.access?.minimumVersion], [true, "readOnly", "0.1.129"]);
});

test("rules of everyone, the group and the person arrive, and no others", async () => {
  await register(1); await register(2);
  const group = await t.admin("admin_save_group", { id: null, name: "Deployers" });
  const [one, two] = [await personOf(1), await personOf(2)];
  await t.admin("admin_set_person", { id: one.id, groupId: group, reviewed: true });
  await t.admin("admin_set_rule", { who: "everyone", id: null, host: "CPQ.example.com", level: "readOnly" });
  await t.admin("admin_set_rule", { who: "group", id: group, host: null, permissions: { deploy: false } });
  await t.admin("admin_set_rule", { who: "person", id: two.id, host: null, level: "noAccess" });
  const access = good(contract.parseCheckWriteResponse(await t.call("ext_check_write", { contract: 1, computerKey: keyOf(1) }))).access;
  assert.deepEqual(access.rules, [{ who: "everyone", host: "cpq.example.com", level: "readOnly" }, { who: "group", host: null, permissions: { deploy: false } }]);
  await t.admin("admin_set_rule", { who: "everyone", id: null, host: "cpq.example.com", level: null });
  assert.equal((await sync(1)).access?.rules.length, 1);
});

test("N: the last generation goes to one, and a failed answer gives it back", async () => {
  await register(1); await register(2);
  const [one, two] = [await personOf(1), await personOf(2)];
  await t.admin("admin_merge_people", { from: two.id, into: one.id });
  await t.admin("admin_set_limit", { who: "person", id: one.id, day: 1, month: null });
  const take = async (key: number, generationId: string, alreadyDone = false) =>
    good(contract.parseTakeGenerationResponse(await t.call("ext_take_generation", { contract: 1, computerKey: keyOf(key), generationId, alreadyDone })));
  const [first, second] = [randomUUID(), randomUUID()];
  const answers = await Promise.all([take(1, first), take(2, second)]);
  assert.deepEqual(answers.map((a) => a.taken).sort(), [false, true]);
  const [winnerKey, winnerId, loserKey, loserId] = answers[0].taken ? [1, first, 2, second] : [2, second, 1, first];
  assert.equal((await take(winnerKey, winnerId)).limits.usedDay, 1, "asking again with the same ID counts once");
  good(contract.parseReturnGenerationResponse(await t.call("ext_return_generation", { contract: 1, computerKey: keyOf(winnerKey), generationId: winnerId })));
  assert.equal((await take(loserKey, loserId)).taken, true);
  assert.equal((await take(1, randomUUID(), true)).limits.usedDay, 2, "work that was done without the service counts");
});

test("N: a limit of the person wins over the group and everyone", async () => {
  await register(1);
  const { id } = await personOf(1);
  await t.admin("admin_set_limit", { who: "everyone", id: null, day: 5, month: 50 });
  assert.equal((await sync(1)).access?.limits.day, 5);
  await t.admin("admin_set_limit", { who: "person", id, day: null, month: 9 });
  assert.deepEqual((await sync(1)).access?.limits, { day: null, month: 9, usedDay: 0, usedMonth: 0 });
});

test("P: merge and split keep all activity and use the rules of the person that stays", async () => {
  await register(1); await register(2);
  await sync(1, { events: [action({ customer: "One" })] }); await sync(2, { events: [action({ customer: "Two" })] });
  const [one, two] = [await personOf(1), await personOf(2)];
  await t.admin("admin_set_rule", { who: "person", id: one.id, host: null, level: "readOnly" });
  await t.admin("admin_set_rule", { who: "person", id: two.id, host: null, level: "noAccess" });
  await t.admin("admin_merge_people", { from: two.id, into: one.id });
  const merged = await activityOf(2);
  assert.deepEqual([merged.events.length, merged.computers.length], [2, 2]);
  assert.deepEqual((await sync(2)).access?.rules, [{ who: "person", host: null, level: "readOnly" }]);

  await t.admin("admin_split_computer", { computerId: two.computers[0].id });
  const split = await activityOf(2);
  assert.deepEqual(split.events.map((e) => (e as contract.ActionEvent).customer), ["Two"]);
  assert.equal((await activityOf(1)).events.length, 1);
  assert.equal((await sync(2)).access?.rules[0].level, "readOnly", "a split never gives more access");
  await assert.rejects(t.admin("admin_split_computer", { computerId: two.computers[0].id }), /only_computer/);
});

test("L: console functions need a super admin with the authenticator", async () => {
  const functions = await t.rows<{ name: string; args: number }>("select proname as name, pronargs::int as args from pg_proc where pronamespace = 'public'::regnamespace and proname like 'admin\\_%'");
  assert.ok(functions.length >= 13);
  for (const { name, args } of functions) {
    const sql = `select public.${name}(${args === 0 ? "" : "'{}'::jsonb"})`;
    await assert.rejects(t.as({ role: "authenticated", userId: ADMIN, aal: "aal1" }, sql), /authenticator_needed/, name);
    await assert.rejects(t.as({ role: "authenticated", userId: randomUUID(), aal: "aal2" }, sql), /not_super_admin/, name);
    await assert.rejects(t.as({ role: "authenticated" }, sql), /not_super_admin/, name);
    await assert.rejects(t.as({ role: "anon" }, sql), /permission denied/, name);
  }
});

test("every change is in the change log, which cannot be changed", async () => {
  await t.admin("admin_set_settings", { accessForNew: "readOnly", minimumVersion: null });
  const [entry] = await t.admin("admin_change_log", { before: null });
  assert.deepEqual([entry.email, entry.action, entry.details.accessForNew], ["admin@example.com", "setSettings", "readOnly"]);
  await assert.rejects(t.rows("delete from access.change_log"), /cannot be changed/);
  await assert.rejects(t.rows("update access.change_log set action = 'x'"), /cannot be changed/);
});

test("a refused change leaves no trace", async () => {
  await assert.rejects(t.admin("admin_set_rule", { who: "everyone", id: null, host: null, level: "admin" }));
  await assert.rejects(t.admin("admin_set_rule", { who: "everyone", id: null, host: null, permissions: { fly: true } }), /invalid_request/);
  await assert.rejects(t.admin("admin_send_message", { who: "everyone", id: null, kind: "info", title: "a", text: "b", link: "javascript:alert(1)", endsAt: null }));
  assert.deepEqual(await t.admin("admin_change_log", { before: null }), []);
});

test("a message arrives, and seeing it on one computer counts for the person", async () => {
  await register(1); await register(2);
  await t.admin("admin_merge_people", { from: (await personOf(2)).id, into: (await personOf(1)).id });
  const id = await t.admin("admin_send_message", { who: "everyone", id: null, kind: "important", title: "Hello", text: "<b>plain</b>", link: null, endsAt: null });
  await t.admin("admin_send_message", { who: "everyone", id: null, kind: "info", title: "Over", text: "x", link: null, endsAt: "2026-01-01T00:00:00.000Z" });
  assert.deepEqual((await sync(1)).access?.messages.map((m) => [m.id, m.text, m.seen]), [[id, "<b>plain</b>", false]]);
  await sync(1, { seenMessages: [id] });
  assert.equal((await sync(2)).access?.messages[0].seen, true);
});

test("a switch and the minimum version arrive", async () => {
  await register(1);
  await t.admin("admin_save_switch", { id: null, permission: "deploy", fromVersion: "0.1.130", toVersion: "0.1.131", reason: "Bug in Deploy" });
  assert.deepEqual((await sync(1)).access?.switches, [{ permission: "deploy", fromVersion: "0.1.130", toVersion: "0.1.131", reason: "Bug in Deploy" }]);
});

test("the console sees who may be known already", async () => {
  await register(1, { windowsUser: "jsmith" }); await register(2, { windowsUser: "JSmith" }); await register(3);
  const [one, two, three] = [await personOf(1), await personOf(2), await personOf(3)];
  assert.deepEqual([two.maybeKnown, three.maybeKnown], [[one.id], []]);
});

test("after 90 days details become totals, once, and the address goes", async () => {
  await register(1);
  await sync(1, { events: [action(), lines({ typedAdded: 4, largeInsertAdded: 0 }), active(), ai({ generations: 2 })] });
  await t.db.exec(`update access.events set at = at - interval '100 days'; update access.line_hours set hour = hour - interval '100 days';
    update access.active_hours set hour = hour - interval '100 days'; update access.computer_history set last_seen_at = now() - interval '100 days'`);
  const earlier = (await activityOf(1, 120)).days;
  await t.db.exec("select access.clean_up(); select access.clean_up()");
  const { days, events } = await activityOf(1, 120);
  assert.deepEqual(days, earlier);
  assert.deepEqual([days.length, days[0].actions, days[0].typedLines, days[0].activeMinutes, days[0].generations, events.length], [1, 1, 4, 1, 2, 0]);
  const fields = (await t.rows("select distinct field from access.computer_history")).map((row) => row.field);
  assert.equal(fields.includes("ip"), false);
  assert.equal(fields.includes("machineName"), true);
});

test("registering and events have a limit, with room for an office", async () => {
  await register(1);
  await t.db.exec(`insert into access.installations (computer_id, key_hash, confirmed, editor, extension_version, os_version, ip)
    select (select id from access.computers limit 1), sha256(n::text::bytea), false, 'vscode', '1', '1', '203.0.113.50' from generate_series(1, 200) n`);
  await assert.rejects(register(2, {}, "203.0.113.50"), /too_many_requests/);
  await register(3, {}, "203.0.113.51");
  await sync(1, { events: [action()] });
  await t.db.exec("update access.event_counts set received = 20000");
  const late = action();
  assert.deepEqual((await sync(1, { events: [late] })).refusedEvents, [{ id: late.id, problem: "tooMany" }]);
});

test("the lists of codes are the same as in the contract", async () => {
  for (const [list, codes] of [["permissions", contract.PERMISSIONS], ["editors", contract.EDITORS], ["reasons", contract.REASON_CODES]] as const) {
    const [{ values }] = await t.rows("select access.allowed($1) as values", [list]);
    assert.deepEqual(values, [...codes], list);
  }
});

test("nothing is saved that the extension would refuse, because it would then get no changes at all", async () => {
  await register(1);
  const message = { who: "everyone", id: null, kind: "info", title: "a".repeat(100), text: "b".repeat(2000), link: null, endsAt: null };
  await t.admin("admin_send_message", message);
  await sync(1);
  for (const change of [{ title: "a".repeat(101) }, { title: "😀".repeat(51) }, { text: "b".repeat(2001) }, { text: "😀".repeat(1001) }, { link: "http://x.example" }]) {
    await assert.rejects(t.admin("admin_send_message", { ...message, ...change }), /messages/, JSON.stringify(change).slice(0, 30));
  }
  for (const host of ["https://cpq.example.com", "cpq.example.com/x", "cpq", "a b.example.com", "-a.example.com"]) {
    await assert.rejects(t.admin("admin_set_rule", { who: "everyone", id: null, host, level: "readOnly" }), /rules_host/, host);
  }
  await assert.rejects(t.admin("admin_save_switch", { id: null, permission: "save", fromVersion: null, toVersion: null, reason: "😀".repeat(101) }), /switches_fit/);
  const many = (who: string, id: string, count: number) => t.rows(`insert into access.rules (who, ${who}_id, host, level) select '${who}', '${id}', 'h' || n || '.example.com', 'readOnly' from generate_series(1, ${count}) n`);
  const { id } = await personOf(1);
  const group = await t.admin("admin_save_group", { id: null, name: "G" });
  await t.admin("admin_set_person", { id, groupId: group, reviewed: true });
  await many("person", id, 100);
  await many("group", group as unknown as string, 100);
  await t.rows("insert into access.rules (who, host, level) select 'everyone', 'h' || n || '.example.com', 'readOnly' from generate_series(1, 100) n");
  assert.equal((await sync(1)).access?.rules.length, 300);
  await assert.rejects(t.admin("admin_set_rule", { who: "everyone", id: null, host: "one.example.com", level: "readOnly" }), /too_many/);
});

test("the console reads the state, the days and the entries of everyone", async () => {
  await register(1); await register(2);
  const one = await personOf(1);
  await t.admin("admin_set_rule", { who: "person", id: one.id, host: "cpq.example.com", level: "readOnly", permissions: { deploy: false } });
  await t.admin("admin_set_limit", { who: "everyone", id: null, day: 5, month: null });
  const sent = await t.admin("admin_send_message", { who: "person", id: one.id, kind: "important", title: "T", text: "x", link: null, endsAt: null });
  await sync(1, { seenMessages: [sent], events: [action({ host: "cpq.example.com", customer: "Acme", environment: "DEV", result: "refused", reason: "readOnly" }), lines(), ai(), active()] });
  await sync(2, { events: [action({ host: "other.example.com", customer: "Acme", environment: "TEST", result: "done", reason: null })] });
  await t.call("ext_take_generation", { contract: 1, computerKey: keyOf(1), generationId: randomUUID(), alreadyDone: false });

  const state = (await t.admin("admin_state")) as any;
  assert.deepEqual(state.settings, { accessForNew: "readWrite", minimumVersion: null, assumptions: { validate: 1, send: 2, search: 10, review: 10, document: 45, line: null, share: 50 } });
  assert.deepEqual(state.rules, [{ who: "person", id: one.id, host: "cpq.example.com", level: "readOnly", permissions: { deploy: false } }]);
  assert.deepEqual(state.limits, [{ who: "everyone", id: null, day: 5, month: null }]);
  assert.deepEqual(state.used, [{ personId: one.id, day: 1, month: 1 }]);
  assert.deepEqual(state.messages[0].seenBy, [one.id]);
  assert.deepEqual(state.hosts.find((h: any) => h.host === "other.example.com").names, ["Acme / TEST"]);

  const day = new Date(Date.now() + 5.5 * HOUR).toISOString().slice(0, 10);
  const days = (await t.admin("admin_days", { from: day, to: day })) as any[];
  assert.equal(days.length, 2);
  assert.deepEqual([days.find((d) => d.personId === one.id).refused, days.find((d) => d.personId === one.id).activeMinutes], [1, 1]);

  const range = { from: new Date(Date.now() - 24 * HOUR).toISOString(), to: new Date(Date.now() + HOUR).toISOString() };
  const events = (change: object = {}) => t.admin("admin_events", { ...range, ...change }) as Promise<any[]>;
  const all = await events();
  assert.equal(all.length, 4);
  assert.ok(all.every((row) => row.confirmed === true && /^PC-[12]$/.test(row.machineName)));
  assert.equal((await events({ personId: one.id })).length, 3);
  assert.equal((await events({ host: "OTHER.example.com" })).length, 1);
  assert.deepEqual((await events({ result: "refused" })).map((row) => row.event.reason), ["readOnly"]);
  assert.deepEqual((await events({ type: "lines" })).map((row) => row.event.type), ["lines"]);
  const [first] = all;
  assert.deepEqual((await events({ before: { at: first.event.at, id: first.event.id } })).map((row) => row.event.id), all.slice(1).map((row) => row.event.id));
});
