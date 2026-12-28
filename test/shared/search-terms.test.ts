import { test } from "node:test";
import assert from "node:assert/strict";
import { keywordsOf, mergeAnswers, problemWith, requestsFor, searchTitle, termsFrom } from "../../src/shared/search-request.ts";
import { isNameMatch, matcherOf } from "../../src/shared/search-terms.ts";
import type { SearchTerms } from "../../src/shared/search-terms.ts";

const terms = (given: Partial<SearchTerms>): SearchTerms => ({ all: [], any: [], none: [], ...given });
const isMatch = (given: Partial<SearchTerms>, code: string, isFromCpq = false): boolean => matcherOf(terms(given)).isMatch(code, isFromCpq);

test("a box has one keyword per line, which can have spaces", () => {
  assert.deepEqual(keywordsOf(" tax rate \r\n\r\nprint\ntax rate"), ["tax rate", "print"]);
  assert.deepEqual(keywordsOf(undefined), []);
  assert.deepEqual(termsFrom({ all: "tax", none: 3, matchCase: "yes", wholeWord: true }), { all: ["tax"], any: [], none: [], matchCase: false, wholeWord: true, ignoreComments: false });
});

test("CPQ needs a text to look for, and is not asked too often", () => {
  assert.match(problemWith(terms({ none: ["print"] })) ?? "", /Enter a keyword/);
  assert.match(problemWith(terms({ any: Array.from({ length: 11 }, (_, i) => `k${i}`) })) ?? "", /at most 10/);
  assert.equal(problemWith(terms({ all: ["tax"], none: ["print"] })), null);
});

test("CPQ is asked for the longest of all, or for each of any", () => {
  assert.deepEqual(requestsFor(terms({ all: ["tax", "getRate", "x"], any: ["a", "b"] })), ["getRate"]);
  assert.deepEqual(requestsFor(terms({ any: ["a", "b"] })), ["a", "b"]);
});

test("all, any and not work together", () => {
  const given = { all: ["tax", "rate"], any: ["usa", "india"], none: ["print"] };
  assert.equal(isMatch(given, "TAX rate India"), true);
  assert.equal(isMatch(given, "tax india"), false);
  assert.equal(isMatch(given, "tax rate"), false);
  assert.equal(isMatch(given, "tax rate usa print"), false);
  assert.equal(searchTitle(terms(given)), "tax + rate, usa or india, not print");
});

test("what CPQ found is trusted for the text it was asked for, but not for the other conditions", () => {
  assert.equal(isMatch({ all: ["tax"] }, "other", true), true);
  assert.equal(isMatch({ all: ["tax", "longer"] }, "longer", true), false);
  assert.equal(isMatch({ all: ["tax"], none: ["other"] }, "other", true), false);
  assert.equal(isMatch({ all: ["tax"], matchCase: true }, "TAX", true), false);
});

test("match case, whole word and ignore comments", () => {
  assert.equal(isMatch({ all: ["Tax"], matchCase: true }, "tax"), false);
  assert.equal(isMatch({ all: ["tax"], wholeWord: true }, "taxRate = pre_tax;"), false);
  assert.equal(isMatch({ all: ["tax"], wholeWord: true }, "x = tax;"), true);
  assert.equal(isMatch({ all: ["(tax"], wholeWord: true }, "f(tax)"), true, "an end that is not a word needs no word boundary");
  assert.equal(isMatch({ all: ["tax"], ignoreComments: true }, "// tax\nx = 1; /* tax */"), false);
  assert.equal(isMatch({ all: ["tax"], ignoreComments: true }, 'x = "// tax";'), true, "a string is not a comment");
  assert.equal(isMatch({ all: ["x"], none: ["print"], ignoreComments: true }, "x = 1; // print x"), true);
  assert.equal(isMatch({ all: ["a.b$("] }, "a.b$(1)"), true, "a keyword is a text, not a pattern");
});

test("occurrences are counted per keyword, and marks do not overlap", () => {
  const matcher = matcherOf(terms({ all: ["tax"], any: ["taxRate", "x"], none: ["print"], ignoreComments: true }));
  const code = "/* tax */ taxRate = tax;";
  assert.deepEqual(matcher.counts(code), [{ term: "tax", count: 2 }, { term: "taxRate", count: 1 }, { term: "x", count: 2 }]);
  assert.deepEqual(matcher.ranges(code).map(([start, end]) => code.slice(start, end)), ["taxRate", "tax"]);
});

test("the answers of several requests are one list, in the order that was asked", () => {
  const item = (path: string, dateAdded?: string) => ({ path, dateAdded });
  const [a, b, c] = [item("a", "2026-01-01"), item("b", "2026-01-02"), item("c", "2026-01-03")];
  assert.deepEqual(mergeAnswers([[a, c], [b, c]], false), [a, b, c]);
  assert.deepEqual(mergeAnswers([[a, c], [b, c]], true), [c, b, a]);
  assert.deepEqual(mergeAnswers([[a, a], [a]], false), [a, a], "two scripts that look the same stay two");
  assert.deepEqual(mergeAnswers([[item("z")], [a]], false), [item("z"), a], "without a date the order stays");
});

test("a search can ask for the name, also without a text in the code", () => {
  const names = termsFrom({ nameAll: "CONFIG", nameNone: "recommend" });
  assert.deepEqual(names.names, { all: ["CONFIG"], any: [], none: ["recommend"] });
  assert.equal(problemWith(names), null);
  assert.deepEqual(requestsFor(names), [" "], "every script");
  assert.equal(searchTitle(names), "name: CONFIG, not recommend");
  assert.equal(searchTitle({ ...names, all: ["tax"] }), "tax, name: CONFIG, not recommend");
  assert.deepEqual(requestsFor({ ...names, all: ["tax"] }), ["tax"]);
  assert.equal(termsFrom({ all: "tax" }).names, undefined);
  assert.match(problemWith(termsFrom({ nameNone: "recommend" })) ?? "", /Enter a keyword/);
  assert.ok(isMatch({}, "anything", true));
});

test("the name is that of CPQ, with the type of rule, without looking at capital letters", () => {
  const names = { all: ["config"], any: [], none: ["RECOMMEND"] };
  assert.ok(isNameMatch("Constraint Rule (Config Size)", names));
  assert.ok(!isNameMatch("Recommendation Rule (Config Size)", names));
  assert.ok(!isNameMatch("Constraint Rule (Size)", names));
  assert.ok(isNameMatch("Size", { all: [], any: ["x", "size"], none: [] }));
  assert.ok(isNameMatch("Size", undefined));
});

test("the counts have every keyword, also after the script was judged", () => {
  const matcher = matcherOf({ all: ["return"], any: ["return 3", "oddName"], none: [] });
  const code = "if (oddName) {}\nreturn oddName;";
  assert.equal(matcher.isMatch(code, true), true);
  assert.deepEqual(matcher.counts(code).map(({ count }) => count), [1, 0, 2]);
});
