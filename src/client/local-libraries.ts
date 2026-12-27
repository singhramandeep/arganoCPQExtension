// The downloaded libraries of an environment, each with the CPQ name from its Meta file. Reads files only.

import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { splitLocation } from "../shared/all-code.ts";
import { isDeletedScript } from "../shared/all-code-tree.ts";
import { environmentFolderName } from "../shared/environments.ts";
import { isBmlPath } from "../shared/file-kinds.ts";
import { isSameName, matchOf } from "../shared/library-match.ts";
import type { NamedCode } from "../shared/library-match.ts";
import { categoryOfFile, pathIn } from "../shared/open-workspace.ts";
import { metaPathOf } from "./files.ts";
import { nameOf, processOfScript, readAllCodeIndex, textAt } from "./workspace-target.ts";
import type { WorkspaceScript } from "../shared/open-workspace.ts";

export interface LocalLibrary extends NamedCode {
  variableName: string;
  path: string;
}

/** Reads the Util libraries, or those of a commerce process. */
export type LibraryReader = (root: string, process: string | null) => LocalLibrary[];

/** The CPQ name in the Meta file of a script; null without one. */
export function cpqNameIn(path: string): string | null {
  try {
    const { name } = JSON.parse(textAt(metaPathOf(path)) ?? "") as { name?: unknown };
    return typeof name === "string" && name.trim() !== "" ? name : null;
  } catch {
    return null;
  }
}

export const readLibraries: LibraryReader = (root, process) => {
  const folder = process === null ? join(root, "developerTools", "bmlLibrary") : join(root, "commerceAndDocuments", "processDefinition", environmentFolderName(process));
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .map((file) => join(folder, file))
    .filter((path) => isBmlPath(path) && basename(dirname(path)).toLowerCase() === basename(path).replace(/\.bml$/i, "").toLowerCase())
    .map((path) => {
      const variableName = basename(dirname(path));
      return { path, variableName, name: cpqNameIn(path) ?? variableName, code: textAt(path) ?? "" };
    });
};

/** Reads each folder once. For one task only, because it does not see a later change. */
export function readOnce(): LibraryReader {
  const known = new Map<string, LocalLibrary[]>();
  return (root, process) => {
    const key = `${root}|${process ?? ""}`;
    const found = known.get(key) ?? readLibraries(root, process);
    known.set(key, found);
    return found;
  };
}

/** The name of a script as CPQ has it; the file name when its location is not known. */
export const cpqNameOf = (segments: readonly string[], location: string): string => (location === "" ? nameOf(segments) : splitLocation(location).name) || nameOf(segments);

export interface LibraryLookup {
  /** The code and the CPQ path of the script; read from its file when they are left out. */
  code?: string;
  location?: string;
  read?: LibraryReader;
}

/** The path is null for a rule, when it was not downloaded, or when it is not certain which library it is. */
export interface DownloadedMatch {
  path: string | null;
  isUncertain: boolean;
}

const NO_MATCH: DownloadedMatch = { path: null, isUncertain: false };

export const downloadedLibraryOf = (script: WorkspaceScript, lookup?: LibraryLookup): string | null => downloadedMatchOf(script, lookup).path;

/** The downloaded library that is the same script. */
export function downloadedMatchOf(script: WorkspaceScript, { code = textAt(pathIn(script.area, script)) ?? "", location, read = readLibraries }: LibraryLookup = {}): DownloadedMatch {
  const { category, isLibrary } = categoryOfFile(script.segments);
  if (!isLibrary) return NO_MATCH;
  const process = category === "Util" ? null : processOfScript(script);
  if (category !== "Util" && process === null) return NO_MATCH;
  const from = location ?? readAllCodeIndex(script.root).files.get(script.segments.join("/"))?.location ?? "";
  const name = cpqNameOf(script.segments, from);
  const { library, isUncertain } = matchOf({ name, code }, read(script.root, process), sameNameInAllCode(script, name));
  return { path: library?.path ?? null, isUncertain };
}

/** The other libraries of All Code in the same process (or of Util) with the same CPQ name: a download can belong to one of them. */
function sameNameInAllCode({ root, segments }: WorkspaceScript, name: string): NamedCode[] {
  // As in Compare Libraries: the folders below the process do not matter.
  const folder = segments.slice(0, categoryOfFile(segments).category === "Util" ? 1 : 2).map((part) => `${part}/`).join("");
  const own = segments.join("/").toLowerCase();
  const found: NamedCode[] = [];
  for (const [file, { location }] of readAllCodeIndex(root).files) {
    if (!file.startsWith(folder) || file.toLowerCase() === own) continue;
    const other = file.split("/");
    if (isDeletedScript(other) || !isSameName(cpqNameOf(other, location), name)) continue;
    const code = textAt(pathIn("allCode", { root, segments: other }));
    if (code !== null) found.push({ name, code });
  }
  return found;
}
