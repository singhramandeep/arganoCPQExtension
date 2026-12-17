import { test } from "node:test";
import assert from "node:assert/strict";
import { precheckDecision, publishGate } from "../../src/shared/publish-guard.ts";

test("prod is blocked for save and deploy unless publish to prod is allowed", () => {
  assert.equal(publishGate("prod", "save", false), "block");
  assert.equal(publishGate("prod", "deploy", false), "block");
});

test("prod asks for confirmation for save and deploy once publish to prod is allowed", () => {
  assert.equal(publishGate("prod", "save", true), "confirm");
  assert.equal(publishGate("prod", "deploy", true), "confirm");
});

test("non-prod save runs immediately and non-prod deploy asks first", () => {
  assert.equal(publishGate("non-prod", "save", false), "allow");
  assert.equal(publishGate("non-prod", "save", true), "allow");
  assert.equal(publishGate("non-prod", "deploy", false), "confirm");
});

test("dirty and failed files need a decision before save or deploy", () => {
  assert.equal(precheckDecision("dirty"), "warn");
  assert.equal(precheckDecision("failed"), "warn");
});

test("only clean files go straight through; never-validated files ask first", () => {
  assert.equal(precheckDecision("clean"), "proceed");
  assert.equal(precheckDecision("unknown"), "warn");
});
