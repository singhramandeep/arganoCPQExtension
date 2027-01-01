// The pieces that the pages are built of: tables that can be sorted, choices as buttons, side panels.

import { html, type Html } from "./html.ts";

export const option = (value: string, label: string, chosen: string): Html => html`<option value="${value}"${value === chosen && html` selected`}>${label}</option>`;

export const button = (label: string, does: string, data: Readonly<Record<string, string>> = {}, look = "btn"): Html =>
  html`<button type="button" class="${look}" data-do="${does}"${Object.entries(data).map(([name, value]) => html` data-${name}="${value}"`)}>${label}</button>`;

export interface TableState { sort: string; isUp: boolean; hidden: readonly string[] }
export interface Column<T> {
  id: string;
  name: string;
  cell: (row: T) => Html | string | number;
  /** Without it the column cannot be sorted. */
  sort?: (row: T) => string | number;
  isNumber?: true;
  /** Stays in the table; the others can be hidden. */
  isFixed?: true;
}

const compare = (a: string | number, b: string | number): number => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)));

/** A table that is sorted by a click on a heading, with a choice of columns. */
export function sortable<T>(id: string, columns: readonly Column<T>[], rows: readonly T[], { sort, isUp, hidden }: TableState, empty: string, openMenu: string | null): { menu: Html; table: Html } {
  const shown = columns.filter((column) => column.isFixed === true || !hidden.includes(column.id));
  const by = columns.find((column) => column.id === sort)?.sort;
  const sorted = by === undefined ? rows : [...rows].sort((a, b) => compare(by(a), by(b)) * (isUp ? 1 : -1));
  const head = shown.map((column) => html`<th scope="col" class="${column.isNumber ? "n" : ""}"${column.sort !== undefined && html` aria-sort="${sort !== column.id ? "none" : isUp ? "ascending" : "descending"}"`}>${column.sort === undefined ? column.name : html`<button type="button" id="sort-${id}-${column.id}" data-do="sort" data-table="${id}" data-column="${column.id}">${column.name}${sort === column.id ? (isUp ? " ▲" : " ▼") : ""}</button>`}</th>`);
  const body = sorted.map((row) => html`<tr>${shown.map((column) => html`<td class="${column.isNumber ? "n" : ""}">${column.cell(row)}</td>`)}</tr>`);
  const menu = html`<details class="columns"${openMenu === id && html` open`}><summary>Columns</summary><div>${columns.filter(({ isFixed }) => isFixed !== true).map((column) => html`<label><input type="checkbox" id="column-${id}-${column.id}" data-table="${id}" data-column="${column.id}"${!hidden.includes(column.id) && html` checked`}>${column.name}</label>`)}</div></details>`;
  return { menu, table: rows.length === 0 ? html`<p class="soft">${empty}</p>` : html`<div class="scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>` };
}

export const table = (columns: readonly string[], rows: readonly Html[], empty: string): Html =>
  rows.length === 0 ? html`<p class="soft">${empty}</p>` : html`<div class="scroll"><table><thead><tr>${columns.map((column) => html`<th scope="col">${column}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`;
export const row = (...cells: (string | number | Html)[]): Html => html`<tr>${cells.map((one) => html`<td>${one}</td>`)}</tr>`;

export interface Choice { value: string; label: string; text?: string }
/** One of a few, each with its meaning. */
export const choices = (name: string, title: string, options: readonly Choice[], chosen: string): Html =>
  html`<fieldset class="levels"><legend>${title}</legend>${options.map(({ value, label, text }) => html`<label><input type="radio" name="${name}" value="${value}"${value === chosen && html` checked`}><b>${label}</b>${text !== undefined && html`<span class="soft small">${text}</span>`}</label>`)}</fieldset>`;
/** Two or three words beside a name. */
export const segment = (name: string, title: string, options: readonly Choice[], chosen: string): Html =>
  html`<div class="feature"><span>${title}</span><span class="seg" role="radiogroup" aria-label="${title}">${options.map(({ value, label }) => html`<label><input type="radio" name="${name}" value="${value}"${value === chosen && html` checked`}>${label}</label>`)}</span></div>`;

export const field = (label: string, input: Html, about = ""): Html => html`<label class="field"><span>${label}</span>${input}${about !== "" && html`<span class="soft small">${about}</span>`}</label>`;

/** A form at the right side. `form` is the name that main.ts knows, `data` belongs to it. */
export const sidePanel = (title: string, about: string, form: string, data: Readonly<Record<string, string>>, body: Html, save: string, more: Html = html``): Html =>
  html`<aside id="panel" role="dialog" aria-label="${title}"><form data-form="${form}"${Object.entries(data).map(([name, value]) => html` data-${name}="${value}"`)}><header><div><h2>${title}</h2><p class="soft">${about}</p></div><button type="button" class="x" data-do="closePanel" aria-label="Close">×</button></header><div class="body">${body}<p class="problem" role="alert"></p></div><footer><button class="btn main">${save}</button><button type="button" class="btn" data-do="closePanel">Cancel</button>${more}</footer></form></aside>`;
