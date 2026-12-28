// The table above the results of a BML Search: what each row says, and what the filters, the ticks and the order do with it.
// Everything works on results that are loaded already. Pure.

import { categoryOf, shownNameOf } from "./all-code-tree.ts";
import { linesAbout } from "./bml-search.ts";
import type { BmlSearchResult, LocalVersion } from "./bml-search.ts";
import type { TermCount } from "./search-terms.ts";

export const LEVEL_NOT_GIVEN = "Level not given by CPQ";
/** Above this the page would become slow, so the user selects fewer. */
export const SHOWN_LIMIT = 200;

export interface ResultDetails {
  /** Commerce, Configuration, Util or Other. */
  area: string;
  group: string;
  type: string;
  /** Transaction or Transaction Line as CPQ names them, a Product level, or that CPQ does not say it. Empty for Util. */
  level: string;
}

/** Everything comes from the location that CPQ sends. A level that is not in it is never guessed from the code. */
export function detailsOf(segments: readonly string[]): ResultDetails {
  const { category, scriptType, level, document, isLibrary, kind } = categoryOf(segments);
  const type = isLibrary ? "Library function" : (scriptType?.type ?? kind);
  return { area: category, group: scriptType?.group ?? "", type, level: category === "Commerce" ? (document ?? LEVEL_NOT_GIVEN) : (level ?? "") };
}

export interface ResultRow extends ResultDetails {
  /** Its position in the results of the search. */
  index: number;
  /** Without the Rule group, which is in the category. */
  name: string;
  fullName: string;
  place: string;
  lines: number;
  /** The kinds of lines, and the lines of the version on this computer when it differs. */
  linesAbout: string;
  occurrences: number;
  counts: readonly TermCount[];
  modified: string;
  isDifferent: boolean;
}

export function rowsOf(results: readonly BmlSearchResult[], versionOf: (result: BmlSearchResult) => LocalVersion | null): ResultRow[] {
  return results.map((result, index) => {
    const local = versionOf(result);
    const counts = result.counts ?? [];
    return {
      ...detailsOf(result.segments),
      index,
      name: shownNameOf(result.name, result.segments),
      fullName: result.name,
      place: result.place,
      lines: result.size?.total ?? 0,
      linesAbout: linesAbout(result, local).join("\n"),
      occurrences: counts.reduce((sum, { count }) => sum + count, 0),
      counts,
      modified: result.modified,
      isDifferent: result.onlyLocal !== undefined || local?.isSame === false,
    };
  });
}

/** The filters with a list of values; an empty text means every value. */
export const LIST_FILTERS = ["area", "place", "level", "group", "type"] as const;
export type ListFilter = (typeof LIST_FILTERS)[number];

export const FILTER_WORDS: Readonly<Record<ListFilter, string>> = { area: "Area", place: "Process or product", level: "Level", group: "Rule group", type: "Script type" };

export type ResultFilters = Readonly<Record<ListFilter, string>> & {
  /** `2026-12-28`: modified on this day or later; empty for every date. */
  since: string;
  onlyDifferent: boolean;
};

export const NO_FILTERS: ResultFilters = { area: "", place: "", level: "", group: "", type: "", since: "", onlyDifferent: false };

export const SORT_COLUMNS = ["name", "category", "place", "level", "lines", "occurrences", "modified"] as const;
export type SortColumn = (typeof SORT_COLUMNS)[number];

export interface TableView {
  filters: ResultFilters;
  /** Null for the order of the search. */
  sort: { column: SortColumn; isDown: boolean } | null;
  /** By `index`. Also has rows that a filter hides now, so they are still ticked when the filter goes. */
  selected: ReadonlySet<number>;
  /** The row whose code is shown below it in the table, or null. */
  preview: number | null;
  /** The rows that came after the saved search was saved. */
  fresh?: ReadonlySet<number>;
}

export const newView = (rows: readonly ResultRow[]): TableView => ({ filters: NO_FILTERS, sort: null, selected: new Set(rows.map((row) => row.index)), preview: null });

export const categoryText = ({ area, group, type }: ResultDetails): string => [area, group, type].filter((part, at, all) => part !== "" && part !== all[at - 1]).join(" > ");

/** Filters from the page, which can send anything. */
export function parseFilters(raw: unknown): ResultFilters {
  const given = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const text = (name: string): string => (typeof given[name] === "string" ? given[name] : "");
  return { area: text("area"), place: text("place"), level: text("level"), group: text("group"), type: text("type"), since: /^\d{4}-\d{2}-\d{2}$/.test(text("since")) ? text("since") : "", onlyDifferent: given.onlyDifferent === true };
}

/** The values to choose from in a filter, sorted. */
export const valuesOf = (rows: readonly ResultRow[], filter: ListFilter): string[] => [...new Set(rows.map((row) => row[filter]))].filter((value) => value !== "").sort((a, b) => a.localeCompare(b));

function isShown(row: ResultRow, filters: ResultFilters): boolean {
  if (LIST_FILTERS.some((filter) => filters[filter] !== "" && filters[filter] !== row[filter])) return false;
  if (filters.onlyDifferent && !row.isDifferent) return false;
  if (filters.since === "") return true;
  // JavaScript takes a date without a time as UTC, and the day of the filter is the user's. No date is not later than anything.
  const modified = /^\d{4}-\d{2}-\d{2}$/.test(row.modified) ? `${row.modified}T00:00:00` : row.modified;
  return Date.parse(modified) >= Date.parse(`${filters.since}T00:00:00`);
}

function compare(a: ResultRow, b: ResultRow, column: SortColumn): number {
  if (column === "lines" || column === "occurrences") return a[column] - b[column];
  if (column === "category") return categoryText(a).localeCompare(categoryText(b));
  if (column === "modified") {
    const [x, y] = [Date.parse(a.modified), Date.parse(b.modified)];
    if (!Number.isNaN(x) && !Number.isNaN(y)) return x - y;
  }
  return a[column].localeCompare(b[column], undefined, { numeric: true });
}

/** The rows that the filters leave, in the order of the table. */
export function visibleRows(rows: readonly ResultRow[], { filters, sort }: TableView): ResultRow[] {
  const shown = rows.filter((row) => isShown(row, filters));
  return sort === null ? shown : shown.sort((a, b) => (sort.isDown ? -1 : 1) * compare(a, b, sort.column) || a.index - b.index);
}

/** The rows for Show Selected Results: ticked, and not hidden by a filter. */
export const chosenRows = (rows: readonly ResultRow[], view: TableView): ResultRow[] => visibleRows(rows, view).filter((row) => view.selected.has(row.index));

/** Select All and Deselect All: only the rows that the filters show. */
export function withAll(rows: readonly ResultRow[], view: TableView, isOn: boolean): TableView {
  const selected = new Set(view.selected);
  for (const { index } of visibleRows(rows, view)) isOn ? selected.add(index) : selected.delete(index);
  return { ...view, selected };
}

export function withTick(view: TableView, index: number, isOn: boolean): TableView {
  const selected = new Set(view.selected);
  if (isOn) selected.add(index);
  else selected.delete(index);
  return { ...view, selected };
}

/** Opens the preview of a row, in place of another one, or closes it. */
export const withPreview = (view: TableView, index: number): TableView => ({ ...view, preview: view.preview === index ? null : index });

/** The first click sorts up, but numbers and dates down, because the highest is what the user looks for. */
export function withSort(view: TableView, column: SortColumn): TableView {
  const isDown = view.sort?.column === column ? !view.sort.isDown : column === "lines" || column === "occurrences" || column === "modified";
  return { ...view, sort: { column, isDown } };
}
