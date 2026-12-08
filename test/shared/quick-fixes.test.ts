import { test } from "node:test";
import assert from "node:assert/strict";
import { quickFixesFor } from "../../src/shared/quick-fixes.ts";
import { addParameterToMetaText } from "../../src/shared/meta-actions.ts";
import { createMetaTemplate, parseMeta, serializeMeta } from "../../src/shared/meta.ts";
import type { Diagnostic } from "../../src/shared/diagnostics.ts";

const base = { severity: "warning" as const, message: "m", start: 0, end: 1 };
const diag = (code: string, data?: Record<string, string>): Diagnostic => ({ ...base, code, data });

test("missing metadata offers to generate it", () => {
  const fixes = quickFixesFor(diag("missing-metadata"), "/a/a.bml");
  assert.deepEqual(fixes, [{ title: "Generate metadata file", command: "argano.bml.generateMetadata", args: ["/a/a.bml"] }]);
});

test("an undeclared library offers to add it to libraryFunctions", () => {
  const fixes = quickFixesFor(diag("undeclared-library", { library: "util.helper" }), "/a/a.bml");
  assert.equal(fixes[0].command, "argano.bml.addLibraryToMeta");
  assert.deepEqual(fixes[0].args, ["/a/a.bml", "util.helper"]);
});

test("an undefined commerce attribute offers both attribute lists", () => {
  const fixes = quickFixesFor(diag("undefined-attribute", { name: "customerName" }), "/a/a.bml");
  assert.deepEqual(fixes.map((f) => f.args[2]), ["mainDocAttributes", "subDocAttributes"]);
  assert.ok(fixes.every((f) => f.command === "argano.bml.addAttributeToMeta"));
});

test("an undefined util variable offers to add a parameter", () => {
  const fixes = quickFixesFor(diag("undefined-variable", { name: "price" }), "/a/a.bml");
  assert.deepEqual(fixes[0], { title: "Add 'price' as a parameter", command: "argano.bml.addParameterToMeta", args: ["/a/a.bml", "price"] });
});

test("an undefined variable in a script without metadata offers to generate the metadata instead", () => {
  const fixes = quickFixesFor(diag("undefined-variable", { name: "price", metadata: "missing", layout: "util" }), "/a/a.bml");
  assert.deepEqual(fixes, [{ title: "Generate metadata file", command: "argano.bml.generateMetadata", args: ["/a/a.bml"] }]);
});

test("an undefined variable in a file outside the library layout has no metadata fix", () => {
  assert.deepEqual(quickFixesFor(diag("undefined-variable", { name: "foo", metadata: "missing", layout: "outside" }), "/a/a.bml"), []);
});

test("other diagnostics have no quick fixes", () => {
  assert.deepEqual(quickFixesFor(diag("syntax"), "/a/a.bml"), []);
});

test("addParameterToMetaText appends a String parameter once", () => {
  const text = serializeMeta(createMetaTemplate("util", "a", "A"));
  const updated = addParameterToMetaText(text, "price");
  assert.deepEqual(parseMeta(updated ?? "").meta?.parameters, [{ name: "price", type: "String" }]);
  assert.equal(addParameterToMetaText(updated ?? "", "price"), updated);
});
