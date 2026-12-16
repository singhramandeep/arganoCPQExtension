import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeEnvironmentVariables,
  extractIdentifiersFromBml,
  parseExistingUserDescriptions,
  renderCommonVariablesMarkdown,
} from "../../src/shared/analyze-code.ts";
import type { ProcessAttributesFile } from "../../src/shared/attributes.ts";

const sampleAttrs: ProcessAttributesFile = {
  processVarName: "oraclecpqo",
  transactionVarName: "transaction",
  transactionLineVarName: "transactionLine",
  transaction: [
    { label: "Total Amount", description: "Quote total", userDefault: "0", variableName: "total_t", type: "Currency", usageType: "General", dateModified: "2024-01-01" },
    { label: "Unused Header", description: "Not used", userDefault: null, variableName: "unused_t", type: "Text", usageType: "General", dateModified: "2024-01-01" },
  ],
  transactionLine: [
    { label: "Net Extended Price", description: "", userDefault: "0", variableName: "netExtendedPrice_l", type: "Currency", usageType: "General", dateModified: "2024-01-01" },
    { label: "Requested Qty", description: "Line quantity", userDefault: "1", variableName: "requestedQuantity_l", type: "Integer", usageType: "System", dateModified: "2024-01-01" },
  ],
};

test("extractIdentifiersFromBml collects identifiers and ignores comments and strings", () => {
  const ids = extractIdentifiersFromBml('// ignored_t\nx = total_t + line.netExtendedPrice_l; s = "unused_t";');
  assert.ok(ids.has("total_t"));
  assert.ok(ids.has("netExtendedPrice_l"));
  assert.ok(!ids.has("ignored_t"));
  assert.ok(!ids.has("unused_t"));
});

test("analyzeEnvironmentVariables matches used attributes, sorts by usage, and defaults User Description", () => {
  const scripts = [
    { bml: "x = total_t + line.netExtendedPrice_l + line.requestedQuantity_l;" },
    { bml: "y = line.netExtendedPrice_l;" },
  ];
  const result = analyzeEnvironmentVariables(scripts, sampleAttrs, null);
  assert.equal(result.header.length, 1);
  assert.equal(result.header[0].variableName, "total_t");
  assert.equal(result.header[0].usedIn, 1);
  assert.equal(result.header[0].userDescription, "Quote total");

  assert.equal(result.line.length, 2);
  assert.equal(result.line[0].variableName, "netExtendedPrice_l");
  assert.equal(result.line[0].usedIn, 2);
  assert.equal(result.line[0].userDescription, "Net Extended Price");
  assert.equal(result.line[1].variableName, "requestedQuantity_l");
  assert.equal(result.line[1].usedIn, 1);
});

test("parseExistingUserDescriptions preserves user-edited descriptions across re-runs", () => {
  const first = analyzeEnvironmentVariables([{ bml: "x = total_t + line.netExtendedPrice_l;" }], sampleAttrs, null);
  const md = renderCommonVariablesMarkdown(first).replace("Net Extended Price | 1 |", "Final discounted line total | 1 |");

  const preserved = parseExistingUserDescriptions(md);
  assert.equal(preserved.get("line:netExtendedPrice_l"), "Final discounted line total");

  const second = analyzeEnvironmentVariables([{ bml: "x = total_t + line.netExtendedPrice_l;" }], sampleAttrs, md);
  assert.equal(second.line[0].userDescription, "Final discounted line total");
  assert.equal(second.header[0].userDescription, "Quote total");
});

test("analyzeEnvironmentVariables excludes line-only _document_number from header attributes", () => {
  const attrsWithDocNum: ProcessAttributesFile = {
    ...sampleAttrs,
    transaction: [
      ...sampleAttrs.transaction,
      { label: "Document Number", description: "Doc num", userDefault: null, variableName: "_document_number", type: "Text", usageType: "System", dateModified: "2024-01-01" },
    ],
    transactionLine: [
      ...sampleAttrs.transactionLine,
      { label: "Document Number", description: "Doc num", userDefault: null, variableName: "_document_number", type: "Text", usageType: "System", dateModified: "2024-01-01" },
    ],
  };
  const result = analyzeEnvironmentVariables([{ bml: "for line in transactionLine { d = line._document_number; }" }], attrsWithDocNum, null);
  assert.ok(!result.header.some((r) => r.variableName === "_document_number"), "_document_number must never appear in Header table");
  assert.ok(result.line.some((r) => r.variableName === "_document_number"), "_document_number must appear in Line table");
});
