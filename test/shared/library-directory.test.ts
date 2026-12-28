// Tests for the pure Library directory builder, parser, and lookup helpers.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  countLines,
  detectCallsAndEffects,
  formatLinkList,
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

test("detectCallsAndEffects finds bmql, urldata, and util/commerce library calls", () => {
  const bml = `
    rs = bmql("SELECT val FROM cfg");
    resp = urldata("https://example.com", "GET", dict("string"));
    x = util.helperA(1);
    y = commerce.applyDiscount_c();
    z = util.helperA(2);
  `;
  assert.deepEqual(detectCallsAndEffects(bml), {
    effects: ["bmql", "urldata"],
    calls: [
      { kind: "util", name: "helperA" },
      { kind: "commerce", name: "applyDiscount_c" },
    ],
  });
});

test("normalizeSummary caps at 50 words on a word boundary without mid-word cutoffs", () => {
  const words = Array.from({ length: 65 }, (_, i) => `word${i + 1}`).join(" ");
  const out = normalizeSummary(`  ${words}\nnext  `);
  const outWords = out.replace(/\.\.\.$/, "").trim().split(/\s+/);
  assert.equal(outWords.length, 50);
  assert.ok(!out.includes("\n"));
  assert.ok(out.endsWith("..."));
});

test("countLines counts non-empty script lines accurately", () => {
  assert.equal(countLines(""), 0);
  assert.equal(countLines("a = 1;\nreturn a;"), 2);
});

test("formatLinkList caps inline links at 5 and appends +N more", () => {
  const links = Array.from({ length: 7 }, (_, i) => ({ label: `fn${i + 1}`, relPath: `../fn${i + 1}.bml` }));
  const formatted = formatLinkList(links, 5);
  assert.match(formatted, /^7: \[fn1\]\(\.\.\/fn1\.bml\), .*, \[fn5\]\(\.\.\/fn5\.bml\) \+2 more$/);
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

test("renderLibraryDirectory sorts most-used first and round-trips summaries, hashes, and user notes", () => {
  const hash = hashScriptInputs({ bmlText: "return 1;", meta: null }, true);
  assert.ok(hash.startsWith("v3a:"));

  const md = renderLibraryDirectory([
    {
      kind: "util",
      variableName: "rareUtil",
      relPath: "../developerTools/bmlLibrary/rareUtil/rareUtil.bml",
      summary: "Formats legacy dates for export.",
      loc: 12,
      calledBy: [],
      calls: [],
      effects: [],
      userNotes: "",
      hash: "v2:1111111111111111",
    },
    {
      kind: "util",
      variableName: "calcMargin",
      relPath: "../developerTools/bmlLibrary/calcMargin/calcMargin.bml",
      summary: "Computes margin percent for a quote line.",
      loc: 45,
      calledBy: [
        { label: "applyDiscount_c", relPath: "../commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/applyDiscount_c/applyDiscount_c.bml" },
        { label: "priceQuote_c", relPath: "../commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/priceQuote_c/priceQuote_c.bml" },
      ],
      calls: [{ label: "rareUtil", relPath: "../developerTools/bmlLibrary/rareUtil/rareUtil.bml" }],
      effects: ["bmql"],
      userNotes: "Preferred over legacyCalc",
      hash,
    },
    {
      kind: "commerce",
      process: "oraclecpqo",
      variableName: "applyDiscount_c",
      relPath: "../commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/applyDiscount_c/applyDiscount_c.bml",
      summary: "Applies partner discount rules to transaction lines.",
      loc: 80,
      calledBy: [],
      calls: [{ label: "calcMargin", relPath: "../developerTools/bmlLibrary/calcMargin/calcMargin.bml" }],
      effects: [],
      userNotes: "",
      hash: "v2:abcd1234abcd1234",
    },
  ]);

  assert.match(md, /\| Library \| Summary \| LOC \| Called By \| Calls \| User Notes \|/);
  assert.ok(md.indexOf("[calcMargin]") < md.indexOf("[rareUtil]"), "most-used util should appear first");

  const parsed = parseExistingDirectory(md);
  assert.deepEqual(parsed.get("util.calcMargin"), {
    summary: "Computes margin percent for a quote line.",
    userNotes: "Preferred over legacyCalc",
    hash,
  });
  assert.deepEqual(parsed.get("commerce.oraclecpqo.applyDiscount_c"), {
    summary: "Applies partner discount rules to transaction lines.",
    userNotes: "",
    hash: "v2:abcd1234abcd1234",
  });

  assert.equal(lookupAiSummary(md, "util", "calcMargin"), "Computes margin percent for a quote line.");
  assert.equal(lookupAiSummary(md, "commerce", "applyDiscount_c", "oraclecpqo"), "Applies partner discount rules to transaction lines.");
  assert.equal(lookupAiSummary(md, "util", "nonExistent"), null);
});
