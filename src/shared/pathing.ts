// Path helpers for the library-script layout produced by the CPQ pull tool. Pure string logic (no `fs`, no `vscode`).

import { isBmlPath, isMetaPath } from "./file-kinds.ts";

/** The folder of an environment that holds its developer documents. Outside `metadata/`, which AI assistants search: they hold customer code. */
export const DOCUMENT_FOLDER = "bml-developer-docs";
/** The folder of an environment that holds All Code. Its files are copies: only the usage counts read them, never a library lookup or a server command. */
export const ALL_CODE_FOLDER = "all-code";
/** The folder of an environment that holds the Open Workspace: the copies of All Code that the user can edit. */
export const OPEN_WORKSPACE_FOLDER = "open-workspace";
/** Below VS Code's storage for the extension, never in the workspace: earlier versions of customer scripts. */
export const VERSIONS_FOLDER = "bml-versions";
/** Beside it: lists and files of CPQ tasks, which can hold customer data. */
export const TASK_CACHE_FOLDER = "cpq-task-cache";
/** The folder of an environment that holds its CPQ users and groups: personal data, which Git ignores and no AI may read. Only `users-store.ts` writes it. */
export const USERS_FOLDER = "users-and-groups";

export type ScriptKind = "util" | "commerce";

export interface ScriptLocation {
  kind: ScriptKind;
  varName: string;
  /** Commerce process folder (e.g. "oraclecpqo"); null for util scripts. */
  process: string | null;
  /** Commerce level folder (e.g. "transaction"); null for util scripts. */
  level: string | null;
  /** Folder that holds `<varName>.bml` and `<varName>-meta.json`. */
  dir: string;
}

export interface ClassifiedFile {
  file: "code" | "meta";
  location: ScriptLocation;
}

const UTIL_SEGMENT = "bmlLibrary";
const COMMERCE_SEGMENT = "processDefinition";
const LAYOUT_ROOT_SEGMENTS = new Set(["developerTools", "commerceAndDocuments"]);

export function normalizePath(path: string): string {
  const slashed = path.replace(/\\/g, "/");
  const drive = /^([A-Za-z]):/.exec(slashed);
  const prefix = drive === null ? "" : `${drive[1].toLowerCase()}:`;
  const rest = drive === null ? slashed : slashed.slice(2);
  const absolute = rest.startsWith("/");
  const stack: string[] = [];
  for (const part of rest.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return `${prefix}${absolute ? "/" : ""}${stack.join("/")}`;
}

function parentDir(path: string): string {
  const index = path.lastIndexOf("/");
  return index <= 0 ? "" : path.slice(0, index);
}

export function classifyScriptFile(rawPath: string): ClassifiedFile | null {
  const path = normalizePath(rawPath);
  const segments = path.split("/");
  const fileName = segments[segments.length - 1];
  const folderName = segments[segments.length - 2];
  const isMeta = isMetaPath(fileName);
  const isCode = isBmlPath(fileName);
  if (folderName === undefined || (!isMeta && !isCode)) return null;
  const stem = isMeta ? fileName.slice(0, -"-meta.json".length) : fileName.slice(0, -".bml".length);
  if (stem !== folderName) return null;

  const dir = parentDir(path);
  const folders = segments.slice(0, -2);
  const file = isMeta ? "meta" : "code";
  if (folders.includes(UTIL_SEGMENT)) {
    return { file, location: { kind: "util", varName: stem, process: null, level: null, dir } };
  }
  const processIndex = folders.indexOf(COMMERCE_SEGMENT);
  if (processIndex !== -1 && folders[processIndex + 1] !== undefined) {
    const process = folders[processIndex + 1];
    const level = folders[processIndex + 2] ?? null;
    return { file, location: { kind: "commerce", varName: stem, process, level, dir } };
  }
  return null;
}

export interface ScriptTarget {
  codePath: string;
  kind: ScriptKind;
  process: string | null;
  varName: string;
}

/** The library script a `.bml` or `-meta.json` path belongs to; null outside a library folder. */
export function scriptTargetOf(path: string): ScriptTarget | null {
  const classified = classifyScriptFile(path);
  if (classified === null) return null;
  const codePath = classified.file === "code" ? path : path.replace(/-meta\.json$/i, ".bml");
  const { kind, process, varName } = classified.location;
  return { codePath, kind, process, varName };
}

export function isScriptFileOf(target: Pick<ScriptTarget, "codePath">, path: string): boolean {
  const normalized = normalizePath(path);
  const code = normalizePath(target.codePath);
  return normalized === code || normalized === code.replace(/\.bml$/i, "-meta.json");
}

/**
 * The environment (index root) a file belongs to: the nearest marker directory (`.bmlenv.json`),
 * otherwise the folder above `developerTools` / `commerceAndDocuments`, otherwise the file's own folder.
 * References never resolve across different roots.
 */
/** True when the file sits under an environment marker or a CPQ layout folder (not a loose scratch file). */
export function isInsideEnvironment(rawPath: string, markerDirs: ReadonlySet<string>): boolean {
  const path = normalizePath(rawPath);
  if ([...markerDirs].map(normalizePath).some((m) => path.startsWith(`${m}/`))) return true;
  return path.split("/").findIndex((s) => LAYOUT_ROOT_SEGMENTS.has(s)) > 0;
}

export function environmentRoot(rawPath: string, markerDirs: ReadonlySet<string>): string {
  const path = normalizePath(rawPath);
  const markers = [...markerDirs].map(normalizePath).filter((m) => path.startsWith(`${m}/`));
  if (markers.length > 0) return markers.sort((a, b) => b.length - a.length)[0];
  const segments = path.split("/");
  const layoutIndex = segments.findIndex((s) => LAYOUT_ROOT_SEGMENTS.has(s));
  if (layoutIndex > 0) return segments.slice(0, layoutIndex).join("/");
  return parentDir(path);
}

/** True only when `codePath` is a `.bml` library script inside a CPQ layout folder and belongs to the open workspace. */
export function isWorkspaceLibraryCodePath(codePath: unknown, inWorkspace: boolean): codePath is string {
  if (!inWorkspace || typeof codePath !== "string" || !isBmlPath(codePath)) return false;
  const classified = classifyScriptFile(codePath);
  return classified !== null && classified.file === "code";
}
