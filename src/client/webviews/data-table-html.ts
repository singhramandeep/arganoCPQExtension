// Data table page: main actions and missing indexes first, then facts, columns and the scripts with their queries.

import { counted, queryCount } from "../../shared/counted.ts";
import { analyzedText, recordCountText } from "../../shared/data-tables-explorer.ts";
import type { DataTableDetailViewModel } from "../../shared/data-tables-explorer.ts";
import type { DataTableScriptUsage } from "../../shared/data-table-usage.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { HELP } from "../../shared/guides.ts";
import { bullets, escapeHtml, facts, lead, note, page, part, table } from "./html.ts";

export interface DataTableHtmlInput {
  model: DataTableDetailViewModel;
  /** The parts that the last Reanalyze table could not read again, with the reason. */
  old: readonly string[];
  /** The table is not in the saved data tables any more. */
  isGone?: boolean;
  /** Null when the environment is not in the settings any more. */
  place: EnvironmentPlace | null;
  nonce: string;
  cspSource: string;
}

function yesNo(value: boolean): string {
  return value ? "Yes" : "No";
}

/** `2 queries, lines 14 and 31` */
function queriesAt(lines: readonly number[]): string {
  const unique = [...new Set(lines)];
  const where = unique.length === 1 ? `line ${unique[0]}` : `lines ${unique.slice(0, -1).join(", ")} and ${unique[unique.length - 1]}`;
  return `${queryCount(lines.length)}, ${where}`;
}

function scriptItem(s: DataTableScriptUsage): string {
  const link = `<a href="#" class="script-link" data-path="${escapeHtml(s.relativePath)}" data-line="${s.queries[0]?.line ?? 1}">${escapeHtml(s.label)}</a>`;
  if (s.queries.length === 0) return `<li>${link}</li>`;
  const queries = s.queries.map((q) => `<p class="soft">Line ${q.line}${q.dynamic ? " (dynamic)" : ""}</p><pre>${escapeHtml(q.sql)}</pre>`).join("");
  return `<li>${link}<details><summary>${queriesAt(s.queries.map((q) => q.line))}</summary>${queries}</details></li>`;
}

function usagePart(model: DataTableDetailViewModel): string {
  const analyzed = model.usageStatus === "ok";
  let body = `<ul class="rows">${model.usedInScripts.map(scriptItem).join("")}</ul>`;
  if (!analyzed) body = `<p class="soft">Not analyzed yet. Select <strong>Reanalyze table</strong>.</p>`;
  else if (model.usedInScripts.length === 0) body = `<p class="soft">No BML scripts in this environment query this table.</p>`;
  return part(analyzed ? `Used in ${counted(model.usedInScripts.length, "script")}` : "Used in scripts", body);
}

function missingIndexNote(model: DataTableDetailViewModel): string {
  if (model.missingIndexes.length === 0) return "";
  const items = model.missingIndexes.map((m) => `<li><code>${escapeHtml(m.column)}</code>: ${queryCount(m.queries)} in ${counted(m.scripts.length, "script")} (${escapeHtml(m.scripts.join(", "))})</li>`);
  return note(`<p><strong>Missing index on ${counted(model.missingIndexes.length, "column")}.</strong> These scripts filter on it, so their queries can be slow.</p><ul>${items.join("")}</ul>`, "warning");
}

function oldPartsNote(old: readonly string[]): string {
  if (old.length === 0) return "";
  return note(`<p><strong>These parts are old.</strong> They could not be read from CPQ again. Your scripts were checked.</p>${bullets(old)}`, "warning");
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const reanalyzeBtn = document.getElementById('reanalyze');
const exportCsvBtn = document.getElementById('export-csv');
const exportXlsxBtn = document.getElementById('export-xlsx');
exportCsvBtn.addEventListener('click', () => vscode.postMessage({ type: 'exportCsv' }));
exportXlsxBtn.addEventListener('click', () => vscode.postMessage({ type: 'exportXlsx' }));
reanalyzeBtn.addEventListener('click', () => {
  reanalyzeBtn.disabled = true;
  reanalyzeBtn.textContent = 'Reanalyzing…';
  vscode.postMessage({ type: 'reanalyze' });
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
    `<button type="button" id="export-csv">Download CSV</button><button type="button" id="export-xlsx">Download Excel</button><button type="button" class="primary" id="reanalyze">Reanalyze table</button>`,
  )}
${input.isGone === true ? note("<p><strong>This table is not in the last fetch.</strong> The page shows what was known before.</p>", "warning") : ""}${oldPartsNote(input.old)}
${missingIndexNote(model)}
${facts([
    ["Records", escapeHtml(recordCountText(model))],
    ["Columns and indexes read", model.columnsAt === undefined ? "" : escapeHtml(analyzedText(model.columnsAt))],
    ["Scripts last analyzed", model.analyzedAt === null ? "Never" : escapeHtml(analyzedText(model.analyzedAt))],
    ["State", `${escapeHtml(model.state)}${deployed === "" ? "" : `, ${deployed}`}`],
    ["Deployed", text(model.deployedDate)],
    ["Last modified", text(model.dateModified)],
    ["Created", text(model.dateCreated)],
    ["Folder", text(model.folder)],
  ])}
${part(counted(model.columnCount, "column"), table(["Name", "Type", "Key", "Indexed", "Description"], model.columns.map(columnRow)))}
${usagePart(model)}`;
  return page({ help: HELP.dataTable, title: `Data table: ${model.name}`, band: { title: model.name, place: input.place }, body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource });
}
