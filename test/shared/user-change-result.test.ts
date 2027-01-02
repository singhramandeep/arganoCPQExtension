// How a change of a user ended, in words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { changeText, outcomeOf } from "../../src/shared/user-change-result.ts";
import type { ChangeReport } from "../../src/shared/user-change-result.ts";

const report = (more: Partial<ChangeReport>): ChangeReport => ({ done: [], failed: null, notSent: [], notTaken: [], now: "read", ...more });

test("the outcome is done only when CPQ has everything", () => {
  const refused = { what: "Email", isUncertain: false, why: "CPQ says: no" };
  assert.equal(outcomeOf(report({ done: ["Email"] })), "done");
  assert.equal(outcomeOf(report({ done: ["Email"], notTaken: ["Email"] })), "partly");
  assert.equal(outcomeOf(report({ done: ["Email"], notSent: ["Status"] })), "partly");
  assert.equal(outcomeOf(report({ done: ["Status"], failed: refused })), "partly");
  assert.equal(outcomeOf(report({ failed: refused })), "failed");
  assert.equal(outcomeOf(report({ done: ["Status"], failed: { ...refused, isUncertain: true } })), "uncertain");
});

test("the reason of CPQ ends as a sentence, and a lost answer never says that it failed", () => {
  assert.equal(changeText(report({ failed: { what: "Email", isUncertain: false, why: "CPQ says: no" }, notSent: ["Status"] })), "Not changed: Email. CPQ says: no. Not sent: Status.");
  assert.equal(changeText(report({ failed: { what: "Email", isUncertain: false, why: "CPQ says: No!" } })), "Not changed: Email. CPQ says: No!");
  const lost = changeText(report({ failed: { what: "new user", isUncertain: true, why: "" }, now: "missing" }));
  assert.equal(lost, "No answer came for: new user. CPQ may have done it all the same. It was not sent again. CPQ does not have this user now.");
});
