// Latch rules for the Metadata panel: user dismiss vs closing the script tab.
import { test } from "node:test";
import assert from "node:assert/strict";
import { latchClosedByUserAfterDispose } from "../../src/shared/metadata-panel-policy.ts";

test("dismissing the panel latches closed-by-user; disposing because the .bml closed does not", () => {
  assert.equal(latchClosedByUserAfterDispose({ programmatic: false }), true);
  assert.equal(latchClosedByUserAfterDispose({ programmatic: true }), false);
});
