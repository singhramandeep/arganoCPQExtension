// The CPQ Tasks page: what to ask CPQ for, a table with one row per task, and the details and files of one task below its row.
// The panel owns the state and sends the parts that change, so the form and the filters stay as the user left them.

import { counted } from "../../shared/counted.ts";
import { isFinished, shortTime, taskTimeText } from "../../shared/cpq-tasks.ts";
import type { CpqTaskFile } from "../../shared/cpq-tasks.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { elapsedText } from "../../shared/elapsed.ts";
import { HELP } from "../../shared/guides.ts";
import { canCopy, SHOW_LIMIT, sizeText, textOf } from "../../shared/task-files.ts";
import type { TaskFileContent, TaskFilePart } from "../../shared/task-files.ts";
import { canCancel, canDelete, categoryChoices, CRITERIA, isOpen, OUTCOME_WORDS, taskDuration, taskKey, visibleTasks } from "../../shared/task-table.ts";
import type { TaskColumn, TaskList, TaskRecord, TaskView } from "../../shared/task-table.ts";
import { READ_ONLY_TASKS } from "../../shared/read-only.ts";
import { escapeHtml, facts, note, page, part } from "./html.ts";

/** Above this the page would become slow. The filters still look at every task. */
export const TASK_ROWS_LIMIT = 500;
const FILES_SHOWN = 200;

export interface TasksPageState {
  list: TaskList | undefined;
  /** The tasks of the last search, newest first. */
  records: readonly TaskRecord[];
  view: TaskView;
  /** What is going on; empty when nothing is. */
  busy: string;
  problem: string;
  /** The list was fetched since this page opened. */
  isFresh: boolean;
  updates: "off" | "on" | "stopped";
  mayChange: boolean;
  /** The mode of the environment is why tasks cannot be changed. */
  isReadOnly: boolean;
  isProduction: boolean;
  cacheBytes: number;
  isWatched: (key: string) => boolean;
  /** When CPQ sent a file that is in the cache, or null. */
  cachedAt: (key: string, name: string) => number | null;
  /** Files whose content is known on this page, by `fileKey`. */
  contents: ReadonlyMap<string, TaskFileContent>;
  /** Files whose text is shown, by `partKey`. */
  shownParts: ReadonlySet<string>;
  now: number;
}

export const fileKey = (key: string, name: string): string => JSON.stringify([key, name]);

export const partKey = (key: string, name: string, index: number): string => JSON.stringify([key, name, index]);

const SCRIPT = `
const vscode = acquireVsCodeApi();
const field = (id) => document.getElementById(id);
const sendFilters = () => {
  const filters = {};
  for (const input of document.querySelectorAll('[data-filter]')) filters[input.dataset.filter] = input.type === 'checkbox' ? input.checked : input.value;
  vscode.postMessage({ type: 'filter', filters });
};
const categoryBoxes = () => Array.from(document.querySelectorAll('[data-criterion]'));
// All, or only the ticked ones. With nothing ticked it is all again.
field('criteria').addEventListener('change', ({ target }) => {
  const all = field('allCategories');
  if (target === all && all.checked) for (const box of categoryBoxes()) box.checked = false;
  else all.checked = !categoryBoxes().some((box) => box.checked);
});
field('criteria').addEventListener('submit', (event) => {
  event.preventDefault();
  const boxes = categoryBoxes().filter((box) => field('allCategories').checked || box.checked);
  const criteria = boxes.map((box) => box.dataset.criterion);
  vscode.postMessage({ type: 'search', criteria });
});
let typing;
document.addEventListener('input', (event) => {
  if (event.target.dataset?.filter !== 'text') return;
  clearTimeout(typing);
  typing = setTimeout(sendFilters, 250);
});
document.addEventListener('change', (event) => {
  const { tick, filter } = event.target.dataset ?? {};
  if (tick) vscode.postMessage({ type: 'tick', key: tick, isOn: event.target.checked });
  if (filter && filter !== 'text') sendFilters();
});
document.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-act]');
  if (!button) return;
  const { act, key, name, part, column } = button.dataset;
  vscode.postMessage({ type: act, key, name, part: part === undefined ? undefined : Number(part), column });
});
window.addEventListener('message', ({ data }) => {
  if (data.type === 'draw') {
    const { act, key, name, part, column } = document.activeElement?.dataset ?? {};
    const texts = () => Array.from(document.querySelectorAll('pre[data-text]'));
    const scrolled = new Map(texts().map((text) => [text.dataset.text, text.scrollTop]));
    for (const id of ['status', 'table', 'remove']) field(id).innerHTML = data[id];
    for (const text of texts()) text.scrollTop = scrolled.get(text.dataset.text) ?? 0;
    field('search').disabled = data.isBusy;
    const category = document.querySelector('[data-filter="category"]');
    const chosen = category.value;
    category.innerHTML = data.categories;
    category.value = chosen;
    // The button that had the keyboard is drawn again.
    if (act) Array.from(document.querySelectorAll('button[data-act]')).find((b) => b.dataset.act === act && b.dataset.key === key && b.dataset.name === name && b.dataset.part === part && b.dataset.column === column)?.focus();
  }
  if (data.type === 'show') document.querySelector('[data-row="' + data.key + '"]')?.scrollIntoView({ block: 'center' });
  if (data.type === 'clearFilters') for (const input of document.querySelectorAll('[data-filter]')) { if (input.type === 'checkbox') input.checked = false; else input.value = ''; }
});
vscode.postMessage({ type: 'ready' });
`;

interface Target {
  key?: string;
  name?: string;
  part?: number;
  column?: string;
}

function button(act: string, label: string, target: Target = {}, more = ""): string {
  const data = Object.entries(target).filter(([, value]) => value !== undefined).map(([name, value]) => ` data-${name}="${escapeHtml(String(value))}"`).join("");
  return `<button type="button" data-act="${act}"${data}${more === "" ? "" : ` ${more}`}>${escapeHtml(label)}</button>`;
}

const tag = (text: string): string => `<span class="tag">${escapeHtml(text)}</span>`;

export function statusHtml({ list, busy, problem, isFresh, updates, cacheBytes, now }: TasksPageState): string {
  const parts: string[] = [];
  if (busy !== "") parts.push(`<p role="status">${escapeHtml(busy)}</p>`);
  if (problem !== "") parts.push(note(`<strong>${escapeHtml(problem)}</strong>`, "error"));
  if (list !== undefined) {
    const at = shortTime(list.fetchedAt, now);
    const actions = [
      button("refresh", "Refresh", {}, busy === "" ? "" : "disabled"),
      updates === "on" ? button("stopUpdates", "Stop Updating") : updates === "stopped" ? button("startUpdates", "Update Running Tasks") : "",
      button("clearCache", "Clear Cache", {}, cacheBytes === 0 ? "disabled" : ""),
    ];
    const words = updates === "on" ? "Running tasks are read again every 15 seconds." : "";
    parts.push(`<div class="head"><div>${isFresh ? `Fetched ${escapeHtml(at)}` : `${tag("From cache")} fetched ${escapeHtml(at)}`}. <span class="soft">${words} Cache: ${sizeText(cacheBytes)}.</span></div><div class="bar">${actions.join("")}</div></div>`);
    parts.push(...list.problems.map((text) => note(`<strong>Not complete.</strong> ${escapeHtml(text)}`, "warning")));
  }
  return parts.join("");
}

const COLUMN_WORDS: Readonly<Record<TaskColumn, string>> = { id: "ID", name: "Name", category: "Category", status: "Status", created: "Created", changed: "Last changed", duration: "Duration", files: "Files" };

/** The text below the row of its file. */
function shownText(id: string, file: TaskFilePart): string {
  const cut = file.data.byteLength > SHOW_LIMIT ? `<p class="soft">The first ${sizeText(SHOW_LIMIT)} of ${sizeText(file.data.byteLength)}. <strong>Open in Tab</strong> shows everything.</p>` : "";
  return `<li>${cut}<pre class="file" tabindex="0" data-text="${escapeHtml(id)}">${file.data.byteLength === 0 ? "The file is empty." : escapeHtml(textOf(file.data.subarray(0, SHOW_LIMIT)))}</pre></li>`;
}

function partButtons(key: string, name: string, index: number, file: TaskFilePart, isShown: boolean): string {
  const target = { key, name, part: index };
  const tooLarge = file.isText && !canCopy(file);
  return `${file.isText ? button("showFile", isShown ? "Hide" : "Show", target) + button("openFile", "Open in Tab", target) + button("copyFile", "Copy Content", target, tooLarge ? "disabled" : "") : ""}${button("downloadFile", "Download", target)}${tooLarge ? `<span class="soft">Too large to copy</span>` : ""}`;
}

/** Before the content is known every button is there, and the click reads it. */
function fileHtml(key: string, file: CpqTaskFile, content: TaskFileContent | undefined, cachedAt: number | null, now: number, shownParts: ReadonlySet<string>): string {
  const { name } = file;
  const about = `<strong>${escapeHtml(name)}</strong> <span class="soft">${escapeHtml(file.type)}</span> ${cachedAt === null ? "" : tag(`Cached ${shortTime(cachedAt, now)}`)}`;
  const zip = content?.isZip === true ? button("downloadZip", "Download Zip", { key, name }) : "";
  const buttonsOf = (index: number, one: TaskFilePart): string => partButtons(key, name, index, one, shownParts.has(partKey(key, name, index)));
  const textBelow = (index: number, one: TaskFilePart): string => (shownParts.has(partKey(key, name, index)) ? shownText(partKey(key, name, index), one) : "");
  const row = (text: string, buttons: string): string => `<li class="head"><div>${text}</div><div class="bar">${buttons}</div></li>`;
  if (content === undefined) return row(about, button("showFile", "Show", { key, name }) + button("openFile", "Open in Tab", { key, name }) + button("copyFile", "Copy Content", { key, name }) + button("downloadFile", "Download", { key, name }));
  if (!content.isZip) return row(`${about} <span class="soft">${sizeText(content.parts[0].data.byteLength)}</span>`, buttonsOf(0, content.parts[0])) + textBelow(0, content.parts[0]);
  if (content.parts.length === 0) return row(`${about} <span class="soft">The files in this zip cannot be shown.</span>`, zip);
  if (content.parts.length === 1) return row(`${about}<br>${escapeHtml(content.parts[0].name)} <span class="soft">${sizeText(content.parts[0].data.byteLength)}</span>`, buttonsOf(0, content.parts[0]) + zip) + textBelow(0, content.parts[0]);
  const inside = content.parts.slice(0, FILES_SHOWN).map((one, i) => row(`${escapeHtml(one.name)} <span class="soft">${sizeText(one.data.byteLength)}</span>`, buttonsOf(i, one)) + textBelow(i, one));
  const more = content.parts.length > FILES_SHOWN ? `<li class="soft">${content.parts.length - FILES_SHOWN} more files are in the zip.</li>` : "";
  return row(`${about} <span class="soft">${counted(content.parts.length, "file")}</span>`, zip) + inside.join("") + more;
}

function detailsHtml(record: TaskRecord, state: TasksPageState): string {
  const { task, detailsAt, goneAt } = record;
  const key = taskKey(task);
  const { now, contents, shownParts, cachedAt, mayChange, isWatched, busy } = state;
  const time = (value: string | null): string => escapeHtml(taskTimeText(value, now));
  const actions = [
    goneAt === null ? button("refreshTask", "Refresh", { key }, busy === "" ? "" : "disabled") : "",
    isOpen(record) || isWatched(key) ? (isWatched(key) ? button("unwatch", "Stop Watching", { key }) : button("watch", "Watch", { key })) : "",
    mayChange && canCancel(record) ? button("cancel", "Cancel Task", { key }) : "",
  ].join("");
  const parts = task.parts.map((one) => {
    const log = one.log.length === 0 ? "" : `<details><summary>${counted(one.log.length, "log message")}</summary><pre>${escapeHtml(one.log.join("\n"))}</pre></details>`;
    return `<li><strong>${escapeHtml(one.label)}</strong> ${escapeHtml([one.status, taskTimeText(one.date, now), one.message].filter((text) => text !== "").join(" · "))}${log}</li>`;
  });
  const files = task.files.map((file) => fileHtml(key, file, contents.get(fileKey(key, file.name)), cachedAt(key, file.name), now, shownParts));
  const noFiles = isFinished(task) ? "CPQ lists no files for this task." : "This task has not ended. Files may appear when it ends.";
  return [
    `<div class="head"><div>${detailsAt === null ? "" : tag(`Cached ${shortTime(detailsAt, now)}`)}${goneAt === null ? "" : `${tag("No longer on CPQ")} <span class="soft">This is what the cache still has.</span>`}</div><div class="bar">${actions}</div></div>`,
    facts([["Status", escapeHtml(task.status)], ["Message", escapeHtml(task.message)], ["Created", time(task.added)], ["Started", time(task.started)], ["Last changed", time(task.ended)]]),
    parts.length === 0 ? "" : `<h3>Parts</h3><ul class="rows">${parts.join("")}</ul>`,
    `<h3>Files</h3>${task.filesNote === undefined ? "" : `<p>${escapeHtml(task.filesNote)}</p>`}${files.length === 0 ? (task.filesNote === undefined ? `<p class="soft">${noFiles}</p>` : "") : `<ul class="rows">${files.join("")}</ul>`}`,
  ].join("");
}

export function tasksTableHtml(state: TasksPageState): string {
  const { list, records, view, mayChange, now } = state;
  if (list === undefined) return `<p class="soft">Select <strong>Search</strong> to read the tasks of this CPQ site.</p>`;
  if (records.length === 0) return `<p>CPQ has no tasks for this search.</p>`;
  const visible = visibleTasks(records, view);
  const left = CRITERIA.find(({ key }) => key === view.filters.category && !list.criteria.includes(key));
  if (left !== undefined) return `<p>The last search did not ask for ${left.label}. Tick it under <strong>Search</strong> and select <strong>Search</strong>.</p>`;
  const shown = visible.slice(0, TASK_ROWS_LIMIT);
  const columns = Object.keys(COLUMN_WORDS) as TaskColumn[];
  const head = columns.map((column) => {
    const order = view.sort?.column === column ? (view.sort.isDown ? "descending" : "ascending") : "none";
    return `<th aria-sort="${order}"><button type="button" class="sort" data-act="sort" data-column="${column}">${COLUMN_WORDS[column]}${order === "none" ? "" : order === "ascending" ? " ▲" : " ▼"}</button></th>`;
  });
  const rows = shown.map((record) => {
    const { task, goneAt } = record;
    const key = taskKey(task);
    const isOn = view.open === key;
    const duration = taskDuration(task);
    const tick = canDelete(record) ? `<input type="checkbox" data-tick="${key}" aria-label="Select task ${task.id}"${view.selected.has(key) ? " checked" : ""}>` : "";
    const cells = [
      String(task.id),
      `<button type="button" class="sort" data-act="openTask" data-key="${key}" aria-expanded="${isOn}">${escapeHtml(task.name)}</button>`,
      escapeHtml(task.category),
      `${escapeHtml(task.status)}${goneAt === null ? "" : ` ${tag("No longer on CPQ")}`}${state.isWatched(key) ? ` ${tag("Watched")}` : ""}`,
      escapeHtml(taskTimeText(task.added, now)),
      escapeHtml(taskTimeText(task.ended, now)),
      duration === null ? "" : elapsedText(duration),
      task.files.length === 0 ? "" : String(task.files.length),
    ];
    const row = `<tr data-row="${key}">${mayChange ? `<td>${tick}</td>` : ""}${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
    return isOn ? `${row}<tr><td colspan="${cells.length + (mayChange ? 1 : 0)}">${detailsHtml(record, state)}</td></tr>` : row;
  });
  const hidden = records.length - visible.length;
  const words = [counted(visible.length, "task"), hidden === 0 ? "" : `${hidden} hidden by the filters`, visible.length > shown.length ? `the first ${shown.length} are shown` : ""].filter((text) => text !== "").join(", ");
  return `<p class="soft" role="status">${words}. Select a name for details and files.</p><div class="scroll"><table><thead><tr>${mayChange ? `<th><span class="soft">Delete</span></th>` : ""}${head.join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

export function removeHtml({ mayChange, isReadOnly, view, records }: TasksPageState): string {
  if (isReadOnly) return `<p class="soft">${READ_ONLY_TASKS}</p>`;
  if (!mayChange) return "";
  const count = records.filter((record) => view.selected.has(taskKey(record.task)) && canDelete(record)).length;
  return part("Remove", `<p>Deletes the ticked tasks on the CPQ server. This cannot be undone.</p><button type="button" class="danger" data-act="deleteTasks"${count === 0 ? " disabled" : ""}>Delete ${counted(count, "Task")}</button>`);
}

/** The chosen one stays in the list also when no task has it any more; otherwise the page would say All above a filtered table. */
export function categoryOptions(records: readonly TaskRecord[], chosen: string): string {
  const known = categoryChoices(records);
  const choices = chosen === "" || known.some(({ value }) => value === chosen) ? known : [...known, { value: chosen, label: chosen }];
  return `<option value="">All</option>${choices.map(({ value, label }) => `<option value="${escapeHtml(value)}"${value === chosen ? " selected" : ""}>${escapeHtml(label)}</option>`).join("")}`;
}

export interface TasksHtmlInput {
  place: EnvironmentPlace;
  criteria: readonly string[];
  view: TaskView;
  nonce: string;
  cspSource: string;
}

/** The frame; the parts that change are sent after the page says it is ready. */
export function tasksHtml({ place, criteria, view: { filters }, nonce, cspSource }: TasksHtmlInput): string {
  const isAll = criteria.length === CRITERIA.length;
  const boxes = [
    `<label class="choice"><input type="checkbox" id="allCategories"${isAll ? " checked" : ""}> All categories</label>`,
    ...CRITERIA.map(({ key, label }) => `<label class="choice"><input type="checkbox" data-criterion="${key}"${!isAll && criteria.includes(key) ? " checked" : ""}> ${label}</label>`),
  ].join("");
  const search = `<form id="criteria"><p>Search all categories, or tick only the ones you want. CPQ can choose tasks only by category. The filters below work on the tasks that were fetched.</p><div class="bar">${boxes}</div><p><button type="submit" class="primary" id="search">Search</button></p></form>`;
  const input = (key: string, label: string, type: string, value: string): string => `<div class="field"><label for="f-${key}">${label}</label><input type="${type}" id="f-${key}" data-filter="${key}" value="${escapeHtml(value)}"></div>`;
  const outcomes = Object.entries(OUTCOME_WORDS).map(([key, label]) => `<option value="${key}"${filters.outcome === key ? " selected" : ""}>${label}</option>`).join("");
  const filterFields = `<div class="fields">${input("text", "ID or name", "text", filters.text)}<div class="field"><label for="f-category">Category</label><select id="f-category" data-filter="category">${categoryOptions([], filters.category)}</select></div><div class="field"><label for="f-outcome">Status</label><select id="f-outcome" data-filter="outcome"><option value="">All</option>${outcomes}</select></div>${input("from", "Created from", "date", filters.from)}${input("to", "Created to", "date", filters.to)}</div><label class="choice"><input type="checkbox" data-filter="onlyWithFiles"${filters.onlyWithFiles ? " checked" : ""}> Has files</label>`;
  const production = place.type === "prod" ? note("<strong>Production.</strong> Files that you open here stay in memory only, and tasks cannot be cancelled or deleted.") : "";
  return page({
    band: { title: "CPQ Tasks", place },
    help: HELP.tasks,
    body: `${production}${part("Search", search)}${part("Tasks", `<div id="status"></div>${filterFields}<div id="table"></div>`)}<div id="remove"></div>`,
    script: SCRIPT,
    nonce,
    cspSource,
    wide: true,
  });
}
