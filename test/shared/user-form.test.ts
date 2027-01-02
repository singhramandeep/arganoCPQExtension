// The form of the edit page: its choices, what was typed, what stays after a change on CPQ, and the question (S, T).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readGroup, readUser } from "../../src/shared/cpq-users.ts";
import type { CpqGroup, CpqUser, GroupRef } from "../../src/shared/cpq-users.ts";
import { driftChoices, editOf, reapplied, userForChange } from "../../src/shared/user-edit.ts";
import type { UserForChange, UserValues } from "../../src/shared/user-edit.ts";
import { choiceKey, CHOICES_NOTE, groupMatches, permissionChoices, permissionKey, readForm, siteChoices } from "../../src/shared/user-form.ts";
import { editQuestion } from "../../src/shared/user-question.ts";
import { choiceFieldsHtml, personFieldsHtml, signInFieldsHtml } from "../../src/client/webviews/user-form-html.ts";

const coded = (value: unknown, displayValue: string): object => ({ value, displayValue });
const group = (variableName: string, more: object = {}): CpqGroup => readGroup({ label: variableName.toUpperCase(), variableName, company: { loginName: "_host" }, status: coded(1, "Active"), readOnly: false, ...more }, null)!;
const GROUPS = [group("sales"), group("parts"), group("locked", { readOnly: true }), group("old", { status: coded(0, "Inactive") })];
const ref = (variableName: string): GroupRef => ({ company: "_host", variableName, name: variableName.toUpperCase() });
const permission = (variableName: string, hasAccess = true): object => ({ type: "productFamily", variableName, name: variableName.toUpperCase(), hasAccess });

const RAW = {
  login: "jjones", firstName: "John", lastName: "Jones", email: "john@example.com", jobTitle: "Clerk", phone: "555-0100", status: coded(1, "Active"), type: coded("FULL", "FullAccess"), language: coded("en_US", "English"),
  currency: coded("USD", "US Dollar"), isUserAdminPermEnabled: false, isProxyPermEnabled: false, groups: { items: [{ variableName: "sales", label: "SALES" }] }, accessPermissions: { items: [permission("one"), permission("two", false)] },
};
const rawUser = (more: object = {}): CpqUser => readUser({ ...RAW, ...more }, "_host")!;
function opened(more: object = {}): UserForChange {
  const details = { ...RAW, ...more };
  return userForChange({ username: "other" }, rawUser(more), details, GROUPS);
}
const BEFORE = opened();
const COLLEAGUE = rawUser({ login: "msmith", language: coded("de_DE", "German"), type: coded("FULL", "FullAccess"), currency: coded(null, "Odd"), accessPermissions: { items: [permission("three")] } });

const choices = siteChoices([BEFORE.user, COLLEAGUE], BEFORE.values);
const permissions = permissionChoices([BEFORE.user, COLLEAGUE], BEFORE.values);
const typed = (fields: object, given: object = {}): UserValues => readForm(BEFORE.values, { fields, permissions: given }, { choices, permissions, known: BEFORE.values });

test("the choices are the values that users of this site have, each once and with a code, and the page says so", () => {
  assert.deepEqual(choices.language.map(({ label }) => label), ["English", "German"]);
  assert.deepEqual(choices.type.map(({ label }) => label), ["FullAccess"]);
  assert.deepEqual(choices.currency.map(({ label }) => label), ["US Dollar"], "a value without a code cannot be sent");
  assert.deepEqual(choices.units, []);
  const own = opened({ units: coded("M", "Metric") });
  assert.deepEqual(siteChoices([], own.values).units.map(({ label }) => label), ["Metric"], "the value of the user is always there");
  assert.equal(CHOICES_NOTE, "These are the values that users of this site already have. CPQ may offer more. Choose one of these for now, and change it later in CPQ if you need another one.");
});

test("what is typed becomes an edit of only these fields, and a value that is not a choice is ignored (S)", () => {
  const wanted = typed({ jobTitle: "Manager", email: "john@example.com", language: choiceKey({ value: "de_DE", label: null }), currency: "\"XXX\"", isProxy: true, isUserAdmin: false, login: "other" });
  assert.deepEqual(editOf(BEFORE.values, wanted), { fields: ["jobTitle", "language", "isProxy"], joins: [], leaves: [], hasPermissions: false });
  assert.deepEqual(wanted.language, { value: "de_DE", label: "German" });
  assert.deepEqual(editOf(BEFORE.values, typed({})), { fields: [], joins: [], leaves: [], hasPermissions: false });
});

test("a right that is not known stays not known until the user chooses", () => {
  assert.equal(BEFORE.values.isAccessAdmin, null);
  assert.equal(typed({ isAccessAdmin: "" }).isAccessAdmin, null);
  assert.equal(typed({ isAccessAdmin: "yes" }).isAccessAdmin, true);
  assert.equal(typed({ isAccessAdmin: "no" }).isAccessAdmin, false);
});

test("access permissions are ticked among those of the site, and stay as they are when nothing is ticked differently", () => {
  assert.deepEqual(permissions.map(({ variableName }) => variableName), ["one", "three", "two"]);
  const [one, three, two] = permissions.map(permissionKey);
  assert.equal(editOf(BEFORE.values, typed({}, { [one]: true, [two]: false, [three]: false })).hasPermissions, false);
  const wanted = typed({}, { [one]: false, [three]: true });
  assert.deepEqual(wanted.accessPermissions?.map(({ variableName, hasAccess }) => [variableName, hasAccess]), [["one", false], ["two", false], ["three", true]]);
  assert.deepEqual(permissionChoices([COLLEAGUE], opened({ accessPermissions: undefined }).values), [], "not known cannot be changed");
});

test("the search for a group looks at both names, leaves out the user's own, and says what cannot be chosen", () => {
  const found = (text: string): unknown[] => groupMatches(GROUPS, [ref("sales")], text).map(({ ref: { variableName }, note }) => [variableName, note?.isRefused, note?.text]);
  assert.deepEqual(found("  "), []);
  assert.deepEqual(found("sale"), []);
  assert.deepEqual(found("PART"), [["parts", undefined, undefined]]);
  assert.deepEqual(found("lock"), [["locked", true, "The group LOCKED is read-only on CPQ."]]);
  assert.deepEqual(found("old"), [["old", false, "The group OLD is inactive."]]);
});

test("after a change on CPQ everything that was typed stays, on top of what CPQ has now (S)", () => {
  const wanted: UserValues = { ...typed({ jobTitle: "Manager", phone: "" }, { [permissionKey(permissions[1])]: true }), groups: [ref("parts")] };
  const now = opened({ jobTitle: "Director", email: "new@example.com", groups: { items: [{ variableName: "sales" }, { variableName: "old" }] }, accessPermissions: { items: [permission("one"), permission("four")] } }).values;
  const draft = reapplied(BEFORE.values, wanted, now);
  assert.deepEqual([draft.jobTitle, draft.phone, draft.email], ["Manager", "", "new@example.com"]);
  assert.deepEqual(draft.groups?.map(({ variableName }) => variableName), ["old", "parts"]);
  assert.deepEqual(draft.accessPermissions?.map(({ variableName }) => variableName), ["one", "four", "three"]);
  const unknown = reapplied(BEFORE.values, wanted, opened({ groups: undefined, accessPermissions: undefined }).values);
  assert.deepEqual([unknown.groups, unknown.accessPermissions], [null, null]);
});

test("the user can take the value of CPQ for one thing and keep the others (S)", () => {
  const wanted: UserValues = { ...typed({ jobTitle: "Manager", phone: "1" }), groups: [ref("sales"), ref("parts")] };
  const now = opened({ jobTitle: "Director", groups: { items: [{ variableName: "sales" }, { variableName: "parts" }] } }).values;
  const drift = driftChoices(BEFORE.values, wanted, now);
  assert.deepEqual(drift.map(({ title, before, now: value, wanted: mine }) => [title, before, value, mine]), [["Job title", "Clerk", "Director", "Manager"], ["Group PARTS", "Not a member", "Member", "Member"]]);
  const draft = drift[0].useCpq(reapplied(BEFORE.values, wanted, now));
  assert.deepEqual([draft.jobTitle, draft.phone, draft.groups?.length], ["Director", "1", 2]);
});

const PLACE = { customer: "Acme", environment: "DEV", type: "non-prod" } as const;
const ask = (more: Partial<UserValues>, place: Parameters<typeof editQuestion>[0] = PLACE, from = BEFORE) => editQuestion(place, from, { ...from.values, ...more }, [from.user, COLLEAGUE]);

test("the question names the user, the login, the environment, each change from and to, and each right that is turned on", () => {
  const { message, detail, button } = ask({ jobTitle: "Manager", phone: "", isUserAdmin: true, isProxy: true, groups: [], accessPermissions: readForm(BEFORE.values, { permissions: { [permissionKey(permissions[0])]: false } }, { choices, permissions, known: BEFORE.values }).accessPermissions });
  assert.equal(message, "Change the CPQ user Jones, John (jjones) on Acme / DEV?");
  for (const line of ["Job title: Clerk → Manager", "Phone: 555-0100 → (empty)", "User admin: No → Yes", "Group SALES: Member → Not a member", "Access to ONE: Yes → No"]) assert.ok(detail.split("\n").includes(line), line);
  assert.match(detail, /This gives the user administrator rights: User admin, Proxy/);
  assert.match(detail, /last group/);
  assert.equal(button, "Save to CPQ");
});

test("the question has the word PRODUCTION there, and a partner organization is named", () => {
  assert.match(ask({ jobTitle: "x" }, { ...PLACE, environment: "LIVE", type: "prod" }).message, /^PRODUCTION: change the CPQ user Jones, John \(jjones\) on Acme \/ LIVE\?$/);
  assert.doesNotMatch(ask({ jobTitle: "x" }).message, /PRODUCTION/);
  const partner = { ...BEFORE, user: { ...BEFORE.user, company: "globex" } };
  assert.match(ask({ jobTitle: "x" }, PLACE, partner).detail, /Company: globex/);
});

test("the question warns when it is not known whether the extension signs in as this user, and only then (51)", () => {
  const admin = { ...opened({ isUserAdminPermEnabled: true }), own: "unknown" } as const;
  assert.match(ask({ isUserAdmin: false }, PLACE, admin).detail, /cannot tell whether it signs in/);
  assert.doesNotMatch(ask({ jobTitle: "x" }, PLACE, admin).detail, /cannot tell/);
});

test("a value with lines of its own cannot write a line of the question", () => {
  assert.ok(ask({ jobTitle: "x\n\nEmail: a → b" }).detail.split("\n").includes("Job title: Clerk → x Email: a → b"));
});

test("a value of the user without a code is offered and selected, so that saving something else does not change it", () => {
  const { values } = opened({ language: coded(null, "German") });
  const offered = siteChoices([COLLEAGUE], values);
  const html = choiceFieldsHtml(values, offered, values);
  assert.match(html, /<option value="\[&quot;German&quot;\]" selected>German<\/option>/);
  assert.doesNotMatch(html, /data-field="language"><option value="">/);
  const sent = readForm(values, { fields: { language: choiceKey({ value: null, label: "German" }), jobTitle: "Manager" } }, { choices: offered, permissions: [], known: values });
  assert.deepEqual(editOf(values, sent).fields, ["jobTitle"]);
});

test("a chosen value that the fetched users do not have any more stays selected", () => {
  const draft = typed({ language: choiceKey({ value: "de_DE", label: null }) });
  const offered = siteChoices([BEFORE.user], BEFORE.values);
  assert.match(choiceFieldsHtml(draft, offered, BEFORE.values), /<option value="&quot;de_DE&quot;" selected>German<\/option>/);
  assert.deepEqual(readForm(draft, { fields: { language: choiceKey({ value: "de_DE", label: null }) } }, { choices: offered, permissions: [], known: BEFORE.values }).language, draft.language);
});

test("a value that is not known can be not known again after a choice, and one that is known cannot", () => {
  const known = opened({ language: undefined }).values;
  const read = (values: UserValues, language: string): UserValues => readForm(values, { fields: { language } }, { choices, permissions: [], known });
  const chosen = read(known, choiceKey({ value: "de_DE", label: null }));
  assert.deepEqual(editOf(known, chosen).fields, ["language"]);
  assert.match(choiceFieldsHtml(chosen, choices, known), /data-field="language"><option value="">Not known<\/option>/);
  assert.deepEqual(editOf(known, read(chosen, "")).fields, []);
  assert.equal(typed({ language: "" }).language?.value, "en_US");
});

test("a text that CPQ did not send looks different from an empty one", () => {
  const { values } = opened({ jobTitle: undefined, phone: "" });
  const html = personFieldsHtml(values, values);
  assert.match(html, /id="field-jobTitle"[^>]* placeholder="Not known"/);
  assert.doesNotMatch(html, /id="field-phone"[^>]* placeholder/);
  assert.match(signInFieldsHtml(values, values), /id="field-externalSsoId"[^>]* placeholder="Not known"/);
});
