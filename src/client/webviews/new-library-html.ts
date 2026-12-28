// The New Library page: one form for everything a new Script needs. Each change is posted; the extension keeps the form and draws the page again.

import type { EnvironmentPlace } from "../../shared/environments.ts";
import type { NewLibraryForm, NewLibraryProblem } from "../../shared/new-library.ts";
import { HELP } from "../../shared/guides.ts";
import { escapeHtml, note, page, part } from "./html.ts";

export interface NewLibraryPageInput {
  form: NewLibraryForm;
  environments: readonly string[];
  processes: readonly { name: string; label: string }[];
  place: EnvironmentPlace | null;
  problem: NewLibraryProblem | null;
  /** The field that gets the focus after the page is drawn. */
  focus: string;
  nonce: string;
  cspSource: string;
}

const NO_ENVIRONMENT = "The workspace folder";

function select(id: string, label: string, options: readonly (readonly [value: string, label: string])[], selected: string): string {
  const items = options.map(([value, text]) => `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(text)}</option>`);
  return `<label class="field">${label}<select id="${id}" data-redraw>${items.join("")}</select></label>`;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const el = (id) => document.getElementById(id);
const FIELDS = ['kind', 'environment', 'process', 'name', 'description', 'varName', 'author'];
let ownVarName = document.querySelector('main form').dataset.ownVarName === 'true';
const read = () => ({ ...Object.fromEntries(FIELDS.filter(el).map((id) => [id, el(id).value])), aiDescription: el('aiDescription').checked, ownVarName });
const post = (type, focus) => vscode.postMessage({ type, form: read(), focus });
document.addEventListener('input', (e) => {
  if (e.target.id === 'varName') ownVarName = e.target.value.trim() !== '';
  if (!('redraw' in e.target.dataset)) post('input');
});
document.addEventListener('change', (e) => { if ('redraw' in e.target.dataset) post('redraw', e.target.id); });
document.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); post('create'); });
el('cancel').addEventListener('click', () => post('cancel'));
window.addEventListener('message', (e) => {
  if (e.data.type === 'suggest' && !ownVarName) el('varName').value = e.data.varName;
});
el(document.querySelector('form').dataset.focus)?.focus();
`;

export function newLibraryHtml(input: NewLibraryPageInput): string {
  const { form, problem } = input;
  const environments = input.environments.length === 0 ? [["", NO_ENVIRONMENT] as const] : input.environments.map((e) => [e, e] as const);
  const process = form.kind === "commerce" ? select("process", "Commerce process", input.processes.map((p) => [p.name, p.label] as const), form.process) : "";
  const field = (id: "name" | "varName" | "author", label: string, hint: string): string =>
    `<label class="field">${label}<input id="${id}" value="${escapeHtml(form[id])}" autocomplete="off"${problem?.field === id ? ` aria-invalid="true"` : ""}><span class="soft">${hint}</span></label>`;
  const hint = form.kind === "commerce" ? "Called as <code>commerce.&lt;name&gt;</code>. It ends with <code>_c</code>." : "Called as <code>util.&lt;name&gt;</code>.";
  const body = `<form data-own-var-name="${form.ownVarName}" data-focus="${escapeHtml(input.focus)}">
${input.environments.length === 0 ? note("<p><strong>No environment folder found.</strong> The library goes into the workspace folder. To set up a customer, run <b>BML: Manage Customer Environments</b>.</p>", "warning") : ""}
${problem === null ? "" : `<div role="alert">${note(`<strong>${escapeHtml(problem.message)}</strong>`, "error")}</div>`}
${part("Where it goes", `<div class="fields">${select("kind", "Kind", [["util", "Util library"], ["commerce", "Commerce library"]], form.kind)}${select("environment", "Environment", environments, form.environment)}${process}</div>`)}
${part("What it is", `<div class="fields">${field("name", "Library name", "The name people see in CPQ.")}</div>
<div class="fields"><label class="field">Description<textarea id="description"${problem?.field === "description" ? ` aria-invalid="true"` : ""}>${escapeHtml(form.description)}</textarea></label></div>
<p><label class="choice"><input type="checkbox" id="aiDescription"${form.aiDescription ? " checked" : ""}> Update the description with AI before the first save or deploy</label></p>
<p class="soft">You choose the AI model and see its text before it is used.</p>
<div class="fields">${field("varName", "Variable name", hint)}${field("author", "Author", "For the header of the script. Saved for the next library.")}</div>`)}
<div class="bar"><button type="submit" class="primary">Create library</button><button type="button" id="cancel">Cancel</button></div>
</form>`;
  return page({ help: HELP.newLibrary, band: { title: "New library", place: input.place }, body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource });
}
