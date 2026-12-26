// All Code: every script of an environment, as CPQ's global search returns it. This module alone turns a location of
// CPQ into a place on disk. Pure: the caller sends the requests and writes the files.

import { isDeletedScript, isProductRoot, LIBRARY_FOLDER } from "./all-code-tree.ts";
import { ALL_CODE_FOLDER } from "./pathing.ts";

/** One row for each different location, exactly as CPQ sent it. */
export const ALL_CODE_PATHS_FILE = "all-code-paths.txt";
/** Windows does not take long paths everywhere, and a rule name can be a whole sentence. */
const MAX_NAME = 80;
const NO_LOCATION = "No location";
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const IN_ALL_CODE = new RegExp(`[\\\\/]${ALL_CODE_FOLDER}[\\\\/]`, "i");

export interface AllCodeFile {
  /** Below the All Code folder. The last segment is the file, ending with `.bml`. */
  segments: string[];
  text: string;
}

export interface AllCodePlan {
  files: AllCodeFile[];
  /** Every different location as CPQ sent it, sorted. */
  locations: string[];
  /** Scripts whose location another script already had. */
  duplicates: number;
  /** Results of CPQ without code. */
  withoutCode: number;
  /** Scripts that CPQ says are not found, left out. */
  deleted: number;
}

export function isAllCodePath(path: string): boolean {
  return IN_ALL_CODE.test(path);
}

/** How many parts of a location come before the name. The rest is the name, because a name can also have ` : ` in it. */
function partsBeforeName(parts: readonly string[]): number {
  const [kind] = parts;
  if (kind === "Util Library Function") return 1;
  if (kind === LIBRARY_FOLDER || kind === "Commerce Process") return 3;
  const products = parts.findIndex((part) => isProductRoot(part.split(":")[0]));
  return products > 0 ? products + 1 : parts.length - 1;
}

/** `Kind : a:b:c : Name` becomes the parts before the name, and the name. */
export function splitLocation(location: string): { before: string[]; name: string } {
  const parts = location.split(/\s+:\s+/).map((part) => part.trim());
  const count = Math.min(partsBeforeName(parts), parts.length - 1);
  return { before: parts.slice(0, count), name: parts.slice(count).join(" : ") };
}

/**
 * `Kind : a:b:c : Name` becomes Kind, a, b, c, Name. The name keeps its own colons, for example `Discount: EMEA`.
 * A location without ` : ` is split at every colon.
 */
export function locationParts(location: string): string[] {
  const { before, name } = splitLocation(location);
  const parts = before.length === 0 ? location.split(":") : [before[0], ...before.slice(1).flatMap((part) => part.split(":")), name];
  const named = parts.map((part) => part.trim()).filter((part) => part !== "");
  return named.length === 0 ? [NO_LOCATION] : named;
}

/** A name that Windows accepts, and that can never lead out of the folder. */
function diskName(name: string): string {
  const printable = [...name].map((char) => (char < " " ? "-" : char)).join("");
  const allowed = printable.replace(/[\\/:*?"<>|]/g, "-").slice(0, MAX_NAME).replace(/[. ]+$/, "");
  if (allowed === "") return "-";
  return RESERVED.test(allowed) ? `_${allowed}` : allowed;
}

/** `Name (duplicate)` for the same location again, and `Name (2)` when only the names on disk are the same. */
function freeName(folder: string, name: string, isDuplicate: boolean, taken: Set<string>): string {
  const key = (candidate: string): string => `${folder}/${candidate}`.toLowerCase();
  let free = name;
  for (let count = 1; taken.has(key(free)); count++) {
    if (isDuplicate) free = count === 1 ? `${name} (duplicate)` : `${name} (duplicate ${count})`;
    else free = `${name} (${count + 1})`;
  }
  taken.add(key(free));
  return free;
}

export function planAllCode(items: readonly unknown[]): AllCodePlan {
  const files: AllCodeFile[] = [];
  const locations = new Set<string>();
  const written = new Set<string>();
  const taken = new Set<string>();
  let duplicates = 0;
  let withoutCode = 0;
  let deleted = 0;
  for (const item of items) {
    const { scriptText, path } = (item ?? {}) as { scriptText?: unknown; path?: unknown };
    const location = typeof path === "string" ? path : "";
    if (location !== "") locations.add(location);
    if (isDeletedScript([location.trim()])) {
      deleted++;
      continue;
    }
    if (typeof scriptText !== "string") {
      withoutCode++;
      continue;
    }
    const isDuplicate = written.has(location);
    if (isDuplicate) duplicates++;
    written.add(location);
    const names = locationParts(location).map(diskName);
    const folders = names.slice(0, -1);
    const name = freeName(folders.join("/"), names[names.length - 1], isDuplicate, taken);
    files.push({ segments: [...folders, `${name}.bml`], text: scriptText });
  }
  return { files, locations: [...locations].sort(), duplicates, withoutCode, deleted };
}
