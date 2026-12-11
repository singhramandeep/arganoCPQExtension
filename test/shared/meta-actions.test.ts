import { test } from "node:test";
import assert from "node:assert/strict";
import { addAttributeToMetaText, addLibraryToMetaText, buildMetadata, regenerateMetaText, syncMetaText } from "../../src/shared/meta-actions.ts";
import { parseMeta, serializeMeta, createMetaTemplate } from "../../src/shared/meta.ts";

test("buildMetadata reads the generated header when it exists", () => {
  const source = "// NAME: My Script\n// VARNAME: myScript\n// PARAM: a (String)\n// PARAM: n (Integer)\n// RETURN: Integer\nreturn n;\n";
  const meta = buildMetadata({ kind: "util", variableName: "myScript", source });
  assert.equal(meta.name, "My Script");
  assert.equal(meta.returnType, "Integer");
  assert.deepEqual(meta.parameters, [{ name: "a", type: "String" }, { name: "n", type: "Integer" }]);
});

test("buildMetadata suggests util parameters from variables that are read but never assigned", () => {
  const meta = buildMetadata({ kind: "util", variableName: "calc", source: "total = price * qty;\nreturn total + _system_x;\n" });
  assert.deepEqual(meta.parameters.map((p) => p.name), ["price", "qty"]);
  assert.equal(meta.name, "calc");
  assert.deepEqual(meta.attributes, ["_system_x"]);
});

test("buildMetadata derives libraries and commerce system attributes", () => {
  const meta = buildMetadata({ kind: "commerce", variableName: "step", source: "x = util.helper(1);\nreturn _system_user_name;\n" });
  assert.deepEqual(meta.libraryFunctions, ["util.helper"]);
  assert.deepEqual(meta.systemAttributes, ["_system_user_name"]);
  assert.deepEqual(meta.parameters, []);
  assert.deepEqual(meta.mainDocAttributes, []);
});

test("addLibraryToMetaText appends without duplicating and keeps other fields", () => {
  const text = serializeMeta({ ...createMetaTemplate("util", "a", "A"), libraryFunctions: ["util.old"] });
  const updated = addLibraryToMetaText(text, "util.new");
  assert.deepEqual(parseMeta(updated ?? "").meta?.libraryFunctions, ["util.old", "util.new"]);
  assert.equal(addLibraryToMetaText(updated ?? "", "util.new"), updated);
  assert.equal(addLibraryToMetaText("not json", "util.x"), null);
});

test("addAttributeToMetaText adds to the chosen commerce list once", () => {
  const text = serializeMeta(createMetaTemplate("commerce", "s", "S"));
  const updated = addAttributeToMetaText(text, "customerName", "mainDocAttributes");
  assert.deepEqual(parseMeta(updated ?? "").meta?.mainDocAttributes, ["customerName"]);
  assert.equal(addAttributeToMetaText(updated ?? "", "customerName", "mainDocAttributes"), updated);
});

test("syncMetaText is additive: it adds missing libraries and attributes and never removes declared ones", () => {
  const meta = { ...createMetaTemplate("util", "a", "A"), libraryFunctions: ["util.declaredButUnused"] };
  const synced = syncMetaText(serializeMeta(meta), "x = util.used(1);\nreturn _company_name;\n");
  const result = parseMeta(synced ?? "").meta;
  assert.deepEqual(result?.libraryFunctions, ["util.declaredButUnused", "util.used"]);
  assert.deepEqual(result?.attributes, ["_company_name"]);
});

test("syncMetaText returns null when nothing changes or the meta is invalid", () => {
  const meta = serializeMeta({ ...createMetaTemplate("util", "a", "A") });
  assert.equal(syncMetaText(meta, "return 1;\n"), null);
  assert.equal(syncMetaText("{ nope", "return 1;\n"), null);
});

test("syncMetaText leaves unrelated meta fields alone", () => {
  const meta = serializeMeta({ ...createMetaTemplate("commerce", "s", "S"), description: "keep me", mainDocAttributes: ["x"] });
  const synced = syncMetaText(meta, "return _system_user_name;\n");
  const result = parseMeta(synced ?? "").meta;
  assert.equal(result?.description, "keep me");
  assert.deepEqual(result?.mainDocAttributes, ["x"]);
  assert.deepEqual(result?.systemAttributes, ["_system_user_name"]);
});

test("buildMetadata populates mainDocAttributes and subDocAttributes from reads, writes, and line.<attr>", () => {
  const source = [
    "total = 0.0;",
    "for line in transactionLine {",
    "  docNum = line._document_number;",
    "  total = total + line.netPrice_l;",
    "}",
    "quoteTotal_t = total + discount_t;",
    "return string(quoteTotal_t);",
  ].join("\n");
  const known = { mainDoc: new Set(["quoteTotal_t", "discount_t"]), subDoc: new Set(["_document_number", "netPrice_l"]) };
  const meta = buildMetadata({ kind: "commerce", variableName: "calcTotal_c", source, knownAttributes: known });
  assert.deepEqual(meta.mainDocAttributes?.sort(), ["discount_t", "quoteTotal_t"]);
  assert.deepEqual(meta.subDocAttributes?.sort(), ["_document_number", "netPrice_l"]);
});

test("regenerateMetaText merges and preserves manual name, description, returnType, and parameter types", () => {
  const existing = serializeMeta({
    ...createMetaTemplate("util", "calc", "Custom Calc"),
    description: "Keep this description",
    returnType: "Float",
    parameters: [{ name: "rate", type: "Float" }],
    libraryFunctions: ["util.legacy"],
  });
  const source = "x = util.helper(rate, amount);\nreturn x + _company_name;\n";
  const regenerated = regenerateMetaText(existing, source, "util", "calc");
  const parsed = parseMeta(regenerated).meta;
  assert.equal(parsed?.name, "Custom Calc");
  assert.equal(parsed?.description, "Keep this description");
  assert.equal(parsed?.returnType, "Float");
  assert.deepEqual(parsed?.parameters, [
    { name: "rate", type: "Float" },
    { name: "amount", type: "String" },
  ]);
  assert.deepEqual(parsed?.libraryFunctions, ["util.legacy", "util.helper"]);
  assert.deepEqual(parsed?.attributes, ["_company_name"]);
});
