// Opens a new .bml script in the editor when VS Code creates it (an AI agent's file create, New File, a pasted file).
// onDidCreateFiles fires only for creates made through VS Code, not for files this extension writes with fs
// (Download Environment Code), so a download does not open hundreds of tabs.

import * as vscode from "vscode";
import { bmlFilesToOpen } from "../shared/created-files.ts";
import { log } from "./files.ts";

export function registerOpenCreatedBml(context: vscode.ExtensionContext, output: vscode.OutputChannel): void {
  context.subscriptions.push(
    vscode.workspace.onDidCreateFiles(async (event) => {
      const paths = event.files.filter((uri) => uri.scheme === "file").map((uri) => uri.fsPath);
      for (const path of bmlFilesToOpen(paths)) {
        try {
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(path));
          await vscode.window.showTextDocument(doc, { preview: false, preserveFocus: true });
        } catch (error) {
          log(output, `Could not open the new script ${path}`, error);
        }
      }
    }),
  );
}
