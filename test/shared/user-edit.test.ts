// What an edit changes, when it may not be sent, and what a new user gets from another one (S, T, U).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readGroup, readUser } from "../../src/shared/cpq-users.ts";
import type { CpqGroup, CpqUser, GroupRef, UsersAndGroups } from "../../src/shared/cpq-users.ts";
import { copyForNewUser, driftOf, editOf, editProblems, editRows, editWarnings, isEmptyEdit, newUserProblems, newUserWarnings, notTaken, rightsTurnedOn, userForChange, withUser } from "../../src/shared/user-edit.ts";
import type { NewUser, UserForChange, UserValues } from "../../src/shared/user-edit.ts";

const ENV = { username: "extension.login" };
const group = (variableName: string, more: object = {}): CpqGroup => {
  const read = readGroup({ label: variableName.toUpperCase(), variableName, company: { loginName: "_host" }, status: { value: 1, displayValue: "Active" }, readOnly: false, ...more }, null);
  assert.ok(read !== null);
  return read;
};
const GROUPS = [group("sales"), group("parts"), group("locked", { readOnly: true }), group("old", { status: { value: 0, displayValue: "Inactive" } })];
const ref = (variableName: string): GroupRef => ({ company: "_host", variableName, name: variableName.toUpperCase() });

const SAMPLE = {
  login: "jjones", firstName: "John", lastName: "Jones", jobTitle: "Clerk", email: "john@example.com", phone: "555-0100", fax: "555-0101", externalSsoId: "john@sso", oauthClientId: "client-77",
  billCity: "Chicago", shipCity: "Chicago", partnerLogin: "partner-5", sfdcOrgId: "sfdc-5", approvalDelegate: "msmith", isUserAdminPermEnabled: true, isAccessAdminPermEnabled: false, isApplicationAdminPermEnabled: false, isProxyPermEnabled: true,
  type: { value: "FULL_ACCESS", displayValue: "FullAccess" }, status: { value: 0, displayValue: "Inactive" }, language: { value: "en_US", displayValue: "English" }, currency: { value: "USD", displayValue: "US Dollar" },
  timeZone: { value: "America/Chicago", displayValue: "Chicago" }, numberFormat: { value: 0, displayValue: "####.##" }, dateFormat: { value: 0, displayValue: "MM/dd/yyyy" }, units: { value: 0, displayValue: "System Default" },
  enabledForSso: { value: "SSO_ENABLED", displayValue: "Enabled for SSO" }, groups: { items: [{ label: "SALES", variableName: "sales" }] },
  accessPermissions: { items: [{ name: "Admin", variableName: "admin", hasAccess: true, type: "productFamily" }] },
};

function opened(more: object = {}): UserForChange {
  const details = { ...SAMPLE, ...more };
  const user = readUser(details, "_host");
  assert.ok(user !== null);
  return userForChange(ENV, user, details, GROUPS);
}
const before = opened();
const wanted = (more: Partial<UserValues>): UserValues => ({ ...before.values, ...more });
const problems = (more: Partial<UserValues>, from = before): string[] => editProblems(from, { ...from.values, ...more }, { groups: GROUPS, users: [from.user] });

test("an edit has only what is different, and a value that CPQ did not send is the same as an empty one (S)", () => {
  assert.equal(isEmptyEdit(editOf(before.values, wanted({}))), true);
  const edit = editOf(before.values, wanted({ jobTitle: "Manager", language: { value: "de_DE", label: "German" }, type: { value: "FULL_ACCESS", label: null }, sso: false }));
  assert.deepEqual(edit, { fields: ["jobTitle", "language", "sso"], joins: [], leaves: [], hasPermissions: false });
  const unknown = opened({ jobTitle: undefined }).values;
  assert.equal(isEmptyEdit(editOf(unknown, { ...unknown, jobTitle: "" })), true);
});

test("the question and the page get the old and the new value in words", () => {
  const after = wanted({ jobTitle: "", units: { value: 1, label: "Metric" }, isAccessAdmin: true, groups: [ref("parts")], accessPermissions: [] });
  assert.deepEqual(editRows(editOf(before.values, after), before.values, after), [
    { title: "Job title", before: "Clerk", after: "(empty)" },
    { title: "Units", before: "System Default", after: "Metric" },
    { title: "Access admin", before: "No", after: "Yes" },
    { title: "Group PARTS", before: "Not a member", after: "Member" },
    { title: "Group SALES", before: "Member", after: "Not a member" },
    { title: "Access permissions", before: "Admin", after: "None" },
  ]);
  assert.deepEqual(rightsTurnedOn(editOf(before.values, after), after), ["Access admin"]);
});

test("a field that a colleague changed meanwhile stops the edit with both values; another field does not (S)", () => {
  const after = wanted({ jobTitle: "Manager", groups: [ref("sales"), ref("parts")] });
  const edit = editOf(before.values, after);
  const now = (more: object): UserValues => opened(more).values;
  assert.deepEqual(driftOf(edit, { before: before.values, wanted: after, now: now({ email: "other@example.com", groups: { items: [] } }) }), []);
  assert.deepEqual(driftOf(edit, { before: before.values, wanted: after, now: now({ jobTitle: "Director" }) }), [{ title: "Job title", before: "Clerk", now: "Director", wanted: "Manager" }]);
  const joined = now({ groups: { items: [{ variableName: "sales" }, { variableName: "parts" }] } });
  assert.deepEqual(driftOf(edit, { before: before.values, wanted: after, now: joined }).map(({ title, now: value }) => [title, value]), [["Group PARTS", "Member"]]);
  assert.deepEqual(driftOf(edit, { before: before.values, wanted: after, now: now({ groups: undefined }) }).map(({ now: value }) => value), ["(not known)"]);
});

test("the whole list of access permissions is compared, because it replaces that of CPQ (S)", () => {
  const after = wanted({ accessPermissions: [] });
  const edit = editOf(before.values, after);
  const more = [...SAMPLE.accessPermissions.items, { name: "Parts", variableName: "parts", hasAccess: true, type: "dataTableFolder" }];
  assert.equal(driftOf(edit, { before: before.values, wanted: after, now: opened({ accessPermissions: { items: more } }).values }).length, 1);
  const withoutAccess = [...SAMPLE.accessPermissions.items, { name: "Parts", variableName: "parts", hasAccess: false, type: "dataTableFolder" }];
  assert.deepEqual(driftOf(edit, { before: before.values, wanted: after, now: opened({ accessPermissions: { items: withoutAccess } }).values }), []);
});

test("what CPQ accepted but did not do is found afterwards", () => {
  const after = wanted({ jobTitle: "Manager", groups: [ref("sales"), ref("parts")] });
  const edit = editOf(before.values, after);
  assert.deepEqual(notTaken(edit, after, opened({ jobTitle: "Manager" }).values), ["Group PARTS"]);
});

test("an edit that cannot be sent says why", () => {
  assert.deepEqual(problems({ jobTitle: "Manager" }), []);
  for (const email of ["john", "a@b@c", "a @example.com", "@example.com", ""]) assert.equal(problems({ email }).length, 1, email);
  assert.match(problems({ language: null })[0], /^Language/);
  assert.match(problems({ language: { value: null, label: "German" } })[0], /^Language/);
  assert.match(problems({ groups: [ref("sales"), ref("locked")] })[0], /LOCKED is read-only/);
  assert.match(problems({ groups: [ref("sales"), { company: null, variableName: "sales2", name: null }] })[0], /company/);
  // An old email with several addresses stays as it is when another field changes.
  assert.deepEqual(problems({ jobTitle: "Manager" }, opened({ email: "a@example.com; b@example.com" })), []);
});

test("groups and permissions that are not known cannot be changed", () => {
  const unknown = opened({ groups: undefined, accessPermissions: undefined });
  assert.deepEqual(problems({ jobTitle: "Manager" }, unknown), []);
  assert.match(problems({ groups: [ref("sales")] }, unknown)[0], /groups of this user are not known/);
  assert.match(problems({ accessPermissions: [] }, unknown)[0], /access permissions of this user are not known/);
  const halfKnown = opened({ accessPermissions: { items: [{ variableName: "admin", type: "productFamily" }] } });
  assert.match(problems({ accessPermissions: [] }, halfKnown)[0], /not known/);
});

const colleague = { ...before.user, login: "msmith", email: "Mary@Example.com; m@example.com" } as CpqUser;

test("an email of another user, the last group and administrator rights give a warning, not a refusal", () => {
  const warnings = (more: Partial<UserValues>): string[] => editWarnings(before, wanted(more), [before.user, colleague]);
  assert.deepEqual(warnings({ jobTitle: "Manager" }), []);
  assert.match(warnings({ email: "mary@example.com" })[0], /Another user has this email/);
  assert.deepEqual(warnings({ email: "JOHN@example.com" }), []);
  assert.match(warnings({ groups: [] })[0], /last group/);
  assert.deepEqual(warnings({ isApplicationAdmin: true }), ["This gives the user administrator rights: Application administrator."]);
});

test("a new user gets exactly the copied values, and no administrator right (U)", () => {
  const { user: draft, rightsOfSource } = copyForNewUser(before);
  assert.deepEqual(draft, {
    company: "_host", login: "", firstName: "", lastName: "", email: "", phone: "", externalSsoId: "", jobTitle: "Clerk",
    type: before.values.type, language: before.values.language, currency: before.values.currency, timeZone: before.values.timeZone,
    numberFormat: before.values.numberFormat, dateFormat: before.values.dateFormat, units: before.values.units,
    sso: true, isUserAdmin: false, isAccessAdmin: false, isApplicationAdmin: false, isProxy: false,
    groups: [ref("sales")], accessPermissions: [{ type: "productFamily", variableName: "admin", name: "Admin", hasAccess: true }],
  });
  assert.deepEqual(rightsOfSource, ["isUserAdmin", "isProxy"]);
});

const filled = (more: Partial<NewUser> = {}): NewUser => ({ ...copyForNewUser(before).user, login: "nora", firstName: "Nora", lastName: "Novak", email: "nora@example.com", ...more });

test("a new user needs a login that is free, names, an email and the values that the source has", () => {
  const found = (more: Partial<NewUser>): string[] => newUserProblems(filled(more), before.values, [before.user, colleague]);
  assert.deepEqual(found({}), []);
  assert.deepEqual(found({ login: " ", firstName: "", lastName: "", email: "" }).map((text) => text.split(" ")[0]), ["Login", "First", "Last", "An"]);
  assert.match(found({ login: "MSmith" })[0], /login already/);
  assert.deepEqual(found({ login: "msmith", company: "globex" }), []);
  assert.match(found({ currency: null })[0], /^Currency/);
});

test("a new user has warnings for SSO without an ID, and for what could not be copied", () => {
  const warnings = (more: Partial<NewUser>, from = before): string[] => newUserWarnings(filled(more), from, GROUPS, [colleague]);
  assert.deepEqual(warnings({ externalSsoId: "nora@sso" }), []);
  assert.match(warnings({})[0], /SSO/);
  assert.match(warnings({ sso: false, email: "m@example.com" })[0], /Another user has this email/);
  assert.match(warnings({ sso: false, groups: [ref("old"), ref("locked")] }).join(" "), /OLD is inactive.*LOCKED is read-only/);
  const unknown = opened({ groups: undefined, accessPermissions: undefined });
  assert.equal(warnings({ sso: false }, unknown).length, 2);
});

test("the phone and the OAuth client are not in what is stored", () => {
  assert.equal(before.values.phone, "555-0100");
  assert.doesNotMatch(JSON.stringify(before.user), /555-|client-77/);
  const data = { version: 1, fetchedAt: "2026-12-29T10:00:00Z", fetchedBy: "x", companies: [], users: [colleague, { ...before.user, jobTitle: "Old" }], groups: [] } as UsersAndGroups;
  assert.deepEqual(withUser(data, before.user).users.map(({ login, jobTitle }) => [login, jobTitle]), [["msmith", "Clerk"], ["jjones", "Clerk"]]);
  assert.equal(withUser({ ...data, users: [colleague] }, before.user).users.length, 2);
});

test("the groups of a login that another company has too cannot be changed, and everything else can", () => {
  const twin = { ...before.user, company: "globex", login: "JJones" };
  const found = (more: Partial<UserValues>): string[] => editProblems(before, wanted(more), { groups: GROUPS, users: [before.user, twin] });
  assert.deepEqual(found({ jobTitle: "Manager" }), []);
  for (const groups of [[], [ref("sales"), ref("parts")]]) assert.match(found({ groups }).join(" "), /Another company has a user with this login/);
});

test("a new user cannot get two groups with one variable name, or one without a known company", () => {
  const found = (...groups: GroupRef[]): string[] => newUserProblems(filled({ groups }), before.values, []);
  assert.deepEqual(found(ref("sales"), ref("parts")), []);
  assert.match(found(ref("sales"), { ...ref("sales"), company: "globex" }).join(" "), /Two of the groups have the variable name sales/);
  assert.match(found({ ...ref("sales"), company: null }).join(" "), /company of the group SALES is not known/);
});

test("a new user gets a warning for a group whose variable name another company has too", () => {
  const groups = [...GROUPS, group("sales", { company: { loginName: "globex" } })];
  assert.match(newUserWarnings(filled({ sso: false }), before, groups, []).join(" "), /Another company has a group with the variable name sales/);
});
