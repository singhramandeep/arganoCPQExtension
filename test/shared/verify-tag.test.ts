import { test } from "node:test";
import assert from "node:assert/strict";
import { hasVerifyTagOnLine, removeVerifyTagOnLine } from "../../src/shared/verify-tag.ts";
import { quickFixesFor } from "../../src/shared/quick-fixes.ts";

const SOURCE = "y = mystery;   //VERIFY_VARIABLE\nz = 1; // VERIFY_VARIABLE keep note\nreturn y;\n";

test("removeVerifyTagOnLine removes the tag and the spaces before it on the line of the offset", () => {
  assert.equal(removeVerifyTagOnLine(SOURCE, 2), "y = mystery;\nz = 1; // VERIFY_VARIABLE keep note\nreturn y;\n");
  assert.equal(removeVerifyTagOnLine(SOURCE, SOURCE.indexOf("z =")), "y = mystery;   //VERIFY_VARIABLE\nz = 1;\nreturn y;\n");
  assert.equal(removeVerifyTagOnLine(SOURCE, SOURCE.indexOf("return")), null);
});

test("hasVerifyTagOnLine tells whether the line of the offset carries the tag", () => {
  assert.equal(hasVerifyTagOnLine(SOURCE, 0), true);
  assert.equal(hasVerifyTagOnLine(SOURCE, SOURCE.indexOf("return")), false);
});

test("the verify-variable diagnostic offers Mark variable as verified", () => {
  const fixes = quickFixesFor({ code: "verify-variable", severity: "information", message: "", start: 0, end: 0, data: { start: "15", end: "32" } }, "/p.bml");
  assert.deepEqual(fixes, [{ title: "Mark variable as verified", command: "argano.bml.markVariableVerified", args: ["/p.bml", "15"] }]);
});
