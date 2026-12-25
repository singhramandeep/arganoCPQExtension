import { test } from "node:test";
import assert from "node:assert/strict";
import {
  countAttributeUses,
  extractIdentifiersFromBml,
  renderCommonVariablesMarkdown,
} from "../../src/shared/analyze-code.ts";
import { attributeRows, countUses, describeAttribute, markAttribute, moveAttribute, processAttributeLists } from "../../src/shared/attribute-notes.ts";
import type { AttributeNotes } from "../../src/shared/attribute-notes.ts";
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

const [header, line] = processAttributeLists(sampleAttrs, null);
const scripts = [{ bml: "x = total_t + line.netExtendedPrice_l + line.requestedQuantity_l;" }, { bml: "y = line.netExtendedPrice_l;" }];
const counted = countUses(countUses({}, "header", countAttributeUses(scripts, header)), "line", countAttributeUses(scripts, line));
const markdown = (notes: AttributeNotes): string => renderCommonVariablesMarkdown(sampleAttrs, attributeRows(header, notes), attributeRows(line, notes));
const names = (text: string): string[] => [...text.matchAll(/^\| `(\w+)`/gm)].map((m) => m[1]);

test("common-variables.md lists the used attributes, the most used first, with CPQ's text where the user wrote none", () => {
  const text = markdown(counted);
  assert.deepEqual(names(text), ["total_t", "netExtendedPrice_l", "requestedQuantity_l"]);
  assert.match(text, /\| `total_t` \| Total Amount \| Currency \| Quote total \| Quote total \| 1 \|/);
  assert.match(text, /\| `netExtendedPrice_l` \| Net Extended Price \| Currency \|  \| Net Extended Price \| 2 \|/);
  assert.match(text, /Open Attributes Panel/);
});

test("common-variables.md has the fixed group first, also when unused, and no Wrong attribute", () => {
  const notes = markAttribute(moveAttribute(describeAttribute(counted, "header", "unused_t", "Kept | for later"), header, "unused_t", "top"), "line", "netExtendedPrice_l", true);
  const text = markdown(notes);
  assert.deepEqual(names(text), ["unused_t", "total_t", "requestedQuantity_l"]);
  assert.match(text, /Kept \\\| for later \| 0 \|/);
});
