import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatDurationMs,
  formatLastRunHint,
  formatRelativeAgo,
  parseStepRunMap,
  recordStepRun,
  stepRunKey,
} from "../../src/shared/step-run.ts";

test("formatDurationMs renders seconds and minutes", () => {
  assert.equal(formatDurationMs(450), "0.5s");
  assert.equal(formatDurationMs(1200), "1.2s");
  assert.equal(formatDurationMs(64_000), "1m 4s");
  assert.equal(formatDurationMs(3_600_000), "60m 0s");
});

test("formatRelativeAgo uses seconds then minutes then hours then days", () => {
  const now = Date.parse("2026-12-21T18:00:00.000Z");
  assert.equal(formatRelativeAgo(now - 15_000, now), "15s ago");
  assert.equal(formatRelativeAgo(now - 12 * 60_000, now), "12m ago");
  assert.equal(formatRelativeAgo(now - 3 * 3_600_000, now), "3h ago");
  assert.equal(formatRelativeAgo(now - 2 * 86_400_000, now), "2d ago");
});

test("formatLastRunHint shows Never when there is no run", () => {
  assert.equal(formatLastRunHint(undefined, Date.parse("2026-12-21T18:42:00.000Z")), "Never");
});

test("formatLastRunHint shows last time, relative ago, and duration", () => {
  const now = Date.parse("2026-12-21T18:54:00.000Z");
  const hint = formatLastRunHint({ endedAt: Date.parse("2026-12-21T18:42:00.000Z"), durationMs: 64_000 }, now);
  assert.match(hint, /Last: /);
  assert.match(hint, /12m ago/);
  assert.match(hint, /took 1m 4s/);
});

test("stepRunKey and recordStepRun update one step without dropping others", () => {
  const empty = parseStepRunMap(undefined);
  assert.deepEqual(empty, {});
  const key = stepRunKey("Acme", "DEV", "downloadEnvironment");
  const next = recordStepRun(empty, key, { endedAt: 1000, durationMs: 500 });
  assert.deepEqual(next[key], { endedAt: 1000, durationMs: 500 });
  const again = recordStepRun(next, stepRunKey("Acme", "DEV", "fetchAttributes"), { endedAt: 2000, durationMs: 800 });
  assert.equal(Object.keys(again).length, 2);
});
