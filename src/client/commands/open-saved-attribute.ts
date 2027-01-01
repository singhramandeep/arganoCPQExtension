// Opens the saved attributes.json of a commerce process at one attribute. A hover links here for a long list of menu options.

import * as vscode from "vscode";
import { savedAttributeLine } from "../../shared/attributes.ts";
import type { SavedAttributeArg } from "../../shared/features/hover-commands.ts";
import { isAttributesFilePath } from "../../shared/workspace-index.ts";
import { showErrorMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";

/** The argument comes from a link, so only a saved attributes file in the workspace, of a selected process, is opened. */
function isAllowed(arg: Partial<SavedAttributeArg> | undefined, service: EnvironmentService): arg is SavedAttributeArg {
  if (typeof arg?.path !== "string" || typeof arg.name !== "string" || !isAttributesFilePath(arg.path)) return false;
  return vscode.workspace.getWorkspaceFolder(vscode.Uri.file(arg.path)) !== undefined && !service.isUnselected(arg.path);
}

export async function openSavedAttributeCommand(service: EnvironmentService, output: vscode.OutputChannel, arg?: Partial<SavedAttributeArg>): Promise<void> {
  if (!isAllowed(arg, service)) {
    log(output, `Refused to open saved attributes: ${JSON.stringify(arg)}`);
    return;
  }
  try {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(arg.path));
    const line = savedAttributeLine(document.getText(), arg.name, arg.scope);
    const position = new vscode.Position(line ?? 0, 0);
    await vscode.window.showTextDocument(document, { selection: new vscode.Range(position, position) });
    if (line === null) void vscode.window.showInformationMessage(`${arg.name} is no longer in the saved attributes.`);
  } catch (error) {
    log(output, `Could not open ${arg.path}`, error);
    void showErrorMessage("Could not open the saved attributes. Fetch the commerce attributes again.");
  }
}
