import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_STORED_REVIEWS,
  clearReviews,
  describeLastReview,
  emptyStore,
  hashText,
  markApplied,
  parseReviewStore,
  putReview,
  reviewState,
  serializeReviewStore,
} from "../../src/shared/script-review-store.ts";
import type { StoredReview } from "../../src/shared/script-review-store.ts";

const CODE = "x = 1;\nreturn x;\n";
const REWRITE = "return 1;\n";

function entry(over: Partial<StoredReview> = {}): StoredReview {
  return {
    reviewedAt: "2026-12-19T06:31:00.000Z",
    model: { name: "Test Model", vendor: "test" },
    codeHash: hashText(CODE),
    review: {
      summary: "Fine.",
      positives: ["Short."],
      negatives: [{ title: "Needless variable", severity: "low", category: "unnecessary-code", impact: "Extra line.", line: 1, fix: "Return directly." }],
      rewrite: { code: REWRITE, why: ["Fewer lines."], readability: ["Clearer."] },
    },
    size: null,
    rewriteHash: hashText(REWRITE),
    checks: { errors: [], warnings: [] },
    compile: { status: "passed", environment: "Acme / DEV", errors: [] },
    appliedAt: null,
    ...over,
  };
}

test("a missing or empty file is an empty store with no problem", () => {
  assert.deepEqual(parseReviewStore(null), { store: emptyStore(), problem: null, skipped: [] });
  assert.deepEqual(parseReviewStore("  \n"), { store: emptyStore(), problem: null, skipped: [] });
});

test("a store survives a write and a read, with sorted keys and a trailing newline", () => {
  let store = putReview(emptyStore(), "b/b.bml", entry());
  store = putReview(store, "a/a.bml", entry({ reviewedAt: "2026-12-20T06:31:00.000Z" }));
  const text = serializeReviewStore(store);
  assert.ok(text.endsWith("}\n"));
  assert.ok(text.indexOf('"a/a.bml"') < text.indexOf('"b/b.bml"'));
  assert.match(text, /^  "reviews": \{/m);
  assert.deepEqual(parseReviewStore(text).store, store);
});

test("a file that is not JSON, or has a newer version, is reported so it is never overwritten", () => {
  const broken = parseReviewStore("{ not json");
  assert.match(broken.problem ?? "", /read|JSON/i);
  assert.deepEqual(broken.store, emptyStore());
  const future = parseReviewStore(JSON.stringify({ version: 99, reviews: {} }));
  assert.match(future.problem ?? "", /version 99/);
});

test("an entry that no longer fits the shape is skipped and named, and the others are kept", () => {
  const text = JSON.stringify({ version: 1, reviews: { "ok/ok.bml": entry(), "bad/bad.bml": { reviewedAt: "x" } } });
  const parsed = parseReviewStore(text);
  assert.deepEqual(Object.keys(parsed.store.reviews), ["ok/ok.bml"]);
  assert.deepEqual(parsed.skipped, ["bad/bad.bml"]);
  assert.equal(parsed.problem, null);
});

test("saving a review for the same script replaces the old one", () => {
  const first = putReview(emptyStore(), "a/a.bml", entry({ reviewedAt: "2026-12-01T00:00:00.000Z" }));
  const second = putReview(first, "a/a.bml", entry({ reviewedAt: "2026-12-02T00:00:00.000Z" }));
  assert.equal(Object.keys(second.reviews).length, 1);
  assert.equal(second.reviews["a/a.bml"].reviewedAt, "2026-12-02T00:00:00.000Z");
});

test("only the most recent reviews are kept once the cap is reached", () => {
  let store = emptyStore();
  for (let i = 0; i < MAX_STORED_REVIEWS + 5; i++) {
    const day = String(i + 1).padStart(3, "0");
    store = putReview(store, `s${day}/s${day}.bml`, entry({ reviewedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() }));
  }
  const keys = Object.keys(store.reviews);
  assert.equal(keys.length, MAX_STORED_REVIEWS);
  assert.ok(!keys.includes("s001/s001.bml"));
  assert.ok(keys.includes(`s${String(MAX_STORED_REVIEWS + 5).padStart(3, "0")}/s${String(MAX_STORED_REVIEWS + 5).padStart(3, "0")}.bml`));
});

test("a review is current while the script is unchanged, applied once it holds the rewrite, and changed otherwise", () => {
  const saved = entry();
  assert.equal(reviewState(saved, CODE), "current");
  assert.equal(reviewState(saved, REWRITE), "applied");
  assert.equal(reviewState(saved, CODE + "// edited\n"), "changed");
});

test("line endings do not change the hash, so a CRLF file still matches the review of its LF text", () => {
  assert.equal(hashText("a\r\nb\r\n"), hashText("a\nb\n"));
  assert.notEqual(hashText("a\nb\n"), hashText("a\nc\n"));
  assert.equal(reviewState(entry(), CODE.replace(/\n/g, "\r\n")), "current");
});

test("a review with no rewrite is never reported as applied", () => {
  const clean = entry({ rewriteHash: null });
  assert.equal(reviewState(clean, CODE), "current");
});

test("marking a review applied records when", () => {
  const applied = markApplied(entry(), "2026-12-19T07:00:00.000Z", "/* log line */\nreturn 1;\n");
  assert.equal(reviewState(applied, "/* log line */\nreturn 1;\n"), "applied");
  assert.equal(applied.appliedAt, "2026-12-19T07:00:00.000Z");
});

test("the tooltip line shows when the last review ran and how many issues it found", () => {
  assert.equal(describeLastReview(entry(), "UTC"), "Last review: 19 Dec 2026, 06:31, 1 issue");
  const none = entry({ review: { summary: "Clean.", positives: ["Good."], negatives: [], rewrite: null } });
  assert.equal(describeLastReview(none, "UTC"), "Last review: 19 Dec 2026, 06:31, no issues");
  const many = entry({ review: { ...entry().review, negatives: [...entry().review.negatives, ...entry().review.negatives, ...entry().review.negatives] } });
  assert.match(describeLastReview(many, "UTC"), /3 issues$/);
});

test("clearing removes every review but keeps the format version", () => {
  const cleared = clearReviews(putReview(emptyStore(), "a/a.bml", entry()));
  assert.deepEqual(cleared, emptyStore());
});

const UNREADABLE = { from: "a newer build", extra: [1, 2] };
const withUnreadable = (): string => JSON.stringify({ version: 1, reviews: { "developerTools/a.bml": entry(), "developerTools/old.bml": UNREADABLE } });

test("an entry that does not fit is kept as it was when the store is written back", () => {
  const parsed = parseReviewStore(withUnreadable());
  assert.deepEqual(parsed.skipped, ["developerTools/old.bml"]);
  const written = JSON.parse(serializeReviewStore(putReview(parsed.store, "developerTools/b.bml", entry())));
  assert.deepEqual(written.reviews["developerTools/old.bml"], UNREADABLE);
  assert.ok(written.reviews["developerTools/a.bml"] && written.reviews["developerTools/b.bml"]);
});

test("a new review for a script replaces its unreadable entry", () => {
  const parsed = parseReviewStore(withUnreadable());
  const replaced = putReview(parsed.store, "developerTools/old.bml", entry());
  assert.equal(replaced.unreadable?.["developerTools/old.bml"], undefined);
  const written = JSON.parse(serializeReviewStore(replaced));
  assert.equal(written.reviews["developerTools/old.bml"].model.name, "Test Model");
});

test("the cap counts readable reviews only, so unreadable entries are never pushed out by it", () => {
  const parsed = parseReviewStore(withUnreadable());
  const full = putReview(putReview(parsed.store, "developerTools/b.bml", entry({ reviewedAt: "2026-12-20T00:00:00.000Z" })), "developerTools/c.bml", entry({ reviewedAt: "2026-12-21T00:00:00.000Z" }), 1);
  assert.deepEqual(Object.keys(full.reviews), ["developerTools/c.bml"]);
  assert.deepEqual(JSON.parse(serializeReviewStore(full)).reviews["developerTools/old.bml"], UNREADABLE);
});

test("clearing removes unreadable entries too, because the user confirmed deleting everything", () => {
  const parsed = parseReviewStore(withUnreadable());
  assert.deepEqual(JSON.parse(serializeReviewStore(clearReviews(parsed.store))).reviews, {});
});

test("a findings-only entry (negatives present, rewrite null) round-trips cleanly through the store", () => {
  const findingsOnly = entry({
    review: { ...entry().review, rewrite: null },
    size: null,
    rewriteHash: null,
    checks: null,
    compile: null,
  });
  const text = serializeReviewStore(putReview(emptyStore(), "developerTools/part1.bml", findingsOnly));
  const parsed = parseReviewStore(text);
  assert.equal(parsed.problem, null);
  assert.deepEqual(parsed.skipped, []);
  assert.equal(parsed.store.reviews["developerTools/part1.bml"].review.negatives.length, 1);
  assert.equal(parsed.store.reviews["developerTools/part1.bml"].review.rewrite, null);
});
