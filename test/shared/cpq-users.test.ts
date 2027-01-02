// Readers of CPQ's users, groups, companies and segments. The answers follow the samples in Oracle's documentation (v19),
// with made-up people at example.com.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addressesOf,
  companiesOf,
  domainOf,
  groupKey,
  hasSeveralEmails,
  hasSso,
  isActive,
  linkGroups,
  parseUsersAndGroups,
  readGroup,
  readSegments,
  readUser,
  readWholePermissions,
  sharedEmails,
  userKey,
  withGroupMembers,
  withoutNames,
} from "../../src/shared/cpq-users.ts";
import type { CpqGroup, CpqUser, UsersAndGroups } from "../../src/shared/cpq-users.ts";

const sample = {
  login: "jjones",
  firstName: "John",
  lastName: "Jones",
  jobTitle: "Sales Manager",
  email: "John.Jones@example.com",
  phone: "555-0100",
  fax: "555-0101",
  billAddress1: "1 Main Street",
  shipCity: "Chicago",
  externalSsoId: "jjones@sso",
  dateAdded: "2012-10-08T16:56:31.000Z",
  dateModified: "2024-12-16T11:18:53.000Z",
  lastLogin: "2024-08-06T19:39:01.000Z",
  isUserAdminPermEnabled: true,
  isAccessAdminPermEnabled: false,
  isApplicationAdminPermEnabled: false,
  isProxyPermEnabled: true,
  isWebServicesOnly: false,
  type: { value: "FULL_ACCESS", displayValue: "FullAccess" },
  status: { value: 1, displayValue: "Active" },
  language: { value: "en_US", displayValue: "English" },
  currency: { value: "USD", displayValue: "US Dollar" },
  timeZone: { value: "America/Chicago", displayValue: "(GMT-6:00 GMT-5:00) Chicago" },
  numberFormat: { value: 0, displayValue: "####.##" },
  dateFormat: { value: 0, displayValue: "MM/dd/yyyy h:mm a" },
  units: { value: 0, displayValue: "System Default" },
  enabledForSso: { value: "NOT_ENABLED", displayValue: "Not Enabled" },
  groups: { items: [{ label: "100k Parts", variableName: "a100kparts", type: "Sales" }] },
  accessPermissions: { items: [{ name: "Admin", variableName: "admin", hasAccess: true, type: "productFamily" }] },
};

const user = (raw: object, company = "_host"): CpqUser => {
  const read = readUser({ login: "jjones", ...raw }, company);
  assert.ok(read !== null);
  return read;
};
const group = (variableName: string, company: string | null = "_host"): CpqGroup => {
  const read = readGroup({ label: variableName.toUpperCase(), variableName, ...(company === null ? {} : { company: { loginName: company } }) }, null);
  assert.ok(read !== null);
  return read;
};

test("a user has the properties of the specification and nothing else", () => {
  assert.deepEqual(readUser(sample, "_host"), {
    company: "_host",
    login: "jjones",
    firstName: "John",
    lastName: "Jones",
    email: "John.Jones@example.com",
    jobTitle: "Sales Manager",
    externalSsoId: "jjones@sso",
    type: { value: "FULL_ACCESS", label: "FullAccess" },
    status: { value: 1, label: "Active" },
    sso: { value: "NOT_ENABLED", label: "Not Enabled" },
    language: { value: "en_US", label: "English" },
    currency: { value: "USD", label: "US Dollar" },
    timeZone: { value: "America/Chicago", label: "(GMT-6:00 GMT-5:00) Chicago" },
    numberFormat: { value: 0, label: "####.##" },
    dateFormat: { value: 0, label: "MM/dd/yyyy h:mm a" },
    units: { value: 0, label: "System Default" },
    isUserAdmin: true,
    isAccessAdmin: false,
    isApplicationAdmin: false,
    isProxy: true,
    isWebServicesOnly: false,
    dateAdded: "2012-10-08T16:56:31.000Z",
    dateModified: "2024-12-16T11:18:53.000Z",
    lastLogin: { at: "2024-08-06T19:39:01.000Z" },
    groups: [{ company: null, variableName: "a100kparts", name: "100k Parts" }],
    accessPermissions: [{ type: "productFamily", variableName: "admin", name: "Admin", hasAccess: true }],
  });
});

test("phone, fax and addresses are not in what is stored (P)", () => {
  assert.doesNotMatch(JSON.stringify(user(sample)), /555-|Main Street|Chicago"?,"ship|phone|fax|bill|ship/i);
});

test("a value that CPQ did not send is not known, never empty or no", () => {
  const { company, login, ...rest } = user({});
  assert.deepEqual([company, login], ["_host", "jjones"]);
  assert.deepEqual([...new Set(Object.values(rest))], [null]);
  assert.equal(isActive(user({})), null);
  assert.equal(hasSso(user({})), null);
});

test("an empty value that CPQ did send is empty, and an empty last login is never", () => {
  const read = user({ jobTitle: "", externalSsoId: null, lastLogin: "", isProxyPermEnabled: null });
  assert.deepEqual([read.jobTitle, read.externalSsoId, read.lastLogin, read.isProxy], ["", "", "never", null]);
  assert.equal(user({ lastLogin: "soon" }).lastLogin, null);
});

test("the last name is also read as Oracle's sample writes it", () => {
  assert.equal(user({ lastname: "Jones" }).lastName, "Jones");
});

test("a user without a login cannot be read", () => {
  for (const raw of [null, "jjones", {}, { login: " " }]) assert.equal(readUser(raw, "_host"), null);
});

test("without an answer for groups the memberships are not known; an empty list is no group (G)", () => {
  const groups = (value: unknown): unknown => user({ groups: value }).groups;
  assert.equal(groups(undefined), null);
  assert.equal(groups({}), null);
  assert.equal(groups({ links: [{ rel: "child", href: "https://acme.example.com" }] }), null);
  assert.equal(groups({ items: [{ variableName: "a" }], hasMore: true }), null);
  assert.equal(groups({ items: [{ label: "No name" }] }), null);
  assert.deepEqual(groups({ items: [] }), []);
});

test("only status 1 is active; another status is not, and one without a number is not known", () => {
  const active = (status: unknown): boolean | null => isActive(user({ status }));
  assert.equal(active({ value: 1, displayValue: "Aktiv" }), true);
  assert.equal(active({ value: "1" }), true);
  assert.equal(active({ value: 0, displayValue: "Inactive" }), false);
  assert.equal(active({ value: 7 }), false);
  assert.equal(active({ displayValue: "Active" }), null);
});

test("SSO is known only for the two values that Oracle documents", () => {
  const sso = (value: string): boolean | null => hasSso(user({ enabledForSso: { value } }));
  assert.deepEqual([sso("SSO_ENABLED"), sso("NOT_ENABLED"), sso("OTHER")], [true, false, null]);
});

test("a group is read from the sample of Oracle, and the type also as a plain word", () => {
  const raw = { label: "100k Parts", variableName: "a100kparts", company: { name: "acme", loginName: "_host" }, status: { value: 1, displayValue: "Active" }, type: { value: 0, displayValue: "Sales" }, readOnly: false };
  const expected = { company: "_host", variableName: "a100kparts", name: "100k Parts", type: { value: 0, label: "Sales" }, status: { value: 1, label: "Active" }, isReadOnly: false, access: null };
  assert.deepEqual(readGroup(raw, null), expected);
  assert.deepEqual(readGroup({ ...raw, type: "Sales" }, null)?.type, { value: null, label: "Sales" });
  assert.deepEqual(readGroup({ variableName: "a" }, null), { company: null, variableName: "a", name: null, type: null, status: null, isReadOnly: null, access: null });
  assert.equal(readGroup({ label: "No variable name" }, null), null);
});

test("the login of the host company is the same company as _host", () => {
  const read = (company: object, host: string | null): string | null | undefined => readGroup({ variableName: "a", company }, host)?.company;
  assert.equal(read({ loginName: "acme" }, "acme"), "_host");
  assert.equal(read({ loginName: "partner" }, "acme"), "partner");
  assert.equal(read({ value: "_host", displayValue: "acme" }, null), "_host");
});

test("the own site is always the first company; which of the others it is can be unknown", () => {
  const items = [{ login: "partner", name: "Partner" }, { login: "acme", name: "Acme Inc" }];
  assert.deepEqual(companiesOf(items, { login: "acme", name: "Acme Inc" }), [
    { login: "_host", name: "Acme Inc", isHost: true },
    { login: "partner", name: "Partner", isHost: false },
  ]);
  assert.deepEqual(companiesOf(items, null).map(({ login, isHost }) => [login, isHost]), [["_host", true], ["partner", null], ["acme", null]]);
});

test("users and groups are told apart by company and name, whatever signs these have", () => {
  assert.notEqual(userKey({ company: "a", login: 'b","c' }), userKey({ company: 'a","b', login: "c" }));
  assert.notEqual(groupKey({ company: "a", variableName: "g" }), groupKey({ company: "b", variableName: "g" }));
  assert.notEqual(groupKey({ company: null, variableName: "g" }), groupKey({ company: "null", variableName: "g" }));
});

test("segments are on, partly on or off by their status", () => {
  const raw = { items: [{ variableName: "_dev", title: "Developer Tools", status: 1, checked: false, segments: { items: [{ variableName: "_bml", title: "BML Library", status: 2 }, { variableName: "_logs", status: 0 }] } }] };
  assert.deepEqual(readSegments(raw.items), [
    { variableName: "_dev", title: "Developer Tools", state: "partly", segments: [{ variableName: "_bml", title: "BML Library", state: "on", segments: [] }, { variableName: "_logs", title: null, state: "off", segments: [] }] },
  ]);
  assert.equal(readSegments([{ title: "No variable name" }]), null);
});

test("without a status a segment follows its box, unless the boxes below it say something else", () => {
  const state = (checked: unknown, ...below: boolean[]): string | null | undefined => readSegments([{ variableName: "a", checked, segments: { items: below.map((one) => ({ variableName: "b", checked: one })) } }])?.[0].state;
  assert.deepEqual([state(true), state(false), state(undefined)], ["on", "off", null]);
  assert.deepEqual([state(true, true), state(false, false)], ["on", "off"]);
  // Oracle's sample has a parent without a tick above boxes that all have one.
  assert.deepEqual([state(false, true, true), state(true, false)], [null, null]);
});

test("emails are split, without capital letters, outer spaces and repeats", () => {
  assert.deepEqual(addressesOf(" A@x.com;b@X.com, c@y.com|d@y.com  e@z.com ; a@x.com"), ["a@x.com", "b@x.com", "c@y.com", "d@y.com", "e@z.com"]);
  assert.deepEqual(addressesOf("no email"), []);
  assert.deepEqual(addressesOf("john@"), []);
  assert.deepEqual(addressesOf(null), []);
  assert.equal(domainOf('"a@b"@Example.COM'), "example.com");
  assert.equal(domainOf("none"), null);
});

test("a@x.com; B@X.com is several emails and shares an address with b@x.com (I)", () => {
  const both = user({ login: "both", email: "a@x.com; B@X.com" });
  const other = user({ login: "other", email: "b@x.com" });
  const words = user({ login: "words", email: "not given" });
  assert.deepEqual([both, other, words, user({})].map(hasSeveralEmails), [true, false, false, false]);
  assert.deepEqual([...sharedEmails([both, other, words, user({ login: "more", email: "not given" })])], [["b@x.com", [both, other]]]);
});

test("the company of a group of a user is filled in only when one group has that name", () => {
  const member = user({ groups: { items: [{ variableName: "one" }, { variableName: "two" }, { variableName: "gone" }] } });
  const [linked] = linkGroups([member], [group("one", "partner"), group("two"), group("two", "partner")]);
  assert.deepEqual(linked.groups?.map(({ company }) => company), ["partner", null, null]);
  assert.equal(linkGroups([user({})], [group("one")])[0].groups, null);
});

test("members of groups fill only memberships that are not known", () => {
  const known = user({ login: "known", groups: { items: [] } });
  const [a, b, c] = withGroupMembers([user({ login: "a" }), user({ login: "b" }), known], [{ group: group("one"), logins: ["a", "known", "stranger"] }], { everyCompany: true });
  assert.deepEqual(a.groups, [{ company: "_host", variableName: "one", name: "ONE" }]);
  assert.deepEqual(b.groups, []);
  assert.deepEqual(c.groups, []);
});

test("a login in a group that can be another person's stays not known", () => {
  const same = [user({ login: "a" }), user({ login: "a" }, "partner"), user({ login: "b" })];
  const members = [{ group: group("one"), logins: ["a"] }];
  assert.deepEqual(withGroupMembers(same, members, { everyCompany: true }).map(({ groups }) => groups), [null, null, []]);
  assert.deepEqual(withGroupMembers([same[0], same[2]], members, { everyCompany: false }).map(({ groups }) => groups), [null, []]);
});

test("the stored data is read back, and a damaged or newer file is not", () => {
  const data: UsersAndGroups = { version: 1, fetchedAt: "2027-01-02T10:00:00.000Z", fetchedBy: "admin", companies: [{ login: "_host", name: null, isHost: true }], users: [user(sample)], groups: [group("one")] };
  assert.deepEqual(parseUsersAndGroups(JSON.stringify(data)), data);
  const damaged = ["{", "null", JSON.stringify({ ...data, version: 2 }), JSON.stringify({ ...data, users: [{ login: "a" }] }), JSON.stringify({ ...data, groups: {} })];
  for (const text of damaged) assert.equal(parseUsersAndGroups(text), null);
});

test("an address for the log has no company, group or login", () => {
  const base = "https://acme.example.com/cpq/rest/v19";
  assert.equal(withoutNames(`${base}/companies/partner/users/john%40example.com/groups?limit=1000`), `${base}/companies/…/users/…/groups?limit=1000`);
  assert.equal(withoutNames(`${base}/companies/_host/groups/sales/segments`), `${base}/companies/…/groups/…/segments`);
  assert.equal(withoutNames(`${base}/companies?limit=1`), `${base}/companies?limit=1`);
  assert.equal(withoutNames(`${base}/datatables/users/fields?offset=0`), `${base}/datatables/users/fields?offset=0`);
});

test("an expanded list with fewer rows than CPQ counts is not known", () => {
  const read = (list: object): unknown => readUser({ login: "a", groups: list, accessPermissions: list }, "_host");
  const rows = [{ variableName: "x" }];
  for (const list of [{ items: rows, totalResults: 2 }, { items: rows, hasMore: true }]) {
    const user = read(list) as CpqUser;
    assert.deepEqual([user.groups, user.accessPermissions], [null, null]);
  }
  assert.equal((read({ items: rows, totalResults: 1 }) as CpqUser).groups?.length, 1);
});

test("a list of access permissions is whole only when CPQ says so", () => {
  const items = [{ variableName: "x", type: "productFamily", hasAccess: true }];
  assert.equal(readWholePermissions({ items, hasMore: false })?.length, 1);
  assert.equal(readWholePermissions({ items, totalResults: 1 })?.length, 1);
  for (const raw of [{ items }, { items, hasMore: true }, { items, totalResults: 2 }, { items, hasMore: false, totalResults: 2 }, null, { hasMore: false }]) assert.equal(readWholePermissions(raw), null);
});
