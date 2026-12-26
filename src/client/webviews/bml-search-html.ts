// The results of a BML Search: one block of code per script, with a button that copies it.

import type { BmlSearch, BmlSearchResult } from "../../shared/bml-search.ts";
import { counted } from "../../shared/counted.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { escapeHtml, facts, lead, page, part } from "./html.ts";

/** Scripts can be long, and a common word finds a thousand of them. */
export const RESULTS_PER_PAGE = 25;

export interface BmlSearchHtmlInput {
  search: BmlSearch;
  place: EnvironmentPlace;
  isDownloaded: (result: BmlSearchResult) => boolean;
  /** From 0. */
  pageIndex: number;
  nonce: string;
  cspSource: string;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
for (const button of document.querySelectorAll('button[data-page]')) {
  button.addEventListener('click', () => vscode.postMessage({ type: 'page', page: Number(button.dataset.page) }));
}
for (const button of document.querySelectorAll('button[data-copy]')) {
  button.addEventListener('click', () => vscode.postMessage({ type: 'copy', index: Number(button.dataset.copy) }));
}
window.addEventListener('message', ({ data }) => {
  const button = data.type === 'copied' && document.querySelector('button[data-copy="' + Number(data.index) + '"]');
  if (!button) return;
  button.textContent = 'Copied';
  setTimeout(() => { button.textContent = 'Copy BML'; }, 2000);
});
for (const button of document.querySelectorAll('button[data-edit]')) {
  button.addEventListener('click', () => vscode.postMessage({ type: 'edit', index: Number(button.dataset.edit) }));
}
`;

function block(result: BmlSearchResult, index: number, isDownloaded: boolean): string {
  const about = facts([
    ["Kind", escapeHtml(result.kind)],
    ["Process or product", escapeHtml(result.place)],
    ["Added", escapeHtml(result.added)],
    ["Modified", escapeHtml(result.modified)],
  ]);
  const copy = `<button type="button" data-copy="${index}" aria-label="${escapeHtml(`Copy BML of result ${index + 1}, ${result.name}`)}">Copy BML</button>`;
  const label = isDownloaded ? "Open Downloaded Library" : "Edit in Open Workspace";
  const edit = `<button type="button" data-edit="${index}" aria-label="${escapeHtml(`${label}: result ${index + 1}, ${result.name}`)}">${label}</button>`;
  return `<div>${part(`${index + 1}. ${result.name}`, `${about}<pre>${escapeHtml(result.code)}</pre>`, copy + edit)}</div>`;
}

export function bmlSearchHtml({ search, place, isDownloaded, pageIndex, nonce, cspSource }: BmlSearchHtmlInput): string {
  const { results } = search;
  const pages = Math.max(1, Math.ceil(results.length / RESULTS_PER_PAGE));
  const at = Math.min(Math.max(0, pageIndex), pages - 1);
  const first = at * RESULTS_PER_PAGE;
  const shown = results.slice(first, first + RESULTS_PER_PAGE);
  const turn = (label: string, to: number): string => `<button type="button" data-page="${to}"${to < 0 || to >= pages ? " disabled" : ""}>${label}</button>`;
  const pager = pages === 1 ? "" : `${turn("Previous", at - 1)}${turn("Next", at + 1)}`;
  const range = pages === 1 ? "" : ` Results ${first + 1} to ${first + shown.length} are on this page.`;
  const about = `<p><strong>${counted(results.length, "script")}</strong> with <code>${escapeHtml(search.text)}</code>, ${search.newestFirst ? "newest" : "oldest"} first.${range}</p>`;
  const blocks = shown.map((result, i) => block(result, first + i, isDownloaded(result))).join("");
  const body = `${lead(about, pager)}${blocks}${pager === "" ? "" : `<div class="bar">${pager}</div>`}`;
  return page({ band: { title: "BML Search", place }, body, script: SCRIPT, nonce, cspSource });
}
