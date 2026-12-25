// The `.bmlrules.json` files that apply to a script of the open workspace.

import { dirname } from "node:path";
import * as vscode from "vscode";
import { log } from "./files.ts";
import { loadRulesFor } from "./rule-settings.ts";
import type { ScriptRules } from "./rule-settings.ts";

/** Rules files above the workspace folder do not count, as in the language server. */
export function scriptRules(filePath: string, output: vscode.OutputChannel): ScriptRules {
  const workspaceRoot = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(filePath))?.uri.fsPath ?? dirname(filePath);
  return loadRulesFor(filePath, workspaceRoot, (path, error) => log(output, `Ignoring invalid ${path}`, error));
}
