// The BML Search page: the text to look for, and one block of code per script found, with a button that copies it.

import type { BmlSearch, BmlSearchQuery, BmlSearchResult } from "../../shared/bml-search.ts";
import { counted } from "../../shared/counted.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { escapeHtml, facts, lead, note, page, part } from "./html.ts";

/** Scripts can be long, and a common word finds a thousand of them. */
export const RESULTS_PER_PAGE = 25;

export interface BmlSearchHtmlInput {
  /** What the form shows. */
  query: BmlSearchQuery;
  /** Null before the first search, and after one that failed. */
  search: BmlSearch | null;
  state: { kind: "ready" } | { kind: "searching" } | { kind: "failed"; message: string };
  place: EnvironmentPlace;
  isDownloaded: (result: BmlSearchResult) => boolean;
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
  vscode.postMessage({ type: 'search', text: text.value, newestFirst: document.getElementById('newestFirst').checked });
});
if (!document.querySelector('[data-copy]')) { text.focus(); text.select(); }
document.addEventListener('click', (event) => {
  const { page, copy, edit } = event.target.closest('button')?.dataset ?? {};
  if (page) vscode.postMessage({ type: 'page', page: Number(page) });
  if (copy) vscode.postMessage({ type: 'copy', index: Number(copy) });
  if (edit) vscode.postMessage({ type: 'edit', index: Number(edit) });
});
window.addEventListener('message', ({ data }) => {
  const button = data.type === 'copied' && document.querySelector('button[data-copy="' + Number(data.index) + '"]');
  if (!button) return;
  button.textContent = 'Copied';
  setTimeout(() => { button.textContent = 'Copy BML'; }, 2000);
});
`;

function formHtml({ text, newestFirst }: BmlSearchQuery, isSearching: boolean): string {
  return `<form><div class="fields"><label class="field">Text to find in every BML script<input id="text" type="search" value="${escapeHtml(text)}" autocomplete="off" spellcheck="false"><span class="soft">Capital and small letters are the same.</span></label></div>
<div class="bar"><button type="submit" class="primary"${isSearching ? " disabled" : ""}>${isSearching ? "Searching..." : "Search"}</button><label class="choice"><input type="checkbox" id="newestFirst"${newestFirst ? " checked" : ""}> Newest first</label></div></form>`;
}

function block(result: BmlSearchResult, index: number, isDownloaded: boolean): string {
  const about = facts([
    ["Script type", escapeHtml(result.kind)],
    ["Process or product", escapeHtml(result.place)],
    ["CPQ path", escapeHtml(result.location)],
    ["Added", escapeHtml(result.added)],
    ["Modified", escapeHtml(result.modified)],
  ]);
  const copy = `<button type="button" data-copy="${index}" aria-label="${escapeHtml(`Copy BML of result ${index + 1}, ${result.name}`)}">Copy BML</button>`;
  const label = isDownloaded ? "Open Downloaded Library" : "Edit in Open Workspace";
  const edit = `<button type="button" data-edit="${index}" aria-label="${escapeHtml(`${label}: result ${index + 1}, ${result.name}`)}">${label}</button>`;
  return `<div>${part(`${index + 1}. ${result.name}`, `${about}<pre>${escapeHtml(result.code)}</pre>`, copy + edit)}</div>`;
}

function resultsHtml(search: BmlSearch, isDownloaded: BmlSearchHtmlInput["isDownloaded"], pageIndex: number): string {
  const { results, hidden } = search;
  const pages = Math.max(1, Math.ceil(results.length / RESULTS_PER_PAGE));
  const at = Math.min(Math.max(0, pageIndex), pages - 1);
  const first = at * RESULTS_PER_PAGE;
  const shown = results.slice(first, first + RESULTS_PER_PAGE);
  const turn = (label: string, to: number): string => `<button type="button" data-page="${to}"${to < 0 || to >= pages ? " disabled" : ""}>${label}</button>`;
  const pager = pages === 1 ? "" : `${turn("Previous", at - 1)}${turn("Next", at + 1)}`;
  const range = pages === 1 ? "" : ` Results ${first + 1} to ${first + shown.length} are on this page.`;
  const left = hidden === 0 ? "" : `<p class="soft">${counted(hidden, "result")} in commerce processes that are not selected ${hidden === 1 ? "is" : "are"} hidden. Select processes in <b>BML: Manage Customer Environments</b>.</p>`;
  const about = `<p role="status"><strong>${counted(results.length, "script")}</strong> with <code>${escapeHtml(search.text)}</code>, ${search.newestFirst ? "newest" : "oldest"} first.${range}</p>${left}`;
  const blocks = shown.map((result, i) => block(result, first + i, isDownloaded(result))).join("");
  return `${lead(about, pager)}${blocks}${pager === "" ? "" : `<div class="bar">${pager}</div>`}`;
}

export function bmlSearchHtml({ query, search, state, place, isDownloaded, pageIndex, nonce, cspSource }: BmlSearchHtmlInput): string {
  const problem = state.kind === "failed" ? `<div role="alert">${note(`<strong>BML Search failed.</strong> ${escapeHtml(state.message)}`, "error")}</div>` : "";
  const results = search === null || state.kind !== "ready" ? "" : resultsHtml(search, isDownloaded, pageIndex);
  const body = `${formHtml(query, state.kind === "searching")}${problem}${results}`;
  return page({ band: { title: "BML Search", place }, body, script: SCRIPT, nonce, cspSource });
}
