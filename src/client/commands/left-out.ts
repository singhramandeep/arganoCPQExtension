// "BML: Leave Out of Checks" and "BML: Include in Checks": change the `leftOut` lists of the rules files.
// The language server watches these files and checks the open scripts again.

import { statSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { isBmlPath } from "../../shared/file-kinds.ts";
import { planInclude, planLeaveOut } from "../../shared/left-out-edit.ts";
import type { LeftOutPlan, RulesFileText } from "../../shared/left-out-edit.ts";
import type { CheckedPath } from "../../shared/left-out-files.ts";
import { environmentRoot, isInsideEnvironment, normalizePath } from "../../shared/pathing.ts";
import { RULES_FILE } from "../../shared/suppressions.ts";
import { showErrorMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { fileExists, log, readTextFile, replaceTextFile, writeTextFile } from "../files.ts";
import { foldersFromRoot } from "../rule-settings.ts";

/** A script or folder from the File Explorer, or a script row of the CPQ Explorer; without one the active script counts. */
export type LeftOutSource = vscode.Uri | { path?: string };

interface Place {
  target: CheckedPath;
  /** The folders above the target, from the workspace folder down. */
  above: string[];
}

function placeOf(source: LeftOutSource | undefined): Place | null {
  const path = source === undefined ? vscode.window.activeTextEditor?.document.uri.fsPath : "fsPath" in source ? source.fsPath : source.path;
  const isFolder = path !== undefined && (statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false);
  if (path === undefined || !(isFolder || isBmlPath(path))) {
    void vscode.window.showInformationMessage("Open a .bml script first, or right-click a .bml file or a folder.");
    return null;
  }
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(path))?.uri.fsPath;
  if (workspaceFolder === undefined) {
    void vscode.window.showInformationMessage("Only a script or folder of the open workspace can be left out of the checks. Open its folder first.");
    return null;
  }
  const above = foldersFromRoot(path, workspaceFolder);
  if (above.length === 0) {
    void vscode.window.showInformationMessage("The workspace folder itself cannot be left out of the checks. Choose a folder or script in it.");
    return null;
  }
  return { target: { path, isFolder }, above };
}

/** The environment's folder, or the workspace folder for a target that is not inside an environment. */
function rulesFolderOf({ target, above }: Place, service: EnvironmentService): string {
  const isAt = (path: string | null) => (folder: string): boolean => path !== null && normalizePath(folder).toLowerCase() === normalizePath(path).toLowerCase();
  const known = above.find(isAt(service.anyFolderOf(target.path)));
  if (known !== undefined) return known;
  // An environment without a marker that is not in the settings is known only by the CPQ folders in it.
  const none: ReadonlySet<string> = new Set();
  return above.find(isAt(isInsideEnvironment(target.path, none) ? environmentRoot(target.path, none) : null)) ?? above[0];
}

async function rulesFilesIn(folders: readonly string[], output: vscode.OutputChannel): Promise<RulesFileText[]> {
  return Promise.all(
    folders.map(async (folder) => {
      const path = join(folder, RULES_FILE);
      try {
        return { folder, text: await readTextFile(path) };
      } catch (error) {
        log(output, `Could not read ${path}`, error);
        return { folder, text: "" }; // Not valid, so it is never changed.
      }
    }),
  );
}

async function writeRulesFile(path: string, text: string): Promise<void> {
  const uri = vscode.Uri.file(path);
  if (!(await fileExists(uri))) return writeTextFile(path, text);
  await replaceTextFile(path, text);
  if ((await vscode.workspace.openTextDocument(uri)).isDirty) throw new Error("the file could not be saved");
}

/** Carries out a plan. Returns true when the user agreed to include the left-out folders as well. */
async function carryOut(plan: LeftOutPlan, output: vscode.OutputChannel): Promise<boolean> {
  if (plan.kind === "folder") {
    const button = "Include Folder";
    return (await vscode.window.showInformationMessage(plan.message, button)) === button;
  }
  if (plan.kind === "unreadable") {
    const path = join(plan.folder, RULES_FILE);
    const button = "Open File";
    const chosen = await showErrorMessage(`${path} cannot be read, so it was not changed. Correct it and try again.`, button);
    if (chosen === button) await vscode.commands.executeCommand("vscode.open", vscode.Uri.file(path));
    return false;
  }
  if (plan.kind === "write") {
    for (const { folder, text } of plan.files) {
      const path = join(folder, RULES_FILE);
      try {
        await writeRulesFile(path, text);
      } catch (error) {
        log(output, `Could not change ${path}`, error);
        void showErrorMessage(`Could not change ${path}. See the Oracle CPQ BML Workbench output.`);
        return false;
      }
    }
  }
  void vscode.window.showInformationMessage(plan.message);
  return false;
}

export async function leaveOutOfChecksCommand(service: EnvironmentService, output: vscode.OutputChannel, source?: LeftOutSource): Promise<void> {
  const place = placeOf(source);
  if (place === null) return;
  await carryOut(planLeaveOut(place.target, await rulesFilesIn(place.above, output), rulesFolderOf(place, service)), output);
}

export async function includeInChecksCommand(output: vscode.OutputChannel, source?: LeftOutSource): Promise<void> {
  const place = placeOf(source);
  if (place === null) return;
  // The rules file in the folder itself can hold entries for what is inside it.
  const folders = place.target.isFolder ? [...place.above, place.target.path] : place.above;
  const plan = async (withFolders: boolean): Promise<LeftOutPlan> => planInclude(place.target, await rulesFilesIn(folders, output), { withFolders });
  if (await carryOut(await plan(false), output)) await carryOut(await plan(true), output);
}
