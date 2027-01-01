// Opens a script at a line, for the links in the extension's pages.

import { resolve } from "node:path";
import * as vscode from "vscode";
import { normalizePath } from "../shared/pathing.ts";
import { showWarningMessage } from "./dialogs.ts";
import { log } from "./files.ts";

/** Opens a script that a page names by its path in the environment folder. A path outside that folder is refused. Returns the editor, or undefined when it did not open. */
export async function openScriptAtLine(envPath: string, relativePath: string, line: number, output: vscode.OutputChannel, { preserveFocus = false } = {}): Promise<vscode.TextEditor | undefined> {
  const root = normalizePath(resolve(envPath));
  const target = normalizePath(resolve(envPath, relativePath));
  if (!target.startsWith(`${root}/`)) {
    log(output, `Refused to open path outside environment: ${relativePath}`);
    return undefined;
  }
  try {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(resolve(envPath, relativePath)));
    const editor = await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One, preserveFocus });
    const zeroLine = Math.max(0, Math.min(line - 1, doc.lineCount - 1));
    const pos = new vscode.Position(zeroLine, 0);
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
    return editor;
  } catch (error) {
    log(output, `Could not open script ${relativePath}`, error);
    void showWarningMessage(`Could not open ${relativePath}. It may have been moved or deleted. Look for it in the File Explorer, then refresh or reanalyze the page to update its list.`);
    return undefined;
  }
}
