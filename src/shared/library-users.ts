// Which scripts call a library, and which libraries a script calls. This module alone decides it, for the Script panel
// and for the developer document. The answer holds no code, only places in files. Pure.

import { shownNameOf } from "./all-code-tree.ts";
import { libraryCalls } from "./analysis.ts";
import type { LibraryCall } from "./analysis.ts";
import { buildLineStarts, lineOf } from "./lines.ts";
import { categoryOfFile, isOpenWorkspacePath } from "./open-workspace.ts";
import { parse } from "./parser.ts";
import { classifyScriptFile, normalizePath } from "./pathing.ts";
import type { ScriptKind } from "./pathing.ts";
import type { ScriptEntry, WorkspaceIndex } from "./workspace-index.ts";

export const LIBRARY_USE_REQUEST = "argano/libraryUse";

export interface LibraryUseParams {
  path: string;
  /** The code of the script as it is now. */
  code: string;
}

export interface LibraryUser {
  path: string;
  name: string;
  /** For example "Commerce > Quotes > Access Rule > Access Rule Action". */
  location: string;
  /** The line of each call, from 1. */
  lines: number[];
}

export interface LibraryUsers {
  users: LibraryUser[];
  /** Scripts of processes that are not selected. */
  hidden: number;
  /** Why rules and actions are missing: Get All Code did not run, or the setting leaves them out. */
  rules: "counted" | "noAllCode" | "off";
}

export interface UsedLibrary {
  kind: ScriptKind;
  name: string;
  /** Null when the library is not on this computer. */
  path: string | null;
}

export interface LibraryUse {
  /** Null for a script that is no library. */
  usedBy: LibraryUsers | null;
  uses: UsedLibrary[];
}

/** A commerce call of a script whose process is not known could mean the library of any process. */
function calledEntry(index: WorkspaceIndex, path: string, call: Pick<LibraryCall, "kind" | "name">): ScriptEntry | undefined {
  return call.kind === "commerce" && index.processOf(path) === null ? undefined : index.resolve(path, call.kind, call.name);
}

function placeOf(index: WorkspaceIndex, path: string, segments: readonly string[] | null): Pick<LibraryUser, "name" | "location"> {
  if (segments === null) {
    const library = classifyScriptFile(path)?.location;
    const process = library?.process ?? null;
    return { name: library?.varName ?? path.slice(path.lastIndexOf("/") + 1), location: process === null ? "Util" : `Commerce > ${index.processTitle(path, process)}` };
  }
  const { category, place, kind, level } = categoryOfFile(segments);
  const start = category === "Configuration" && place !== "" ? [place, level ?? ""] : [category, place];
  const location = [...start, kind].filter((part, at, all) => part !== "" && part !== all[at - 1]).join(" > ");
  const inner = [...segments.slice(0, -1), segments[segments.length - 1].replace(/\.bml$/i, "")];
  return { name: shownNameOf(inner[inner.length - 1], inner), location: isOpenWorkspacePath(path) ? `${location} (your copy)` : location };
}

export function libraryUsers(index: WorkspaceIndex, target: ScriptEntry): LibraryUsers {
  const root = index.rootOf(target.codePath);
  const { kind, varName } = target.location;
  const users: LibraryUser[] = [];
  let hidden = 0;
  for (const { path, segments, isHidden } of index.possibleCallers(root)) {
    const text = index.text(path);
    // Parsing every script of All Code takes long, and most do not have the name.
    if (path === target.codePath || text === undefined || !text.toLowerCase().includes(varName.toLowerCase())) continue;
    const calls = libraryCalls(index.parseOf(path)?.program ?? parse(text).program).filter((call) => call.kind === kind && calledEntry(index, path, call) === target);
    if (calls.length === 0) continue;
    if (isHidden) {
      hidden++;
      continue;
    }
    const starts = buildLineStarts(text);
    users.push({ path, ...placeOf(index, path, segments), lines: calls.map((call) => lineOf(starts, call.start) + 1).sort((a, b) => a - b) });
  }
  users.sort((a, b) => a.location.localeCompare(b.location) || a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
  return { users, hidden, rules: !index.countServerScripts ? "off" : index.hasAllCode(root) ? "counted" : "noAllCode" };
}

/** The libraries the code calls directly, each once, in the order of the code. */
export function usedLibraries(index: WorkspaceIndex, path: string, code: string): UsedLibrary[] {
  const found = new Map<string, UsedLibrary>();
  for (const call of [...libraryCalls(parse(code).program)].sort((a, b) => a.start - b.start)) {
    const entry = calledEntry(index, path, call);
    if (entry?.codePath === path) continue;
    const name = entry?.location.varName ?? call.name;
    const key = `${call.kind}.${name}`.toLowerCase();
    if (!found.has(key)) found.set(key, { kind: call.kind, name, path: entry?.hasCode === true ? entry.codePath : null });
  }
  return [...found.values()];
}

export function libraryUse(index: WorkspaceIndex, { path: rawPath, code }: LibraryUseParams): LibraryUse {
  const path = normalizePath(rawPath);
  const target = index.entries(index.rootOf(path)).find((entry) => entry.codePath.toLowerCase() === path.toLowerCase());
  return { usedBy: target === undefined ? null : libraryUsers(index, target), uses: usedLibraries(index, target?.codePath ?? path, code) };
}
