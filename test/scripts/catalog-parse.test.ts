import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseCategoryPage,
  parseIndexPage,
  decodeEntities,
  htmlToText,
  normalizeName,
} from "../../scripts/catalog/parse.ts";

const html = readFileSync(new URL("../fixtures/catalog-sample.htm", import.meta.url), "utf8");
const url = "https://example.test/String.htm";
const known = new Map(["atoi", "encodebase64", "break", "isnull"].map((n) => [normalizeName(n), n]));

test("decodeEntities handles named, decimal and nbsp entities", () => {
  assert.equal(decodeEntities("a &amp; b &lt;c&gt; &#160;d &quot;e&quot;"), "a & b <c>  d \"e\"");
});

test("htmlToText strips tags and collapses whitespace", () => {
  assert.equal(htmlToText("<p>Hello  <code>x</code>\n world</p>"), "Hello x world");
});

test("normalizeName ignores case, accents, parentheses and trailing brackets", () => {
  assert.equal(normalizeName("asín"), "asin");
  assert.equal(normalizeName("recordset()"), "recordset");
  assert.equal(normalizeName("getdate (for bmql)"), "getdate");
  assert.equal(normalizeName("string[n][n])"), "string[n][n]");
  assert.equal(normalizeName("getDate"), "getdate");
});

test("parseCategoryPage returns one entry per known function in order", () => {
  const entries = parseCategoryPage(html, "String", url, known);
  assert.deepEqual(entries.map((e) => e.name), ["atoi", "encodebase64", "break", "isnull"]);
});

test("parseCategoryPage without a known-name map keeps every toggler as an entry", () => {
  const entries = parseCategoryPage(html, "String", url);
  assert.equal(entries.length, 5);
});

test("parseCategoryPage extracts description, syntax, params and return type", () => {
  const atoi = parseCategoryPage(html, "String", url, known)[0];
  assert.equal(atoi.category, "String");
  assert.equal(atoi.sourceUrl, `${url}#atoi`);
  assert.equal(atoi.description, "This function converts text that represents a number into an integer value.");
  assert.deepEqual(atoi.syntaxes, ["atoi(str)"]);
  assert.deepEqual(atoi.parameters, [{ name: "str", type: "String", description: "Given input string that is to be parsed." }]);
  assert.equal(atoi.returnType, "Integer");
  assert.deepEqual(atoi.remarks, ["An empty string will throw an exception error."]);
});

test("parseCategoryPage handles 'Syntax</b>:' variant, entities and code examples", () => {
  const enc = parseCategoryPage(html, "String", url, known)[1];
  assert.deepEqual(enc.syntaxes, ['encodebase64("str")']);
  assert.equal(enc.parameters[0].description, "Input & string.");
  assert.equal(enc.examples.length, 1);
  assert.equal(enc.examples[0], 'a = "x";\n\nb = encodebase64(a);\nreturn "";');
  assert.ok(enc.remarks.some((r) => r.includes("returns YWJj")));
});

test("parseCategoryPage flags image-only examples and empty fields", () => {
  const brk = parseCategoryPage(html, "String", url, known)[2];
  assert.equal(brk.hasImageExamples, true);
  assert.deepEqual(brk.syntaxes, []);
  assert.deepEqual(brk.parameters, []);
  assert.equal(brk.returnType, null);
});

test("parseCategoryPage handles heading-style Syntax/Return Type and merges unknown sections", () => {
  const isnull = parseCategoryPage(html, "String", url, known)[3];
  assert.deepEqual(isnull.syntaxes, ["isnull(String (or Date))"]);
  assert.equal(isnull.returnType, "Boolean");
  assert.ok(isnull.remarks.includes("Extra text for isnull."));
  assert.deepEqual(isnull.examples, ["x = isnull(a);"]);
});

test("parseIndexPage reads function, category link and description rows", () => {
  const index = `<table><tr><td>acos</td><td><a href="Math.htm">Math</a></td><td>Returns the arc-cosine.</td></tr>
  <tr><td>asín</td><td><a href="Others.htm#x">Others</a></td><td>Arc-sine &amp; more.</td></tr></table>`;
  assert.deepEqual(parseIndexPage(index), [
    { name: "acos", category: "Math", page: "Math.htm", description: "Returns the arc-cosine." },
    { name: "asín", category: "Others", page: "Others.htm", description: "Arc-sine & more." },
  ]);
});
