// The Script review panel page. Pure HTML from a saved review; the panel code handles the button messages.

import { formatReviewTime, issueCountText } from "../../shared/script-review-store.ts";
import type { CompileOutcome, ReviewState, StoredReview } from "../../shared/script-review-store.ts";
import { CATEGORY_LABEL, SEVERITY_LABEL, applyDecision, describeSaving } from "../../shared/script-review-view.ts";
import type { ReviewFinding, SizeMetrics } from "../../shared/script-review.ts";
import { escapeHtml, page } from "./html.ts";

export type RewriteStatus =
  | { state: "idle" }
  | { state: "generating"; message: string }
  | { state: "failed"; error: string }
  | { state: "cancelled" };

export interface ReviewPageInput {
  scriptName: string;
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

const STYLE = `<style>
.sev { font-size: 0.8em; padding: 1px 8px; border-radius: 8px; color: #fff; margin-right: 6px; }
.sev-high { background: var(--vscode-errorForeground); } .sev-medium { background: var(--vscode-editorWarning-foreground, #b08800); } .sev-low { background: var(--vscode-descriptionForeground); }
.banner { border-left: 4px solid var(--vscode-editorWarning-foreground, #b08800); padding: 6px 12px; margin: 10px 0; background: var(--vscode-textBlockQuote-background); }
.banner.bad { border-left-color: var(--vscode-errorForeground); } .banner.good { border-left-color: var(--vscode-charts-green); }
pre { padding: 10px; overflow: auto; background: var(--vscode-textCodeBlock-background); font-family: var(--vscode-editor-font-family); }
button[disabled] { opacity: 0.5; cursor: not-allowed; } li { margin: 4px 0; } ul { padding-left: 20px; }
</style>`;

const SCRIPT = `const vscode = acquireVsCodeApi();
document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action],[data-line]");
  if (!target) return;
  if (target.dataset.line) { event.preventDefault(); vscode.postMessage({ type: "goto", line: Number(target.dataset.line) }); return; }
  if (!target.disabled) vscode.postMessage({ type: target.dataset.action });
});`;

const bullets = (items: readonly string[]): string => `<ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>`;
const section = (title: string, body: string): string => `<h2>${title}</h2>${body}`;
const banner = (text: string, kind = ""): string => `<div class="banner ${kind}">${escapeHtml(text)}</div>`;

function finding(f: ReviewFinding): string {
  const line = f.line === null ? "" : ` <a href="#" data-line="${f.line}">line ${f.line}</a>`;
  return (
    `<li><span class="sev sev-${f.severity}">${SEVERITY_LABEL[f.severity]}</span><strong>${escapeHtml(f.title)}</strong> ` +
    `<span class="hint">(${CATEGORY_LABEL[f.category]})</span>${line}` +
    `<ul><li><strong>Impact:</strong> ${escapeHtml(f.impact)}</li><li><strong>Fix:</strong> ${escapeHtml(f.fix)}</li></ul></li>`
  );
}

function negatives(entry: StoredReview): string {
  const list = entry.review.negatives;
  return section("Negatives", list.length === 0 ? "<ul><li>None</li></ul>" : `<ul>${list.map(finding).join("")}</ul>`);
}

function sizeSection(size: SizeMetrics): string {
  const row = (label: string, before: number, after: number, percent: number): string => `<li><strong>${label}:</strong> ${before} → ${after} (${describeSaving(percent)})</li>`;
  return section("Code size", `<ul>${row("Lines", size.linesBefore, size.linesAfter, size.linesSavedPercent)}${row("Characters", size.charsBefore, size.charsAfter, size.charsSavedPercent)}</ul>`);
}

function compileText(compile: CompileOutcome): string[] {
  if (compile.status === "passed") return [`Passed on ${compile.environment ?? "the CPQ server"}`];
  if (compile.status === "not-checked") return [`Not checked on the CPQ server: ${compile.reason ?? "no reason recorded"}`];
  return [`Failed on ${compile.environment ?? "the CPQ server"}`, ...compile.errors];
}

function compileSection(entry: StoredReview): string {
  const lines = [...(entry.compile === null ? [] : compileText(entry.compile)), ...(entry.checks?.errors ?? []), ...(entry.checks?.warnings ?? [])];
  const kind = entry.compile?.status === "failed" || (entry.checks?.errors.length ?? 0) > 0 ? "bad" : entry.compile?.status === "passed" ? "good" : "";
  return lines.length === 0 ? "" : section("Compile check", `<div class="banner ${kind}">${bullets(lines)}</div>`);
}

function pendingRewriteSection(status: RewriteStatus): string {
  if (status.state === "generating") {
    return section("Rewritten script", `${banner(status.message)}<p><button data-action="cancel-rewrite" class="secondary">Cancel rewrite</button></p>`);
  }
  if (status.state === "failed") {
    return section("Rewritten script", `${banner(`Rewrite failed: ${status.error}`, "bad")}<p><button data-action="retry-rewrite">Retry rewrite</button></p>`);
  }
  const msg = status.state === "cancelled" ? "Rewrite cancelled." : "Rewrite has not been generated yet.";
  return section("Rewritten script", `${banner(msg)}<p><button data-action="retry-rewrite">Generate rewrite</button></p>`);
}

function rewriteSections(entry: StoredReview, state: ReviewState, status: RewriteStatus): string {
  const rewrite = entry.review.rewrite;
  if (rewrite === null) return entry.review.negatives.length === 0 ? `<p>No changes recommended.</p>` : pendingRewriteSection(status);
  const decision = applyDecision(entry, state);
  const apply = `<button data-action="apply"${decision.allowed ? "" : ` disabled title="${escapeHtml(decision.reason ?? "")}"`}>Apply rewrite</button>`;
  return [
    section("Rewritten script", `<p class="hint">Same behaviour is not proven; run Validate and your tests.</p><pre><code>${escapeHtml(rewrite.code)}</code></pre><button data-action="diff" class="secondary">Show diff</button>${apply}`),
    section("Why it is better", bullets(rewrite.why)),
    section("Readability improvements", rewrite.readability.length > 0 ? bullets(rewrite.readability) : "<ul><li>None listed</li></ul>"),
    entry.size === null ? "" : sizeSection(entry.size),
    compileSection(entry),
  ].join("");
}

function banners(state: ReviewState, saveNote: string | null): string {
  return [
    state === "changed" ? banner("Script changed since this review. The findings may no longer match, and Apply is off. Review again to refresh.") : "",
    state === "applied" ? banner("The rewrite from this review is already in the script.", "good") : "",
    saveNote === null ? "" : banner(saveNote),
  ].join("");
}

function header(input: ReviewPageInput): string {
  const { entry, state } = input;
  const when = formatReviewTime(entry.reviewedAt, input.timeZone);
  return (
    `<h1>Script review: ${escapeHtml(input.scriptName)}</h1>` +
    `<p class="hint">Reviewed ${escapeHtml(when)} with ${escapeHtml(entry.model.name)} (${escapeHtml(entry.model.vendor)}) · ${issueCountText(entry.review.negatives.length)} ` +
    `<span class="badge">${STATE_LABEL[state]}</span></p>`
  );
}

export function renderReviewPage(input: ReviewPageInput): string {
  const { entry, state } = input;
  const body = [
    STYLE,
    header(input),
    banners(state, input.saveNote),
    section("Summary", bullets([entry.review.summary])),
    section("Positives", entry.review.positives.length > 0 ? bullets(entry.review.positives) : "<ul><li>None listed</li></ul>"),
    negatives(entry),
    rewriteSections(entry, state, input.rewriteStatus ?? { state: "idle" }),
    `<p><button data-action="copy" class="secondary">Copy as Markdown</button><button data-action="again" class="secondary">Review again</button></p>`,
  ].join("");
  return page({ title: `Script review: ${input.scriptName}`, body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource });
}
