// The Review tab of the Script panel. Pure HTML from a review; script-review-tab.ts handles the buttons.

import { formatReviewTime, issueCountText } from "../../shared/script-review-store.ts";
import type { CompileOutcome, ReviewState, StoredReview } from "../../shared/script-review-store.ts";
import { CATEGORY_LABEL, SEVERITY_LABEL, applyDecision, describeSaving } from "../../shared/script-review-view.ts";
import type { ReviewFinding, SizeMetrics } from "../../shared/script-review.ts";
import { bullets, escapeHtml, facts, lead, note, part } from "./html.ts";

export type RewriteStatus =
  | { state: "idle" }
  | { state: "generating"; message: string }
  | { state: "failed"; error: string }
  | { state: "cancelled" };

export interface ReviewInput {
  entry: StoredReview;
  state: ReviewState;
  /** The script cannot be changed, so a rewrite cannot be applied. */
  isReadOnly?: boolean;
  /** Why the review was not saved, or null when it was. */
  saveNote: string | null;
  rewriteStatus?: RewriteStatus;
  timeZone?: string;
}

const STATE_LABEL: Record<ReviewState, string> = { current: "Current", changed: "Script changed since", applied: "Rewrite applied" };

function finding(f: ReviewFinding): string {
  const line = f.line === null ? "" : `<a href="#" data-line="${f.line}">Line ${f.line}</a>`;
  return (
    `<li><span class="severity ${f.severity}">${SEVERITY_LABEL[f.severity]}</span><div><strong>${escapeHtml(f.title)}</strong> <span class="tag">${CATEGORY_LABEL[f.category]}</span>` +
    `<p class="soft">${escapeHtml(f.impact)}</p><p><strong>Fix:</strong> ${escapeHtml(f.fix)}</p></div>${line}</li>`
  );
}

function findings(entry: StoredReview): string {
  const list = entry.review.negatives;
  return part("Issues", list.length === 0 ? "<p>None.</p>" : `<ul class="finds">${list.map(finding).join("")}</ul>`);
}

function sizeText(size: SizeMetrics): string {
  const change = (before: number, after: number, percent: number): string => `${before} → ${after} (${describeSaving(percent)})`;
  return facts([["Lines", change(size.linesBefore, size.linesAfter, size.linesSavedPercent)], ["Characters", change(size.charsBefore, size.charsAfter, size.charsSavedPercent)]]);
}

function compileTitle(compile: CompileOutcome): string {
  if (compile.status === "passed") return `Passed on ${compile.environment ?? "the CPQ server"}.`;
  if (compile.status === "not-checked") return `Not checked on the CPQ server: ${(compile.reason ?? "no reason recorded").replace(/\.$/, "")}.`;
  return `Failed on ${compile.environment ?? "the CPQ server"}.`;
}

/** What is known about the rewrite, next to the button that applies it. */
function compileNote({ compile, checks }: StoredReview): string {
  const details = [...(compile?.status === "failed" ? compile.errors : []), ...(checks?.errors ?? []), ...(checks?.warnings ?? [])];
  const failed = compile?.status === "failed" || (checks?.errors.length ?? 0) > 0;
  const title = compile === null ? "The rewrite was not compiled." : compileTitle(compile);
  const kind = failed ? "error" : compile?.status === "passed" ? "ok" : "warning";
  return note(`<p><strong>Compile check: ${escapeHtml(title)}</strong> Same behaviour is not proven; run Validate and your tests.</p>${details.length === 0 ? "" : bullets(details)}`, kind);
}

function pendingRewrite(status: RewriteStatus): string {
  const text = (message: string): string => `<strong>${escapeHtml(message)}</strong>`;
  if (status.state === "generating") return part("Rewritten script", note(text(status.message)), `<button type="button" data-action="cancel-rewrite">Cancel rewrite</button>`);
  const retry = (label: string): string => `<button type="button" class="primary" data-action="retry-rewrite">${label}</button>`;
  if (status.state === "failed") return part("Rewritten script", note(text(`Rewrite failed: ${status.error}`), "error"), retry("Retry rewrite"));
  return part("Rewritten script", note(text(status.state === "cancelled" ? "Rewrite cancelled." : "Rewrite has not been generated yet.")), retry("Generate rewrite"));
}

function rewriteParts(entry: StoredReview, status: RewriteStatus): string {
  const rewrite = entry.review.rewrite;
  if (rewrite === null) return entry.review.negatives.length === 0 ? "<p>No changes recommended.</p>" : pendingRewrite(status);
  return [
    part("Rewritten script", `<pre><code>${escapeHtml(rewrite.code)}</code></pre>${entry.size === null ? "" : sizeText(entry.size)}`),
    part("Why it is better", bullets(rewrite.why)),
    rewrite.readability.length > 0 ? part("Readability improvements", bullets(rewrite.readability)) : "",
  ].join("");
}

function banners(state: ReviewState, saveNote: string | null): string {
  return [
    state === "changed" ? note("<strong>Script changed since this review.</strong> The findings may no longer match, and Apply is off. Review again to refresh.", "warning") : "",
    state === "applied" ? note("<strong>The rewrite from this review is already in the script.</strong>", "ok") : "",
    saveNote === null ? "" : note(escapeHtml(saveNote), "warning"),
  ].join("");
}

function topBar({ entry, state, timeZone, isReadOnly = false }: ReviewInput): string {
  const { rewrite, negatives } = entry.review;
  // On a changed script Apply is off, so reviewing again is the way on.
  const again = `<button type="button"${state === "changed" ? ' class="primary"' : ""} data-action="again">Review again</button>`;
  const decision = applyDecision(entry, state);
  const reason = isReadOnly ? "This script is read-only. Review a copy in the Open Workspace to apply a rewrite." : decision.allowed ? null : (decision.reason ?? "");
  const off = reason === null ? "" : ` disabled title="${escapeHtml(reason)}"`;
  const why = isReadOnly && rewrite !== null && reason !== null ? `<p class="soft">${escapeHtml(reason)}</p>` : "";
  const apply =
    rewrite === null
      ? ""
      : `<button type="button"${state === "changed" ? "" : ' class="primary"'} data-action="apply"${off}>Apply rewrite</button><button type="button" data-action="diff">Show diff</button>`;
  const when = `Reviewed ${formatReviewTime(entry.reviewedAt, timeZone)} with ${entry.model.name} (${entry.model.vendor}).`;
  return lead(
    `<p><strong>${issueCountText(negatives.length)}</strong> <span class="tag">${STATE_LABEL[state]}</span></p><p class="soft">${escapeHtml(when)}</p>${why}`,
    `${apply}${again}<button type="button" data-action="copy">Copy as Markdown</button>`,
  );
}

export function reviewHtml(input: ReviewInput): string {
  const { entry, state } = input;
  const { rewrite, positives, summary } = entry.review;
  return [
    topBar(input),
    banners(state, input.saveNote),
    rewrite === null ? "" : compileNote(entry),
    `<p>${escapeHtml(summary)}</p>`,
    findings(entry),
    rewriteParts(entry, input.rewriteStatus ?? { state: "idle" }),
    positives.length > 0 ? part("What is good", bullets(positives)) : "",
  ].join("");
}
