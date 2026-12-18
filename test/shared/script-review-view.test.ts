import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDecision, reviewConsentText, reviewToMarkdown } from "../../src/shared/script-review-view.ts";
import { cleanReview, storedReview } from "../helpers/review.ts";

test("a current review with a clean compile check can be applied without asking", () => {
  assert.deepEqual(applyDecision(storedReview(), "current"), { allowed: true, reason: null, needsConfirm: false });
});

test("there is nothing to apply when the review found no issues", () => {
  assert.deepEqual(applyDecision(cleanReview(), "current"), { allowed: false, reason: null, needsConfirm: false });
});

test("Apply is off once the script changed, so newer edits are never overwritten", () => {
  const decision = applyDecision(storedReview(), "changed");
  assert.equal(decision.allowed, false);
  assert.match(decision.reason ?? "", /script changed since this review/i);
});

test("Apply is off when the rewrite is already in the script", () => {
  const decision = applyDecision(storedReview(), "applied");
  assert.equal(decision.allowed, false);
  assert.match(decision.reason ?? "", /already applied/i);
});

test("local syntax errors and a server rejection each block Apply, with the reason", () => {
  const syntax = applyDecision(storedReview({ checks: { errors: ["Line 1: Expected ';'"], warnings: [] } }), "current");
  assert.equal(syntax.allowed, false);
  assert.match(syntax.reason ?? "", /syntax/i);
  const server = applyDecision(storedReview({ compile: { status: "failed", environment: "Acme / DEV", errors: ["Line 2: bad"] } }), "current");
  assert.equal(server.allowed, false);
  assert.match(server.reason ?? "", /CPQ server rejected/i);
});

test("a rewrite the server could not check can be applied, but only after the user confirms", () => {
  const decision = applyDecision(storedReview({ compile: { status: "not-checked", reason: "prod environment", errors: [] } }), "current");
  assert.deepEqual(decision, { allowed: true, reason: null, needsConfirm: true });
});

test("the Markdown copy has the fixed sections, all as bullets, with severity and impact on each negative", () => {
  const md = reviewToMarkdown("calc_t", storedReview(), "UTC");
  const order = ["# Script review: calc_t", "## Summary", "## Positives", "## Negatives", "## Rewritten script", "## Why it is better", "## Readability improvements", "## Code size", "## Compile check"];
  let at = -1;
  for (const heading of order) {
    const next = md.indexOf(heading);
    assert.ok(next > at, `${heading} should come after the previous section`);
    at = next;
  }
  assert.match(md, /Reviewed 19 Dec 2026, 06:31 with Test Model \(test\)/);
  assert.ok(md.indexOf("High - Variable <set> in a branch") < md.indexOf("Low - Low item"), "high severity first");
  assert.match(md, /\(Risk, line 3\)/);
  assert.match(md, /- Impact: Fails for some quotes\./);
  assert.match(md, /- Fix: Initialise above the if\./);
  assert.match(md, /```bml\nreturn a > 1;\n\n?```/);
  assert.match(md, /- Lines: 5 → 1 \(80% smaller\)/);
  assert.match(md, /- Passed on Acme \/ DEV/);
});

test("a clean review says no changes are recommended and has no rewrite sections", () => {
  const md = reviewToMarkdown("calc_t", cleanReview(), "UTC");
  assert.match(md, /## Negatives\n- None/);
  assert.match(md, /No changes recommended/);
  assert.doesNotMatch(md, /## Rewritten script|## Code size|## Compile check/);
});

test("a longer rewrite is described as larger, and an unchecked compile says why", () => {
  const longer = storedReview({
    size: { linesBefore: 2, linesAfter: 3, charsBefore: 10, charsAfter: 15, linesSavedPercent: -50, charsSavedPercent: -50 },
    compile: { status: "not-checked", reason: "prod environment", errors: [] },
  });
  const md = reviewToMarkdown("calc_t", longer, "UTC");
  assert.match(md, /- Lines: 2 → 3 \(50% larger\)/);
  assert.match(md, /- Not checked on the CPQ server: prod environment/);
});

test("the consent question names the script and how much is sent", () => {
  const text = reviewConsentText("calc.bml", 120, 4800, 1600);
  assert.match(text, /calc\.bml/);
  assert.match(text, /120 lines/);
  assert.match(text, /about 1,?600 tokens/);
  assert.match(text, /-meta\.json/);
});

test("the consent question reads right for a one-line script", () => {
  assert.match(reviewConsentText("a.bml", 1, 10, 30), /1 line\b/);
});