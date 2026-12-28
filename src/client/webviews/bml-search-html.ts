// The BML Search page: the keywords to look for, a table with one row per script found, and the code of the selected ones.
// The panel owns the state. It sends the table or the results again after a change, so the rest of the page stays as it is.

import { shownNameOf } from "../../shared/all-code-tree.ts";
import { linesAbout, LOCAL_VERSION_WORDS, NOT_CERTAIN } from "../../shared/bml-search.ts";
import type { BmlSearch, BmlSearchQuery, BmlSearchResult, LocalVersion } from "../../shared/bml-search.ts";
import { counted } from "../../shared/counted.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { previewOf } from "../../shared/search-preview.ts";
import { categoryText, chosenRows, detailsOf, FILTER_WORDS, LIST_FILTERS, SHOWN_LIMIT, valuesOf, visibleRows } from "../../shared/search-table.ts";
import type { ListFilter, ResultRow, SortColumn, TableView } from "../../shared/search-table.ts";
import { matcherOf } from "../../shared/search-terms.ts";
import type { SearchMatcher } from "../../shared/search-terms.ts";
import { HELP } from "../../shared/guides.ts";
import { MAX_NAME, MAX_PAIRS } from "../../shared/saved-searches.ts";
import type { SavedSearch, SearchDraft } from "../../shared/saved-searches.ts";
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
  saved: SavedPartInput;
  nonce: string;
  cspSource: string;
}

export interface SavedPartInput {
  /** The saved searches of the customer. */
  searches: readonly Pick<SavedSearch, "id" | "name">[];
  /** The one that is open, or null for a search that is not saved. */
  openId: string | null;
  draft: SearchDraft;
  /** The user also saves which results are selected. */
  remember: boolean;
  isDirty: boolean;
  /** The setting allows the two AI buttons. */
  hasAi: boolean;
  /** Filters of the saved search that these results do not have. */
  unused: readonly { filter: ListFilter; value: string }[];
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const form = document.querySelector('form');
const field = (id) => document.getElementById(id);
const BOXES = ['matchCase', 'wholeWord', 'ignoreComments', 'newestFirst', 'alsoLocal'];
const draft = () => {
  const message = { type: 'draft', remember: field('remember').checked };
  for (const id of ['all', 'any', 'none', 'nameAll', 'nameAny', 'nameNone', 'name', 'description', 'callToAction']) message[id] = field(id).value;
  for (const box of BOXES) message[box] = field(box).checked;
  message.pairs = Array.from(document.querySelectorAll('[data-pair]')).map((pair) => ({ from: pair.querySelector('[data-from]').value, to: pair.querySelector('[data-to]').value }));
  return message;
};
// Which panels the user opened, for as long as the page shows the same saved search. A new search loads the page again.
const after = field('after');
const kept = vscode.getState();
const folds = kept?.openId === after.dataset.open ? kept.folds : {};
const keepFolds = () => vscode.setState({ openId: after.dataset.open, folds });
for (const fold of document.querySelectorAll('[data-fold]')) if (folds[fold.dataset.fold]) fold.open = true;
keepFolds();
document.addEventListener('click', (event) => {
  const fold = event.target.closest('summary')?.closest('[data-fold]');
  if (!fold) return;
  folds[fold.dataset.fold] = !fold.open;
  keepFolds();
});
const sayCall = () => { field('callState').hidden = field('callToAction').value.trim() === ''; };
document.addEventListener('input', (event) => {
  if (event.target.id === 'callToAction') sayCall();
  if (event.target.closest('form, #saved, #request') && event.target.id !== 'savedList') vscode.postMessage(draft());
});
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
  if (event.target.id === 'savedList') { vscode.postMessage({ type: 'openSaved', id: event.target.value }); return; }
  const { tick, filter } = event.target.dataset ?? {};
  if (tick) { vscode.postMessage({ type: 'tick', index: Number(tick), isOn: event.target.checked }); sayCount(); }
  if (filter) {
    const filters = {};
    for (const input of document.querySelectorAll('[data-filter]')) filters[input.dataset.filter] = input.type === 'checkbox' ? input.checked : input.value;
    vscode.postMessage({ type: 'filter', filters });
  }
});
document.addEventListener('click', (event) => {
  const { action } = event.target.closest('button')?.dataset ?? {};
  if (action === 'addPair') {
    const pairs = document.querySelectorAll('[data-pair]');
    const next = pairs[pairs.length - 1].cloneNode(true);
    for (const input of next.querySelectorAll('input')) input.value = '';
    pairs[pairs.length - 1].after(next);
    next.querySelector('input').focus();
    event.target.closest('button').disabled = pairs.length + 1 >= ${MAX_PAIRS};
  } else if (action) { vscode.postMessage(draft()); vscode.postMessage({ type: action }); }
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
  if (data.type === 'dirty') field('dirty').textContent = data.text;
  if (data.type === 'saved') {
    for (const id of ['pick', 'saveLine', 'saved', 'unused']) field(id).innerHTML = data.parts[id];
    after.dataset.open = data.openId ?? '';
    field('request').hidden = data.openId === null;
    keepFolds();
  }
  if (data.type === 'suggestion') { field('suggestion').innerHTML = data.html; document.querySelectorAll('[data-ai]').forEach((button) => { button.disabled = data.isBusy; }); }
  if (data.type === 'callToAction') { field('callToAction').value = data.text; sayCall(); field('callToAction').focus(); }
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

/** A closed panel; the page script remembers by `id` whether the user opened it. */
const fold = (id: string, line: string, content: string, attributes = ""): string => `<details class="fold" data-fold="${id}"${attributes}><summary>${line}</summary>${content}</details>`;

function formHtml(query: BmlSearchQuery, isSearching: boolean): string {
  const keywords = (id: string, label: string, help: string, values: readonly string[] = []): string =>
    `<label class="field">${label}<textarea id="${id}" class="short" rows="2" autocomplete="off" spellcheck="false">${escapeHtml(values.join("\n"))}</textarea><span class="soft">${help}</span></label>`;
  const box = (id: "matchCase" | "wholeWord" | "ignoreComments" | "newestFirst" | "alsoLocal", label: string): string => `<label class="choice"><input type="checkbox" id="${id}"${query[id] === true ? " checked" : ""}> ${label}</label>`;
  // A name that is searched for must never be out of sight.
  const hasNames = Object.values(query.names ?? {}).some((texts) => texts.length > 0);
  return `<form><p class="soft">One keyword per line. Enter starts the search, Shift+Enter adds a line. The CPQ server is searched; your own files only when you tick that option.</p>
<div class="fields">${keywords("all", "Contains all of", "Every keyword is in the script", query.all)}${keywords("any", "Contains any of", "At least one keyword is in the script", query.any)}${keywords("none", "Does not contain", "None of these is in the script", query.none)}</div>
${fold("names", "Search by script name", `<p class="soft">These boxes look at the name of the script, for a configuration rule with its type before it. Capital letters do not count. Without a keyword above, every script is fetched from CPQ first, which takes longer.</p>
<div class="fields">${keywords("nameAll", "Name contains all of", "Every text is in the name", query.names?.all)}${keywords("nameAny", "Name contains any of", "At least one text is in the name", query.names?.any)}${keywords("nameNone", "Name does not contain", "None of these is in the name", query.names?.none)}</div>`, hasNames ? " open" : "")}
<div class="bar"><button type="submit" class="primary"${isSearching ? " disabled" : ""}>${isSearching ? "Searching..." : "Search"}</button>${box("matchCase", "Match case")}${box("wholeWord", "Whole word")}${box("ignoreComments", "Ignore comments")}${box("newestFirst", "Newest first")}${box("alsoLocal", "Also search this computer")}</div></form>`;
}

export const dirtyText = ({ openId, isDirty }: Pick<SavedPartInput, "openId" | "isDirty">): string => (openId === null ? "Not saved" : isDirty ? "Unsaved changes" : "Saved");

/** What shows the saved searches, by the ID of its place on the page. Drawn again after a change of the saved searches. */
export function savedParts(input: SavedPartInput): Record<"pick" | "saveLine" | "saved" | "unused", string> {
  const { searches, openId, draft, remember, unused } = input;
  const isNew = openId === null;
  const options = searches.map(({ id, name }) => `<option value="${escapeHtml(id)}"${id === openId ? " selected" : ""}>${escapeHtml(name)}</option>`).join("");
  const button = (action: string, label: string, isOff = false, kind = ""): string => `<button type="button"${kind === "" ? "" : ` class="${kind}"`} data-action="${action}"${isOff ? " disabled" : ""}>${label}</button>`;
  const missing = unused.map(({ filter, value }) => `${FILTER_WORDS[filter]} <strong>${escapeHtml(value)}</strong>`).join(", ");
  const warning = unused.length === 0 ? "" : note(`<p>Not used here, because no result has it: ${missing}. It stays in the saved search.</p>${button("forgetFilters", "Remove from This Search")}`, "warning");
  const opened = searches.find(({ id }) => id === openId);
  const list = searches.length === 0 ? "" : `<label>Saved searches <select id="savedList"><option value="">New search</option>${options}</select></label>`;
  return {
    pick: `<div class="pick">${list}${button("import", searches.length === 0 ? "Import Saved Search..." : "Import...")}</div>`,
    saveLine: `${opened === undefined ? "Save this search" : `Saved search: <strong>${escapeHtml(opened.name)}</strong>`} · <span class="soft" id="dirty" role="status">${dirtyText(input)}</span>`,
    unused: warning,
    saved: `<div class="fields"><label class="field">Name<input id="name" type="text" maxlength="${MAX_NAME}" autocomplete="off" value="${escapeHtml(draft.name)}"></label>
<label class="field">Description<textarea id="description" class="short" rows="2">${escapeHtml(draft.description)}</textarea></label></div>
<label class="choice"><input type="checkbox" id="remember"${remember ? " checked" : ""}> Also remember which results I selected</label>
<div class="bar">${button("save", "Save")}${button("saveAs", "Save As...", isNew)}${button("export", "Export...", isNew)}</div>${isNew ? `<p class="soft">Save the search first to make a copy of it, to export it or to make a document of its results.</p>` : ""}`,
  };
}

/** The text of the AI beside the user's own, which does not change until the user takes it. */
export function suggestionHtml(state: { kind: "none" } | { kind: "busy" } | { kind: "ready"; text: string }): string {
  if (state.kind === "none") return "";
  if (state.kind === "busy") return `<p class="soft" role="status">The AI model is writing...</p>`;
  return note(`<p><strong>Suggestion</strong></p><pre>${escapeHtml(state.text)}</pre><div class="bar"><button type="button" data-action="useSuggestion">Use This</button><button type="button" data-action="dropSuggestion">Keep Mine</button></div>`);
}

function requestHtml({ draft, hasAi }: SavedPartInput, hasResults: boolean): string {
  const pairs = [...draft.pairs, ...(draft.pairs.length < MAX_PAIRS ? [{ from: "", to: "" }] : [])];
  const rows = pairs.map(({ from, to }) => `<div class="fields" data-pair><label class="field">Replace<input type="text" data-from autocomplete="off" spellcheck="false" value="${escapeHtml(from)}"></label><label class="field">With<input type="text" data-to autocomplete="off" spellcheck="false" value="${escapeHtml(to)}"></label></div>`).join("");
  const ai = hasAi ? `<div class="bar"><button type="button" data-ai data-action="improve">Improve with AI</button><button type="button" data-ai data-action="generate">Generate with AI</button><span class="soft">The AI gets what you typed on this page, and the number and types of the results. It gets no code or script names from the results.</span></div><div id="suggestion"></div>` : `<div id="suggestion"></div>`;
  return `<label class="field">Call to action<textarea id="callToAction" rows="4" aria-describedby="callHelp">${escapeHtml(draft.callToAction)}</textarea><span class="soft" id="callHelp">What the developer has to do with these scripts. It is at the top of the document.</span></label>${ai}
<p class="soft">Optional: texts to replace. The document then shows each line now and as suggested. No script changes.</p>${rows}
<div class="bar"><button type="button" data-action="addPair"${pairs.length >= MAX_PAIRS ? " disabled" : ""}>Add Another</button><span class="soft">Up to ${MAX_PAIRS}.</span></div>
<div class="bar"><button type="button" class="primary" data-action="createDocument"${hasResults ? "" : " disabled"}>Create Document...</button><span class="soft">${hasResults ? "With the selected results, as Markdown or PDF. The file holds customer code, and the protection against AI reading it does not cover it." : "There are no results, so there is nothing to put in a document."}</span></div>`;
}

/** The panels above the results. They are closed until the user opens one, and always on the page, because the draft is read from them. */
function foldsHtml(saved: SavedPartInput, hasResults: boolean, isShown: boolean): string {
  const { saveLine, saved: form, unused } = savedParts(saved);
  const call = ` <span class="soft" id="callState"${saved.draft.callToAction.trim() === "" ? " hidden" : ""}>· Has a call to action</span>`;
  return `<div id="after" data-open="${escapeHtml(saved.openId ?? "")}"${isShown ? "" : " hidden"}><div id="unused">${unused}</div>
${fold("save", `<span id="saveLine">${saveLine}</span>`, `<div id="saved">${form}</div>`)}
${fold("document", `Create document${call}`, requestHtml(saved, hasResults), ` id="request"${saved.openId === null ? " hidden" : ""}`)}</div>`;
}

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
    return `<tr><td><input type="checkbox" data-tick="${row.index}" aria-label="Select ${escapeHtml(row.name)}"${view.selected.has(row.index) ? " checked" : ""}></td><td title="${escapeHtml(row.fullName)}">${escapeHtml(row.name)}${view.fresh?.has(row.index) === true ? " <strong>New</strong>" : ""}</td>${cells.join("")}<td title="${escapeHtml(row.linesAbout)}">${row.lines.toLocaleString("en-US")}</td><td title="${escapeHtml(counts)}">${row.counts.length === 0 ? "" : row.occurrences.toLocaleString("en-US")}</td><td>${escapeHtml(row.modified)}</td><td><button type="button" data-preview="${row.index}" aria-expanded="${isOpen}" aria-label="${isOpen ? "Close the preview" : "Preview"} of ${escapeHtml(row.name)}">${isOpen ? "Close" : "Preview"}</button></td></tr>${isOpen ? previewHtml(search, row.index, versionOf) : ""}`;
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

function resultsHtml({ search, rows, view, versionOf, saved }: BmlSearchHtmlInput & { search: BmlSearch }): string {
  const { results, hidden, text, newestFirst } = search;
  const hiddenNote = hidden === 0 ? "" : `<p class="soft">${counted(hidden, "result")} in commerce processes that are not selected ${hidden === 1 ? "is" : "are"} hidden. To see ${hidden === 1 ? "it" : "them"}, tick the process in <strong>BML: Manage Customer Environments</strong>.</p>`;
  const onlyLocal = results.filter((result) => result.onlyLocal !== undefined).length;
  const local = onlyLocal === 0 ? "" : ` ${onlyLocal.toLocaleString("en-US")} of them only on this computer, at the end.`;
  const about = `<p role="status"><strong>${counted(results.length, "script")}</strong> found for <code>${escapeHtml(text)}</code>, the ${newestFirst ? "newest" : "oldest"} first.${local} Press Ctrl+F to find a text on this page.</p>${hiddenNote}`;
  const folds = foldsHtml(saved, results.length > 0, true);
  if (results.length === 0) return `${lead(about)}${folds}`;
  return `${lead(about)}${folds}${part("Results", `${filtersHtml(rows, view)}<div id="table">${tableHtml(search, rows, view, versionOf)}</div>`)}<div id="results">${blocksHtml(search, rows, view, versionOf)}</div>`;
}

export function bmlSearchHtml(input: BmlSearchHtmlInput): string {
  const { query, search, state, place, nonce, cspSource } = input;
  const failed = state.kind === "failed" ? `<div role="alert">${note(`<strong>BML Search failed.</strong> ${escapeHtml(state.message)}`, "error")}</div>` : "";
  // A saved search can be changed and saved also when CPQ did not answer.
  const found = search === null || state.kind !== "ready" ? foldsHtml(input.saved, false, state.kind !== "searching" && input.saved.openId !== null) : resultsHtml({ ...input, search });
  const body = `<div id="pick">${savedParts(input.saved).pick}</div>${formHtml(query, state.kind === "searching")}${failed}${found}`;
  return page({ help: HELP.search, band: { title: "BML Search", place }, body, wide: true, script: SCRIPT, nonce, cspSource });
}
