// Which scripts name a user group or a CPQ user (acceptance J of the users and groups).
import { test } from "node:test";
import assert from "node:assert/strict";
import { atOnce } from "../../src/shared/breathe.ts";
import { groupKey, readGroup, readUser, userKey } from "../../src/shared/cpq-users.ts";
import type { CpqGroup, CpqUser } from "../../src/shared/cpq-users.ts";
import { userReferencesWork } from "../../src/shared/user-references.ts";
import type { UserReferences } from "../../src/shared/user-references.ts";

const group = (variableName: string, company = "_host"): CpqGroup => readGroup({ variableName, company: { loginName: company } }, null)!;
const user = (login: string, email = "", company = "_host"): CpqUser => readUser({ login, email }, company)!;
const SALES = group("sales");
const JONES = user("jjones", "John.Jones@example.com");

const search = (scripts: Record<string, string>, { groups = [SALES], users = [JONES] }: { groups?: CpqGroup[]; users?: CpqUser[] } = {}): UserReferences =>
  atOnce(userReferencesWork({ groups, users }, Object.entries(scripts).map(([path, code]) => ({ path, code }))));
const ofGroup = (found: UserReferences, one = SALES): unknown[] => (found.groups.get(groupKey(one)) ?? []).map((r) => [r.path, r.line, r.level]);
const ofUser = (found: UserReferences, one = JONES): unknown[] => (found.users.get(userKey(one)) ?? []).map((r) => [r.path, r.line, r.level]);

test("a group is Used in a script that reads the groups, Possible in another, and nothing in a comment", () => {
  const found = search({
    "a.bml": 'x = 1;\nif (find(_system_user_groups, "sales") <> -1) {\n  return "yes";\n}\nreturn "";',
    "b.bml": 'return "sales";',
    "c.bml": '// "sales"\n/* "sales" */\nreturn _system_user_groups;',
  });
  assert.deepEqual(ofGroup(found), [["a.bml", 2, "used"], ["b.bml", 1, "possible"]]);
});

test("the name of the variable in a comment or as text does not make a group Used", () => {
  const found = search({ "a.bml": '// _system_user_groups\nprint "_system_user_groups";\nreturn "sales";' });
  assert.deepEqual(ofGroup(found), [["a.bml", 3, "possible"]]);
});

test("a login is Used only with the login of the user, and a full email is Used anywhere", () => {
  const found = search({
    "a.bml": 'return _system_user_login == "jjones";',
    "b.bml": 'x = _system_user_groups;\nreturn "jjones";',
    "c.bml": 'return "JOHN.jones@Example.com";',
  });
  assert.deepEqual(ofUser(found), [["a.bml", 1, "used"], ["b.bml", 2, "possible"], ["c.bml", 1, "used"]]);
});

test("names and logins are compared exactly, and a part of a word or of an email is no match", () => {
  const found = search({ "a.bml": 'x = "Sales";\ny = "salesTeam";\nz = "the sales team";\nu = "JJones";\nv = "jones@example.com";\nw = sales + jjones;\nreturn "";' });
  assert.deepEqual([ofGroup(found), ofUser(found)], [[], []]);
});

test("a whole part of a literal that is split at a separator counts, once per line", () => {
  for (const separator of ["+", ",", ";", "|", "~", ", "]) {
    const found = search({ "a.bml": `x = "";\nreturn "admin${separator}sales${separator}jjones${separator}sales";` });
    assert.deepEqual([ofGroup(found), ofUser(found)], [[["a.bml", 2, "possible"]], [["a.bml", 2, "possible"]]], separator);
  }
});

test("an email with a plus is found alone and in a list", () => {
  const plus = user("plus", "plus+cpq@example.com");
  const found = search({ "a.bml": 'x = "plus+cpq@example.com";\nreturn "a@example.com;plus+cpq@example.com";' }, { users: [plus] });
  assert.deepEqual(ofUser(found, plus), [["a.bml", 1, "used"], ["a.bml", 2, "used"]]);
});

test("a whole email is never split at a plus, and other parts of the literal still are", () => {
  const [plain, plus] = [user("plain", "cpq@example.com"), user("plus", "x+cpq@example.com")];
  const found = search({ "a.bml": 'x = "x+cpq@example.com";\ny = "a@example.com;x+cpq@example.com";\nreturn "cpq@example.com+sales+x+cpq@example.com";' }, { users: [plain, plus, user("x")] });
  assert.deepEqual(ofUser(found, plain), [["a.bml", 3, "used"]]);
  assert.deepEqual(ofUser(found, user("x")), [], "the start of an email is no login");
  assert.deepEqual(ofUser(found, plus).slice(0, 2), [["a.bml", 1, "used"], ["a.bml", 2, "used"]]);
  assert.deepEqual(ofGroup(search({ "a.bml": 'return "cpq@example.com+sales";' })), [["a.bml", 1, "possible"]]);
});

test("each address of a user counts, and users who share one all get the reference", () => {
  const first = user("first", "one@example.com; shared@example.com");
  const second = user("second", "Shared@example.com");
  const found = search({ "a.bml": 'x = "one@example.com";\nreturn "shared@example.com";' }, { users: [first, second] });
  assert.deepEqual([ofUser(found, first), ofUser(found, second)], [[["a.bml", 1, "used"], ["a.bml", 2, "used"]], [["a.bml", 2, "used"]]]);
});

test("a login that is also the email gives one reference, with the higher level", () => {
  const same = user("same@example.com", "same@example.com");
  assert.deepEqual(ofUser(search({ "a.bml": 'return "same@example.com";' }, { users: [same] }), same), [["a.bml", 1, "used"]]);
});

test("two companies with the same name both get the reference, and only groups get the mark", () => {
  const partner = group("sales", "acmePartner");
  const other = group("admin");
  const twin = user("jjones", "", "acmePartner");
  const found = search({ "a.bml": 'x = "admin";\ny = "john.jones@example.com";\nreturn "sales,jjones";' }, { groups: [SALES, partner, other], users: [JONES, twin] });
  const marks = (key: string, list: UserReferences["groups"]): unknown[] => (list.get(key) ?? []).map((r) => [r.line, r.sameNameInOtherCompany]);
  assert.deepEqual([SALES, partner, other].map((g) => marks(groupKey(g), found.groups)), [[[3, true]], [[3, true]], [[1, false]]]);
  assert.deepEqual(marks(userKey(JONES), found.users), [[2, false], [3, false]]);
  assert.deepEqual(marks(userKey(twin), found.users), [[3, false]]);
});

test("references come by script and line, and names such as 'constructor' are only names", () => {
  const found = search({ "b.bml": 'x = "sales";\nreturn "sales";', "a.bml": 'x = "constructor";\nreturn "sales";' });
  assert.deepEqual(ofGroup(found), [["a.bml", 2, "possible"], ["b.bml", 1, "possible"], ["b.bml", 2, "possible"]]);
});

test("the search can pause before every script", () => {
  const work = userReferencesWork({ groups: [SALES], users: [] }, [{ path: "a.bml", code: 'return "sales";' }, { path: "b.bml", code: "return 1;" }]);
  assert.deepEqual([work.next().done, work.next().done, work.next().done], [false, false, true]);
});
