// Copies of a whole rule in the Open Workspace. CPQ sends no list of the scripts of a rule: they are the scripts of All Code in
// the same folder of the Explorer, so without All Code only one script can be copied.

import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { ruleOf, ruleScripts, typesText } from "../shared/all-code-tree.ts";
import { ALL_CODE_INDEX_FILE } from "../shared/all-code.ts";
import { counted } from "../shared/counted.ts";
import { setupStepTitle } from "../shared/environment-setup.ts";
import { pathIn } from "../shared/open-workspace.ts";
import { ALL_CODE_FOLDER } from "../shared/pathing.ts";
import { typeKey } from "../shared/script-types.ts";
import { showQuickPick } from "./dialogs.ts";
import { copyToOpenWorkspace } from "./open-workspace.ts";
import { readAllCodeIndex, textAt } from "./workspace-target.ts";

const hasCopy = (root: string, segments: readonly string[]): boolean => existsSync(pathIn("openWorkspace", { root, segments: [...segments] }));

/** What happened to the scripts of a rule: `kept` ones had a copy, `missing` ones are not on disk any more. */
export interface CopyCounts {
  copied: number;
  kept: number;
  missing: number;
}

/** The scripts of the rule in All Code, in the order of the Explorer; empty for a library. */
const inAllCode = (root: string, segments: readonly string[]): string[][] => ruleScripts([...readAllCodeIndex(root).files.keys()].map((file) => file.split("/")), segments);

const othersOf = (root: string, segments: readonly string[]): string[][] => inAllCode(root, segments).filter((file) => typeKey(file) !== typeKey(segments));

/** The other scripts of the rule without a copy in the Open Workspace. */
export const restOfRule = (root: string, segments: readonly string[]): string[][] => othersOf(root, segments).filter((file) => !hasCopy(root, file));

/** Asks only when the rule has more scripts. Null when the user closed the question, else the other scripts to copy. */
export async function askForRule(root: string, segments: readonly string[], isSearchResult: boolean): Promise<string[][] | null> {
  const others = othersOf(root, segments);
  if (others.length === 0) return [];
  const made = isSearchResult ? statSync(join(root, ALL_CODE_FOLDER, ALL_CODE_INDEX_FILE), { throwIfNoEntry: false })?.mtime : undefined;
  const all = ruleScripts([...others, [...segments]], segments);
  const wholeRule = {
    label: `Whole rule: ${ruleOf(segments).name} (${counted(all.length, "script")})`,
    detail: `${typesText(all)}${made === undefined ? "" : `. The other scripts come from All Code of ${made.toLocaleDateString()} and can be older than CPQ.`}`,
  };
  const answer = await showQuickPick([{ label: "This script only", detail: segments[segments.length - 1] }, wholeRule], {
    title: "Edit in Open Workspace",
    placeHolder: "What do you want to copy?",
  });
  if (answer === undefined) return null;
  return answer === wholeRule ? others : [];
}

/** Copies scripts of All Code. One that has a copy stays as it is. */
export async function copyScripts(root: string, scripts: readonly (readonly string[])[], output: vscode.OutputChannel): Promise<CopyCounts> {
  const result: CopyCounts = { copied: 0, kept: 0, missing: 0 };
  const { files } = readAllCodeIndex(root);
  for (const segments of scripts) {
    if (hasCopy(root, segments)) {
      result.kept++;
      continue;
    }
    const code = textAt(pathIn("allCode", { root, segments: [...segments] }));
    if (code === null) {
      result.missing++;
      continue;
    }
    const { location = "", added = "", modified = "" } = files.get(segments.join("/")) ?? {};
    await copyToOpenWorkspace({ root, segments: [...segments], code, location, added, modified }, output);
    result.copied++;
  }
  return result;
}

export function sayCopied({ copied, kept, missing }: CopyCounts): void {
  const parts = [
    copied === 0 ? "Nothing was copied." : `Copied ${counted(copied, "script")} to the Open Workspace.`,
    kept === 0 ? "" : `${kept} ${kept === 1 ? "was" : "were"} already in the Open Workspace and did not change.`,
    missing === 0 ? "" : `${counted(missing, "file")} of All Code could not be read. Run ${setupStepTitle("getAllCode")} again.`,
  ];
  void vscode.window.showInformationMessage(parts.filter((part) => part !== "").join(" "));
}

/** After a search result was copied alone because All Code does not know its rule. */
export function sayRuleIsUnknown(root: string, segments: readonly string[]): void {
  if (ruleScripts([[...segments]], segments).length === 0) return;
  if (inAllCode(root, segments).length === 0) void vscode.window.showInformationMessage(`Copied this script only, because All Code on this computer does not have its rule. To copy whole rules, run ${setupStepTitle("getAllCode")} in BML: Manage Customer Environments.`);
}
