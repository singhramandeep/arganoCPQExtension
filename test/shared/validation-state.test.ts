import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeScriptHash,
  evaluateFileStatus,
  formatCodeLensTitle,
  type ValidationRecord,
} from "../../src/shared/validation-state.ts";

test("computeScriptHash changes when bml or meta text changes and is deterministic", () => {
  const h1 = computeScriptHash("x = 1;", '{"name":"a"}');
  const h2 = computeScriptHash("x = 1;", '{"name":"a"}');
  const h3 = computeScriptHash("x = 2;", '{"name":"a"}');
  const h4 = computeScriptHash("x = 1;", '{"name":"b"}');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.notEqual(h1, h4);
});

test("evaluateFileStatus returns clean, dirty, failed, and unknown accurately", () => {
  const hash = computeScriptHash("return 1;", null);
  const changed = computeScriptHash("return 2;", null);

  assert.equal(evaluateFileStatus(undefined, hash), "unknown");

  const downloaded: ValidationRecord = {
    hash,
    verifiedAt: "2026-12-09T01:00:00.000Z",
    envName: "DEV",
    source: "downloaded",
    lastResult: "passed",
  };
  assert.equal(evaluateFileStatus(downloaded, hash), "clean");
  assert.equal(evaluateFileStatus(downloaded, changed), "dirty");

  const failed: ValidationRecord = { ...downloaded, source: "validated", lastResult: "failed" };
  assert.equal(evaluateFileStatus(failed, hash), "failed");
  assert.equal(evaluateFileStatus(failed, changed), "dirty");
});

test("formatCodeLensTitle formats clean, dirty, failed, and unknown labels", () => {
  const base: ValidationRecord = {
    hash: "abc",
    verifiedAt: "2026-12-09T01:00:00.000Z",
    envName: "DEV",
    source: "validated",
    lastResult: "passed",
  };
  assert.match(formatCodeLensTitle("clean", base), /^✓ Verified on DEV · \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.match(
    formatCodeLensTitle("clean", { ...base, source: "downloaded" }),
    /^✓ Clean \(fetched from DEV · \d{4}-\d{2}-\d{2} \d{2}:\d{2}\)$/,
  );
  assert.match(formatCodeLensTitle("dirty", base), /^● Modified since last verification \(DEV · .*\) — Click to Validate$/);
  assert.match(formatCodeLensTitle("failed", base), /^✗ Validation failed on DEV · .* — Click to Validate$/);
  assert.equal(formatCodeLensTitle("unknown", undefined), "Validate on CPQ Server");
});
