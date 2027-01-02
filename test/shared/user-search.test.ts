// The lists of the Users and Groups page (acceptance G, I, L and AB of the users and groups). Every person is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupKey, linkGroups, readGroup, readUser, userKey } from "../../src/shared/cpq-users.ts";
import type { CpqUser, UsersAndGroups } from "../../src/shared/cpq-users.ts";
import { directoryOf, NO_VALID_EMAIL, NOT_KNOWN } from "../../src/shared/user-directory.ts";
import type { UserDirectory } from "../../src/shared/user-directory.ts";
import * as search from "../../src/shared/user-search.ts";
import type { GroupFilters, UserFilters } from "../../src/shared/user-search.ts";
import type { UserReferences } from "../../src/shared/user-references.ts";

const NOW = Date.parse("2027-01-02T12:00:00Z");
const daysAgo = (days: number): string => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();
const coded = (value: unknown, displayValue = String(value)): object => ({ value, displayValue });
const inGroups = (...names: string[]): object => ({ items: names.map((variableName) => ({ variableName, label: variableName })) });

const user = (login: string, more: object = {}, company = "_host"): CpqUser =>
  readUser({ login, status: coded(1, "Active"), type: coded("FULL", "FullAccess"), timeZone: coded("America/Chicago", "Chicago"), email: `${login}@acme.example.com`, groups: inGroups(), lastLogin: daysAgo(1), ...more }, company)!;

const site = (users: CpqUser[], groups = ["sales", "service"]): UserDirectory => {
  const all = groups.map((variableName) => readGroup({ variableName, label: variableName.toUpperCase(), type: coded(0, "Sales"), status: coded(1, "Active"), company: { loginName: "_host" } }, null)!);
  const data: UsersAndGroups = { version: 1, fetchedAt: daysAgo(0), fetchedBy: "x", companies: [{ login: "_host", name: "Acme", isHost: true }], users: linkGroups(users, all), groups: all };
  return directoryOf(data);
};
const references = (users: [string, "used" | "possible"][] = [], groups: [string, "used" | "possible"][] = []): UserReferences => {
  const mapOf = (rows: [string, "used" | "possible"][]) => new Map(rows.map(([key, level]) => [key, [{ path: "a.bml", line: 1, level, sameNameInOtherCompany: false }]]));
  return { users: mapOf(users), groups: mapOf(groups) };
};
const context = { references: references(), now: NOW };
const shown = (directory: UserDirectory, filters: Partial<UserFilters>, sort = search.NEW_USER_VIEW.sort, known = context): string[] =>
  search.visibleUsers(directory, { filters: { ...search.NO_USER_FILTERS, ...filters }, sort }, known).map((row) => row.user.login);
const groups = (directory: UserDirectory, filters: Partial<GroupFilters>, known = context): string[] =>
  search.visibleGroups(directory, { filters: { ...search.NO_GROUP_FILTERS, ...filters }, sort: search.NEW_GROUP_VIEW.sort }, known).map((row) => row.group.variableName);

const MIXED = site([
  user("ann", { type: coded("SALES", "SalesAgent"), groups: inGroups("sales"), isUserAdminPermEnabled: true, accessPermissions: { items: [{ type: "productFamily", variableName: "pumps", name: "Pumps", hasAccess: true }] } }),
  user("bob", { email: "a@x.example.com; B@Y.example.com", timeZone: coded("Europe/Berlin", "Berlin"), enabledForSso: coded("SSO_ENABLED"), groups: inGroups("sales", "service") }),
  user("cid", { email: "b@y.example.com", status: coded(0, "Inactive"), lastLogin: "", accessPermissions: { items: [{ type: "productFamily", variableName: "pumps", name: "Pumps", hasAccess: false }] } }),
  user("dee", { email: "nothing", lastLogin: daysAgo(100), isWebServicesOnly: true }),
  user("eve", { email: undefined, groups: undefined, lastLogin: undefined, type: undefined, timeZone: coded("Europe/Berlin", "Berlin") }, "globex"),
]);

test("E-mail: a field with two addresses is marked and shares one without looking at capital letters", () => {
  assert.deepEqual(shown(MIXED, { severalEmails: true }), ["bob"]);
  assert.deepEqual(shown(MIXED, { sameEmail: true }), ["bob", "cid"]);
  const all = search.sharedAmong(MIXED, MIXED.users);
  assert.deepEqual(all.map(([address, same]) => [address, same.map(({ user: { login } }) => login)]), [["b@y.example.com", ["bob", "cid"]]]);
  assert.deepEqual(search.sharedAmong(MIXED, MIXED.users.filter(({ user: { login } }) => login === "ann")), []);
});

test("email domains: every address counts, a text without @ is no valid email, and a missing field is not known", () => {
  assert.deepEqual(shown(MIXED, { domain: "x.example.com" }), ["bob"]);
  assert.deepEqual(shown(MIXED, { domain: "y.example.com" }), ["bob", "cid"]);
  assert.deepEqual([shown(MIXED, { domain: NO_VALID_EMAIL }), shown(MIXED, { domain: NOT_KNOWN })], [["dee"], ["eve"]]);
});

test("nobody is shown as without a group when the groups are not known", () => {
  assert.deepEqual(shown(MIXED, { noGroup: true }), ["cid", "dee"]);
  const without = site([user("ann", { groups: undefined }), user("bob", { groups: undefined })]);
  assert.deepEqual(shown(without, { noGroup: true }), []);
  assert.deepEqual(groups(without, { size: "0" }), [], "and then no group is known to be empty");
  assert.equal(without.groups[0].isComplete, false);
});

test("filters work together: type, domain and time zone", () => {
  const directory = site([user("one"), user("two", { timeZone: coded("x", "Berlin") }), user("three", { type: coded("SALES", "SalesAgent") }), user("four", { email: "four@other.example.com" })]);
  const filters = { type: "FullAccess", domain: "acme.example.com", timeZone: "Chicago" };
  assert.deepEqual(shown(directory, filters), ["one"]);
  assert.deepEqual(shown(directory, { ...filters, text: "TWO" }), []);
});

test("each other filter of the users", () => {
  const cases: [Partial<UserFilters>, string[]][] = [
    [{ text: "  ANN@acme " }, ["ann"]],
    [{ group: groupKey({ company: "_host", variableName: "sales" }) }, ["ann", "bob"]],
    [{ admin: "any" }, ["ann"]],
    [{ admin: "isUserAdmin" }, ["ann"]],
    [{ admin: "none" }, []],
    [{ access: JSON.stringify(["productFamily", "pumps"]) }, ["ann"]],
    [{ company: "globex" }, ["eve"]],
    [{ sso: "SSO_ENABLED" }, ["bob"]],
    [{ sso: "NOT_ENABLED" }, []],
    [{ webServices: "yes" }, ["dee"]],
    [{ webServices: "no" }, []],
    [{ status: "no" }, ["cid"]],
    [{ lastLogin: "30" }, ["dee"]],
    [{ lastLogin: "180" }, []],
    [{ lastLogin: "never" }, ["cid"]],
  ];
  for (const [filters, logins] of cases) assert.deepEqual(shown(MIXED, filters), logins, JSON.stringify(filters));
});

test("use in BML: possible is not used, and nothing is said before the search has ended", () => {
  const [ann, bob] = MIXED.users.map(({ key }) => key);
  const known = { now: NOW, references: references([[ann, "used"], [bob, "possible"]], [[groupKey({ company: "_host", variableName: "sales" }), "used"]]) };
  assert.deepEqual([shown(MIXED, { use: "used" }, undefined, known), shown(MIXED, { use: "possible" }, undefined, known)], [["ann"], ["bob"]]);
  assert.deepEqual(groups(MIXED, { use: "none" }, known), ["service"]);
  const searching = { now: NOW, references: null };
  assert.deepEqual(shown(MIXED, { use: "none" }, undefined, searching as never), []);
  const number = search.userSummary(MIXED, searching).flatMap(({ numbers }) => numbers).find(({ label }) => label === "Used in BML");
  assert.equal(number?.count, null);
});

test("each number of the summary is the number of rows that its filter shows", () => {
  const known = { now: NOW, references: references([[MIXED.users[0].key, "used"]], [[MIXED.groups[0].key, "possible"]]) };
  const users = search.userSummary(MIXED, known).flatMap(({ numbers }) => numbers);
  for (const { label, count, filters } of users) assert.equal(shown(MIXED, filters, undefined, known).length, count, label);
  const inGroup = search.groupSummary(MIXED, known).flatMap(({ numbers }) => numbers);
  for (const { label, count, filters } of inGroup) assert.equal(groups(MIXED, filters, known).length, count, label);
  const labels = users.map(({ label, count }) => `${label} ${count}`);
  for (const text of ["All users 5", "FullAccess 3", "Active 4", "Inactive 1", "y.example.com 2", "Several emails 1", "Same email 2", "Never logged in 1", "Used in BML 1"]) assert.ok(labels.includes(text), text);
});

test("last login sorts both ways, with never as the longest ago and not known at the end", () => {
  const sort = (isDown: boolean) => shown(MIXED, {}, { column: "lastLogin", isDown });
  assert.deepEqual(sort(true), ["ann", "bob", "dee", "cid", "eve"], "newest first");
  assert.deepEqual(sort(false), ["cid", "dee", "ann", "bob", "eve"], "oldest first");
});

test("Not active lately has only active users of more than 90 days ago or never, the longest ago first", () => {
  const directory = site([user("today", { lastLogin: daysAgo(0) }), user("edge", { lastLogin: daysAgo(89) }), user("old", { lastLogin: daysAgo(91) }), user("older", { lastLogin: daysAgo(400) }), user("never", { lastLogin: "" }), user("unknown", { lastLogin: undefined }), user("gone", { lastLogin: "", status: coded(0) }), user("unclear", { lastLogin: "", status: undefined })]);
  assert.deepEqual(shown(directory, search.NOT_ACTIVE_LATELY, { column: "lastLogin", isDown: false }), ["never", "older", "old"]);
});

test("the two buttons set exactly their filters, count what they show, and a second click takes them away (70)", () => {
  const start = { filters: { ...search.NO_USER_FILTERS, type: "SalesAgent", text: "x" }, sort: { column: "email", isDown: true } } as const;
  const lately = search.withActivity(start, "notLately");
  assert.deepEqual(lately, { filters: { ...search.NO_USER_FILTERS, status: "yes", lastLogin: "90OrNever" }, sort: { column: "lastLogin", isDown: false } });
  assert.deepEqual([search.isActivityShown(lately, "notLately"), search.isActivityShown(lately, "inactive"), search.isActivityShown(start, "notLately")], [true, false, false]);
  assert.deepEqual(search.withActivity(lately, "notLately"), search.NEW_USER_VIEW);
  const inactive = search.withActivity(start, "inactive");
  assert.deepEqual(inactive, { filters: { ...search.NO_USER_FILTERS, status: "no" }, sort: start.sort });
  assert.deepEqual(search.withActivity(inactive, "inactive"), { filters: search.NO_USER_FILTERS, sort: start.sort });
  assert.deepEqual([search.activityCount(MIXED, "inactive", context), search.activityCount(MIXED, "notLately", context)], [1, 1]);
});

test("a click on a column sorts text up first, numbers and dates down first, and then the other way", () => {
  const first = search.withColumn(search.NEW_USER_VIEW, "lastLogin");
  assert.deepEqual([first.sort, search.withColumn(first, "lastLogin").sort], [{ column: "lastLogin", isDown: true }, { column: "lastLogin", isDown: false }]);
  assert.deepEqual(search.withColumn(first, "email").sort, { column: "email", isDown: false });
});

test("filters from the page are checked", () => {
  assert.deepEqual(search.parseUserFilters(null), search.NO_USER_FILTERS);
  assert.deepEqual(search.parseUserFilters({ text: 5, admin: "toString", lastLogin: "7", severalEmails: "yes", other: 1 }), search.NO_USER_FILTERS);
  assert.deepEqual(search.parseUserFilters({ text: "a", lastLogin: "90", sameEmail: true }), { ...search.NO_USER_FILTERS, text: "a", lastLogin: "90", sameEmail: true });
  assert.deepEqual(search.parseGroupFilters({ size: "21-", type: "Sales" }), { ...search.NO_GROUP_FILTERS, size: "21-", type: "Sales" });
});

test("the members of a group are its users, and a group with an unclear user is not complete", () => {
  assert.deepEqual(MIXED.groupByKey.get(groupKey({ company: "_host", variableName: "sales" }))?.members.map(({ user: { login } }) => login), ["ann", "bob"]);
  assert.equal(MIXED.userByKey.get(userKey({ company: "globex", login: "eve" }))?.groups, null);
});

test("2,500 users are filtered, sorted and counted quickly", () => {
  const many = site(Array.from({ length: 2500 }, (_, i) => user(`user${i}`, { email: `user${i}@d${i % 40}.example.com`, groups: inGroups("sales") })));
  const startedAt = performance.now();
  for (let i = 0; i < 5; i++) {
    search.userSummary(many, context);
    shown(many, { text: "user1" }, { column: "email", isDown: false });
  }
  assert.ok(performance.now() - startedAt < 2000);
});
