// Reads the `.bmlrules.json` files that apply to one script, for checks that run outside the language server.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { isLeftOut } from "../shared/left-out-files.ts";
import type { LeftOutList } from "../shared/left-out-files.ts";
import { mergeRuleSettings, parseRulesFile, RULES_FILE } from "../shared/suppressions.ts";
import type { RuleSettings } from "../shared/suppressions.ts";

export interface ScriptRules {
  rules: RuleSettings;
  /** True for a Left-out file. */
  isLeftOut: boolean;
}

/** The folders above a file or folder, from the workspace folder down. */
export function foldersFromRoot(filePath: string, workspaceRoot: string): string[] {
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
export function loadRulesFor(filePath: string, workspaceRoot: string, onError: (path: string, error?: unknown) => void): ScriptRules {
  const settings: RuleSettings[] = [];
  const leftOutLists: LeftOutList[] = [];
  for (const folder of foldersFromRoot(filePath, workspaceRoot)) {
    const path = join(folder, RULES_FILE);
    if (!existsSync(path)) continue;
    try {
      const parsed = parseRulesFile(readFileSync(path, "utf8"));
      if (parsed === null) {
        onError(path);
        continue;
      }
      settings.push(parsed.rules);
      leftOutLists.push({ folder, leftOut: parsed.leftOut });
    } catch (error) {
      onError(path, error);
    }
  }
  return { rules: mergeRuleSettings(settings), isLeftOut: isLeftOut(filePath, leftOutLists) };
}
