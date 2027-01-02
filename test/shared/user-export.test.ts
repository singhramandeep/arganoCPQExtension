// What the exported files of the Users and Groups page hold (decision 42 of the users and groups). Every person is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkGroups, readGroup, readUser } from "../../src/shared/cpq-users.ts";
import type { CpqGroup, UsersAndGroups } from "../../src/shared/cpq-users.ts";
import type { UserChange, UserChanges } from "../../src/shared/user-changes.ts";
import { directoryOf } from "../../src/shared/user-directory.ts";
import type { UserDirectory } from "../../src/shared/user-directory.ts";
import { changesTable, exportBytes, exportFileName, groupsTable, usersTable } from "../../src/shared/user-export.ts";
import type { ExportTable } from "../../src/shared/user-export.ts";
import { extractZip } from "../../src/shared/zip.ts";

const coded = (value: unknown, displayValue: string): object => ({ value, displayValue });
const SALES = { ...readGroup({ variableName: "salesEast", label: "Sales East", type: coded(0, "Sales"), status: coded(1, "Active"), readOnly: false, company: { loginName: "_host" } }, null)! };

function site(people: object[], groups: CpqGroup[] = [SALES]): UserDirectory {
  const users = linkGroups(people.map((raw) => readUser(raw, "_host")!), groups);
  const data: UsersAndGroups = { version: 1, fetchedAt: "2027-01-01T10:00:00.000Z", fetchedBy: "x", companies: [{ login: "_host", name: "Acme", isHost: true }], users, groups };
  return directoryOf(data);
}
/** The cells of a row by their title. */
const cells = ([head, ...rows]: ExportTable, at = 0): Record<string, string> => Object.fromEntries(head.map((title, i) => [title, rows[at][i]]));

const ANN = {
  login: "ann", firstName: "Ann", lastName: "Jones", email: "ann@acme.example.com; a.jones@acme.example.com", jobTitle: "", type: coded("FULL", "FullAccess"), status: coded(1, "Active"),
  isUserAdminPermEnabled: false, isProxyPermEnabled: true, lastLogin: "",
  groups: { items: [{ variableName: "salesEast", label: "Sales East" }, { variableName: "old", label: "Old" }] },
  accessPermissions: { items: [{ type: "productFamily", variableName: "pumps", name: "Pumps", hasAccess: true }, { type: null, variableName: "x", name: null }] },
};

test("a user has every stored property, with the groups by name", () => {
  const directory = site([ANN]);
  const row = cells(usersTable(directory, directory.users));
  assert.deepEqual(Object.keys(row), [
    "Name", "Login", "First name", "Last name", "Email", "Job title", "Company", "Type", "Date added", "Status", "Date modified", "Last login",
    "User admin", "Access admin", "Application administrator", "Proxy", "SSO", "External SSO ID", "Web services only",
    "Language", "Currency", "Time zone", "Number format", "Date format", "Units", "Groups", "Access permissions",
  ]);
  assert.deepEqual([row.Name, row.Login, row.Email, row.Company, row.Type, row.Status], ["Jones, Ann", "ann", ANN.email, "Acme", "FullAccess", "Active"]);
  assert.equal(row.Groups, "Sales East (salesEast) | Old (old)");
  assert.equal(row["Access permissions"], "Pumps (product family): Yes | x: Not known");
});

test("not known, empty, no and never are four different things", () => {
  const directory = site([ANN, { login: "bob", groups: { items: [] } }]);
  const table = usersTable(directory, ["ann", "bob"].map((login) => directory.users.find(({ user }) => user.login === login)!));
  const [ann, bob] = [cells(table), cells(table, 1)];
  assert.deepEqual([ann["Job title"], ann["User admin"], ann["Access admin"], ann["Last login"]], ["(empty)", "No", "Not known", "Never"]);
  assert.deepEqual([bob["Job title"], bob["User admin"], bob["Last login"], bob.Groups, bob["Access permissions"]], ["Not known", "Not known", "Not known", "(empty)", "Not known"]);
  const without = site([{ login: "cid" }]);
  assert.equal(cells(usersTable(without, without.users)).Groups, "Not known");
});

test("a group has its properties, its number of users, its use in BML and its access", () => {
  const segment = (variableName: string, state: "on" | "off" | null) => ({ variableName, title: variableName.toUpperCase(), state, segments: [] });
  const open = { ...SALES, access: { readAt: "2027-01-01T10:00:00.000Z", segments: [segment("tables", "on"), segment("files", "off"), segment("logs", null)] } };
  const directory = site([ANN], [open]);
  const references = { users: new Map(), groups: new Map([[directory.groups[0].key, [{ path: "a.bml", line: 1, level: "used" as const, sameNameInOtherCompany: false }]]]) };
  const row = cells(groupsTable(directory, directory.groups, references));
  assert.match(row["Access read on"], /^2027-01-01 /);
  assert.deepEqual({ ...row, "Access read on": "" }, {
    Name: "Sales East", "Variable name": "salesEast", Company: "Acme", Type: "Sales", Status: "Active", "Read-only": "No", Users: "1", "Used in BML": "Used in BML",
    "Access read on": "", "Access that is on or partly on": "TABLES (tables): On | LOGS (logs): Not known",
  });
});

test("what is not known about a group is written as that", () => {
  const directory = site([{ login: "bob" }], [{ ...SALES, name: null, isReadOnly: null }]);
  const row = cells(groupsTable(directory, directory.groups, null));
  assert.deepEqual([row.Name, row["Read-only"], row.Users, row["Used in BML"], row["Access read on"], row["Access that is on or partly on"]], ["Not known", "Not known", "at least 0", "Not known", "Not known", "Not known"]);
});

const item = (id: string, name: string, isRemoved = false) => ({ key: id, company: "_host", id, name, isRemoved });
const change = (more: Partial<UserChange>): UserChange => ({ kind: "userChanged", user: null, group: null, what: "", before: null, after: null, ...more });
const summary = (isOtherLogin: boolean, ...changes: UserChange[]): UserChanges => ({ from: "2027-01-01T10:00:00.000Z", to: "2027-01-02T10:00:00.000Z", isOtherLogin, changes });

test("a summary has each change with its old and new value, and says what was removed", () => {
  const table = changesTable(site([]), summary(false,
    change({ what: "First name", user: item("ann", "Jones, Ann"), before: "Anna", after: "Ann" }),
    change({ kind: "groupLeft", what: "Removed from group", user: item("ann", "Jones, Ann"), group: item("old", "Old", true) })));
  assert.equal(table.length, 3);
  const [first, second] = [cells(table), cells(table, 1)];
  assert.deepEqual([first.Change, first.User, first.Login, first.Company, first.Group, first.Before, first.After], ["First name", "Jones, Ann", "ann", "Acme", "", "Anna", "Ann"]);
  assert.deepEqual([second.Group, second["Group variable name"], second.Before, second.After], ["Old (removed)", "old", "", ""]);
  assert.match(first["Compared from"], /^2027-01-01 /);
  assert.match(first["Compared to"], /^2027-01-02 /);
});

test("a summary of two logins starts with the warning", () => {
  const table = changesTable(site([]), summary(true, change({ what: "User added", user: item("ann", "Jones, Ann") })));
  assert.match(table[1][0], /^Warning: This fetch used another CPQ login/);
  assert.equal(table[1].length, table[0].length);
  assert.equal(table.length, 3);
});

test("a name that looks like a formula or a tag is plain text in both files", () => {
  const directory = site([{ login: "=1+1", firstName: "<b>", lastName: " @x", email: "+1", groups: { items: [{ variableName: "-1", label: "=2" }] } }]);
  const table = usersTable(directory, directory.users);
  const csv = new TextDecoder("utf-8", { ignoreBOM: true }).decode(exportBytes(table, "csv", "Users"));
  assert.match(csv, /"'=1\+1"/);
  assert.match(csv, /"'=2 \(-1\)"/);
  assert.match(csv, /"<b>"/);
  assert.doesNotMatch(csv, /(^|,|\n|\uFEFF)"\s*[=+\-@]/);
  const sheet = new TextDecoder().decode(extractZip(exportBytes(table, "xlsx", "Users")).find(({ path }) => path.endsWith("sheet1.xml"))!.data);
  assert.match(sheet, />'=1\+1<\/t>/);
  assert.match(sheet, /&lt;b&gt;/);
  assert.doesNotMatch(sheet, /<f>|<t[^>]*>\s*[=+\-@]/);
});

test("a formula after a semicolon is text in the CSV, and the workbook keeps the value", () => {
  const table = [["Name"], ["x;=1+1"]];
  assert.match(new TextDecoder().decode(exportBytes(table, "csv", "Users")), /"x;'=1\+1"/);
  const sheet = extractZip(exportBytes(table, "xlsx", "Users")).find(({ path }) => path.endsWith("sheet1.xml"))!;
  assert.match(new TextDecoder().decode(sheet.data), /<t>x;=1\+1<\/t>/);
});

test("a text that is longer than Excel can open is cut there, and says so; the CSV has all of it", () => {
  const table = [["Groups"], ["x".repeat(40_000)]];
  const sheet = new TextDecoder().decode(extractZip(exportBytes(table, "xlsx", "Users")).find(({ path }) => path.endsWith("sheet1.xml"))!.data);
  const text = /<t>(x[^<]*)<\/t>/.exec(sheet)![1];
  assert.ok(text.length <= 32_767 && text.endsWith("(cut here: the CSV file has all of it)"), String(text.length));
  assert.equal(exportBytes(table, "csv", "Users").length > 40_000, true);
});

test("the name of the file has the place, what it holds and its date, and nothing that a file name cannot have", () => {
  assert.match(exportFileName("Acme / DEV", "users", "2027-01-01T10:00:00.000Z", "xlsx"), /^Acme - DEV users 2027-01-01 \d\d-\d\d\.xlsx$/);
  assert.match(exportFileName('A/B: "x" / DEV', "changes", "2027-01-01T10:00:00.000Z", "csv"), /^A-B- -x- - DEV changes 2027-01-01 \d\d-\d\d\.csv$/);
});
