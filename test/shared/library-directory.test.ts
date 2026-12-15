// Tests for the pure Library directory builder, parser, and lookup helpers.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildLibrarySignature,
  detectCallsAndEffects,
  hashScriptInputs,
  lookupAiSummary,
  normalizeSummary,
  parseExistingDirectory,
  renderLibraryDirectory,
  staticSummaryForScript,
} from "../../src/shared/library-directory.ts";
import type { ScriptMeta } from "../../src/shared/meta.ts";

function sampleMeta(overrides: Partial<ScriptMeta> = {}): ScriptMeta {
  return {
    name: "Calc Margin",
    variableName: "calcMargin",
    description: "Computes margin percent from net price and unit cost.",
    returnType: "Float",
    parameters: [
      { name: "netPrice", type: "Float" },
      { name: "unitCost", type: "Float" },
    ],
    libraryFunctions: [],
    mainDocAttributes: [],
    subDocAttributes: [],
    systemAttributes: [],
    attributes: [],
    ...overrides,
  };
}

test("buildLibrarySignature formats util and commerce signatures with parameters and return type", () => {
  assert.equal(
    buildLibrarySignature("util", sampleMeta()),
    "util.calcMargin(netPrice: Float, unitCost: Float) -> Float",
  );
  assert.equal(
    buildLibrarySignature("commerce", sampleMeta({ variableName: "applyDiscount_c", parameters: [], returnType: "String" })),
    "commerce.applyDiscount_c() -> String",
  );
});

test("detectCallsAndEffects finds bmql, urldata, and util/commerce library calls", () => {
  const bml = `
    rs = bmql("SELECT val FROM cfg");
    resp = urldata("https://example.com", "GET", dict("string"));
    x = util.helperA(1);
    y = commerce.applyDiscount_c();
    z = util.helperA(2);
  `;
  assert.deepEqual(detectCallsAndEffects(bml), ["bmql", "urldata", "util.helperA", "commerce.applyDiscount_c"]);
});

test("normalizeSummary flattens whitespace and caps at 160 characters", () => {
  const long = "  Line one\nwith   spaces   " + "a".repeat(200);
  const out = normalizeSummary(long);
  assert.ok(out.length <= 160);
  assert.ok(!out.includes("\n"));
  assert.ok(!out.includes("  "));
  assert.ok(out.endsWith("..."));
});

test("staticSummaryForScript prefers meta description and falls back to doc comment", () => {
  assert.equal(
    staticSummaryForScript(sampleMeta({ description: "Computes margin." }), "return 0;"),
    "Computes margin.",
  );
  const bml = `/*\n * Calculates tiered discount for enterprise quotes.\n */\nreturn 0;`;
  assert.equal(
    staticSummaryForScript(sampleMeta({ description: "" }), bml),
    "Calculates tiered discount for enterprise quotes.",
  );
});

test("renderLibraryDirectory and parseExistingDirectory round-trip summaries, hashes, and user notes", () => {
  const hash = hashScriptInputs("return 1;", "{}");
  const md = renderLibraryDirectory([
    {
      kind: "util",
      variableName: "calcMargin",
      signature: "util.calcMargin(netPrice: Float) -> Float",
      summary: "Computes margin percent for a quote line.",
      calls: ["bmql"],
      userNotes: "Preferred over legacyCalc",
      hash,
    },
    {
      kind: "commerce",
      process: "oraclecpqo",
      variableName: "applyDiscount_c",
      signature: "commerce.applyDiscount_c() -> String",
      summary: "Applies partner discount rules to transaction lines.",
      calls: ["util.calcMargin"],
      userNotes: "",
      hash: "abcd1234abcd1234",
    },
  ]);

  assert.match(md, /catalog\.json/);
  assert.match(md, /## Util Libraries/);
  assert.match(md, /## Commerce Libraries \(oraclecpqo\)/);

  const parsed = parseExistingDirectory(md);
  assert.deepEqual(parsed.get("util.calcMargin"), {
    summary: "Computes margin percent for a quote line.",
    userNotes: "Preferred over legacyCalc",
    hash,
  });
  assert.deepEqual(parsed.get("commerce.oraclecpqo.applyDiscount_c"), {
    summary: "Applies partner discount rules to transaction lines.",
    userNotes: "",
    hash: "abcd1234abcd1234",
  });

  assert.equal(lookupAiSummary(md, "util", "calcMargin"), "Computes margin percent for a quote line.");
  assert.equal(lookupAiSummary(md, "commerce", "applyDiscount_c", "oraclecpqo"), "Applies partner discount rules to transaction lines.");
  assert.equal(lookupAiSummary(md, "util", "nonExistent"), null);
});
