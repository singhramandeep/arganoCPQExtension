// The metadata form (Metadata tab of the Script panel, and `-meta.json` editor). Every change posts a message; the extension saves it at once.

import { counted } from "../../shared/counted.ts";
import { setupStepTitle } from "../../shared/environment-setup.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import type { LibraryUser, LibraryUsers } from "../../shared/library-users.ts";
import { META_TYPES } from "../../shared/meta.ts";
import type { ScriptMeta } from "../../shared/meta.ts";
import type { EditableList, EditableSection, ListEntry, MetaPanelModel } from "../../shared/meta-panel-model.ts";
import type { ScriptKind } from "../../shared/pathing.ts";
import { COUNT_SERVER_SCRIPTS_SETTING } from "../../shared/server-scripts.ts";
import type { ServerLink } from "../../shared/server-link.ts";
import { HELP } from "../../shared/guides.ts";
import { bullets, escapeHtml, lead, note, page, part } from "./html.ts";

export type MetaKind = ScriptKind | "configuration";

export interface MetadataFormInput {
  /** False for a copy whose commerce process has no known variable name. */
  isProcessKnown?: boolean;
  meta: ScriptMeta;
  kind: MetaKind;
  /** Sent back with every change, so it is saved to this script also when the panel has moved on to another. */
  codePath: string;
  model: MetaPanelModel;
  aiSummary?: string | null;
  link: ServerLink | null;
  /** The script is left out of the checks. */
  isLeftOut: boolean;
  place: EnvironmentPlace | null;
  nonce: string;
  cspSource: string;
}

const SECTION_TITLES: Record<EditableList, string> = {
  mainDocAttributes: "Header attributes",
  subDocAttributes: "Line attributes",
  libraryFunctions: "Libraries",
  systemAttributes: "System attributes",
  attributes: "System attributes",
  configAttributes: "Configuration attributes",
};

const KIND_TITLES: Record<MetaKind, string> = { util: "Util library", commerce: "Commerce library", configuration: "Configuration" };

function typeOptions(selected: string): string {
  const types: string[] = META_TYPES.includes(selected as (typeof META_TYPES)[number]) ? [...META_TYPES] : [...META_TYPES, selected];
  return types.map((t) => `<option${t === selected ? " selected" : ""}>${escapeHtml(t)}</option>`).join("");
}

function parameterRow(name: string, type: string): string {
  return `<div class="param"><input class="p-name" aria-label="Parameter name" value="${escapeHtml(name)}" placeholder="Name"><select class="p-type" aria-label="Parameter type">${typeOptions(type)}</select><button type="button" data-action="remove-param">Remove</button></div>`;
}

function aiSummaryHtml(aiSummary: string | null | undefined): string {
  if (!aiSummary) return "";
  return note(`<p><strong>AI summary</strong> from <code>library-directory.md</code>: <span id="ai-summary-text">${escapeHtml(aiSummary)}</span></p><button type="button" data-action="copy-ai-description">Copy to Description</button>`);
}

const descriptionHtml = (meta: ScriptMeta): string => `<div class="fields"><label class="field">Description<textarea id="description">${escapeHtml(meta.description)}</textarea></label></div>`;

function fieldsHtml(meta: ScriptMeta, kind: MetaKind, aiSummary?: string | null): string {
  if (kind === "configuration") return `<div id="fields"><section class="part">${descriptionHtml(meta)}</section></div>`;
  return `<div id="fields">
<section class="part"><div class="fields">
<label class="field">Display name<input id="name" value="${escapeHtml(meta.name)}"></label>
<label class="field">Variable name<input id="variableName" value="${escapeHtml(meta.variableName)}" readonly></label>
<label class="field">Return type<select id="returnType">${typeOptions(meta.returnType)}</select></label></div>
${descriptionHtml(meta)}
${aiSummaryHtml(aiSummary)}</section>
${part("Parameters", `<div id="params">${meta.parameters.map((p) => parameterRow(p.name, p.type)).join("")}</div>
<template id="param-template">${parameterRow("", "String")}</template>
<button type="button" data-action="add-param">Add parameter</button>`)}
</div>`;
}

/** The page enables it after a click in the script. */
const insertButton = (list: EditableList, name: string): string => `<button type="button" data-insert="${escapeHtml(name)}" data-list="${list}" data-key="insert-${list}-${escapeHtml(name)}" disabled>Insert in Code</button>`;

const nameHtml = ({ name, about, warning }: ListEntry): string => `<span><code>${escapeHtml(name)}</code>${about === undefined ? "" : ` <span class="soft">${escapeHtml(about)}</span>`}${warning === undefined ? "" : `<br><span class="warning">&#9888; ${escapeHtml(warning)}</span>`}</span>`;

function entryHtml(list: EditableList, entry: ListEntry, isInPanel: boolean): string {
  const remove = `<button type="button" data-action="remove" data-list="${list}" data-name="${escapeHtml(entry.name)}">Remove</button>`;
  const state = `<span class="soft">${entry.used ? "Used in code" : "Not used in code yet"}</span>`;
  return `<li>${nameHtml(entry)}<span class="bar">${state}${isInPanel ? insertButton(list, entry.name) : ""}${entry.used ? "" : remove}</span></li>`;
}

/** The lists of a configuration script that cannot be changed here. */
export function readOnlyListsHtml(model: MetaPanelModel): string {
  const lists = model.sections.map(({ list, entries }) => part(titleOf(list, "configuration"), `<ul class="rows">${entries.map((e) => `<li>${nameHtml(e)}</li>`).join("") || NONE}</ul>`));
  return `${configHint(model)}${lists.join("\n")}${tablesHtml(model, true)}`;
}

const NONE = `<li class="soft">None</li>`;

const titleOf = (list: EditableList, kind: MetaKind): string => (kind === "configuration" && list === "libraryFunctions" ? "Util libraries" : SECTION_TITLES[list]);

const configHint = ({ attributesKnown }: MetaPanelModel): string => (attributesKnown ? "" : note(`<p>The configuration attributes are not fetched, so names are not checked and none are offered. Run ${setupStepTitle("fetchConfigAttributes")} in <b>BML: Manage Customer Environments</b>.</p>`, "warning"));

function tablesHtml({ tables }: MetaPanelModel, isInPanel: boolean): string {
  if (tables === undefined) return "";
  const row = (name: string): string => `<li><code>${escapeHtml(name)}</code>${isInPanel ? `<button type="button" data-table="${escapeHtml(name)}" data-key="table-${escapeHtml(name)}">Open Table</button>` : ""}</li>`;
  return part("Data tables", `<ul class="rows">${tables.map(row).join("") || NONE}</ul>`);
}

function sectionHtml(section: EditableSection, kind: MetaKind, isInPanel: boolean): string {
  const { list, choiceLabels = {} } = section;
  const title = titleOf(list, kind);
  const entries = section.entries.map((e) => entryHtml(list, e, isInPanel)).join("") || NONE;
  const options = section.choices.map((c) => `<option value="${escapeHtml(c)}"${choiceLabels[c] === undefined ? "" : ` label="${escapeHtml(choiceLabels[c])}"`}>`).join("");
  const placeholder = list === "libraryFunctions" ? "Search or type util.name" : "Search or type a name";
  return part(
    title,
    `<ul class="rows">${entries}</ul>
<div class="add"><input id="add-${list}" aria-label="${title}: name to add" list="choices-${list}" placeholder="${placeholder}"><button type="button" data-action="add" data-list="${list}">Add</button></div>
<datalist id="choices-${list}">${options}</datalist>`,
  );
}

/** The link to the library's page on the CPQ server, or why there is none. VS Code opens a link in a page in the browser. */
export function serverLinkHtml(link: ServerLink | null): string {
  if (link === null) return "";
  if ("reason" in link) return `<span class="soft">${escapeHtml(link.reason)}</span>`;
  const url = escapeHtml(link.url);
  return `<a href="${url}" title="${url}">${escapeHtml(link.label)}</a> <button type="button" data-action="copy-link" data-url="${url}">Copy link</button>`;
}

/** The button that leaves the script out of the checks, or includes it again. */
export function checksButtonHtml(isLeftOut: boolean): string {
  return isLeftOut
    ? `<button type="button" data-action="include">Include in Checks</button> <span class="soft">Not checked: a rules file leaves this script out.</span>`
    : `<button type="button" data-action="leave-out">Leave Out of Checks</button>`;
}

/** For the pages without the form, which has its own handler. */
const NOTICE_SCRIPT = `
document.querySelector('[data-action="leave-out"]')?.addEventListener('click', () => vscode.postMessage({ type: 'leaveOut' }));
document.querySelector('[data-action="include"]')?.addEventListener('click', () => vscode.postMessage({ type: 'include' }));
document.querySelector('[data-action="copy-link"]')?.addEventListener('click', (event) => navigator.clipboard.writeText(event.target.dataset.url));`;

const FETCH_HINT = `<p class="soft">This process has no attributes.json yet, so the Header and Line lists offer nothing. Run <b>Fetch Commerce Attributes</b> from <b>BML: Manage Customer Environments</b>, or type a name.</p>`;

const PROCESS_HINT = `<p class="soft">The variable name of this commerce process is not known, so the Header and Line lists offer nothing. Run ${setupStepTitle("getAllCode")} again in <b>BML: Manage Customer Environments</b>, or type a name.</p>`;

const FETCH_SYSTEM_HINT = `<p class="soft">The system attributes are not fetched yet, so the System list offers nothing. Run <b>Fetch system attributes</b> from <b>BML: Manage Customer Environments</b>, or type a name.</p>`;

/** Everything below the text fields; the page swaps it on an `update` message. */
export function metadataListsHtml(input: { kind: MetaKind; model: MetaPanelModel; isProcessKnown?: boolean; namesFromCpq?: readonly string[]; isInPanel?: boolean }): string {
  const { kind, model, isProcessKnown = true, namesFromCpq = [], isInPanel = false } = input;
  const sections = model.sections.map((section) => sectionHtml(section, kind, isInPanel)).join("\n");
  if (kind === "configuration") return `${configHint(model)}${sections}${tablesHtml(model, isInPanel)}`;
  const fromCpq = namesFromCpq.length === 0 ? "" : part("Names from CPQ", `<p class="soft">The CPQ version uses these names, and they are in no list. They are not reported.</p>${bullets(namesFromCpq)}`);
  return `${kind === "commerce" && !model.attributesKnown ? (isProcessKnown ? FETCH_HINT : PROCESS_HINT) : ""}
${model.systemKnown ? "" : FETCH_SYSTEM_HINT}
${sections}${fromCpq}`;
}

const UPDATE_SCRIPT = `
let pendingAdd = null;
let shownLink = null;
let shownDetails = null;
let shownChecks = null;
const editing = (node) => document.hasFocus() && node.contains(document.activeElement);
const ensureOption = (select, value) => { if (![...select.options].some((o) => o.value === value)) select.add(new Option(value)); select.value = value; };
const setValue = (id, value) => { const f = el(id); if (f && !editing(f) && f.value !== value) f.value = value; };
const namedParams = () => params().map((p) => ({ name: p.name.trim(), type: p.type })).filter((p) => p.name);
const setParams = (params) => {
  if (!el('params') || editing(el('params')) || JSON.stringify(namedParams()) === JSON.stringify(params)) return;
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
  if (data.details !== shownDetails) { shownDetails = data.details; el('details').innerHTML = data.details; }
  // The Script panel shows these two itself.
  if (data.link !== undefined && data.link !== shownLink) { shownLink = data.link; el('server-link').innerHTML = data.link; }
  if (data.checks !== undefined && data.checks !== shownChecks) { shownChecks = data.checks; el('checks').innerHTML = data.checks; }
  for (const [id, value] of typed) if (el(id) && id !== 'add-' + pendingAdd) el(id).value = value;
  pendingAdd = null;
  setValue('name', data.fields.name);
  setValue('description', data.fields.description);
  if (el('returnType') && !editing(el('returnType'))) ensureOption(el('returnType'), data.fields.returnType);
  setParams(data.fields.parameters);
};
window.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'error') { pendingAdd = null; status(e.data.message, true); }
  if (e.data && e.data.type === 'saved') { status('Saved.'); }
  if (e.data && e.data.type === 'update') applyUpdate(e.data);
});
`;

/** Needs `vscode`. In the Script panel it listens only to its own tab. */
export const FORM_SCRIPT = `
const el = (id) => document.getElementById(id);
const root = el('panel-metadata') ?? document;
const status = (text, failed = false) => { el('status').textContent = text; el('status').className = failed ? 'error' : 'soft'; };
const params = () => [...document.querySelectorAll('#params .param')].map((r) => ({ name: r.querySelector('.p-name').value, type: r.querySelector('.p-type').value }));
const changedField = (target) => (target.closest('#params') ? { parameters: params() } : { [target.id]: target.value });
const post = (message) => { status(''); vscode.postMessage({ ...message, script: el('lists').dataset.script }); };
const add = (list) => { const input = el('add-' + list); if (input.value.trim()) { pendingAdd = list; post({ type: 'add', list, name: input.value }); } };
// A field saves on its change event. Leaving the panel while still typing sends none, so that is saved on blur.
let typedIn = null;
const saveField = (target) => { typedIn = null; post({ type: 'setFields', fields: changedField(target) }); };
root.addEventListener('input', (e) => { if (e.target.closest('#fields')) typedIn = e.target; });
root.addEventListener('change', (e) => { if (e.target.closest('#fields')) saveField(e.target); });
window.addEventListener('blur', () => { if (typedIn && typedIn.isConnected) saveField(typedIn); });
root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id && e.target.id.startsWith('add-')) add(e.target.id.slice(4)); });
root.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button || button.disabled) return;
  const { action, list, name, details } = button.dataset;
  if (details) return post({ type: 'details', action: details });
  if (action === 'add') add(list);
  if (action === 'remove') post({ type: 'remove', list, name });
  if (action === 'add-param') el('params').appendChild(el('param-template').content.cloneNode(true));
  if (action === 'remove-param') { button.closest('.param').remove(); post({ type: 'setFields', fields: { parameters: params() } }); }
  if (action === 'copy-ai-description') { const t = el('ai-summary-text')?.textContent ?? ''; if (t) { el('description').value = t; post({ type: 'setFields', fields: { description: t } }); } }
  if (action === 'copy-link') navigator.clipboard.writeText(button.dataset.url).then(() => status('Link copied.'), () => status('Could not copy the link.', true));
  if (action === 'generate') { if (typedIn && typedIn.isConnected) saveField(typedIn); post({ type: 'generate' }); }
  if (action === 'open-text') post({ type: 'openText' });
  if (action === 'revert') { if (typedIn && typedIn.isConnected) saveField(typedIn); post({ type: 'revert' }); }
  if (action === 'get-latest') { if (typedIn && typedIn.isConnected) saveField(typedIn); post({ type: 'getLatest' }); }
  if (action === 'leave-out') post({ type: 'leaveOut' });
  if (action === 'include') post({ type: 'include' });
});
${UPDATE_SCRIPT}`;

/** All pages here: the link to CPQ and the page's own buttons in one line. */
function topBar(text: string, link: ServerLink | null | undefined, actions = ""): string {
  return lead(text, `<span class="bar" id="server-link">${serverLinkHtml(link ?? null)}</span>${actions}`);
}

type FormFieldsInput = Pick<MetadataFormInput, "meta" | "aiSummary" | "codePath" | "kind" | "model" | "isProcessKnown">;

function formFields({ meta, aiSummary, codePath, kind, model, isProcessKnown }: FormFieldsInput, isInPanel: boolean): string {
  return `<p id="status" class="soft" role="status"></p>
${fieldsHtml(meta, kind, aiSummary)}
<div id="lists" data-script="${escapeHtml(codePath)}">${metadataListsHtml({ kind, model, isProcessKnown, namesFromCpq: meta.namesFromCpq, isInPanel })}</div>`;
}

const FIRST_USERS = 20;

/** Which scripts call the library. `data-used` is the place in the list that the extension keeps. */
export function usedByHtml({ users, hidden, rules }: LibraryUsers): string {
  const row = ({ name, location, lines }: LibraryUser, at: number): string =>
    `<li><span><a href="#" data-used="${at}" data-key="used-${at}" title="Open at line ${lines[0]}">${escapeHtml(name)}</a> <span class="soft">${escapeHtml(location)}</span></span><span class="soft">${counted(lines.length, "call")}</span></li>`;
  const rows = users.map(row);
  const more = rows.length <= FIRST_USERS ? "" : `<details data-key="used-more"><summary>Show ${rows.length - FIRST_USERS} more</summary><ul class="rows">${rows.slice(FIRST_USERS).join("")}</ul></details>`;
  const list = rows.length === 0 ? `<p class="soft">No other script on this computer calls this library.</p>` : `<ul class="rows">${rows.slice(0, FIRST_USERS).join("")}</ul>${more}`;
  const missing = {
    counted: "",
    noAllCode: `<p class="soft">Rules and actions are missing here, because All Code is not on this computer.</p><p><button type="button" data-run="getAllCode" data-key="used-all-code">Get All Code</button></p>`,
    off: `<p class="soft">Rules and actions are not counted, because the setting <code>${COUNT_SERVER_SCRIPTS_SETTING}</code> is off.</p>`,
  }[rules];
  const notShown = hidden === 0 ? "" : `<p class="soft">${counted(hidden, "script")} of processes that are not selected ${hidden === 1 ? "is" : "are"} not shown.</p>`;
  return part(`Used by (${users.length})`, `${list}${notShown}${missing}`);
}

/** When the list cannot be made. */
export const usersUnknownHtml = (): string => part("Used by", `<p class="soft">The list is not available. Save the script or open this panel again to try again.</p>`);

export const usersNotDownloadedHtml = (): string => part("Used by", `<p class="soft">This library is not downloaded. Run <b>Download Code</b> to see the scripts that call it.</p>`);

/** The lists of configuration follow the code by themselves. */
const generateButton = (kind: MetaKind): string => (kind === "configuration" ? "" : `<button type="button" data-action="generate">Generate / Update Metadata</button>`);

/** The form in the Metadata tab. The other options of the script are in the other tabs. */
export function metadataTabHtml(input: FormFieldsInput & { details: string }): string {
  return `<div id="details">${input.details}</div>${lead(`<p class="soft">Changes are saved as you make them. To remove a name that is used in the code, remove it from the code first.</p>`, `${generateButton(input.kind)}<button type="button" data-action="open-text">Open as JSON</button>`)}
<p class="soft" id="insert-hint">To use <b>Insert in Code</b>, click in the script first.</p>
${formFields(input, true)}`;
}

/** The Metadata tab without a form: no metadata file yet, or one that cannot be shown. */
export function metadataNoticeTabHtml(notice: { errors: readonly string[] } | "missing"): string {
  if (notice === "missing") return lead("<p>This script has no metadata file yet.</p>", `<button type="button" class="primary" data-option="generateOrUpdateMetadata">Generate metadata file</button>`);
  return `${lead("<p>This metadata file cannot be shown as a form.</p>", `<button type="button" class="primary" data-action="open-text">Open as JSON</button>`)}${note(bullets(notice.errors), "error")}`;
}

export function metadataFormHtml(input: MetadataFormInput): string {
  const { meta, kind, codePath, model, isProcessKnown, aiSummary, link, isLeftOut, place } = input;
  const about = `<p class="soft">${KIND_TITLES[kind]} metadata. Changes are saved as you make them. To remove a name that is used in the code, remove it from the code first.</p>`;
  const body = `<div id="details"></div>${topBar(about, link, `${generateButton(kind)}<button type="button" data-action="open-text">Open as JSON</button>${kind === "util" ? '<button type="button" data-action="get-latest">Get Latest from CPQ</button>' : ""}${kind === "configuration" ? "" : '<button type="button" data-action="revert">Revert to Last Fetched</button>'}<span class="bar" id="checks">${checksButtonHtml(isLeftOut)}</span>`)}
${formFields({ meta, aiSummary, codePath, kind, model, isProcessKnown }, false)}`;
  return page({ help: HELP.metadata, title: `Metadata: ${meta.variableName}`, band: { title: meta.variableName, place }, body, script: `const vscode = acquireVsCodeApi();${FORM_SCRIPT}`, nonce: input.nonce, cspSource: input.cspSource });
}

interface MetadataNoticeInput {
  link?: ServerLink | null;
  /** Without it there is no button for the checks. */
  isLeftOut?: boolean;
  place?: EnvironmentPlace | null;
  nonce: string;
  cspSource: string;
}

const noticeChecks = ({ isLeftOut }: MetadataNoticeInput): string => (isLeftOut === undefined ? "" : `<span class="bar">${checksButtonHtml(isLeftOut)}</span>`);

/** Shown instead of the form when the file is not valid metadata, with a way back to the JSON text. */
export function metadataErrorHtml(input: MetadataNoticeInput & { errors: readonly string[] }): string {
  const body = `${topBar("", input.link, `<button type="button" class="primary" id="open-text">Open as JSON</button>${noticeChecks(input)}`)}
${note(bullets(input.errors), "error")}`;
  const script = `const vscode = acquireVsCodeApi();
document.getElementById('open-text').addEventListener('click', () => vscode.postMessage({ type: 'openText' }));${NOTICE_SCRIPT}`;
  return page({ help: HELP.metadata, title: "Metadata", band: { title: "This metadata file cannot be shown as a form", place: input.place }, body, script, nonce: input.nonce, cspSource: input.cspSource });
}

/** Shown in the editor of a `-meta.json` file that is not on disk any more. */
export function metadataMissingHtml(input: MetadataNoticeInput & { variableName: string }): string {
  const body = topBar("<p>This script has no metadata file yet.</p>", input.link, `<button type="button" class="primary" id="generate">Generate metadata file</button>${noticeChecks(input)}`);
  const script = `const vscode = acquireVsCodeApi();
document.getElementById('generate').addEventListener('click', () => vscode.postMessage({ type: 'generate' }));${NOTICE_SCRIPT}`;
  return page({ help: HELP.metadata, title: `Metadata: ${input.variableName}`, band: { title: input.variableName, place: input.place }, body, script, nonce: input.nonce, cspSource: input.cspSource });
}
