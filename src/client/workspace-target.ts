// What a script of All Code or the Open Workspace is for the metadata code: its kind, its process and its name.

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ALL_CODE_INDEX_FILE, isAllCodePath, parseAllCodeIndex } from "../shared/all-code.ts";
import type { AllCodeIndex } from "../shared/all-code.ts";
import { categoryOfFile, originPathOf, parseOrigin, pathIn, processVarNameOf, workspaceScriptOf } from "../shared/open-workspace.ts";
import type { CopyOrigin, WorkspaceScript } from "../shared/open-workspace.ts";
import { ALL_CODE_FOLDER, scriptTargetOf } from "../shared/pathing.ts";
import type { ScriptTarget } from "../shared/pathing.ts";

/** The text of a file, or null when it cannot be read. */
export function textAt(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

const indexes = new Map<string, { stamp: string; index: AllCodeIndex }>();

/** The index has a row for every script, so it is read again only when it changed. */
export function readAllCodeIndex(root: string): AllCodeIndex {
  const path = join(root, ALL_CODE_FOLDER, ALL_CODE_INDEX_FILE);
  const stat = statSync(path, { throwIfNoEntry: false });
  if (stat === undefined) return parseAllCodeIndex("");
  const stamp = `${stat.mtimeMs}:${stat.size}`;
  const known = indexes.get(path);
  if (known?.stamp === stamp) return known.index;
  const index = parseAllCodeIndex(textAt(path) ?? "");
  indexes.set(path, { stamp, index });
  return index;
}

export function readOrigin(codePath: string): CopyOrigin | null {
  return parseOrigin(textAt(originPathOf(codePath)) ?? "");
}

export const nameOf = (segments: readonly string[]): string => segments[segments.length - 1].replace(/\.bml$/i, "");

/** The variable name of the process of a script in All Code or the Open Workspace. */
export function processOfScript(script: WorkspaceScript): string | null {
  const saved = script.area === "openWorkspace" ? readOrigin(pathIn("openWorkspace", script))?.process : null;
  return saved ?? processVarNameOf(categoryOfFile(script.segments).process, readAllCodeIndex(script.root).processes);
}

/** A Commerce or Util script; null for configuration, whose attributes are not known. */
export function workspaceTargetOf(path: string): ScriptTarget | null {
  const script = workspaceScriptOf(path);
  if (script === null) return null;
  const { category } = categoryOfFile(script.segments);
  if (category !== "Commerce" && category !== "Util") return null;
  return { codePath: path.replace(/-meta\.json$/i, ".bml"), kind: category === "Util" ? "util" : "commerce", process: processOfScript(script), varName: nameOf(script.segments) };
}

/** The copy of a configuration script. Its metadata file only helps the user; the checks do not read it. */
export interface ConfigTarget {
  kind: "configuration";
  codePath: string;
  varName: string;
}

export type MetaTarget = ScriptTarget | ConfigTarget;

export function configTargetOf(path: string): ConfigTarget | null {
  const script = workspaceScriptOf(path);
  if (script?.area !== "openWorkspace" || categoryOfFile(script.segments).category !== "Configuration") return null;
  return { kind: "configuration", codePath: path.replace(/-meta\.json$/i, ".bml"), varName: nameOf(script.segments) };
}

/** A script whose metadata the user can change: a downloaded library or a copy in the Open Workspace. */
export function editableTargetOf(path: string): ScriptTarget | null {
  if (workspaceScriptOf(path) === null) return scriptTargetOf(path);
  return isAllCodePath(path) ? null : workspaceTargetOf(path);
}
