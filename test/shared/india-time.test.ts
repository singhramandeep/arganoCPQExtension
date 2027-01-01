import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, indiaDay, indiaDayStart, mondayOf } from "../../src/shared/india-time.ts";

test("a day starts at 18:30 UTC of the day before", () => {
  assert.deepEqual([indiaDay("2027-01-09T18:29:59.999Z"), indiaDay("2027-01-09T18:30:00.000Z")], ["2027-01-09", "2027-01-10"]);
  assert.equal(new Date(indiaDayStart("2027-01-10")).toISOString(), "2027-01-09T18:30:00.000Z");
});

test("days are counted over the end of a month, and weeks start on Monday", () => {
  assert.deepEqual([addDays("2027-01-31", 1), addDays("2027-03-01", -1)], ["2027-02-01", "2027-02-28"]);
  assert.deepEqual(["2027-01-03", "2027-01-04", "2027-01-10"].map(mondayOf), ["2026-12-28", "2027-01-04", "2027-01-04"]);
});
