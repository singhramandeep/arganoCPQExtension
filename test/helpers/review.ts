// A saved review for tests of the review panel and its text. Made-up names only.

import { sizeMetrics } from "../../src/shared/script-review.ts";
import { hashText } from "../../src/shared/script-review-store.ts";
import type { StoredReview } from "../../src/shared/script-review-store.ts";

export const REVIEWED_CODE = "x = 0;\nif (a > 1) {\n  x = 1;\n}\nreturn x;\n";
export const REWRITE_CODE = "return a > 1;\n";

export function storedReview(over: Partial<StoredReview> = {}): StoredReview {
  return {
    reviewedAt: "2026-12-19T06:31:00.000Z",
    model: { name: "Test Model", vendor: "test" },
    codeHash: hashText(REVIEWED_CODE),
    review: {
      summary: "Readable overall, one real risk.",
      positives: ["Uses clear names."],
      negatives: [
        { title: "Variable <set> in a branch", severity: "high", category: "risk", impact: "Fails for some quotes.", line: 3, fix: "Initialise above the if." },
        { title: "Low item", severity: "low", category: "unnecessary-code", impact: "An extra line.", line: 1, fix: "Drop it." },
      ],
      rewrite: { code: REWRITE_CODE, why: ["Initialised above the if."], readability: ["One statement per line."] },
    },
    size: sizeMetrics(REVIEWED_CODE, REWRITE_CODE),
    rewriteHash: hashText(REWRITE_CODE),
    checks: { errors: [], warnings: [] },
    compile: { status: "passed", environment: "Acme / DEV", errors: [] },
    appliedAt: null,
    ...over,
  };
}

export function cleanReview(): StoredReview {
  return storedReview({
    review: { summary: "Clean.", positives: ["Well structured."], negatives: [], rewrite: null },
    size: null,
    rewriteHash: null,
    checks: null,
    compile: null,
  });
}
