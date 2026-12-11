import { test } from "node:test";
import assert from "node:assert/strict";
import { createCatalog } from "../../src/shared/catalog.ts";
import { completionsAt } from "../../src/shared/features/completion.ts";
import { hoverAt } from "../../src/shared/features/hover.ts";
import { syncMetaText } from "../../src/shared/meta-actions.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { quickFixesFor } from "../../src/shared/quick-fixes.ts";
import { undefinedVariableRule } from "../../src/shared/rules/variables.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

const SAMPLE_ATTRS_JSON = JSON.stringify({
  processVarName: "oraclecpqo",
  transactionVarName: "transaction",
  transactionLineVarName: "transactionLine",
  transaction: [
    {
      variableName: "netPrice_t",
      label: "Net Price",
      description: "Total net price of the quote",
      userDefault: "0.0",
      type: "Currency",
      usageType: "Standard",
      dateModified: "2026-01-01",
    },
  ],
  transactionLine: [
    {
      variableName: "requestedQuantity_l",
      label: "Requested Quantity",
      description: "Line item requested quantity",
      userDefault: "1",
      type: "Integer",
      usageType: "Standard",
      dateModified: "2026-01-01",
    },
  ],
});

const COMMERCE_CODE_PATH = "/ws/Acme/DEV/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/calc/calc.bml";
const COMMERCE_META_PATH = "/ws/Acme/DEV/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/calc/calc-meta.json";
const ATTRS_PATH = "/ws/Acme/DEV/metadata/oraclecpqo/attributes.json";
const EMPTY_CATALOG = createCatalog({ version: 1, source: "", attribution: "", functions: [] });

function setupIndex(source: string, mainDocAttributes: string[] = []): WorkspaceIndex {
  const index = new WorkspaceIndex();
  index.setMarkerDirs(["/ws/Acme/DEV"]);
  index.upsertFile(ATTRS_PATH, SAMPLE_ATTRS_JSON);
  index.upsertFile(COMMERCE_CODE_PATH, source);
  index.upsertFile(
    COMMERCE_META_PATH,
    JSON.stringify({
      name: "calc",
      variableName: "calc",
      description: "",
      returnType: "String",
      parameters: [],
      libraryFunctions: [],
      mainDocAttributes,
      subDocAttributes: [],
      systemAttributes: [],
    }),
  );
  return index;
}

test("WorkspaceIndex loads attributes.json and scopes lookups by environment and process", () => {
  const index = setupIndex("return '';");
  const all = index.commerceAttributes(COMMERCE_CODE_PATH);
  assert.equal(all.length, 2);
  assert.equal(index.lookupCommerceAttribute(COMMERCE_CODE_PATH, "netPrice_t")?.scope, "mainDocAttributes");
  assert.equal(index.lookupCommerceAttribute(COMMERCE_CODE_PATH, "requestedQuantity_l")?.scope, "subDocAttributes");

  index.removeFile(ATTRS_PATH);
  assert.equal(index.commerceAttributes(COMMERCE_CODE_PATH).length, 0);
});

test("completionsAt includes commerce attributes from attributes.json with metadata docs", () => {
  const source = "x = net";
  const index = setupIndex(source);
  const ctx = createScriptContext({ path: COMMERCE_CODE_PATH, index, catalog: EMPTY_CATALOG, options: DEFAULT_OPTIONS })!;
  const items = completionsAt(ctx, source.length);
  const netPrice = items.find((i) => i.label === "netPrice_t");
  assert.ok(netPrice !== undefined);
  assert.match(netPrice.detail ?? "", /Header/i);
  assert.match(netPrice.documentation ?? "", /Net Price/);
  assert.match(netPrice.documentation ?? "", /Currency/);
});

test("hoverAt shows CPQ attribute metadata for header and line attributes", () => {
  const source = "x = netPrice_t + requestedQuantity_l;";
  const index = setupIndex(source, ["netPrice_t"]);
  const ctx = createScriptContext({ path: COMMERCE_CODE_PATH, index, catalog: EMPTY_CATALOG, options: DEFAULT_OPTIONS })!;

  const headerHover = hoverAt(ctx, source.indexOf("netPrice_t") + 2);
  assert.ok(headerHover !== null);
  assert.match(headerHover.markdown, /Net Price/);
  assert.match(headerHover.markdown, /Currency/);
  assert.match(headerHover.markdown, /Declared in `mainDocAttributes`/);

  const lineHover = hoverAt(ctx, source.indexOf("requestedQuantity_l") + 2);
  assert.ok(lineHover !== null);
  assert.match(lineHover.markdown, /Requested Quantity/);
  assert.match(lineHover.markdown, /Not yet declared in `-meta\.json`/);
});

test("undefinedVariableRule and quickFixesFor target the exact attribute list and flag typos", () => {
  const source = "x = netPrice_t + bogusAttr_t;";
  const index = setupIndex(source);
  const options = { ...DEFAULT_OPTIONS, commerceUndefinedAttributes: true };
  const ctx = createScriptContext({ path: COMMERCE_CODE_PATH, index, catalog: EMPTY_CATALOG, options })!;

  const diags = undefinedVariableRule(ctx);
  assert.equal(diags.length, 2);

  const known = diags.find((d) => d.data?.name === "netPrice_t")!;
  assert.equal(known.data?.attrList, "mainDocAttributes");
  const knownFixes = quickFixesFor(known, COMMERCE_CODE_PATH);
  assert.equal(knownFixes.length, 1);
  assert.equal(knownFixes[0].args[2], "mainDocAttributes");

  const typo = diags.find((d) => d.data?.name === "bogusAttr_t")!;
  assert.match(typo.message, /possible typo/i);
});

test("DEFAULT_OPTIONS enables commerceUndefinedAttributes and catches writes and member access", () => {
  assert.equal(DEFAULT_OPTIONS.commerceUndefinedAttributes, true);
  const source = [
    "total = 0;",
    "netPrice_t = 100;",
    "for line in transactionLine {",
    "  total = total + line.requestedQuantity_l;",
    "}",
    "return total;",
  ].join("\n");
  const index = setupIndex(source);
  const ctx = createScriptContext({ path: COMMERCE_CODE_PATH, index, catalog: EMPTY_CATALOG, options: DEFAULT_OPTIONS })!;

  const diags = undefinedVariableRule(ctx);
  const names = diags.map((d) => d.data?.name).sort();
  assert.deepEqual(names, ["netPrice_t", "requestedQuantity_l"]);
  for (const d of diags) {
    assert.equal(d.code, "undefined-attribute");
    assert.equal(d.severity, "warning");
  }
  assert.equal(diags.find((d) => d.data?.name === "netPrice_t")?.data?.attrList, "mainDocAttributes");
  assert.equal(diags.find((d) => d.data?.name === "requestedQuantity_l")?.data?.attrList, "subDocAttributes");
});

test("syncMetaText auto-adds used header and line attributes from knownAttributes", () => {
  const metaText = JSON.stringify({
    name: "calc",
    variableName: "calc",
    description: "",
    returnType: "String",
    parameters: [],
    libraryFunctions: [],
    mainDocAttributes: [],
    subDocAttributes: [],
    systemAttributes: [],
  });
  const updated = syncMetaText(metaText, "x = netPrice_t + requestedQuantity_l;", {
    mainDoc: new Set(["netPrice_t"]),
    subDoc: new Set(["requestedQuantity_l"]),
  });
  assert.ok(updated !== null);
  const parsed = JSON.parse(updated) as { mainDocAttributes: string[]; subDocAttributes: string[] };
  assert.deepEqual(parsed.mainDocAttributes, ["netPrice_t"]);
  assert.deepEqual(parsed.subDocAttributes, ["requestedQuantity_l"]);
});
