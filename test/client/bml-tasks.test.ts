import { test } from "node:test";
import assert from "node:assert/strict";
import { BML_TASKS, commandForTask } from "../../src/client/bml-task-actions.ts";

test("each bml task action runs the matching command", () => {
  assert.equal(commandForTask("validate"), "argano.bml.validateOnServer");
  assert.equal(commandForTask("prePublishCheck"), "argano.bml.prePublishCheck");
  assert.equal(commandForTask("nope"), undefined);
});

test("the provided tasks cover every action with a readable label", () => {
  assert.deepEqual(BML_TASKS.map((t) => t.action), ["validate", "prePublishCheck"]);
  assert.deepEqual(BML_TASKS.map((t) => t.label), ["Validate this file on CPQ", "Pre-publish check"]);
});
