import assert from "node:assert/strict";
import { test } from "node:test";
import { afterDownload, afterResult, migrateRecord, presentStatus, scriptHashes, scriptStatus, validationStatusOf } from "../../src/shared/script-status.ts";
import type { ScriptRecord, ServerAction } from "../../src/shared/script-status.ts";

const AT = "2026-12-24T10:30:00.000Z";
const V1 = scriptHashes("return 1;", "{}");
const V2 = scriptHashes("return 2;", "{}");
const V3 = scriptHashes("return 3;", "{}");

const ran = (record: ScriptRecord | undefined, action: ServerAction, hashes: string[], reason?: string): ScriptRecord =>
  afterResult(record, { action, hashes, at: AT, envName: "DEV", ...(reason === undefined ? { passed: true } : { passed: false, reason }) });
const show = (record: ScriptRecord | undefined, hashes: string[], downloaded = true): string => {
  const { mark, words, color } = presentStatus(scriptStatus(record, hashes, downloaded), record);
  return `${mark} ${color} ${words}`;
};

test("a new script goes from not validated to validated, saved and deployed", () => {
  assert.equal(show(undefined, V1), "N orange Not validated");
  const validated = ran(undefined, "validate", V1);
  assert.equal(show(validated, V1), "NV blue Validated, not saved to CPQ");
  const saved = ran(validated, "save", V1);
  assert.equal(show(saved, V1), "NS purple Saved to CPQ, not deployed");
  assert.equal(show(ran(saved, "deploy", V1), V1), "✓ green Deployed");
});

test("a downloaded script that is changed goes through the same stages as modified", () => {
  const downloaded = afterDownload(V1[0], AT, "DEV");
  assert.equal(show(downloaded, V1), "✓ green Same as CPQ");
  assert.equal(show(downloaded, V2), "M orange Not validated");
  const validated = ran(downloaded, "validate", V2);
  assert.equal(show(validated, V2), "MV blue Validated, not saved to CPQ");
  const saved = ran(validated, "save", V2);
  assert.equal(show(saved, V2), "MS purple Saved to CPQ, not deployed");
  const deployed = ran(saved, "deploy", V2);
  assert.equal(show(deployed, V2), "✓ green Deployed");
  assert.equal(show(deployed, V3), "M orange Not validated");
});

test("undoing a change brings the earlier status back", () => {
  const downloaded = afterDownload(V1[0], AT, "DEV");
  const validated = ran(downloaded, "validate", V2);
  assert.equal(show(validated, V3), "M orange Not validated");
  assert.equal(show(validated, V2), "MV blue Validated, not saved to CPQ");
  assert.equal(show(validated, V1), "✓ green Same as CPQ");
  // CPQ now holds V2, so going back to V1 is a change that still has to be saved.
  assert.equal(show(ran(validated, "save", V2), V1), "MV blue Validated, not saved to CPQ");
});

test("a failed action shows red with its name and reason until that text passes or changes", () => {
  const saved = ran(afterDownload(V1[0], AT, "DEV"), "save", V2);
  const failed = ran(saved, "deploy", V2, "1 unit test failed");
  assert.equal(show(failed, V2), "M! red Deploy failed");
  assert.match(presentStatus(scriptStatus(failed, V2, true), failed).tooltip, /1 unit test failed/);
  assert.equal(show(ran(undefined, "validate", V1, "line 1"), V1), "N! red Validation failed");
  assert.equal(show(ran(undefined, "save", V1, "x"), V1), "N! red Save to CPQ failed");
  assert.equal(show(failed, V3), "M orange Not validated");
  assert.equal(show(ran(failed, "validate", V2), V2), "MS purple Saved to CPQ, not deployed", "a later Validate that passes clears the failure and keeps the save");
});

test("a script without a history in an environment never downloaded here has an unknown status", () => {
  assert.equal(show(undefined, V1, false), "? grey Status not known");
  assert.match(presentStatus(scriptStatus(undefined, V1, false), undefined).tooltip, /Step 1: Download Code/);
});

test("a script that is still what CPQ has never counts as modified", () => {
  const downloaded = afterDownload(V1[0], AT, "DEV");
  assert.equal(show(ran(downloaded, "validate", V1, "line 1"), V1), "! red Validation failed");
  assert.equal(show(ran(downloaded, "save", V1), V1), "✓ green Same as CPQ");
  assert.equal(show(ran(ran(undefined, "deploy", V1), "save", V1), V1), "✓ green Deployed");
});

test("a failure is remembered for its text while other text is tested, also after undoing", () => {
  const failed = ran(afterDownload(V1[0], AT, "DEV"), "validate", V1, "line 1");
  for (const other of [ran(failed, "validate", V2), ran(failed, "validate", V2, "line 2")]) {
    const status = scriptStatus(other, V1, true);
    assert.equal(show(other, V1), "! red Validation failed");
    assert.match(presentStatus(status, other).tooltip, /line 1/);
    assert.equal(validationStatusOf(status, other), "failed");
  }
  assert.equal(show(ran(ran(failed, "validate", V2), "validate", V1), V1), "✓ green Same as CPQ");
});

test("saving unchanged text with Windows line endings leaves a record of 0.1.95 the same as CPQ", () => {
  const windows = scriptHashes("a;\r\nb;", "{}");
  const old = migrateRecord({ hash: windows[1], verifiedAt: AT, envName: "DEV", source: "downloaded", lastResult: "passed" });
  assert.equal(show(ran(old, "save", windows), windows), "✓ green Same as CPQ");
});

test("in an environment never downloaded here, a result shows without saying new or modified, and an edit makes it unknown again", () => {
  const validated = ran(undefined, "validate", V1);
  assert.equal(show(validated, V1, false), "V blue Validated, not saved to CPQ");
  assert.equal(show(validated, V2, false), "? grey Status not known");
  assert.equal(validationStatusOf(scriptStatus(validated, V2, false), validated), "dirty");
  assert.equal(show(ran(validated, "deploy", V1), V2, false), "M orange Not validated");
});

test("the hover says what was last saved or deployed after another change", () => {
  const record = ran(ran(undefined, "save", V1), "deploy", V2);
  const text = presentStatus(scriptStatus(record, V3, true), record).tooltip;
  assert.match(presentStatus(scriptStatus(record, V3, true), record, "DEV-FIX (DEV)").tooltip, /DEV-FIX \(DEV\) on /);
  assert.match(text, /Not validated/);
  assert.match(text, /Last deployed to DEV on 2026-12-2\d \d{2}:\d{2}/);
});

test("line endings do not count as a change", () => {
  assert.equal(scriptHashes("a;\r\nb;\n", "{\r\n}")[0], scriptHashes("a;\nb;\n", "{\n}")[0]);
});

test("records of 0.1.95 and earlier still work", () => {
  const old = { hash: V1[0], verifiedAt: AT, envName: "DEV" };
  const downloaded = migrateRecord({ ...old, source: "downloaded", lastResult: "passed" });
  assert.equal(show(downloaded, V1), "✓ green Same as CPQ");
  assert.equal(show(downloaded, V2), "M orange Not validated");
  const validated = migrateRecord({ ...old, source: "validated", lastResult: "passed" });
  assert.equal(show(validated, V1), "MV blue Validated, not saved to CPQ");
  assert.equal(show(validated, V2), "M orange Not validated");
  assert.equal(show(migrateRecord({ ...old, source: "validated", lastResult: "failed" }), V1), "M! red Validation failed");
  assert.equal(migrateRecord({ nonsense: true }), undefined);
  const current = ran(undefined, "save", V1);
  assert.deepEqual(migrateRecord(current), current);
});
