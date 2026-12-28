// The BML Search page: the keywords to look for, a table with one row per script found, and the code of the selected ones.
// The panel owns the state. It sends the table or the results again after a change, so the rest of the page stays as it is.

import { shownNameOf } from "../../shared/all-code-tree.ts";
import { linesAbout, LOCAL_VERSION_WORDS, NOT_CERTAIN } from "../../shared/bml-search.ts";
import type { BmlSearch, BmlSearchQuery, BmlSearchResult, LocalVersion } from "../../shared/bml-search.ts";
import { counted } from "../../shared/counted.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { previewOf } from "../../shared/search-preview.ts";
import { categoryText, chosenRows, detailsOf, LIST_FILTERS, SHOWN_LIMIT, valuesOf, visibleRows } from "../../shared/search-table.ts";
import type { ListFilter, ResultRow, SortColumn, TableView } from "../../shared/search-table.ts";
import { matcherOf } from "../../shared/search-terms.ts";
import type { SearchMatcher } from "../../shared/search-terms.ts";
import { HELP } from "../../shared/guides.ts";
import { escapeHtml, facts, lead, note, page, part, table } from "./html.ts";

type VersionOf = (result: BmlSearchResult) => LocalVersion | null;

export interface BmlSearchHtmlInput {
  /** What the form shows. */
  query: BmlSearchQuery;
  /** Null before the first search, and after one that failed. */
  search: BmlSearch | null;
  state: { kind: "ready" } | { kind: "searching" } | { kind: "failed"; message: string };
  place: EnvironmentPlace;
  /** The version on this computer, or null. */
  versionOf: VersionOf;
  rows: readonly ResultRow[];
  view: TableView;
  nonce: string;
  cspSource: string;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const form = document.querySelector('form');
const field = (id) => document.getElementById(id);
const BOXES = ['matchCase', 'wholeWord', 'ignoreComments', 'newestFirst', 'alsoLocal'];
form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (['all', 'any', 'nameAll', 'nameAny'].every((id) => field(id).value.trim() === '')) { field('all').setAttribute('aria-invalid', 'true'); field('all').focus(); return; }
  const message = { type: 'search' };
  for (const id of ['all', 'any', 'none', 'nameAll', 'nameAny', 'nameNone']) message[id] = field(id).value;
  for (const box of BOXES) message[box] = field(box).checked;
  vscode.postMessage(message);
});
form.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.target.tagName !== 'TEXTAREA') return;
  event.preventDefault();
  form.requestSubmit();
});
if (!document.querySelector('[data-copy]')) { field('all').focus(); field('all').select(); }
const sayCount = () => {
  const boxes = Array.from(document.querySelectorAll('[data-tick]'));
  const ticked = boxes.filter((box) => box.checked).length;
  const count = field('ticked');
  if (!count) return;
  count.textContent = ticked + ' of ' + boxes.length + ' selected';
  document.querySelector('[data-show]').disabled = ticked === 0;
};
document.addEventListener('change', (event) => {
  const { tick, filter } = event.target.dataset ?? {};
  if (tick) { vscode.postMessage({ type: 'tick', index: Number(tick), isOn: event.target.checked }); sayCount(); }
  if (filter) {
    const filters = {};
    for (const input of document.querySelectorAll('[data-filter]')) filters[input.dataset.filter] = input.type === 'checkbox' ? input.checked : input.value;
    vscode.postMessage({ type: 'filter', filters });
  }
});
document.addEventListener('click', (event) => {
  const { copy, edit, version, index, all, sort, show, preview } = event.target.closest('button')?.dataset ?? {};
  if (copy) vscode.postMessage({ type: 'copy', index: Number(copy) });
  if (version) vscode.postMessage({ type: version, index: Number(index) });
  if (edit) vscode.postMessage({ type: 'edit', index: Number(edit) });
  if (all) vscode.postMessage({ type: 'tickAll', isOn: all === 'on' });
  if (sort) vscode.postMessage({ type: 'sort', column: sort });
  if (preview) vscode.postMessage({ type: 'preview', index: Number(preview) });
  if (show) vscode.postMessage({ type: 'show' });
});
window.addEventListener('message', ({ data }) => {
  if (data.type === 'table') {
    const { sort, preview } = document.activeElement?.dataset ?? {};
    field('table').innerHTML = data.html;
    // The button that had the keyboard is drawn again.
    if (sort) document.querySelector('[data-sort="' + sort + '"]')?.focus();
    if (preview) document.querySelector('[data-preview="' + preview + '"]')?.focus();
  }
  if (data.type === 'results') {
    field('results').innerHTML = data.html;
    field('results').scrollIntoView();
  }
  const button = data.type === 'copied' && document.querySelector('button[data-copy="' + Number(data.index) + '"]');
  if (!button) return;
  button.textContent = 'Copied';
  setTimeout(() => { button.textContent = 'Copy BML'; }, 2000);
});
`;

function formHtml(query: BmlSearchQuery, isSearching: boolean): string {
  const keywords = (id: string, label: string, help: string, values: readonly string[] = []): string =>
    `<label class="field">${label}<textarea id="${id}" class="short" rows="2" autocomplete="off" spellcheck="false">${escapeHtml(values.join("\n"))}</textarea><span class="soft">${help}</span></label>`;
  const box = (id: "matchCase" | "wholeWord" | "ignoreComments" | "newestFirst" | "alsoLocal", label: string): string => `<label class="choice"><input type="checkbox" id="${id}"${query[id] === true ? " checked" : ""}> ${label}</label>`;
  return `<form><p class="soft">One keyword per line. Enter starts the search, Shift+Enter adds a line. The CPQ server is searched; your own files only when you tick that option.</p>
<div class="fields">${keywords("all", "Contains all of", "Every keyword is in the script", query.all)}${keywords("any", "Contains any of", "At least one keyword is in the script", query.any)}${keywords("none", "Does not contain", "None of these is in the script", query.none)}</div>
<p class="soft">The boxes below look at the name of the script, for a configuration rule with its type before it. Capital letters do not count. Without a keyword above, every script is fetched from CPQ first, which takes longer.</p>
<div class="fields">${keywords("nameAll", "Name contains all of", "Every text is in the name", query.names?.all)}${keywords("nameAny", "Name contains any of", "At least one text is in the name", query.names?.any)}${keywords("nameNone", "Name does not contain", "None of these is in the name", query.names?.none)}</div>
<div class="bar"><button type="submit" class="primary"${isSearching ? " disabled" : ""}>${isSearching ? "Searching..." : "Search"}</button>${box("matchCase", "Match case")}${box("wholeWord", "Whole word")}${box("ignoreComments", "Ignore comments")}${box("newestFirst", "Newest first")}${box("alsoLocal", "Also search this computer")}</div></form>`;
}

const FILTER_WORDS: Readonly<Record<ListFilter, string>> = { area: "Area", place: "Process or product", level: "Level", group: "Rule group", type: "Script type" };

/** The filters stay on the page when the table is drawn again, so the keyboard stays in the field that changed. */
function filtersHtml(rows: readonly ResultRow[], { filters }: TableView): string {
  const lists = LIST_FILTERS.map((filter) => {
    const values = valuesOf(rows, filter);
    const options = values.map((value) => `<option value="${escapeHtml(value)}"${filters[filter] === value ? " selected" : ""}>${escapeHtml(value)}</option>`);
    return `<label class="field">${FILTER_WORDS[filter]}<select data-filter="${filter}"${values.length === 0 ? " disabled" : ""}><option value="">All</option>${options.join("")}</select></label>`;
  });
  return `<div class="fields">${lists.join("")}<label class="field">Modified on or after<input type="date" data-filter="since" value="${filters.since}"></label></div>
<label class="choice"><input type="checkbox" data-filter="onlyDifferent"${filters.onlyDifferent ? " checked" : ""}> Only scripts that are different on this computer</label>`;
}

const COLUMNS: readonly (readonly [column: SortColumn, title: string])[] = [["name", "Name"], ["category", "Category"], ["place", "Process or product"], ["level", "Level"], ["lines", "Lines"], ["occurrences", "Occurrences"], ["modified", "Modified"]];

export function tableHtml(search: BmlSearch, rows: readonly ResultRow[], view: TableView, versionOf: VersionOf): string {
  const visible = visibleRows(rows, view);
  const ticked = visible.filter((row) => view.selected.has(row.index)).length;
  const heads = COLUMNS.map(([column, title]) => {
    const sort = view.sort?.column === column ? view.sort : null;
    return `<th aria-sort="${sort === null ? "none" : sort.isDown ? "descending" : "ascending"}"><button type="button" class="sort" data-sort="${column}">${title}${sort === null ? "" : sort.isDown ? " ↓" : " ↑"}</button></th>`;
  });
  const lines = visible.map((row) => {
    const isOpen = view.preview === row.index;
    const counts = row.counts.map(({ term, count }) => `${term}: ${count}`).join("\n");
    const cells = [categoryText(row), row.place, row.level].map((text) => `<td>${escapeHtml(text)}</td>`);
    return `<tr><td><input type="checkbox" data-tick="${row.index}" aria-label="Select ${escapeHtml(row.name)}"${view.selected.has(row.index) ? " checked" : ""}></td><td title="${escapeHtml(row.fullName)}">${escapeHtml(row.name)}</td>${cells.join("")}<td title="${escapeHtml(row.linesAbout)}">${row.lines.toLocaleString("en-US")}</td><td title="${escapeHtml(counts)}">${row.counts.length === 0 ? "" : row.occurrences.toLocaleString("en-US")}</td><td>${escapeHtml(row.modified)}</td><td><button type="button" data-preview="${row.index}" aria-expanded="${isOpen}" aria-label="${isOpen ? "Close the preview" : "Preview"} of ${escapeHtml(row.name)}">${isOpen ? "Close" : "Preview"}</button></td></tr>${isOpen ? previewHtml(search, row.index, versionOf) : ""}`;
  });
  const filtered = visible.length === rows.length ? "" : ` The filters hide ${counted(rows.length - visible.length, "script")}.`;
  return `<div class="bar"><button type="button" class="primary" data-show="1"${ticked === 0 ? " disabled" : ""}>Show Selected Results</button><button type="button" data-all="on">Select All</button><button type="button" data-all="off">Deselect All</button><span class="soft" id="ticked" role="status">${ticked} of ${visible.length} selected</span></div>
${filtered === "" ? "" : `<p class="soft">${filtered.trim()}</p>`}<div class="scroll"><table><thead><tr><th><span class="soft">Select</span></th>${heads.join("")}<th><span class="soft">Preview</span></th></tr></thead><tbody>${lines.join("")}</tbody></table></div>`;
}

/** `code` from `from` to `to`, with every keyword marked. */
function codeHtml(code: string, ranges: ReturnType<SearchMatcher["ranges"]>, from = 0, to = code.length): string {
  let html = "";
  let at = from;
  for (const [start, end] of ranges) {
    if (end <= from || start >= to) continue;
    html += `${escapeHtml(code.slice(at, Math.max(at, start)))}<mark>${escapeHtml(code.slice(Math.max(from, start), Math.min(to, end)))}</mark>`;
    at = Math.min(to, end);
  }
  return html + escapeHtml(code.slice(at, to));
}

/** The lines around the keywords, below the row in the table, so the user can judge a script without opening it. */
function previewHtml(search: BmlSearch, index: number, versionOf: VersionOf): string {
  const result = search.results[index];
  const ranges = matcherOf(search).ranges(result.code);
  const { lines, isShort } = previewOf(result.code, ranges);
  const code = lines.map((line) => (line === null ? "..." : `<span class="soft">${String(line.number).padStart(4)}</span>  ${codeHtml(result.code, ranges, line.start, line.end)}`)).join("\n");
  const about = isShort ? `<p class="soft">${ranges.length === 0 ? "The start of the script." : "The lines around the keywords."} Open the script to see all of it.</p>` : "";
  return `<tr><td colspan="${COLUMNS.length + 2}">${versionsHtml(result, index, versionOf(result))}${about}<pre>${code}</pre></td></tr>`;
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

function block(result: BmlSearchResult, index: number, local: LocalVersion | null, matcher: SearchMatcher): string {
  const details = detailsOf(result.segments);
  const found = facts([
    ["Category", escapeHtml(details.area)],
    ["Rule group", escapeHtml(details.group)],
    ["Script type", escapeHtml(details.type)],
    ["Process or product", escapeHtml(result.place)],
    [details.area === "Configuration" ? "Defined at" : "Level", escapeHtml(details.level)],
    ["Lines", linesAbout(result, local).map(escapeHtml).join("<br>")],
    ["Occurrences", escapeHtml((result.counts ?? []).map(({ term, count }) => (result.counts?.length === 1 ? String(count) : `${term}: ${count}`)).join(", "))],
    ["CPQ path", `<code>${escapeHtml(result.location)}</code>`],
    ["Added", escapeHtml(result.added)],
    ["Modified", escapeHtml(result.modified)],
  ]);
  // A copy or a downloaded library can be edited already, with Open.
  const canCopy = result.onlyLocal === undefined && (local === null || local.kind === "allCode");
  const buttons = `<button type="button" data-copy="${index}" aria-label="${escapeHtml(`Copy BML of result ${index + 1}, ${result.name}`)}">Copy BML</button>${canCopy ? `<button type="button" data-edit="${index}" aria-label="${escapeHtml(`Edit in Open Workspace: result ${index + 1}, ${result.name}`)}">Edit in Open Workspace</button>` : ""}`;
  const shown = local?.isSame === false ? `<p class="soft">The code of the CPQ server:</p>` : "";
  return part(`${index + 1}. ${shownNameOf(result.name, result.segments)}`, `${found}${versionsHtml(result, index, local)}${shown}<pre>${codeHtml(result.code, matcher.ranges(result.code))}</pre>`, buttons);
}

/** The code of the selected results. */
export function blocksHtml(search: BmlSearch, rows: readonly ResultRow[], view: TableView, versionOf: VersionOf): string {
  const chosen = chosenRows(rows, view);
  if (search.results.length === 0) return "";
  const shown = chosen.slice(0, SHOWN_LIMIT);
  const more = chosen.length <= SHOWN_LIMIT ? "" : note(`<strong>The first ${SHOWN_LIMIT} of ${counted(chosen.length, "selected script")} are shown.</strong> Select fewer in the table to see the others. Ctrl+F finds only what is on this page.`, "warning");
  const matcher = matcherOf(search);
  const blocks = shown.map(({ index }) => block(search.results[index], index, versionOf(search.results[index]), matcher)).join("");
  return `${more}${blocks === "" ? "<p>No script is selected.</p>" : blocks}`;
}

function resultsHtml({ search, rows, view, versionOf }: BmlSearchHtmlInput & { search: BmlSearch }): string {
  const { results, hidden, text, newestFirst } = search;
  const hiddenNote = hidden === 0 ? "" : `<p class="soft">${counted(hidden, "result")} in commerce processes that are not selected ${hidden === 1 ? "is" : "are"} hidden. To see ${hidden === 1 ? "it" : "them"}, tick the process in <strong>BML: Manage Customer Environments</strong>.</p>`;
  const onlyLocal = results.filter((result) => result.onlyLocal !== undefined).length;
  const local = onlyLocal === 0 ? "" : ` ${onlyLocal.toLocaleString("en-US")} of them only on this computer, at the end.`;
  const about = `<p role="status"><strong>${counted(results.length, "script")}</strong> found for <code>${escapeHtml(text)}</code>, the ${newestFirst ? "newest" : "oldest"} first.${local} Press Ctrl+F to find a text on this page.</p>${hiddenNote}`;
  if (results.length === 0) return lead(about);
  return `${lead(about)}${part("Results", `${filtersHtml(rows, view)}<div id="table">${tableHtml(search, rows, view, versionOf)}</div>`)}<div id="results">${blocksHtml(search, rows, view, versionOf)}</div>`;
}

export function bmlSearchHtml(input: BmlSearchHtmlInput): string {
  const { query, search, state, place, nonce, cspSource } = input;
  const failed = state.kind === "failed" ? `<div role="alert">${note(`<strong>BML Search failed.</strong> ${escapeHtml(state.message)}`, "error")}</div>` : "";
  const found = search === null || state.kind !== "ready" ? "" : resultsHtml({ ...input, search });
  const body = `${formHtml(query, state.kind === "searching")}${failed}${found}`;
  return page({ help: HELP.search, band: { title: "BML Search", place }, body, wide: true, script: SCRIPT, nonce, cspSource });
}
