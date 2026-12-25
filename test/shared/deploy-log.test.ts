// Deploy now uses adminMeta/actions/deploy, which runs the BML unit tests (BMLT). Its logs may report test counts.
// The exact log wording is not documented by Oracle; these cases cover the summary shapes the parser must handle.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isAllZeroSummary, parseValidationLog } from "../../src/shared/validate.ts";
import { adminMetaActionUrl } from "../../src/client/cpq-api.ts";

test("Deploy posts to the deploy action, which runs unit tests", () => {
  assert.equal(adminMetaActionUrl({ url: "https://site.bigmachines.com" }, "deploy"), "https://site.bigmachines.com/rest/v19/adminMeta/actions/deploy");
});

test("summary lines whose counts are all zero are not errors", () => {
  assert.equal(isAllZeroSummary("0 errors"), true);
  assert.equal(isAllZeroSummary("Tests: 3 passed, 0 failed"), true);
  assert.equal(isAllZeroSummary("No failures, 0 error(s)"), true);
  assert.equal(parseValidationLog("Validation complete: 0 errors\nTests run: 4, 0 failed\n").valid, true);
});

test("a non-zero count anywhere on the line is a failure", () => {
  assert.equal(isAllZeroSummary("Tests: 1 passed, 2 failed, 0 errors"), false);
  const result = parseValidationLog("Tests: 1 passed, 2 failed, 0 errors\n");
  assert.equal(result.valid, false);
  assert.equal(result.errors.length, 1);
});

test("a failed unit test line without counts is a failure", () => {
  const result = parseValidationLog("testDiscount.bmlt FAILED: expected true but got false\n");
  assert.equal(result.valid, false);
});
