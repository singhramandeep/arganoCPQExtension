import { test } from "node:test";
import assert from "node:assert/strict";
import { nextOnboardingStep } from "../../src/client/onboarding-steps.ts";

const done = { hasEnvironment: true, hasDownload: true, hasSystemAttributes: true, hasAttributes: true };

test("a fresh install starts by setting up an environment", () => {
  assert.equal(nextOnboardingStep({ hasEnvironment: false, hasDownload: false, hasSystemAttributes: false, hasAttributes: false })?.command, "argano.bml.manageEnvironments");
});

test("with an environment but no download, the next step downloads code", () => {
  assert.equal(nextOnboardingStep({ ...done, hasDownload: false, hasSystemAttributes: false, hasAttributes: false })?.command, "argano.bml.downloadEnvironment");
});

test("the system attributes come before the commerce attributes", () => {
  assert.equal(nextOnboardingStep({ ...done, hasSystemAttributes: false, hasAttributes: false })?.command, "argano.bml.fetchSystemAttributes");
});

test("with code downloaded but no attributes, the next step fetches attributes", () => {
  assert.equal(nextOnboardingStep({ ...done, hasAttributes: false })?.command, "argano.bml.fetchCommerceAttributes");
});

test("a set-up workspace has no onboarding step", () => {
  assert.equal(nextOnboardingStep(done), null);
});

test("every step has a message and an action label", () => {
  for (const state of [{ hasEnvironment: false, hasDownload: false, hasSystemAttributes: false, hasAttributes: false }, { ...done, hasDownload: false }, { ...done, hasAttributes: false }]) {
    const step = nextOnboardingStep(state);
    assert.ok(step !== null && step.message.length > 0 && step.action.length > 0);
  }
});
