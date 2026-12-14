// Reads the `.bmlrules.json` files that apply to one script, for checks that run outside the language server.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { mergeRuleSettings, parseRuleSettings, RULES_FILE } from "../shared/suppressions.ts";
import type { RuleSettings } from "../shared/suppressions.ts";

function foldersFromRoot(filePath: string, workspaceRoot: string): string[] {
  const folders: string[] = [];
  let dir = dirname(filePath);
  while (!relative(workspaceRoot, dir).startsWith("..")) {
    folders.unshift(dir);
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return folders;
}

/** `onError` receives the path of a rules file that cannot be read or is not valid. */
export function loadRuleSettingsFor(filePath: string, workspaceRoot: string, onError: (path: string, error?: unknown) => void): RuleSettings {
  const found: RuleSettings[] = [];
  for (const folder of foldersFromRoot(filePath, workspaceRoot)) {
    const path = join(folder, RULES_FILE);
    if (!existsSync(path)) continue;
    try {
      const parsed = parseRuleSettings(readFileSync(path, "utf8"));
      if (parsed === null) onError(path);
      else found.push(parsed);
    } catch (error) {
      onError(path, error);
    }
  }
  return mergeRuleSettings(found);
}
