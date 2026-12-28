// Which scripts of All Code and the Open Workspace count when the uses of a name are listed. This module alone decides it,
// for the hover and for Analyze Code, so that a script never counts twice. Pure.

import { categoryOfFile, processVarNameOf, workspaceScriptOf } from "./open-workspace.ts";
import { isProcessSelected } from "./selected-processes.ts";
import type { SelectedProcesses } from "./selected-processes.ts";

/** Turned off, only the downloaded scripts count. */
export const COUNT_SERVER_SCRIPTS_SETTING = "argano.bml.globalWorkspace.countInAnalysis";

export interface CountedScript {
  path: string;
  /** The variable name of its commerce process; null for configuration, whose attributes are not known. */
  process: string | null;
}

/** A library or rule of a commerce process that is not selected. A process whose variable name is not known is never excluded. */
export function isExcludedScript(segments: readonly string[], processes: ReadonlyMap<string, string>, selected: SelectedProcesses): boolean {
  return isExcludedProcess(categoryOfFile(segments).process, processes, selected);
}

/** `name` is the name CPQ shows. */
export function isExcludedProcess(name: string | null, processes: ReadonlyMap<string, string>, selected: SelectedProcesses): boolean {
  const process = processVarNameOf(name, processes);
  return process !== null && !isProcessSelected(process, selected);
}

export interface ServerRule {
  path: string;
  segments: string[];
}

/** Each rule or action once: the copy in the Open Workspace in place of its All Code file. No libraries. */
export function serverRules(paths: readonly string[]): ServerRule[] {
  const byScript = new Map<string, ServerRule>();
  for (const path of paths) {
    const script = workspaceScriptOf(path);
    if (script === null) continue;
    const key = [script.root, ...script.segments].join("/").toLowerCase();
    if (script.area === "openWorkspace" || !byScript.has(key)) byScript.set(key, { path, segments: script.segments });
  }
  return [...byScript.values()].filter(({ segments }) => !categoryOfFile(segments).isLibrary);
}

/**
 * The copy in the Open Workspace counts in place of its All Code file. Libraries never count, because the download has
 * them. A rule counts only when its process is known and selected.
 */
export function countedServerScripts(paths: readonly string[], processes: ReadonlyMap<string, string>, selected: SelectedProcesses): CountedScript[] {
  return serverRules(paths).flatMap(({ path, segments }): CountedScript[] => {
    const { category, process: name } = categoryOfFile(segments);
    if (category !== "Commerce") return [{ path, process: null }];
    const process = processVarNameOf(name, processes);
    return process !== null && isProcessSelected(process, selected) ? [{ path, process }] : [];
  });
}
