// The skipped checks page: the Ignored warnings and Unverified variables of one environment, and what its rules files turn off.

import { scriptDisplayLabel } from "../../shared/data-table-usage.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import type { IgnoredWarning, SkippedChecks, TurnedOff, UnverifiedVariable } from "../../shared/skipped-checks.ts";
import { HELP } from "../../shared/guides.ts";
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
    const { path, line, text, rule } = row.dataset;
    const button = e.target.closest('button');
    if (button) {
      for (const other of document.querySelectorAll('button')) other.disabled = true;
      return vscode.postMessage({ type: button.dataset.action, path, line: Number(line), text, rule });
    }
    // The end of selecting text to copy is also a click.
    if (String(getSelection()) !== '') return;
    vscode.postMessage(line ? { type: 'openScript', path, line: Number(line) } : { type: 'openRulesFile', path });
  });
}
`;

const MARK_WORDS: Readonly<Record<NonNullable<IgnoredWarning["mark"]>, string>> = { "not-needed": "No longer needed", "unknown-rule": "Unknown rule" };
const LEFT_OUT = "Left out of the checks";

const code = (text: string): string => `<code>${escapeHtml(text)}</code>`;

/** The button of a row, with a name that says which row it belongs to. */
const action = (type: "removeIgnore" | "verify", label: string, about: string): string =>
  `<button type="button" data-action="${type}" aria-label="${escapeHtml(`${label}: ${about}`)}">${label}</button>`;

/** The link is there for the keyboard; a click anywhere on the row does the same. `what`, `remark` and `button` are HTML. */
function row(at: IgnoredWarning | UnverifiedVariable, what: string, remark: string, button: string): string {
  const cells = [`<a href="#">${escapeHtml(scriptDisplayLabel(at.path))}</a>`, String(at.line), what, code(at.text), remark, button];
  const rule = "rule" in at ? ` data-rule="${escapeHtml(at.rule)}"` : "";
  return `<tr data-path="${escapeHtml(at.path)}" data-line="${at.line}" data-text="${escapeHtml(at.text)}"${rule}>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
}

function ignoredRow(w: IgnoredWarning): string {
  const mark = w.mark === null ? "" : `<strong class="warning">${MARK_WORDS[w.mark]}</strong>`;
  const leftOut = !w.isLeftOut ? "" : mark === "" ? LEFT_OUT : `, ${LEFT_OUT.toLowerCase()}`;
  return row(w, code(w.rule), `${mark}${leftOut}`, action("removeIgnore", "Remove from comment", `${w.rule}, line ${w.line}`));
}

function unverifiedRow(v: UnverifiedVariable): string {
  const names = v.names.length === 0 ? "No unknown name" : v.names.map(code).join(", ");
  return row(v, names, v.isLeftOut ? LEFT_OUT : "", action("verify", "Mark as verified", `line ${v.line}`));
}

function turnedOffRow({ path, kind, what }: TurnedOff): string {
  const cells = [`<a href="#">${escapeHtml(path)}</a>`, kind === "rule" ? "Rule" : what.endsWith("/") ? "Folder" : "Script", code(what)];
  return `<tr data-path="${escapeHtml(path)}">${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
}

function turnedOffSection(rows: readonly TurnedOff[]): string {
  const body = rows.length === 0
    ? `<p class="soft">No rules file turns off a rule or leaves out a script in this environment.</p>`
    : `<p>A rule in this list reports nothing in the folder of its file, unless a file in a folder below turns it on again. A script or folder in it shows only syntax errors.</p>${table(["Rules file", "Kind", "Turned off"], rows.map(turnedOffRow))}`;
  return part(`Turned off by rules files (${rows.length.toLocaleString("en-US")})`, body);
}

function section(title: string, what: string, rows: readonly string[], hint = ""): string {
  const body = rows.length === 0 ? `<p class="soft">No ${title.toLowerCase()} were found in this environment.</p>` : `${hint}${table(["Script", "Line", what, "Text of the line", "Note", "Action"], rows)}`;
  return part(`${title} (${rows.length.toLocaleString("en-US")})`, body);
}

export function skippedChecksHtml({ checks, place, nonce, cspSource }: SkippedChecksHtmlInput): string {
  const { ignoredWarnings, unverifiedVariables, turnedOff } = checks;
  const removable = ignoredWarnings.some((w) => w.mark === "not-needed")
    ? `<p>${MARK_WORDS["not-needed"]}: the rule reports nothing on that line, so you can remove its name from the comment.</p>`
    : "";
  const body = `${lead("<p>What comments and rules files hide from the checks. Select a row to open the file. The buttons remove one comment in the editor and do not save the script, so you can undo it there.</p>", `<button type="button" class="primary" id="refresh">Refresh</button>`)}
${section("Ignored warnings", "Rule", ignoredWarnings.map(ignoredRow), removable)}
${section("Unverified variables", "Names", unverifiedVariables.map(unverifiedRow))}
${turnedOffSection(turnedOff)}`;
  return page({ help: HELP.skippedChecks, band: { title: "Skipped checks", place }, body, script: SCRIPT, nonce, cspSource });
}
