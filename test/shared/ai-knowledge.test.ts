// Tests for the bundled AI knowledge helpers (IDE detection, user-level rule/skill generation, and local doc lookup).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { aiSettingsReport, normalizeMaxValidateRetries, buildAntigravityRule, buildCursorSkill, composeAiRules, detectIde, lookupBmlFunction, searchBmlTopics } from "../../src/shared/ai-knowledge.ts";
import { createCatalog } from "../../src/shared/catalog.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (relative: string): string => readFileSync(`${root}${relative}`, "utf8");

function topicMarkdownFiles(): string[] {
  return readdirSync(join(root, "resources", "topics"))
    .filter((name) => name.endsWith(".md"))
    .sort();
}

function topicFilesListedInIndex(index: string): string[] {
  const names = new Set<string>();
  for (const match of index.matchAll(/`(\d{2}-[a-z0-9-]+\.md)`/g)) {
    names.add(match[1]);
  }
  return [...names].sort();
}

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
  assert.match(md, /First action for commerce attribute names/);
  assert.match(md, /Do \*\*not\*\* open other workspace `\.bml` or `-meta\.json` files, for names or for patterns/);
});


test("buildAntigravityRule produces an always_on rule pointing at the extension path", () => {
  const md = buildAntigravityRule("C:\\ext\\argano-bml", "Rule 1.");
  assert.match(md, /^---\r?\ntrigger: always_on\r?\n---/);
  assert.ok(md.includes("C:/ext/argano-bml/resources/ai/INDEX.md"));
  assert.ok(md.includes("Rule 1."));
  assert.match(md, /First action for commerce attribute names/);
});

test("lookupBmlFunction finds exact and partial matches from the bundled catalog", () => {
  const catalog = createCatalog(JSON.parse(read("resources/catalog.json")), JSON.parse(read("resources/arity-observed.json")));
  const exact = lookupBmlFunction(catalog, "replace");
  assert.match(exact, /replace\(/);
  const missing = lookupBmlFunction(catalog, "notARealBmlFunctionXYZ");
  assert.match(missing, /No BML function/i);
});

test("searchBmlTopics finds relevant topic excerpts", () => {
  const topics = [{ name: "26-system-variables.md", content: "# Standard system variables\n_transaction_customer_id is the customer id." }];
  const hit = searchBmlTopics(topics, "customer_id");
  assert.match(hit, /26-system-variables\.md/);
  assert.match(hit, /_transaction_customer_id/);
  assert.match(searchBmlTopics(topics, "zzzz_no_match"), /No guide mentions/i);
});

test("searchBmlTopics ranks sections by shared words instead of needing every word", () => {
  const topics = [
    { name: "23-dates.md", content: "# Dates\ntags: date\n\n## Parse\nUse strtojavadate to parse a date string.\n\n## Compare\ncomparedates returns -1, 0 or 1." },
    { name: "03-meta-json.md", content: "# The companion meta file\ntags: meta\n\n## Util library\nvariableName and parameters and returnType." },
  ];
  const r = searchBmlTopics(topics, "parse date string format comparison function");
  assert.match(r, /^\[23-dates\.md\]/);
  assert.match(r, /strtojavadate/);
  assert.match(searchBmlTopics(topics, "03-meta-json anything at all"), /\[03-meta-json\.md\]/, "a guide name returns that guide");
  const none = searchBmlTopics(topics, "zzqq");
  assert.match(none, /No guide mentions/);
  assert.match(none, /- 23-dates\.md: Dates/);
});

test("searchBmlTopics finds split/join content from the bundled topics folder", () => {
  const topics = topicMarkdownFiles().map((name) => ({ name, content: read(`resources/topics/${name}`) }));
  const hit = searchBmlTopics(topics, "split join");
  assert.match(hit, /21-strings-split-join\.md|20-collections\.md/);
  assert.doesNotMatch(hit, /No matching/i);
});

test("composeAiRules includes or omits optional prompt-comment rules based on the setting", () => {
  const withPrompt = composeAiRules("Base rule.", "---\nname: opt\n---\nPrompt rule.", true);
  assert.ok(withPrompt.includes("Base rule."));
  assert.ok(withPrompt.includes("Prompt rule."));
  const withoutPrompt = composeAiRules("Base rule.", "---\nname: opt\n---\nPrompt rule.", false);
  assert.ok(withoutPrompt.includes("Base rule."));
  assert.ok(!withoutPrompt.includes("Prompt rule."));
});

test("the VS Code settings note is dropped for Cursor and Antigravity, which get the number written in", () => {
  const base = "Attempt at most **3** validate-and-fix retries (configured via `argano.bml.ai.maxValidateRetries`). In VS Code, call the `#bmlSettings` tool (`argano_bml_get_settings`) before the first retry: its `maxValidateRetries` value replaces the 3 above. Then stop.";
  const composed = composeAiRules(base, "", false, 6);
  assert.ok(composed.includes("**6** validate-and-fix retries"));
  assert.doesNotMatch(composed, /bmlSettings/);
  assert.match(composed, /\. Then stop\./);
});

test("the bundled instructions tell VS Code agents to read the retry limit with #bmlSettings", () => {
  assert.match(readFileSync(new URL("../../resources/ai/bml.instructions.md", import.meta.url), "utf8"), /#bmlSettings/);
});

test("aiSettingsReport returns the clamped settings as JSON (REVIEW.md B6)", () => {
  assert.deepEqual(JSON.parse(aiSettingsReport(6, false)), { maxValidateRetries: 6, includePromptComment: false, inlineCommentEveryLines: 7, debugPrints: true });
  assert.deepEqual(JSON.parse(aiSettingsReport(50, undefined)), { maxValidateRetries: 10, includePromptComment: true, inlineCommentEveryLines: 7, debugPrints: true });
  assert.deepEqual(JSON.parse(aiSettingsReport("x", true)), { maxValidateRetries: 3, includePromptComment: true, inlineCommentEveryLines: 7, debugPrints: true });
});

test("composeAiRules applies configured maxValidateRetries to the retry limit", () => {
  const base = "Attempt at most **3** validate-and-fix retries (configured via `argano.bml.ai.maxValidateRetries`).";
  const custom = composeAiRules(base, "", false, 5);
  assert.ok(custom.includes("**5** validate-and-fix retries"));
  const clamped = composeAiRules(base, "", false, 0);
  assert.ok(clamped.includes("**1** validate-and-fix retries"));
});

test("instructions cap validate-and-fix retries and require asking the user to intervene", () => {
  const rules = read("resources/ai/bml.instructions.md");
  assert.match(rules, /at most \*\*3\*\* validate-and-fix retries/i);
  assert.match(rules, /argano\.bml\.ai\.maxValidateRetries/);
  assert.match(rules, /ask the user to intervene/i);
});

test("bundled AI files exist and INDEX.md matches every topics/*.md file", () => {
  assert.ok(existsSync(`${root}resources/ai/bml.instructions.md`));
  assert.ok(existsSync(`${root}resources/ai/bml-prompt-comment.instructions.md`));
  const promptRule = read("resources/ai/bml-prompt-comment.instructions.md");
  assert.match(promptRule, /Prompt History/i);
  assert.match(promptRule, /timestamp/i);

  const onDisk = topicMarkdownFiles();
  const inIndex = topicFilesListedInIndex(read("resources/ai/INDEX.md"));
  assert.deepEqual(inIndex, onDisk, "INDEX.md topic list must match resources/topics/*.md exactly");
  assert.ok(onDisk.includes("21-strings-split-join.md"));
  assert.ok(onDisk.includes("34-oracle-bml-style.md"));
  // vsce lets any "!" line win, so scratch notes stay out only if topics are kept by exact pattern (REVIEW.md B3).
  const ignore = read(".vscodeignore");
  assert.match(ignore, /^!resources\/topics\/\*\.md$/m, "only topic .md files may be kept");
  assert.doesNotMatch(ignore, /^!resources\/\*\*$/m, "a broad !resources/** would ship scratch notes such as resources/topics/others");
  assert.match(read(".gitignore"), /resources\/topics\/others/);
});

test("instructions steer away from the null-check cascade, per-line calls and returned error text", () => {
  const rules = read("resources/ai/bml.instructions.md");
  assert.doesNotMatch(rules, /Validate external inputs \(HTTP responses, user-entered text\) with `isnull`/, "the old rule produced isnull on every value");
  assert.match(rules, /attributes \(header and line, whatever their suffix or type\) are never null/i);
  assert.match(rules, /never `isnull` on a util's dictionary result/i);
  assert.match(rules, /`containskey`/);
  assert.match(rules, /`and` \/ `or` short-circuit/);
  assert.match(rules, /`throwerror\(message\)` for inputs the user can fix/);
  assert.match(rules, /one request for all lines/i);
  assert.match(rules, /`urldata` never returns null/);
  assert.match(rules, /`"200"` or `"201"`/);
  assert.match(rules, /never parse it with `isnumber` \/ `atoi`/);
  assert.match(rules, /jsonget\(obj, "unitCost", "float", 0\.0\)/);
  assert.match(rules, /only for a field the API may send as JSON `null`, check `not\(isjsonnull/);
  assert.match(rules, /Never return error text/);
  assert.match(rules, /\(net price - unit cost\) \/ net price/);
});

test("INDEX and instructions require common-variables.md over guessing from existing BML", () => {
  const index = read("resources/ai/INDEX.md");
  const rules = read("resources/ai/bml.instructions.md");
  assert.match(index, /common-variables\.md/);
  assert.match(index, /attributes\.json/);
  assert.match(index, /do not open other workspace `\.bml`/i);
  assert.match(index, /Analyze Code/);
  assert.match(rules, /common-variables\.md/);
  assert.match(rules, /Do not open other workspace `\.bml` files to discover names/i);
});

test("instructions and integration topics forbid calling nonexistent util/commerce libraries", () => {
  const index = read("resources/ai/INDEX.md");
  const rules = read("resources/ai/bml.instructions.md");
  assert.match(rules, /never call a `util\.\*` or `commerce\.\*` library that does not exist/i);
  assert.match(rules, /bundled BML topic guides.*illustrative examples, not built-in/i);
  assert.match(index, /illustrative examples, not built-in/i);

  const specialTables = read("resources/topics/12-special-tables-integration-center-parts.md");
  const fusion = read("resources/topics/15-fusion-and-oic-rest.md");
  assert.doesNotMatch(specialTables, /util\.getGenericIntegration\(/, "topic 12 should show inline bmql instead of an assumed util.getGenericIntegration()");
  assert.doesNotMatch(fusion, /util\.getGenericIntegration\(/, "topic 15 should not call an assumed util.getGenericIntegration()");
});

test("instructions and meta topic explicitly state _document_number is line-only and never in systemAttributes or mainDocAttributes", () => {
  const rules = read("resources/ai/bml.instructions.md");
  const metaTopic = read("resources/topics/03-meta-json.md");
  assert.match(rules, /`_document_number` is line-only/i);
  assert.match(rules, /never.*bare `_document_number`/i);
  assert.match(rules, /never.*`_document_number`.*`systemAttributes`/i);
  assert.match(metaTopic, /never.*`mainDocAttributes`.*`systemAttributes`/i);
});

test("instructions and the attributes topic document return-string scope and last-write-wins", () => {
  const rules = read("resources/ai/bml.instructions.md");
  assert.match(rules, /writes a \*\*Header attribute\*\*/);
  assert.match(rules, /only the last .* set in the same sequential block takes effect/);
  const topic = read("resources/topics/04-setting-attributes.md");
  assert.match(topic, /## Scope and repeated sets/);
  assert.match(topic, /return-string-overwritten/);
});

// Queries Copilot actually sent to #bmlDocs (December 2026 sessions) and the guide that must be in the top three.
// The old all-words search failed most of these, which made the agent re-search dozens of times.
test("searchBmlTopics finds the right guide for real agent queries", () => {
  const topics = topicMarkdownFiles().map((name) => ({ name, content: read(`resources/topics/${name}`) }));
  const cases: [string, string][] = [
    ["parse date string date format date comparison date function dateDiff", "23-dates"],
    ["error handling try catch date parsing BML", "24-validation-errors"],
    ["03-meta-json util library variableName parameters returnType libraryFunctions example", "03-meta-json"],
    ["meta json required fields variableName parameters returnType util library", "03-meta-json"],
    ["urldata HTTP POST headers body Status-Code Error-Message response", "13-integrations-http"],
    ["construct JSON payload jsonarray append jsonput arrays in BML", "19-json-arraysets"],
    ["jsonarraysize iterate JSON array index loop", "19-json-arraysets"],
    ["stringbuilder sbappend sbtostring", "20-collections"],
    ["dictionary types dict integer string put get containskey", "20-collections"],
    ["for loop range integer array syntax BML", "35-conditionals-and-loops"],
    ["Loop example for i in range(x)", "35-conditionals-and-loops"],
    ["string length function strlen", "21-strings-split-join"],
    ["len string length", "21-strings-split-join"],
    ["coding standards BML library metadata prompt history comment header examples", "32-coding-standards"],
  ];
  for (const [query, guide] of cases) {
    const top = [...new Set([...searchBmlTopics(topics, query).matchAll(/^\[(.+?)\.md\]/gm)].map((m) => m[1]))].slice(0, 3);
    assert.ok(top.includes(guide), `${query} -> ${top.join(", ")} (expected ${guide})`);
  }
});

test("normalizeMaxValidateRetries keeps a whole number between 1 and 10 and falls back to 3", () => {
  assert.equal(normalizeMaxValidateRetries(6), 6);
  assert.equal(normalizeMaxValidateRetries(0), 1);
  assert.equal(normalizeMaxValidateRetries(99), 10);
  assert.equal(normalizeMaxValidateRetries(2.9), 2);
  assert.equal(normalizeMaxValidateRetries("many"), 3);
  assert.equal(normalizeMaxValidateRetries(undefined), 3);
});