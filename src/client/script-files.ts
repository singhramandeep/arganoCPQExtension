// Reads every downloaded script (code and Meta file) below an environment folder, for the usage counts.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ScriptInput } from "../shared/analyze-code.ts";
import { isInUnselectedProcess, processOfPath } from "../shared/selected-processes.ts";
import type { SelectedProcesses } from "../shared/selected-processes.ts";
import { isBmlPath, isMetaPath } from "../shared/file-kinds.ts";
import { serverScriptsOf } from "./open-workspace.ts";
import { ALL_CODE_FOLDER, OPEN_WORKSPACE_FOLDER } from "../shared/pathing.ts";

const SKIP_DIRS = new Set(["metadata", "node_modules", ".git", ALL_CODE_FOLDER, OPEN_WORKSPACE_FOLDER]);

/** A script and the commerce process its folder is in; undefined for util libraries and loose scripts. */
export interface CollectedScript extends ScriptInput {
  process?: string;
}

function collect(dir: string, selected: SelectedProcesses, byStem: Map<string, CollectedScript>): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name) && !isInUnselectedProcess(`${full}/`, selected)) collect(full, selected, byStem);
      continue;
    }
    const kind = isBmlPath(entry.name) ? "bml" : isMetaPath(entry.name) ? "meta" : null;
    if (kind === null) continue;
    const key = full.slice(0, -(kind === "bml" ? ".bml" : "-meta.json").length);
    byStem.set(key, { ...byStem.get(key), process: processOfPath(full), [kind]: readFileSync(full, "utf8") });
  }
}

/** Every script of the environment, without the commerce processes that are not selected. */
export function collectScripts(envRoot: string, selected: SelectedProcesses): CollectedScript[] {
  const byStem = new Map<string, CollectedScript>();
  collect(envRoot, selected, byStem);
  // The attributes of configuration are not known, so only rules count here.
  const rules = serverScriptsOf(envRoot, selected).flatMap(({ path, process }) => (process === null ? [] : [{ process, bml: readFileSync(path, "utf8") }]));
  return [...byStem.values(), ...rules];
}
