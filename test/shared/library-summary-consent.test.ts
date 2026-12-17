import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultSummaryModel, librarySummaryMode, orderSummaryModels, summaryConsentText } from "../../src/shared/library-directory.ts";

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
