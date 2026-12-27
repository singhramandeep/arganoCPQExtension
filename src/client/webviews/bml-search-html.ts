// The BML Search page: the text to look for, and one block of code per script found, with a button that copies it.

import { LOCAL_VERSION_WORDS, NOT_CERTAIN } from "../../shared/bml-search.ts";
import type { BmlSearch, BmlSearchQuery, BmlSearchResult, LocalVersion } from "../../shared/bml-search.ts";
import { counted } from "../../shared/counted.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { escapeHtml, facts, lead, note, page, part, table } from "./html.ts";

/** Scripts can be long, and a common word finds a thousand of them. */
export const RESULTS_PER_PAGE = 25;

export interface BmlSearchHtmlInput {
  /** What the form shows. */
  query: BmlSearchQuery;
  /** Null before the first search, and after one that failed. */
  search: BmlSearch | null;
  state: { kind: "ready" } | { kind: "searching" } | { kind: "failed"; message: string };
  place: EnvironmentPlace;
  /** The version on this computer, or null. */
  versionOf: (result: BmlSearchResult) => LocalVersion | null;
  /** From 0. */
  pageIndex: number;
  nonce: string;
  cspSource: string;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const form = document.querySelector('form');
const text = document.getElementById('text');
form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (text.value.trim() === '') { text.setAttribute('aria-invalid', 'true'); text.focus(); return; }
  vscode.postMessage({ type: 'search', text: text.value, newestFirst: document.getElementById('newestFirst').checked, alsoLocal: document.getElementById('alsoLocal').checked });
});
if (!document.querySelector('[data-copy]')) { text.focus(); text.select(); }
document.addEventListener('click', (event) => {
  const { page, copy, edit, version, index } = event.target.closest('button')?.dataset ?? {};
  if (page) vscode.postMessage({ type: 'page', page: Number(page) });
  if (copy) vscode.postMessage({ type: 'copy', index: Number(copy) });
  if (version) vscode.postMessage({ type: version, index: Number(index) });
  if (edit) vscode.postMessage({ type: 'edit', index: Number(edit) });
});
window.addEventListener('message', ({ data }) => {
  const button = data.type === 'copied' && document.querySelector('button[data-copy="' + Number(data.index) + '"]');
  if (!button) return;
  button.textContent = 'Copied';
  setTimeout(() => { button.textContent = 'Copy BML'; }, 2000);
});
`;

function formHtml({ text, newestFirst, alsoLocal }: BmlSearchQuery, isSearching: boolean): string {
  return `<form><div class="fields"><label class="field">Text to find in every BML script<input id="text" type="search" value="${escapeHtml(text)}" autocomplete="off" spellcheck="false"><span class="soft">Capital and small letters are the same. The CPQ server is searched. Your own files are searched only when you tick that option.</span></label></div>
<div class="bar"><button type="submit" class="primary"${isSearching ? " disabled" : ""}>${isSearching ? "Searching..." : "Search"}</button><label class="choice"><input type="checkbox" id="newestFirst"${newestFirst ? " checked" : ""}> Newest first</label><label class="choice"><input type="checkbox" id="alsoLocal"${alsoLocal === true ? " checked" : ""}> Also search this computer</label></div></form>`;
}

/** Where the script is, one row per version that differs, so that both can be opened and compared. */
function versionsHtml(result: BmlSearchResult, index: number, local: LocalVersion | null): string {
  const button = (type: "openServer" | "openLocal" | "compare", label: string, about: string): string =>
    `<button type="button" data-version="${type}" data-index="${index}" aria-label="${escapeHtml(`${about}: result ${index + 1}, ${result.name}`)}">${label}</button>`;
  const row = (where: string, state: string, buttons: string): string => `<tr><td>${where}</td><td>${escapeHtml(state)}</td><td><div class="bar">${buttons}</div></td></tr>`;
  const openLocal = button("openLocal", "Open", "Open the version on this computer");
  const openServer = button("openServer", "Open", "Open the version of the CPQ server");
  const modified = result.modified === "" ? "" : `Modified ${result.modified}`;
  const certainty = local?.isUncertain === true ? `. ${NOT_CERTAIN}` : "";
  const rows: string[] = [];
  if (result.onlyLocal !== undefined) rows.push(row("Only on this computer", `${LOCAL_VERSION_WORDS[result.onlyLocal.kind]}. Not in the server's results`, openLocal));
  else if (local === null) rows.push(row("On the CPQ server", modified, openServer));
  else if (local.isSame === true) rows.push(row("On the CPQ server and on this computer", `${LOCAL_VERSION_WORDS[local.kind]}: the same code${certainty}`, openLocal));
  else {
    rows.push(row("On the CPQ server", modified, openServer));
    rows.push(row("On this computer", `${LOCAL_VERSION_WORDS[local.kind]}: different code${certainty}`, openLocal + button("compare", "Compare", "Compare the two versions")));
  }
  return table(["Version", "State", ""], rows);
}

function block(result: BmlSearchResult, index: number, local: LocalVersion | null): string {
  const about = facts([
    ["Script type", escapeHtml(result.kind)],
    ["Process or product", escapeHtml(result.place)],
    ["CPQ path", escapeHtml(result.location)],
    ["Added", escapeHtml(result.added)],
    ["Modified", escapeHtml(result.modified)],
  ]);
  const copy = `<button type="button" data-copy="${index}" aria-label="${escapeHtml(`Copy BML of result ${index + 1}, ${result.name}`)}">Copy BML</button>`;
  // A copy or a downloaded library can be edited already, with Open.
  const canCopy = result.onlyLocal === undefined && (local === null || local.kind === "allCode");
  const edit = canCopy ? `<button type="button" data-edit="${index}" aria-label="${escapeHtml(`Edit in Open Workspace: result ${index + 1}, ${result.name}`)}">Edit in Open Workspace</button>` : "";
  const shown = local !== null && local.isSame === false ? '<p class="soft">The code of the CPQ server:</p>' : "";
  return `<div>${part(`${index + 1}. ${result.name}`, `${about}${versionsHtml(result, index, local)}${shown}<pre>${escapeHtml(result.code)}</pre>`, copy + edit)}</div>`;
}

function resultsHtml(search: BmlSearch, versionOf: BmlSearchHtmlInput["versionOf"], pageIndex: number): string {
  const { results, hidden } = search;
  const onlyLocal = results.filter((r) => r.onlyLocal !== undefined).length;
  const pages = Math.max(1, Math.ceil(results.length / RESULTS_PER_PAGE));
  const at = Math.min(Math.max(0, pageIndex), pages - 1);
  const first = at * RESULTS_PER_PAGE;
  const shown = results.slice(first, first + RESULTS_PER_PAGE);
  const turn = (label: string, to: number): string => `<button type="button" data-page="${to}"${to < 0 || to >= pages ? " disabled" : ""}>${label}</button>`;
  const pager = pages === 1 ? "" : `${turn("Previous", at - 1)}${turn("Next", at + 1)}`;
  const range = pages === 1 ? "" : ` Results ${first + 1} to ${first + shown.length} are on this page.`;
  const left = hidden === 0 ? "" : `<p class="soft">${counted(hidden, "result")} in commerce processes that are not selected ${hidden === 1 ? "is" : "are"} hidden. Select processes in <b>BML: Manage Customer Environments</b>.</p>`;
  const about = `<p role="status"><strong>${counted(results.length, "script")}</strong> with <code>${escapeHtml(search.text)}</code>, ${search.newestFirst ? "newest" : "oldest"} first.${onlyLocal === 0 ? "" : ` ${onlyLocal.toLocaleString("en-US")} of them only on this computer, at the end.`}${range}</p>${left}`;
  const blocks = shown.map((result, i) => block(result, first + i, versionOf(result))).join("");
  return `${lead(about, pager)}${blocks}${pager === "" ? "" : `<div class="bar">${pager}</div>`}`;
}

export function bmlSearchHtml({ query, search, state, place, versionOf, pageIndex, nonce, cspSource }: BmlSearchHtmlInput): string {
  const problem = state.kind === "failed" ? `<div role="alert">${note(`<strong>BML Search failed.</strong> ${escapeHtml(state.message)}`, "error")}</div>` : "";
  const results = search === null || state.kind !== "ready" ? "" : resultsHtml(search, versionOf, pageIndex);
  const body = `${formHtml(query, state.kind === "searching")}${problem}${results}`;
  return page({ band: { title: "BML Search", place }, body, script: SCRIPT, nonce, cspSource });
}
