// The figures of the dashboard: periods, changes, and the estimate of the hours saved.

import assert from "node:assert/strict";
import { test } from "node:test";
import { aiRate, changeOf, estimateOf, failRate, featuresOf, fullSlots, measuredPace, percent, rangeOf, stoppedAt, type ActionCount, type Dashboard } from "../../console/src/figures.ts";

const NOW = Date.parse("2027-01-10T20:00:00Z"); // already 11 January in India
const action = (name: string, done: number, counted = done): ActionCount => ({ action: name, done, failed: 0, refused: 0, people: 1, counted });
const dashboard = (over: Partial<Dashboard>): Dashboard => ({
  hasDetails: true, known: 10, people: 5, typed: 60, ai: 30, aiDeleted: 0, large: 10, saved: 0, deployed: 9, deployedProd: 0, deployFailed: 1, slots: [], pace: { lines: 0, minutes: 0 },
  actions: [], customers: [], path: null, stopped: [], firstTime: null, firstTimeSlots: [], firstTimeCustomers: [], editToDeploy: null, ...over,
});
const ASSUMED = { validate: 1, send: 2, search: 10, review: 10, document: 45, line: null, share: 50 };

test("a period ends today in India, and the one before ends the day before it starts", () => {
  assert.deepEqual(rangeOf(7, NOW), { from: "2027-01-05", to: "2027-01-11", step: "day" });
  assert.deepEqual(rangeOf(7, NOW, 1), { from: "2026-12-29", to: "2027-01-04", step: "day" });
  assert.equal(rangeOf(90, NOW).step, "week");
});

test("days without work are in the chart too, and weeks start on Monday", () => {
  const slot = { start: "2027-01-06", people: 2, typed: 1, ai: 0, large: 0, deployed: 0, deployFailed: 0 };
  assert.deepEqual(fullSlots([slot], rangeOf(7, NOW)).map(({ people }) => people), [0, 2, 0, 0, 0, 0, 0]);
  assert.equal(rangeOf(90, NOW).from, "2026-10-14");
  assert.equal(fullSlots([], rangeOf(90, NOW))[0]?.start, "2026-10-19", "not the week that the period cuts");
  assert.ok(fullSlots([], rangeOf(90, NOW)).every(({ start }) => new Date(start).getUTCDay() === 1));
});

test("a share of nothing is not 0%", () => {
  assert.equal(percent(0, 0), null);
  assert.equal(aiRate(dashboard({})), 30);
  assert.equal(failRate(dashboard({})), 10);
});

test("a change says whether it is a bad one", () => {
  assert.equal(changeOf(5, null, 30, "", true), null);
  assert.deepEqual(changeOf(3, 5, 30, "", true), { text: "down 2 on the 30 days before", isWorse: true });
  assert.equal(changeOf(12, 10, 30, "point", false)?.isWorse, true);
  assert.equal(changeOf(40, 10, 30, "point", null)?.isWorse, false, "more AI is neither good nor bad");
});

test("the hours saved: each action times its minutes, and only the AI lines that stayed, times the share", () => {
  const estimate = estimateOf(dashboard({ ai: 140, aiDeleted: 20, actions: [action("validateOnServer", 90, 60), action("saveToServer", 20), action("deployToServer", 10), action("bmlSearch.search", 6)] }), ASSUMED);
  assert.deepEqual(Object.fromEntries(estimate.rows.map(({ key, hours }) => [key, hours])), { validate: 1, send: 1, search: 1, review: 0, document: 0 });
  assert.equal(estimate.aiLines, 120);
  assert.equal(estimate.aiHours, 1); // 120 lines, 1 minute each, half of it
  assert.equal(estimate.total, 4);
  assert.equal(estimateOf(dashboard({ ai: 5, aiDeleted: 9 }), ASSUMED).aiHours, 0, "never less than nothing");
});

test("the minutes of a line are measured only with enough lines, and never absurd", () => {
  assert.deepEqual(measuredPace({ lines: 499, minutes: 900 }), { minutes: 1, isMeasured: false });
  assert.deepEqual(measuredPace({ lines: 1000, minutes: 1500 }), { minutes: 1.5, isMeasured: true });
  assert.equal(measuredPace({ lines: 1000, minutes: 90_000 }).minutes, 3);
});

test("a feature that only failed was not used", () => {
  const { used, unused } = featuresOf([{ ...action("reviewScript", 0), failed: 3 }, action("bmlSearch.search", 2)], {});
  assert.equal(used.length, 1);
  assert.equal(unused.length > 0, true);
});

test("the two most frequent reasons stand under a step", () => {
  const stopped = [{ step: 0, reason: "validationFailed", count: 2 }, { step: 0, reason: "timeout", count: 5 }, { step: 0, reason: "offline", count: 1 }, { step: 1, reason: "cpqRefused", count: 9 }] as unknown as Dashboard["stopped"];
  assert.equal(stoppedAt(dashboard({ stopped }), 0, (code) => code), "timeout (5), validationFailed (2)");
});
