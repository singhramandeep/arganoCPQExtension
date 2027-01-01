// What My Access says must be what access.ts decides.

import assert from "node:assert/strict";
import { test } from "node:test";
import { refusalOf, type AccessState } from "../../src/shared/access.ts";
import { currentMessages, notificationText, openMessages } from "../../src/shared/access-messages.ts";
import { actionName, eventWords } from "../../src/shared/activity-words.ts";
import { contactText, limitRows, permissionRows, placeRows } from "../../src/shared/my-access.ts";
import { PERMISSIONS, type AccessMessage, type AccessRule, type AccessSnapshot } from "../../src/shared/service-contract.ts";
import { accessSnapshot } from "./service-contract-examples.ts";

const NOW = Date.parse("2027-01-10T12:00:00.000Z");
const DEV = { url: "https://dev.example.com", label: "Acme / DEV", isProduction: false };
const PROD = { url: "https://prod.example.com", label: "Acme / PROD", isProduction: true };
const FREE: AccessSnapshot = { ...accessSnapshot, reviewed: true, differentKey: false, accessForNew: "readWrite", rules: [], switches: [], minimumVersion: null, messages: [], limits: { day: null, month: null, usedDay: 0, usedMonth: 0 } };
const stateWith = (access: Partial<AccessSnapshot> | null, over: Partial<AccessState> = {}): AccessState => ({
  access: access === null ? null : { ...FREE, ...access }, firstStartAt: "2027-01-01T00:00:00.000Z", lastContactAt: new Date(NOW).toISOString(), version: "0.1.129", now: NOW, ...over,
});
const rule = (over: Partial<AccessRule>): AccessRule => ({ who: "person", host: null, ...over }) as AccessRule;

test("without rules everything is allowed", () => {
  const state = stateWith({});
  assert.ok(permissionRows(state).every(({ refusal }) => refusal === null));
  assert.equal(permissionRows(state).length, PERMISSIONS.length);
  assert.deepEqual(placeRows(state, [DEV, PROD]), [{ label: "Acme / DEV", level: "Read and write", reasons: [] }, { label: "Acme / PROD", level: "Read and write", reasons: [] }]);
});

test("each reason is the text of access.ts", () => {
  const states = [
    stateWith({ minimumVersion: "0.2.0" }),
    stateWith({ switches: [{ permission: "aiExtension", reason: "Cost", fromVersion: null, toVersion: null }] }),
    stateWith({ rules: [rule({ permissions: { bmlSearch: false } })] }),
    stateWith({ limits: { day: 2, month: null, usedDay: 2, usedMonth: 2 } }),
  ];
  for (const state of states) {
    const rows = permissionRows(state);
    assert.ok(rows.some(({ refusal }) => refusal !== null));
    PERMISSIONS.forEach((permission, at) => assert.deepEqual(rows[at]?.refusal, refusalOf(state, { needs: [permission], site: null })));
  }
});

test("each level has its word and its reason", () => {
  const level = (value: "noAccess" | "readOnly") => stateWith({ rules: [rule({ host: "dev.example.com", level: value })] });
  assert.deepEqual(placeRows(level("noAccess"), [DEV, PROD]).map((row) => row.level), ["No access", "Read and write"]);
  const [dev] = placeRows(level("readOnly"), [DEV]);
  assert.equal(dev?.level, "Read-only");
  assert.deepEqual(dev?.reasons, [refusalOf(level("readOnly"), { needs: ["save"], site: DEV })?.text]);
  const offline = stateWith({}, { lastContactAt: "2027-01-08T00:00:00.000Z" });
  assert.deepEqual(placeRows(offline, [DEV, PROD]).map((row) => row.level), ["Read and write", "Read-only until the next contact"]);
  assert.match(placeRows(stateWith({}), [{ ...DEV, mode: "read-only" }])[0]?.reasons[0] ?? "", /read-only in this extension/);
});

test("a permission that differs for one environment is named there", () => {
  const rules = [
    rule({ host: "dev.example.com", permissions: { deploy: false } }),
    rule({ host: "prod.example.com", permissions: { bmlSearch: true } }),
    rule({ who: "everyone", permissions: { bmlSearch: false } }),
  ];
  const [dev, prod] = placeRows(stateWith({ rules }), [DEV, PROD]);
  assert.deepEqual(dev?.reasons, [refusalOf(stateWith({ rules }), { needs: ["deploy"], site: DEV })?.text]);
  assert.deepEqual(prod?.reasons, ["BML Search: allowed here."]);
});

test("limits show what is used, and the age of the access is said", () => {
  const limits = { day: 10, month: null, usedDay: 3, usedMonth: 1200 };
  assert.deepEqual(limitRows(stateWith({ limits })), [["Today (IST)", "3 used, limit 10"], ["This month (IST)", "1,200 used, no limit"]]);
  assert.equal(limitRows(stateWith({ limits }, { lastContactAt: "2027-01-09T12:00:00.000Z" }))[0]?.[1], "0 used, limit 10", "a new day starts at 0");
  assert.deepEqual(limitRows(stateWith(null)), []);
  assert.equal(contactText(stateWith({})), "Up to date.");
  assert.match(contactText(stateWith({}, { lastContactAt: "2027-01-10T09:00:00.000Z" })), /3 hours ago/);
  assert.match(contactText(stateWith(null, { lastContactAt: null })), /no contact/);
});

const message = (over: Partial<AccessMessage>): AccessMessage => ({ id: "a", kind: "info", title: "T", text: "x", link: null, endsAt: null, seen: false, ...over });

test("a message is open until it is seen or ends", () => {
  const all = [message({ id: "a" }), message({ id: "b", seen: true }), message({ id: "c", endsAt: "2027-01-10T11:59:59.000Z" }), message({ id: "d", endsAt: "2027-01-11T00:00:00.000Z" })];
  assert.deepEqual(currentMessages(all, NOW).map(({ id }) => id), ["a", "b", "d"]);
  assert.deepEqual(openMessages(all, new Set(["d"]), NOW).map(({ id }) => id), ["a"]);
});

test("a notification never holds a link or a command", () => {
  const text = notificationText({ title: "[Go](command:workbench.action.quit)", text: "See [here](https://x.example)\n now" });
  assert.doesNotMatch(text, /\]\(/);
  assert.equal(notificationText({ title: "T", text: "a".repeat(900) }).length, 300);
});

test("activity is written in words", () => {
  assert.equal(actionName("saveToServer", { saveToServer: "Save to CPQ" }), "Save to CPQ");
  assert.equal(actionName("bmlSearch.createDocument", {}), "BML search: create document");
  assert.equal(actionName("argano_bml_find_library", {}), "BML find library");
  const base = { id: "1", at: "2027-01-10T12:00:00.000Z", version: "0.1.129", editor: "vscode" } as const;
  const where = { host: "dev.example.com", customer: "Acme", environment: "DEV", scriptName: "a", scriptType: "Util Library" };
  assert.deepEqual(eventWords({ ...base, ...where, type: "action", action: "deployToServer", durationMs: 5, result: "refused", reason: "readOnly" }, {}), { what: "Deploy to server", result: "Refused: read-only access to the environment", script: "a, Util Library", where: "Acme / DEV" });
  const none = { typedAdded: 0, typedDeleted: 0, aiAdded: 0, aiDeleted: 0, largeInsertAdded: 0, largeInsertDeleted: 0, downloadedAdded: 0, downloadedDeleted: 0, created: false, edited: true, deleted: false };
  assert.equal(eventWords({ ...base, ...where, ...none, type: "lines", hour: base.at, typedAdded: 3, aiAdded: 2, aiDeleted: 1 }, {})?.result, "typed +3 −0, AI +2 −1");
  assert.equal(eventWords({ ...base, type: "active", minute: base.at }, {}), null);
});
