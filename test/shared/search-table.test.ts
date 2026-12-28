import { test } from "node:test";
import assert from "node:assert/strict";
import { searchResults } from "../../src/shared/bml-search.ts";
import { chosenRows, detailsOf, newView, NO_FILTERS, parseFilters, rowsOf, valuesOf, visibleRows, withAll, withSort, withTick } from "../../src/shared/search-table.ts";
import type { ResultFilters } from "../../src/shared/search-table.ts";

const PATHS = [
  "Commerce Library Function : Quote : Transaction Line : Totals",
  "Commerce Process : Quote : Access Rule Action : Check",
  "Configuration Recommended Item : allEquipment:vision : Recommended Items Rule (Parts)",
  "Util Library Function : tax",
  "Brand New Thing : Something",
];
const results = searchResults(PATHS.map((path, i) => ({ path, scriptText: "x", dateAdded: "2026-01-01", dateModified: `2026-0${5 - i}-01` }))).map((result, i) => ({ ...result, size: { total: 10 * i, code: 0, comment: 0, blank: 0, blocks: 0 }, counts: [{ term: "a", count: i }, { term: "b", count: 10 }] }));
const rows = rowsOf(results, (result) => (result.name === "tax" ? { kind: "library", isSame: false } as never : null));
const names = (list: { name: string }[]): string[] => list.map(({ name }) => name);
const filtered = (filters: Partial<ResultFilters>): string[] => names(visibleRows(rows, { ...newView(rows), filters: { ...NO_FILTERS, ...filters } }));

test("the details come from the location, and a level that CPQ does not give is never guessed", () => {
  const details = results.map(({ segments }) => detailsOf(segments));
  assert.deepEqual(details[0], { area: "Commerce", group: "", type: "Library function", level: "Transaction Line" });
  assert.deepEqual(details[1], { area: "Commerce", group: "Access Rule", type: "Access Rule Action", level: "Level not given by CPQ" });
  assert.deepEqual(details[2], { area: "Configuration", group: "Recommended Items Rule", type: "Configuration Recommended Item", level: "Product Family" });
  assert.deepEqual([details[3].area, details[3].level], ["Util", ""]);
  assert.equal(details[4].area, "Other");
  const [renamed] = searchResults([{ path: "Commerce Library Function : Quote : Offer Row : Totals", scriptText: "x" }]);
  assert.equal(detailsOf(renamed.segments).level, "Offer Row", "a renamed document keeps the name of CPQ");
});

test("filters work on what is loaded, and together", () => {
  assert.deepEqual(filtered({ area: "Commerce" }), ["Totals", "Check"]);
  assert.deepEqual(filtered({ area: "Commerce", level: "Transaction Line" }), ["Totals"]);
  assert.deepEqual(filtered({ onlyDifferent: true }), ["tax"]);
  assert.deepEqual(filtered({ since: "2026-04-15" }), ["Totals"]);
  assert.deepEqual(filtered({ since: "2026-05-01" }), ["Totals"], "the day itself counts, in every time zone");
  assert.deepEqual(valuesOf(rows, "group"), ["Access Rule", "Recommended Items Rule"]);
});

test("filters from the page are checked", () => {
  assert.deepEqual(parseFilters({ area: 3, since: "<b>", onlyDifferent: "yes" }), NO_FILTERS);
  assert.deepEqual(parseFilters(null), NO_FILTERS);
});

test("every row starts ticked; Select All and Deselect All act on the rows that the filters show", () => {
  const view = newView(rows);
  assert.equal(chosenRows(rows, view).length, 5);
  const commerce = { ...view, filters: { ...NO_FILTERS, area: "Commerce" } };
  const off = withAll(rows, commerce, false);
  assert.equal(chosenRows(rows, off).length, 0);
  assert.equal(chosenRows(rows, { ...off, filters: NO_FILTERS }).length, 3, "hidden rows keep their tick");
  assert.deepEqual(names(chosenRows(rows, withTick(off, 1, true))), ["Check"]);
});

test("a column sorts both ways, numbers and dates the highest first", () => {
  const byCount = withSort(newView(rows), "occurrences");
  assert.deepEqual(visibleRows(rows, byCount).map((row) => row.occurrences), [14, 13, 12, 11, 10]);
  assert.deepEqual(visibleRows(rows, withSort(byCount, "occurrences")).map((row) => row.occurrences), [10, 11, 12, 13, 14]);
  assert.deepEqual(visibleRows(rows, withSort(newView(rows), "lines")).map((row) => row.lines), [40, 30, 20, 10, 0]);
  assert.equal(visibleRows(rows, withSort(newView(rows), "modified"))[0].name, "Totals");
  assert.equal(visibleRows(rows, withSort(newView(rows), "name"))[0].name, "Check");
});
