// BML Search: what the user looks for in all scripts of an environment, and the results as the Explorer and the page show them. Pure.

import { splitLocation } from "./all-code.ts";
import { isDeletedScript, LIBRARY_FOLDER } from "./all-code-tree.ts";

export interface BmlSearchQuery {
  text: string;
  /** The newest scripts first; otherwise the oldest first. */
  newestFirst: boolean;
}

export interface BmlSearchResult {
  name: string;
  /** For example "Access Rule Action" or "Configuration Price Amount". */
  kind: string;
  /** The commerce process or the product, empty for a Util library. */
  place: string;
  /** As CPQ sent them, empty when it did not. */
  added: string;
  modified: string;
  code: string;
}

export interface BmlSearch extends BmlSearchQuery {
  results: BmlSearchResult[];
}

function describeLocation(location: string): Pick<BmlSearchResult, "name" | "kind" | "place"> {
  const { before, name } = splitLocation(location);
  if (before.length === 0) return { name: name || "No location", kind: "", place: "" };
  if (before[0] === "Commerce Process" && before.length === 3) return { name, kind: before[2], place: before[1] };
  if (before[0] === LIBRARY_FOLDER) return { name, kind: before[0], place: before[1] ?? "" };
  if (before.length === 1) return { name, kind: before[0], place: "" };
  return { name, kind: before.slice(0, -1).join(" - "), place: before[before.length - 1] };
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** In the order CPQ sent them. Results without code and deleted scripts are left out. */
export function searchResults(items: readonly unknown[]): BmlSearchResult[] {
  return items.flatMap((item) => {
    const { path, scriptText, dateAdded, dateModified } = (item ?? {}) as Record<string, unknown>;
    if (typeof scriptText !== "string" || isDeletedScript([text(path).trim()])) return [];
    return [{ ...describeLocation(text(path)), added: text(dateAdded), modified: text(dateModified), code: scriptText }];
  });
}
