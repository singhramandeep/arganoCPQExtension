// The Open Workspace: copies of All Code that the user can edit. This module alone decides where a copy lies, what is
// remembered of its CPQ version, and what its state is. Pure: the caller reads and writes the files.

import { createHash } from "node:crypto";
import { diskName } from "./all-code.ts";
import type { ScriptOrigin } from "./all-code.ts";
import { categoryOf } from "./all-code-tree.ts";
import type { ScriptCategory } from "./all-code-tree.ts";
import type { FoundScriptType, ScriptType } from "./script-types.ts";
import { ALL_CODE_FOLDER, DOCUMENT_FOLDER, normalizePath, OPEN_WORKSPACE_FOLDER } from "./pathing.ts";

/** A script the user wrote in the Open Workspace. */
export const NOT_IN_CPQ = "not in CPQ";

/** Beside each copy: the CPQ version it was made from. It holds customer code. */
const ORIGIN_SUFFIX = "-cpq.json";
const IN_OPEN_WORKSPACE = new RegExp(`[\\\\/]${OPEN_WORKSPACE_FOLDER}[\\\\/]`, "i");

export type WorkspaceArea = "allCode" | "openWorkspace";

export interface WorkspaceScript {
  area: WorkspaceArea;
  /** The environment folder, with `/`. */
  root: string;
  /** The folders and the file below the folder of the area. Both areas use the same ones. */
  segments: string[];
}

const AREAS: readonly [WorkspaceArea, string][] = [["allCode", ALL_CODE_FOLDER], ["openWorkspace", OPEN_WORKSPACE_FOLDER]];

const DOWNLOAD_FOLDERS = /(^|\/)(developerTools\/bmlLibrary|commerceAndDocuments\/processDefinition)\//i;

/** The script a `.bml` or `-meta.json` path in All Code or the Open Workspace belongs to; null for every other path. */
export function workspaceScriptOf(path: string): WorkspaceScript | null {
  const parts = normalizePath(path).split("/");
  const lower = parts.map((part) => part.toLowerCase());
  // The last one, and nothing of a normal download below it: a folder above the workspace can have the same name.
  const [area, at] = AREAS.map(([name, folder]) => [name, lower.lastIndexOf(folder)] as const).reduce((a, b) => (b[1] > a[1] ? b : a));
  if (at <= 0 || at === parts.length - 1) return null;
  const segments = parts.slice(at + 1);
  if (DOWNLOAD_FOLDERS.test(segments.join("/"))) return null;
  const file = segments[segments.length - 1].replace(/-meta\.json$/i, ".bml");
  return /\.bml$/i.test(file) ? { area, root: parts.slice(0, at).join("/"), segments: [...segments.slice(0, -1), file] } : null;
}

export function isOpenWorkspacePath(path: string): boolean {
  return workspaceScriptOf(path)?.area === "openWorkspace";
}

/** False in All Code, and in configuration copies, whose attributes are not known here. `kind` is null for a script that is no library or rule of a process. */
export function areNamesChecked(path: string, kind: string | null): boolean {
  const area = workspaceScriptOf(path)?.area;
  return area !== "allCode" && !(area === "openWorkspace" && kind === null);
}

export function pathIn(area: WorkspaceArea, { root, segments }: Pick<WorkspaceScript, "root" | "segments">): string {
  return [root, area === "allCode" ? ALL_CODE_FOLDER : OPEN_WORKSPACE_FOLDER, ...segments].join("/");
}

export const originPathOf = (codePath: string): string => codePath.replace(/\.bml$/i, ORIGIN_SUFFIX);

export function isOriginPath(path: string): boolean {
  return IN_OPEN_WORKSPACE.test(path) && path.toLowerCase().endsWith(ORIGIN_SUFFIX);
}

export const codePathOfOrigin = (path: string): string => `${path.slice(0, -ORIGIN_SUFFIX.length)}.bml`;

/** Beside the documents of the libraries of its process. The kind keeps a rule apart from a library with the same name. */
export function serverScriptDocumentPath({ root, segments }: Pick<WorkspaceScript, "root" | "segments">, process: string | null): string {
  const { category, kind, place } = categoryOfFile(segments);
  const about = [kind, category === "Configuration" ? place : ""].filter((part) => part !== "").join(", ").replaceAll(" > ", " - ");
  const name = segments[segments.length - 1].replace(/\.bml$/i, "");
  const full = `${name} (${about})`;
  // A long name is cut, so a short code of the whole path keeps two scripts apart.
  const file = diskName(full).length === full.length ? diskName(full) : `${diskName(full).slice(0, 70)} ${createHash("sha256").update(segments.join("/")).digest("hex").slice(0, 8)}`;
  return [root, DOCUMENT_FOLDER, ...(process === null ? [] : [process]), `${file}.md`].join("/");
}

/** The category of a script from its file; the ending of the file is not part of its name. */
export function categoryOfFile(segments: readonly string[], chosen: FoundScriptType | null = null): ScriptCategory {
  return categoryOf([...segments.slice(0, -1), segments[segments.length - 1].replace(/\.bml$/i, "")], chosen);
}

/** The variable name of a process from the name in a location or a folder, where some characters are replaced. */
export function processVarNameOf(name: string | null, processes: ReadonlyMap<string, string>): string | null {
  if (name === null) return null;
  const wanted = diskName(name).toLowerCase();
  return [...processes].find(([shown]) => diskName(shown).toLowerCase() === wanted)?.[1] ?? null;
}

/** The CPQ version of a copy, at the time the copy was made. */
export interface CopyOrigin extends ScriptOrigin {
  code: string;
  /** The variable name of the commerce process, when it is known. */
  process: string | null;
  /** What All Code had when the copy was made; null when it did not have the script. A BML Search can return a newer version. */
  seen: string | null;
}

export function serializeOrigin(origin: CopyOrigin): string {
  return `${JSON.stringify(origin, null, 1)}\n`;
}

export function parseOrigin(text: string): CopyOrigin | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const { code, location, added, modified, process, seen } = (raw ?? {}) as Record<string, unknown>;
  if (typeof code !== "string") return null;
  const textOf = (value: unknown): string => (typeof value === "string" ? value : "");
  return { code, location: textOf(location), added: textOf(added), modified: textOf(modified), process: typeof process === "string" ? process : null, seen: typeof seen === "string" ? seen : null };
}

export interface CopyState {
  /** The user changed the copy. */
  edited: boolean;
  /** CPQ has another version than the one the copy was made from. */
  changedInCpq: boolean;
}

/** Where CPQ would put a rule with this name. `folders` are the commerce process or the products. */
export function segmentsOfRule({ area, group, type }: ScriptType, folders: readonly string[], name: string): string[] {
  const file = (text: string): string => `${diskName(text)}.bml`;
  return area === "Commerce" ? ["Commerce Process", ...folders, type, file(name)] : [...type.split(" - "), ...folders, file(`${group} (${name})`)];
}

/** Line ends do not count: an editor can change them without a change by the user. */
const sameCode = (a: string, b: string): boolean => a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n");

/** `latest` is the version in All Code now; null when All Code does not have the script. */
export function copyState(copy: string, origin: CopyOrigin, latest: string | null): CopyState {
  // The user pasted the copy into CPQ: both are the same again.
  if (latest !== null && sameCode(copy, latest)) return { edited: false, changedInCpq: false };
  return { edited: !sameCode(copy, origin.code), changedInCpq: isNewVersion(origin, latest) };
}

function isNewVersion(origin: CopyOrigin, latest: string | null): latest is string {
  return latest !== null && !sameCode(latest, origin.code) && (origin.seen === null || !sameCode(latest, origin.seen));
}

/** False when All Code now has another rule at the path of the copy: rules with the same name share their numbered file names. */
export function isSameScript(origin: ScriptOrigin, now: ScriptOrigin | undefined): boolean {
  if (now === undefined) return true;
  const differs = (a: string, b: string): boolean => a !== "" && b !== "" && a !== b;
  return !differs(origin.location, now.location) && !differs(origin.added, now.added);
}

/** The version that Show Changes and Reset use. */
export function cpqVersion(origin: CopyOrigin, latest: string | null): string {
  return isNewVersion(origin, latest) ? latest : origin.code;
}
