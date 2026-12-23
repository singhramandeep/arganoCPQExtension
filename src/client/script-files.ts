// Reads every downloaded script (code and Meta file) below an environment folder, for the usage counts.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ScriptInput } from "../shared/analyze-code.ts";
import { isBmlPath, isMetaPath } from "../shared/file-kinds.ts";

const SKIP_DIRS = new Set(["metadata", "node_modules", ".git"]);

function collect(dir: string, byStem: Map<string, ScriptInput>): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) collect(full, byStem);
      continue;
    }
    const kind = isBmlPath(entry.name) ? "bml" : isMetaPath(entry.name) ? "meta" : null;
    if (kind === null) continue;
    const key = full.slice(0, -(kind === "bml" ? ".bml" : "-meta.json").length);
    byStem.set(key, { ...byStem.get(key), [kind]: readFileSync(full, "utf8") });
  }
}

export function collectScripts(envRoot: string): ScriptInput[] {
  const byStem = new Map<string, ScriptInput>();
  collect(envRoot, byStem);
  return [...byStem.values()];
}
