import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildProcessAttributes,
  parseAttributeItem,
  parseMenuItem,
  parseProcessAttributesJson,
} from "../../src/shared/attributes.ts";

test("parseAttributeItem keeps only the requested fields and extracts displayValue for type and usageType", () => {
  const raw = {
    label: "Document Number",
    description: "Unique doc number",
    userDefault: null,
    variableName: "_document_number",
    required: true,
    orderNumber: 1,
    type: { lookupCode: "CmTextAttribute", displayValue: "Text" },
    usageType: { lookupCode: "0", displayValue: "System" },
    dateModified: "2020-10-23",
    links: [{ rel: "self", href: "https://example.com" }],
  };
  assert.deepEqual(parseAttributeItem(raw), {
    label: "Document Number",
    description: "Unique doc number",
    userDefault: null,
    variableName: "_document_number",
    type: "Text",
    usageType: "System",
    dateModified: "2020-10-23",
    required: true,
  });
});

test("buildProcessAttributes saves `required` as CPQ sent it; without it, as in older files, the attribute still loads", () => {
  const saved = buildProcessAttributes("oraclecpqo", "transaction", "transactionLine", [{ variableName: "a_t", required: true }, { variableName: "b_t", required: false }, { variableName: "c_t" }], []);
  assert.deepEqual(saved.transaction.map((a) => a.required), [true, false, undefined]);
  const reloaded = parseProcessAttributesJson(JSON.stringify(saved));
  assert.deepEqual(reloaded?.transaction.map((a) => a.required), [true, false, undefined]);
});

test("parseAttributeItem skips entries without a variableName", () => {
  assert.equal(parseAttributeItem(null), null);
  assert.equal(parseAttributeItem({ label: "No var" }), null);
});

test("buildProcessAttributes combines transaction and transactionLine attributes into one object", () => {
  const result = buildProcessAttributes(
    "oraclecpqo",
    "transaction",
    "transactionLine",
    [{ label: "Total", description: "", userDefault: "0", variableName: "total_t", type: { displayValue: "Currency" }, usageType: { displayValue: "General" }, dateModified: "2024-01-01" }],
    [{ label: "Qty", description: "", userDefault: "1", variableName: "requestedQuantity_l", type: { displayValue: "Integer" }, usageType: { displayValue: "System" }, dateModified: "2024-01-02" }],
  );
  assert.equal(result.processVarName, "oraclecpqo");
  assert.equal(result.transactionVarName, "transaction");
  assert.equal(result.transactionLineVarName, "transactionLine");
  assert.equal(result.transaction.length, 1);
  assert.equal(result.transaction[0].variableName, "total_t");
  assert.equal(result.transaction[0].type, "Currency");
  assert.equal(result.transactionLine.length, 1);
  assert.equal(result.transactionLine[0].variableName, "requestedQuantity_l");
  assert.equal(result.transactionLine[0].usageType, "System");
});

test("parseMenuItem extracts displayText and value from CPQ menu item responses", () => {
  assert.deepEqual(parseMenuItem({ displayText: "Approved", value: "approved" }), {
    displayText: "Approved",
    value: "approved",
  });
  assert.deepEqual(parseMenuItem({ label: "Draft", variableName: "draft" }), {
    displayText: "Draft",
    value: "draft",
  });
  assert.equal(parseMenuItem(null), null);
  assert.equal(parseMenuItem({}), null);
});

test("parseProcessAttributesJson parses valid attributes.json including menuItems and rejects invalid input", () => {
  const json = JSON.stringify({
    processVarName: "oraclecpqo",
    transactionVarName: "transaction",
    transactionLineVarName: "transactionLine",
    transaction: [
      {
        label: "Status",
        description: "Quote status",
        userDefault: "draft",
        variableName: "status_t",
        type: "Menu",
        usageType: "System",
        dateModified: "2025-02-01",
        menuItems: [{ displayText: "Draft", value: "draft" }],
      },
    ],
    transactionLine: [],
  });
  const parsed = parseProcessAttributesJson(json);
  assert.notEqual(parsed, null);
  assert.equal(parsed?.transaction[0].menuItems?.length, 1);
  assert.deepEqual(parsed?.transaction[0].menuItems?.[0], { displayText: "Draft", value: "draft" });
  assert.equal(parseProcessAttributesJson("{bad"), null);
  assert.equal(parseProcessAttributesJson(JSON.stringify({ transaction: [] })), null);
});

test("the ID of CPQ is kept, also when the saved file is read again, and a file of an older version says it has none", () => {
  const withId = { ...buildProcessAttributes("oraclecpqo", "transaction", "transactionLine", [{ id: 41, variableName: "region" }, { variableName: "noId" }, { id: "x", variableName: "textId" }], []), hasIds: true };
  const read = parseProcessAttributesJson(JSON.stringify(withId));
  assert.deepEqual(read?.transaction.map((a) => a.id), [41, undefined, undefined]);
  assert.equal(read?.hasIds, true);
  const { hasIds: _, ...older } = withId;
  assert.equal(parseProcessAttributesJson(JSON.stringify(older))?.hasIds, undefined);
});
