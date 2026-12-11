// Tests for the bundled AI knowledge helpers (IDE detection, user-level rule/skill generation, and local doc lookup).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildAntigravityRule, buildCursorSkill, composeAiRules, detectIde, lookupBmlFunction, searchBmlTopics } from "../../src/shared/ai-knowledge.ts";
import { createCatalog } from "../../src/shared/catalog.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (relative: string): string => readFileSync(`${root}${relative}`, "utf8");

test("detectIde identifies VS Code, Cursor and Antigravity from appName", () => {
  assert.equal(detectIde("Visual Studio Code"), "vscode");
  assert.equal(detectIde("Visual Studio Code - Insiders"), "vscode");
  assert.equal(detectIde("Cursor"), "cursor");
  assert.equal(detectIde("Antigravity"), "antigravity");
  assert.equal(detectIde("Google Antigravity"), "antigravity");
  assert.equal(detectIde("Something Else"), "unknown");
});

test("buildCursorSkill produces a valid SKILL.md pointing at the extension path", () => {
  const md = buildCursorSkill("C:\\ext\\argano-bml", "Rule 1.");
  assert.match(md, /^---\r?\nname: argano-bml\r?\ndescription: /);
  assert.ok(md.includes("C:/ext/argano-bml/resources/ai/INDEX.md"));
  assert.ok(md.includes("Rule 1."));
});

test("buildAntigravityRule produces an always_on rule pointing at the extension path", () => {
  const md = buildAntigravityRule("C:\\ext\\argano-bml", "Rule 1.");
  assert.match(md, /^---\r?\ntrigger: always_on\r?\n---/);
  assert.ok(md.includes("C:/ext/argano-bml/resources/ai/INDEX.md"));
  assert.ok(md.includes("Rule 1."));
});

test("lookupBmlFunction finds exact and partial matches from the bundled catalog", () => {
  const catalog = createCatalog(JSON.parse(read("resources/catalog.json")), JSON.parse(read("resources/arity-observed.json")));
  const exact = lookupBmlFunction(catalog, "replace");
  assert.match(exact, /replace\(/);
  const missing = lookupBmlFunction(catalog, "notARealBmlFunctionXYZ");
  assert.match(missing, /No BML function/i);
});

test("searchBmlTopics finds relevant topic excerpts", () => {
  const topics = [{ name: "13-system-variables.md", content: "# Standard system variables\n_transaction_customer_id is the customer id." }];
  const hit = searchBmlTopics(topics, "customer_id");
  assert.match(hit, /13-system-variables\.md/);
  assert.match(hit, /_transaction_customer_id/);
  assert.match(searchBmlTopics(topics, "zzzz_no_match"), /No matching/i);
});

test("composeAiRules includes or omits optional prompt-comment rules based on the setting", () => {
  const withPrompt = composeAiRules("Base rule.", "---\nname: opt\n---\nPrompt rule.", true);
  assert.ok(withPrompt.includes("Base rule."));
  assert.ok(withPrompt.includes("Prompt rule."));
  const withoutPrompt = composeAiRules("Base rule.", "---\nname: opt\n---\nPrompt rule.", false);
  assert.ok(withoutPrompt.includes("Base rule."));
  assert.ok(!withoutPrompt.includes("Prompt rule."));
});

test("bundled AI files exist and INDEX.md lists the topics", () => {
  assert.ok(existsSync(`${root}resources/ai/bml.instructions.md`));
  assert.ok(existsSync(`${root}resources/ai/bml-prompt-comment.instructions.md`));
  const promptRule = read("resources/ai/bml-prompt-comment.instructions.md");
  assert.match(promptRule, /Prompt History/i);
  assert.match(promptRule, /timestamp/i);
  const index = read("resources/ai/INDEX.md");
  assert.ok(index.includes("13-system-variables.md"));
  assert.ok(index.includes("03-line-items.md"));
  assert.ok(index.includes("16-coding-standards.md"));
  assert.ok(index.includes("19-oracle-bml-style.md"));
  assert.ok(existsSync(`${root}resources/topics/19-oracle-bml-style.md`));
});
