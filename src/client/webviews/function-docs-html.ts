// The Inbuilt Functions pages: all folders, one folder, or one function.

import type { RawCatalogEntry } from "../../shared/catalog.ts";
import { functionKey, oneLiner } from "../../shared/function-library.ts";
import type { FunctionGroup, FunctionPageRef } from "../../shared/function-library.ts";
import { escapeHtml, page } from "./html.ts";

export interface FunctionDocsInput {
  groups: readonly FunctionGroup[];
  attribution: string;
  page: FunctionPageRef;
  nonce: string;
  cspSource: string;
}

const TOP_TITLE = "Inbuilt Functions";

const STYLE = `<style>
pre { background: var(--vscode-textCodeBlock-background); padding: 8px 10px; overflow-x: auto; }
code, pre { font-family: var(--vscode-editor-font-family); }
a { color: var(--vscode-textLink-foreground); }
table { border-collapse: collapse; width: 100%; }
th, td { text-align: left; vertical-align: top; padding: 5px 14px 5px 0; border-bottom: 1px solid var(--vscode-panel-border); }
.caution { border-left: 4px solid var(--vscode-editorWarning-foreground); padding: 4px 12px; }
</style>`;

const SCRIPT = `
const vscode = acquireVsCodeApi();
document.addEventListener('click', (event) => {
  const link = event.target.closest('a[data-page]');
  if (link === null) return;
  event.preventDefault();
  vscode.postMessage({ type: 'open', page: JSON.parse(link.dataset.page) });
});
window.scrollTo(0, 0);
`;

function link(label: string, target: FunctionPageRef): string {
  return `<a href="#" data-page="${escapeHtml(JSON.stringify(target))}">${escapeHtml(label)}</a>`;
}

function list(items: readonly string[]): string {
  return `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function section(title: string, body: string): string {
  return body === "" ? "" : `<h2>${escapeHtml(title)}</h2>${body}`;
}

function topPage(groups: readonly FunctionGroup[]): string {
  const rows = groups.map((g) => `<tr><td>${link(g.folder, { folder: g.folder })}</td><td>${g.functions.length}</td><td>${escapeHtml(g.summary)}</td></tr>`);
  return `<h1>${TOP_TITLE}</h1><p>Oracle's built-in BML functions, by type.</p>
<table><tr><th>Folder</th><th>Functions</th><th>What it contains</th></tr>${rows.join("")}</table>`;
}

function folderPage(group: FunctionGroup): string {
  const rows = group.functions.map((fn) => {
    const syntax = fn.syntaxes.length === 0 ? "" : `<code>${fn.syntaxes.map(escapeHtml).join("<br>")}</code>`;
    return `<tr><td>${link(functionKey(fn), { fn: functionKey(fn) })}</td><td>${syntax}</td><td>${escapeHtml(oneLiner(fn.description))}</td></tr>`;
  });
  return `<p>${link(TOP_TITLE, {})}</p><h1>${escapeHtml(group.folder)}</h1><p>${escapeHtml(group.summary)}</p>
<table><tr><th>Name</th><th>Syntax</th><th>What it does</th></tr>${rows.join("")}</table>`;
}

function parametersTable(fn: RawCatalogEntry): string {
  if (fn.parameters.length === 0) return "";
  const rows = fn.parameters.map((p) => {
    const optional = p.name.startsWith("[");
    const name = optional ? p.name.replace(/^\[|\]$/g, "") : p.name;
    return `<tr><td><code>${escapeHtml(name)}</code></td><td>${escapeHtml(p.type)}</td><td>${optional ? "Optional" : "Required"}</td><td>${escapeHtml(p.description.replace(/^Optional:\s*/i, ""))}</td></tr>`;
  });
  return `<table><tr><th>Name</th><th>Type</th><th></th><th>Description</th></tr>${rows.join("")}</table>`;
}

function functionPage(group: FunctionGroup, fn: RawCatalogEntry, attribution: string): string {
  const cautions = fn.cautions ?? [];
  // Each remark holds one or more notes, separated by " ; ".
  const notes = fn.remarks.flatMap((r) => r.split(/\s;(?:\s|$)/)).map((r) => r.trim()).filter((r) => r !== "");
  return `<p>${link(TOP_TITLE, {})} / ${link(group.folder, { folder: group.folder })}</p>
<h1>${escapeHtml(functionKey(fn))}</h1>
${/deprecated/i.test(fn.description) ? '<p><span class="badge">Deprecated</span></p>' : ""}
<p>${escapeHtml(fn.description)}</p>
${section("Syntax", fn.syntaxes.length === 0 ? "" : `<pre>${fn.syntaxes.map(escapeHtml).join("\n")}</pre>`)}
${section("Parameters", parametersTable(fn))}
${section("Returns", fn.returnType === null || fn.returnType === "" ? "" : `<p>${escapeHtml(fn.returnType)}</p>`)}
${section("Rules", fn.rules === undefined ? "" : list(fn.rules))}
${section("Check this", cautions.length === 0 ? "" : `<div class="caution">${cautions.map((c) => `<p>${escapeHtml(c)}</p>`).join("")}</div>`)}
${section(fn.examples.length === 1 ? "Example" : "Examples", fn.examples.map((e) => `<pre>${escapeHtml(e)}</pre>`).join(""))}
${section("More details", notes.length === 0 ? "" : list(notes))}
<p class="hint"><a href="${escapeHtml(fn.sourceUrl)}">Oracle documentation</a>. ${escapeHtml(attribution)}</p>`;
}

/** The page for `input.page`; an unknown folder or function shows the top page. */
export function functionDocsHtml(input: FunctionDocsInput): { title: string; html: string } {
  const { groups, page: target } = input;
  const byFunction = target.fn === undefined ? undefined : groups.find((g) => g.functions.some((f) => functionKey(f) === target.fn));
  const fn = byFunction?.functions.find((f) => functionKey(f) === target.fn);
  const byFolder = groups.find((g) => g.folder === target.folder);
  let title = TOP_TITLE;
  let body = topPage(groups);
  if (byFunction !== undefined && fn !== undefined) {
    title = functionKey(fn);
    body = functionPage(byFunction, fn, input.attribution);
  } else if (byFolder !== undefined) {
    title = byFolder.folder;
    body = folderPage(byFolder);
  }
  return { title, html: page({ title, body: `${STYLE}${body}`, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource }) };
}
