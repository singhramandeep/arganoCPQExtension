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

test("the issues come first, then the rewrite, and what is good last", () => {
  const html = render(storedReview());
  const order = ["Issues", "Rewritten script", "Why it is better", "Readability improvements", "What is good"];
  let at = -1;
  for (const title of order) {
    const next = html.indexOf(`<h2>${title}</h2>`);
    assert.ok(next > at, `${title} should come after the previous section`);
    at = next;
  }
  assert.ok(html.indexOf('data-action="apply"') < html.indexOf("<h2>Issues</h2>"), "Apply is at the top");
  assert.ok(html.indexOf("Compile check:") < html.indexOf("<h2>Issues</h2>"));
});

test("each negative shows its severity, category, impact, fix and a link to its line", () => {
  const html = render(storedReview());
  assert.match(html, /class="severity high">High</);
  assert.match(html, /class="severity low">Low</);
  assert.match(html, /Risk/);
  assert.match(html, /<p class="soft">Fails for some quotes\.<\/p>/);
  assert.match(html, /Fix:<\/strong> Initialise above the if\./);
  assert.match(html, /data-line="3"/);
  assert.ok(html.indexOf("severity high") < html.indexOf("severity low"));
});

test("a current review offers Show diff and an enabled Apply", () => {
  const html = render(storedReview());
  assert.match(html, /data-action="diff"/);
  assert.match(html, /<button type="button" class="primary" data-action="apply">Apply/);
  assert.match(html, /data-action="copy"/);
  assert.match(html, /data-action="again"/);
  assert.match(html, />Current</);
});

test("a changed script shows the banner, the Review again button, and a disabled Apply with the reason", () => {
  const html = render(storedReview(), "changed");
  assert.match(html, /Script changed since this review/);
  assert.match(html, /<button type="button" data-action="apply" disabled[^>]*title="The script changed since this review/);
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
  assert.match(html, /<dt>Lines<\/dt><dd>5 → 1 \(80% smaller\)/);
});

test("a clean review has no rewrite, no Apply and no diff, only the verdict and Review again", () => {
  const html = render(cleanReview());
  assert.match(html, /No changes recommended/);
  assert.doesNotMatch(html, /data-action="apply"|data-action="diff"|Rewritten script|<dt>Lines/);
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

test("a findings-only review shows generating, failed, cancelled and idle rewrite states", () => {
  const base = storedReview();
  const findingsOnly = { ...base, review: { ...base.review, rewrite: null }, size: null, rewriteHash: null, checks: null, compile: null };
  const renderWith = (rewriteStatus: Parameters<typeof renderReviewPage>[0]["rewriteStatus"]) =>
    renderReviewPage({ scriptName: "calc.bml", entry: findingsOnly, state: "current", saveNote: null, rewriteStatus, nonce: "N0NCE", cspSource: "vscode-webview://test", timeZone: "UTC" });

  const gen = renderWith({ state: "generating", message: "Generating rewrite in the background..." });
  assert.match(gen, /Generating rewrite in the background/);
  assert.match(gen, /data-action="cancel-rewrite"/);

  const failed = renderWith({ state: "failed", error: "Timed out" });
  assert.match(failed, /Rewrite failed: Timed out/);
  assert.match(failed, /data-action="retry-rewrite"/);

  const cancelled = renderWith({ state: "cancelled" });
  assert.match(cancelled, /Rewrite cancelled\./);
  assert.match(cancelled, /data-action="retry-rewrite"/);

  const idle = renderWith({ state: "idle" });
  assert.match(idle, /Rewrite has not been generated yet\./);
  assert.match(idle, /data-action="retry-rewrite"/);
});
