// BML Search: what the user looks for in all scripts of an environment, and the results as the Explorer and the page show them. Pure.

import { planAllCode, splitLocation } from "./all-code.ts";
import { LIBRARY_FOLDER, productsOf } from "./all-code-tree.ts";
import { productPathTitle, withVariableName } from "./cpq-names.ts";
import type { ProductNames } from "./cpq-names.ts";
import { processVarNameOf } from "./open-workspace.ts";
import { sizeSplit } from "./script-size.ts";
import type { ScriptSize } from "./script-size.ts";
import type { SearchTerms, TermCount } from "./search-terms.ts";

export interface BmlSearchQuery extends SearchTerms {
  /** The newest scripts first; otherwise the oldest first. */
  newestFirst: boolean;
  /** Also look in the files on this computer. */
  alsoLocal?: boolean;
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
  /** How often each keyword is in it. */
  counts?: readonly TermCount[];
  /** The lines of `code`. */
  size?: ScriptSize;
  /** The path as CPQ sent it. */
  location: string;
  /** Its folders and its file, as All Code names them. */
  segments: string[];
  /** Only for a script that CPQ did not return, but that has the text on this computer; `code` is then the code of this file. */
  onlyLocal?: LocalVersion;
}

/** The one version of a script on this computer that counts: the user's copy, else the downloaded library, else All Code. */
export interface LocalVersion {
  kind: "copy" | "library" | "allCode";
  path: string;
  /** Whether the code is that of the CPQ server; null when CPQ did not return the script. */
  isSame: boolean | null;
  /** Its lines, only when its code differs from that of the CPQ server. */
  size?: ScriptSize;
  /** Several downloaded libraries have this name, and it is not certain that one of them is this script. */
  isUncertain?: boolean;
}

export const NOT_CERTAIN = "Not certain: downloaded libraries have the same name";

export const LOCAL_VERSION_WORDS: Readonly<Record<LocalVersion["kind"], string>> = {
  copy: "Your copy in the Open Workspace",
  library: "Downloaded library",
  allCode: "All Code, read-only",
};

/** The lines of a result, and of the version on this computer when that one differs. */
export function linesAbout({ size, onlyLocal }: BmlSearchResult, local: LocalVersion | null | undefined): string[] {
  if (size === undefined) return [];
  if (onlyLocal !== undefined || local?.size === undefined) return [sizeSplit(size)];
  return [`On the CPQ server: ${sizeSplit(size)}`, `On this computer: ${sizeSplit(local.size)}`];
}

export interface BmlSearch extends BmlSearchQuery {
  /** The search in one line, from `searchTitle`. */
  text: string;
  results: BmlSearchResult[];
  /** How many results are not shown, because their commerce process is not selected. */
  hidden: number;
}

export function describeLocation(location: string): Pick<BmlSearchResult, "name" | "kind" | "place"> {
  const { before, name } = splitLocation(location);
  if (before.length === 0) return { name: name || "No location", kind: "", place: "" };
  if (before[0] === "Commerce Process" && before.length === 3) return { name, kind: before[2], place: before[1] };
  if (before[0] === LIBRARY_FOLDER) return { name, kind: before[0], place: before[1] ?? "" };
  if (before.length === 1) return { name, kind: before[0], place: "" };
  return { name, kind: before.slice(0, -1).join(" - "), place: before[before.length - 1] };
}

/** The result with the CPQ names and the variable names of its process or product. */
export function withPlaceTitle(result: BmlSearchResult, processes: ReadonlyMap<string, string>, products: ProductNames): BmlSearchResult {
  return { ...result, place: titleOfPlace(result.place, result.segments, processes, products) };
}

/** The process or product of a script of All Code, as the user reads it. */
export function titleOfPlace(place: string, segments: readonly string[], processes: ReadonlyMap<string, string>, products: ProductNames): string {
  if (place === "") return "";
  const [kind] = segments;
  if (kind === "Commerce Process" || kind === LIBRARY_FOLDER) return withVariableName(place, processVarNameOf(place, processes) ?? place);
  const path = productsOf(segments);
  return path.length === 0 ? place : productPathTitle(path, products);
}

/** A script of All Code, or the CPQ version of a copy, that is already on disk. */
export interface KnownScript {
  segments: readonly string[];
  location: string;
  added: string;
  code: string | null;
}

/**
 * The folders and file of a result. The names in a search are only a guess: `(duplicate)` depends on which scripts were found.
 * So a script with the same location counts as the same one only by its code or its date, and otherwise the result gets a free name.
 */
export function placeOfResult({ location, segments, added, code }: BmlSearchResult, known: readonly KnownScript[], isTaken: (segments: readonly string[]) => boolean): string[] {
  const guess = segments.join("/");
  const same = known.filter((k) => k.location === location);
  const byCode = same.filter((k) => k.code === code);
  const byDate = same.filter((k) => added !== "" && k.added === added);
  const undated = same.filter((k) => (added === "" || k.added === "") && k.segments.join("/") === guess);
  const match = byCode.find((k) => k.segments.join("/") === guess) ?? byCode[0] ?? (byDate.length === 1 ? byDate[0] : undated[0]);
  if (match !== undefined) return [...match.segments];
  const folders = segments.slice(0, -1);
  const name = segments[segments.length - 1].replace(/\.bml$/i, "").replace(/ \(duplicate(?: \d+)?\)$/, "");
  let free = [...segments];
  for (let count = 1; isTaken(free); count++) free = [...folders, `${name} (duplicate${count === 1 ? "" : ` ${count}`}).bml`];
  return free;
}

/** In the order CPQ sent them. Results without code and deleted scripts are left out. */
export function searchResults(items: readonly unknown[]): BmlSearchResult[] {
  return planAllCode(items).files.map(({ location, segments, added, modified, text }) => ({ ...describeLocation(location), added, modified, code: text, location, segments }));
}
