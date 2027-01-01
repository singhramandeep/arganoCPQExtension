// Show All Files and Hide Internal Files: switch the patterns of the extension in `files.exclude` for this workspace.

import * as vscode from "vscode";
import { areHidden, withInternalFiles } from "../shared/internal-files.ts";
import { showErrorMessage } from "./dialogs.ts";
import { log } from "./files.ts";
import { registerCommand } from "./register-command.ts";

const CONTEXT_KEY = "argano.bml.internalFilesHidden";

async function setHidden(hidden: boolean, output: vscode.OutputChannel): Promise<void> {
  if (vscode.workspace.workspaceFolders === undefined) {
    void vscode.window.showInformationMessage("Open a folder first: this is saved in the settings of the workspace.");
    return;
  }
  const files = vscode.workspace.getConfiguration("files");
  try {
    await files.update("exclude", withInternalFiles(files.inspect<Record<string, unknown>>("exclude")?.workspaceValue, hidden), vscode.ConfigurationTarget.Workspace);
  } catch (error) {
    log(output, "Could not change files.exclude in the workspace settings", error);
    void showErrorMessage("The workspace settings could not be changed. See Output > Oracle CPQ BML Workbench.");
  }
}

export function registerInternalFiles(context: vscode.ExtensionContext, output: vscode.OutputChannel): void {
  const update = (): void => {
    const excluded = vscode.workspace.getConfiguration("files").get<Record<string, unknown>>("exclude");
    void vscode.commands.executeCommand("setContext", CONTEXT_KEY, areHidden(excluded));
  };
  update();
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => event.affectsConfiguration("files.exclude") && update()),
    registerCommand("argano.bml.showAllFiles", () => setHidden(false, output)),
    registerCommand("argano.bml.hideInternalFiles", () => setHidden(true, output)),
  );
}
