import { test } from "node:test";
import assert from "node:assert/strict";
import { buildProcessAttributes, parseAttributeItem } from "../../src/shared/attributes.ts";

test("parseAttributeItem keeps only the 7 requested fields and extracts displayValue for type and usageType", () => {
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
  });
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
