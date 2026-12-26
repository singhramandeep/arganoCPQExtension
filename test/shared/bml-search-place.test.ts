import assert from "node:assert/strict";
import { test } from "node:test";
import { placeOfResult, searchResults } from "../../src/shared/bml-search.ts";
import type { KnownScript } from "../../src/shared/bml-search.ts";

const PATH = "Util Library Function : A";
const result = (code: string, added = "") => searchResults([{ path: PATH, scriptText: code, dateAdded: added }])[0];
const known = (name: string, code: string, added = ""): KnownScript => ({ segments: ["Util Library Function", name], location: PATH, added, code });
const place = (found: ReturnType<typeof result>, scripts: KnownScript[]) => placeOfResult(found, scripts, (s) => scripts.some((k) => k.segments.join("/") === s.join("/"))).at(-1);

test("a result is the script on disk with the same code, also when that one is the duplicate", () => {
  const both = [known("A.bml", "return 1;"), known("A (duplicate).bml", "return 2;")];
  assert.equal(place(result("return 2;"), both), "A (duplicate).bml");
  assert.equal(place(result("return 1;"), both), "A.bml");
});

test("a script that changed in CPQ is recognised by the date it was added", () => {
  const both = [known("A.bml", "return 1;", "2026-01-01"), known("A (duplicate).bml", "return 2;", "2026-02-02")];
  assert.equal(place(result("return 9;", "2026-02-02"), both), "A (duplicate).bml");
});

test("another script with the same location never takes the name of the first", () => {
  assert.equal(place(result("return 9;", "2026-03-03"), [known("A.bml", "return 1;", "2026-01-01")]), "A (duplicate).bml");
  assert.equal(place(result("return 9;", "2026-03-03"), [known("A.bml", "return 1;", "2026-01-01"), known("A (duplicate).bml", "return 2;", "2026-02-02")]), "A (duplicate 2).bml");
});

test("without dates, the script with the same name counts, and without a download the name stays", () => {
  assert.equal(place(result("return 9;"), [known("A.bml", "return 1;")]), "A.bml");
  assert.equal(place(result("return 9;"), []), "A.bml");
});
