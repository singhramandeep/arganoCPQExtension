// Feedback loop for: AI-generated commerce BML (reconcile line margins) that assigns a local in BOTH
// branches of an if/else, then reads it after the if/else with no declaration above the if.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCatalog } from "../../src/shared/catalog.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { undefinedVariableRule } from "../../src/shared/rules/variables.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

const EMPTY_CATALOG = createCatalog({ version: 1, source: "", attribution: "", functions: [] });
const PATH = "/ws/Acme/DEV/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/margin/margin.bml";
const META = PATH.replace(/\.bml$/, "-meta.json");

/** Minimised: calculatedMarginPercent is assigned in both if/else branches, then read below. */
const BOTH_BRANCHES_NO_DECL = `
for line in transactionLine {
  price = line.extendedPrice_l;
  if (price == 0) {
    calculatedMarginPercent = 0.0;
  } else {
    calculatedMarginPercent = price / 2;
  }
  x = round(calculatedMarginPercent * 100);
}
return "";
`;

const BOTH_BRANCHES_WITH_DECL = `
for line in transactionLine {
  price = line.extendedPrice_l;
  calculatedMarginPercent = 0.0;
  if (price == 0) {
    calculatedMarginPercent = 0.0;
  } else {
    calculatedMarginPercent = price / 2;
  }
  x = round(calculatedMarginPercent * 100);
}
return "";
`;

function ctxFor(source: string) {
  const index = new WorkspaceIndex();
  index.setMarkerDirs(["/ws/Acme/DEV"]);
  index.upsertFile(PATH, source);
  index.upsertFile(
    META,
    JSON.stringify({
      name: "margin",
      variableName: "margin",
      description: "",
      returnType: "String",
      parameters: [],
      libraryFunctions: [],
      mainDocAttributes: ["marginDeviation_t"],
      subDocAttributes: ["extendedPrice_l", "unitCost_l", "requestedQuantity_l", "lineMarginPer_l", "_document_number"],
      systemAttributes: [],
    }),
  );
  const ctx = createScriptContext({ path: PATH, index, catalog: EMPTY_CATALOG, options: DEFAULT_OPTIONS });
  if (ctx === undefined) throw new Error("no context");
  return ctx;
}

test("flags local assigned in both if/else branches then read after, with no declaration above the if", () => {
  const diags = undefinedVariableRule(ctxFor(BOTH_BRANCHES_NO_DECL));
  const hit = diags.find((d) => d.message.includes("calculatedMarginPercent"));
  assert.ok(hit !== undefined, `expected a diagnostic for calculatedMarginPercent, got: ${JSON.stringify(diags)}`);
  assert.match(hit!.message, /used before it is assigned/);
});

test("no diagnostic when the local is initialised above the if/else", () => {
  const diags = undefinedVariableRule(ctxFor(BOTH_BRANCHES_WITH_DECL));
  assert.equal(diags.find((d) => d.message.includes("calculatedMarginPercent")), undefined);
});

test("bundled instructions name the both-branches case explicitly", () => {
  const rules = readFileSync(new URL("../../resources/ai/bml.instructions.md", import.meta.url), "utf8");
  const standards = readFileSync(new URL("../../resources/topics/32-coding-standards.md", import.meta.url), "utf8");
  assert.match(rules, /both branches/i);
  assert.match(standards, /both branches|every branch/i);
});
