import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFindingsReply, parseReviewReply, parseRewriteReply, sizeMetrics } from "../../src/shared/script-review.ts";

const finding = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  title: "Variable first set inside a branch",
  severity: "high",
  category: "risk",
  impact: "The script fails only for some quotes.",
  line: 12,
  fix: "Initialise it above the if.",
  ...over,
});

const reply = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({
    summary: "Readable overall, one real risk.",
    positives: ["Uses a string builder."],
    negatives: [finding()],
    rewrite: { code: "x = 0;\nreturn x;\n", why: ["Initialised above the if."], readability: ["One statement per line."] },
    ...over,
  });

test("a valid reply becomes a review with positives, negatives and a rewrite", () => {
  const parsed = parseReviewReply(reply());
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.review.summary, "Readable overall, one real risk.");
  assert.deepEqual(parsed.review.positives, ["Uses a string builder."]);
  assert.equal(parsed.review.negatives[0].severity, "high");
  assert.equal(parsed.review.negatives[0].line, 12);
  assert.equal(parsed.review.rewrite?.code, "x = 0;\nreturn x;\n");
});

test("a reply wrapped in a markdown code fence or prose is still read", () => {
  const fenced = `Here is the review:\n\`\`\`json\n${reply()}\n\`\`\`\nHope that helps.`;
  assert.equal(parseReviewReply(fenced).ok, true);
});

test("negatives are sorted high, medium, low and keep their order within a level", () => {
  const negatives = [finding({ title: "L1", severity: "low" }), finding({ title: "H1", severity: "high" }), finding({ title: "M1", severity: "medium" }), finding({ title: "H2", severity: "High" })];
  const parsed = parseReviewReply(reply({ negatives }));
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.review.negatives.map((n) => n.title), ["H1", "H2", "M1", "L1"]);
});

test("no negatives means no rewrite, even if the model sent one", () => {
  const parsed = parseReviewReply(reply({ negatives: [] }));
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.equal(parsed.review.rewrite, null);
  assert.deepEqual(parsed.review.negatives, []);
});

test("issues without a rewrite are rejected so the caller can ask again", () => {
  const parsed = parseReviewReply(reply({ rewrite: null }));
  assert.equal(parsed.ok, false);
  if (parsed.ok) return;
  assert.match(parsed.error, /rewrite/i);
});

test("a finding with an unknown severity or category is rejected with the reason", () => {
  const badSeverity = parseReviewReply(reply({ negatives: [finding({ severity: "critical" })] }));
  assert.equal(badSeverity.ok, false);
  if (!badSeverity.ok) assert.match(badSeverity.error, /severity/i);
  const badCategory = parseReviewReply(reply({ negatives: [finding({ category: "style" })] }));
  assert.equal(badCategory.ok, false);
  if (!badCategory.ok) assert.match(badCategory.error, /category/i);
});

test("a finding line must be a positive whole number or null", () => {
  assert.equal(parseReviewReply(reply({ negatives: [finding({ line: 0 })] })).ok, false);
  assert.equal(parseReviewReply(reply({ negatives: [finding({ line: 2.5 })] })).ok, false);
  assert.equal(parseReviewReply(reply({ negatives: [finding({ line: null })] })).ok, true);
});

test("text that is not JSON, or lacks a summary, is rejected", () => {
  assert.equal(parseReviewReply("I could not review this.").ok, false);
  assert.equal(parseReviewReply("{not json}").ok, false);
  assert.equal(parseReviewReply(reply({ summary: "" })).ok, false);
});

test("sizeMetrics reports lines and characters before and after, with the percentage saved", () => {
  const before = "a = 1;\nb = 2;\nc = 3;\nd = 4;\n";
  const after = "a = 1;\nb = 2;\n";
  assert.deepEqual(sizeMetrics(before, after), {
    linesBefore: 4,
    linesAfter: 2,
    charsBefore: 28,
    charsAfter: 14,
    linesSavedPercent: 50,
    charsSavedPercent: 50,
  });
});

test("sizeMetrics shows a negative saving when the rewrite is longer, and 0 for an empty original", () => {
  assert.equal(sizeMetrics("a;\n", "a;\nb;\n").linesSavedPercent, -100);
  assert.equal(sizeMetrics("", "a;\n").linesSavedPercent, 0);
});

test("parseFindingsReply accepts findings with negatives and no rewrite", () => {
  const parsed = parseFindingsReply(JSON.stringify({ summary: "Has one issue.", positives: ["Clear"], negatives: [finding()] }));
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.review.negatives.length, 1);
    assert.equal(parsed.review.rewrite, null);
  }
});

test("parseRewriteReply parses a standalone rewrite object and rejects empty code", () => {
  const ok = parseRewriteReply(JSON.stringify({ code: "return 1;\n", why: ["Simpler"], readability: ["Shorter"] }));
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.rewrite.code, "return 1;\n");
  assert.equal(parseRewriteReply(JSON.stringify({ code: "", why: ["Simpler"] })).ok, false);
});
