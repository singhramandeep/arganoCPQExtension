// All Code: every script of an environment, as CPQ's global search returns it. This module alone turns a location of
// CPQ into a place on disk. Pure: the caller sends the requests and writes the files.

import { isDeletedScript, isProductRoot, LIBRARY_FOLDER, UTIL_LIBRARY } from "./all-code-tree.ts";
import type { AllCodeTotals } from "./all-code-tree.ts";
import { ALL_CODE_FOLDER } from "./pathing.ts";

/** One row for each different location, exactly as CPQ sent it. */
export const ALL_CODE_PATHS_FILE = "all-code-paths.txt";
/** What CPQ said about each file, for the Script details panel. */
export const ALL_CODE_INDEX_FILE = "all-code-index.json";
/** Windows does not take long paths everywhere, and a rule name can be a whole sentence. */
const MAX_NAME = 80;
const NO_LOCATION = "No location";
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const IN_ALL_CODE = new RegExp(`[\\\\/]${ALL_CODE_FOLDER}[\\\\/]`, "i");

export interface AllCodeFile {
  /** Below the All Code folder. The last segment is the file, ending with `.bml`. */
  segments: string[];
  text: string;
  /** As CPQ sent them, empty when it did not. */
  location: string;
  added: string;
  modified: string;
}

/** What All Code remembers of one script, besides its code. */
export type ScriptOrigin = Pick<AllCodeFile, "location" | "added" | "modified">;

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
  if (kind === UTIL_LIBRARY) return 1;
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
export function diskName(name: string): string {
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

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

export interface AllCodeIndex {
  /** The origin of each file, by its path below the All Code folder. */
  files: Map<string, ScriptOrigin>;
  /** The variable name of each commerce process, by the name that CPQ shows in a location. */
  processes: Map<string, string>;
  /** Null in a download made before 0.1.110. */
  totals: AllCodeTotals | null;
}

export function serializeAllCodeIndex(files: readonly AllCodeFile[], processes: ReadonlyMap<string, string>, totals: AllCodeTotals | null = null): string {
  const entries = files.map(({ segments, location, added, modified }) => [segments.join("/"), { location, added, modified }]);
  return `${JSON.stringify({ ...(totals !== null && { totals }), processes: Object.fromEntries(processes), files: Object.fromEntries(entries) }, null, 1)}\n`;
}

const entriesOf = (value: unknown): [string, unknown][] => (typeof value === "object" && value !== null && !Array.isArray(value) ? Object.entries(value) : []);

function totalsOf(value: unknown): AllCodeTotals | null {
  const { found, deleted, withoutCode } = (value ?? {}) as Record<string, unknown>;
  return typeof found === "number" && typeof deleted === "number" && typeof withoutCode === "number" ? { found, deleted, withoutCode } : null;
}

/** Empty for a file that cannot be read: the panel then says that the dates are missing. */
export function parseAllCodeIndex(text: string): AllCodeIndex {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  const { files, processes, totals } = (raw ?? {}) as Record<string, unknown>;
  return {
    files: new Map(
      entriesOf(files).map(([file, entry]) => {
        const { location, added, modified } = (entry ?? {}) as Record<string, unknown>;
        return [file, { location: textOf(location), added: textOf(added), modified: textOf(modified) }];
      }),
    ),
    processes: new Map(entriesOf(processes).flatMap(([name, varName]) => (typeof varName === "string" ? [[name, varName] as const] : []))),
    totals: totalsOf(totals),
  };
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
    const { scriptText, path, dateAdded, dateModified } = (item ?? {}) as Record<string, unknown>;
    const location = textOf(path);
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
    files.push({ segments: [...folders, `${name}.bml`], text: scriptText, location, added: textOf(dateAdded), modified: textOf(dateModified) });
  }
  return { files, locations: [...locations].sort(), duplicates, withoutCode, deleted };
}
