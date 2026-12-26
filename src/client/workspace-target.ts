// What a script of All Code or the Open Workspace is for the metadata code: its kind, its process and its name.

import { readFileSync } from "node:fs";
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

export function readAllCodeIndex(root: string): AllCodeIndex {
  return parseAllCodeIndex(textAt(join(root, ALL_CODE_FOLDER, ALL_CODE_INDEX_FILE)) ?? "");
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

/** A script whose metadata the user can change: a downloaded library or a copy in the Open Workspace. */
export function editableTargetOf(path: string): ScriptTarget | null {
  if (workspaceScriptOf(path) === null) return scriptTargetOf(path);
  return isAllCodePath(path) ? null : workspaceTargetOf(path);
}
