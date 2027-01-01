import assert from "node:assert/strict";
import { test } from "node:test";
import { levelOn, mayUse, PERMISSION_NAMES, publishNeeds, refusalForAssistant, refusalOf, type AccessRequest, type AccessSite } from "../../src/shared/access.ts";
import { PERMISSIONS, type AccessRule, type AccessSnapshot, type PermissionId } from "../../src/shared/service-contract.ts";

const NOW = Date.parse("2027-01-10T12:00:00.000Z");
const HOUR = 60 * 60_000;
const ago = (ms: number): string => new Date(NOW - ms).toISOString();
const HOST = "dev.example.com";
const DEV: AccessSite = { url: `https://${HOST}`, label: "Acme / DEV", isProduction: false };
const PROD: AccessSite = { url: "https://www.example.com", label: "Acme / PROD", isProduction: true };

const snapshot = (over: Partial<AccessSnapshot> = {}): AccessSnapshot => ({
  revision: "1", reviewed: true, differentKey: false, accessForNew: "readWrite", rules: [], switches: [], minimumVersion: null, messages: [],
  limits: { day: null, month: null, usedDay: 0, usedMonth: 0 }, lastContactAt: ago(0), ...over,
});
const ask = (access: AccessSnapshot | null, request: Partial<AccessRequest>, over: { lastContactAt?: string | null; firstStartAt?: string; version?: string } = {}) =>
  refusalOf({ access, version: "0.1.130", now: NOW, firstStartAt: ago(0), lastContactAt: ago(0), ...over }, { needs: [], site: null, ...request });
const reason = (...args: Parameters<typeof ask>): string | null => ask(...args)?.reason ?? null;

test("without a rule, and without a contact, everything is allowed", () => {
  for (const access of [snapshot(), null]) {
    for (const permission of PERMISSIONS) for (const site of [null, DEV, PROD]) assert.equal(ask(access, { needs: [permission], does: "write", site }), null);
  }
});

test("the first rule that says something wins: person, group, everyone, each with the environment first", () => {
  const order: AccessRule[] = [
    { who: "person", host: HOST, level: "readWrite", permissions: { deploy: true } },
    { who: "person", host: null, level: "noAccess", permissions: { deploy: false } },
    { who: "group", host: HOST, level: "readWrite", permissions: { deploy: true } },
    { who: "group", host: null, level: "noAccess", permissions: { deploy: false } },
    { who: "everyone", host: HOST, level: "readWrite", permissions: { deploy: true } },
    { who: "everyone", host: null, level: "noAccess", permissions: { deploy: false } },
  ];
  for (let from = 0; from < order.length; from += 1) {
    // The order in the answer of the service means nothing.
    const access = snapshot({ rules: order.slice(from).reverse() });
    assert.equal(levelOn(access, HOST), order[from].level, `level ${from}`);
    assert.equal(mayUse(access, "deploy", HOST), order[from].permissions?.deploy, `permission ${from}`);
  }
  assert.equal(levelOn(snapshot({ rules: order }), "other.example.com"), "noAccess");
  assert.equal(mayUse(snapshot({ rules: order }), "deploy", null), false);
});

test("a rule that says nothing about it does not hide the next one", () => {
  const access = snapshot({ rules: [
    { who: "person", host: HOST, permissions: { save: true } },
    { who: "group", host: null, level: "readOnly" },
    { who: "everyone", host: null, permissions: { deploy: false } },
  ] });
  assert.equal(levelOn(access, HOST), "readOnly");
  assert.equal(mayUse(access, "deploy", HOST), false);
  assert.equal(mayUse(access, "save", HOST), true);
});

test("for a new person the stricter one of the rules and the access for new persons counts", () => {
  const rules: AccessRule[] = [{ who: "everyone", host: HOST, level: "noAccess" }, { who: "everyone", host: null, level: "readWrite" }];
  const fresh = snapshot({ reviewed: false, accessForNew: "readOnly", rules });
  assert.equal(levelOn(fresh, HOST), "noAccess");
  assert.equal(levelOn(fresh, "other.example.com"), "readOnly");
  assert.equal(levelOn({ ...fresh, reviewed: true }, "other.example.com"), "readWrite");
});

test("No access stops every request, Read-only only changes, and neither stops work on this computer", () => {
  const level = (value: "noAccess" | "readOnly") => snapshot({ rules: [{ who: "person", host: HOST, level: value }] });
  assert.equal(reason(level("noAccess"), { does: "read", site: DEV }), "noAccess");
  assert.equal(reason(level("noAccess"), { needs: ["downloadCode"], site: DEV }), "noAccess");
  assert.equal(reason(level("readOnly"), { does: "read", site: DEV }), null);
  assert.equal(reason(level("readOnly"), { needs: ["save"], does: "write", site: DEV }), "readOnly");
  assert.equal(reason(level("readOnly"), { needs: ["commerceOperations"], site: DEV }), "readOnly");
  assert.equal(reason(level("noAccess"), { does: "write", site: PROD }), null, "another environment");
  for (const needs of [["aiExtension"], ["documentsZip"], ["bmlSearch"], ["aiTools"]] as PermissionId[][]) assert.equal(reason(level("noAccess"), { needs, site: DEV }), null);
  assert.match(ask(level("noAccess"), { does: "read", site: DEV })?.text ?? "", /Acme \/ DEV/);
});

test("production needs its own permission on top of Save and Deploy", () => {
  const access = snapshot({ rules: [{ who: "person", host: null, permissions: { changeProduction: false } }] });
  assert.equal(reason(access, { needs: publishNeeds("save", "prod"), does: "write", site: PROD }), "permission");
  assert.equal(reason(access, { needs: publishNeeds("save", "non-prod"), does: "write", site: DEV }), null);
});

test("the place is named only when the permission is missing just there", () => {
  const here = snapshot({ rules: [{ who: "person", host: HOST, permissions: { deploy: false } }] });
  assert.match(ask(here, { needs: ["deploy"], site: DEV })?.text ?? "", /on Acme \/ DEV/);
  assert.equal(ask(here, { needs: ["deploy"] }), null);
  const everywhere = snapshot({ rules: [{ who: "person", host: null, permissions: { deploy: false } }] });
  assert.doesNotMatch(ask(everywhere, { needs: ["deploy"], site: DEV })?.text ?? "Acme", /Acme/);
});

test("the reasons come in one order: version, switch, level, permission, service out of reach", () => {
  const old = { lastContactAt: ago(25 * HOUR) };
  const request: Partial<AccessRequest> = { needs: ["deploy"], does: "write", site: PROD };
  let access = snapshot({
    minimumVersion: "0.1.131",
    switches: [{ permission: "deploy", fromVersion: null, toVersion: null, reason: "A bug." }],
    rules: [{ who: "person", host: null, level: "readOnly", permissions: { deploy: false } }],
  });
  assert.equal(reason(access, request, old), "minimumVersion");
  access = { ...access, minimumVersion: "0.1.130" };
  assert.equal(reason(access, request, old), "switchedOff");
  access = { ...access, switches: [] };
  assert.equal(reason(access, request, old), "readOnly");
  access = { ...access, rules: [{ who: "person", host: null, permissions: { deploy: false } }] };
  assert.equal(reason(access, request, old), "permission");
  access = { ...access, rules: [] };
  assert.equal(reason(access, request, old), "offlineProduction");
  assert.equal(reason(access, request), null);
});

test("after 24 hours without a contact only changes on production stop", () => {
  const write: Partial<AccessRequest> = { needs: ["save"], does: "write", site: PROD };
  assert.equal(reason(snapshot(), write, { lastContactAt: ago(24 * HOUR) }), null);
  assert.equal(reason(snapshot(), write, { lastContactAt: ago(24 * HOUR + 1) }), "offlineProduction");
  assert.equal(reason(null, write, { lastContactAt: null, firstStartAt: ago(25 * HOUR) }), "offlineProduction", "a computer that never reached the service");
  assert.equal(reason(null, write, { lastContactAt: null, firstStartAt: ago(HOUR) }), null);
  const old = { lastContactAt: ago(100 * HOUR) };
  assert.equal(reason(snapshot(), { ...write, site: DEV }, old), null);
  assert.equal(reason(snapshot(), { does: "read", site: PROD }, old), null);
  assert.equal(reason(snapshot(), { needs: ["aiExtension"], site: PROD }, old), null);
});

test("a switch counts for its versions, and only for its permission", () => {
  const access = snapshot({ switches: [{ permission: "bmlSearch", fromVersion: "0.1.99", toVersion: "0.1.130", reason: "Wrong results." }] });
  const search: Partial<AccessRequest> = { needs: ["bmlSearch"] };
  for (const [version, expected] of [["0.1.98", null], ["0.1.99", "switchedOff"], ["0.1.130", "switchedOff"], ["0.1.131", null]] as const) assert.equal(reason(access, search, { version }), expected, version);
  assert.equal(reason(access, { needs: ["save"], does: "write", site: DEV }), null);
  assert.match(ask(access, search)?.text ?? "", /BML Search: switched off by the administrator. Wrong results\./);
});

test("below the minimum version CPQ and AI stop, and local work does not", () => {
  const access = snapshot({ minimumVersion: "0.1.131" });
  assert.equal(reason(access, { does: "read", site: DEV }), "minimumVersion");
  for (const needs of [["aiExtension"], ["aiTools"], ["aiWritesBml"], ["save"], ["downloadCode"]] as PermissionId[][]) assert.equal(reason(access, { needs }), "minimumVersion");
  for (const needs of [["documentsZip"], ["bmlSearch"], []] as PermissionId[][]) assert.equal(reason(access, { needs }), null);
  assert.match(ask(access, { does: "read", site: DEV })?.text ?? "", /Please update/);
});

test("names and numbers of a place change nothing: only the host counts, in any case", () => {
  const access = snapshot({ rules: [{ who: "person", host: HOST, level: "noAccess" }] });
  for (const site of [DEV, { ...DEV, label: "Other / Renamed" }, { ...DEV, url: "https://DEV.Example.com/rest/v19" }]) assert.equal(reason(access, { does: "read", site }), "noAccess");
});

test("an assistant hears the reason and that it must stop", () => {
  const refusal = ask(snapshot({ rules: [{ who: "person", host: null, permissions: { aiTools: false } }] }), { needs: ["aiTools"] });
  assert.ok(refusal !== null);
  assert.match(refusalForAssistant(refusal), new RegExp(PERMISSION_NAMES.aiTools));
  assert.match(refusalForAssistant(refusal), /Do not try/);
});

test("the AI limit counts for a day and a month in India, comes after the other reasons and stops only AI that writes", () => {
  const limits = { day: 5, month: 20, usedDay: 5, usedMonth: 7 };
  const access = snapshot({ limits });
  assert.equal(reason(access, { needs: ["aiExtension"] }), "generationLimit");
  assert.equal(reason(access, { needs: ["aiWritesBml"] }), "generationLimit");
  assert.equal(reason(access, { needs: ["aiWritesBml"], isCounted: true }), null, "the same request");
  for (const needs of [["aiTools"], ["save"], ["documentsZip"]] as PermissionId[][]) assert.equal(reason(access, { needs }), null);
  // 18:30 UTC is midnight in India; NOW is 17:30 there.
  assert.equal(reason(access, { needs: ["aiExtension"] }, { lastContactAt: "2027-01-09T18:30:00.000Z" }), "generationLimit", "the same day");
  const yesterday = { lastContactAt: "2027-01-09T18:29:00.000Z" };
  assert.equal(reason(access, { needs: ["aiExtension"] }, yesterday), null, "a new day");
  const month = snapshot({ limits: { ...limits, usedMonth: 20 } });
  assert.match(ask(month, { needs: ["aiExtension"] }, yesterday)?.text ?? "", /20 generations this month/);
  assert.equal(reason(month, { needs: ["aiExtension"] }, { lastContactAt: ago(11 * 24 * HOUR) }), null, "a new month");
  assert.equal(reason(snapshot({ limits: { ...limits, day: 0 } }), { needs: ["aiExtension"] }), "generationLimit");
  const denied = { ...access, rules: [{ who: "person", host: null, permissions: { aiExtension: false } }] as AccessRule[] };
  assert.equal(reason(denied, { needs: ["aiExtension"] }), "permission");
});
