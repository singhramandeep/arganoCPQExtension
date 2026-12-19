import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALWAYS_TOPICS,
  MAX_EXTRA_TOPICS,
  buildFindingsPrompt,
  buildFixPrompt,
  buildRepairPrompt,
  buildReviewPrompt,
  buildRewritePrompt,
  estimateTokens,
  selectReviewTopics,
} from "../../src/shared/script-review-prompt.ts";
import { parseCodeReply } from "../../src/shared/script-review.ts";

const ALL = [
  ...ALWAYS_TOPICS,
  "04-setting-attributes.md",
  "06-line-items.md",
  "11-data-tables-bmql.md",
  "13-integrations-http.md",
  "19-json-arraysets.md",
  "23-dates.md",
  "36-script-review.md",
];

test("every review gets the always-on style topics and nothing else when the code uses nothing special", () => {
  assert.deepEqual(selectReviewTopics("x = 1;\nreturn x;", ALL), [...ALWAYS_TOPICS]);
});

test("topics for what the code uses are added after the always-on ones", () => {
  const code = 'rows = bmql("select a from t");\nresp = urldata("https://x", "GET", "");\nj = jsonget(resp, "a");';
  assert.deepEqual(selectReviewTopics(code, ALL), [...ALWAYS_TOPICS, "11-data-tables-bmql.md", "13-integrations-http.md", "19-json-arraysets.md"]);
});

test("at most three extra topics are added, and topics that are not shipped are skipped", () => {
  const code = 'bmql("a"); urldata("u","GET",""); jsonput(j,"a","b"); getdate(); for l in transactionLine { }';
  const picked = selectReviewTopics(code, ALL);
  assert.equal(picked.length, ALWAYS_TOPICS.length + MAX_EXTRA_TOPICS);
  assert.deepEqual(selectReviewTopics("bmql(\"a\");", ALWAYS_TOPICS), [...ALWAYS_TOPICS]);
});

const input = {
  criteria: "CRITERIA-TEXT: judge readability first.",
  topics: [{ name: "32-coding-standards.md", text: "Initialise variables at the top." }],
  code: "x = 0;\nif (a > 1) {\n  x = 1;\n}\nreturn x;",
  meta: '{"variableName":"calc_t"}',
  diagnostics: [{ line: 2, message: "Unused variable 'a'" }],
  inlineCommentEveryLines: 7,
};

test("the review prompt carries the criteria, topics, numbered code, meta and what the editor already reported", () => {
  const prompt = buildReviewPrompt(input);
  assert.match(prompt, /CRITERIA-TEXT: judge readability first\./);
  assert.match(prompt, /32-coding-standards\.md/);
  assert.match(prompt, /Initialise variables at the top\./);
  assert.match(prompt, /^\s*1\| x = 0;$/m);
  assert.match(prompt, /^\s*5\| return x;$/m);
  assert.match(prompt, /"variableName":"calc_t"/);
  assert.match(prompt, /line 2: Unused variable 'a'/);
});

test("the review prompt names the reply fields and every allowed severity and category", () => {
  const prompt = buildReviewPrompt(input);
  for (const word of ["summary", "positives", "negatives", "rewrite", "high", "medium", "low", "readability", "unnecessary-code", "performance"]) assert.ok(prompt.includes(word), word);
  assert.match(prompt, /only (a )?JSON/i);
});

test("the prompt states the rewrite rules: same behaviour, no new calls, header kept, only when there are issues", () => {
  const prompt = buildReviewPrompt(input);
  assert.match(prompt, /same behaviou?r/i);
  assert.match(prompt, /no new (`?util`?|calls)/i);
  assert.match(prompt, /header comment[^.]*unchanged|keep the header comment/i);
  assert.match(prompt, /no (issues|negatives)[^.]*rewrite[^.]*null|rewrite[^.]*null[^.]*no (issues|negatives)/i);
});

test("the inline comment rule follows the setting, and 0 forbids new inline comments", () => {
  assert.match(buildReviewPrompt(input), /one comment line for every 7 lines/i);
  assert.match(buildReviewPrompt({ ...input, inlineCommentEveryLines: 0 }), /do not add inline comments/i);
});

test("a prompt without editor diagnostics or meta says so instead of printing empty sections", () => {
  const prompt = buildReviewPrompt({ ...input, diagnostics: [], meta: null });
  assert.match(prompt, /none reported/i);
  assert.match(prompt, /no meta file/i);
});

test("the fix prompt returns the failed rewrite with the server errors and asks for only the code", () => {
  const prompt = buildFixPrompt({ rewriteCode: "y = ;", errors: ["Line 1: unexpected ;"], inlineCommentEveryLines: 7 });
  assert.match(prompt, /y = ;/);
  assert.match(prompt, /Line 1: unexpected ;/);
  assert.match(prompt, /"code"/);
});

test("the repair prompt tells the model what was wrong with its reply", () => {
  assert.match(buildRepairPrompt('"severity" is not allowed'), /"severity" is not allowed/);
});

test("a code reply is read from JSON or from a fenced block, and empty code is rejected", () => {
  assert.deepEqual(parseCodeReply('{"code":"x = 1;\\n"}'), { ok: true, code: "x = 1;\n" });
  assert.deepEqual(parseCodeReply("```json\n{\"code\":\"a;\"}\n```"), { ok: true, code: "a;" });
  assert.equal(parseCodeReply('{"code":""}').ok, false);
  assert.equal(parseCodeReply("no json").ok, false);
});

test("estimateTokens is a cautious size guess so a too-large prompt is caught before sending", () => {
  assert.equal(estimateTokens(""), 0);
  assert.equal(estimateTokens("abcdefghi"), 3);
  assert.equal(estimateTokens("abcdefghij"), 4);
});

test("buildFindingsPrompt asks for findings only and omits rewrite rules", () => {
  const prompt = buildFindingsPrompt(input);
  assert.match(prompt, /"summary"/);
  assert.match(prompt, /"negatives"/);
  assert.match(prompt, /separate step handles the rewrite/i);
  assert.doesNotMatch(prompt, /Rewrite rules:/);
});

test("buildRewritePrompt includes the Part 1 findings and asks for only the rewrite JSON", () => {
  const prompt = buildRewritePrompt({
    topics: input.topics,
    code: input.code,
    meta: input.meta,
    negatives: [{ title: "Dead branch", severity: "medium", category: "unnecessary-code", impact: "Confuses readers", line: 1, fix: "Remove it" }],
    inlineCommentEveryLines: 7,
  });
  assert.match(prompt, /Dead branch/);
  assert.match(prompt, /"code"/);
  assert.match(prompt, /"why"/);
  assert.match(prompt, /Rewrite rules:/);
});
