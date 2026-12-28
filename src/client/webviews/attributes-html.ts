// The Attributes panel: one list of commerce attributes at a time. Every change is posted; the extension saves it and sends the moved rows back.

import type { AttributeLevel, AttributeRow } from "../../shared/attribute-notes.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { counted } from "../../shared/counted.ts";
import { setupStepTitle } from "../../shared/environment-setup.ts";
import { HELP } from "../../shared/guides.ts";
import { escapeHtml, lead, note, page, part, table } from "./html.ts";

export const SYSTEM_LIST = "";

export interface AttributeSection {
  level: AttributeLevel;
  rows: readonly AttributeRow[];
  /** False before the first Analyze Code, when nothing is known about use. */
  counted: boolean;
}

export interface AttributesPageInput {
  place: EnvironmentPlace;
  /** The commerce processes; the System list is added. */
  processes: readonly { name: string; title: string }[];
  /** The shown process, or `SYSTEM_LIST`. */
  list: string;
  /** Null when the attributes are not fetched. */
  sections: readonly AttributeSection[] | null;
  /** Comes back with every change, so a late one still reaches the list it was made in. */
  key: string;
  /** The attribute to search for, once for each `id`. */
  find?: { name: string; id: number };
  /** Why the notes cannot be shown. */
  error: string | null;
  canCopy: boolean;
  nonce: string;
  cspSource: string;
}

const TITLES: Readonly<Record<AttributeLevel, string>> = { header: "Header", line: "Line", system: "System" };
const COLUMNS = ["No.", "Variable name", "Label", "Type", "Description", "User Description", "Uses", "Wrong", "Order"];

/** An unused row is hidden until the user asks for it. System attributes are always all shown. */
export function attributeRowsHtml({ level, rows, counted: isCounted }: AttributeSection): string {
  return rows
    .map(({ entry: { attribute }, name, userDescription, cpqText, usedIn, wrong, fixed }, i) => {
      const id = escapeHtml(name);
      const unused = level !== "system" && isCounted && !fixed && usedIn === 0;
      const move = (to: string, label: string, off: boolean): string => `<button type="button" data-move="${to}" aria-label="${label}: ${id}"${off ? " disabled" : ""}>${label}</button>`;
      return `<tr data-name="${id}"${unused ? " data-unused" : ""}><td>${i + 1}</td><td><code>${id}</code></td><td>${escapeHtml(attribute.label)}</td><td>${escapeHtml(attribute.type ?? "")}</td><td>${escapeHtml(attribute.description)}</td>
<td><textarea data-describe rows="2" aria-label="User Description of ${id}" placeholder="${escapeHtml(cpqText)}">${escapeHtml(userDescription)}</textarea></td><td>${isCounted ? usedIn : "–"}</td>
<td><label class="choice"><input type="checkbox" data-wrong aria-label="${id} is wrong"${wrong ? " checked" : ""}> WRONG</label></td>
<td><div class="bar">${move("top", "To top", i === 0 && fixed)}${move("up", "Up", i === 0 && fixed)}${move("down", "Down", !fixed)}</div></td></tr>`;
    })
    .join("");
}

function section(input: AttributeSection): string {
  const { level, rows } = input;
  const fixed = rows.filter((r) => r.fixed).length;
  const text = `<p class="soft">${counted(rows.length, "attribute")}, ${fixed} in the fixed group at the top. Down works only in that group, To top and Up on every row but its first. <span data-shown role="status"></span></p>`;
  return `<div data-level="${level}">${part(TITLES[level], `${text}${table(COLUMNS, [attributeRowsHtml(input)])}`)}</div>`;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const el = (id) => document.getElementById(id);
const levelOf = (node) => node.closest('[data-level]').dataset.level;
const nameOf = (node) => node.closest('tr').dataset.name;
const key = document.querySelector('[data-key]')?.dataset.key;
const typing = new Map();
function filter() {
  const words = el('search').value.toLowerCase().split(' ').filter(Boolean);
  const unused = el('unused') ? el('unused').checked : true;
  vscode.setState({ search: el('search').value, unused, found: el('search').dataset.findId });
  for (const block of document.querySelectorAll('[data-level]')) {
    let shown = 0, more = 0;
    for (const row of block.querySelectorAll('tbody tr')) {
      const text = (row.textContent + ' ' + row.querySelector('textarea').value).toLowerCase();
      const found = words.every((word) => text.includes(word));
      const hide = 'unused' in row.dataset && !unused;
      row.hidden = !found || hide;
      if (!row.hidden) shown++;
      else if (found) more++;
    }
    block.querySelector('[data-shown]').textContent = shown + ' shown.' + (more > 0 ? ' ' + more + ' unused not shown.' : '');
  }
}
function save(field) {
  if (!typing.has(field)) return;
  clearTimeout(typing.get(field));
  typing.delete(field);
  vscode.postMessage({ type: 'describe', key, level: levelOf(field), name: nameOf(field), text: field.value });
}
document.addEventListener('input', (e) => {
  if (e.target.id === 'search') return filter();
  if (!('describe' in e.target.dataset)) return;
  clearTimeout(typing.get(e.target));
  typing.set(e.target, setTimeout(() => save(e.target), 600));
});
document.addEventListener('change', (e) => {
  const target = e.target;
  if (target.id === 'list') vscode.postMessage({ type: 'list', list: target.value });
  else if (target.id === 'unused') filter();
  else if ('describe' in target.dataset) save(target);
  else if ('wrong' in target.dataset) vscode.postMessage({ type: 'mark', key, level: levelOf(target), name: nameOf(target), wrong: target.checked });
});
document.addEventListener('click', (e) => {
  const { move, action } = e.target.dataset;
  if (action) vscode.postMessage({ type: action });
  if (!move) return;
  for (const field of [...typing.keys()]) save(field);
  vscode.postMessage({ type: 'move', key, level: levelOf(e.target), name: nameOf(e.target), move });
});
window.addEventListener('message', (e) => {
  for (const field of [...typing.keys()]) save(field);
  if (e.data.type === 'stale') vscode.postMessage({ type: 'refresh' });
  if (e.data.type !== 'rows') return;
  const body = document.querySelector('[data-level="' + e.data.level + '"] tbody');
  body.innerHTML = e.data.html;
  filter();
  const row = [...body.rows].find((r) => r.dataset.name === e.data.name);
  if (!row) return;
  row.scrollIntoView({ block: 'nearest' });
  const button = row.querySelector('[data-move="' + e.data.move + '"]');
  (button.disabled ? row.querySelector('button:enabled') : button)?.focus();
});
if (el('search')) {
  const state = vscode.getState() || {};
  const { findId } = el('search').dataset;
  const find = findId === state.found ? undefined : el('search').dataset.find;
  el('search').value = find || state.search || '';
  // The attribute to find must show, also when no script uses it.
  const isUnused = [...document.querySelectorAll('tr[data-unused]')].some((r) => r.dataset.name === find);
  if (el('unused')) el('unused').checked = isUnused || state.unused === true;
  filter();
}
`;

export function attributesHtml(input: AttributesPageInput): string {
  const { list, sections } = input;
  const option = (value: string, label: string): string => `<option value="${escapeHtml(value)}"${value === list ? " selected" : ""}>${escapeHtml(label)}</option>`;
  const controls = `<select id="list" aria-label="List of attributes">${input.processes.map((p) => option(p.name, p.title)).join("")}${option(SYSTEM_LIST, "System")}</select>`;
  let body: string;
  if (input.error !== null) body = note(`<strong>The notes cannot be shown.</strong> ${escapeHtml(input.error)}`, "error");
  else if (sections === null) {
    const step = setupStepTitle(list === SYSTEM_LIST ? "fetchSystemAttributes" : "fetchAttributes");
    body = `${note(`<strong>These attributes are not fetched yet.</strong> Run ${escapeHtml(step)} in Manage Customer Environments.`, "warning")}<div class="bar"><button type="button" class="primary" data-action="setup">Manage Customer Environments</button></div>`;
  } else {
    const hasUnused = list !== SYSTEM_LIST && sections.every((s) => s.counted);
    const uncounted = sections.some((s) => !s.counted) ? note(`Nothing is known about use yet, so every attribute is shown. Run ${escapeHtml(setupStepTitle("analyzeCode"))} in Manage Customer Environments.`) : "";
    body = `${lead(`<p class="soft">Changes are saved as you make them. A Wrong attribute is no longer offered while you write code or to AI assistants; scripts that use it get a warning.</p>`, input.canCopy ? `<button type="button" data-action="copy">Copy from another environment</button>` : "")}
${uncounted}<div class="fields" data-key="${escapeHtml(input.key)}"><label class="field">Search<input id="search" type="search"${input.find === undefined ? "" : ` data-find="${escapeHtml(input.find.name)}" data-find-id="${input.find.id}"`} placeholder="Name, label or description"></label></div>
${hasUnused ? `<p><label class="choice"><input id="unused" type="checkbox"> Show attributes that no script uses</label></p>` : ""}
${sections.map(section).join("\n")}`;
  }
  return page({ help: HELP.attributes, title: "Attributes", band: { title: "Commerce attributes", place: input.place, controls }, wide: true, body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource });
}
