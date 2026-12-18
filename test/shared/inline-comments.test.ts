// The "inline comments" setting: how many comment lines the AI writes in .bml code (0 = none, default one per 7 code lines).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aiSettingsReport, composeAiRules } from "../../src/shared/ai-knowledge.ts";
import { DEFAULT_INLINE_COMMENT_EVERY_LINES, normalizeInlineCommentEveryLines } from "../../src/shared/inline-comments.ts";
import { buildClaudeSkill, toolReferenceMap } from "../../src/shared/claude-setup.ts";

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const rules = read("resources/ai/bml.instructions.md");
const pkg = JSON.parse(read("package.json"));

test("a missing or invalid value gives the default of 7, and a number is kept as a whole number from 0 to 50", () => {
  assert.equal(DEFAULT_INLINE_COMMENT_EVERY_LINES, 7);
  for (const bad of [undefined, null, "x", NaN, Infinity, {}]) assert.equal(normalizeInlineCommentEveryLines(bad), 7, String(bad));
  assert.equal(normalizeInlineCommentEveryLines(0), 0);
  assert.equal(normalizeInlineCommentEveryLines(4.9), 4);
  assert.equal(normalizeInlineCommentEveryLines(-3), 0);
  assert.equal(normalizeInlineCommentEveryLines(500), 50);
});

test("the settings tool reports the number, with 7 when none is given and 0 kept as 0", () => {
  assert.equal(JSON.parse(aiSettingsReport(3, true, "", 4)).inlineCommentEveryLines, 4);
  assert.equal(JSON.parse(aiSettingsReport(3, true, "", 0)).inlineCommentEveryLines, 0);
  assert.equal(JSON.parse(aiSettingsReport(3, true)).inlineCommentEveryLines, 7);
  assert.equal(JSON.parse(aiSettingsReport(3, true, "", "many")).inlineCommentEveryLines, 7);
});

test("the shipped rules say how often, where and what to comment, and what never to touch", () => {
  assert.match(rules, /\*\*Inline comments:\*\* write about one comment line for every \*\*7\*\* lines of code/);
  assert.match(rules, /not blank lines, comment lines or lines holding only `\{` or `\}`/);
  assert.match(rules, /directly above a block/);
  assert.match(rules, /never inside one/);
  assert.match(rules, /comment the blocks that most need it/);
  assert.match(rules, /short plain-English `\/\/` line[^\n]*what the block does or why/);
  assert.match(rules, /never repeat the code and never leave commented-out code/);
  assert.match(rules, /code you write or change[^\n]*do not add to, rewrite or delete existing comments/);
  assert.match(rules, /header comment is separate/);
  assert.match(rules, /prompt asks for comments, or for none, follow the prompt/);
});

test("plain Copilot chat is told to read inlineCommentEveryLines with the settings tool", () => {
  assert.match(rules, /In VS Code, call the `#bmlSettings` tool \(`argano_bml_get_settings`\)[^\n]*`inlineCommentEveryLines`[^\n]*replaces the 7 above\./);
});

test("Cursor and Antigravity get the number written in and no tool note", () => {
  const text = composeAiRules(rules, "", false, 3, false, "", 4);
  assert.match(text, /one comment line for every \*\*4\*\* lines of code/);
  assert.doesNotMatch(text, /`inlineCommentEveryLines` value|#bmlSettings/);
});

test("with 0 every IDE's rules say to write no inline comments, and keep the header comment and the prompt override", () => {
  for (const keepToolNotes of [false, true]) {
    const text = composeAiRules(rules, "", false, 3, keepToolNotes, "", 0);
    assert.match(text, /\*\*Inline comments are off:\*\* do not write inline comments/, `keepToolNotes=${keepToolNotes}`);
    assert.match(text, /header comment is separate/);
    assert.match(text, /prompt asks for comments, or for none, follow the prompt/);
    assert.doesNotMatch(text, /for every \*\*\d+\*\* lines of code/);
  }
});

test("review fixes: off also forbids rewriting comments, edits count only changed lines, and the style guide defers to the setting", () => {
  assert.match(composeAiRules(rules, "", false, 3, false, "", 0), /Do not add to, rewrite or delete existing comments/);
  assert.match(rules, /count the lines you write or change, not the whole script/i);
  const style = read("resources/topics/34-oracle-bml-style.md");
  assert.match(style, /argano\.bml\.ai\.inlineCommentEveryLines/);
  assert.doesNotMatch(style, /inside large blocks/);
  assert.match(style, /skipped when the setting is `0`/);
});

test("the glossary defines the two comment terms without describing the setting", () => {
  const glossary = read("GLOSSARY.md");
  const section = glossary.slice(glossary.indexOf("**Header comment**"), glossary.indexOf("**Library directory**"));
  assert.match(section, /\*\*Inline comment\*\*/);
  assert.doesNotMatch(section, /setting|zero|follow/i);
});

test("the settings tool's user-facing description lists the comment setting", () => {
  const tool = pkg.contributes.languageModelTools.find((t: { name: string }) => t.name === "argano_bml_get_settings");
  assert.match(tool.userDescription, /inline comment/i);
});

test("the default composes to the shipped 7", () => {
  assert.match(composeAiRules(rules, "", false, 3, false, ""), /for every \*\*7\*\* lines of code/);
});

test("Claude Code rules name the MCP tool for the setting and never say 'in VS Code'", () => {
  const manifest = JSON.parse(read("package.json"));
  const skill = buildClaudeSkill("C:\\ext", composeAiRules(rules, "", false, 3, true, "", 5), toolReferenceMap(manifest));
  assert.match(skill, /for every \*\*5\*\* lines of code/);
  assert.match(skill, /mcp__argano-bml__argano_bml_get_settings/);
  assert.doesNotMatch(skill, /#bmlSettings/);
});

test("the setting is an integer from 0 to 50 with default 7, which a workspace may override", () => {
  const setting = pkg.contributes.configuration.properties["argano.bml.ai.inlineCommentEveryLines"];
  assert.equal(setting.type, "integer");
  assert.equal(setting.default, 7);
  assert.equal(setting.minimum, 0);
  assert.equal(setting.maximum, 50);
  assert.equal(setting.scope, undefined, "no application scope: a team can set it in .vscode/settings.json");
});

test("the settings tool's description names the setting, and changing it rewrites the Cursor/Antigravity rules and the Claude files", () => {
  const tool = pkg.contributes.languageModelTools.find((t: { name: string }) => t.name === "argano_bml_get_settings");
  assert.match(tool.modelDescription, /inlineCommentEveryLines/);
  assert.match(read("src/client/ai-setup.ts"), /argano\.bml\.ai\.inlineCommentEveryLines/);
  assert.match(read("src/client/claude-code.ts"), /argano\.bml\.ai\.inlineCommentEveryLines/);
});
