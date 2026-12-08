import { test } from "node:test";
import assert from "node:assert/strict";
import { cpqRelativePath, parseValidationLog } from "../../src/shared/validate.ts";

test("cpqRelativePath extracts paths starting from developerTools or commerceAndDocuments", () => {
  assert.equal(
    cpqRelativePath("C:\\ws\\Acme\\DEV\\developerTools\\bmlLibrary\\calc\\calc.bml"),
    "developerTools/bmlLibrary/calc/calc.bml",
  );
  assert.equal(
    cpqRelativePath("/ws/Acme/DEV/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/fn/fn.bml"),
    "commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/fn/fn.bml",
  );
  assert.equal(cpqRelativePath("C:\\ws\\scratch\\test.bml"), null);
});

test("parseValidationLog detects passing logs and extracts errors with line numbers", () => {
  const ok = parseValidationLog("push Action Started\nInfo : Validating BML: calc\nInfo : Validation succeeded.");
  assert.equal(ok.valid, true);
  assert.equal(ok.errors.length, 0);

  const fail = parseValidationLog("push Action Started\nError : Line 12: Undefined variable foo\nError : Validation failed");
  assert.equal(fail.valid, false);
  assert.equal(fail.errors.length, 2);
  assert.equal(fail.errors[0].line, 12);
  assert.match(fail.errors[0].message, /Undefined variable foo/);
});

test("parseValidationLog ignores zero-error summary lines", () => {
  const summary = parseValidationLog(
    "Info : Validation completed with 0 errors.\nInfo : No errors found.\nInfo : 0 error(s) detected.",
  );
  assert.equal(summary.valid, true);
  assert.equal(summary.errors.length, 0);
});
