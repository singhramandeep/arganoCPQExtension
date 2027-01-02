// Which summaries of changes are kept: the last 10, for 90 days at most.
import { test } from "node:test";
import assert from "node:assert/strict";
import { keptChanges, parseChangeHistory, withChange } from "../../src/shared/change-history.ts";

const NOW = Date.parse("2027-01-02T10:00:00Z");
const at = (daysAgo: number): string => new Date(NOW - daysAgo * 86_400_000).toISOString();
const readText = (raw: unknown): string | null => (typeof raw === "string" ? raw : null);

test("the newest 10 are kept, newest first", () => {
  let changes: { date: string; summary: string }[] = [];
  for (let day = 12; day > 0; day--) changes = withChange(changes, { date: at(day), summary: `day ${day}` }, NOW);
  assert.deepEqual(changes.map(({ summary }) => summary), ["day 1", "day 2", "day 3", "day 4", "day 5", "day 6", "day 7", "day 8", "day 9", "day 10"]);
});

test("one of 90 days ago is kept, an older one is not", () => {
  const changes = [90, 90.01].map((days) => ({ date: at(days), summary: String(days) }));
  assert.deepEqual(keptChanges(changes, NOW).map(({ summary }) => summary), ["90"]);
});

test("a stored history is read only when all of it can be", () => {
  const entry = { date: at(1), summary: "a" };
  const text = (changes: unknown, version: unknown = 1): string => JSON.stringify({ version, changes });
  assert.deepEqual(parseChangeHistory(text([entry]), readText), [entry]);
  for (const damaged of ["", "{", "null", text([entry], 2), text("x"), text([{ ...entry, date: "x" }]), text([{ ...entry, summary: 5 }]), text([null])]) assert.equal(parseChangeHistory(damaged, readText), null, damaged);
});
