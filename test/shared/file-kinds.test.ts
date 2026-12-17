import { test } from "node:test";
import assert from "node:assert/strict";
import { isBmlPath, isMetaPath } from "../../src/shared/file-kinds.ts";
import { cpqRelativePath } from "../../src/shared/validate.ts";

test(".bml files are recognised in any letter case (REVIEW.md B12)", () => {
  assert.equal(isBmlPath("C:/ws/acme/dev/developerTools/bmlLibrary/pricing/Pricing.BML"), true);
  assert.equal(isBmlPath("file:///c%3A/ws/x/helper.Bml"), true);
  assert.equal(isBmlPath("helper.bml"), true);
  assert.equal(isBmlPath("helper.bmlx"), false);
  assert.equal(isBmlPath("notes.md"), false);
});

test("-meta.json files are recognised in any letter case", () => {
  assert.equal(isMetaPath("Pricing-META.json"), true);
  assert.equal(isMetaPath("pricing-meta.json"), true);
  assert.equal(isMetaPath("pricing.json"), false);
});

test("an upper-case .BML file inside the CPQ layout can be sent to the server", () => {
  assert.equal(cpqRelativePath("C:/ws/acme/dev/developerTools/bmlLibrary/pricing/Pricing.BML"), "developerTools/bmlLibrary/pricing/Pricing.BML");
});
