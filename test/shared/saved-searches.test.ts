// Saved searches: what is stored and shared, and what happens with it in another environment.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySelection, exportText, freeName, isSameDraft, parseDraft, parsePairs, parseSavedSearches, readExport, selectionOf, usableFilters } from "../../src/shared/saved-searches.ts";
import type { SearchDraft } from "../../src/shared/saved-searches.ts";
import { NO_FILTERS, rowsOf } from "../../src/shared/search-table.ts";
import { searchResults } from "../../src/shared/bml-search.ts";
import { callToActionPrompt, readCallToAction } from "../../src/shared/call-to-action.ts";

const DRAFT: SearchDraft = parseDraft({
  name: " Rest  paths ", description: "Old paths", callToAction: "Replace them.",
  query: { all: ["/cpq/"], any: [], none: ["test"], names: { all: ["config"], any: [], none: [] }, wholeWord: true },
  filters: { area: "Commerce", since: "2026-01-02" }, sort: { column: "name", isDown: true },
  pairs: [{ from: "/cpq/", to: "/cpq/rest" }, { from: "", to: "x" }], selection: { known: ["a", "b"], off: ["b"] },
}) ?? assert.fail("a good draft");

test("a draft keeps what the user entered, and drops what cannot be used", () => {
  assert.equal(DRAFT.name, "Rest paths");
  assert.deepEqual(DRAFT.pairs, [{ from: "/cpq/", to: "/cpq/rest" }]);
  assert.equal(DRAFT.query.wholeWord, true);
  assert.equal(parseDraft({ name: "x", query: { none: ["a"] } }), null, "nothing to search for");
  assert.equal(parseDraft({ name: " ", query: { all: ["a"] } }), null);
  assert.equal(parseDraft({ name: "x", query: { all: ["a"] }, sort: { column: "evil" } })?.sort, null);
  assert.equal(parsePairs(Array.from({ length: 30 }, (_, i) => ({ from: `a${i}`, to: "" }))).length, 10);
  assert.deepEqual(parseSavedSearches([{ id: "1", ...DRAFT }, { ...DRAFT }, 5, null]).map(({ id }) => id), ["1"]);
});

test("a file has one search, and script names only when the user wants them", () => {
  assert.doesNotMatch(exportText(DRAFT, false), /selection|"known"/);
  assert.deepEqual(readExport(exportText(DRAFT, true)), { search: DRAFT });
  assert.deepEqual(readExport(`\uFEFF${exportText(DRAFT, false)}`), { search: { ...DRAFT, selection: null } });
  const newer = exportText(DRAFT, false).replace('"version": 1', '"version": 2');
  for (const [text, about] of [["{", /not valid JSON/], ["{}", /not a saved search/], [newer, /newer version/], [exportText(DRAFT, false).replace('"Rest paths"', '""'), /damaged/]] as const) {
    const read = readExport(text);
    assert.match("problem" in read ? read.problem : "", about);
  }
});

test("a taken name gets a number", () => {
  assert.equal(freeName("Rest", ["rest", "Rest (2)"]), "Rest (3)");
  assert.equal(freeName("Rest", []), "Rest");
  assert.ok(freeName("x".repeat(100), ["x".repeat(100)]).length <= 100);
});

test("the selection goes by path, marks what is new, and keeps what it knows of another environment", () => {
  const before = { known: ["a", "b", "z"], off: ["b", "z"] };
  const { selected, fresh } = applySelection(before, ["a", "b", "c"]);
  assert.deepEqual([[...selected], [...fresh]], [[0, 2], [2]]);
  const after = selectionOf(["a", "b", "c"], new Set([1, 2]), before);
  assert.deepEqual([[...after.off].sort(), [...after.known].sort()], [["a", "z"], ["a", "b", "c", "z"]]);
});

test("unsaved changes are found, but not the order of the paths", () => {
  assert.ok(isSameDraft(DRAFT, { ...DRAFT, selection: { known: ["c"], off: ["b"] } }));
  assert.ok(!isSameDraft(DRAFT, { ...DRAFT, callToAction: "Other" }));
  assert.ok(!isSameDraft(DRAFT, { ...DRAFT, selection: null }));
});

test("a filter that these results do not have is named and not applied", () => {
  const rows = rowsOf(searchResults([{ path: "Util Library Function : one", scriptText: "x" }]), () => null);
  const { filters, unused } = usableFilters({ ...NO_FILTERS, area: "Util", place: "Quote", since: "2026-01-02" }, rows);
  assert.deepEqual([filters.area, filters.place, filters.since, unused], ["Util", "", "2026-01-02", [{ filter: "place", value: "Quote" }]]);
});

test("the AI gets the texts, the keywords and the types, never a path or a name of a script", () => {
  const prompt = callToActionPrompt("improve", { ...DRAFT, selection: { known: ["Secret Script"], off: ["Secret Script"] } }, ["Util > Library function", "Util > Library function"]);
  assert.match(prompt, /Replace them\./);
  assert.match(prompt, /"\/cpq\/" becomes "\/cpq\/rest"/);
  assert.match(prompt, /Util > Library function: 2/);
  assert.doesNotMatch(prompt, /Secret Script/);
  assert.equal(readCallToAction("```\nDo it.\n```"), "Do it.");
  assert.equal(readCallToAction("## Call to action\n\nDo it."), "Do it.");
  assert.equal(readCallToAction("  "), null);
});
