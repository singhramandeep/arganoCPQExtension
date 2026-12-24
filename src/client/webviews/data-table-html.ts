// Data table page: main actions and missing indexes first, then facts, columns and the scripts with their queries.

import type { DataTableDetailViewModel } from "../../shared/data-tables-explorer.ts";
import type { DataTableScriptUsage } from "../../shared/data-table-usage.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { escapeHtml, facts, lead, note, page, part, table } from "./html.ts";

export interface DataTableHtmlInput {
  model: DataTableDetailViewModel;
  /** Null when the environment is not in the settings any more. */
  place: EnvironmentPlace | null;
  nonce: string;
  cspSource: string;
}

function yesNo(value: boolean): string {
  return value ? "Yes" : "No";
}

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/** `2 queries, lines 14 and 31` */
function queryCount(lines: readonly number[]): string {
  const unique = [...new Set(lines)];
  const where = unique.length === 1 ? `line ${unique[0]}` : `lines ${unique.slice(0, -1).join(", ")} and ${unique[unique.length - 1]}`;
  return `${lines.length === 1 ? "1 query" : `${lines.length} queries`}, ${where}`;
}

function scriptItem(s: DataTableScriptUsage): string {
  const link = `<a href="#" class="script-link" data-path="${escapeHtml(s.relativePath)}" data-line="${s.queries[0]?.line ?? 1}">${escapeHtml(s.label)}</a>`;
  if (s.queries.length === 0) return `<li>${link}</li>`;
  const queries = s.queries.map((q) => `<p class="soft">Line ${q.line}${q.dynamic ? " (dynamic)" : ""}</p><pre>${escapeHtml(q.sql)}</pre>`).join("");
  return `<li>${link}<details><summary>${queryCount(s.queries.map((q) => q.line))}</summary>${queries}</details></li>`;
}

function usagePart(model: DataTableDetailViewModel): string {
  const analyzed = model.usageStatus === "ok";
  let body = `<ul class="rows">${model.usedInScripts.map(scriptItem).join("")}</ul>`;
  if (!analyzed) body = `<p class="soft">Not analyzed yet. Select <strong>Scan scripts</strong>, or run <strong>BML: Analyze Code</strong>.</p>`;
  else if (model.usedInScripts.length === 0) body = `<p class="soft">No BML scripts in this environment query this table.</p>`;
  return part(analyzed ? `Used in ${count(model.usedInScripts.length, "script")}` : "Used in scripts", body, `<button type="button" id="refresh-usage">Scan scripts</button>`);
}

function missingIndexNote(model: DataTableDetailViewModel): string {
  if (model.missingIndexes.length === 0) return "";
  const items = model.missingIndexes.map((m) => `<li><code>${escapeHtml(m.column)}</code>: ${count(m.scripts.length, "script")} (${escapeHtml(m.scripts.join(", "))})</li>`);
  return note(`<p><strong>Missing index on ${count(model.missingIndexes.length, "column")}.</strong> These scripts filter on it, so their queries can be slow.</p><ul>${items.join("")}</ul>`, "warning");
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const countEl = document.getElementById('row-count');
const errEl = document.getElementById('row-count-error');
const btn = document.getElementById('refresh-rows');
const exportCsvBtn = document.getElementById('export-csv');
const exportXlsxBtn = document.getElementById('export-xlsx');
const refreshUsageBtn = document.getElementById('refresh-usage');

function setBusy(busy) {
  btn.disabled = busy;
  btn.textContent = busy ? 'Loading…' : 'Refresh row count';
}
btn.addEventListener('click', () => {
  errEl.textContent = '';
  setBusy(true);
  vscode.postMessage({ type: 'refreshRowCount' });
});
exportCsvBtn.addEventListener('click', () => vscode.postMessage({ type: 'exportCsv' }));
exportXlsxBtn.addEventListener('click', () => vscode.postMessage({ type: 'exportXlsx' }));
refreshUsageBtn.addEventListener('click', () => {
  refreshUsageBtn.disabled = true;
  refreshUsageBtn.textContent = 'Scanning…';
  vscode.postMessage({ type: 'refreshUsage' });
});
for (const link of document.querySelectorAll('.script-link')) {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    vscode.postMessage({
      type: 'openScript',
      relativePath: link.dataset.path,
      line: Number(link.dataset.line) || 1,
    });
  });
}
window.addEventListener('message', (event) => {
  const msg = event.data;
  if (msg.type === 'rowCount') {
    setBusy(false);
    countEl.textContent = String(msg.count);
  } else if (msg.type === 'rowCountError') {
    setBusy(false);
    errEl.textContent = msg.message || 'Failed to load row count';
  }
});
vscode.postMessage({ type: 'refreshRowCount' });
`;

function columnRow(c: DataTableDetailViewModel["columns"][number]): string {
  const indexed = c.missingIndex ? '<strong class="warning">Missing</strong>' : yesNo(c.indexed);
  return `<tr><td><code>${escapeHtml(c.name)}</code></td><td>${escapeHtml(c.type)}</td><td>${yesNo(c.key)}</td><td>${indexed}</td><td>${escapeHtml(c.description)}</td></tr>`;
}

export function dataTableHtml(input: DataTableHtmlInput): string {
  const { model } = input;
  const undeployed = model.deployLabel === "Has undeployed changes";
  const deployed = undeployed ? `<strong class="warning">Has undeployed changes</strong>` : escapeHtml(model.deployLabel);
  const text = (value: string | null): string => escapeHtml(value ?? "");
  const body = `${lead(
    `<p>${escapeHtml(model.description !== "" ? model.description : "Data table")}</p>`,
    `<button type="button" id="export-csv">Download CSV</button><button type="button" id="export-xlsx">Download Excel</button><button type="button" id="refresh-rows">Refresh row count</button>`,
  )}
${missingIndexNote(model)}
${facts([
    ["Rows", '<span id="row-count">…</span> <span id="row-count-error" class="error" role="status"></span>'],
    ["State", `${escapeHtml(model.state)}${deployed === "" ? "" : `, ${deployed}`}`],
    ["Deployed", text(model.deployedDate)],
    ["Last modified", text(model.dateModified)],
    ["Created", text(model.dateCreated)],
    ["Folder", text(model.folder)],
  ])}
${part(count(model.columnCount, "column"), table(["Name", "Type", "Key", "Indexed", "Description"], model.columns.map(columnRow)))}
${usagePart(model)}`;
  return page({ title: `Data table: ${model.name}`, band: { title: model.name, place: input.place }, body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource });
}
