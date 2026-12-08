import { test } from "node:test";
import assert from "node:assert/strict";
import { scanBml, mergeScans, emptyScan } from "../../scripts/redaction/scan.ts";

test("scanBml finds urls, hosts, emails and ip addresses", () => {
  const code = `url = "https://acme.example.org/api/v1?x=1"; mail = "john@acme.com"; ip = "10.1.2.3";`;
  const r = scanBml(code);
  assert.deepEqual(r.urls, ["https://acme.example.org/api/v1?x=1"]);
  assert.deepEqual(r.hosts, ["acme.example.org"]);
  assert.deepEqual(r.emails, ["john@acme.com"]);
  assert.deepEqual(r.ipAddresses, ["10.1.2.3"]);
});

test("scanBml separates comments, string literals and identifiers", () => {
  const code = [
    "// Customer Foo pricing",
    "/* block Foo note */",
    'fabricName = "Leather";',
    "return fabricName;",
  ].join("\n");
  const r = scanBml(code);
  assert.deepEqual(r.comments, ["Customer Foo pricing", "block Foo note"]);
  assert.equal(r.strings["Leather"], 1);
  assert.equal(r.identifiers["fabricName"], 2);
  assert.equal(r.identifiers["return"], undefined, "keywords are not identifiers");
  assert.equal(r.identifiers["Leather"], undefined, "string content is not an identifier");
});

test("scanBml ignores known names", () => {
  const r = scanBml("x = json(); jsonput(x, \"k\", 1);", new Set(["json", "jsonput"]));
  assert.equal(r.identifiers["json"], undefined);
  assert.equal(r.identifiers["jsonput"], undefined);
  assert.equal(r.identifiers["x"], 2);
});

test("scanBml handles escaped quotes in strings", () => {
  const r = scanBml('s = "a \\"quoted\\" word"; t = 1;');
  assert.equal(Object.keys(r.strings).length, 1);
  assert.equal(r.identifiers["t"], 1);
});

test("mergeScans sums counts and dedupes lists", () => {
  const a = scanBml('x = "A"; // c1');
  const b = scanBml('x = "A"; y = "B";');
  const m = mergeScans(emptyScan(), a, b);
  assert.equal(m.strings["A"], 2);
  assert.equal(m.strings["B"], 1);
  assert.equal(m.identifiers["x"], 2);
  assert.deepEqual(m.comments, ["c1"]);
});
