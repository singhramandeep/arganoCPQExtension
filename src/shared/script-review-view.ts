// What the review panel decides and says about a saved review: whether the rewrite may be applied, and the Markdown copy. Pure.

import type { ReviewCategory, ReviewSeverity, SizeMetrics } from "./script-review.ts";
import { formatReviewTime } from "./script-review-store.ts";
import type { CompileOutcome, ReviewState, StoredReview } from "./script-review-store.ts";

export const SEVERITY_LABEL: Record<ReviewSeverity, string> = { high: "High", medium: "Medium", low: "Low" };

export const CATEGORY_LABEL: Record<ReviewCategory, string> = {
  readability: "Readability",
  maintainability: "Maintainability",
  ambiguity: "Ambiguity",
  "unnecessary-code": "Unnecessary code",
  performance: "Performance",
  risk: "Risk",
};

export interface ApplyDecision {
  allowed: boolean;
  /** Why Apply is off, or null when it is allowed or there is no rewrite to apply. */
  reason: string | null;
  /** True when the CPQ server could not check the rewrite, so the user must confirm first. */
  needsConfirm: boolean;
}

/** Whether the rewrite may replace the script. Never allowed on a script that moved on since the review. */
export function applyDecision(entry: StoredReview, state: ReviewState): ApplyDecision {
  const no = (reason: string | null): ApplyDecision => ({ allowed: false, reason, needsConfirm: false });
  if (entry.review.rewrite === null) return no(null);
  if (state === "changed") return no("The script changed since this review, so the rewrite could overwrite newer edits. Review again.");
  if (state === "applied") return no("The rewrite is already applied.");
  if ((entry.checks?.errors.length ?? 0) > 0) return no("The rewrite has syntax errors.");
  if (entry.compile?.status === "failed") return no("The CPQ server rejected the rewrite.");
  return { allowed: true, reason: null, needsConfirm: entry.compile?.status === "not-checked" };
}

/** The question at the top of the model picker: what goes to the model, and how much. */
export function reviewConsentText(scriptName: string, lines: number, chars: number, tokens: number): string {
  const size = `${lines} ${lines === 1 ? "line" : "lines"}, ${chars.toLocaleString("en-US")} characters, about ${tokens.toLocaleString("en-US")} tokens`;
  return `Send ${scriptName} (${size}), its -meta.json and bundled BML guidance to an AI model for a Script review (findings first, then rewrite)?`;
}

/** `80% smaller`, `50% larger` or `no change`. */
export function describeSaving(percent: number): string {
  if (percent === 0) return "no change";
  return percent > 0 ? `${percent}% smaller` : `${Math.abs(percent)}% larger`;
}

function sizeLines(size: SizeMetrics): string[] {
  return [`- Lines: ${size.linesBefore} → ${size.linesAfter} (${describeSaving(size.linesSavedPercent)})`, `- Characters: ${size.charsBefore} → ${size.charsAfter} (${describeSaving(size.charsSavedPercent)})`];
}

function compileLines(compile: CompileOutcome): string[] {
  if (compile.status === "passed") return [`- Passed on ${compile.environment ?? "the CPQ server"}`];
  if (compile.status === "not-checked") return [`- Not checked on the CPQ server: ${compile.reason ?? "no reason recorded"}`];
  return [`- Failed on ${compile.environment ?? "the CPQ server"}`, ...compile.errors.map((e) => `  - ${e}`)];
}

function negativeLines(entry: StoredReview): string[] {
  if (entry.review.negatives.length === 0) return ["- None"];
  return entry.review.negatives.flatMap((n) => {
    const where = n.line === null ? "" : `, line ${n.line}`;
    return [`- **${SEVERITY_LABEL[n.severity]} - ${n.title}** (${CATEGORY_LABEL[n.category]}${where})`, `  - Impact: ${n.impact}`, `  - Fix: ${n.fix}`];
  });
}

function rewriteSections(entry: StoredReview): string[] {
  const rewrite = entry.review.rewrite;
  if (rewrite === null) return ["", entry.review.negatives.length === 0 ? "No changes recommended." : "Rewrite not generated yet."];
  const checks = entry.checks;
  const local = checks === null ? [] : [...checks.errors.map((e) => `- Local syntax error: ${e}`), ...checks.warnings.map((w) => `- Local warning: ${w}`)];
  return [
    "",
    "## Rewritten script",
    "```bml",
    rewrite.code.replace(/\n$/, ""),
    "```",
    "",
    "## Why it is better",
    ...rewrite.why.map((w) => `- ${w}`),
    "",
    "## Readability improvements",
    ...(rewrite.readability.length > 0 ? rewrite.readability.map((r) => `- ${r}`) : ["- None listed"]),
    ...(entry.size === null ? [] : ["", "## Code size", ...sizeLines(entry.size)]),
    ...(entry.compile === null && local.length === 0 ? [] : ["", "## Compile check", ...(entry.compile === null ? [] : compileLines(entry.compile)), ...local]),
  ];
}

/** The review as Markdown for **Copy as Markdown**: fixed sections, everything as bullets. */
export function reviewToMarkdown(scriptName: string, entry: StoredReview, timeZone?: string): string {
  const { review, model } = entry;
  return [
    `# Script review: ${scriptName}`,
    `_Reviewed ${formatReviewTime(entry.reviewedAt, timeZone)} with ${model.name} (${model.vendor})_`,
    "",
    "## Summary",
    `- ${review.summary}`,
    "",
    "## Positives",
    ...(review.positives.length > 0 ? review.positives.map((p) => `- ${p}`) : ["- None listed"]),
    "",
    "## Negatives",
    ...negativeLines(entry),
    ...rewriteSections(entry),
    "",
  ].join("\n");
}
