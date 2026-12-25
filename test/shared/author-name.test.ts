// The Author name from the environments page reaches generated code in every IDE, with or without the prompt comment.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aiSettingsReport, composeAiRules } from "../../src/shared/ai-knowledge.ts";

const rules = readFileSync(new URL("../../resources/ai/bml.instructions.md", import.meta.url), "utf8");
const promptRules = readFileSync(new URL("../../resources/ai/bml-prompt-comment.instructions.md", import.meta.url), "utf8");

test("the settings tool reports a trimmed author name and leaves it out when empty", () => {
  assert.equal(JSON.parse(aiSettingsReport(3, true, "  Raman ")).authorName, "Raman");
  assert.equal("authorName" in JSON.parse(aiSettingsReport(3, true, "   ")), false);
  assert.equal("authorName" in JSON.parse(aiSettingsReport(3, true)), false);
});

test("Cursor and Antigravity rules carry the author name itself, with the prompt comment on or off", () => {
  for (const includePrompt of [true, false]) {
    const text = composeAiRules(rules, promptRules, includePrompt, 3, false, "Raman");
    assert.match(text, /## Author name\nIn the library header of a `\.bml` file and its `Log:` lines, the author is `Raman`/, `includePromptComment=${includePrompt}`);
    assert.doesNotMatch(text, /#bmlSettings/);
  }
});

test("no author section is written when no author name is set", () => {
  assert.doesNotMatch(composeAiRules(rules, promptRules, true, 3, false, ""), /## Author name/);
});

test("plain Copilot chat is told to read authorName with the settings tool even when the prompt comment is off", () => {
  assert.match(rules, /`#bmlSettings`[^\n]*`authorName`[^\n]*library header/);
  // Claude Code keeps the tool note; Cursor and Antigravity drop it because they get the name written in.
  assert.match(composeAiRules(rules, promptRules, false, 3, true, ""), /authorName/);
  assert.doesNotMatch(composeAiRules(rules, promptRules, false, 3, false, ""), /authorName/);
});
