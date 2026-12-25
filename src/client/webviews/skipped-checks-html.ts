// The skipped checks page: the Ignored warnings and Unverified variables of one environment. It only opens lines and refreshes.

import { scriptDisplayLabel } from "../../shared/data-table-usage.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import type { IgnoredWarning, SkippedChecks, UnverifiedVariable } from "../../shared/skipped-checks.ts";
import { escapeHtml, lead, page, part, table } from "./html.ts";

export interface SkippedChecksHtmlInput {
  checks: SkippedChecks;
  place: EnvironmentPlace;
  nonce: string;
  cspSource: string;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const refresh = document.getElementById('refresh');
refresh.addEventListener('click', () => {
  refresh.disabled = true;
  refresh.textContent = 'Refreshing…';
  vscode.postMessage({ type: 'refresh' });
});
for (const row of document.querySelectorAll('tr[data-path]')) {
  row.addEventListener('click', (e) => {
    e.preventDefault();
    // The end of selecting text to copy is also a click.
    if (String(getSelection()) !== '') return;
    vscode.postMessage({ type: 'openScript', path: row.dataset.path, line: Number(row.dataset.line) });
  });
}
`;

const MARK_WORDS: Readonly<Record<NonNullable<IgnoredWarning["mark"]>, string>> = { "not-needed": "No longer needed", "unknown-rule": "Unknown rule" };
const LEFT_OUT = "Left out of the checks";

const code = (text: string): string => `<code>${escapeHtml(text)}</code>`;

/** The link is there for the keyboard; a click anywhere on the row does the same. `what` and `remark` are HTML. */
function row(at: IgnoredWarning | UnverifiedVariable, what: string, remark: string): string {
  const cells = [`<a href="#">${escapeHtml(scriptDisplayLabel(at.path))}</a>`, String(at.line), what, code(at.text), remark];
  return `<tr data-path="${escapeHtml(at.path)}" data-line="${at.line}">${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
}

function ignoredRow(w: IgnoredWarning): string {
  const mark = w.mark === null ? "" : `<strong class="warning">${MARK_WORDS[w.mark]}</strong>`;
  const leftOut = !w.isLeftOut ? "" : mark === "" ? LEFT_OUT : `, ${LEFT_OUT.toLowerCase()}`;
  return row(w, code(w.rule), `${mark}${leftOut}`);
}

function unverifiedRow(v: UnverifiedVariable): string {
  const names = v.names.length === 0 ? "No unknown name" : v.names.map(code).join(", ");
  return row(v, names, v.isLeftOut ? LEFT_OUT : "");
}

function section(title: string, what: string, rows: readonly string[], hint = ""): string {
  const body = rows.length === 0 ? `<p class="soft">No ${title.toLowerCase()} were found in this environment.</p>` : `${hint}${table(["Script", "Line", what, "Text of the line", "Note"], rows)}`;
  return part(`${title} (${rows.length.toLocaleString("en-US")})`, body);
}

export function skippedChecksHtml({ checks, place, nonce, cspSource }: SkippedChecksHtmlInput): string {
  const { ignoredWarnings, unverifiedVariables } = checks;
  const removable = ignoredWarnings.some((w) => w.mark === "not-needed")
    ? `<p>${MARK_WORDS["not-needed"]}: the rule reports nothing on that line, so you can remove its name from the comment.</p>`
    : "";
  const body = `${lead("<p>What comments hide from the checks. Select a row to open the script at that line.</p>", `<button type="button" class="primary" id="refresh">Refresh</button>`)}
${section("Ignored warnings", "Rule", ignoredWarnings.map(ignoredRow), removable)}
${section("Unverified variables", "Names", unverifiedVariables.map(unverifiedRow))}`;
  return page({ band: { title: "Skipped checks", place }, body, script: SCRIPT, nonce, cspSource });
}
