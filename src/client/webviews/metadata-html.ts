// The metadata form (Metadata panel and `-meta.json` editor). Every change posts a message; the extension saves it at once.

import { META_TYPES } from "../../shared/meta.ts";
import type { ScriptMeta } from "../../shared/meta.ts";
import type { EditableList, EditableSection, MetaPanelModel } from "../../shared/meta-panel-model.ts";
import type { ScriptKind } from "../../shared/pathing.ts";
import type { ServerLink } from "../../shared/server-link.ts";
import { escapeHtml, page } from "./html.ts";

export interface MetadataFormInput {
  meta: ScriptMeta;
  kind: ScriptKind;
  model: MetaPanelModel;
  aiSummary?: string | null;
  link: ServerLink | null;
  nonce: string;
  cspSource: string;
}

const SECTION_TITLES: Record<EditableList, string> = {
  mainDocAttributes: "Header attributes",
  subDocAttributes: "Line attributes",
  libraryFunctions: "Libraries",
  systemAttributes: "System attributes",
  attributes: "System attributes",
};

const USED_TITLE = "Used in the code. Remove it from the code first.";

function typeOptions(selected: string): string {
  const types: string[] = META_TYPES.includes(selected as (typeof META_TYPES)[number]) ? [...META_TYPES] : [...META_TYPES, selected];
  return types.map((t) => `<option${t === selected ? " selected" : ""}>${escapeHtml(t)}</option>`).join("");
}

function parameterRow(name: string, type: string): string {
  return `<div class="row param"><input class="p-name" value="${escapeHtml(name)}" placeholder="name"><select class="p-type">${typeOptions(type)}</select><button type="button" class="secondary" data-action="remove-param">Remove</button></div>`;
}

function aiSummaryHtml(aiSummary: string | null | undefined): string {
  if (!aiSummary) return "";
  return `<div class="ai-summary"><p class="hint"><strong>AI Summary</strong> (from <code>library-directory.md</code>): <span id="ai-summary-text">${escapeHtml(aiSummary)}</span> <button type="button" class="secondary" data-action="copy-ai-description">Copy to Description</button></p></div>`;
}

function fieldsHtml(meta: ScriptMeta, aiSummary?: string | null): string {
  return `<div id="fields">
<label for="name">Display name</label><input id="name" value="${escapeHtml(meta.name)}">
<label for="variableName">Variable name</label><input id="variableName" value="${escapeHtml(meta.variableName)}" readonly>
<label for="description">Description</label><textarea id="description">${escapeHtml(meta.description)}</textarea>
${aiSummaryHtml(aiSummary)}
<label for="returnType">Return type</label><select id="returnType">${typeOptions(meta.returnType)}</select>
<h2>Parameters</h2><div id="params">${meta.parameters.map((p) => parameterRow(p.name, p.type)).join("")}</div>
<template id="param-template">${parameterRow("", "String")}</template>
<button type="button" class="secondary" data-action="add-param">Add parameter</button>
</div>`;
}

function entryHtml(list: EditableList, name: string, used: boolean): string {
  const badge = used ? ` <span class="badge">used in code</span>` : "";
  const lock = used ? ` disabled title="${USED_TITLE}"` : "";
  const button = `<button type="button" class="secondary" data-action="remove" data-list="${list}" data-name="${escapeHtml(name)}"${lock}>Remove</button>`;
  return `<li class="row entry"><code>${escapeHtml(name)}</code>${badge}${button}</li>`;
}

function sectionHtml(section: EditableSection): string {
  const { list } = section;
  const entries = section.entries.map((e) => entryHtml(list, e.name, e.used)).join("") || `<li class="hint">none</li>`;
  const options = section.choices.map((c) => `<option value="${escapeHtml(c)}">`).join("");
  const placeholder = list === "libraryFunctions" ? "Search or type util.name" : "Search or type a name";
  return `<h2>${SECTION_TITLES[list]}</h2><ul class="entries">${entries}</ul>
<div class="row"><input id="add-${list}" list="choices-${list}" placeholder="${placeholder}"><button type="button" data-action="add" data-list="${list}">Add</button></div>
<datalist id="choices-${list}">${options}</datalist>`;
}

/** The link to the library's page on the CPQ server, or why there is none. VS Code opens a link in a page in the browser. */
export function serverLinkHtml(link: ServerLink | null): string {
  if (link === null) return "";
  if ("reason" in link) return `<p class="hint">${escapeHtml(link.reason)}</p>`;
  const url = escapeHtml(link.url);
  return `<p><a href="${url}" title="${url}">${escapeHtml(link.label)}</a> <button type="button" class="secondary" data-action="copy-link" data-url="${url}">Copy link</button></p>`;
}

/** For the pages without the form, which has its own handler. */
const COPY_LINK_SCRIPT = `
document.querySelector('[data-action="copy-link"]')?.addEventListener('click', (event) => navigator.clipboard.writeText(event.target.dataset.url));`;

const FETCH_HINT = `<p class="hint">This process has no attributes.json yet, so the Header and Line lists offer nothing. Run <b>Fetch Commerce Attributes</b> from <b>BML: Manage Customer Environments</b>, or type a name.</p>`;

const FETCH_SYSTEM_HINT = `<p class="hint">The system attributes are not fetched yet, so the System list offers nothing. Run <b>Fetch system attributes</b> from <b>BML: Manage Customer Environments</b>, or type a name.</p>`;

/** Everything below the text fields; the page swaps it on an `update` message. */
export function metadataListsHtml(input: { kind: ScriptKind; model: MetaPanelModel }): string {
  const { kind, model } = input;
  return `${kind === "commerce" && !model.attributesKnown ? FETCH_HINT : ""}
${model.systemKnown ? "" : FETCH_SYSTEM_HINT}
${model.sections.map(sectionHtml).join("\n")}`;
}

const UPDATE_SCRIPT = `
let pendingAdd = null;
let shownLink = null;
const editing = (node) => document.hasFocus() && node.contains(document.activeElement);
const ensureOption = (select, value) => { if (![...select.options].some((o) => o.value === value)) select.add(new Option(value)); select.value = value; };
const setValue = (id, value) => { const f = el(id); if (!editing(f) && f.value !== value) f.value = value; };
const namedParams = () => params().map((p) => ({ name: p.name.trim(), type: p.type })).filter((p) => p.name);
const setParams = (params) => {
  if (editing(el('params')) || JSON.stringify(namedParams()) === JSON.stringify(params)) return;
  el('params').replaceChildren();
  for (const p of params) {
    el('params').appendChild(el('param-template').content.cloneNode(true));
    const row = el('params').lastElementChild;
    row.querySelector('.p-name').value = p.name;
    ensureOption(row.querySelector('.p-type'), p.type);
  }
};
const applyUpdate = (data) => {
  const typed = [...document.querySelectorAll('#lists input')].map((i) => [i.id, i.value]);
  el('lists').innerHTML = data.lists;
  if (data.link !== shownLink) { shownLink = data.link; el('server-link').innerHTML = data.link; }
  for (const [id, value] of typed) if (el(id) && id !== 'add-' + pendingAdd) el(id).value = value;
  pendingAdd = null;
  setValue('name', data.fields.name);
  setValue('description', data.fields.description);
  if (!editing(el('returnType'))) ensureOption(el('returnType'), data.fields.returnType);
  setParams(data.fields.parameters);
};
window.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'error') { pendingAdd = null; status(e.data.message); }
  if (e.data && e.data.type === 'saved') { status('Saved.'); }
  if (e.data && e.data.type === 'update') applyUpdate(e.data);
});
`;

const SCRIPT = `
const vscode = acquireVsCodeApi();
const el = (id) => document.getElementById(id);
const status = (text) => { el('status').textContent = text; };
const params = () => [...document.querySelectorAll('#params .param')].map((r) => ({ name: r.querySelector('.p-name').value, type: r.querySelector('.p-type').value }));
const changedField = (target) => (target.closest('#params') ? { parameters: params() } : { [target.id]: target.value });
const post = (message) => { status(''); vscode.postMessage(message); };
const add = (list) => { const input = el('add-' + list); if (input.value.trim()) { pendingAdd = list; post({ type: 'add', list, name: input.value }); } };
document.addEventListener('change', (e) => { if (e.target.closest('#fields')) post({ type: 'setFields', fields: changedField(e.target) }); });
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id && e.target.id.startsWith('add-')) add(e.target.id.slice(4)); });
document.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button || button.disabled) return;
  const { action, list, name } = button.dataset;
  if (action === 'add') add(list);
  if (action === 'remove') post({ type: 'remove', list, name });
  if (action === 'add-param') el('params').appendChild(el('param-template').content.cloneNode(true));
  if (action === 'remove-param') { button.closest('.param').remove(); post({ type: 'setFields', fields: { parameters: params() } }); }
  if (action === 'save') post({ type: 'setFields', fields: { name: el('name').value, description: el('description').value, returnType: el('returnType').value, parameters: params() } });
  if (action === 'copy-ai-description') { const t = el('ai-summary-text')?.textContent ?? ''; if (t) { el('description').value = t; post({ type: 'setFields', fields: { description: t } }); } }
  if (action === 'copy-link') navigator.clipboard.writeText(button.dataset.url).then(() => status('Link copied.'), () => status('Could not copy the link.'));
  if (action === 'open-text') post({ type: 'openText' });
});
${UPDATE_SCRIPT}`;

export function metadataFormHtml(input: MetadataFormInput): string {
  const { meta, kind, model, aiSummary, link } = input;
  const body = `<h1>Metadata: ${escapeHtml(meta.variableName)}</h1>
<p class="hint">${kind === "util" ? "Util" : "Commerce"} library. Changes are saved as you make them. <button type="button" data-action="save">Save / Update</button> <button type="button" class="secondary" data-action="open-text">Edit Raw JSON</button></p>
<p id="status" class="error" role="status"></p>
<div id="server-link">${serverLinkHtml(link)}</div>
${fieldsHtml(meta, aiSummary)}
<div id="lists">${metadataListsHtml({ kind, model })}</div>`;
  return page({ title: `Metadata: ${meta.variableName}`, body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource });
}

/** Shown instead of the form when the file is not valid metadata, with a way back to the JSON text. */
export function metadataErrorHtml(input: { errors: readonly string[]; link?: ServerLink | null; nonce: string; cspSource: string }): string {
  const body = `<h1>This metadata file cannot be shown as a form</h1>
${serverLinkHtml(input.link ?? null)}
<ul class="error">${input.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul>
<p><button type="button" id="open-text">Open as JSON</button></p>`;
  const script = `const vscode = acquireVsCodeApi();
document.getElementById('open-text').addEventListener('click', () => vscode.postMessage({ type: 'openText' }));${COPY_LINK_SCRIPT}`;
  return page({ title: "Metadata", body, script, nonce: input.nonce, cspSource: input.cspSource });
}

/** Shown in the Metadata panel when the active script has no `-meta.json` yet. */
export function metadataMissingHtml(input: { variableName: string; link?: ServerLink | null; nonce: string; cspSource: string }): string {
  const body = `<h1>Metadata: ${escapeHtml(input.variableName)}</h1>
${serverLinkHtml(input.link ?? null)}
<p>This script has no metadata file yet.</p>
<p><button type="button" id="generate">Generate metadata file</button></p>`;
  const script = `const vscode = acquireVsCodeApi();
document.getElementById('generate').addEventListener('click', () => vscode.postMessage({ type: 'generate' }));${COPY_LINK_SCRIPT}`;
  return page({ title: `Metadata: ${input.variableName}`, body, script, nonce: input.nonce, cspSource: input.cspSource });
}
