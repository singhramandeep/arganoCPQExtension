// What the step Get Users and Groups decides without CPQ: which companies, what stays from the fetch before, and what is read back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { companiesToRead, typedCompanies } from "../../src/shared/users-step.ts";
import type { CompanyList } from "../../src/shared/users-step.ts";
import { changesBetween, readUserChanges } from "../../src/shared/user-changes.ts";
import { isSameSite, parseUsersAndGroups, readUser, siteIdOf, withKeptAccess } from "../../src/shared/cpq-users.ts";
import type { CpqCompany, CpqGroup, CpqUser, UsersAndGroups } from "../../src/shared/cpq-users.ts";

const HOST: CpqCompany = { login: "_host", name: "Acme", isHost: true };
const PARTNER: CpqCompany = { login: "globex", name: "Globex", isHost: false };
const access = { readAt: "2026-12-01T10:00:00.000Z", segments: [] };
const group = (variableName: string, more: Partial<CpqGroup> = {}): CpqGroup => ({ company: "_host", variableName, name: null, type: null, status: null, isReadOnly: null, access: null, ...more });
const person = (login: string): CpqUser => readUser({ login }, "_host")!;
const fetched = (more: Partial<UsersAndGroups> = {}): UsersAndGroups => ({ version: 1, fetchedAt: "2027-01-01T10:00:00.000Z", fetchedBy: "admin", site: "https://acme.example.com", companies: [HOST], users: [], groups: [], ...more });
const listed = (...companies: CpqCompany[]): CompanyList => ({ companies, hostLogin: "acmehost", refusedWith: null });

test("the same site is known by its address, whatever path, case or REST version is in the settings", () => {
  assert.equal(siteIdOf("https://ACME.example.com/"), "https://acme.example.com");
  assert.equal(siteIdOf("https://acme.example.com/commerce?x=1"), "https://acme.example.com");
  assert.notEqual(siteIdOf("https://acme2.example.com"), siteIdOf("https://acme.example.com"));
});

test("data of another site is never compared; data without a site is", () => {
  const after = fetched({ users: [person("b")] });
  assert.equal(changesBetween(fetched({ site: "https://old.example.com", users: [person("a")] }), after), null);
  assert.equal(changesBetween(fetched({ site: undefined, users: [person("a")] }), after)?.changes.length, 2);
  assert.equal(isSameSite(null, after), true);
});

test("a new fetch keeps the segments that were read, with their date, but not those of another site or company", () => {
  const before = fetched({ groups: [group("sales", { access }), group("gone", { access }), group("both", { company: "globex", access })] });
  const after = fetched({ groups: [group("sales"), group("new"), group("both")] });
  assert.deepEqual(withKeptAccess(before, after).groups.map((one) => one.access), [access, null, null]);
  assert.deepEqual(withKeptAccess({ ...before, site: "https://old.example.com" }, after), after);
  assert.deepEqual(withKeptAccess(null, after), after);
});

test("the site is read back, and a file from before it is still good", () => {
  assert.equal(parseUsersAndGroups(JSON.stringify(fetched()))?.site, "https://acme.example.com");
  assert.ok(parseUsersAndGroups(JSON.stringify(fetched({ site: undefined }))) !== null);
  assert.equal(parseUsersAndGroups(JSON.stringify({ ...fetched(), site: 7 })), null);
});

test("a stored summary of changes is read back, and one that is not whole is not", () => {
  const summary = changesBetween(fetched({ users: [person("a")] }), fetched({ users: [person("b")], groups: [group("sales")] }));
  assert.ok(summary !== null && summary.changes.length === 3);
  const stored = (): any => JSON.parse(JSON.stringify(summary));
  assert.deepEqual(readUserChanges(stored()), summary);
  const broken: ((raw: any) => void)[] = [
    (raw) => delete raw.from,
    (raw) => (raw.to = "yesterday"),
    (raw) => (raw.isOtherLogin = "no"),
    (raw) => (raw.changes = {}),
    (raw) => (raw.changes[0].kind = "userPromoted"),
    (raw) => (raw.changes[0].before = 1),
    (raw) => delete raw.changes[0].user.isRemoved,
    (raw) => (raw.changes[0].user = null),
  ];
  for (const damage of broken) {
    const raw = stored();
    damage(raw);
    assert.equal(readUserChanges(raw), null, String(damage));
  }
  for (const raw of [null, "1 added", []]) assert.equal(readUserChanges(raw), null);
});

test("only the chosen companies are read; a company that is gone is left out, and none at all is an error", () => {
  const list = listed(HOST, PARTNER);
  assert.deepEqual(companiesToRead(list, ["_host"]), { companies: [HOST], everyCompany: false });
  assert.deepEqual(companiesToRead(list, ["globex", "_host", "old"]), { companies: [HOST, PARTNER], everyCompany: true });
  assert.throws(() => companiesToRead(list, ["old"]), /choose the companies again/i);
});

test("typed companies are read with the own site, once, also when its real login was typed", () => {
  const refused: CompanyList = { companies: [HOST], hostLogin: "acmehost", refusedWith: 403 };
  assert.deepEqual(companiesToRead(refused, ["_host", "globex", "acmehost"]), { companies: [HOST, { login: "globex", name: null, isHost: false }], everyCompany: false });
  const unknownHost: CompanyList = { companies: [{ ...HOST, name: null }], hostLogin: null, refusedWith: 403 };
  assert.deepEqual(companiesToRead(unknownHost, ["globex"]).companies[1], { login: "globex", name: null, isHost: null });
});

test("typed login names are split at commas and semicolons", () => {
  assert.deepEqual(typedCompanies(" globex, initech;globex ;; "), ["_host", "globex", "initech"]);
  assert.deepEqual(typedCompanies(""), ["_host"]);
});
