// The Inbuilt Functions of the Explorer: Oracle's built-in functions, grouped in folders by type.

import type { RawCatalogEntry } from "./catalog.ts";

/** Folder names in display order, each with one line on what it holds. */
const FOLDERS = {
  String: "Search, cut, join, replace and convert text.",
  Math: "Round numbers, powers, logarithms and trigonometry.",
  Date: "Read, format, compare and calculate with dates.",
  Array: "Create, sort, search and change arrays.",
  Dictionary: "Store values under a key and read them back.",
  JSON: "Create, read and change JSON objects and JSON arrays.",
  XML: "Fill templates, transform XML and read values from it.",
  URL: "Call web services and other URLs.",
  Database: "Query and change data tables, parts and transactions.",
  "Conditions and Loops": "Run code only when a condition is true, or once per item.",
  "String Builder": "Build long texts quickly, such as return strings.",
  BOM: "Read, save, compare and convert bills of materials.",
  "Session and Global Storage": "Keep values for one user session or for the whole site.",
  "System Data": "Read attribute values of a system configuration.",
  Constants: "Fixed values Oracle provides, such as reason statuses and rule keys.",
  Other: "Add lines, set attributes, read attachments, log and show errors.",
} as const;

export type FunctionFolder = keyof typeof FOLDERS;

export const FUNCTION_FOLDERS = Object.keys(FOLDERS) as readonly FunctionFolder[];

export interface FunctionGroup {
  folder: FunctionFolder;
  summary: string;
  functions: RawCatalogEntry[];
}

/** Names a page. A folder without a function is the folder's page; neither is the top page. */
export interface FunctionPageRef {
  folder?: string;
  /** `functionKey` of the entry. */
  fn?: string;
}

/** Unique per entry: `getdate` has a second form, `getdate (for bmql)`. */
export function functionKey(entry: Pick<RawCatalogEntry, "name" | "variant">): string {
  return entry.variant === undefined ? entry.name : `${entry.name} (${entry.variant})`;
}

export function functionGroups(entries: readonly RawCatalogEntry[]): FunctionGroup[] {
  return FUNCTION_FOLDERS.map((folder) => ({
    folder,
    summary: FOLDERS[folder],
    functions: entries.filter((e) => e.category === folder).sort((a, b) => functionKey(a).localeCompare(functionKey(b), undefined, { sensitivity: "base" })),
  })).filter((group) => group.functions.length > 0);
}

/** The first sentence of a description, for lists. */
export function oneLiner(description: string, maxLength = 160): string {
  const sentence = /^.*?[.!?](?=\s|$)/.exec(description.replace(/\s+/g, " ").trim())?.[0] ?? description.trim();
  return sentence.length <= maxLength ? sentence : `${sentence.slice(0, maxLength - 1).trimEnd()}…`;
}
