// The "Edit Metadata" form. The page posts `{ type: "save", meta }` back to the extension.

import { META_TYPES } from "../../shared/meta.ts";
import type { ScriptMeta } from "../../shared/meta.ts";
import type { ScriptKind } from "../../shared/pathing.ts";
import { escapeHtml, page } from "./html.ts";

export interface MetadataFormInput {
  meta: ScriptMeta;
  kind: ScriptKind;
  nonce: string;
  cspSource: string;
}

type ListField = "attributes" | "mainDocAttributes" | "subDocAttributes" | "systemAttributes";

const LIST_FIELDS: Record<ScriptKind, ListField[]> = {
  util: ["attributes"],
  commerce: ["mainDocAttributes", "subDocAttributes", "systemAttributes"],
};

function typeOptions(selected: string): string {
  const types: string[] = META_TYPES.includes(selected as (typeof META_TYPES)[number]) ? [...META_TYPES] : [...META_TYPES, selected];
  return types.map((t) => `<option${t === selected ? " selected" : ""}>${escapeHtml(t)}</option>`).join("");
}

function parameterRow(name: string, type: string): string {
  return `<div class="row param"><input class="p-name" value="${escapeHtml(name)}" placeholder="name"><select class="p-type">${typeOptions(type)}</select><button type="button" class="secondary remove">Remove</button></div>`;
}

function listField(meta: ScriptMeta, field: ListField): string {
  const value = (meta[field] ?? []).join("\n");
  return `<label for="${field}">${field}</label><textarea id="${field}" name="${field}">${escapeHtml(value)}</textarea>`;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const form = document.getElementById('form');
const lines = (name) => form.elements[name].value.split('\\n').map((s) => s.trim()).filter(Boolean);
form.addEventListener('click', (e) => {
  if (e.target.classList.contains('remove')) e.target.closest('.param').remove();
  if (e.target.id === 'add') {
    const t = document.getElementById('param-template').content.cloneNode(true);
    document.getElementById('params').appendChild(t);
  }
});
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const meta = JSON.parse(form.dataset.meta);
  meta.name = form.elements.name.value;
  meta.description = form.elements.description.value;
  meta.returnType = form.elements.returnType.value;
  meta.parameters = [...document.querySelectorAll('.param')].map((r) => ({ name: r.querySelector('.p-name').value.trim(), type: r.querySelector('.p-type').value })).filter((p) => p.name);
  for (const field of JSON.parse(form.dataset.lists)) meta[field] = lines(field);
  vscode.postMessage({ type: 'save', meta });
});
`;

/** Shown instead of the form when the file is not valid metadata, with a way back to the JSON text. */
export function metadataErrorHtml(input: { errors: readonly string[]; nonce: string; cspSource: string }): string {
  const body = `<h1>This metadata file cannot be shown as a form</h1>
<ul class="error">${input.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul>
<p><button type="button" id="open-text">Open as JSON</button></p>`;
  const script = `const vscode = acquireVsCodeApi();
document.getElementById('open-text').addEventListener('click', () => vscode.postMessage({ type: 'openText' }));`;
  return page({ title: "Metadata", body, script, nonce: input.nonce, cspSource: input.cspSource });
}

export function metadataFormHtml(input: MetadataFormInput): string {
  const { meta, kind } = input;
  const lists = LIST_FIELDS[kind];
  const body = `<h1>Edit metadata: ${escapeHtml(meta.variableName)}</h1>
<p class="hint">${kind === "util" ? "Util" : "Commerce"} library. The variable name is fixed by the folder name.</p>
<form id="form" data-meta="${escapeHtml(JSON.stringify(meta))}" data-lists="${escapeHtml(JSON.stringify(lists))}">
<label for="name">Display name</label><input id="name" name="name" value="${escapeHtml(meta.name)}">
<label for="variableName">Variable name</label><input id="variableName" name="variableName" value="${escapeHtml(meta.variableName)}" readonly>
<label for="description">Description</label><textarea id="description" name="description">${escapeHtml(meta.description)}</textarea>
<label for="returnType">Return type</label><select id="returnType" name="returnType">${typeOptions(meta.returnType)}</select>
<h2>Parameters</h2><div id="params">${meta.parameters.map((p) => parameterRow(p.name, p.type)).join("")}</div>
<template id="param-template">${parameterRow("", "String")}</template>
<button type="button" class="secondary" id="add">Add parameter</button>
<h2>Library functions</h2>
<p class="hint">Filled in automatically when the script is saved.</p>
<ul>${meta.libraryFunctions.map((l) => `<li>${escapeHtml(l)}</li>`).join("") || "<li class=\"hint\">none</li>"}</ul>
<h2>Attributes</h2><p class="hint">One per line.</p>${lists.map((f) => listField(meta, f)).join("")}
<p><button type="submit">Save</button></p>
</form>`;
  return page({ title: "Edit metadata", body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource });
}
