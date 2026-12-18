// Data table detail panel: schema stats, script usage with hover SQL popovers, missing indexes, and column grid.

import type { DataTableDetailViewModel } from "../../shared/data-tables-explorer.ts";
import { escapeHtml, page } from "./html.ts";

export interface DataTableHtmlInput {
  model: DataTableDetailViewModel;
  nonce: string;
  cspSource: string;
}

function yesNo(value: boolean): string {
  return value ? "Yes" : "No";
}

function metaRow(label: string, value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  return `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`;
}

function renderUsagePanel(model: DataTableDetailViewModel): string {
  const header = `<div class="usage-header">
<h2>Used in scripts${model.usageStatus === "ok" ? ` (${model.usedInScripts.length})` : ""}</h2>
<button type="button" class="secondary" id="refresh-usage">Refresh</button>
</div>`;

  if (model.usageStatus === "not-analyzed") {
    return `${header}<p class="hint">Not analyzed yet — run <strong>BML: Analyze Code</strong> or click <strong>Refresh</strong>.</p>`;
  }

  const listHtml = model.usedInScripts.length === 0
    ? `<p class="hint">No BML scripts in this environment query this table.</p>`
    : `<ul class="script-list">${model.usedInScripts
        .map((s, idx) => {
          const firstLine = s.queries[0]?.line ?? 1;
          const badge = s.queries.length > 1 ? ` <span class="count-badge">×${s.queries.length}</span>` : "";
          const popoverItems = s.queries
            .map((q) => {
              const tag = q.dynamic ? " (dynamic)" : "";
              return `<div class="pop-item"><div class="pop-line">Line ${q.line}${tag}:</div><pre class="pop-sql">${escapeHtml(q.sql)}</pre></div>`;
            })
            .join("");
          return `<li><a href="#" class="script-link" data-idx="${idx}" data-path="${escapeHtml(s.relativePath)}" data-line="${firstLine}">${escapeHtml(s.label)}</a>${badge}<template id="pop-${idx}">${popoverItems}</template></li>`;
        })
        .join("")}</ul>`;

  const missingHtml = model.missingIndexes.length === 0
    ? ""
    : `<div class="missing-callout">
<div class="missing-title">Missing indexes (${model.missingIndexes.length})</div>
<ul>${model.missingIndexes
        .map((m) => `<li><code>${escapeHtml(m.column)}</code> — filtered in WHERE by ${m.scripts.length} script${m.scripts.length === 1 ? "" : "s"} (${escapeHtml(m.scripts.join(", "))})</li>`)
        .join("")}</ul>
</div>`;

  return `${header}${listHtml}${missingHtml}`;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const countEl = document.getElementById('row-count');
const errEl = document.getElementById('row-count-error');
const btn = document.getElementById('refresh-rows');
const exportCsvBtn = document.getElementById('export-csv');
const exportXlsxBtn = document.getElementById('export-xlsx');
const refreshUsageBtn = document.getElementById('refresh-usage');
const popover = document.getElementById('sql-popover');

function setBusy(busy) {
  btn.disabled = busy;
  btn.textContent = busy ? 'Loading…' : 'Refresh row count';
}
btn.addEventListener('click', () => {
  errEl.textContent = '';
  setBusy(true);
  vscode.postMessage({ type: 'refreshRowCount' });
});
if (exportCsvBtn) {
  exportCsvBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'exportCsv' });
  });
}
if (exportXlsxBtn) {
  exportXlsxBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'exportXlsx' });
  });
}
if (refreshUsageBtn) {
  refreshUsageBtn.addEventListener('click', () => {
    refreshUsageBtn.disabled = true;
    refreshUsageBtn.textContent = 'Scanning…';
    vscode.postMessage({ type: 'refreshUsage' });
  });
}
for (const link of document.querySelectorAll('.script-link')) {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    vscode.postMessage({
      type: 'openScript',
      relativePath: link.dataset.path,
      line: Number(link.dataset.line) || 1,
    });
  });
  link.addEventListener('mouseenter', () => {
    const tpl = document.getElementById('pop-' + link.dataset.idx);
    if (!tpl || !popover) return;
    popover.innerHTML = tpl.innerHTML;
    popover.style.display = 'block';
    const rect = link.getBoundingClientRect();
    const top = Math.min(rect.bottom + 6, window.innerHeight - popover.offsetHeight - 12);
    const left = Math.min(rect.left, window.innerWidth - popover.offsetWidth - 12);
    popover.style.top = Math.max(8, top) + 'px';
    popover.style.left = Math.max(8, left) + 'px';
  });
  link.addEventListener('mouseleave', () => {
    if (popover) popover.style.display = 'none';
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

const STYLE_EXTRA = `
.header-grid { display: grid; grid-template-columns: minmax(260px, 1fr) minmax(300px, 1.3fr); gap: 24px; align-items: start; margin: 12px 0 20px; }
@media (max-width: 720px) { .header-grid { grid-template-columns: 1fr; } }
.meta { border-collapse: collapse; }
.meta th { text-align: left; padding: 4px 16px 4px 0; opacity: 0.8; font-weight: 600; vertical-align: top; white-space: nowrap; }
.meta td { padding: 4px 0; }
.usage-panel { border: 1px solid var(--vscode-panel-border); border-radius: 4px; padding: 10px 14px; }
.usage-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.usage-header h2 { margin: 0; font-size: 1.05em; }
.script-list { list-style: none; margin: 0; padding: 0; max-height: 200px; overflow-y: auto; }
.script-list li { padding: 3px 0; }
.script-link { color: var(--vscode-textLink-foreground); text-decoration: none; }
.script-link:hover { text-decoration: underline; }
.count-badge { font-size: 0.85em; opacity: 0.8; margin-left: 4px; }
.missing-callout { margin-top: 10px; padding: 8px 10px; border-left: 3px solid var(--vscode-editorWarning-foreground); background: var(--vscode-inputValidation-warningBackground); }
.missing-title { font-weight: 600; margin-bottom: 4px; }
.missing-callout ul { margin: 0; padding-left: 18px; }
.missing-callout li { margin: 2px 0; font-size: 0.92em; }
.missing-badge { display: inline-block; margin-left: 6px; padding: 1px 6px; font-size: 0.8em; font-weight: 600; border-radius: 3px; color: var(--vscode-editorWarning-foreground); border: 1px solid var(--vscode-editorWarning-foreground); }
.undeployed-badge { display: inline-block; margin-left: 6px; padding: 1px 6px; font-size: 0.85em; font-weight: 600; border-radius: 3px; color: var(--vscode-errorForeground); border: 1px solid var(--vscode-errorForeground); }
.export-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.grid { border-collapse: collapse; width: 100%; }
.grid th, .grid td { border: 1px solid var(--vscode-panel-border); padding: 4px 8px; text-align: left; }
.grid th { background: var(--vscode-editor-inactiveSelectionBackground); }
#row-count-error { margin-left: 8px; }
#refresh-rows { margin-left: 8px; }
#sql-popover { display: none; position: fixed; z-index: 100; max-width: 560px; max-height: 300px; overflow: auto; padding: 8px 10px; border-radius: 4px; border: 1px solid var(--vscode-editorHoverWidget-border); background: var(--vscode-editorHoverWidget-background); color: var(--vscode-editorHoverWidget-foreground); box-shadow: 0 4px 14px rgba(0,0,0,0.25); pointer-events: none; }
.pop-item { margin-bottom: 6px; }
.pop-item:last-child { margin-bottom: 0; }
.pop-line { font-size: 0.85em; font-weight: 600; opacity: 0.85; margin-bottom: 2px; }
.pop-sql { margin: 0; white-space: pre-wrap; word-break: break-word; font-family: var(--vscode-editor-font-family); font-size: 0.88em; }
`;

export function dataTableHtml(input: DataTableHtmlInput): string {
  const { model } = input;
  const stateHtml = model.deployLabel === "Has undeployed changes"
    ? `${escapeHtml(model.state)} <span class="undeployed-badge">Has undeployed changes</span>`
    : escapeHtml(model.deployLabel !== "" ? `${model.state} (${model.deployLabel})` : model.state);
  const columnRows = model.columns
    .map((c) => {
      const idxCell = c.missingIndex
        ? `${yesNo(c.indexed)} <span class="missing-badge">Missing index</span>`
        : yesNo(c.indexed);
      return `<tr>
<td>${escapeHtml(c.name)}</td>
<td>${escapeHtml(c.type !== "" ? c.type : "—")}</td>
<td>${yesNo(c.key)}</td>
<td>${idxCell}</td>
<td>${escapeHtml(c.description)}</td>
</tr>`;
    })
    .join("");

  const body = `<h1>${escapeHtml(model.name)}</h1>
${model.description !== "" ? `<p>${escapeHtml(model.description)}</p>` : ""}
<div class="header-grid">
<table class="meta">
<tr><th>State</th><td>${stateHtml}</td></tr>
${metaRow("Columns", String(model.columnCount))}
${metaRow("Deployed", model.deployedDate)}
${metaRow("Last modified", model.dateModified)}
${metaRow("Created", model.dateCreated)}
${metaRow("Folder", model.folder)}
<tr><th>Row count</th><td><span id="row-count">…</span>
<button type="button" class="secondary" id="refresh-rows">Refresh row count</button>
<span id="row-count-error" class="error"></span></td></tr>
<tr><th>Export</th><td><div class="export-actions">
<button type="button" class="secondary" id="export-csv">Download CSV</button>
<button type="button" class="secondary" id="export-xlsx">Download Excel (.xlsx)</button>
</div></td></tr>
</table>
<div class="usage-panel">${renderUsagePanel(model)}</div>
</div>
<h2>Columns</h2>
<table class="grid">
<thead><tr><th>Name</th><th>Type</th><th>Key</th><th>Indexed</th><th>Description</th></tr></thead>
<tbody>${columnRows || `<tr><td colspan="5" class="hint">No columns</td></tr>`}</tbody>
</table>
<div id="sql-popover"></div>`;

  return page({
    title: `Data table: ${model.name}`,
    body: `<style>${STYLE_EXTRA}</style>${body}`,
    script: SCRIPT,
    nonce: input.nonce,
    cspSource: input.cspSource,
  });
}
