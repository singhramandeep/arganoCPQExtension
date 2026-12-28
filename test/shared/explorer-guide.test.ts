import { test } from "node:test";
import assert from "node:assert/strict";
import { isGuideDue, isHintDue } from "../../src/shared/explorer-guide.ts";
import { areHidden, INTERNAL_FILES, withInternalFiles } from "../../src/shared/internal-files.ts";

test("the message in Manage Customer Environments returns after an update", () => {
  assert.equal(isGuideDue(undefined, "0.1.119"), true);
  assert.equal(isGuideDue("0.1.119", "0.1.119"), false);
  assert.equal(isGuideDue("0.1.119", "0.1.120"), true);
});

test("the hint shows once, only for a script of an environment while the Argano Explorer is not visible", () => {
  const due = { isOn: true, wasShown: false, isInEnvironment: true, isExplorerVisible: false };
  assert.equal(isHintDue(due), true);
  for (const change of [{ isOn: false }, { wasShown: true }, { isInEnvironment: false }, { isExplorerVisible: true }]) assert.equal(isHintDue({ ...due, ...change }), false, JSON.stringify(change));
});

test("showing and hiding the internal files keeps the user's own patterns", () => {
  const shown = withInternalFiles({ "**/tmp": true }, false);
  assert.equal(shown?.["**/tmp"], true);
  assert.ok(INTERNAL_FILES.every((pattern) => shown?.[pattern] === false));
  assert.deepEqual(withInternalFiles(shown, true), { "**/tmp": true });
  assert.equal(withInternalFiles(withInternalFiles(undefined, false), true), undefined, "an empty setting is removed");
  assert.equal(areHidden(Object.fromEntries(INTERNAL_FILES.map((pattern) => [pattern, true]))), true);
  assert.equal(areHidden(shown), false);
  assert.equal(areHidden(undefined), false);
});
