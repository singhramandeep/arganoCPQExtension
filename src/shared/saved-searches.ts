// Saved searches: what a user entered on the BML Search page, with a name and a call to action. Never code or results.
// The same shape is stored in VS Code and written to the JSON file that users share. Pure.

import type { BmlSearchQuery } from "./bml-search.ts";
import { problemWith } from "./search-request.ts";
import type { NameTerms } from "./search-terms.ts";
import { LIST_FILTERS, NO_FILTERS, parseFilters, SORT_COLUMNS } from "./search-table.ts";
import type { ListFilter, ResultFilters, ResultRow, TableView } from "./search-table.ts";

/** One text to replace, as a suggestion in the document. An empty `to` removes the text. */
export interface ReplacePair {
  from: string;
  to: string;
}

export const MAX_PAIRS = 10;
export const MAX_NAME = 100;
const MAX_TEXT = 20_000;
const MAX_LIST = 200;
const MAX_PATHS = 20_000;

/** Paths of CPQ. `known` has every result at the time of saving, so that a later one can be shown as new. */
export interface SavedSelection {
  known: readonly string[];
  off: readonly string[];
}

export interface SearchDraft {
  name: string;
  description: string;
  callToAction: string;
  query: BmlSearchQuery;
  filters: ResultFilters;
  sort: TableView["sort"];
  pairs: readonly ReplacePair[];
  /** Null when the user did not ask to remember it. */
  selection: SavedSelection | null;
}

export interface SavedSearch extends SearchDraft {
  id: string;
}

type Raw = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: unknown, max = MAX_TEXT): string => (typeof value === "string" ? value.slice(0, max) : "");
const listOf = (value: unknown, max = MAX_LIST): string[] => (Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && item !== ""))].slice(0, max) : []);

/** On one line, because it is a row in the Explorer. */
export const cleanName = (name: unknown): string => textOf(name, 1000).replace(/\s+/g, " ").trim().slice(0, MAX_NAME);

/** Pairs without a text to look for are left out. Spaces count, because they can be part of the text. */
export function parsePairs(raw: unknown): ReplacePair[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map(({ from, to }) => ({ from: textOf(from, 1000), to: textOf(to, 1000) })).filter(({ from }) => from !== "").slice(0, MAX_PAIRS);
}

export function parseQuery(raw: unknown): BmlSearchQuery {
  const given = isRecord(raw) ? raw : {};
  const terms = (value: Raw): NameTerms => ({ all: listOf(value.all), any: listOf(value.any), none: listOf(value.none) });
  const names = isRecord(given.names) ? terms(given.names) : null;
  return {
    ...terms(given),
    ...(names === null || names.all.length + names.any.length + names.none.length === 0 ? {} : { names }),
    matchCase: given.matchCase === true,
    wholeWord: given.wholeWord === true,
    ignoreComments: given.ignoreComments === true,
    newestFirst: given.newestFirst === true,
    alsoLocal: given.alsoLocal === true,
  };
}

function parseSort(raw: unknown): TableView["sort"] {
  const column = isRecord(raw) ? SORT_COLUMNS.find((name) => name === raw.column) : undefined;
  return column === undefined ? null : { column, isDown: (raw as Raw).isDown === true };
}

function parseSelection(raw: unknown): SavedSelection | null {
  return isRecord(raw) ? { known: listOf(raw.known, MAX_PATHS), off: listOf(raw.off, MAX_PATHS) } : null;
}

/** Null when it has no name or cannot be searched. Everything unknown is left out. */
export function parseDraft(raw: unknown): SearchDraft | null {
  if (!isRecord(raw)) return null;
  const name = cleanName(raw.name);
  const query = parseQuery(raw.query);
  if (name === "" || problemWith(query) !== null) return null;
  return {
    name,
    description: textOf(raw.description),
    callToAction: textOf(raw.callToAction),
    query,
    filters: parseFilters(raw.filters),
    sort: parseSort(raw.sort),
    pairs: parsePairs(raw.pairs),
    selection: parseSelection(raw.selection),
  };
}

/** What is stored for one customer. An entry that cannot be read is left out. */
export function parseSavedSearches(raw: unknown): SavedSearch[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const draft = parseDraft(item);
    const id = isRecord(item) ? textOf(item.id, 100) : "";
    return draft === null || id === "" ? [] : [{ id, ...draft }];
  });
}

export const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** `name`, or `name (2)` when that one is taken. */
export function freeName(name: string, taken: readonly string[]): string {
  for (let number = 1; ; number++) {
    const suffix = number === 1 ? "" : ` (${number})`;
    const candidate = `${name.slice(0, MAX_NAME - suffix.length).trimEnd()}${suffix}`;
    if (!taken.some((other) => sameName(other, candidate))) return candidate;
  }
}

/** Whether saving would change something. The order of the paths does not count. */
export function isSameDraft(a: SearchDraft, b: SearchDraft): boolean {
  const text = ({ name, description, callToAction, query, filters, sort, pairs, selection }: SearchDraft): string =>
    JSON.stringify([name, description, callToAction, parseQuery(query), parseFilters(filters), parseSort(sort), parsePairs(pairs), selection === null ? null : [...selection.off].sort()]);
  return text(a) === text(b);
}

/** The filters that this list of results knows. The others stay in the saved search, but would leave an empty table. */
export function usableFilters(filters: ResultFilters, rows: readonly ResultRow[]): { filters: ResultFilters; unused: { filter: ListFilter; value: string }[] } {
  const unused = LIST_FILTERS.filter((filter) => filters[filter] !== "" && !rows.some((row) => row[filter] === filters[filter])).map((filter) => ({ filter, value: filters[filter] }));
  return { filters: { ...filters, ...Object.fromEntries(unused.map(({ filter }) => [filter, NO_FILTERS[filter]])) }, unused };
}

/** The selection of the table by the paths of CPQ. Two scripts with one path are unticked together. What `before` says about paths that are not here stays, because they can be of another environment. */
export function selectionOf(paths: readonly string[], selected: ReadonlySet<number>, before: SavedSelection | null = null): SavedSelection {
  const here = new Set(paths);
  const elsewhere = (list: readonly string[] = []): string[] => list.filter((path) => !here.has(path));
  return { known: [...elsewhere(before?.known), ...here], off: [...new Set([...elsewhere(before?.off), ...paths.filter((_, index) => !selected.has(index))])] };
}

/** Which results are ticked, and which ones came after the search was saved. */
export function applySelection({ known, off }: SavedSelection, paths: readonly string[]): { selected: Set<number>; fresh: Set<number> } {
  const [before, unticked] = [new Set(known), new Set(off)];
  const indexes = paths.map((_, index) => index);
  return { selected: new Set(indexes.filter((index) => !unticked.has(paths[index]))), fresh: new Set(indexes.filter((index) => !before.has(paths[index]))) };
}

const FILE_KIND = "oracle-cpq-bml-saved-search";
const FILE_VERSION = 1;

/** One search, without its ID. The names of scripts go in only when the user wants the selection in the file. */
export function exportText(search: SearchDraft, withSelection: boolean): string {
  const { name, description, callToAction, query, filters, sort, pairs, selection } = search;
  return `${JSON.stringify({ kind: FILE_KIND, version: FILE_VERSION, search: { name, description, callToAction, query: parseQuery(query), filters, sort, pairs, ...(withSelection && selection !== null ? { selection } : {}) } }, null, 2)}\n`;
}

export function readExport(text: string): { search: SearchDraft } | { problem: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return { problem: "The file is not valid JSON." };
  }
  if (!isRecord(raw) || raw.kind !== FILE_KIND) return { problem: "The file is not a saved search." };
  if (typeof raw.version !== "number") return { problem: "The file is damaged." };
  if (raw.version > FILE_VERSION) return { problem: "The file is from a newer version of the extension. Update the extension first." };
  const search = parseDraft(raw.search);
  return search === null ? { problem: "The file is damaged: the search has no name or no keyword." } : { search };
}
