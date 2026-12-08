import { test } from "node:test";
import assert from "node:assert/strict";
import { exampleItems, parseTopic } from "../../src/shared/resource-search.ts";

test("parseTopic reads the title, tags and body of a topic guide", () => {
  const topic = parseTopic("01-script-types.md", "# Script types\ntags: util library commerce\n\nBody text.\n");
  assert.equal(topic.title, "Script types");
  assert.deepEqual(topic.tags, ["util", "library", "commerce"]);
  assert.equal(topic.file, "01-script-types.md");
  assert.match(topic.text, /Body text/);
});

test("parseTopic falls back to the file name", () => {
  assert.equal(parseTopic("05-data-tables.md", "no heading\n").title, "data tables");
});

test("exampleItems summarise each example for a pick list", () => {
  const items = exampleItems([
    { kind: "util library", returnType: "String", params: [{ name: "a", type: "String" }], tags: ["json", "loops"], code: "\n\nx = 1;\nreturn x;\n" },
    { kind: "commerce library (transaction)", returnType: "Integer", params: [], tags: [], code: "return 1;" },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].label, "util library: returns String (a)");
  assert.equal(items[0].description, "json, loops");
  assert.equal(items[0].detail, "x = 1;");
  assert.equal(items[0].index, 0);
  assert.equal(items[1].description, "");
});
