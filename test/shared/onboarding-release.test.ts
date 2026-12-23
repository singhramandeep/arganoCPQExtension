// Tests for install/update detection and CHANGELOG release-note extraction.

import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyLaunch, extractChangelogSince } from "../../src/shared/onboarding-release.ts";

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
