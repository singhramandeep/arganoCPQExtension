// Tests for install/update detection, CHANGELOG release-note extraction, and guided environment setup step gating.

import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyLaunch, environmentStepState, extractChangelogSince } from "../../src/shared/onboarding-release.ts";

const SAMPLE_CHANGELOG = `# Release Notes

## 0.1.41 (2026-12-15)

- **Library Directory:** generates library-directory.md.
- **Onboarding:** shows What's New on update.

## 0.1.40 (2026-12-14)

- **Metadata panel:** opens beside scripts.

## 0.1.39 (2026-12-13)

- **Fix:** _document_number handling.
`;

test("classifyLaunch distinguishes fresh install, version update, and unchanged version", () => {
  assert.equal(classifyLaunch(undefined, "0.1.41"), "install");
  assert.equal(classifyLaunch("", "0.1.41"), "install");
  assert.equal(classifyLaunch("0.1.39", "0.1.41"), "update");
  assert.equal(classifyLaunch("0.1.41", "0.1.41"), "none");
});

test("extractChangelogSince returns all sections newer than lastSeenVersion", () => {
  const sections = extractChangelogSince(SAMPLE_CHANGELOG, "0.1.39");
  assert.deepEqual(
    sections.map((s) => s.version),
    ["0.1.41", "0.1.40"],
  );
  assert.equal(sections[0].date, "2026-12-15");
  assert.match(sections[0].body, /Library Directory/);
});

test("extractChangelogSince falls back to the latest section when lastSeenVersion is unknown", () => {
  const sections = extractChangelogSince(SAMPLE_CHANGELOG, "0.0.1");
  assert.equal(sections.length, 3);
  assert.equal(sections[0].version, "0.1.41");
});

test("environmentStepState unlocks steps in order; the system attributes are mandatory", () => {
  const none = { hasDownload: false, hasSystemAttributes: false, hasAttributes: false };
  const fresh = environmentStepState(none);
  assert.equal(fresh.saveEnvironment.enabled, true);
  assert.equal(fresh.downloadEnvironment.enabled, true);
  for (const step of ["fetchSystemAttributes", "fetchAttributes", "fetchAttributeDetails", "fetchDataTables", "analyzeCode"] as const) {
    assert.equal(fresh[step].enabled, false, step);
    assert.match(fresh[step].reason ?? "", /Step 2/, step);
  }

  const downloaded = environmentStepState({ ...none, hasDownload: true });
  assert.equal(downloaded.fetchSystemAttributes.enabled, true);
  assert.equal(downloaded.fetchDataTables.enabled, true);

  // An environment set up before 0.1.90 has attributes but no system attributes.
  const older = environmentStepState({ hasDownload: true, hasSystemAttributes: false, hasAttributes: true });
  for (const step of ["fetchAttributes", "fetchAttributeDetails", "analyzeCode"] as const) {
    assert.equal(older[step].enabled, false, step);
    assert.match(older[step].reason ?? "", /Step 3: Fetch system attributes/, step);
  }

  const withSystem = environmentStepState({ hasDownload: true, hasSystemAttributes: true, hasAttributes: false });
  assert.equal(withSystem.fetchAttributes.enabled, true);
  assert.match(withSystem.analyzeCode.reason ?? "", /Step 4/);

  const ready = environmentStepState({ hasDownload: true, hasSystemAttributes: true, hasAttributes: true });
  assert.equal(ready.fetchAttributeDetails.enabled, true);
  assert.equal(ready.analyzeCode.enabled, true);
});
