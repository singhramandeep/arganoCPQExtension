// Setup steps: their order and numbers, which ones show, and what a changed setting resets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastUpdatedAt, parseSetupRecords, SETUP_STEP_ACTIONS, setupStepTitle, visibleSetupSteps, withoutStepRuns } from "../../src/shared/environment-setup.ts";
import type { EnvironmentSetupProgress, SetupRecord } from "../../src/shared/environment-setup.ts";
import { stepRunKey } from "../../src/shared/step-run.ts";
import type { StepRunMap } from "../../src/shared/step-run.ts";

const NONE: EnvironmentSetupProgress = { hasDownload: false, hasSystemAttributes: false, hasAttributes: false, hasDataTables: false, hasCommonVariables: false };
const ALL: EnvironmentSetupProgress = { hasDownload: true, hasSystemAttributes: true, hasAttributes: true, hasDataTables: true, hasCommonVariables: true };
const runs = (...steps: string[]): StepRunMap => Object.fromEntries(steps.map((s, i) => [stepRunKey("Acme", "DEV", s), { endedAt: 1000 + i, durationMs: 1 }]));
const visible = (progress: EnvironmentSetupProgress, done: StepRunMap = {}, record?: SetupRecord): number => visibleSetupSteps("Acme", "DEV", progress, done, record).length;

test("the steps are numbered from Download, without Save", () => {
  assert.equal(setupStepTitle("downloadEnvironment"), "Step 1: Download code");
  assert.equal(setupStepTitle("fetchSystemAttributes"), "Step 2: Fetch system attributes");
  assert.equal(setupStepTitle("analyzeCode"), "Step 6: Analyze code");
});

test("a new environment shows only the first step, then one more after each finished step", () => {
  assert.equal(visible(NONE), 1);
  assert.equal(visible({ ...NONE, hasDownload: true }, runs("downloadEnvironment")), 2);
  assert.equal(visible({ ...NONE, hasDownload: true, hasSystemAttributes: true }, runs("downloadEnvironment", "fetchSystemAttributes")), 3);
  assert.equal(visible({ ...ALL, hasDataTables: false, hasCommonVariables: false }), 4, "attribute details have not run");
});

test("an environment set up earlier shows its steps from the files it has", () => {
  assert.equal(visible(ALL), 6);
  assert.equal(visible({ ...ALL, hasSystemAttributes: false }), 2, "set up before the system attributes were mandatory");
});

test("after a reset only recorded runs count, and a recorded run counts only while its files exist", () => {
  assert.equal(visible(ALL, {}, { resetAt: 1 }), 1);
  assert.equal(visible(ALL, runs("downloadEnvironment"), { resetAt: 1 }), 2);
  assert.equal(visible(ALL, runs(...SETUP_STEP_ACTIONS), { resetAt: 1 }), 6);
  assert.equal(visible(NONE, runs(...SETUP_STEP_ACTIONS), { resetAt: 1 }), 1);
});

test("resetting removes only this environment's runs", () => {
  const other = { [stepRunKey("Acme", "DEV2", "downloadEnvironment")]: { endedAt: 5, durationMs: 1 } };
  assert.deepEqual(withoutStepRuns({ ...runs("downloadEnvironment", "analyzeCode"), ...other }, "Acme", "DEV"), other);
});

test("last updated is the newest save or step", () => {
  assert.equal(lastUpdatedAt("Acme", "DEV", {}, {}), undefined);
  assert.equal(lastUpdatedAt("Acme", "DEV", runs("downloadEnvironment"), {}), 1000);
  assert.equal(lastUpdatedAt("Acme", "DEV", runs("saveEnvironment"), {}), 1000, "a Save recorded before 0.1.91");
  assert.equal(lastUpdatedAt("Acme", "DEV", runs("downloadEnvironment"), { "Acme/DEV": { updatedAt: 9000 } }), 9000);
});

test("remembered records with unexpected content are ignored", () => {
  assert.deepEqual(parseSetupRecords("x"), {});
  assert.deepEqual(parseSetupRecords({ a: null, b: { updatedAt: "1", resetAt: "yes", processes: [{ variableName: "oraclecpqo" }, 3] } }), { b: { processes: [{ variableName: "oraclecpqo", name: "" }] } });
});
