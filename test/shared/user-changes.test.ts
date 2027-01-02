// What changed between two fetches of users and groups, with made-up people at example.com.
import { test } from "node:test";
import assert from "node:assert/strict";
import { changesBetween, hasChanges, totalsLine } from "../../src/shared/user-changes.ts";
import type { UserChange, UserChanges } from "../../src/shared/user-changes.ts";
import { groupKey, userKey } from "../../src/shared/cpq-users.ts";
import type { AccessPermission, AccessSegment, CpqCompany, CpqGroup, CpqUser, GroupRef, SegmentState, UsersAndGroups } from "../../src/shared/cpq-users.ts";

const ACTIVE = { value: 1, label: "Active" };
const INACTIVE = { value: 0, label: "Inactive" };

const user = (login: string, changes: Partial<CpqUser> = {}): CpqUser => ({
  company: "_host", login, firstName: "John", lastName: "Jones", email: `${login}@example.com`, jobTitle: "", externalSsoId: "",
  type: { value: "FULL_ACCESS", label: "FullAccess" }, status: ACTIVE, sso: null, language: null, currency: null, timeZone: null,
  numberFormat: null, dateFormat: null, units: null, isUserAdmin: false, isAccessAdmin: false, isApplicationAdmin: false, isProxy: false,
  isWebServicesOnly: false, dateAdded: "2020-01-01T00:00:00.000Z", dateModified: "2026-01-01T00:00:00.000Z", lastLogin: "never",
  groups: [], accessPermissions: [], ...changes,
});
const group = (variableName: string, changes: Partial<CpqGroup> = {}): CpqGroup => ({
  company: "_host", variableName, name: variableName.toUpperCase(), type: { value: 0, label: "Sales" }, status: ACTIVE, isReadOnly: false, access: null, ...changes,
});
const ref = (variableName: string, company: string | null = "_host", name = variableName.toUpperCase()): GroupRef => ({ company, variableName, name });
const HOST: CpqCompany = { login: "_host", name: "Acme", isHost: true };
const PARTNER: CpqCompany = { login: "partner", name: "Partner", isHost: false };
const fetched = (users: CpqUser[], groups: CpqGroup[] = [], more: Partial<UsersAndGroups> = {}): UsersAndGroups => ({
  version: 1, fetchedAt: "2027-01-01T10:00:00.000Z", fetchedBy: "admin", companies: [HOST], users, groups, ...more,
});

const compare = (before: UsersAndGroups, after: UsersAndGroups): UserChanges => {
  const changes = changesBetween(before, after);
  assert.ok(changes !== null);
  return changes;
};
/** One row in short: what, who, which group, from, to. */
const short = ({ what, user: who, group: which, before, after }: UserChange): unknown[] => [what, who?.id ?? null, which?.id ?? null, before, after];
const rows = (before: UsersAndGroups, after: UsersAndGroups): unknown[][] => compare(before, after).changes.map(short);
const ofUser = (before: Partial<CpqUser>, after: Partial<CpqUser>): unknown[][] => rows(fetched([user("a", before)]), fetched([user("a", after)]));
const ofGroup = (before: Partial<CpqGroup>, after: Partial<CpqGroup>): unknown[][] => rows(fetched([], [group("g", before)]), fetched([], [group("g", after)]));

test("a user added, one disabled, one property and one group changed: exactly these, with old and new values (E)", () => {
  const before = fetched([user("off"), user("mail"), user("same")], [group("sales")]);
  const after = fetched(
    [user("same"), user("mail", { email: "new@example.com" }), user("off", { status: INACTIVE }), user("new", { groups: [ref("sales")] })],
    [group("sales", { name: "Sales team" })],
    { fetchedAt: "2027-01-02T10:00:00.000Z" },
  );
  const result = compare(before, after);
  assert.deepEqual(result.changes.map(short), [
    ["User added", "new", null, null, null],
    ["Disabled", "off", null, "Active", "Inactive"],
    ["Email", "mail", null, "mail@example.com", "new@example.com"],
    ["Name", null, "sales", "SALES", "Sales team"],
  ]);
  assert.equal(totalsLine(result), "1 added, 1 disabled, 1 changed, 1 group edited");
  assert.deepEqual([result.from, result.to, hasChanges(result)], ["2027-01-01T10:00:00.000Z", "2027-01-02T10:00:00.000Z", true]);
});

test("only the last login and the date modified are different: no changes (F)", () => {
  const after = user("a", { lastLogin: { at: "2027-01-02T08:00:00.000Z" }, dateModified: "2027-01-02T08:00:00.000Z" });
  const result = compare(fetched([user("a")]), fetched([after]));
  assert.deepEqual([result.changes, hasChanges(result), totalsLine(result)], [[], false, "No changes"]);
});

test("memberships that are not known in one fetch give no group changes, whichever it is (G)", () => {
  assert.deepEqual(ofUser({ groups: [ref("sales")] }, { groups: null }), []);
  assert.deepEqual(ofUser({ groups: null }, { groups: [ref("sales")] }), []);
});

test("only companies in both fetches are compared, also for groups (H)", () => {
  const both = fetched([user("a"), user("p", { company: "partner" })], [group("g"), group("p", { company: "partner" })], { companies: [HOST, PARTNER] });
  const one = fetched([user("a")], [group("g")]);
  assert.deepEqual(rows(both, one), []);
  assert.deepEqual(rows(one, both), []);
});

test("the first fetch is not compared", () => {
  assert.equal(changesBetween(null, fetched([user("a")])), null);
});

test("another CPQ login is marked, without the login itself", () => {
  const result = compare(fetched([user("a")]), fetched([user("a")], [], { fetchedBy: "secret.login" }));
  assert.equal(result.isOtherLogin, true);
  assert.doesNotMatch(JSON.stringify(result), /secret|admin/);
  assert.equal(compare(fetched([]), fetched([])).isOtherLogin, false);
});

test("a changed login is one user removed and one added", () => {
  assert.deepEqual(rows(fetched([user("old")]), fetched([user("new")])), [["User added", "new", null, null, null], ["User removed", "old", null, null, null]]);
});

test("the same login in two companies is two users, and a user that came twice is one", () => {
  const companies = { companies: [HOST, PARTNER] };
  const before = fetched([user("a"), user("a", { company: "partner" })], [], companies);
  assert.deepEqual(rows(before, fetched([user("a"), user("a")], [], companies)), [["User removed", "a", null, null, null]]);
});

test("a value that is not known in one fetch is not a change; an empty one is", () => {
  assert.deepEqual(ofUser({ jobTitle: null, isProxy: null, type: null, status: null }, {}), []);
  assert.deepEqual(ofUser({}, { jobTitle: null, isProxy: null, type: null, status: null, accessPermissions: null }), []);
  assert.deepEqual(ofUser({ jobTitle: "" }, { jobTitle: "Manager" }), [["Job title", "a", null, "(empty)", "Manager"]]);
});

test("disabled and enabled follow the status; another change of status has both words", () => {
  const locked = { value: 2, label: "Locked" };
  assert.deepEqual(ofUser({ status: INACTIVE }, { status: ACTIVE }), [["Enabled", "a", null, "Inactive", "Active"]]);
  assert.deepEqual(ofUser({ status: INACTIVE }, { status: locked }), [["Status", "a", null, "Inactive", "Locked"]]);
  assert.deepEqual(ofUser({ status: { value: null, label: "Active" } }, { status: { value: null, label: "Inactive" } }), [["Status", "a", null, "Active", "Inactive"]]);
  assert.deepEqual(ofUser({ status: ACTIVE }, { status: { value: null, label: "Inactive" } }), []);
});

test("a value of a list is compared by its code, not by its words", () => {
  assert.deepEqual(ofUser({ status: ACTIVE }, { status: { value: "1", label: "Aktiv" } }), []);
  const zone = (value: string): Partial<CpqUser> => ({ timeZone: { value, label: "Central" } });
  assert.deepEqual(ofUser(zone("America/Chicago"), zone("America/Winnipeg")), [["Time zone", "a", null, "Central (America/Chicago)", "Central (America/Winnipeg)"]]);
});

test("administrator rights are changes", () => {
  assert.deepEqual(ofUser({}, { isUserAdmin: true, isProxy: true }), [["User admin", "a", null, "No", "Yes"], ["Proxy", "a", null, "No", "Yes"]]);
});

test("an email with other capital letters or another order of addresses is the same", () => {
  assert.deepEqual(ofUser({ email: "a@example.com; B@example.com" }, { email: " b@Example.com,A@example.com" }), []);
  assert.deepEqual(ofUser({ email: "none" }, { email: "" }), [["Email", "a", null, "none", "(empty)"]]);
});

test("a date that is written in another way is the same", () => {
  assert.deepEqual(ofUser({ dateAdded: "2020-01-01T00:00:00.000Z" }, { dateAdded: "2020-01-01T01:00:00+01:00" }), []);
});

test("access permissions: one that is not in the list is not given, and the order does not count", () => {
  const permission = (variableName: string, hasAccess: boolean | null, type: string | null = "productFamily"): AccessPermission => ({ type, variableName, name: variableName.toUpperCase(), hasAccess });
  const before = [permission("x", true), permission("y", false), permission("z", null), permission("t", true, null)];
  assert.deepEqual(ofUser({ accessPermissions: before }, { accessPermissions: [permission("t", true), permission("z", true), permission("x", true)] }), []);
  assert.deepEqual(ofUser({ accessPermissions: before }, { accessPermissions: [permission("y", true), permission("t", true)] }), [
    ["Access permission X (product family)", "a", null, "Yes", "No"],
    ["Access permission Y (product family)", "a", null, "No", "Yes"],
  ]);
});

test("added to and removed from a group, each once and only for the user; the order does not count", () => {
  const groups = [group("one"), group("two"), group("three")];
  const before = fetched([user("a", { groups: [ref("one"), ref("two")] })], groups);
  const after = fetched([user("a", { groups: [ref("three"), ref("one")] })], groups);
  const result = compare(before, after);
  assert.deepEqual(result.changes.map(short), [["Added to group", "a", "three", null, null], ["Removed from group", "a", "two", null, null]]);
  assert.equal(totalsLine(result), "2 group changes");
  assert.deepEqual(rows(after, { ...after, users: [user("a", { groups: [ref("one"), ref("three")] })] }), []);
});

test("another name of a user or group is not a membership change", () => {
  const before = fetched([user("a", { groups: [ref("one")] })], [group("one")]);
  const after = fetched([user("a", { lastName: "Smith", groups: [ref("one", "_host", "First")] })], [group("one", { name: "First" })]);
  assert.deepEqual(rows(before, after), [["Last name", "a", null, "Jones", "Smith"], ["Name", null, "one", "ONE", "First"]]);
});

test("a group whose company is not known in one fetch is the same group", () => {
  const two = { companies: [HOST, PARTNER] };
  const before = fetched([user("a", { groups: [ref("g")] })], [group("g")], two);
  const after = fetched([user("a", { groups: [ref("g", null)] })], [group("g"), group("g", { company: "partner" })], two);
  assert.deepEqual(rows(before, after), [["Group added", null, "g", null, null]]);
  assert.deepEqual(ofGroup({ company: null }, {}), []);
  const both = (groups: GroupRef[]): UsersAndGroups => fetched([user("a", { groups })], [group("g"), group("g", { company: "partner" })], two);
  assert.deepEqual(rows(both([ref("g", null), ref("g", null)]), both([ref("g", null)])), [["Removed from group", "a", "g", null, null]]);
});

test("the own site under its real login, because CPQ did not say which it was, gives no changes", () => {
  const unknownHost = { companies: [{ ...HOST, name: null }] };
  const named = fetched([user("a", { groups: [ref("g", "acme")] })], [group("g", { company: "acme" })], unknownHost);
  const known = fetched([user("a", { groups: [ref("g")] })], [group("g")]);
  assert.deepEqual(rows(named, known), []);
  assert.deepEqual(rows(known, named), []);
});

test("a group of a company that is not known counts only when both fetches have the same companies", () => {
  const extra = [group("g"), group("n", { company: null })];
  assert.deepEqual(rows(fetched([], [group("g")]), fetched([], extra)), [["Group added", null, "n", null, null]]);
  assert.deepEqual(rows(fetched([], [group("g")]), fetched([], extra, { companies: [HOST, PARTNER] })), []);
});

test("properties of a group are changes, with the words of CPQ", () => {
  assert.deepEqual(ofGroup({}, { type: { value: 1, label: "Service" }, status: INACTIVE, isReadOnly: true }), [
    ["Type", null, "g", "Sales", "Service"],
    ["Status", null, "g", "Active", "Inactive"],
    ["Read-only", null, "g", "No", "Yes"],
  ]);
});

const segment = (variableName: string, state: SegmentState | null, ...segments: AccessSegment[]): AccessSegment => ({ variableName, title: variableName.toUpperCase(), state, segments });
const access = (...segments: AccessSegment[]): Partial<CpqGroup> => ({ access: { readAt: "2027-01-01T10:00:00.000Z", segments } });

test("segments are compared only when both versions were read, and a parent is not reported for what is below it", () => {
  const before = access(segment("dev", "off", segment("bml", "off"), segment("logs", "off")), segment("data", "on"));
  const after = access(segment("data", "off"), segment("dev", "partly", segment("bml", "on"), segment("logs", "off")));
  assert.deepEqual(ofGroup(before, { access: null }), []);
  assert.deepEqual(ofGroup({ access: null }, after), []);
  assert.deepEqual(ofGroup(before, after), [["Access to DATA", null, "g", "On", "Off"], ["Access to DEV > BML", null, "g", "Off", "On"]]);
});

test("a segment that is not known, or not there, in one version is not a change", () => {
  assert.deepEqual(ofGroup(access(segment("dev", null), segment("gone", "on")), access(segment("dev", "on"), segment("new", "on"))), []);
  assert.deepEqual(ofGroup(access(segment("dev", "off")), access(segment("dev", "partly"))), [["Access to DEV", null, "g", "Off", "Partly"]]);
});

test("a change has the keys of its user and group, and says which one was removed", () => {
  const before = fetched([user("a", { groups: [ref("old")] }), user("gone", { firstName: "", lastName: "" })], [group("old")]);
  const after = fetched([user("a", { groups: [ref("new")] })], [group("new")]);
  const { changes } = compare(before, after);
  const a = { key: userKey({ company: "_host", login: "a" }), company: "_host", id: "a", name: "Jones, John", isRemoved: false };
  const old = { key: groupKey({ company: "_host", variableName: "old" }), company: "_host", id: "old", name: "OLD", isRemoved: true };
  const fresh = { key: groupKey({ company: "_host", variableName: "new" }), company: "_host", id: "new", name: "NEW", isRemoved: false };
  const gone = { key: userKey({ company: "_host", login: "gone" }), company: "_host", id: "gone", name: "gone", isRemoved: true };
  assert.deepEqual(changes.map(({ kind, user: who, group: which }) => [kind, who, which]), [
    ["userRemoved", gone, null],
    ["groupJoined", a, fresh],
    ["groupLeft", a, old],
    ["groupAdded", null, fresh],
    ["groupRemoved", null, old],
  ]);
});

test("the totals count a user with two other properties once, and write one and more", () => {
  const before = fetched([user("a"), user("b"), user("c", { groups: [ref("x"), ref("y")] })], [group("x"), group("y")]);
  const after = fetched([user("a", { jobTitle: "Boss", firstName: "Jo" }), user("b", { status: INACTIVE }), user("c"), user("d"), user("e"), user("f")], [group("x"), group("y"), group("z"), group("w")]);
  assert.equal(totalsLine(compare(before, after)), "3 added, 1 disabled, 1 changed, 2 group changes, 2 groups added");
});

test("the result is the same after it was stored as JSON", () => {
  const result = compare(fetched([user("a"), user("b")], [group("g")]), fetched([user("b", { isProxy: true, groups: [ref("g")] })]));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
});
