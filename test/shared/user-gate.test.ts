// Whether a change of a CPQ user is allowed: the mode, production and the own login (R, Z).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ownLoginOf, ownLoginWarning, userChangeRefusal } from "../../src/shared/user-gate.ts";
import type { UserAction } from "../../src/shared/user-gate.ts";

const ACTIONS: UserAction[] = ["edit", "removeUserAdmin", "create", "resetPassword", "inactivate", "activate"];
const LOCKS_OUT: UserAction[] = ["removeUserAdmin", "resetPassword", "inactivate"];
const allowed = { environment: { type: "non-prod", mode: "read-write" }, allowsProduction: false, own: "no" } as const;
const refused = (question: object): string[] => ACTIONS.filter((action) => userChangeRefusal({ ...allowed, ...question, action }) !== null);

test("a read-only environment refuses every change, also when production is allowed (R)", () => {
  assert.deepEqual(refused({ environment: { type: "non-prod", mode: "read-only" } }), ACTIONS);
  assert.deepEqual(refused({ environment: { type: "prod", mode: "read-only" }, allowsProduction: true }), ACTIONS);
  assert.equal(userChangeRefusal({ ...allowed, environment: { type: "prod", mode: "read-only" }, action: "edit" })?.reason, "environmentReadOnly");
});

test("production refuses every change until the setting is on, and the message names the setting (R)", () => {
  assert.deepEqual(refused({ environment: { type: "prod" } }), ACTIONS);
  assert.deepEqual(refused({ environment: { type: "a type of a newer version" } }), ACTIONS);
  assert.deepEqual(refused({ environment: { type: "prod" }, allowsProduction: true }), []);
  assert.match(userChangeRefusal({ ...allowed, environment: { type: "prod" }, action: "edit" })?.text ?? "", /argano\.bml\.users\.allowProduction/);
});

test("the own login cannot be inactivated, get a new password or lose user admin, and the rest is allowed (Z)", () => {
  assert.deepEqual(refused({ own: "yes" }), LOCKS_OUT);
  assert.deepEqual(refused({ own: "unknown" }), []);
  assert.deepEqual(refused({}), []);
});

test("the question warns when it is not known whether it is the own login, only where that locks out (Z)", () => {
  assert.deepEqual(ACTIONS.filter((action) => ownLoginWarning(action, "unknown") !== null), LOCKS_OUT);
  assert.deepEqual(ACTIONS.filter((action) => ownLoginWarning(action, "no") !== null), []);
});

test("with a user name the own login is found without looking at capital letters (Z)", () => {
  const own = (username: string, company: string, login: string): string => ownLoginOf({ username }, { company, login }, null);
  assert.equal(own("JJones ", "_host", "jjones"), "yes");
  assert.equal(own("jjones", "_host", "msmith"), "no");
  assert.equal(own("acme/jjones", "_host", "jjones"), "yes");
  assert.equal(own("globex\\jjones", "globex", "jjones"), "yes");
  // Two companies can have the same login.
  assert.equal(own("jjones", "globex", "jjones"), "unknown");
  assert.equal(own("", "_host", "jjones"), "unknown");
});

test("with OAuth the own login is the user with the same client ID (Z)", () => {
  const env = { platform: "fusion", username: "jjones", oauthClientId: "client-77" } as const;
  const user = { company: "_host", login: "jjones" };
  assert.equal(ownLoginOf(env, user, " client-77 "), "yes");
  assert.equal(ownLoginOf(env, user, "client-78"), "no");
  for (const notSent of [null, "", " "]) assert.equal(ownLoginOf(env, user, notSent), "unknown");
});
