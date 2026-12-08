// "BML: Open User Guide" - shows the bundled guide (install, features, how to test) as a Markdown preview.

import * as vscode from "vscode";
import { log } from "../files.ts";

const GUIDE_PATH = "resources/guide/user-guide.md";

export async function openUserGuide(context: vscode.ExtensionContext, output: vscode.OutputChannel): Promise<void> {
  try {
    await vscode.commands.executeCommand("markdown.showPreview", vscode.Uri.file(context.asAbsolutePath(GUIDE_PATH)));
  } catch (error) {
    log(output, "Could not open the user guide", error);
    void vscode.window.showErrorMessage("Could not open the user guide. See the Argano BML output channel.");
  }
}
