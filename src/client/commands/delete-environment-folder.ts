// "Delete Environment Folder": moves everything of one environment on this computer to the Recycle Bin. The settings, the
// password and the CPQ server stay as they are.

import * as vscode from "vscode";
import { counted } from "../../shared/counted.ts";
import { withoutStepRuns } from "../../shared/environment-setup.ts";
import { environmentKey } from "../../shared/environments.ts";
import { normalizePath, OPEN_WORKSPACE_FOLDER } from "../../shared/pathing.ts";
import { parseStepRunMap, STEP_RUN_STATE_KEY } from "../../shared/step-run.ts";
import { showErrorMessage, showWarningMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { readLibraries } from "../local-libraries.ts";
import { scriptFilesIn } from "../open-workspace.ts";
import type { ScriptVersions } from "../script-versions.ts";
import type { State } from "../steady-state.ts";
import type { StepLock } from "../step-lock.ts";
import type { UsersStore } from "../users-store.ts";
import type { ValidationTracker } from "../validation-tracker.ts";
import { processFolders } from "./pick-process.ts";
import { join } from "node:path";

export interface DeleteFolderDeps {
  service: Pick<EnvironmentService, "environmentFolder" | "labelOf">;
  tracker: Pick<ValidationTracker, "countUndeployed">;
  versions: Pick<ScriptVersions, "forgetFolder">;
  users: Pick<UsersStore, "forget">;
  state: State;
  lock: Pick<StepLock, "run">;
  output: vscode.OutputChannel;
}

export type FolderToDelete = { root: string; losses: string };

/** What is on this computer: null without a folder, "open" when the folder is itself open in VS Code and has to stay. */
export async function folderToDelete({ service, tracker }: Pick<DeleteFolderDeps, "service" | "tracker">, customer: string, environment: string): Promise<FolderToDelete | "open" | null> {
  const root = service.environmentFolder(customer, environment);
  if (root === null) return null;
  return isInsideWorkspace(root) ? { root, losses: await lossesIn(root, tracker) } : "open";
}

/** Moves the folder to the Recycle Bin and forgets what was remembered about it. False when it could not be deleted. */
export async function trashFolder({ service, versions, state, output }: Pick<DeleteFolderDeps, "service" | "versions" | "state" | "output">, root: string, customer: string, environment: string): Promise<boolean> {
  const label = service.labelOf(customer, environment);
  try {
    await vscode.workspace.fs.delete(vscode.Uri.file(root), { recursive: true, useTrash: true });
  } catch (error) {
    log(output, `Could not delete ${root}`, error);
    void showErrorMessage(`The folder of ${label} could not be deleted. Close programs that use its files, then try again.`);
    return false;
  }
  await versions.forgetFolder(root);
  // The steps wrote the files that are gone, so none of them counts as done.
  await state.update(STEP_RUN_STATE_KEY, withoutStepRuns(parseStepRunMap(state.get(STEP_RUN_STATE_KEY)), customer, environment));
  log(output, `The folder of ${label} is in the Recycle Bin. It was ${root}`);
  return true;
}

/** Only a folder inside an open folder: deleting the open folder itself would take the workspace away. */
function isInsideWorkspace(root: string): boolean {
  const target = `${normalizePath(root).toLowerCase()}/`;
  const open = (vscode.workspace.workspaceFolders ?? []).map((folder) => `${normalizePath(folder.uri.fsPath).toLowerCase()}/`);
  return open.some((folder) => target.startsWith(folder) && target !== folder) && !open.some((folder) => folder.startsWith(target));
}

/** What would be lost, in words. */
async function lossesIn(root: string, tracker: DeleteFolderDeps["tracker"]): Promise<string> {
  const libraries = [null, ...processFolders(root)].flatMap((process) => readLibraries(root, process));
  const undeployed = await tracker.countUndeployed(libraries.map(({ path }) => path));
  const copies = scriptFilesIn(join(root, OPEN_WORKSPACE_FOLDER)).length;
  return `${counted(undeployed, "script")} not deployed, ${counted(copies, "copy", "copies")} in the Open Workspace`;
}

export async function deleteEnvironmentFolder(deps: DeleteFolderDeps, row?: { customerName?: string; environmentName?: string }): Promise<boolean> {
  const { service, tracker, lock } = deps;
  const { customerName: customer, environmentName: environment } = row ?? {};
  if (customer === undefined || environment === undefined) {
    void vscode.window.showInformationMessage("Right-click an environment in the CPQ Explorer to delete its folder.");
    return false;
  }
  const label = service.labelOf(customer, environment);
  return lock.run({ action: null, title: `Delete Environment Folder of ${label}`, place: environmentKey(customer, environment) }, async () => {
    const root = service.environmentFolder(customer, environment);
    if (root === null) {
      void vscode.window.showInformationMessage(`${label} has no folder on this computer.`);
      return false;
    }
    if (!isInsideWorkspace(root)) {
      void showWarningMessage(`${root} is the folder that is open in VS Code, so it is not deleted here.`);
      return false;
    }
    const detail =
      `${root}\n\nThis has ${await lossesIn(root, tracker)}. They go to the Recycle Bin with everything else in the folder: attribute notes, saved reviews, developer documents, All Code, and users and groups.\n\n` +
      "The settings and the password stay, and nothing changes on the CPQ server.";
    if ((await showWarningMessage(`Delete the folder of ${label}?`, { modal: true, detail }, "Delete Folder")) !== "Delete Folder") return false;
    if (!(await trashFolder(deps, root, customer, environment))) return false;
    await deps.users.forget({ customer, environment });
    void vscode.window.showInformationMessage(`The folder of ${label} is in the Recycle Bin.`);
    return true;
  });
}
