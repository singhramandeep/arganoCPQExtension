// The Change request document: which lines are in it, what is suggested, and that customer text cannot break the format.
import { test } from "node:test";
import assert from "node:assert/strict";
import { changeRequestMarkdown, changeRequestPdf, changeScript, conditionsOf, linesOfScript, locationOf, unprintable } from "../../src/shared/change-request.ts";
import type { ChangeRequest } from "../../src/shared/change-request.ts";
import { searchResults } from "../../src/shared/bml-search.ts";
import { NO_FILTERS, rowsOf } from "../../src/shared/search-table.ts";

const QUERY = { all: ["/cpq/"], any: [], none: [], newestFirst: false };
const PAIRS = [{ from: "/cpq/", to: "/cpq/rest" }];

test("every line with a keyword is there, with two lines around it", () => {
  const code = Array.from({ length: 30 }, (_, i) => (i === 9 || i === 12 || i === 25 ? `u = "/cpq/${i}";` : `x = ${i};`)).join("\r\n");
  const groups = linesOfScript(code, QUERY, []);
  assert.deepEqual(groups.map((g) => [g[0].number, g[g.length - 1].number]), [[8, 15], [24, 28]]);
  assert.deepEqual(groups.flat().filter((l) => l.isMatch).map((l) => l.number), [10, 13, 26]);
  assert.ok(groups.flat().every(({ text }) => !text.includes("\r")));
});

test("a suggestion follows the pairs in order, and a line that has the new text is only marked", () => {
  const line = (code: string, pairs = PAIRS, query: object = QUERY) => linesOfScript(code, { ...QUERY, ...query }, pairs).flat().find((l) => l.isMatch);
  assert.equal(line('u = "/cpq/v1";')?.suggested, 'u = "/cpq/restv1";');
  const twice = line('u = "/cpq/rest";');
  assert.deepEqual([twice?.isUnsure, twice?.suggested], [true, undefined]);
  assert.equal(line('u = "/cpq/rest/v1";', [{ from: "/cpq/rest", to: "/cpq" }])?.suggested, 'u = "/cpq/v1";', "shorter is not already done");
  assert.equal(line("a = /cpq/;", [{ from: "/cpq/", to: "$&$1" }])?.suggested, "a = $&$1;", "no special signs");
  assert.equal(line("b = old;", [{ from: "old", to: "" }], { all: ["zzz"] })?.suggested, "b = ;", "also without a keyword on the line");
  assert.equal(line("OLD = /cpq/;", [{ from: "old", to: "new" }], { matchCase: true })?.suggested, undefined);
});

const results = searchResults([
  { path: "Commerce Library Function : Quote : Transaction : Totals | x", scriptText: 'a = "/cpq/";\nb = "```";\n', dateAdded: "2026-01-02", dateModified: "2026-02-03" },
  { path: "Configuration Rule Action : allEquipment:lamps : Recommendation Rule (Volt)", scriptText: 'a = "/cpq/rest";' },
]);
const rows = rowsOf(results, () => null);
const request: ChangeRequest = {
  title: "Rest <b>", customer: "Acme", environment: "DEV", author: "Sam", createdAt: "2026-12-28 20:00", searchedAt: "2026-12-28 19:59",
  description: "About", callToAction: "1. Change *all*", pairs: PAIRS, conditions: conditionsOf({ ...QUERY, none: ["test"], names: { all: ["CONFIG"], any: [], none: [] }, wholeWord: true }, { ...NO_FILTERS, area: "Commerce" }),
  scripts: rows.map((row, i) => changeScript(row, results[i], QUERY, PAIRS)),
};

test("the location says where a script is, and never invents a level", () => {
  assert.equal(locationOf(rows[0]), "Commerce > Transaction > Library function");
  assert.match(locationOf(rows[1]), /^.*lamps.* > Product Family > Recommendation Rule/);
  const all = { ...rows[1], place: "All Products", level: "All Products", group: "Constraint Rule", type: "Configuration Rule Action" };
  assert.equal(locationOf(all), "All Products > Constraint Rule > Configuration Rule Action");
  assert.doesNotMatch(locationOf({ ...rows[0], level: "Level not given by CPQ" }), /not given/);
});

test("the Markdown has everything, in order, and code cannot end its block", () => {
  const text = changeRequestMarkdown(request);
  const at = ["# Rest \\<b\\>", "**Author:** Sam", "## Call to action", "1. Change *all*", "## Text to replace", "## Search", "Code contains all of: /cpq/", "## Summary: 2 scripts", "### 1. Totals \\| x", "- [ ] Done", "Location (experimental)", "Suggested:", "### 2.", "Check by hand"].map((part) => text.indexOf(part));
  assert.ok(at.every((place, i) => place >= 0 && (i === 0 || place > at[i - 1])), JSON.stringify(at));
  assert.match(text, /^````$/m, "a longer fence around three backticks");
  assert.match(text, /^> 1 \| a = "\/cpq\/";$/m);
  assert.match(text, /experimental: they come from/);
});

test("the PDF is one, also with long code, and says when it cannot print a character", () => {
  const pdf = new TextDecoder("latin1").decode(changeRequestPdf(request));
  assert.match(pdf, /^%PDF-1\.4/);
  assert.match(pdf, /Call to action/);
  assert.deepEqual(unprintable(request), []);
  const other = { ...request, callToAction: "नमस्ते ok" };
  assert.ok(unprintable(other).length > 0);
  assert.match(new TextDecoder("latin1").decode(changeRequestPdf(other)), /cannot be printed/);
  const long = { ...results[0], code: `x = "/cpq/${"y".repeat(20000)}";\n`.repeat(3) };
  const big = new TextDecoder("latin1").decode(changeRequestPdf({ ...request, scripts: [changeScript(rows[0], long, QUERY, [])] }));
  const heights = [...big.matchAll(/ (-?\d+(?:\.\d+)?) Td/g)].map((m) => Number(m[1]));
  assert.ok(Math.min(...heights) > 0, "nothing below the page");
});
