import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createCatalog } from "../../src/shared/catalog.ts";
import { incomingCallsFor, outgoingCallsFor, prepareCallHierarchyAt } from "../../src/shared/features/call-hierarchy.ts";
import { documentSymbolsOf } from "../../src/shared/features/document-symbols.ts";
import { foldingRangesOf } from "../../src/shared/features/folding.ts";
import { semanticTokensOf } from "../../src/shared/features/semantic-tokens.ts";
import { DEFAULT_OPTIONS } from "../../src/shared/options.ts";
import { createScriptContext } from "../../src/shared/script-context.ts";
import { WorkspaceIndex } from "../../src/shared/workspace-index.ts";

const CATALOG = createCatalog({
  version: 1,
  source: "test",
  attribution: "test",
  functions: [
    {
      name: "oldFunc",
      category: "String",
      description: "Deprecated. Use newFunc instead.",
      syntaxes: ["oldFunc(x)"],
      parameters: [{ name: "x", type: "String", description: "input" }],
      remarks: [],
      examples: [],
      returnType: "String",
      hasImageExamples: false,
      sourceUrl: "https://example.com",
    },
  ],
});

const ENV_ROOT = "/ws/acme/dev";
const HELPER_PATH = `${ENV_ROOT}/developerTools/bmlLibrary/helper/helper.bml`;
const HELPER_META = `${ENV_ROOT}/developerTools/bmlLibrary/helper/helper-meta.json`;
const CALLER_PATH = `${ENV_ROOT}/developerTools/bmlLibrary/caller/caller.bml`;
const CALLER_META = `${ENV_ROOT}/developerTools/bmlLibrary/caller/caller-meta.json`;

function buildIndex(callerCode: string): WorkspaceIndex {
  const index = new WorkspaceIndex();
  index.setMarkerDirs([ENV_ROOT]);
  index.upsertFile(HELPER_PATH, "return x;");
  index.upsertFile(HELPER_META, JSON.stringify({ name: "Helper", variableName: "helper", returnType: "String", parameters: [{ name: "x", type: "String" }] }));
  index.upsertFile(CALLER_PATH, callerCode);
  index.upsertFile(CALLER_META, JSON.stringify({ name: "Caller", variableName: "caller", returnType: "String", parameters: [{ name: "inputVal", type: "String" }] }));
  return index;
}

describe("Document Symbols", () => {
  it("lists parameters, assigned variables, and library calls", () => {
    const code = "out = util.helper(inputVal);\nout = out + \"!\";\nreturn out;";
    const index = buildIndex(code);
    const ctx = createScriptContext({ path: CALLER_PATH, index, catalog: CATALOG, options: DEFAULT_OPTIONS })!;
    const symbols = documentSymbolsOf(ctx);
    assert.ok(symbols.some((s) => s.name === "inputVal" && s.kind === "parameter"));
    assert.ok(symbols.some((s) => s.name === "out" && s.kind === "variable"));
    assert.ok(symbols.some((s) => s.name === "util.helper" && s.kind === "call"));
  });
});

describe("Folding Ranges", () => {
  it("folds multi-line blocks, block comments, and // region sections", () => {
    const code = [
      "/* line 1",
      "   line 2 */",
      "// region Setup",
      "if (true) {",
      "  x = 1;",
      "}",
      "// endregion",
    ].join("\n");
    const index = buildIndex(code);
    const ctx = createScriptContext({ path: CALLER_PATH, index, catalog: CATALOG, options: DEFAULT_OPTIONS })!;
    const ranges = foldingRangesOf(ctx);
    assert.ok(ranges.some((r) => r.startLine === 0 && r.endLine === 1 && r.kind === "comment"));
    assert.ok(ranges.some((r) => r.startLine === 2 && r.endLine === 6 && r.kind === "region"));
    assert.ok(ranges.some((r) => r.startLine === 3 && r.endLine === 5 && r.kind === "block"));
  });
});

describe("Semantic Tokens", () => {
  it("classifies parameters, _system_* vars, _t/_l attributes, and deprecated functions", () => {
    const code = "a = inputVal;\nb = _system_date;\nc = netPrice_t;\nd = oldFunc(a);";
    const index = buildIndex(code);
    const ctx = createScriptContext({ path: CALLER_PATH, index, catalog: CATALOG, options: DEFAULT_OPTIONS })!;
    const tokens = semanticTokensOf(ctx);
    assert.ok(tokens.some((t) => t.tokenType === "parameter"));
    assert.ok(tokens.some((t) => t.tokenType === "system"));
    assert.ok(tokens.some((t) => t.tokenType === "attribute"));
    assert.ok(tokens.some((t) => t.tokenType === "deprecatedFunction"));
  });
});

describe("Call Hierarchy", () => {
  it("resolves incoming and outgoing library calls", () => {
    const code = "return util.helper(inputVal);";
    const index = buildIndex(code);

    const callerCtx = createScriptContext({ path: CALLER_PATH, index, catalog: CATALOG, options: DEFAULT_OPTIONS })!;
    const callerItem = prepareCallHierarchyAt(callerCtx, 0);
    assert.ok(callerItem !== null);
    assert.equal(callerItem.varName, "caller");

    const outgoing = outgoingCallsFor(index, callerItem);
    assert.equal(outgoing.length, 1);
    assert.equal(outgoing[0].to.varName, "helper");

    const helperCtx = createScriptContext({ path: HELPER_PATH, index, catalog: CATALOG, options: DEFAULT_OPTIONS })!;
    const helperItem = prepareCallHierarchyAt(helperCtx, 0);
    assert.ok(helperItem !== null);
    const incoming = incomingCallsFor(index, helperItem);
    assert.equal(incoming.length, 1);
    assert.equal(incoming[0].from.varName, "caller");
  });
});
