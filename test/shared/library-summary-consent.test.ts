import { createHash } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultSummaryModel, librarySummaryMode, orderSummaryModels, summaryConsentText, hashScriptInputs, summaryStateOf } from "../../src/shared/library-directory.ts";

const models = [
  { id: "copilot-gpt", name: "GPT", vendor: "copilot" },
  { id: "claude-sonnet", name: "Claude Sonnet", vendor: "anthropic" },
  { id: "other", name: "Other", vendor: "acme-provider" },
];

test("the mode defaults to ask for missing or unknown values", () => {
  assert.equal(librarySummaryMode(undefined), "ask");
  assert.equal(librarySummaryMode("yes"), "ask");
  assert.equal(librarySummaryMode("always"), "always");
  assert.equal(librarySummaryMode("never"), "never");
});

test("models from any vendor are offered, the last one used first", () => {
  assert.deepEqual(orderSummaryModels(models, "claude-sonnet").map((m) => m.id), ["claude-sonnet", "copilot-gpt", "other"]);
  assert.deepEqual(orderSummaryModels(models, undefined).map((m) => m.id), ["copilot-gpt", "claude-sonnet", "other"]);
  assert.deepEqual(orderSummaryModels(models, "uninstalled").map((m) => m.id), ["copilot-gpt", "claude-sonnet", "other"]);
});

test("always mode uses the remembered model, or the first when it is gone", () => {
  assert.equal(defaultSummaryModel(models, "other")?.id, "other");
  assert.equal(defaultSummaryModel(models, "uninstalled")?.id, "copilot-gpt");
  assert.equal(defaultSummaryModel([], "other"), null);
});

test("the consent text says how much code is sent and from where", () => {
  assert.equal(summaryConsentText(1, "Acme / DEV"), "Send 1 library script from Acme / DEV (up to 6000 characters each) to an AI model to write library summaries?");
  assert.match(summaryConsentText(12, "Acme / DEV"), /^Send 12 library scripts/);
});

test("the consent text names what is changed, missing and not sent", () => {
  assert.match(summaryConsentText(15, "Acme / DEV", { changed: 3, missing: 12, current: 240 }), /summaries\? 3 changed, 12 without an AI summary, 240 unchanged \(not sent\)$/);
});

test("only a change of the code, name or description makes a library changed", () => {
  const script = { bmlText: "return 1;\n", metaText: "{}", meta: { name: "Tax", description: "Computes tax." } };
  const saved = { summary: "Adds the tax.", userNotes: "", hash: hashScriptInputs(script, true) };
  const state = (change: Partial<typeof script>, previous = saved): string => summaryStateOf(previous, { ...script, ...change }, "Computes tax.");
  assert.equal(state({}), "current");
  assert.equal(state({ metaText: '{ "attributes": ["a"] }' }), "current");
  assert.equal(state({ bmlText: "return 1;\r\n" }), "current");
  assert.equal(state({ bmlText: "return 2;\n" }), "changed");
  assert.equal(state({ meta: { name: "Tax", description: "Other." } }), "changed");
  assert.equal(state({ meta: { name: "Tax 2", description: "Computes tax." } }), "changed");
  assert.equal(state({}, { ...saved, hash: hashScriptInputs(script, false) }), "missing");
  assert.equal(summaryStateOf(undefined, script, ""), "missing");
});

test("a summary of an older version of the extension is kept when nothing changed", () => {
  const script = { bmlText: "return 1;", metaText: "{}", meta: null };
  const old = `v2:${createHash("sha256").update("return 1;\0{}").digest("hex").slice(0, 16)}`;
  assert.equal(summaryStateOf({ summary: "Returns one.", userNotes: "", hash: old }, script, "BML library script"), "current");
  assert.equal(summaryStateOf({ summary: "BML library script", userNotes: "", hash: old }, script, "BML library script"), "missing");
  assert.equal(summaryStateOf({ summary: "Returns one.", userNotes: "", hash: old }, { ...script, bmlText: "return 2;" }, ""), "changed");
});
