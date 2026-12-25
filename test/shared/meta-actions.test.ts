import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addAttributeToMetaText,
  addLibraryToMetaText,
  buildMetadata,
  regenerateMetaText,
  syncMetaText,
} from "../../src/shared/meta-actions.ts";
import { parseMeta, serializeMeta, createMetaTemplate } from "../../src/shared/meta.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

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

const WITH_PARAMETER = { name: "calc", variableName: "calc", description: "", returnType: "String", parameters: [{ name: "price_t", type: "String" }], libraryFunctions: [], mainDocAttributes: [], subDocAttributes: [], systemAttributes: [] };
const PRICE_AND_TOTAL = { mainDoc: new Set(["price_t", "total_t"]), subDoc: new Set<string>() };

test("a parameter with the name of an attribute is not added to the lists when the script assigns it", () => {
  const source = 'price_t = "2";\ntotal_t = price_t;\nreturn total_t;\n';
  const synced = parseMeta(syncMetaText(serializeMeta(WITH_PARAMETER), source, PRICE_AND_TOTAL)!).meta!;
  assert.deepEqual(synced.mainDocAttributes, ["total_t"]);
  const listed = serializeMeta({ ...WITH_PARAMETER, mainDocAttributes: ["price_t", "total_t"] });
  assert.equal(syncMetaText(listed, source, PRICE_AND_TOTAL), null, "a name that is already listed stays");
});

test("Regenerate does not add a parameter of the existing Meta file to the attribute lists", () => {
  for (const source of ['price_t = "2";\nreturn price_t;\n', "return price_t;\n"]) {
    const text = regenerateMetaText(serializeMeta(WITH_PARAMETER), source, "commerce", "calc", PRICE_AND_TOTAL);
    assert.deepEqual(parseMeta(text).meta!.mainDocAttributes, [], source);
  }
});

test("syncMetaText returns null when nothing changes or the meta is invalid", () => {
  const meta = serializeMeta({ ...createMetaTemplate("util", "a", "A") });
  assert.equal(syncMetaText(meta, "return \"\";\n"), null);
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

// attributes.json lists system attributes such as _document_number for both the header and the line.
const BOTH_LEVELS = { mainDoc: new Set(["_document_number", "orderType_t"]), subDoc: new Set(["_document_number", "netPrice_l"]) };
const LINE_ONLY_SOURCE = [
  "result = stringbuilder();",
  "for line in transactionLine {",
  "  sbappend(result, line._document_number, \"~netPrice_l~\", string(line.netPrice_l), \"|\");",
  "}",
  "return orderType_t + sbtostring(result);",
].join("\n");

test("an attribute in both lists that is only read as line.<attr> goes to subDocAttributes", () => {
  const meta = buildMetadata({ kind: "commerce", variableName: "price_c", source: LINE_ONLY_SOURCE, knownAttributes: BOTH_LEVELS });
  assert.deepEqual(meta.mainDocAttributes?.sort(), ["orderType_t"]);
  assert.deepEqual(meta.subDocAttributes?.sort(), ["_document_number", "netPrice_l"]);
});

test("on-save sync does not add a line-only _document_number to mainDocAttributes", () => {
  const meta = serializeMeta({ ...createMetaTemplate("commerce", "price_c", "Price"), subDocAttributes: ["_document_number"] });
  const result = parseMeta(syncMetaText(meta, LINE_ONLY_SOURCE, BOTH_LEVELS) ?? meta).meta;
  assert.ok(!(result?.mainDocAttributes ?? []).includes("_document_number"), "line._document_number must not be declared on the header");
});

test("an attribute in both lists that is read bare (the header) goes to mainDocAttributes", () => {
  const known = { mainDoc: new Set(["_shared_attr"]), subDoc: new Set(["_shared_attr"]) };
  const meta = buildMetadata({ kind: "commerce", variableName: "hdr_c", source: "return string(_shared_attr);", knownAttributes: known });
  assert.deepEqual(meta.mainDocAttributes, ["_shared_attr"]);
  assert.deepEqual(meta.subDocAttributes, []);
});

test("_document_number is never generated into mainDocAttributes, even when read bare", () => {
  const meta = buildMetadata({ kind: "commerce", variableName: "hdr_c", source: "return string(_document_number);", knownAttributes: BOTH_LEVELS });
  assert.deepEqual(meta.mainDocAttributes, []);
  assert.deepEqual(meta.subDocAttributes, []);
});

test("line._document_number goes to subDocAttributes even without attributes.json", () => {
  const meta = buildMetadata({ kind: "commerce", variableName: "price_c", source: LINE_ONLY_SOURCE });
  assert.ok(meta.subDocAttributes?.includes("_document_number"));
  assert.ok(!(meta.mainDocAttributes ?? []).includes("_document_number"));
});

test("save sync and Regenerate remove an existing _document_number from mainDocAttributes", () => {
  const existing = serializeMeta({ ...createMetaTemplate("commerce", "price_c", "Price"), mainDocAttributes: ["orderType_t", "_document_number"], subDocAttributes: ["_document_number"] });
  const synced = parseMeta(syncMetaText(existing, LINE_ONLY_SOURCE, BOTH_LEVELS) ?? existing).meta;
  assert.deepEqual(synced?.mainDocAttributes, ["orderType_t"]);
  assert.ok(synced?.subDocAttributes?.includes("_document_number"));
  const regenerated = parseMeta(regenerateMetaText(existing, LINE_ONLY_SOURCE, "commerce", "price_c", BOTH_LEVELS)).meta;
  assert.deepEqual(regenerated?.mainDocAttributes, ["orderType_t"]);
  assert.ok(regenerated?.subDocAttributes?.includes("_document_number"));
});

test("the add-attribute quick fix never puts _document_number in mainDocAttributes", () => {
  const text = serializeMeta(createMetaTemplate("commerce", "s", "S"));
  assert.deepEqual(parseMeta(addAttributeToMetaText(text, "_document_number", "mainDocAttributes") ?? text).meta?.mainDocAttributes, []);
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

test("known system attributes go to systemAttributes and never mainDocAttributes", () => {
  const source = [
    "id = _system_buyside_id;",
    "cust = _transaction_customer_id;",
    "for line in transactionLine {",
    "  doc = line._document_number;",
    "  p = line.netPrice_l;",
    "}",
    "return discount_t + id + cust;",
  ].join("\n");
  const known = {
    mainDoc: new Set(["discount_t", "_system_buyside_id", "_transaction_customer_id"]),
    subDoc: new Set(["_document_number", "netPrice_l"]),
    system: new Set(["_system_buyside_id", "_transaction_customer_id"]),
  };
  const meta = buildMetadata({ kind: "commerce", variableName: "calc_c", source, knownAttributes: known });
  assert.deepEqual(meta.systemAttributes?.sort(), ["_system_buyside_id", "_transaction_customer_id"]);
  assert.deepEqual(meta.mainDocAttributes?.sort(), ["discount_t"]);
  assert.deepEqual(meta.subDocAttributes?.sort(), ["_document_number", "netPrice_l"]);

  const existing = serializeMeta({ ...createMetaTemplate("commerce", "calc_c", "Calc") });
  const synced = parseMeta(syncMetaText(existing, source, known) ?? existing).meta;
  assert.deepEqual(synced?.systemAttributes?.sort(), ["_system_buyside_id", "_transaction_customer_id"]);
  assert.deepEqual(synced?.mainDocAttributes?.sort(), ["discount_t"]);
  assert.deepEqual(synced?.subDocAttributes?.sort(), ["_document_number", "netPrice_l"]);
});

test("save sync, Regenerate, and buildMetadata never allow _document_number in systemAttributes", () => {
  const source = "for line in transactionLine {\n  doc = line._document_number;\n}\nreturn \"\";\n";
  const poisonedKnown = {
    mainDoc: new Set(["_document_number"]),
    subDoc: new Set(["_document_number"]),
    system: new Set(["_document_number", "_system_buyside_id"]),
  };
  const built = buildMetadata({ kind: "commerce", variableName: "doc_c", source, knownAttributes: poisonedKnown });
  assert.ok(!(built.systemAttributes ?? []).includes("_document_number"), "buildMetadata must never put _document_number in systemAttributes");
  assert.ok(!(built.mainDocAttributes ?? []).includes("_document_number"), "buildMetadata must never put _document_number in mainDocAttributes");

  const existing = serializeMeta({
    ...createMetaTemplate("commerce", "doc_c", "Doc"),
    systemAttributes: ["_document_number", "_system_buyside_id"],
    subDocAttributes: ["_document_number"],
  });
  const synced = parseMeta(syncMetaText(existing, source, poisonedKnown) ?? existing).meta;
  assert.deepEqual(synced?.systemAttributes, ["_system_buyside_id"]);
  assert.ok(synced?.subDocAttributes?.includes("_document_number"));

  const regenerated = parseMeta(regenerateMetaText(existing, source, "commerce", "doc_c", poisonedKnown)).meta;
  assert.deepEqual(regenerated?.systemAttributes, ["_system_buyside_id"]);
  assert.ok(regenerated?.subDocAttributes?.includes("_document_number"));
});

test("WorkspaceIndex.lookupCommerceAttribute classifies _document_number under subDocAttributes only", () => {
  const index = new WorkspaceIndex();
  index.upsertFile(
    "/ws/acme/dev/metadata/oraclecpqo/attributes.json",
    JSON.stringify({
      processVarName: "oraclecpqo",
      transactionVarName: "transaction",
      transactionLineVarName: "transactionLine",
      transaction: [{ label: "Doc", description: "", userDefault: null, variableName: "_document_number", type: "Text", usageType: "System", dateModified: null }],
      transactionLine: [{ label: "Doc", description: "", userDefault: null, variableName: "_document_number", type: "Text", usageType: "System", dateModified: null }],
    }),
  );
  const entry = index.lookupCommerceAttribute("/ws/acme/dev/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/a_c/a_c.bml", "_document_number");
  assert.equal(entry?.scope, "subDocAttributes");
});
