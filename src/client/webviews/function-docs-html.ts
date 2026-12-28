// The Inbuilt Functions pages: all folders, one folder, or one function.

import type { RawCatalogEntry } from "../../shared/catalog.ts";
import { functionKey, oneLiner } from "../../shared/function-library.ts";
import type { FunctionGroup, FunctionPageRef } from "../../shared/function-library.ts";
import { HELP } from "../../shared/guides.ts";
import { bullets, escapeHtml, note, page, part, table } from "./html.ts";

export interface FunctionDocsInput {
  groups: readonly FunctionGroup[];
  attribution: string;
  page: FunctionPageRef;
  nonce: string;
  cspSource: string;
}

const TOP_TITLE = "Inbuilt Functions";
const TOP_NOTE = "Oracle's built-in BML functions, by type.";

const SCRIPT = `
const vscode = acquireVsCodeApi();
document.addEventListener('click', (event) => {
  const link = event.target.closest('a[data-page]');
  if (link === null) return;
  event.preventDefault();
  vscode.postMessage({ type: 'open', page: JSON.parse(link.dataset.page) });
});
const filter = document.getElementById('filter');
filter?.addEventListener('input', () => {
  const words = filter.value.trim().toLowerCase().split(/\\s+/).filter(Boolean);
  let found = 0;
  for (const row of document.querySelectorAll('[data-search]')) {
    row.hidden = !words.every((word) => row.dataset.search.includes(word));
    if (!row.hidden) found += 1;
  }
  document.getElementById('no-match').hidden = found > 0;
  const folders = document.getElementById('folders');
  if (folders) {
    folders.hidden = words.length > 0;
    document.getElementById('results').hidden = words.length === 0;
  }
});
window.scrollTo(0, 0);
`;

function link(label: string, target: FunctionPageRef): string {
  return `<a href="#" data-page="${escapeHtml(JSON.stringify(target))}">${escapeHtml(label)}</a>`;
}

function section(title: string, body: string): string {
  return body === "" ? "" : part(title, body);
}

function searchBox(label: string): string {
  return `<div class="add"><input type="search" id="filter" aria-label="${label}" placeholder="${label}"></div>`;
}

function functionRows(functions: readonly RawCatalogEntry[]): string {
  const rows = functions.map((fn) => {
    const syntax = fn.syntaxes.length === 0 ? "" : `<code>${fn.syntaxes.map(escapeHtml).join("<br>")}</code>`;
    const about = oneLiner(fn.description);
    return `<tr data-search="${escapeHtml(`${functionKey(fn)} ${about}`.toLowerCase())}"><td>${link(functionKey(fn), { fn: functionKey(fn) })}</td><td>${syntax}</td><td>${escapeHtml(about)}</td></tr>`;
  });
  return `${table(["Name", "Syntax", "What it does"], rows)}<p id="no-match" class="soft" hidden>No function matches.</p>`;
}

function topPage(groups: readonly FunctionGroup[]): string {
  const rows = groups.map((g) => `<tr><td>${link(g.folder, { folder: g.folder })}</td><td>${g.functions.length}</td><td>${escapeHtml(g.summary)}</td></tr>`);
  return `${searchBox("Search all functions")}<div id="folders">${table(["Folder", "Functions", "What it contains"], rows)}</div>
<div id="results" hidden>${functionRows(groups.flatMap((g) => g.functions))}</div>`;
}

function folderPage(group: FunctionGroup): string {
  return `<p>${link(TOP_TITLE, {})}</p><p>${escapeHtml(group.summary)}</p>${searchBox(`Search ${group.folder}`)}${functionRows(group.functions)}`;
}

function parametersTable(fn: RawCatalogEntry): string {
  if (fn.parameters.length === 0) return "";
  const rows = fn.parameters.map((p) => {
    const optional = p.name.startsWith("[");
    const name = optional ? p.name.replace(/^\[|\]$/g, "") : p.name;
    return `<tr><td><code>${escapeHtml(name)}</code></td><td>${escapeHtml(p.type)}</td><td>${optional ? "Optional" : "Required"}</td><td>${escapeHtml(p.description.replace(/^Optional:\s*/i, ""))}</td></tr>`;
  });
  return table(["Name", "Type", "Needed", "Description"], rows);
}

function functionPage(group: FunctionGroup, fn: RawCatalogEntry, attribution: string): string {
  const cautions = fn.cautions ?? [];
  // Each remark holds one or more notes, separated by " ; ".
  const notes = fn.remarks.flatMap((r) => r.split(/\s;(?:\s|$)/)).map((r) => r.trim()).filter((r) => r !== "");
  return `<p>${link(TOP_TITLE, {})} / ${link(group.folder, { folder: group.folder })}</p>
${/deprecated/i.test(fn.description) ? '<p><span class="tag">Deprecated</span></p>' : ""}
<p>${escapeHtml(fn.description)}</p>
${section("Check this", cautions.length === 0 ? "" : note(cautions.map((c) => `<p>${escapeHtml(c)}</p>`).join(""), "warning"))}
${section("Syntax", fn.syntaxes.length === 0 ? "" : `<pre>${fn.syntaxes.map(escapeHtml).join("\n")}</pre>`)}
${section("Parameters", parametersTable(fn))}
${section("Returns", fn.returnType === null || fn.returnType === "" ? "" : `<p>${escapeHtml(fn.returnType)}</p>`)}
${section("Rules", fn.rules === undefined ? "" : bullets(fn.rules))}
${section(fn.examples.length === 1 ? "Example" : "Examples", fn.examples.map((e) => `<pre>${escapeHtml(e)}</pre>`).join(""))}
${section("More details", notes.length === 0 ? "" : bullets(notes))}
<p class="soft"><a href="${escapeHtml(fn.sourceUrl)}">Oracle documentation</a>. ${escapeHtml(attribution)}</p>`;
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
  return { title, html: page({ help: HELP.functionDocs, band: { title, note: title === TOP_TITLE ? TOP_NOTE : `${TOP_TITLE}${byFunction === undefined ? "" : ` / ${byFunction.folder}`}` }, body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource }) };
}
