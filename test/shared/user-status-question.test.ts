// The questions before a CPQ user is inactivated, activated or gets a new password (decisions 46, 51, 68 and 69). Everybody is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readUser } from "../../src/shared/cpq-users.ts";
import { formatTimestamp } from "../../src/shared/script-status.ts";
import { userForChange } from "../../src/shared/user-edit.ts";
import type { UserForChange } from "../../src/shared/user-edit.ts";
import { passwordQuestion, scriptsNaming, statusQuestion } from "../../src/shared/user-question.ts";

const LAST = "2026-12-01T10:00:00Z";
const PLACE = { customer: "Acme", environment: "DEV", type: "non-prod" } as const;
function opened(more: object = {}, own: UserForChange["own"] = "no"): UserForChange {
  const raw = { login: "jjones", firstName: "John", lastName: "Jones", email: "john@example.com", status: { value: 1, displayValue: "Active" }, lastLogin: LAST, ...more };
  return { ...userForChange({ username: "other" }, readUser(raw, "_host")!, raw, []), own };
}
const INACTIVE = { status: { value: 0, displayValue: "Inactive" } };
const reference = (path: string, line = 1): { path: string; line: number; level: "used"; sameNameInOtherCompany: false } => ({ path, line, level: "used", sameNameInOtherCompany: false });

test("Inactivate says who, where, from what to what, what stays, the last login and in how many scripts BML names the user", () => {
  const { message, detail, button } = statusQuestion(PLACE, opened(), false, 2);
  assert.equal(message, "Inactivate the CPQ user Jones, John (jjones) on Acme / DEV?");
  assert.equal(button, "Inactivate User");
  const lines = detail.split("\n");
  for (const line of ["Status: Active → Inactive", `Last login: ${formatTimestamp(LAST)}`, "BML names this user in 2 scripts."]) assert.ok(lines.includes(line), `${line}\n${detail}`);
  assert.match(detail, /can no longer log in to CPQ/);
  assert.match(detail, /groups, access permissions and rights stay as they are/i);
});

test("Activate is the same the other way round", () => {
  const { message, detail, button } = statusQuestion(PLACE, opened({ ...INACTIVE, lastLogin: "" }), true, 1);
  assert.match(message, /^Activate the CPQ user Jones, John/);
  assert.equal(button, "Activate User");
  assert.match(detail, /Status: Inactive → Active/);
  assert.match(detail, /can log in to CPQ again/);
  assert.match(detail, /stay as they are/i);
  assert.match(detail, /Last login: Never/);
  assert.match(detail, /BML names this user in 1 script\./);
});

test("without a search the question says that it is not known, and never that there are none", () => {
  const unknown = statusQuestion(PLACE, opened({ lastLogin: undefined }), false, null).detail;
  assert.match(unknown, /It is not known whether BML names this user/);
  assert.match(unknown, /Last login: Not known/);
  const none = statusQuestion(PLACE, opened(), false, 0).detail;
  assert.match(none, /No reference to this user was found in the scripts that were searched/);
});

test("scripts are counted once each, and a search of nothing says nothing", () => {
  const found = { users: new Map([["u", [reference("a.bml", 1), reference("a.bml", 9), reference("b.bml")]]]), downloaded: 3, serverScripts: "noAllCode" } as const;
  assert.equal(scriptsNaming(found, "u"), 2);
  assert.equal(scriptsNaming(found, "other"), 0);
  assert.equal(scriptsNaming(null, "u"), null);
  assert.equal(scriptsNaming({ users: new Map(), downloaded: 0, serverScripts: "noAllCode" }, "u"), null);
  assert.equal(scriptsNaming({ users: new Map(), downloaded: 0, serverScripts: "counted" }, "u"), 0);
});

test("production is named, and an unknown own login is a warning only where it locks out (51)", () => {
  assert.match(statusQuestion({ ...PLACE, type: "prod" }, opened(), false, 0).message, /^PRODUCTION: inactivate the CPQ user/);
  assert.match(statusQuestion(PLACE, opened({}, "unknown"), false, 0).detail, /cannot tell whether it signs in/);
  assert.doesNotMatch(statusQuestion(PLACE, opened(INACTIVE, "unknown"), true, 0).detail, /cannot tell/);
  assert.match(passwordQuestion(PLACE, opened({}, "unknown"), { isEmailed: true, warnings: [] }).detail, /cannot tell whether it signs in/);
});

test("Reset Password says whether CPQ emails it, and what stands in the way of using it", () => {
  const { message, detail, button } = passwordQuestion(PLACE, opened(), { isEmailed: true, warnings: ["The password is shorter than 12 characters."] });
  assert.equal(message, "Reset the password of the CPQ user Jones, John (jjones) on Acme / DEV?");
  assert.equal(button, "Reset Password");
  assert.match(detail, /CPQ emails the password to the user\./);
  assert.match(detail, /shorter than 12/);
  assert.doesNotMatch(detail, /inactive|no email/i);
  assert.match(passwordQuestion(PLACE, opened(), { isEmailed: false, warnings: [] }).detail, /does not email the password/);
  assert.match(passwordQuestion(PLACE, opened(INACTIVE), { isEmailed: false, warnings: [] }).detail, /This user is inactive/);
  const withoutEmail = opened({ email: "" });
  assert.match(passwordQuestion(PLACE, withoutEmail, { isEmailed: true, warnings: [] }).detail, /has no email/);
  assert.doesNotMatch(passwordQuestion(PLACE, withoutEmail, { isEmailed: false, warnings: [] }).detail, /has no email/);
});
