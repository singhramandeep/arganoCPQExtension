// Data table detail panel: schema stats, column grid, on-demand row count.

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

const SCRIPT = `
const vscode = acquireVsCodeApi();
const countEl = document.getElementById('row-count');
const errEl = document.getElementById('row-count-error');
const btn = document.getElementById('refresh-rows');
function setBusy(busy) {
  btn.disabled = busy;
  btn.textContent = busy ? 'Loading…' : 'Refresh row count';
}
btn.addEventListener('click', () => {
  errEl.textContent = '';
  setBusy(true);
  vscode.postMessage({ type: 'refreshRowCount' });
});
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

export function dataTableHtml(input: DataTableHtmlInput): string {
  const { model } = input;
  const stateText = model.deployLabel !== "" ? `${model.state} (${model.deployLabel})` : model.state;
  const columnRows = model.columns
    .map(
      (c) => `<tr>
<td>${escapeHtml(c.name)}</td>
<td>${escapeHtml(c.type !== "" ? c.type : "—")}</td>
<td>${yesNo(c.key)}</td>
<td>${yesNo(c.indexed)}</td>
<td>${escapeHtml(c.description)}</td>
</tr>`,
    )
    .join("");

  const body = `<h1>${escapeHtml(model.name)}</h1>
${model.description !== "" ? `<p>${escapeHtml(model.description)}</p>` : ""}
<table class="meta">
${metaRow("State", stateText)}
${metaRow("Columns", String(model.columnCount))}
${metaRow("Deployed", model.deployedDate)}
${metaRow("Last modified", model.dateModified)}
${metaRow("Created", model.dateCreated)}
${metaRow("Folder", model.folder)}
<tr><th>Row count</th><td><span id="row-count">…</span>
<button type="button" class="secondary" id="refresh-rows">Refresh row count</button>
<span id="row-count-error" class="error"></span></td></tr>
</table>
<h2>Columns</h2>
<table class="grid">
<thead><tr><th>Name</th><th>Type</th><th>Key</th><th>Indexed</th><th>Description</th></tr></thead>
<tbody>${columnRows || `<tr><td colspan="5" class="hint">No columns</td></tr>`}</tbody>
</table>`;

  const styleExtra = `
.meta { border-collapse: collapse; margin: 12px 0 20px; }
.meta th { text-align: left; padding: 4px 16px 4px 0; opacity: 0.8; font-weight: 600; vertical-align: top; white-space: nowrap; }
.meta td { padding: 4px 0; }
.grid { border-collapse: collapse; width: 100%; }
.grid th, .grid td { border: 1px solid var(--vscode-panel-border); padding: 4px 8px; text-align: left; }
.grid th { background: var(--vscode-editor-inactiveSelectionBackground); }
#row-count-error { margin-left: 8px; }
#refresh-rows { margin-left: 8px; }
`;

  // Inject extra styles by appending into the shared page wrapper via body prefix.
  return page({
    title: `Data table: ${model.name}`,
    body: `<style>${styleExtra}</style>${body}`,
    script: SCRIPT,
    nonce: input.nonce,
    cspSource: input.cspSource,
  });
}
