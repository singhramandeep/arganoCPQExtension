// Feedback loop for: AI-generated commerce BML that assigns a local only inside
// nested if/else, then reads it outside those blocks with no prior declaration.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCatalog } from "../../src/shared/catalog.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { undefinedVariableRule } from "../../src/shared/rules/variables.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

const EMPTY_CATALOG = createCatalog({ version: 1, source: "", attribution: "", functions: [] });
const PATH = "/ws/Acme/DEV/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/lead/lead.bml";
const META = PATH.replace(/\.bml$/, "-meta.json");

/** Minimised form of the generated updateModelLeadTime_c bug: modelCode never declared at top level. */
const WITHOUT_DECL = `
modelCodes = String[];
for line in transactionLine {
  if (line._price_book_name == "A") {
    modelCode = "x";
  } else if (line._price_book_name == "B") {
    modelCode = "y";
  }
  if (modelCode != "") {
    append(modelCodes, modelCode);
  }
}
return modelCodes;
`;

const WITH_DECL = `
modelCodes = String[];
modelCode = "";
for line in transactionLine {
  if (line._price_book_name == "A") {
    modelCode = "x";
  } else if (line._price_book_name == "B") {
    modelCode = "y";
  }
  if (modelCode != "") {
    append(modelCodes, modelCode);
  }
}
return modelCodes;
`;

function ctxFor(source: string) {
  const index = new WorkspaceIndex();
  index.setMarkerDirs(["/ws/Acme/DEV"]);
  index.upsertFile(PATH, source);
  index.upsertFile(
    META,
    JSON.stringify({
      name: "lead",
      variableName: "lead",
      description: "",
      returnType: "String",
      parameters: [],
      libraryFunctions: [],
      mainDocAttributes: [],
      subDocAttributes: ["_price_book_name"],
      systemAttributes: [],
    }),
  );
  const ctx = createScriptContext({ path: PATH, index, catalog: EMPTY_CATALOG, options: DEFAULT_OPTIONS });
  if (ctx === undefined) throw new Error("no context");
  return ctx;
}

test("flags local assigned only inside nested if/else then read outside (generated bug)", () => {
  const diags = undefinedVariableRule(ctxFor(WITHOUT_DECL));
  const hit = diags.find((d) => d.data?.name === "modelCode" || d.message.includes("modelCode"));
  assert.ok(hit !== undefined, `expected a diagnostic for modelCode, got: ${JSON.stringify(diags)}`);
  assert.equal(hit!.code, "undefined-variable");
  assert.match(hit!.message, /used before it is assigned/);
});

test("no diagnostic when the local is declared before the loop", () => {
  const diags = undefinedVariableRule(ctxFor(WITH_DECL));
  const hit = diags.find((d) => d.data?.name === "modelCode" || d.message.includes("modelCode"));
  assert.equal(hit, undefined, `unexpected diagnostic: ${JSON.stringify(hit)}`);
});
