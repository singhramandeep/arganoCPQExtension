// The "Script" button in the status bar, next to Validate, Save, Deploy and Review.

import * as vscode from "vscode";
import { isBmlPath } from "../shared/file-kinds.ts";

export function registerMetadataButton(context: vscode.ExtensionContext): void {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 95);
  item.text = "$(symbol-property) Script";
  item.tooltip = "Open the Script panel: metadata, checks, review, document and versions";
  item.command = "argano.bml.editMetadata";
  const update = (editor: vscode.TextEditor | undefined): void => {
    if (editor?.document.languageId === "bml" && isBmlPath(editor.document.uri.fsPath)) item.show();
    else item.hide();
  };
  update(vscode.window.activeTextEditor);
  context.subscriptions.push(item, vscode.window.onDidChangeActiveTextEditor(update));
}
