// Select every use of the local variable or parameter under the cursor, as one multi-cursor selection.
// The ranges come from the language server's document highlights, the same ones the editor highlights.

import * as vscode from "vscode";

export async function selectOccurrences(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (editor === undefined || editor.document.languageId !== "bml") return;
  const highlights = await vscode.commands.executeCommand<vscode.DocumentHighlight[] | undefined>(
    "vscode.executeDocumentHighlights",
    editor.document.uri,
    editor.selection.active,
  );
  if (highlights === undefined || highlights.length === 0) {
    void vscode.window.showInformationMessage("Put the cursor on a local variable or parameter to select its occurrences.");
    return;
  }
  editor.selections = highlights.map((highlight) => new vscode.Selection(highlight.range.start, highlight.range.end));
}
