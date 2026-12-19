import { test } from "node:test";
import assert from "node:assert/strict";
import { completionsAt } from "../../src/shared/features/completion.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import type { ScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";
import { catalog } from "../helpers/script.ts";

const ENV = "/ws/Acme/DEV";
const UTIL_PATH = `${ENV}/developerTools/bmlLibrary/calc/calc.bml`;
const COMMERCE_PATH = `${ENV}/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/calc/calc.bml`;
const ATTRS_PATH = `${ENV}/metadata/oraclecpqo/attributes.json`;
const CURSOR = "<|>";

const attr = (variableName: string, label: string) => ({
  variableName,
  label,
  description: "",
  userDefault: null,
  type: "Currency",
  usageType: "Standard",
  dateModified: null,
});
const ATTRS_JSON = JSON.stringify({
  processVarName: "oraclecpqo",
  transactionVarName: "transaction",
  transactionLineVarName: "transactionLine",
  transaction: [attr("netPrice_t", "Net Price")],
  transactionLine: [attr("requestedQuantity_l", "Requested Quantity")],
});

/** `source` holds one `<|>` marking the cursor. */
function contextAt(path: string, source: string, withAttributes = false): { ctx: ScriptContext; offset: number } {
  const offset = source.indexOf(CURSOR);
  const code = source.replace(CURSOR, "");
  const index = new WorkspaceIndex();
  index.setMarkerDirs([ENV]);
  if (withAttributes) index.upsertFile(ATTRS_PATH, ATTRS_JSON);
  index.upsertFile(path, code);
  const ctx = createScriptContext({ path, index, catalog, options: DEFAULT_OPTIONS });
  if (ctx === undefined) throw new Error("script context could not be created");
  return { ctx, offset };
}

const labelsAt = (source: string, path = UTIL_PATH, withAttributes = false): string[] => {
  const { ctx, offset } = contextAt(path, source, withAttributes);
  return completionsAt(ctx, offset).map((item) => item.label);
};

const LOOP_OVER_SELECT = [
  'rcrd = bmql("Select TransactionName, TransactionNumber from VersionDetails");',
  "for rec in rcrd {",
  `  tName = get(rec, "${CURSOR}");`,
  "}",
].join("\n");

test("get() inside a loop over a BMQL recordset suggests every SELECT column", () => {
  assert.deepEqual(labelsAt(LOOP_OVER_SELECT), ["TransactionName", "TransactionNumber"]);
});

test("get() suggestions are shown for a partly typed column name", () => {
  const source = [
    'rcrd = bmql("Select TransactionName, TransactionNumber from VersionDetails");',
    "for rec in rcrd {",
    '  tNumber = get(rec, "TransactionNumber");',
    `  tName = get(rec, "T${CURSOR}");`,
    "}",
  ].join("\n");
  assert.deepEqual(labelsAt(source), ["TransactionName", "TransactionNumber"]);
});

test("get() on a variable that is not a loop over a BMQL recordset gets no column suggestions", () => {
  const source = ["for rec in otherList {", `  tName = get(rec, "${CURSOR}");`, "}"].join("\n");
  assert.deepEqual(labelsAt(source), []);
});

test("get() after the loop has ended gets no column suggestions", () => {
  const source = [
    'rcrd = bmql("Select TransactionName FROM VersionDetails");',
    "for rec in rcrd {",
    '  tName = get(rec, "TransactionName");',
    "}",
    `x = get(rec, "${CURSOR}");`,
  ].join("\n");
  assert.deepEqual(labelsAt(source), []);
});

test("a header return string suggests only Header attributes after the 1~ prefix", () => {
  const labels = labelsAt(`sbappend(retVal, "1~${CURSOR}");`, COMMERCE_PATH, true);
  assert.deepEqual(labels, ["netPrice_t"]);
});

test("a line return string using + concatenation after l._document_number suggests Line attributes", () => {
  const labels = labelsAt(`sbappend(retVal, l._document_number + "~${CURSOR}");`, COMMERCE_PATH, true);
  assert.deepEqual(labels, ["requestedQuantity_l"]);
});

test("a retVal + l._document_number + tilde return string suggests Line attributes", () => {
  const labels = labelsAt(`retVal = retVal + l._document_number + "~${CURSOR}";`, COMMERCE_PATH, true);
  assert.deepEqual(labels, ["requestedQuantity_l"]);
});

test("a numeric line document number with + concatenation suggests Line attributes", () => {
  const labels = labelsAt(`retVal = retVal + 2 + "~${CURSOR}";`, COMMERCE_PATH, true);
  assert.deepEqual(labels, ["requestedQuantity_l"]);
});

test("a decimal number before + tilde does not suggest Line attributes", () => {
  assert.deepEqual(labelsAt(`x = 1.2 + "~${CURSOR}";`, COMMERCE_PATH, true), []);
});

test("a line return string suggests only Line attributes after the line document number", () => {
  const labels = labelsAt(`sbappend(retVal, l._document_number, "~${CURSOR}");`, COMMERCE_PATH, true);
  assert.deepEqual(labels, ["requestedQuantity_l"]);
});

test("a return string after a pipe uses the number that starts the next write", () => {
  const labels = labelsAt(`sbappend(retVal, "1~netPrice_t~" + a + "|2~${CURSOR}");`, COMMERCE_PATH, true);
  assert.deepEqual(labels, ["requestedQuantity_l"]);
});

test("accepting a return-string attribute inserts the name followed by a tilde", () => {
  const { ctx, offset } = contextAt(COMMERCE_PATH, `sbappend(retVal, "1~${CURSOR}");`, true);
  const item = completionsAt(ctx, offset).find((i) => i.label === "netPrice_t");
  assert.equal(item?.insertText, "netPrice_t~");
});

test("accepting a return-string attribute does not add a tilde when one already follows the cursor", () => {
  const { ctx, offset } = contextAt(COMMERCE_PATH, `sbappend(retVal, "1~${CURSOR}~" + a + "|");`, true);
  const item = completionsAt(ctx, offset).find((i) => i.label === "netPrice_t");
  assert.equal(item?.insertText, "netPrice_t");
});

test("return-string attribute suggestions need no -meta.json entry", () => {
  const labels = labelsAt(`sbappend(retVal, "1~${CURSOR}");`, COMMERCE_PATH, true);
  assert.ok(labels.includes("netPrice_t"));
});

test("return-string attribute suggestions do not appear in non-commerce scripts", () => {
  assert.deepEqual(labelsAt(`sbappend(retVal, "1~${CURSOR}");`, UTIL_PATH, true), []);
});

test("return-string attribute suggestions are empty when attributes.json is not loaded", () => {
  assert.deepEqual(labelsAt(`sbappend(retVal, "1~${CURSOR}");`, COMMERCE_PATH, false), []);
});

test("an ordinary string gets no attribute suggestions", () => {
  assert.deepEqual(labelsAt(`x = "net${CURSOR}";`, COMMERCE_PATH, true), []);
});

test("SELECT columns carry a sortText so VS Code keeps SELECT order", () => {
  const source = [
    'rcrd = bmql("Select ZCol, ACol from T");',
    "for rec in rcrd {",
    `  x = get(rec, "${CURSOR}");`,
    "}",
  ].join("\n");
  const { ctx, offset } = contextAt(UTIL_PATH, source);
  const items = completionsAt(ctx, offset);
  assert.ok(items.every((item) => item.sortText !== undefined), "every column needs a sortText");
  const byVsCodeOrder = [...items].sort((a, b) => (a.sortText ?? "").localeCompare(b.sortText ?? ""));
  assert.deepEqual(byVsCodeOrder.map((item) => item.label), ["ZCol", "ACol"]);
});

test("no SELECT column suggestions inside a comment", () => {
  const source = [
    'rcrd = bmql("Select TransactionName from T");',
    "for rec in rcrd {",
    `  // x = get(rec, "${CURSOR}");`,
    "}",
  ].join("\n");
  assert.deepEqual(labelsAt(source), []);
});

test("no return-string suggestions inside a comment", () => {
  assert.deepEqual(labelsAt(`// sbappend(retVal, "1~${CURSOR}");`, COMMERCE_PATH, true), []);
});

test("an escaped quote earlier on the line does not hide return-string suggestions", () => {
  assert.deepEqual(labelsAt(`x = "\\""; sbappend(retVal, "1~${CURSOR}");`, COMMERCE_PATH, true), ["netPrice_t"]);
});

test("a header document number does not suggest Line attributes after a tilde", () => {
  assert.deepEqual(labelsAt(`sbappend(retVal, 1, "~${CURSOR}");`, COMMERCE_PATH, true), []);
});

test("a numeric line document number suggests Line attributes after a tilde", () => {
  assert.deepEqual(labelsAt(`sbappend(retVal, 2, "~${CURSOR}");`, COMMERCE_PATH, true), ["requestedQuantity_l"]);
});

test("a tilde in an ordinary function's string gets no Line attribute suggestions", () => {
  assert.deepEqual(labelsAt(`x = split(s, "~${CURSOR}");`, COMMERCE_PATH, true), []);
});

test("accepting an attribute mid-word adds no second tilde when one already follows the name", () => {
  const { ctx, offset } = contextAt(COMMERCE_PATH, `sbappend(retVal, "1~net${CURSOR}Price_t~" + a);`, true);
  const item = completionsAt(ctx, offset).find((i) => i.label === "netPrice_t");
  assert.equal(item?.insertText, "netPrice_t");
});

test("a get() on a loop variable that shadows a BMQL loop gets no SELECT suggestions", () => {
  const source = [
    'rcrd = bmql("Select TransactionName from T");',
    "for rec in rcrd {",
    "  for rec in otherList {",
    `    x = get(rec, "${CURSOR}");`,
    "  }",
    "}",
  ].join("\n");
  assert.deepEqual(labelsAt(source), []);
});

test("a util.get() call is not a record getter and gets no SELECT suggestions", () => {
  const source = [
    'rcrd = bmql("Select TransactionName from T");',
    "for rec in rcrd {",
    `  x = util.get(rec, "${CURSOR}");`,
    "}",
  ].join("\n");
  assert.deepEqual(labelsAt(source), []);
});

test("a line-write tilde inside a nested call is not a Line attribute write", () => {
  assert.deepEqual(labelsAt(`sbappend(sb, "1~a~", helper(x, 2, "~${CURSOR}"));`, COMMERCE_PATH, true), []);
});

test("a line write whose sbappend call is long still suggests Line attributes", () => {
  const longFirstArgument = "v".repeat(400);
  const labels = labelsAt(`sbappend(${longFirstArgument}, l._document_number, "~${CURSOR}");`, COMMERCE_PATH, true);
  assert.deepEqual(labels, ["requestedQuantity_l"]);
});

test("a get() call split over several lines still suggests the SELECT columns", () => {
  const source = [
    'rcrd = bmql("Select TransactionName, TransactionNumber from T");',
    "for rec in rcrd {",
    "  x = get(",
    "    rec,",
    `    "${CURSOR}"`,
    "  );",
    "}",
  ].join("\n");
  assert.deepEqual(labelsAt(source), ["TransactionName", "TransactionNumber"]);
});
