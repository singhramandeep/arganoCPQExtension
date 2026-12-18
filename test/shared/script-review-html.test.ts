import { test } from "node:test";
import assert from "node:assert/strict";
import { renderReviewPage } from "../../src/client/webviews/script-review-html.ts";
import { cleanReview, storedReview } from "../helpers/review.ts";
import type { ReviewState, StoredReview } from "../../src/shared/script-review-store.ts";

const render = (entry: StoredReview, state: ReviewState = "current", saveNote: string | null = null): string =>
  renderReviewPage({ scriptName: "calc_t", entry, state, saveNote, nonce: "N0NCE", cspSource: "vscode-resource:", timeZone: "UTC" });

test("model text is escaped, so a title or code with markup cannot change the page", () => {
  const html = render(storedReview({ review: { ...storedReview().review, rewrite: { code: "if (a < 1) { x = '</pre><script>1</script>'; }", why: ["<b>bold</b>"], readability: [] } } }));
  assert.ok(!html.includes("Variable <set> in a branch"));
  assert.ok(html.includes("Variable &lt;set&gt; in a branch"));
  assert.ok(!html.includes("</pre><script>1</script>"));
  assert.ok(html.includes("&lt;b&gt;bold&lt;/b&gt;"));
});

test("the sections come in the fixed order", () => {
  const html = render(storedReview());
  const order = ["Summary", "Positives", "Negatives", "Rewritten script", "Why it is better", "Readability improvements", "Code size", "Compile check"];
  let at = -1;
  for (const title of order) {
    const next = html.indexOf(`<h2>${title}</h2>`);
    assert.ok(next > at, `${title} should come after the previous section`);
    at = next;
  }
});

test("each negative shows its severity, category, impact, fix and a link to its line", () => {
  const html = render(storedReview());
  assert.match(html, /sev-high[^>]*>High</);
  assert.match(html, /sev-low[^>]*>Low</);
  assert.match(html, /Risk/);
  assert.match(html, /Impact:<\/strong> Fails for some quotes\./);
  assert.match(html, /Fix:<\/strong> Initialise above the if\./);
  assert.match(html, /data-line="3"/);
  assert.ok(html.indexOf("sev-high") < html.indexOf("sev-low"));
});

test("a current review offers Show diff and an enabled Apply", () => {
  const html = render(storedReview());
  assert.match(html, /data-action="diff"/);
  assert.match(html, /<button data-action="apply"(?![^>]*disabled)[^>]*>Apply/);
  assert.match(html, /data-action="copy"/);
  assert.match(html, /data-action="again"/);
  assert.match(html, />Current</);
});

test("a changed script shows the banner, the Review again button, and a disabled Apply with the reason", () => {
  const html = render(storedReview(), "changed");
  assert.match(html, /Script changed since this review/);
  assert.match(html, /<button data-action="apply"[^>]*disabled[^>]*title="The script changed since this review/);
  assert.match(html, /data-action="again"/);
});

test("an applied review says so and keeps Apply off", () => {
  const html = render(storedReview(), "applied");
  assert.match(html, />Rewrite applied</);
  assert.match(html, /data-action="apply"[^>]*disabled/);
});

test("the compile check shows passed, failed with errors, or not checked with the reason, and warns before Apply", () => {
  assert.match(render(storedReview()), /Passed on Acme \/ DEV/);
  const failed = render(storedReview({ compile: { status: "failed", environment: "Acme / DEV", errors: ["Line 2: bad"] } }));
  assert.match(failed, /Failed on Acme \/ DEV/);
  assert.match(failed, /Line 2: bad/);
  const unchecked = render(storedReview({ compile: { status: "not-checked", reason: "prod environment", errors: [] } }));
  assert.match(unchecked, /Not checked on the CPQ server: prod environment/);
  assert.match(unchecked, /Same behaviour is not proven/);
});

test("the standing note says the same behaviour is not proven, whenever there is a rewrite", () => {
  assert.match(render(storedReview()), /Same behaviour is not proven; run Validate and your tests\./);
});

test("local warnings and syntax errors from the rewrite are listed", () => {
  const html = render(storedReview({ checks: { errors: ["Line 1: Missing semicolon"], warnings: ["Line 3: New unused variable"] } }));
  assert.match(html, /Line 1: Missing semicolon/);
  assert.match(html, /Line 3: New unused variable/);
});

test("the code size section shows before, after and the saving, worked out from the texts", () => {
  const html = render(storedReview());
  assert.match(html, /Lines:<\/strong> 5 → 1 \(80% smaller\)/);
});

test("a clean review has no rewrite, no Apply and no diff, only the verdict and Review again", () => {
  const html = render(cleanReview());
  assert.match(html, /No changes recommended/);
  assert.doesNotMatch(html, /data-action="apply"|data-action="diff"|Rewritten script|Code size/);
  assert.match(html, /data-action="again"/);
  assert.match(html, /None/);
});

test("a note that the review could not be saved is shown", () => {
  assert.match(render(storedReview(), "current", "Not saved: this script is not inside an environment folder."), /Not saved: this script is not inside an environment folder\./);
});

test("the page carries a nonce script and a content security policy", () => {
  const html = render(storedReview());
  assert.match(html, /<script nonce="N0NCE">/);
  assert.match(html, /Content-Security-Policy/);
});
