// The Script review panel page. Pure HTML from a saved review; the panel code handles the button messages.

import type { EnvironmentPlace } from "../../shared/environments.ts";
import { formatReviewTime, issueCountText } from "../../shared/script-review-store.ts";
import type { CompileOutcome, ReviewState, StoredReview } from "../../shared/script-review-store.ts";
import { CATEGORY_LABEL, SEVERITY_LABEL, applyDecision, describeSaving } from "../../shared/script-review-view.ts";
import type { ReviewFinding, SizeMetrics } from "../../shared/script-review.ts";
import { HELP } from "../../shared/guides.ts";
import { bullets, escapeHtml, facts, lead, note, page, part } from "./html.ts";

export type RewriteStatus =
  | { state: "idle" }
  | { state: "generating"; message: string }
  | { state: "failed"; error: string }
  | { state: "cancelled" };

export interface ReviewPageInput {
  scriptName: string;
  place?: EnvironmentPlace | null;
  entry: StoredReview;
  state: ReviewState;
  /** Why the review was not saved, or null when it was. */
  saveNote: string | null;
  rewriteStatus?: RewriteStatus;
  nonce: string;
  cspSource: string;
  timeZone?: string;
}

const STATE_LABEL: Record<ReviewState, string> = { current: "Current", changed: "Script changed since", applied: "Rewrite applied" };

const SCRIPT = `const vscode = acquireVsCodeApi();
document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action],[data-line]");
  if (!target) return;
  if (target.dataset.line) { event.preventDefault(); vscode.postMessage({ type: "goto", line: Number(target.dataset.line) }); return; }
  if (!target.disabled) vscode.postMessage({ type: target.dataset.action });
});`;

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

function topBar({ entry, state, timeZone }: ReviewPageInput): string {
  const { rewrite, negatives } = entry.review;
  // On a changed script Apply is off, so reviewing again is the way on.
  const again = `<button type="button"${state === "changed" ? ' class="primary"' : ""} data-action="again">Review again</button>`;
  const decision = applyDecision(entry, state);
  const off = decision.allowed ? "" : ` disabled title="${escapeHtml(decision.reason ?? "")}"`;
  const apply =
    rewrite === null
      ? ""
      : `<button type="button"${state === "changed" ? "" : ' class="primary"'} data-action="apply"${off}>Apply rewrite</button><button type="button" data-action="diff">Show diff</button>`;
  const when = `Reviewed ${formatReviewTime(entry.reviewedAt, timeZone)} with ${entry.model.name} (${entry.model.vendor}).`;
  return lead(
    `<p><strong>${issueCountText(negatives.length)}</strong> <span class="tag">${STATE_LABEL[state]}</span></p><p class="soft">${escapeHtml(when)}</p>`,
    `${apply}${again}<button type="button" data-action="copy">Copy as Markdown</button>`,
  );
}

export function renderReviewPage(input: ReviewPageInput): string {
  const { entry, state } = input;
  const { rewrite, positives, summary } = entry.review;
  const body = [
    topBar(input),
    banners(state, input.saveNote),
    rewrite === null ? "" : compileNote(entry),
    `<p>${escapeHtml(summary)}</p>`,
    findings(entry),
    rewriteParts(entry, input.rewriteStatus ?? { state: "idle" }),
    positives.length > 0 ? part("What is good", bullets(positives)) : "",
  ].join("");
  return page({ help: HELP.scriptReview, title: `Script review: ${input.scriptName}`, band: { title: `Review of ${input.scriptName}`, place: input.place }, body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource });
}
